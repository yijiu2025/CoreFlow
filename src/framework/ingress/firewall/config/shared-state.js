/**
 * 防火墙配置的跨实例共享状态（Redis 版本号轮询）
 *
 * === 解决什么问题 ===
 * `config/persisted.js` 的配置是**模块级单例**：管理后台 PATCH 只更新处理该请求的
 * 那个实例的内存 + 它自己的 `data/firewall_config.json`。多副本部署（即便共享
 * app-data 卷）下，其余实例既不重读文件、也没有任何通知机制 —— 同一个请求打到
 * A 和 B 会得到**不同的防护行为**。这是安全语义错误，不只是可用性问题。
 *
 * === 与 guard-config 的关系 ===
 * 思路照搬 `src/api/guard-config.js` 的 `syncGuardConfigFromDb()`（DB 版本轮询）：
 * 共享存储 + 版本比对 + 只应用变大的版本。差别在存储用 Redis（已 AOF 持久化，
 * 无需新增 DB 迁移）且不做写回（避免实例间互相覆盖形成写放大）。
 *
 * === 三个必须守住的约束 ===
 * 1. **本地刚写过的版本必须先记下来**：Redis 写入失败时本地配置仍生效，若把
 *    Redis 里的旧版本当"远端更新"拉回来，会把运维刚改的配置静默回退 —— 比不同步
 *    更难排查。所以 `noteLocalWrite()` 在写 Redis 之前调用（同一次配置变更）。
 * 2. **版本号用单调时间戳而非 Redis INCR**：INCR 与 SET 是两条命令，并发写时
 *    「先 INCR 的实例后 SET」会把版本号倒退回去，其他实例从此不再同步。
 *    单调时间戳天然和本地写入同源，且不需要 eval（源码守卫要求 eval 只出现在
 *    `util/redis.js` 这个名单访问层）。
 * 3. **Redis 不可用时静默降级**：Pub/Sub 与配置同步都是增强能力，主连接未就绪
 *    时 GET/SET 直接跳过，绝不拖垮配置写入或启动。
 *
 * === 生命周期 ===
 * `startFirewallConfigSync()` 在 `initLoader()`（内部已连 Redis）之后调用，
 * 先立即拉一次（兜住实例离线期间错过的变更），再按间隔轮询；
 * `stopFirewallConfigSync()` 在关闭钩子里停止，避免定时器拖住进程退出。
 *
 * @author yijiu2025
 * @since 2026-12-03
 */
import { createLogger } from '../../../support/log/index.js';
import { globalRedis } from '../../../persistence/redis/plugin.js';
import { APP_CONFIG } from '../../../config/app-config.js';

const log = createLogger('framework.firewall.config.shared-state');

/** 共享配置状态键（与版本号同一个 JSON，避免两键不一致） */
const STATE_KEY = 'firewall:config:state';

/** 同步间隔（毫秒），0 = 关闭。来源：src/config/app_config.js 的 firewall.syncIntervalMs */
const SYNC_INTERVAL_MS = (() => {
  const raw = APP_CONFIG.firewall?.syncIntervalMs;
  if (raw === undefined || raw === null || raw === '') return 30_000;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 30_000;
})();

/** 本地已知的最新版本（本地写入和远端同步都会推进它） */
let lastVersion = 0;
/** 轮询定时器 */
let timer = null;
/** 远端状态应用回调（由 persisted.js 注入） */
let applyFn = null;

/** Redis 主连接是否可跑普通命令 */
function isReady() {
  return Boolean(globalRedis && globalRedis.isReady);
}

/**
 * 生成下一个严格单调递增的版本号
 *
 * 同一毫秒内的多次写入必须递增，否则轮询用 `>` 比较会漏掉后一次变更。
 */
function nextVersion() {
  const now = Date.now();
  lastVersion = now > lastVersion ? now : lastVersion + 1;
  return lastVersion;
}

/**
 * 记录本地写入的版本，**必须早于** Redis SET 调用
 *
 * 这样 Redis 失败时本地版本仍然前进，轮询不会把 Redis 里的旧配置拉回来覆盖本地。
 *
 * @returns {number} 已记录的版本号
 */
function noteLocalWrite() {
  return nextVersion();
}

/**
 * 读取共享配置
 *
 * @returns {Promise<{version:number, settings:object, serverNode:object}|null>}
 *   Redis 未就绪 / 无共享配置 / 内容非法时返回 null（调用方保留本地配置）
 */
async function readSharedState() {
  if (!isReady()) return null;
  try {
    const raw = await globalRedis.get(STATE_KEY);
    if (!raw) return null;
    const state = JSON.parse(raw);
    if (!state || typeof state !== 'object' || !Number.isFinite(state.version)) return null;
    if (!state.settings || typeof state.settings !== 'object' || Array.isArray(state.settings)) return null;
    return state;
  } catch (err) {
    log.warn(`⚠️ [Firewall] 读取共享配置失败，保留本地配置：${err.message}`);
    return null;
  }
}

/**
 * 把当前配置写入共享存储（fire-and-forget，失败只告警）
 *
 * 🔴 调用方必须在调用**之前**（或本函数开头的同步段）执行 `noteLocalWrite()`，
 *    否则 Redis 失败时本地版本不前进，下一次轮询会把旧配置拉回来覆盖运维刚改的值。
 *
 * @param {object} settings 生效的安全策略
 * @param {object} serverNode 节点定位信息
 * @param {number} version 由 noteLocalWrite() 生成的版本
 * @returns {Promise<boolean>} 是否写入成功
 */
async function writeSharedState(settings, serverNode, version) {
  if (!isReady()) return false;
  // 🔴 过期写入防护：从 noteLocalWrite() 到真正 SET 之间，可能已经应用了更新的
  //    远端版本（或本实例又改了一次配置）。此时再 SET 会把共享状态倒退回旧版本，
  //    新加入的实例启动时会拿到旧配置 —— 比"短暂不一致"更难排查。
  if (version !== lastVersion) return false;
  try {
    await globalRedis.set(
      STATE_KEY,
      JSON.stringify({ version, settings, serverNode, updatedAt: new Date().toISOString() })
    );
    return true;
  } catch (err) {
    log.warn(`⚠️ [Firewall] 写入共享配置失败，本实例配置仍生效：${err.message}`);
    return false;
  }
}

/**
 * 启动跨实例配置同步（幂等）
 *
 * 立即拉一次：实例离线期间可能错过变更，重启后靠这一次补齐；
 * 之后按 intervalMs 轮询。远端版本 <= 本地版本时什么都不做。
 *
 * @param {(state: {version:number, settings:object, serverNode:object}) => void} apply
 *   应用远端状态的回调，由 persisted.js 注入（清洗 + 落盘 + 覆盖内存单例）
 * @param {number} [intervalMs] 轮询间隔，默认取配置值；0 表示关闭同步
 * @returns {boolean} 是否真的启动了定时器
 */
function startFirewallConfigSync(apply, intervalMs = SYNC_INTERVAL_MS) {
  if (timer) return false;
  if (typeof apply !== 'function') {
    throw new TypeError('startFirewallConfigSync(apply): apply 必须是函数');
  }
  if (intervalMs === 0) {
    log.info('ℹ️ [Firewall] 跨实例配置同步已关闭（app_config.js 的 firewall.syncIntervalMs = 0）');
    return false;
  }
  applyFn = apply;

  const poll = async () => {
    const state = await readSharedState();
    if (!state || state.version <= lastVersion) return;
    lastVersion = state.version;
    try {
      applyFn(state);
      log.info(`🔄 [Firewall] 已同步其他实例的配置变更（version=${state.version}）`);
    } catch (err) {
      log.warn(`⚠️ [Firewall] 应用远端配置失败，保留本地配置：${err.message}`);
    }
  };

  void poll(); // 立即拉一次，不等它完成（启动不能被 Redis 抖动拖住）
  timer = setInterval(() => void poll(), intervalMs);
  if (timer.unref) timer.unref();
  log.info(`🔁 [Firewall] 跨实例配置同步已启动，间隔 ${intervalMs}ms`);
  return true;
}

/** 停止跨实例配置同步（应用关闭时调用） */
function stopFirewallConfigSync() {
  if (!timer) return;
  clearInterval(timer);
  timer = null;
  applyFn = null;
}

/** 仅供测试：重置模块状态（版本号、定时器、回调） */
function __test__resetSync() {
  stopFirewallConfigSync();
  lastVersion = 0;
}

export {
  STATE_KEY,
  noteLocalWrite,
  readSharedState,
  writeSharedState,
  startFirewallConfigSync,
  stopFirewallConfigSync,
  __test__resetSync
};

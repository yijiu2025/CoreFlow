/**
 * 应用生命周期状态层（冷重启门控）
 *
 * 状态按应用分文件夹落盘：`data/app-lifecycle/<appId>/state.json`。
 * 每个应用一份，避免"一张大 JSON 并发写把别的应用状态覆盖掉"，也方便只备份/裁剪某个应用。
 *
 * === 两个状态的语义（不要混） ===
 * - `status` / `desiredStatus`：管理员**期望**的状态，写操作只改它们；
 * - `effectiveStatus`：本进程**实际生效**的状态，启动时从 status 快照赋值；
 * 两者不等 ⇒ `pendingRestart = true`，接口清单据此提示"重启后生效"。
 *
 * 默认策略：文件缺失 / 非法 JSON / 字段缺失一律视为 `enabled`。既有应用没有新文件，
 * 不能因为引入这套状态层就从系统里消失。
 *
 * 写路径用 Redis 分布式锁（`createLock('app-lifecycle:<appId>')`），未配置 Redis 时退化
 * 为进程内 Promise 串行队列；CAS 用 `version`，不匹配抛 `VERSION_CONFLICT`（409）。
 *
 * @author yijiu2025
 * @since 2026-12-04
 */
import fs from 'node:fs';
import path from 'node:path';
import { DATA_ROOT, ensureDataDir } from './paths.js';

/*
 * 警告走 process.emitWarning 而不是 support/log：本模块被 app-registry 在启动最早期引入，
 * 不能因为日志器尚未初始化（或被测试替身裁掉）而把整个配置链拖垮。
 */
const log = {
  warn: message => process.emitWarning(`[AppLifecycle] ${message}`)
};

const LIFECYCLE_ROOT = path.join(DATA_ROOT, 'app-lifecycle');
const RESTART_MARKER = path.join(LIFECYCLE_ROOT, '.restart-requested');
const VALID_STATUSES = new Set(['enabled', 'disabled', 'uninstalled']);
const SAFE_APP_ID = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

/** 进程内状态缓存：读多写少，写成功后同步刷新 */
const stateCache = new Map();
/** 无 Redis 时的按应用串行队列 */
const localQueues = new Map();
/** 启动快照只做一次 */
let bootInitialized = false;
/** 部署侧可选的自动重启钩子（默认未注册 = 只落标记，不自动重启） */
let restartHook = null;

/**
 * 生命周期领域错误
 */
class AppLifecycleError extends Error {
  constructor(code, message, statusCode = 400, details = null) {
    super(message);
    this.name = 'AppLifecycleError';
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }
}

/**
 * 校验 appId 并拼出该应用的状态文件路径
 *
 * @param {string} appId 应用标识
 * @returns {string} 绝对路径
 */
function stateFileOf(appId) {
  const id = String(appId || '');
  if (!SAFE_APP_ID.test(id)) throw new AppLifecycleError('INVALID_PARAM', `非法应用标识: ${id}`);
  return path.join(LIFECYCLE_ROOT, id, 'state.json');
}

/**
 * 默认状态（文件缺失、字段缺失时的唯一兜底）
 *
 * @param {string} appId 应用标识
 * @param {boolean} [builtin=false] 是否内置
 * @returns {object} 状态对象
 */
function defaultState(appId, builtin = false) {
  const now = new Date().toISOString();
  return {
    appId: String(appId),
    status: 'enabled',
    desiredStatus: 'enabled',
    effectiveStatus: 'enabled',
    pendingRestart: false,
    version: 0,
    /* 已安装应用的业务版本（正整数或 semver），与 CAS 用的 version 不是一回事 */
    appVersion: null,
    builtin: builtin === true,
    installedAt: now,
    updatedAt: null,
    updatedBy: null,
    lastOperation: null,
    overrides: { name: null, description: null }
  };
}

/**
 * 归一化落盘状态：坏字段回落到默认值，不让脏文件把应用踢下线
 *
 * @param {string} appId 应用标识
 * @param {object} raw 文件中的对象
 * @returns {object} 归一化状态
 */
function normalizeState(appId, raw) {
  const base = defaultState(appId);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;
  const status = VALID_STATUSES.has(raw.status) ? raw.status : 'enabled';
  const desiredStatus = VALID_STATUSES.has(raw.desiredStatus) ? raw.desiredStatus : status;
  const effectiveStatus = VALID_STATUSES.has(raw.effectiveStatus) ? raw.effectiveStatus : status;
  /* 兼容正整数与 semver（含 -beta / +build），非法值回落 null；与 app-manifest 的版本口径一致 */
  const validAppVersion =
    (typeof raw.appVersion === 'number' && Number.isInteger(raw.appVersion) && raw.appVersion > 0) ||
    (typeof raw.appVersion === 'string' &&
      /^\d+(?:\.\d+)*(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(raw.appVersion));
  const overrides = raw.overrides && typeof raw.overrides === 'object' ? raw.overrides : {};
  return {
    ...base,
    status,
    desiredStatus,
    effectiveStatus,
    pendingRestart: desiredStatus !== effectiveStatus,
    version: Number.isInteger(raw.version) && raw.version >= 0 ? raw.version : 0,
    appVersion: validAppVersion ? raw.appVersion : null,
    builtin: raw.builtin === true,
    installedAt: typeof raw.installedAt === 'string' ? raw.installedAt : base.installedAt,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : null,
    updatedBy: raw.updatedBy == null ? null : String(raw.updatedBy),
    lastOperation: raw.lastOperation && typeof raw.lastOperation === 'object' ? raw.lastOperation : null,
    overrides: {
      name: typeof overrides.name === 'string' && overrides.name.trim() ? overrides.name : null,
      description: typeof overrides.description === 'string' ? overrides.description : null
    }
  };
}

/**
 * 从磁盘读一份状态（不做缓存，写路径用它做 CAS）
 *
 * @param {string} appId 应用标识
 * @returns {object} 状态
 */
function readStateFromDisk(appId) {
  const file = stateFileOf(appId);
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err?.code === 'ENOENT') return defaultState(appId);
    log.warn(`读取应用状态失败，按默认启用处理 [${appId}]: ${err.message}`);
    return defaultState(appId);
  }
  try {
    return normalizeState(appId, JSON.parse(raw));
  } catch {
    log.warn(`应用状态文件不是合法 JSON，按默认启用处理 [${appId}]`);
    return defaultState(appId);
  }
}

/**
 * 原子写状态文件：先写 tmp 再 rename，避免并发读到半截 JSON
 *
 * @param {string} appId 应用标识
 * @param {object} state 状态
 * @returns {void}
 */
function writeStateToDisk(appId, state) {
  const file = stateFileOf(appId);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp.${process.pid}`;
  fs.writeFileSync(tmp, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
  fs.renameSync(tmp, file);
}

/**
 * 拷贝一份状态，避免调用方改到缓存对象
 *
 * @param {object} state 状态
 * @returns {object} 深拷贝（结构与状态一致）
 */
function cloneState(state) {
  return {
    ...state,
    overrides: { ...state.overrides },
    lastOperation: state.lastOperation ? { ...state.lastOperation } : null
  };
}

/**
 * 读状态（带进程内缓存）
 *
 * @param {string} appId 应用标识
 * @returns {object} 状态副本
 */
function getAppState(appId) {
  const id = String(appId || '');
  if (!id) return defaultState(id);
  if (!stateCache.has(id)) stateCache.set(id, cloneState(readStateFromDisk(id)));
  return cloneState(stateCache.get(id));
}

/**
 * 列出状态：指定 id（含无文件的默认态）+ 磁盘上已有状态文件的应用
 *
 * @param {string[]} [appIds=[]] 需要包含的应用标识
 * @returns {object[]} 状态数组（按 appId 升序）
 */
function listAppStates(appIds = []) {
  const ids = new Set((Array.isArray(appIds) ? appIds : []).map(id => String(id)).filter(Boolean));
  try {
    if (fs.existsSync(LIFECYCLE_ROOT)) {
      for (const entry of fs.readdirSync(LIFECYCLE_ROOT, { withFileTypes: true })) {
        if (entry.isDirectory() && fs.existsSync(path.join(LIFECYCLE_ROOT, entry.name, 'state.json'))) {
          ids.add(entry.name);
        }
      }
    }
  } catch (err) {
    log.warn(`扫描应用状态目录失败: ${err.message}`);
  }
  return [...ids].map(id => getAppState(id)).sort((a, b) => a.appId.localeCompare(b.appId));
}

/**
 * 是否有待重启的状态变更
 *
 * @param {object} state 状态
 * @returns {boolean} 是否待重启
 */
function computePendingRestart(state) {
  return String(state?.desiredStatus || 'enabled') !== String(state?.effectiveStatus || 'enabled');
}

/**
 * 无 Redis 时的进程内互斥：同一 appId 的写操作严格串行
 *
 * @param {string} appId 应用标识
 * @param {Function} fn 临界区
 * @returns {Promise<*>} fn 的结果
 */
function withLocalLock(appId, fn) {
  const previous = localQueues.get(appId) || Promise.resolve();
  let release;
  const current = new Promise(resolve => {
    release = resolve;
  });
  localQueues.set(appId, current);
  return previous.then(fn).finally(() => {
    if (localQueues.get(appId) === current) localQueues.delete(appId);
    release();
  });
}

/**
 * 是否配置 Redis（与 framework/persistence/redis/utils.js 的判据一致）
 *
 * 🔴 不静态 import Redis 模块：app-registry 在启动最早期就会被导入，而 Redis 链接
 *    会带来日志器依赖；这里延迟到真的需要分布式锁时才加载，避免把配置链拖垮。
 *
 * @returns {boolean} 是否配置
 */
function redisConfigured() {
  return process.env.REDIS_ENABLED === 'true' && !!process.env.REDIS_HOST;
}

/**
 * 写操作统一加锁（Redis 优先，未配置 Redis 时退化为进程内串行）
 *
 * @param {string} appId 应用标识
 * @param {Function} fn 临界区
 * @returns {Promise<*>} fn 的结果
 */
async function withAppLock(appId, fn) {
  if (!redisConfigured()) return withLocalLock(appId, fn);

  let lock;
  try {
    const { createLock } = await import('../persistence/redis/lock-store.js');
    lock = createLock(`app-lifecycle:${appId}`, { ttl: 10000 });
    if (!(await lock.acquire(5000))) throw new AppLifecycleError('APP_IN_USE', `应用 ${appId} 正在被其他操作占用`, 409);
  } catch (err) {
    if (err instanceof AppLifecycleError) throw err;
    /* Redis 抖动不能把状态写入卡死：退化到进程内锁，写入继续走文件 CAS */
    log.warn(`分布式锁不可用，退化为本进程串行 [${appId}]: ${err.message}`);
    return withLocalLock(appId, fn);
  }
  try {
    return await fn();
  } finally {
    try {
      await lock.release();
    } catch {
      /* 释放失败只影响锁 TTL，不影响本次写入 */
    }
  }
}

/**
 * 合并运行期覆盖到应用配置（v1 只允许 name / description）
 *
 * @param {string} appId 应用标识
 * @param {object|null} config 原始配置
 * @returns {object|null} 合并后的配置副本
 */
function mergeOverrides(appId, config) {
  if (!config || typeof config !== 'object') return config ?? null;
  const state = getAppState(appId);
  const overrides = state.overrides || {};
  return {
    ...config,
    name: overrides.name || config.name,
    description: overrides.description ?? config.description
  };
}

/**
 * 写重启请求标记（默认不自动执行；外部 supervisor 消费该标记）
 *
 * @param {{reason?: string, apps?: string[]}} [info={}] 标记详情
 * @returns {void}
 */
function writeRestartMarker(info = {}) {
  ensureDataDir();
  fs.mkdirSync(LIFECYCLE_ROOT, { recursive: true });
  const tmp = `${RESTART_MARKER}.tmp.${process.pid}`;
  const payload = { requestedAt: new Date().toISOString(), reason: info.reason || '', apps: info.apps || [] };
  fs.writeFileSync(tmp, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  fs.renameSync(tmp, RESTART_MARKER);
}

/**
 * 请求冷重启：落标记 + 调用部署侧钩子（未注册 = 什么都不做）
 *
 * @param {{reason?: string, apps?: string[], actor?: *}} [info={}] 请求信息
 * @returns {Promise<{marker: string, autoRestart: boolean}>} 请求结果
 */
async function requestRestart(info = {}) {
  writeRestartMarker(info);
  if (typeof restartHook !== 'function') return { marker: RESTART_MARKER, autoRestart: false };
  try {
    await restartHook({ ...info, marker: RESTART_MARKER });
    return { marker: RESTART_MARKER, autoRestart: true };
  } catch (err) {
    /* 自动重启是部署可选项，钩子失败不能让已经完成的业务变更回滚 */
    log.warn(`自动重启钩子执行失败: ${err.message}`);
    return { marker: RESTART_MARKER, autoRestart: false };
  }
}

/**
 * 注册/取消部署侧自动重启钩子（默认关闭）
 *
 * @param {Function|null} fn 钩子；传 null 取消
 * @returns {void}
 */
function setRestartHook(fn) {
  restartHook = typeof fn === 'function' ? fn : null;
}

/**
 * 是否已有未消费的重启请求标记
 *
 * @returns {boolean} 是否请求过重启
 */
function isRestartRequested() {
  try {
    return fs.existsSync(RESTART_MARKER);
  } catch {
    return false;
  }
}

/**
 * 启动期把 `effectiveStatus` 同步到 `status`：重启后变更生效、pending 清零
 *
 * 只读状态变更不递增 version（它不是管理员操作），避免把别的实例刚拿到的 CAS 版本号打乱。
 *
 * @returns {{synced: string[], clearedRestartMarker: boolean}} 同步摘要
 */
function initializeAppLifecycleOnBoot() {
  if (bootInitialized) return { synced: [], clearedRestartMarker: false };
  bootInitialized = true;

  const synced = [];
  for (const state of listAppStates()) {
    if (state.effectiveStatus === state.status && !state.pendingRestart) continue;
    const next = { ...cloneState(state), effectiveStatus: state.status, pendingRestart: false };
    try {
      writeStateToDisk(state.appId, next);
      synced.push(state.appId);
    } catch (err) {
      log.warn(`同步应用生效状态失败 [${state.appId}]: ${err.message}`);
    }
    stateCache.set(state.appId, cloneState(next));
  }

  let clearedRestartMarker = false;
  if (synced.length > 0 && isRestartRequested()) {
    try {
      fs.unlinkSync(RESTART_MARKER);
      clearedRestartMarker = true;
    } catch {
      /* supervisor 可能正在读取标记，留到下次清理 */
    }
  }
  return { synced, clearedRestartMarker };
}

/**
 * 更新应用状态（唯一的写入口，带 CAS 与审计素材）
 *
 * @param {string} appId 应用标识
 * @param {object} patch 变更内容（status / effectiveStatus / appVersion / overrides / builtin / installedAt）
 * @param {object} [options={}] 选项
 * @param {number} [options.expectedVersion] CAS 期望版本
 * @param {string} [options.operation] 操作名（写进 lastOperation）
 * @param {string} [options.reason] 操作原因
 * @param {*} [options.updatedBy] 操作者
 * @returns {Promise<object>} 更新后的状态副本
 */
async function updateAppState(appId, patch = {}, options = {}) {
  const id = String(appId || '');
  if (!id) throw new AppLifecycleError('INVALID_PARAM', '缺少应用标识');
  const { expectedVersion, operation = 'update', reason = '', updatedBy = null } = options;

  return withAppLock(id, async () => {
    /* 写路径直读磁盘：进程内缓存可能比另一个实例旧，CAS 必须以文件为准 */
    const current = readStateFromDisk(id);
    if (expectedVersion !== undefined && expectedVersion !== null) {
      const expected = Number(expectedVersion);
      if (!Number.isInteger(expected) || expected !== current.version) {
        throw new AppLifecycleError('VERSION_CONFLICT', '应用状态已被其他人修改，请刷新后重试', 409, {
          current,
          expectedVersion
        });
      }
    }

    const next = cloneState(current);
    if (Object.prototype.hasOwnProperty.call(patch, 'status')) {
      const status = patch.status;
      if (!VALID_STATUSES.has(status)) throw new AppLifecycleError('INVALID_PARAM', '非法应用状态');
      next.status = status;
      next.desiredStatus = status;
      if (status === 'enabled' && current.status === 'uninstalled') next.installedAt = new Date().toISOString();
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'effectiveStatus')) {
      const effective = patch.effectiveStatus;
      if (!VALID_STATUSES.has(effective)) throw new AppLifecycleError('INVALID_PARAM', '非法生效状态');
      next.effectiveStatus = effective;
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'builtin')) next.builtin = patch.builtin === true;
    /* 业务版本允许显式传 null 清空（卸载/回滚时用），不做真值兜底 */
    if (Object.prototype.hasOwnProperty.call(patch, 'appVersion')) next.appVersion = patch.appVersion;
    if (Object.prototype.hasOwnProperty.call(patch, 'installedAt')) next.installedAt = patch.installedAt || null;
    if (patch.overrides && typeof patch.overrides === 'object') {
      next.overrides = { ...next.overrides, ...patch.overrides };
    }

    const now = new Date().toISOString();
    next.version = current.version + 1;
    next.updatedAt = now;
    next.updatedBy = updatedBy == null ? null : String(updatedBy);
    next.pendingRestart = computePendingRestart(next);
    next.lastOperation = {
      type: operation,
      from: current.status,
      to: next.status,
      version: next.version,
      reason: String(reason || ''),
      by: next.updatedBy,
      at: now
    };

    writeStateToDisk(id, next);
    stateCache.set(id, cloneState(next));

    /* 只要产生待重启变更就落请求标记；真正的重启由人工或部署钩子决定 */
    if (next.pendingRestart) {
      await requestRestart({ reason: `${operation}:${id}`, apps: [id] });
    }
    return cloneState(next);
  });
}

export {
  AppLifecycleError,
  LIFECYCLE_ROOT,
  RESTART_MARKER,
  VALID_STATUSES,
  stateFileOf,
  defaultState,
  normalizeState,
  getAppState,
  listAppStates,
  computePendingRestart,
  mergeOverrides,
  updateAppState,
  initializeAppLifecycleOnBoot,
  writeRestartMarker,
  requestRestart,
  setRestartHook,
  isRestartRequested
};

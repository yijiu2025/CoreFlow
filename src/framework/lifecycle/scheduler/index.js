/**
 * 统一定时任务调度器
 *
 * 集中管理后台定时任务（session 清理、未来可扩展其他维护任务）。
 * 任务频率与开关从 data/scheduler_config.json 读取（参考 firewall_config.json 的本地文件模式）。
 *
 * 设计：
 * - tasks/ 目录下每个文件导出一个任务工厂 { name, run(app) }，调度器按 config 启动
 * - 每个任务独立 interval，config 可单独开关/调频率
 * - 优雅关闭：onClose 清所有定时器，防进程退出时悬挂
 * - 任务异常不互不影响：单个任务失败只记日志，不影响其他任务
 *
 * ── 多实例语义（2026-09-19 新增）──
 * 原实现只有进程内 setInterval，**无任何互斥** → N 个实例每个周期执行 N 次。
 * 这类问题不报错，只表现为"数据库负载莫名变高"，且任务一旦带副作用（发通知/对账）
 * 就会产生 N 份重复数据。
 *
 * 现改为：执行前抢一把**周期锁**（分布式锁，TTL = 任务周期）。
 * - TTL = 周期，意味着锁覆盖整个周期 → 一个周期内全集群只有抢到锁的实例执行；
 * - 锁**故意不主动释放** —— 若在任务结束后释放，下一个实例的定时器会立刻抢到并重复执行，
 *   等于没加锁。让它按 TTL 自然过期，正好对应"下一个周期"。
 * - 未配置 Redis（单实例部署）→ 保持原有行为，每次都执行；
 * - Redis 已配置但**不可达** → 跳过本轮并告警，**不回退到本地执行**：
 *   回退会在多实例下造成重复执行，而重复执行的危害大于"某一轮不执行"。
 *
 * @author yijiu2025
 * @since 2026-09-03
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { C } from '../../../utils/index.js';
import { createLogger } from '../../support/log/index.js';
import { createLock } from '../../persistence/redis/lock-store.js';
import { isRedisConfigured } from '../../persistence/redis/utils.js';
import { dataFile } from '../../config/paths.js';
import { sanitizeSchedulerConfig } from './config-spec.js';

const log = createLogger('framework.scheduler.index');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONFIG_PATH = dataFile('scheduler_config.json');

/** 默认配置（文件缺失或字段缺失时兜底） */
const DEFAULT_CONFIG = {
  enabled: true,
  tasks: {
    'session-cleanup': { enabled: true, intervalHours: 24, retentionDays: 90 },
    // 到期注销：把缓冲期已满的申请正式执行（清理该用户在各应用的数据）
    'deactivation-execute': { enabled: true, intervalHours: 1, retentionDays: 7 },
    // 审计日志保留：默认 365 天、每批 1000 行，避免 audit_logs 无限增长；
    // 运维可在 data/scheduler_config.json 调 retentionDays 或设 enabled:false 关闭。
    'audit-log-cleanup': { enabled: true, intervalHours: 24, retentionDays: 365, batchSize: 1000 }
  }
};

/**
 * 读取配置文件，缺失字段用 DEFAULT_CONFIG + 应用级 defaultTasks 兜底。
 *
 * 优先级：data/scheduler_config.json > 应用传入的 defaultTasks > 框架内置 DEFAULT_CONFIG。
 * 应用级默认配置由调用方（src/app.js）注入，框架本身不感知任何具体业务任务。
 */
function loadConfig(defaultTasks = {}) {
  const baseTasks = { ...DEFAULT_CONFIG.tasks, ...defaultTasks };
  try {
    if (!fs.existsSync(CONFIG_PATH)) return { ...DEFAULT_CONFIG, tasks: baseTasks };
    const raw = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8'));

    // 值级校验（2026-11-05）：非法字段丢弃 → 下面的浅合并会用默认值补回。
    // 典型坏值：`intervalHours: "abc"` → intervalMs = NaN → 定时器立刻触发并空转，
    // 日志却只说"任务已启动，间隔 abch"，排查时看不出任何异常。
    const sanitized = sanitizeSchedulerConfig(raw);
    if (sanitized.problems.length > 0) {
      log.warn(
        `⚠️ [Scheduler] ${CONFIG_PATH} 里有 ${sanitized.problems.length} 处配置不合法，已按默认值处理：` +
          `${sanitized.problems.map(p => `${p.key}（${p.message}）`).join('；')}`
      );
    }

    // 浅合并顶层 + 每个 task 浅合并默认值
    const tasks = { ...baseTasks };
    for (const [key, val] of Object.entries(sanitized.value.tasks)) {
      tasks[key] = { ...tasks[key], ...val };
    }
    // tasks 放在最后：sanitized.value 里的同名键（原样保留的空对象）不能盖掉合并结果
    return { ...DEFAULT_CONFIG, ...sanitized.value, tasks };
  } catch (err) {
    log.error(`❌ [Scheduler] ${C.red}读取配置失败，用默认值${C.reset}`, err);
    return DEFAULT_CONFIG;
  }
}

/**
 * 派生"本周期锁"的键名（**唯一来源**）
 *
 * 为什么单独抽成函数：`scripts/verify/lock-mutex.mjs` 的关卡要按同一个名字去读 PTTL，
 * 两边各写一份公式的后果是"锁改个名，关卡静默变红"（2026-11-08 真实发生：
 * 加 `:p<周期>` 后关卡还在查旧键，PTTL 返回 -2，看起来像"锁没建起来"）。
 *
 * `at` 可显式传入：验证脚本用它复现**子进程当时**算出的周期序号，
 * 避免父进程读 PTTL 时已经跨过周期边界（周期 3s 时跨界的概率约 1/3000，但足以偶发变红）。
 *
 * @param {string} taskKey - 任务名
 * @param {number} intervalMs - 任务周期（毫秒）；0 表示无周期
 * @param {number} [at=Date.now()] - 计算周期序号所用的时间点（epoch ms）
 * @returns {string} 锁名（不含 lock-store 的 `lock:` 前缀）
 */
function periodLockKey(taskKey, intervalMs, at = Date.now()) {
  const period = intervalMs > 0 ? Math.floor(at / intervalMs) : 0;
  return `scheduler:${taskKey}:p${period}`;
}

/**
 * 抢本轮的周期锁
 *
 * @param {string} taskKey - 任务名（锁粒度）
 * @param {number} intervalMs - 任务周期（毫秒），同时作为锁的 TTL
 * @param {number} [at=Date.now()] - 周期序号的计算时间点（验证脚本用于复现同一把锁）
 * @returns {Promise<boolean>} true = 本实例获得本周期执行权
 */
async function acquirePeriodLock(taskKey, intervalMs, at = Date.now()) {
  if (!isRedisConfigured()) return true; // 单实例部署：不引入锁语义

  try {
    // 🔴 锁 TTL 必须显著大于任务周期：任务一旦跑超周期锁就过期，
    // 其他实例可并发执行同一任务（重复执行）。取 2 倍周期作为安全余量。
    const lockTtl = Math.max(intervalMs * 2, intervalMs + 60_000);
    // 🔴 锁名必须带**周期序号**（2026-11-08 修复）
    //
    // 旧实现用固定名 `scheduler:<task>` + TTL=2×周期 + 从不释放 ⇒ 同一实例在下一个 tick
    // （间隔 1 个周期）抢锁必然失败并被跳过，实际执行频率变成配置值的一半
    // （intervalHours:24 实际 48 小时一次），单实例部署看不出来。
    // 每个周期一把独立锁后：同一周期内全集群只有一个实例执行，下一个周期自动换新键，
    // 不需要提前释放（释放反而会让错峰的实例在同一周期内重复执行）。
    const lock = createLock(periodLockKey(taskKey, intervalMs, at), { ttl: lockTtl });
    return await lock.tryAcquire();
  } catch (err) {
    // 已配置但不可达 → 跳过，不回退。回退执行在多实例下会重复跑任务。
    log.warn(
      `⚠️ [Scheduler] ${C.yellow}任务 [${taskKey}] 获取分布式锁失败，跳过本轮（不重复执行）${C.reset}: ${err.message}`
    );
    return false;
  }
}

/**
 * 执行单个任务：先抢周期锁，抢到才跑
 *
 * @param {object} params
 * @param {string} params.taskKey - 任务名
 * @param {object} params.taskFactory - 任务工厂（需含 run 方法）
 * @param {object} params.taskConfig - 任务配置
 * @param {number} params.intervalMs - 任务周期
 * @param {object} params.app - Fastify 实例
 * @returns {Promise<void>}
 */
async function executeTask({ taskKey, taskFactory, taskConfig, intervalMs, app }) {
  const acquired = await acquirePeriodLock(taskKey, intervalMs);
  if (!acquired) {
    log.info(`ℹ️ [Scheduler] ${C.dim}任务 [${taskKey}] 本周期已由其他实例执行，跳过${C.reset}`);
    return;
  }
  await taskFactory.run(app, taskConfig);
}

/**
 * 启动调度器：扫描 tasks/ 目录，按 config 启用并启动每个任务
 * @param {object} app Fastify 实例
 * @param {{ defaultTasks?: Record<string, object> }} [options] 应用级默认任务配置
 */
async function startScheduler(app, options = {}) {
  const config = loadConfig(options.defaultTasks);
  if (!config.enabled) {
    log.info(`ℹ️ [Scheduler] ${C.cyan}调度器已禁用（config.enabled=false）${C.reset}`);
    return;
  }

  const tasksDir = path.resolve(__dirname, 'tasks');
  if (!fs.existsSync(tasksDir)) {
    log.info(`ℹ️ [Scheduler] ${C.cyan}tasks/ 目录不存在，跳过任务加载${C.reset}`);
    return;
  }

  const timers = [];

  /**
   * 启动一个任务（内置任务与应用级任务共用）
   *
   * @param {string} taskKey 任务名（同时是 tasks/ 下的文件名、配置键与锁粒度）
   * @param {string} fileUrl 模块地址
   * @returns {Promise<void>}
   */
  const launch = async (taskKey, fileUrl) => {
    const taskConfig = config.tasks[taskKey];

    // 配置里没这个任务或 disabled → 跳过
    if (!taskConfig || taskConfig.enabled === false) {
      log.info(`ℹ️ [Scheduler] ${C.cyan}任务 [${taskKey}] 已禁用，跳过${C.reset}`);
      return;
    }

    try {
      const { default: taskFactory } = await import(fileUrl);
      if (!taskFactory || typeof taskFactory.run !== 'function') {
        log.warn(`⚠️ [Scheduler] ${C.yellow}任务 [${taskKey}] 未导出 run 函数，跳过${C.reset}`);
        return;
      }

      const intervalMs = (taskConfig.intervalHours || 24) * 60 * 60 * 1000;
      // 锁的获取与释放都在 executeTask 内部完成，这里只负责"不要让异常逃逸成 unhandledRejection"
      const run = () => {
        executeTask({ taskKey, taskFactory, taskConfig, intervalMs, app }).catch(err => {
          log.error(`❌ [Scheduler] ${C.red}任务 [${taskKey}] 执行失败${C.reset}`, err);
        });
      };

      // 启动后立即跑一次（清理积累的孤儿），再按间隔跑。
      // 多实例下这次"立即跑"同样受周期锁保护 —— 滚动发布时只有第一个实例会执行。
      run();
      const timer = setInterval(run, intervalMs);
      timers.push(timer);
      log.info(`✅ [Scheduler] ${C.green}任务 [${taskKey}] 已启动，间隔 ${taskConfig.intervalHours}h${C.reset}`);
    } catch (err) {
      log.error(`❌ [Scheduler] ${C.red}任务 [${taskKey}] 加载失败${C.reset}`, err);
    }
  };

  for (const entry of fs.readdirSync(tasksDir, { withFileTypes: true })) {
    if (!entry.name.endsWith('.js')) continue;
    await launch(entry.name.replace(/\.js$/, ''), pathToFileURL(path.join(tasksDir, entry.name)).href);
  }

  /*
   * 应用级任务：`src/app/<app>/scheduler/*.js`
   *
   * 为什么在这里而不是 tasks/：任务体要用应用自己的 DAO / service（如注销清理），
   * 而 framework 不许反向依赖 src/app（本项目至今零反向引用）。让框架按约定"发现"
   * 应用提供的任务文件，逻辑留在应用里，依赖方向不变。
   *
   * 任务名 = 文件名（与内置任务同一套配置键、同一把周期锁），文件里导出
   * `{ run(app, taskConfig) }` 即可。
   */
  const appsDir = path.resolve(__dirname, '../../../app');
  if (fs.existsSync(appsDir)) {
    for (const appEntry of fs.readdirSync(appsDir, { withFileTypes: true })) {
      if (!appEntry.isDirectory()) continue;
      const appTaskDir = path.join(appsDir, appEntry.name, 'scheduler');
      if (!fs.existsSync(appTaskDir)) continue;
      for (const entry of fs.readdirSync(appTaskDir, { withFileTypes: true })) {
        if (!entry.name.endsWith('.js')) continue;
        await launch(entry.name.replace(/\.js$/, ''), pathToFileURL(path.join(appTaskDir, entry.name)).href);
      }
    }
  }

  // 优雅关闭：清所有定时器（分布式锁不释放，按 TTL 自然过期）
  app.addHook('onClose', async () => {
    timers.forEach(t => clearInterval(t));
    log.info(`🛑 [Scheduler] ${C.cyan}所有定时任务已停止${C.reset}`);
  });
}

// ── 导出 ──
// acquirePeriodLock / executeTask 一并导出：它们是"多实例下是否重复执行"的**全部决策逻辑**，
// 必须能被独立测试。若只导出 startScheduler，验证这一点就得去驱动真实定时器 + 真实 Redis，
// 那类测试要么被跳过、要么慢到没人跑，最终等于没有覆盖。
// periodLockKey 同样导出：验证脚本要按**同一个名字**读锁（见该函数注释里的踩坑记录）。
export { startScheduler, acquirePeriodLock, executeTask, periodLockKey, DEFAULT_CONFIG };

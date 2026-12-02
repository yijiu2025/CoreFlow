/**
 * 防火墙遥测存储（framework 层：进程内累加 + 统计分布 + Redis 跨实例汇聚 + 落盘）
 *
 * ── 为什么住在 framework ──
 * 防护核心（`engine/pipeline.js`）在热路径上通过 `telemetry-sink.js` 抛出记录事件，
 * 但 sink 只持有函数引用，本身不存数据。遥测是防护核心自身的可观测能力，
 * 记录在哪产生、怎么累加都应当同层，只有展示属于 app。
 *
 * ── 存储策略（刻意的取舍） ──
 *   ① 热路径只做几次 Map 自增 + 一次数组入队，不碰磁盘、不拼 JSON；
 *   ② 单进程内存态，定时（默认 10s）原子落盘，进程退出前再刷一次；
 *   ③ 读失败/写失败一律只告警 —— 遥测坏了不能让防护停摆；
 *   ④ 明细只保留最近 N 条（默认 500），累计计数与分布表单独持久化。
 *
 * ── 统计分布表（2026-12-02 自旧独立项目迁入） ──
 * regionStats / pathStats / ipStats 让管理后台能画出地域排行、高频路径、攻击 IP。
 * 这三张表的 key **由请求决定**（扫描器随便打 /a1、/a2… 都是新 key），
 * 攻击者可触发资源消耗，因此按「计数最高的前 N 条」自限。
 *
 * ── 跨实例汇聚 ──
 * 本地同步累加的同时维护「未刷写增量」，周期性批量写入 Redis（MULTI 一次往返）；
 * 读取侧用「Redis 全量 + 本实例未刷写增量」合并出全局视图。Redis 不可用时
 * 全部退回本实例视图，功能降级不报错。
 *
 * @author yijiu2025
 * @since 2026-11-21 自 app/firewall/data/store.js 上收最小可用子集
 * @since 2026-12-02 补全统计分布、挑战链路指标与 Redis 跨实例汇聚
 */
import fs from 'node:fs';
import path from 'node:path';
import { dataFile } from '../../../config/paths.js';
import { registerRecordSink } from '../telemetry-sink.js';
import {
  drainChallengeMetrics,
  mergeChallengeMetrics,
  peekChallengeMetrics,
  summarizeChallengeFields
} from '../challenge/index.js';
import { flushStatsDelta, readAggregatedStats, resetAggregatedStats, redisAvailable } from './stats-redis.js';
import { createLogger } from '../../../support/log/index.js';

const log = createLogger('framework.firewall.telemetry');

/** 明细环形缓冲上限（累计计数不受此限制） */
const MAX_RECORDS = 500;

/** 统计分布表上限（攻击者可触发的 key 增长，必须有界） */
const MAX_IP_STATS = 2000;
const MAX_PATH_STATS = 500;
/** 地域分布表上限（region-city 组合，攻击者可经代理/伪造地域放大 key 数） */
const MAX_REGION_STATS = 500;
/** 路径 key 的最大长度（超长 URL 不配当 key） */
const MAX_PATH_KEY_LEN = 200;

/** 落盘周期（毫秒）；`unref` 后不阻塞进程退出 */
const FLUSH_INTERVAL_MS = 10_000;
/** Redis 增量刷写周期（毫秒） */
const STATS_FLUSH_INTERVAL = 3000;

/**
 * 统计文件（仓库根 data/，缺失时自动创建）
 *
 * `FW_TRAFFIC_STATS_FILE` 是**测试专用**覆盖（与历史约定同名）：测试必须写临时文件，
 * 否则跑一次单测就会把真实的累计计数覆盖成夹具数据。
 */
const STATS_FILE = process.env.FW_TRAFFIC_STATS_FILE
  ? path.resolve(process.env.FW_TRAFFIC_STATS_FILE)
  : dataFile('traffic_stats.json');

/** 进程内状态 */
const state = {
  totalRequests: 0,
  totalBlocked: 0,
  /** @type {object[]} */
  records: [],
  /** @type {NodeJS.Timeout|null} */
  timer: null,
  /** 是否已从磁盘恢复过（避免重复覆盖内存中的实时值） */
  hydrated: false,
  /** 落盘失败只告警一次，避免每周期刷屏 */
  flushWarned: false
};

/** 统计分布表 */
const regionStats = new Map();
const pathStats = new Map();
const ipStats = new Map();

/**
 * 本实例「尚未刷写到 Redis」的统计增量
 *
 * 只有 Redis 可用时才会累加；聚合读取 = Redis 全量 + 这份增量；刷写成功后清空。
 * 刷写失败时原样放回，下个周期重试 —— 增量不丢、也不重复计。
 */
const pendingDelta = {
  requests: 0,
  blocked: 0,
  regions: new Map(),
  paths: new Map(),
  ips: new Map(),
  /** 按时间正序追加 */
  records: []
};

let statsFlushTimer = null;
let statsFlushing = false;

/** 只保留计数最高的 cap 条；兼容 number 与 `{count}` 两种值形态 */
function pruneToTop(map, cap) {
  if (map.size <= cap) return;
  const weight = v => (typeof v === 'number' ? v : Number(v?.count) || 0);
  const kept = [...map.entries()].sort((a, b) => weight(b[1]) - weight(a[1])).slice(0, cap);
  map.clear();
  for (const [k, v] of kept) map.set(k, v);
}

function hasPendingStats() {
  return (
    pendingDelta.requests > 0 ||
    pendingDelta.blocked > 0 ||
    pendingDelta.regions.size > 0 ||
    pendingDelta.paths.size > 0 ||
    pendingDelta.ips.size > 0 ||
    pendingDelta.records.length > 0 ||
    Object.keys(peekChallengeMetrics()).length > 0
  );
}

function clearPendingDelta() {
  pendingDelta.requests = 0;
  pendingDelta.blocked = 0;
  pendingDelta.regions.clear();
  pendingDelta.paths.clear();
  pendingDelta.ips.clear();
  pendingDelta.records.length = 0;
}

/** 刷写前快照；失败时用 restoreDelta 放回 */
function takeDelta() {
  const delta = {
    requests: pendingDelta.requests,
    blocked: pendingDelta.blocked,
    regions: new Map(pendingDelta.regions),
    paths: new Map(pendingDelta.paths),
    ips: new Map(pendingDelta.ips),
    records: [...pendingDelta.records],
    challenge: drainChallengeMetrics()
  };
  clearPendingDelta();
  return delta;
}

function restoreDelta(delta) {
  pendingDelta.requests += delta.requests;
  pendingDelta.blocked += delta.blocked;
  for (const [k, v] of delta.regions) pendingDelta.regions.set(k, (pendingDelta.regions.get(k) || 0) + v);
  for (const [k, stat] of delta.paths) {
    const cur = pendingDelta.paths.get(k) || { path: stat.path, count: 0, apiName: stat.apiName };
    cur.count += stat.count;
    if (!cur.apiName && stat.apiName) cur.apiName = stat.apiName;
    pendingDelta.paths.set(k, cur);
  }
  for (const [k, v] of delta.ips) pendingDelta.ips.set(k, (pendingDelta.ips.get(k) || 0) + v);
  pendingDelta.records.unshift(...delta.records);
  // 挑战计数放回（一次刷写失败不能永久丢一段统计）
  mergeChallengeMetrics(delta.challenge);
}

/** 把未刷写增量批量写入 Redis（失败原样放回，下个周期重试） */
async function flushPendingStats() {
  if (statsFlushing) return;
  statsFlushing = true;
  try {
    while (hasPendingStats()) {
      const delta = takeDelta();
      const ok = await flushStatsDelta(delta);
      if (!ok) {
        restoreDelta(delta);
        break;
      }
    }
  } finally {
    statsFlushing = false;
  }
}

function scheduleStatsFlush() {
  if (statsFlushTimer || !redisAvailable()) return;
  statsFlushTimer = setTimeout(() => {
    statsFlushTimer = null;
    flushPendingStats().catch(err => {
      log.warn(`⚠️ [Firewall] 统计增量刷写 Redis 失败: ${err.message}`);
    });
  }, STATS_FLUSH_INTERVAL);
  statsFlushTimer.unref?.();
}

function stopStatsFlushTimer() {
  if (statsFlushTimer) {
    clearTimeout(statsFlushTimer);
    statsFlushTimer = null;
  }
}

/**
 * 从磁盘恢复累计计数、最近明细与统计分布
 *
 * 文件缺失 / 格式错误都按「从零开始」处理：首次部署本来就没有这个文件。
 */
function hydrate() {
  if (state.hydrated) return;
  state.hydrated = true;
  try {
    if (!fs.existsSync(STATS_FILE)) return;
    const raw = JSON.parse(fs.readFileSync(STATS_FILE, 'utf-8'));
    const totalRequests = Number(raw?.totalRequests);
    const totalBlocked = Number(raw?.totalBlocked);
    if (Number.isFinite(totalRequests) && totalRequests >= 0) state.totalRequests = totalRequests;
    if (Number.isFinite(totalBlocked) && totalBlocked >= 0) state.totalBlocked = totalBlocked;
    if (Array.isArray(raw?.records)) {
      // 兼容旧文件（历史上限 1000）：只取尾部，且过滤掉非对象项
      state.records = raw.records.filter(r => r && typeof r === 'object').slice(-MAX_RECORDS);
    }
    (raw?.regionStats || []).forEach(([k, v]) => regionStats.set(k, v));
    (raw?.pathStats || []).forEach(([k, v]) => pathStats.set(k, v));
    (raw?.ipStats || []).forEach(([k, v]) => ipStats.set(k, v));
    // 恢复的历史文件可能来自上限更松的旧版本；读入后统一裁剪，别把旧的无界数据带进内存
    if (regionStats.size > MAX_REGION_STATS) pruneToTop(regionStats, MAX_REGION_STATS);
    if (pathStats.size > MAX_PATH_STATS) pruneToTop(pathStats, MAX_PATH_STATS);
    if (ipStats.size > MAX_IP_STATS) pruneToTop(ipStats, MAX_IP_STATS);
  } catch (err) {
    log.warn(`⚠️ [Firewall] 遥测文件读取失败，从零开始统计: ${err.message}`);
  }
}

/**
 * 接收一条遥测记录（sink 调用，热路径）
 *
 * 只做纯内存操作，任何异常都在 sink 层被吞掉；这里再包一层是为了让「单条坏记录」
 * 不影响后续计数。
 */
function pushRecord(record) {
  if (!record || typeof record !== 'object') return;
  state.totalRequests += 1;
  if (record.blocked) state.totalBlocked += 1;

  // PII 脱敏：URL 只保留路径，剔除查询串（OAuth code/token、H5 签名等不能落盘/进 Redis）
  if (typeof record.url === 'string') record.url = record.url.split('?')[0];

  state.records.push(record);
  if (state.records.length > MAX_RECORDS) {
    state.records.splice(0, state.records.length - MAX_RECORDS);
  }

  // 地域统计
  const regionKey = `${record.region || '未知'}-${record.city || '未知'}`;
  regionStats.set(regionKey, (regionStats.get(regionKey) || 0) + 1);
  if (regionStats.size > MAX_REGION_STATS) pruneToTop(regionStats, MAX_REGION_STATS);

  // 路径统计：优先 apiKey，其次沿用已登记 apiName 的路径键，否则用路径基名
  const pathBase = (record.url?.split('?')[0] || '/').slice(0, MAX_PATH_KEY_LEN);
  let apiIdentifier = record.apiKey || pathBase;
  if (!record.apiKey) {
    for (const [key, stat] of pathStats.entries()) {
      if (stat.path === pathBase && stat.apiName) {
        apiIdentifier = key;
        break;
      }
    }
  } else if (pathStats.has(pathBase) && pathBase !== record.apiKey) {
    const oldStat = pathStats.get(pathBase);
    const currentStat = pathStats.get(record.apiKey) || {
      path: pathBase,
      count: 0,
      apiName: record.apiKey
    };
    currentStat.count += oldStat.count;
    pathStats.set(record.apiKey, currentStat);
    pathStats.delete(pathBase);
    apiIdentifier = record.apiKey;
  }
  if (!pathStats.has(apiIdentifier)) {
    pathStats.set(apiIdentifier, { path: pathBase, count: 0, apiName: record.apiKey || null });
  }
  const pStat = pathStats.get(apiIdentifier);
  pStat.count++;
  if (!pStat.apiName && record.apiKey) pStat.apiName = record.apiKey;
  pathStats.set(apiIdentifier, pStat);

  if (record.ip) ipStats.set(record.ip, (ipStats.get(record.ip) || 0) + 1);

  // 自限：超过上限只保留计数最高的部分
  if (ipStats.size > MAX_IP_STATS) pruneToTop(ipStats, MAX_IP_STATS);
  if (pathStats.size > MAX_PATH_STATS) pruneToTop(pathStats, MAX_PATH_STATS);

  // 跨实例汇聚：只在 Redis 可用时维护增量
  if (redisAvailable()) {
    pendingDelta.requests++;
    if (record.blocked) pendingDelta.blocked++;
    pendingDelta.regions.set(regionKey, (pendingDelta.regions.get(regionKey) || 0) + 1);
    if (pendingDelta.regions.size > MAX_REGION_STATS) pruneToTop(pendingDelta.regions, MAX_REGION_STATS);

    let pendingApiId = record.apiKey || pathBase;
    if (!record.apiKey) {
      for (const [key, stat] of pendingDelta.paths.entries()) {
        if (stat.path === pathBase && stat.apiName) {
          pendingApiId = key;
          break;
        }
      }
    }
    const pendingStat = pendingDelta.paths.get(pendingApiId) || {
      path: pathBase,
      count: 0,
      apiName: record.apiKey || null
    };
    pendingStat.count++;
    if (!pendingStat.apiName && record.apiKey) pendingStat.apiName = record.apiName || record.apiKey;
    pendingDelta.paths.set(pendingApiId, pendingStat);
    if (pendingDelta.paths.size > MAX_PATH_STATS) pruneToTop(pendingDelta.paths, MAX_PATH_STATS);

    if (record.ip) {
      pendingDelta.ips.set(record.ip, (pendingDelta.ips.get(record.ip) || 0) + 1);
      if (pendingDelta.ips.size > MAX_IP_STATS) pruneToTop(pendingDelta.ips, MAX_IP_STATS);
    }
    pendingDelta.records.push(record);
    if (pendingDelta.records.length > MAX_RECORDS) {
      pendingDelta.records.splice(0, pendingDelta.records.length - MAX_RECORDS);
    }
    scheduleStatsFlush();
  }
}

/**
 * 构造统计摘要（本实例视图）
 */
function buildSummary(totals, regions, paths, ips) {
  const topRegions = [...regions.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 20)
    .map(([region, count]) => ({ region, count }));
  const topPaths = [...paths.entries()]
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, 20)
    .map(([, stat]) => ({ path: stat.path, count: stat.count, apiName: stat.apiName }));
  const topIps = [...ips.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 20)
    .map(([ip, count]) => ({ ip, count }));
  return {
    totalRequests: totals.requests,
    totalBlocked: totals.blocked,
    bufferedCount: state.records.length,
    bufferCapacity: MAX_RECORDS,
    recordLimit: MAX_RECORDS,
    topRegions,
    topPaths,
    topIps
  };
}

/** 汇总读数（本实例视图，同步） */
function getSummary() {
  return buildSummary({ requests: state.totalRequests, blocked: state.totalBlocked }, regionStats, pathStats, ipStats);
}

/** 最近明细（按时间正序，尾部是最新） */
function getRecentRecords(limit = MAX_RECORDS) {
  const n = Number.isInteger(limit) && limit > 0 ? limit : MAX_RECORDS;
  return state.records.slice(-n);
}

/** 合并 Redis 全量与本实例未刷写增量（键规则一致，不会重复计） */
function mergeAggregated(remote, pending) {
  const totals = {
    requests: (remote.totals?.requests || 0) + (pending.requests || 0),
    blocked: (remote.totals?.blocked || 0) + (pending.blocked || 0)
  };
  const regions = new Map((remote.regions || []).map(r => [r.region, r.count]));
  for (const [k, v] of pending.regions) regions.set(k, (regions.get(k) || 0) + v);
  const ips = new Map((remote.ips || []).map(r => [r.ip, r.count]));
  for (const [k, v] of pending.ips) ips.set(k, (ips.get(k) || 0) + v);
  const paths = new Map((remote.paths || []).map(p => [p.key, { path: p.path, count: p.count, apiName: p.apiName }]));
  for (const [k, stat] of pending.paths) {
    const cur = paths.get(k) || { path: stat.path, count: 0, apiName: stat.apiName };
    cur.count += stat.count;
    if (!cur.apiName && stat.apiName) cur.apiName = stat.apiName;
    paths.set(k, cur);
  }
  return { totals, regions, ips, paths };
}

/** 跨实例聚合摘要（Redis 不可用时退回本实例视图） */
async function getSummaryAggregated() {
  const local = getSummary();
  if (!redisAvailable()) return local;
  const remote = await readAggregatedStats({ recordLimit: 0 });
  if (!remote) return local;
  const merged = mergeAggregated(remote, pendingDelta);
  return buildSummary(merged.totals, merged.regions, merged.paths, merged.ips);
}

/**
 * 挑战链路聚合视图
 *
 * 合并口径：先把字段表并起来再汇总 —— 分位数/成功率不能把两个已汇总结果相加。
 * Redis 不可用时用 source='local' 标出，免得把单实例切片当成全局。
 */
async function getChallengeStatsAggregated() {
  const local = peekChallengeMetrics();
  if (!redisAvailable()) return { source: 'local', ...summarizeChallengeFields(local) };
  const remote = await readAggregatedStats({ recordLimit: 0 });
  if (!remote) return { source: 'local', ...summarizeChallengeFields(local) };
  const fields = { ...(remote.challengeFields || {}) };
  for (const [field, count] of Object.entries(local)) {
    fields[field] = (Number(fields[field]) || 0) + count;
  }
  return { source: 'redis', ...summarizeChallengeFields(fields) };
}

/** 跨实例聚合的最近记录（本实例未刷写增量比 Redis 里的都新） */
async function getRecentRecordsAggregated(limit = 100) {
  if (!redisAvailable()) return getRecentRecords(limit);
  const remote = await readAggregatedStats({ recordLimit: limit });
  if (!remote) return getRecentRecords(limit);
  const pendingNewestFirst = [...pendingDelta.records].reverse();
  return [...pendingNewestFirst, ...remote.records].slice(0, limit);
}

/** 把当前状态写入统计文件（临时文件 + rename，原子） */
function flush() {
  try {
    // 目录按实际目标文件推导：测试覆盖路径可能在临时目录，此时不该去碰仓库的 data/
    fs.mkdirSync(path.dirname(STATS_FILE), { recursive: true });
    const payload = JSON.stringify({
      records: state.records,
      totalRequests: state.totalRequests,
      totalBlocked: state.totalBlocked,
      regionStats: [...regionStats.entries()],
      pathStats: [...pathStats.entries()],
      ipStats: [...ipStats.entries()],
      updatedAt: new Date().toISOString()
    });
    const tmp = `${STATS_FILE}.tmp`;
    fs.writeFileSync(tmp, payload, 'utf-8');
    fs.renameSync(tmp, STATS_FILE);
    state.flushWarned = false;
    return true;
  } catch (err) {
    if (!state.flushWarned) {
      state.flushWarned = true;
      log.warn(`⚠️ [Firewall] 遥测落盘失败（仅告警一次）: ${err.message}`);
    }
    return false;
  }
}

/** 启动遥测接收（幂等） */
function startTelemetry() {
  hydrate();
  registerRecordSink(pushRecord);
  if (state.timer) return;
  state.timer = setInterval(flush, FLUSH_INTERVAL_MS);
  state.timer.unref?.();
}

/** 停止遥测接收并落盘（幂等） */
async function stopTelemetry() {
  if (state.timer) {
    clearInterval(state.timer);
    state.timer = null;
  }
  stopStatsFlushTimer();
  try {
    await flushPendingStats();
  } catch (err) {
    log.warn(`⚠️ [Firewall] 关闭前刷写 Redis 增量失败: ${err.message}`);
  }
  flush();
}

/** 清空统计（测试 / 运维复位用） */
async function clearAll() {
  state.totalRequests = 0;
  state.totalBlocked = 0;
  state.records = [];
  regionStats.clear();
  pathStats.clear();
  ipStats.clear();
  clearPendingDelta();
  try {
    await resetAggregatedStats();
  } catch (err) {
    log.warn(`⚠️ [Firewall] 清空 Redis 聚合统计失败: ${err.message}`);
  }
  flush();
}

/** 复位内存计数（测试用，不清磁盘） */
function resetTelemetry() {
  state.totalRequests = 0;
  state.totalBlocked = 0;
  state.records = [];
  regionStats.clear();
  pathStats.clear();
  ipStats.clear();
  clearPendingDelta();
  state.hydrated = false;
}

/** 测试驱动用：返回三张分布表的当前键数（用于验证上限，非公开 API） */
function __test__statsSizes() {
  return { regions: regionStats.size, paths: pathStats.size, ips: ipStats.size };
}

export {
  startTelemetry,
  stopTelemetry,
  resetTelemetry,
  hydrate,
  getSummary,
  getRecentRecords,
  getSummaryAggregated,
  getChallengeStatsAggregated,
  getRecentRecordsAggregated,
  clearAll,
  flush,
  MAX_RECORDS,
  FLUSH_INTERVAL_MS,
  STATS_FILE,
  // 测试驱动用：非公开 API
  flushPendingStats as __test__flushStats,
  stopStatsFlushTimer as __test__stopStatsFlushTimer,
  __test__statsSizes
};

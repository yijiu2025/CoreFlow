/**
 * 防火墙遥测统计汇聚（framework 层：Redis 跨实例聚合）
 *
 * 从旧独立项目 `app/firewall/data/stats-redis.js` 迁入。当前仓的 framework 层已经
 * 具备同源的 `util/redis.js` 与 `challenge/metrics.js`，只是缺这个消费者 ——
 * 遥测升级后由 `telemetry/store.js` 在刷写周期里调用，把「本实例未刷写增量」
 * 批量汇入 Redis，读取侧再合并出全局视图。
 *
 * 解决什么问题：totalRequests / totalBlocked / regionStats / pathStats / ipStats
 * 都是进程内变量。多实例部署时面板上的「总请求数」「Top 地域」只是处理该请求的
 * 那个实例的切片 —— 数字偏小且随负载均衡漂移，会误导运营判断。
 *
 * 为什么不逐请求写 Redis：`pushRecord` 在请求热路径上。累加留在内存（零额外开销），
 * 只把增量按周期批量写入（MULTI 一次往返）。
 *
 * key 布局（fw: 前缀之后）：
 *   stats:totals     hash  requests / blocked
 *   stats:region     hash  regionKey → count
 *   stats:path       hash  apiKey → count
 *   stats:pathmeta   hash  apiKey → JSON {path, apiName}
 *   stats:ip         hash  ip → count
 *   stats:records    list  JSON 记录（最新在最左）
 *   stats:challenge  hash  挑战链路枚举维度 → count
 *
 * @author yijiu2025
 * @since 2026-12-02 自旧独立项目迁入
 */
import { store, full, redisAvailable } from '../util/redis.js';
import { summarizeChallengeFields } from '../challenge/index.js';
import { createLogger } from '../../../support/log/index.js';

const log = createLogger('framework.firewall.telemetry.stats-redis');

/** 记录列表保留条数，与 telemetry/store.js 的环形缓冲区容量保持一致 */
const STATS_RECORDS_MAX = 1000;

/** 统计相关的相对 key（store 会自动补 fw: 前缀） */
const STATS_KEY = {
  totals: 'stats:totals',
  region: 'stats:region',
  path: 'stats:path',
  pathMeta: 'stats:pathmeta',
  ip: 'stats:ip',
  records: 'stats:records',
  challenge: 'stats:challenge'
};

/**
 * 把一批统计增量写入 Redis（一次 MULTI 往返）
 *
 * @param {object} delta
 * @param {number} delta.requests
 * @param {number} delta.blocked
 * @param {Map<string, number>} delta.regions
 * @param {Map<string, {path: string, count: number, apiName: string|null}>} delta.paths
 * @param {Map<string, number>} delta.ips
 * @param {object[]} delta.records 时间正序
 * @param {Object<string, number>} [delta.challenge] 挑战链路计数（field → count）
 * @returns {Promise<boolean>} 是否写入成功
 */
async function flushStatsDelta(delta) {
  if (!redisAvailable()) return false;

  const challengeFields = delta.challenge && typeof delta.challenge === 'object' ? Object.entries(delta.challenge) : [];
  const hasCounters =
    delta.requests > 0 ||
    delta.blocked > 0 ||
    delta.regions.size > 0 ||
    delta.paths.size > 0 ||
    delta.ips.size > 0 ||
    challengeFields.length > 0;
  const hasRecords = delta.records.length > 0;
  if (!hasCounters && !hasRecords) return true;

  try {
    if (hasCounters) {
      await store().call(client => {
        const pipe = client.multi();
        if (delta.requests > 0) pipe.hIncrBy(full(STATS_KEY.totals), 'requests', delta.requests);
        if (delta.blocked > 0) pipe.hIncrBy(full(STATS_KEY.totals), 'blocked', delta.blocked);
        for (const [k, v] of delta.regions) pipe.hIncrBy(full(STATS_KEY.region), k, v);
        for (const [k, v] of delta.ips) pipe.hIncrBy(full(STATS_KEY.ip), k, v);
        for (const [k, stat] of delta.paths) {
          pipe.hIncrBy(full(STATS_KEY.path), k, stat.count);
          if (stat.apiName) {
            pipe.hSetNX(full(STATS_KEY.pathMeta), k, JSON.stringify({ path: stat.path, apiName: stat.apiName }));
          }
        }
        for (const [field, count] of challengeFields) {
          if (Number(count) > 0) pipe.hIncrBy(full(STATS_KEY.challenge), field, Number(count));
        }
        return pipe.exec();
      });
    }

    if (hasRecords) {
      await store().call(client => {
        // 时间正序直接 LPUSH：Redis 逐个插到头部，push([旧, 新]) 得到 [新, 旧]，
        // 最新自然在最左，不需要反转。
        const payload = delta.records.map(r => JSON.stringify(r));
        const pipe = client.multi();
        pipe.lPush(full(STATS_KEY.records), payload);
        pipe.lTrim(full(STATS_KEY.records), 0, STATS_RECORDS_MAX - 1);
        return pipe.exec();
      });
    }
    return true;
  } catch (err) {
    log.warn(`⚠️ [FirewallTelemetry] 统计增量汇聚失败：${err.message}`);
    return false;
  }
}

/**
 * 读取全局聚合统计
 *
 * @param {object} [options]
 * @param {number} [options.recordLimit=100] 0 表示只要总数不要明细
 * @returns {Promise<object|null>} Redis 不可用或失败返回 null（调用方退回本实例视图）
 */
async function readAggregatedStats({ recordLimit = 100 } = {}) {
  if (!redisAvailable()) return null;

  try {
    const wantRecords = recordLimit > 0;
    const [totals, regions, pathCounts, pathMetas, ips, challengeCounts, recordCount, rawRecords] = await Promise.all([
      store().hgetall(STATS_KEY.totals),
      store().hgetall(STATS_KEY.region),
      store().hgetall(STATS_KEY.path),
      store().hgetall(STATS_KEY.pathMeta),
      store().hgetall(STATS_KEY.ip),
      store().hgetall(STATS_KEY.challenge),
      store().call(client => client.lLen(full(STATS_KEY.records))),
      wantRecords
        ? store().call(client => client.lRange(full(STATS_KEY.records), 0, recordLimit - 1))
        : Promise.resolve([])
    ]);

    const toEntries = hash =>
      Object.entries(hash || {})
        .map(([k, v]) => [k, Number(v) || 0])
        .filter(([, v]) => v > 0);

    // hgetall 返回原始字符串，必须自己 parse（store 层不做 safeParse）
    const toMeta = raw => {
      if (raw && typeof raw === 'object') return raw;
      if (typeof raw !== 'string') return null;
      try {
        return JSON.parse(raw);
      } catch {
        return null;
      }
    };

    return {
      totals: {
        requests: Number(totals?.requests) || 0,
        blocked: Number(totals?.blocked) || 0
      },
      regions: toEntries(regions)
        .sort((a, b) => b[1] - a[1])
        .map(([region, count]) => ({ region, count })),
      paths: toEntries(pathCounts)
        .sort((a, b) => b[1] - a[1])
        .map(([key, count]) => {
          const meta = toMeta(pathMetas?.[key]);
          return { key, path: meta?.path || key, count, apiName: meta?.apiName ?? null };
        }),
      ips: toEntries(ips)
        .sort((a, b) => b[1] - a[1])
        .map(([ip, count]) => ({ ip, count })),
      challenge: summarizeChallengeFields(challengeCounts || {}),
      /** 原始字段表：调用方合并本实例未刷写增量时必须用它重算（分位数不能相加已汇总结果） */
      challengeFields: challengeCounts || {},
      recordCount: Number(recordCount) || 0,
      records: (rawRecords || [])
        .map(raw => {
          try {
            return typeof raw === 'string' ? JSON.parse(raw) : raw;
          } catch {
            return null;
          }
        })
        .filter(Boolean)
    };
  } catch (err) {
    log.warn(`⚠️ [FirewallTelemetry] 读取聚合统计失败：${err.message}`);
    return null;
  }
}

/** 清空全部统计汇聚（对应遥测 clearAll） */
async function resetAggregatedStats() {
  if (!redisAvailable()) return false;
  try {
    await store().call(client => {
      const pipe = client.multi();
      for (const key of Object.values(STATS_KEY)) pipe.del(full(key));
      return pipe.exec();
    });
    return true;
  } catch (err) {
    log.warn(`⚠️ [FirewallTelemetry] 清空统计汇聚失败：${err.message}`);
    return false;
  }
}

export { flushStatsDelta, readAggregatedStats, resetAggregatedStats, STATS_KEY };
export { redisAvailable } from '../util/redis.js';

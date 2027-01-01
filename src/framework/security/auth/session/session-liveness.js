/**
 * 会话「是否真的还活着」的唯一精确口径
 *
 * ── 要解决的问题 ──
 * `session_tokens` 一行代表**一次登录**：登出、被踢、风控下线都会把 `revoked` 置 1，
 * 但**Redis 会话静默过期时 `revoked` 永远是 0**。于是"记录还在、会话早没了"的行会永久
 * 残留，设备列表把它显示成「活跃」，应用列表把它算成"在线"—— 用户看到的是一台已经
 * 不存在的设备，客服点「下线」却得到 `kicked = 0`。
 *
 * 旧实现按「最后活跃 + 最长会话 TTL」猜（`session-view.js` 的 `isStaleSession`），
 * 只能做到"宁可漏判"：短会话（30 分钟）过期后，要等 30 天才会被标成过期。
 *
 * ── 本模块的做法 ──
 * 反查 Redis：`user_sessions:<userId>` 是 sid 的 zset，其中仍能取到 `session:<sid>` 的
 * 才算活着；把活着的 sid 逐个 `sidHash` 成 DB `token` 列的值。调用方拿这个集合与行上的
 * `token` 比对，就是**精确**的存活判定，不再依赖时间推断。
 *
 * 🔴 键是**用户主键 id**（`session-refresh.js:125` 的 `String(user.id)`），不是 uid。
 * 🔴 Redis 不可用时返回 `null`（不是空集合）：空集合会让所有设备显示成"已过期"，
 *    那是把"读不到"说成了"不存在"。调用方必须回落到 TTL 推断。
 *
 * @author yijiu2025
 * @since 2026-12-08
 */
import { createLogger } from '../../../support/log/index.js';
import { sessionStore, userSessionsStore, sidHash } from './session-store.js';

const log = createLogger('framework.auth.session-liveness');

/**
 * 该用户当前仍然活着的会话（含会话数据）
 *
 * @param {number} userId 用户主键 ID
 * @returns {Promise<Array<{sid: string, token: string, session: object}>|null>} 活跃会话；Redis 不可用为 null
 */
async function listLiveSessions(userId) {
  const uid = Number(userId);
  if (!Number.isInteger(uid) || uid <= 0) return null;
  try {
    // 索引里可能残留已过期的 sid，所以逐个确认 session 键仍在
    const sids = await userSessionsStore.zRangeByScore(String(uid), '-inf', '+inf');
    const sessions = [];
    for (const sid of sids) {
      const session = await sessionStore.get(sid);
      if (!session) continue;
      sessions.push({ sid, token: sidHash(sid), session });
    }
    return sessions;
  } catch (err) {
    // 只读判定，Redis 抖动不该让设备列表整页 500
    log.warn('读取会话存活集合失败，回落到 TTL 推断', { error: err?.message });
    return null;
  }
}

/**
 * 该用户当前仍然活着的会话 token 哈希集合
 *
 * @param {number} userId 用户主键 ID
 * @returns {Promise<Set<string>|null>} `sha256(sid)` 集合；Redis 不可用为 null
 */
async function listLiveTokenHashes(userId) {
  const live = await listLiveSessions(userId);
  if (!live) return null;
  return new Set(live.map(item => item.token));
}

/**
 * Redis 活跃会话 → `session_tokens` 行形状
 *
 * 用于 DB 行缺失但 Redis 会话仍存活的情况（历史脏数据 / 清理误删后的兜底展示）。
 * `id` 由调用方按列表位置赋负数合成值，仅作前端 `v-for` key，不参与 DB 查询。
 *
 * @param {number} userId 用户主键 ID
 * @param {{token: string, session: object}} item 活跃会话项
 * @returns {object} 与 `listDeviceRows` 同形的行
 */
function liveSessionToRow(userId, item) {
  const sd = item.session || {};
  const lastActiveSec = Number(sd.lastActiveAt || sd.loginAt || 0);
  const lastActive = lastActiveSec > 0 ? new Date(lastActiveSec * 1000) : new Date();
  return {
    id: 0,
    user_id: Number(userId),
    app_id: sd.appId || '',
    device_id: sd.deviceId || null,
    device_id_original: sd.deviceId || null,
    device_fingerprint: sd.deviceFingerprint || null,
    ip: sd.ip || null,
    user_agent: sd.userAgent || '',
    last_active: lastActive,
    revoked: false,
    updated_at: lastActive,
    token: item.token,
    login_client: sd.loginClient || 'web'
  };
}

/**
 * 把 Redis 里仍活着、但 DB `session_tokens` 没有对应 token 的会话补成行
 *
 * 正常情况下 createSession 会在同一事务里写 DB 行；DB 行缺失属于异常残留
 * （例如历史数据/清理后的孤儿）。设备管理页若只看 DB 会显示「设备（0）」，
 * 但用户明明在线 —— 这里补上活跃会话，让管理员至少能看到并踢掉它。
 *
 * @param {Array<object>} rows DB 行
 * @param {number} userId 用户主键 ID
 * @param {Array<{token: string, session: object}>|null} liveSessions Redis 活跃会话
 * @returns {Array<object>} 合并后的行（新增行 id 为负数）
 */
function mergeLiveSessionRows(rows, userId, liveSessions) {
  const list = Array.isArray(rows) ? rows : [];
  if (!Array.isArray(liveSessions) || liveSessions.length === 0) return list;

  const knownTokens = new Set(list.map(row => row?.token).filter(Boolean));
  const extra = [];
  let seq = 0;
  for (const item of liveSessions) {
    if (!item?.token || knownTokens.has(item.token)) continue;
    const row = liveSessionToRow(userId, item);
    seq += 1;
    row.id = -seq;
    extra.push(row);
  }
  return extra.length ? [...list, ...extra] : list;
}

export { listLiveSessions, listLiveTokenHashes, mergeLiveSessionRows };

/**
 * 用户会话视图服务
 *
 * 从 api/user/v1/sessions.js 下沉：活跃会话列表的格式化（截断 sessionId、标记当前会话）。
 * 纯投影函数，无副作用。
 *
 * 同一 (app_id, device_id) 的重复行会合并成一条，代表行优先当前设备、否则最近活跃
 * （历史迁移把 `console` 的存量行塞进 `admin` 之后，同一台设备会留下两行）。
 *
 * `resolveStale`（存活判定，优先反查 Redis）与合并规则下沉到 framework 的 session-view，
 * 管理端共用同一份口径。
 *
 * @author yijiu
 * @since 2026-08-16
 */

import { mergeSameDeviceRows, resolveStale } from '../../../framework/security/auth/index.js';

/** 格式化会话列表为前端视图
 * @param {Array} sessions - checkMaxSessions 返回的原始会话列表
 * @param {string} [currentSid] - 当前请求的 sid cookie（用于标记 isCurrent）
 * @returns {{sessions: Array, total: number}}
 */
function formatSessionList(sessions, currentSid) {
  return {
    sessions: sessions.map(s => ({
      sessionId: s.sessionId?.substring(0, 16) + '...',
      deviceType: s.deviceType || 'browser',
      ip: s.ip,
      lastActive: s.lastActive,
      isCurrent: currentSid?.includes(s.sessionId?.substring(0, 16))
    })),
    total: sessions.length
  };
}

/**
 * 设备 ID 打码：保平台前缀 + 后缀，中间用星号替换
 *
 * WEB-DaBOSbMqVhX-Ude5aP → WEB-DaBO***Ude5aP
 * 格式：平台-加密时间戳-随机后缀，三段用 - 分隔；保第一段首部 + 第三段尾部，中间打码。
 * 便于用户辨认（看到自己设备的平台和大致尾号），不暴露完整指纹。
 *
 * @param {string} deviceId 原始设备 ID
 * @returns {string} 打码后的设备 ID
 */
function maskDeviceId(deviceId) {
  if (!deviceId || typeof deviceId !== 'string') return '';
  const parts = deviceId.split('-');
  // 非标准格式（无三段）：整体保首尾各 4 字符
  if (parts.length < 3) {
    if (deviceId.length <= 8) return deviceId;
    return deviceId.slice(0, 4) + '***' + deviceId.slice(-4);
  }
  const platform = parts[0]; // WEB / IOS / AND
  const timestamp = parts[1]; // 加密时间戳段
  const suffix = parts[2]; // 随机后缀
  // 时间戳段保前 4 后 0，中间星号
  const maskedTs = timestamp.length <= 4 ? timestamp : timestamp.slice(0, 4) + '***';
  return `${platform}-${maskedTs}-${suffix}`;
}

/**
 * 格式化用户登录设备列表（DB session_tokens 维度，含历史）
 *
 * 先按 (app_id, device_id) 合并重复行，再投影：同一台设备只出一行，
 * 避免历史迁移留下的双份记录在「登录设备」里显示成两台。
 *
 * @param {Array} rows - SessionToken.findAll 返回的原始行（含 token 字段用于标记当前会话）
 * @param {string} [currentTokenHash] - 当前会话的 sha256(sid)（用于标记 isCurrent，比对 r.token）
 * @param {Set<string>|null} [liveTokens] - 精确存活集合（`listLiveTokenHashes`）；缺省按 TTL 推断
 * @returns {{devices: Array, total: number}}
 */
function formatDeviceList(rows, currentTokenHash, liveTokens = null) {
  const merged = mergeSameDeviceRows(rows, {
    isCurrent: row => Boolean(currentTokenHash) && row.token === currentTokenHash
  });
  return {
    devices: merged.map(r => ({
      id: r.id,
      appId: r.app_id,
      deviceId: maskDeviceId(r.device_id),
      ip: r.ip,
      userAgent: r.user_agent,
      lastActive: r.last_active,
      revoked: r.revoked,
      stale: resolveStale(r, liveTokens),
      isCurrent: Boolean(currentTokenHash) && r.token === currentTokenHash,
      loginClient: r.login_client || 'web'
    })),
    total: merged.length
  };
}

export { formatSessionList, maskDeviceId, formatDeviceList };

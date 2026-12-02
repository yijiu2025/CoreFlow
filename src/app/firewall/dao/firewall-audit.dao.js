/**
 * 防火墙操作日志 DAO（归属 app/firewall）
 *
 * 为什么单独一份而不是复用 `logDao.operPage`：那条走 `admin:log:read`，并且套了
 * 用户数据范围（行级权限）。防火墙管理员只需要看「防火墙配置被谁改过」，不该
 * 因为他没有全局日志权限就看不到自己的改动；这一页按 `admin:firewall:read`
 * 放行，只查 `FIREWALL%` 事件，字段也压到审计所需的最小集。
 *
 * 事件码与 `src/api/admin/v1/firewall.js` 的 `logAuditEvent` 调用一一对应：
 * FIREWALL_SETTINGS_UPDATE / FIREWALL_NODE_UPDATE / FIREWALL_LIST_CHANGE /
 * FIREWALL_TELEMETRY_CLEAR。
 *
 * @author yijiu2025
 * @since 2026-12-02
 */
import { QueryTypes } from 'sequelize';
import { getModel } from '../../../framework/persistence/db/index.js';

/** details 在 DB 里可能是 JSON 列也可能是 TEXT，统一归一成对象 */
function parseDetails(raw) {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

/** 时间归一：驱动可能给 Date、数字或字符串，渲染层只认 ISO */
function toIso(raw) {
  if (!raw) return '';
  const ts = raw instanceof Date ? raw.getTime() : new Date(raw).getTime();
  return Number.isFinite(ts) ? new Date(ts).toISOString() : '';
}

/**
 * 最近 N 条防火墙操作日志
 *
 * @param {number} limit 1 ~ 200
 * @returns {Promise<Array<{id:number,event:string,username:string,ip:string,details:object,createdAt:string}>>}
 */
async function listFirewallAudit(limit = 50) {
  const { sequelize } = getModel('AuditLog');
  const rows = await sequelize.query(
    `SELECT a.id, a.event, a.user_id, u.username, a.ip, a.details, a.created_at
       FROM audit_logs a
       LEFT JOIN user_user u ON u.id = a.user_id
      WHERE a.event LIKE 'FIREWALL%'
      ORDER BY a.created_at DESC, a.id DESC
      LIMIT :limit`,
    { type: QueryTypes.SELECT, replacements: { limit: Number(limit) } }
  );
  return rows.map(row => ({
    id: row.id,
    event: row.event,
    userId: row.user_id ?? null,
    username: row.username || '',
    ip: row.ip || '',
    details: parseDetails(row.details),
    createdAt: toIso(row.created_at)
  }));
}

export { listFirewallAudit, parseDetails, toIso };

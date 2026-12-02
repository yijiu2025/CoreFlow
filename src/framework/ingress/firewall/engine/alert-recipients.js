/**
 * 攻击告警收件人解析
 *
 * 告警邮箱不再只能是单个固定地址：配置里的 `alert.recipients` 是一组
 * `<类型>:<值>` 描述，本模块把它解析成当前有效的邮箱列表。
 *
 * 支持的类型：
 *   - `email:<addr>`       固定邮箱（兼容旧配置）
 *   - `user:<userId>`      指定用户
 *   - `role:<roleId>`      拥有该角色的所有用户（权限的载体）
 *   - `permission:<code>`  拥有该权限的所有用户（角色策略 + 个人内联策略）
 *   - `dept:<deptId>`      该部门及其下级部门的所有用户
 *   - `all`                全部状态正常的用户
 *
 * 🔴 为什么放 framework：架构约定禁止 `app/<A>` import `app/<B>`，而收件人
 * 解析既要被 engine 的告警流程触发，又要查 User/Role/SysDept 这些框架模型。
 * 这里只用 `getModel`（同层 framework）与权限匹配纯函数，不碰任何 app 模块。
 *
 * 只解析「当前仍有效」的人：冻结/注销/软删用户、已撤销或已过期的角色授权一律排除，
 * 否则告警会发给离职员工。
 *
 * @author yijiu2025
 * @since 2026-12-02
 */
import { Op } from 'sequelize';
import { getModel } from '../../../persistence/db/index.js';
import { isWildcardMatch } from '../../../security/auth/permission/wildcard-match.js';
import { createLogger } from '../../../support/log/index.js';

const log = createLogger('framework.firewall.alert-recipients');

/** 单次告警最多发给多少人（防止配置错误导致邮件风暴） */
const MAX_RECIPIENTS = 200;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * 把 `user:123` / `permission:admin:firewall:read` / `all` 解析成结构化描述
 *
 * 用第一个冒号切分，权限码本身含冒号（如 `admin:firewall:read`）不受影响。
 * 裸字符串按邮箱处理，兼容历史手填。
 *
 * @param {string[]} list 配置里的 recipients
 * @returns {Array<{type:string, value?:string}>}
 */
function parseRecipientEntries(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const raw of list) {
    const text = String(raw ?? '').trim();
    if (!text) continue;
    // 全员是无参数类型，没有冒号，必须先于「裸字符串按邮箱」判定
    if (text.toLowerCase() === 'all') {
      out.push({ type: 'all', value: '' });
      continue;
    }
    const idx = text.indexOf(':');
    if (idx < 0) {
      out.push({ type: 'email', value: text });
      continue;
    }
    const type = text.slice(0, idx).trim().toLowerCase();
    const value = text.slice(idx + 1).trim();
    if (!value && type !== 'all') continue;
    out.push({ type, value });
  }
  return out;
}

/** 从 PBAC 策略文档里抽出指定 Effect 的动作（兼容 Statement 与直接 allows/denies 两种格式） */
function policyActions(policy, effect) {
  let doc = policy;
  if (typeof doc === 'string') {
    try {
      doc = JSON.parse(doc);
    } catch {
      return [];
    }
  }
  if (!doc || typeof doc !== 'object') return [];
  const actions = [];
  if (Array.isArray(doc.Statement)) {
    for (const stmt of doc.Statement) {
      if (String(stmt?.Effect || '').toLowerCase() !== effect.toLowerCase()) continue;
      const raw = Array.isArray(stmt.Action) ? stmt.Action : [stmt.Action];
      actions.push(...raw.filter(a => typeof a === 'string' && a.length > 0));
    }
  }
  const directKey = effect.toLowerCase() === 'allow' ? 'allows' : 'denies';
  if (Array.isArray(doc[directKey])) actions.push(...doc[directKey].filter(a => typeof a === 'string'));
  return actions;
}

/** 策略是否授予（且未显式拒绝）目标权限；deny 优先 */
function grantsPermission(policy, permissionCode) {
  const allowed = policyActions(policy, 'Allow').some(pattern => isWildcardMatch(pattern, permissionCode));
  if (!allowed) return false;
  return !policyActions(policy, 'Deny').some(pattern => isWildcardMatch(pattern, permissionCode));
}

/** 去重、过滤非法邮箱、截断到上限 */
function normalizeEmails(emails) {
  const seen = new Set();
  const out = [];
  for (const raw of emails) {
    const email = String(raw ?? '')
      .trim()
      .toLowerCase();
    if (!EMAIL_RE.test(email) || seen.has(email)) continue;
    seen.add(email);
    out.push(email);
    if (out.length >= MAX_RECIPIENTS) break;
  }
  return out;
}

/** 按用户数字主键取当前有效邮箱 */
async function emailsOfUserIds(userIds) {
  const ids = [...new Set(userIds.map(Number).filter(n => Number.isInteger(n) && n > 0))].slice(0, 2000);
  if (!ids.length) return [];
  const User = getModel('User');
  const rows = await User.findAll({
    where: { id: { [Op.in]: ids }, status: 1 },
    attributes: ['email'],
    raw: true
  });
  return rows.map(row => row.email);
}

/** 按角色 id 取当前有效用户邮箱（排除已撤销 / 已过期的授权） */
async function emailsOfRoleIds(roleIds) {
  const ids = [...new Set(roleIds.map(Number).filter(n => Number.isInteger(n) && n > 0))];
  if (!ids.length) return [];
  const UserRole = getModel('UserRole');
  const now = Date.now();
  const rows = await UserRole.findAll({
    where: { role_id: { [Op.in]: ids }, delete_version: 0 },
    attributes: ['user_id', 'expire_at'],
    raw: true
  });
  const activeUserIds = rows
    .filter(row => !row.expire_at || new Date(row.expire_at).getTime() > now)
    .map(row => row.user_id);
  return emailsOfUserIds(activeUserIds);
}

/** 指定权限 → 拥有它的角色 + 个人内联策略用户 */
async function emailsOfPermission(permissionCode) {
  const Role = getModel('Role');
  const roles = await Role.findAll({
    where: { delete_version: 0 },
    attributes: ['id', 'policy'],
    raw: true
  });
  const roleIds = roles.filter(role => grantsPermission(role.policy, permissionCode)).map(role => role.id);
  const viaRole = await emailsOfRoleIds(roleIds);

  // 个人内联策略是角色的补充授权，同样要让告警送达
  const InlinePolicy = getModel('InlinePolicy');
  const inline = await InlinePolicy.findAll({ attributes: ['user_id', 'policy'], raw: true });
  const extraIds = inline.filter(row => grantsPermission(row.policy, permissionCode)).map(row => row.user_id);
  const viaInline = await emailsOfUserIds(extraIds);

  return [...viaRole, ...viaInline];
}

/**
 * 把收件人描述解析成邮箱列表
 *
 * 单条类型失败只告警跳过，不影响其它收件人 —— 告警是旁路能力，
 * 一处配置写错不应该让整条告警静默丢失。
 *
 * @param {Array<{type:string, value?:string}>} targets parseRecipientEntries 的结果
 * @returns {Promise<string[]>} 去重后的有效邮箱（上限 200）
 */
async function resolveAlertEmails(targets) {
  const emails = [];
  for (const target of targets || []) {
    try {
      switch (target.type) {
        case 'email':
          emails.push(target.value);
          break;
        case 'user':
          emails.push(...(await emailsOfUserIds([target.value])));
          break;
        case 'role':
          emails.push(...(await emailsOfRoleIds([target.value])));
          break;
        case 'permission':
          emails.push(...(await emailsOfPermission(target.value)));
          break;
        case 'dept': {
          const SysDept = getModel('SysDept');
          const deptId = Number(target.value);
          const dept = await SysDept.findByPk(deptId, { attributes: ['id', 'ancestors'], raw: true });
          if (!dept) break;
          // ancestors 形如 "0,1,3"：连同本部门一起查，覆盖「本部门及以下」
          const deptIds = String(dept.ancestors || '0')
            .split(',')
            .map(Number)
            .concat(Number(dept.id))
            .filter(n => Number.isInteger(n) && n > 0);
          const User = getModel('User');
          const rows = await User.findAll({
            where: { dept_id: { [Op.in]: deptIds }, status: 1 },
            attributes: ['email'],
            raw: true
          });
          emails.push(...rows.map(row => row.email));
          break;
        }
        case 'all': {
          const User = getModel('User');
          const rows = await User.findAll({
            where: { status: 1 },
            attributes: ['email'],
            raw: true,
            limit: MAX_RECIPIENTS * 2
          });
          emails.push(...rows.map(row => row.email));
          break;
        }
        default:
          log.warn(`[Firewall] 未知的告警收件人类型: ${target.type}`);
      }
    } catch (err) {
      log.warn(`[Firewall] 解析告警收件人失败（${target.type}:${target.value}）: ${err.message}`);
    }
  }
  return normalizeEmails(emails);
}

export { parseRecipientEntries, resolveAlertEmails };

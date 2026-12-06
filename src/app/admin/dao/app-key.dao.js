/**
 * 应用签名密钥数据访问层（超管名单）
 *
 * 只做一件事：把「当前有哪些可联系的超级管理员」查出来。
 * 收进 DAO 而不是留在 service 里，理由是 `getModel('User' | 'Role' | 'UserRole')`
 * 在业务层是受控的（见 `src/__tests__/conventions/model-access-boundary.test.js`），
 * 三张表的查询口径必须只有一个出口，否则「什么算超管」会在各处慢慢漂移
 * —— 最典型的是漏掉 `delete_version` / `expire_at` / `status` 里的某一个，
 * 结果把已离职、已过期授权、已停用的账号也算进收件人。
 *
 * @author yijiu2025
 * @since 2026-12-06
 */
import { Op } from 'sequelize';
import { getModel } from '../../../framework/persistence/db/index.js';

/** 超级管理员角色码（与 scripts/setup-superadmin.js、各 app 的 roles.js 一致） */
const SUPERADMIN_ROLE = 'superadmin';

/**
 * 列出全部超级管理员的联系方式
 *
 * 🔴 三个条件**都要**满足，缺任何一个都会把不该收到安全告警的人拉进来：
 *    1. `Role.delete_version = 0` —— 角色未软删；
 *    2. `UserRole.delete_version = 0` 且 `expire_at` 为空或未到期 —— 授权有效；
 *    3. `User.status = 1` —— 账号未停用。
 *
 * 只返回**有邮箱**的记录：没有邮箱的超管发不出告警，占在名单里只会让
 * `{mailed, total}` 的比值永远对不上，反而掩盖真正的投递失败。
 *
 * @returns {Promise<Array<{id:number, username:string, email:string}>>} 超管名单（可能为空数组）
 */
async function listSuperAdmins() {
  const Role = getModel('Role');
  const UserRole = getModel('UserRole');
  const User = getModel('User');
  if (!Role || !UserRole || !User) return [];

  const roles = await Role.findAll({
    where: { code: SUPERADMIN_ROLE, delete_version: 0 },
    attributes: ['id']
  });
  const roleIds = roles.map(item => item.id);
  if (roleIds.length === 0) return [];

  const links = await UserRole.findAll({
    where: {
      role_id: { [Op.in]: roleIds },
      delete_version: 0,
      [Op.or]: [{ expire_at: null }, { expire_at: { [Op.gt]: new Date() } }]
    },
    attributes: ['user_id']
  });
  const userIds = [...new Set(links.map(item => Number(item.user_id)).filter(id => Number.isInteger(id) && id > 0))];
  if (userIds.length === 0) return [];

  const users = await User.findAll({
    where: { id: { [Op.in]: userIds }, status: 1 },
    attributes: ['id', 'username', 'email']
  });
  return users
    .map(item => ({ id: Number(item.id), username: String(item.username || ''), email: String(item.email || '') }))
    .filter(item => item.email);
}

const appKeyDao = { listSuperAdmins };

export default appKeyDao;

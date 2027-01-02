/**
 * 藏宝阁平台归属 / 会员到期 DAO（IAM 共享表只读）
 *
 * 归属判据与会话缓存仍在 services/access.service.js；
 * 本 DAO 仅收口对共享 Role / UserRole 表的读取，避免业务层直接 getModel。
 *
 * 🔴 只读不改 framework，且跨应用查询刻意用模型名字符串以保持 app 隔离。
 *
 * @author yijiu2025
 * @since 2026-12-14
 */
import { Op } from 'sequelize';
import { getModel } from '../../../framework/persistence/db/index.js';

class AccessDao {
  /** 解析平台超管 Role 行（GLOBAL 作用域） */
  async findSuperadminRole() {
    const Role = getModel('Role');
    return Role ? Role.findOne({ where: { code: 'superadmin', app_id: 'GLOBAL' } }) : null;
  }

  /** 取指定角色的首个有效用户 id */
  async findFirstUserIdByRole(roleId) {
    const UserRole = getModel('UserRole');
    if (!UserRole) return null;
    const hit = await UserRole.findOne({
      where: { role_id: roleId, delete_version: 0 },
      order: [['user_id', 'ASC']],
      attributes: ['user_id']
    });
    return hit ? Number(hit.get('user_id')) : null;
  }

  /** 取用户在 vault 应用下未过期的会员角色绑定（含角色信息，按 rank_level 降序） */
  async findVaultMembership(userId) {
    const Role = getModel('Role');
    const UserRole = getModel('UserRole');
    if (!Role || !UserRole) return null;
    return UserRole.findOne({
      where: {
        user_id: userId,
        app_id: 'vault',
        delete_version: 0,
        [Op.or]: [{ expire_at: null }, { expire_at: { [Op.gt]: new Date() } }]
      },
      include: [
        {
          model: Role,
          as: 'role',
          where: { app_id: 'vault', code: { [Op.in]: ['vault_vip', 'vault_admin'] } },
          required: true
        }
      ],
      order: [[{ model: Role, as: 'role' }, 'rank_level', 'DESC']],
      attributes: ['expire_at']
    });
  }
}

const accessDao = new AccessDao();

export { AccessDao };
export default accessDao;

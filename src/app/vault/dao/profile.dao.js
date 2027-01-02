/**
 * 藏宝阁应用内档案 DAO（vault_user_profiles）
 *
 * 只负责行的读写，不碰共享 User 表、不做权限判定；
 * 档案字段语义（displayName / avatarOverride）由 services/profile.service.js 负责。
 *
 * 🔴 模型**没有 `associate()`**，本 DAO 不提供 include 类方法。
 *
 * @author yijiu2025
 * @since 2026-12-14
 */
import { getModel } from '../../../framework/persistence/db/index.js';

/** 取模型：每次现取，避免模块加载早于 sequelize 初始化 */
function model() {
  return getModel('VaultUserProfile');
}

/** Sequelize 实例 → 普通对象 */
function plain(row) {
  if (!row) return null;
  return typeof row.get === 'function' ? row.get({ plain: true }) : row;
}

class ProfileDao {
  /** 读档案（不存在返回 null） */
  async findByUser(userId) {
    const row = await model().findOne({ where: { userId: Number(userId) }, raw: true });
    return plain(row);
  }

  /** 读指定列（raw） */
  async findOne(userId, options = {}) {
    return model().findOne({ where: { userId: Number(userId) }, ...options });
  }

  /** 新建档案行 */
  async create(payload) {
    return plain(await model().create(payload));
  }

  /** 保存实例（调用方先改字段） */
  async save(row) {
    await row.save();
    return plain(row);
  }
}

const profileDao = new ProfileDao();

export { ProfileDao };
export default profileDao;

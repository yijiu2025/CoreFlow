/**
 * 藏宝阁读取共享账号表 DAO（User，只读）
 *
 * 用途：老用户尚未设置 vault 应用内头像覆盖值时，回落读取共享 `User.avatar`。
 * 🔴 只读不改 User.avatar —— 那是「人」的头像，会影响同一账号下其它应用
 *    （语义见 `api/vault/v1/me.js` 的 loadAvatar 注释）。
 *
 * @author yijiu2025
 * @since 2026-12-14
 */
import { getModel } from '../../../framework/persistence/db/index.js';

class SharedUserDao {
  /** 按数字主键读取指定列 */
  async findOne(userId, options = {}) {
    return getModel('User').findOne({ where: { id: Number(userId) }, ...options });
  }
}

const sharedUserDao = new SharedUserDao();

export { SharedUserDao };
export default sharedUserDao;

/**
 * 藏宝阁应用内档案读写（vault_user_profiles）
 *
 * 只负责「展示型资料」：displayName / avatarOverride。
 * 🔴 不碰共享 User 表；权限/会员判定也不读这里（见 access.service.js）。
 *
 * 每个用户一行，按 user_id 唯一；首次写用 findOrCreate 的手写幂等（避免竞态下重复插入）。
 *
 * @author yijiu2025
 * @since 2026-12-14
 */
import { getModel } from '../../../framework/persistence/db/index.js';

function profileModel() {
  return getModel('VaultUserProfile');
}

/**
 * 读应用内档案（不存在返回 null）
 * @param {number} userId 用户数字主键
 * @returns {Promise<object|null>}
 */
async function getProfile(userId) {
  const id = Number(userId);
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  return profileModel().findOne({ where: { userId: id }, raw: true });
}

/**
 * 更新应用内档案的展示字段（不存在则创建）
 *
 * @param {number} userId 用户数字主键
 * @param {{displayName?: string|null, avatarOverride?: string|null}} fields 要写的字段（传了才写）
 * @returns {Promise<object>} 更新后的档案
 */
async function patchProfile(userId, fields = {}) {
  const id = Number(userId);
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error('INVALID_PARAM:无效的用户标识');

  const Model = profileModel();
  let row = await Model.findOne({ where: { userId: id } });
  if (!row) {
    /*
     * preferences / stats 是 NOT NULL JSON 列，模型的默认值是从自定义 getter/setter
     * 里的 DEFAULT_* 常量来的；`create({userId})` 时这两个 setter 不会被调用，直接
     * 落 null 会触发 notNull Violation。这里显式给一份空对象，让 setter 合并默认值。
     */
    row = await Model.create({ userId: id, preferences: {}, stats: {} });
  }
  if (Object.prototype.hasOwnProperty.call(fields, 'displayName')) {
    row.displayName = fields.displayName == null ? null : String(fields.displayName).trim() || null;
  }
  if (Object.prototype.hasOwnProperty.call(fields, 'avatarOverride')) {
    row.avatarOverride = fields.avatarOverride == null ? null : String(fields.avatarOverride);
  }
  await row.save();
  return row.get({ plain: true });
}

const profileService = { getProfile, patchProfile };
export default profileService;

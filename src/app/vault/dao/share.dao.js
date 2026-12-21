/**
 * 藏宝阁分享链接 DAO（vault_item_shares）
 *
 * 只做行的读写；token 生成/哈希、过期与撤销判据、权限校验都在 share.service.js。
 *
 * @author yijiu2025
 * @since 2026-12-21
 */
import { getModel } from '../../../framework/persistence/db/index.js';

/** 取模型 */
function model() {
  return getModel('VaultItemShare');
}

/**
 * Sequelize 实例 → 普通对象
 * @param {object|null} row 模型实例
 * @returns {object|null} 普通对象
 */
function plain(row) {
  if (!row) return null;
  return typeof row.get === 'function' ? row.get({ plain: true }) : row;
}

class ShareDao {
  /**
   * 新建分享记录
   * @param {object} payload 列值
   * @returns {Promise<object>} 落库后的行
   */
  async create(payload) {
    return plain(await model().create(payload));
  }

  /**
   * 按 token hash 查记录
   * @param {string} tokenHash sha256 十六进制
   * @returns {Promise<object|null>} 行
   */
  async findByTokenHash(tokenHash) {
    return plain(await model().findOne({ where: { tokenHash: String(tokenHash) } }));
  }

  /**
   * 按主键查记录
   * @param {number|string} id 主键
   * @returns {Promise<object|null>} 行
   */
  async findById(id) {
    return plain(await model().findByPk(Number(id)));
  }

  /**
   * 列出某条目的全部分享记录（最新在前）
   * @param {number|string} itemId 条目主键
   * @returns {Promise<object[]>} 行数组
   */
  async listByItem(itemId) {
    const rows = await model().findAll({
      where: { itemId: Number(itemId) },
      order: [['id', 'DESC']]
    });
    return rows.map(plain);
  }

  /**
   * 按主键更新
   * @param {number|string} id 主键
   * @param {object} patch 列值
   * @returns {Promise<boolean>} 是否命中
   */
  async updateById(id, patch) {
    const [affected] = await model().update(patch, { where: { id: Number(id) } });
    return Number(affected || 0) > 0;
  }

  /**
   * 访问次数 +1（原子递增）
   * @param {number|string} id 主键
   * @returns {Promise<void>}
   */
  async incrementAccessCount(id) {
    await model().increment('accessCount', { where: { id: Number(id) } });
  }

  /**
   * 撤销某条目的全部有效分享
   * @param {number|string} itemId 条目主键
   * @param {Date} revokedAt 撤销时间
   * @returns {Promise<number>} 影响行数
   */
  async revokeAllByItem(itemId, revokedAt) {
    const [affected] = await model().update({ revokedAt }, { where: { itemId: Number(itemId), revokedAt: null } });
    return Number(affected || 0);
  }
}

const shareDao = new ShareDao();

export { ShareDao, plain as toPlainShare };
export default shareDao;

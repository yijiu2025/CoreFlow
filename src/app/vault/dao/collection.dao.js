/**
 * 藏宝阁集合 DAO（vault_collections）
 *
 * 只做行的读写。**depth 推导、同级重名、三层上限、有子/有料拒删**全部在
 * `services/collection.service.js`：这几条是业务规则，写进 DAO 会让「改一条规则」
 * 变成「改两处 SQL 条件」。
 *
 * @author yijiu2025
 * @since 2026-12-10
 */
import { getModel } from '../../../framework/persistence/db/index.js';

/** 取模型 */
function model() {
  return getModel('VaultCollection');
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

class CollectionDao {
  /**
   * 新建集合
   * @param {object} payload 列值
   * @returns {Promise<object>} 落库后的行
   */
  async create(payload) {
    const row = await model().create(payload);
    return plain(row);
  }

  /**
   * 按主键取集合
   * @param {number|string} id 主键
   * @returns {Promise<object|null>} 行
   */
  async findById(id) {
    const row = await model().findByPk(Number(id));
    return plain(row);
  }

  /**
   * 取某用户的整棵树（一次查全，树在内存里拼）
   * @param {number|string} ownerId 归属用户
   * @returns {Promise<object[]>} 行数组（按 parent/sortOrder 排序）
   */
  async listByOwner(ownerId) {
    const rows = await model().findAll({
      where: { ownerId: Number(ownerId) },
      order: [
        ['parentId', 'ASC'],
        ['sortOrder', 'ASC'],
        ['id', 'ASC']
      ]
    });
    return rows.map(plain);
  }

  /**
   * 取某父节点下的直接子节点
   * @param {number|string} ownerId 归属用户
   * @param {number|string|null} parentId 父集合主键（null = 根）
   * @returns {Promise<object[]>} 行数组
   */
  async listChildren(ownerId, parentId) {
    const where = { ownerId: Number(ownerId) };
    where.parentId = parentId === null || parentId === undefined ? null : Number(parentId);
    const rows = await model().findAll({
      where,
      order: [
        ['sortOrder', 'ASC'],
        ['id', 'ASC']
      ]
    });
    return rows.map(plain);
  }

  /**
   * 按主键更新
   * @param {number|string} id 主键
   * @param {object} patch 要写入的列
   * @returns {Promise<boolean>} 是否命中
   */
  async updateById(id, patch) {
    const [affected] = await model().update(patch, { where: { id: Number(id) } });
    return Number(affected || 0) > 0;
  }

  /**
   * 按主键删除
   * @param {number|string} id 主键
   * @returns {Promise<boolean>} 是否删除成功
   */
  async removeById(id) {
    const affected = await model().destroy({ where: { id: Number(id) } });
    return Number(affected || 0) > 0;
  }

  /**
   * 子节点计数（删前校验）
   * @param {number|string} ownerId 归属用户
   * @param {number|string} parentId 父集合主键
   * @returns {Promise<number>} 子节点数
   */
  async countChildren(ownerId, parentId) {
    return Number(await model().count({ where: { ownerId: Number(ownerId), parentId: Number(parentId) } }));
  }
}

const collectionDao = new CollectionDao();

export { CollectionDao, plain as toPlainCollection };
export default collectionDao;

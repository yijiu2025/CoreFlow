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
import { Op } from 'sequelize';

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
   * 取全局唯一的分類树（一次查全，树在内存里拼）
   *
   * §11：分类树归平台、全局唯一，不再按 owner 过滤。保留 ownerId 形参只为兼容
   * 旧调用方（service 仍传当前用户），内部忽略。
   *
   * @param {number|string} [_ownerId] 兼容参数，忽略
   * @returns {Promise<object[]>} 行数组（按 parent/sortOrder 排序）
   */
  async listByOwner(_ownerId) {
    const rows = await model().findAll({
      order: [
        ['parentId', 'ASC'],
        ['sortOrder', 'ASC'],
        ['id', 'ASC']
      ]
    });
    return rows.map(plain);
  }

  /**
   * 取某父节点下的直接子节点（全局树）
   * @param {number|string} [_ownerId] 兼容参数，忽略
   * @param {number|string|null} parentId 父集合主键（null = 根）
   * @returns {Promise<object[]>} 行数组
   */
  async listChildren(_ownerId, parentId) {
    const where = {};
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
   * 子节点计数（全局树，删前校验）
   * @param {number|string} [_ownerId] 兼容参数，忽略
   * @param {number|string} parentId 父集合主键
   * @returns {Promise<number>} 子节点数
   */
  async countChildren(_ownerId, parentId) {
    return Number(await model().count({ where: { parentId: Number(parentId) } }));
  }

  /**
   * 统计 cover 列引用某个存储路径的集合行数（排除指定行）
   *
   * 引用计数判据：内容寻址命名下同内容的图共享一份盘文件，删旧文件前必须确认
   * 没有其他集合行还指着它（防「在别的地方正在使用然后被删除」）。
   * cover 列是 `vaultfile:<storagePath>` 形态，这里按后缀 LIKE 匹配。
   *
   * @param {string} storagePath 相对仓库根的存储路径
   * @param {number|string} [excludeId] 排除的集合主键（自身）
   * @returns {Promise<number>} 引用行数
   */
  async countCoverRef(storagePath, excludeId = 0) {
    const where = { cover: { [Op.like]: `%${storagePath}` } };
    if (Number(excludeId) > 0) where.id = { [Op.ne]: Number(excludeId) };
    return Number(await model().count({ where }));
  }
}

const collectionDao = new CollectionDao();

export { CollectionDao, plain as toPlainCollection };
export default collectionDao;

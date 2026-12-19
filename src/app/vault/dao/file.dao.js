/**
 * 藏宝阁文件 DAO（vault_files）
 *
 * 只做行的读写。索引 `(item_id, role, id)` **不唯一**：一个 role 可以有多行，
 * 顺序就是自增主键 `id` 升序（第一张是主图）。去重（同 sha256 不重复建行）与
 * `?i=` 越界判断都是业务判据，放在 `services/file.service.js`，DAO 只提供
 * `listByItemRole` / `findByItemRole` / `removeById` 这些零件。
 *
 * @author yijiu2025
 * @since 2026-12-10
 */
import { getModel } from '../../../framework/persistence/db/index.js';

/** 取模型 */
function model() {
  return getModel('VaultFile');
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

class FileDao {
  /**
   * 新建文件行
   * @param {object} payload 列值
   * @returns {Promise<object>} 落库后的行
   */
  async create(payload) {
    const row = await model().create(payload);
    return plain(row);
  }

  /**
   * 取某个条目的某个 role 的**第一行**（id 最小 = 主图）
   * @param {number|string} itemId 条目主键
   * @param {string} role 文件角色
   * @returns {Promise<object|null>} 行
   */
  async findByItemRole(itemId, role) {
    const row = await model().findOne({
      where: { itemId: Number(itemId), role: String(role) },
      order: [['id', 'ASC']]
    });
    return plain(row);
  }

  /**
   * 取某个条目的某个 role 的**全部行**（按 id 升序：上传先后即展示顺序，第一张是主图）
   * @param {number|string} itemId 条目主键
   * @param {string} role 文件角色
   * @returns {Promise<object[]>} 行数组
   */
  async listByItemRole(itemId, role) {
    const rows = await model().findAll({
      where: { itemId: Number(itemId), role: String(role) },
      order: [['id', 'ASC']]
    });
    return rows.map(plain);
  }

  /**
   * 取某条目的全部文件（按 role、id 排序，输出稳定；同 role 内 id 升序）
   * @param {number|string} itemId 条目主键
   * @returns {Promise<object[]>} 行数组
   */
  async findByItemId(itemId) {
    const rows = await model().findAll({
      where: { itemId: Number(itemId) },
      order: [
        ['role', 'ASC'],
        ['id', 'ASC']
      ]
    });
    return rows.map(plain);
  }

  /**
   * 批量取多个条目的文件（search 算封面 / manifest 拼 roles 用，避免 N+1）
   * @param {Array<number|string>} itemIds 条目主键数组
   * @returns {Promise<object[]>} 行数组
   */
  async findByItemIds(itemIds) {
    const ids = (itemIds || []).map(Number).filter(Number.isInteger);
    if (ids.length === 0) return [];
    const rows = await model().findAll({
      where: { itemId: ids },
      order: [
        ['itemId', 'ASC'],
        ['role', 'ASC'],
        ['id', 'ASC']
      ]
    });
    return rows.map(plain);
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
   * 删除某条目的全部文件行（条目删除 / 软删时用）
   * @param {number|string} itemId 条目主键
   * @returns {Promise<number>} 删除条数
   */
  async removeByItemId(itemId) {
    return Number((await model().destroy({ where: { itemId: Number(itemId) } })) || 0);
  }

  /**
   * 统计引用某个存储路径的文件行数（集合封面删旧文件的引用计数判据之一）
   *
   * 集合封面与条目文件共用内容寻址存储空间：删集合封面的旧盘文件前，确认没有
   * 条目文件行还指着同一路径（目录段不同一般不撞，但判据必须闭环而不是靠「一般」）。
   *
   * @param {string} storagePath 相对仓库根的存储路径
   * @returns {Promise<number>} 引用行数
   */
  async countByStoragePath(storagePath) {
    return Number(await model().count({ where: { storagePath: String(storagePath) } }));
  }
}

const fileDao = new FileDao();

export { FileDao, plain as toPlainFile };
export default fileDao;

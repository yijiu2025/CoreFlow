/**
 * 藏宝阁条目 DAO（vault_items）
 *
 * 只做行的读写，不含任何业务判断（kind 校验 / 归属校验 / searchText 维护都在
 * `services/item.service.js`）：DAO 里一旦掺业务，路由与服务两处就会各判一半。
 *
 * 🔴 模型**没有 `associate()`**：本模块不提供 `include` 类方法，需要 files / collection
 *    时由 service 分开查、用 Map 拼装（见 `services/item.service.js`）。
 *
 * @author yijiu2025
 * @since 2026-12-10
 */
import { getModel } from '../../../framework/persistence/db/index.js';

/** 取模型：每次现取，避免模块加载早于 sequelize 初始化 */
function model() {
  return getModel('VaultItem');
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

class ItemDao {
  /**
   * 新建条目
   * @param {object} payload 列值（属性名形态）
   * @returns {Promise<object>} 落库后的行
   */
  async create(payload, options = {}) {
    const row = await model().create(payload, options.transaction ? { transaction: options.transaction } : {});
    return plain(row);
  }

  /**
   * 按对外标识取条目
   * @param {string} publicId 对外标识
   * @returns {Promise<object|null>} 行
   */
  async findByPublicId(publicId) {
    const row = await model().findOne({ where: { publicId: String(publicId), deletedAt: null } });
    return plain(row);
  }

  /**
   * 按主键取条目
   * @param {number|string} id 主键
   * @returns {Promise<object|null>} 行
   */
  async findById(id) {
    const row = await model().findByPk(Number(id));
    return plain(row);
  }

  /**
   * 按主键更新
   * @param {number|string} id 主键
   * @param {object} patch 要写入的列
   * @returns {Promise<boolean>} 是否命中
   */
  async updateById(id, patch, options = {}) {
    const [affected] = await model().update(patch, {
      where: { id: Number(id) },
      ...(options.transaction ? { transaction: options.transaction } : {})
    });
    return Number(affected || 0) > 0;
  }

  /**
   * 访问量 +1（详情被读取时调用）
   *
   * 用原子 increment 而不是「读-改-写」：同一条目被并发打开时不会互相覆盖。
   * @param {number|string} id 条目主键
   * @returns {Promise<void>}
   */
  async incrementAccessCount(id) {
    await model().increment('accessCount', { where: { id: Number(id) } });
  }

  /**
   * 条件分页查询
   * @param {{where?: object, order?: Array, limit?: number, offset?: number, attributes?: string[]}} query 查询条件
   * @returns {Promise<{rows: object[], total: number}>} 行与总数
   */
  async findAndCount({
    where = {},
    order = [
      ['updatedAt', 'DESC'],
      ['id', 'DESC']
    ],
    limit = 20,
    offset = 0,
    attributes
  } = {}) {
    const { rows, count } = await model().findAndCountAll({
      where,
      order,
      limit,
      offset,
      ...(attributes ? { attributes } : {})
    });
    return { rows: rows.map(plain), total: Number(count || 0) };
  }

  /**
   * 条件查询（不分页，供 manifest / catalog 这类「一次拉全量」的读平面用）
   * @param {{where?: object, order?: Array, limit?: number, attributes?: string[]}} query 查询条件
   * @returns {Promise<object[]>} 行数组
   */
  async findAll({
    where = {},
    order = [
      ['updatedAt', 'DESC'],
      ['id', 'DESC']
    ],
    limit,
    attributes
  } = {}) {
    const rows = await model().findAll({
      where,
      order,
      ...(limit ? { limit } : {}),
      ...(attributes ? { attributes } : {})
    });
    return rows.map(plain);
  }

  /**
   * 条件计数
   * @param {object} where 条件
   * @returns {Promise<number>} 条数
   */
  async count(where = {}) {
    return Number(await model().count({ where }));
  }

  /**
   * 按集合实时聚合各集合下的条目数（排除归档）
   *
   * 🔴 集合树的计数不能读 `vault_collections.item_count` 冗余列：手写入库 / 挪动
   *    条目后它会漂移，实测「组件」显示 2、「前端开发」显示 7。这里直接按
   *    `vault_items.collection_id` group 出真数，未归类归到 null。
   *
   * §11：分类树全局唯一，不再按 owner 过滤；status 列已删除，软删行按
   * `deleted_at` 由 DAO 统一排除（模型未启用 paranoid，这里显式限定 deletedAt=null）。
   *
   * 计数按 `(collection_id, visibility)` 分组返回，由 collection.service 按会话角色
   * 过滤可见性后再做子树累加 —— 与 `/catalog` 快照 totals 同一可见性口径
   * （公开用户不该看到仅 VIP/管理员的条目数）。
   *
   * @param {number|string} [_ownerId] 兼容参数（当前用户），忽略
   * @returns {Promise<Array<{collectionId: number|null, visibility: string, count: number}>>} 聚合结果
   */
  async countGroupByCollection(_ownerId) {
    // 只取三列全表扫，在内存里聚合。
    // 不用 SQL group：group 出来的 null key 在 MySQL/Sequelize 间形态不定，
    // 而这里条目量级很小，内存聚合更可控。
    const rows = await model().findAll({
      where: { deletedAt: null },
      attributes: ['id', 'collectionId', 'visibility'],
      raw: true
    });
    const counts = new Map();
    for (const row of rows) {
      const key = row.collectionId === null || row.collectionId === undefined ? null : Number(row.collectionId);
      const visibility = row.visibility || 'public';
      const compositeKey = `${key ?? 'null'}|${visibility}`;
      const entry = counts.get(compositeKey);
      if (entry) entry.count += 1;
      else counts.set(compositeKey, { collectionId: key, visibility, count: 1 });
    }
    return [...counts.values()];
  }

  /** 统计引用某模板且未软删的条目数（模板删除前引用校验） */
  async countByTemplate(templateId) {
    return model().count({ where: { templateId: Number(templateId), deletedAt: null } });
  }

  /** 开启事务（条目 + 积木位的原子写；调用方负责 commit / rollback） */
  async transaction() {
    return model().sequelize.transaction();
  }

  /**
   * @param {number|string} id 主键
   * @returns {Promise<boolean>} 是否删除成功
   */
  async removeById(id) {
    const affected = await model().destroy({ where: { id: Number(id) } });
    return Number(affected || 0) > 0;
  }
}

const itemDao = new ItemDao();

export { ItemDao, plain as toPlainItem };
export default itemDao;

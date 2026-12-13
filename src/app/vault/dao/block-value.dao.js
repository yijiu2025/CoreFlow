/**
 * 藏宝阁积木实例数据 DAO（vault_block_values）
 *
 * 只负责行读写，不含校验（other 按 field_schema 校验在 utils/field-schema.js，
 * 由 item.service 在写库前调用）。所有写方法接受可选 transaction，
 * 以便与 vault_items 一同放进同一个事务（§4.1：任一积木校验失败整单回滚）。
 *
 * 设计依据：createDocs/vault-template-block-db-design.md §1.5 / §4.1
 *
 * @author yijiu2025
 * @since 2026-12-13
 */
import { getModel } from '../../../framework/persistence/db/index.js';
import { createLogger } from '../../../framework/support/log/index.js';

const log = createLogger('app.dao-block-value');

/** 取模型：每次现取，避免模块加载早于 sequelize 初始化；无 DB 时返回 null */
function model() {
  try {
    return getModel('VaultBlockValue');
  } catch (err) {
    log.warn('VaultBlockValue 模型未就绪，返回 null', { err });
    return null;
  }
}

function plain(row) {
  if (!row) return null;
  return typeof row.get === 'function' ? row.get({ plain: true }) : row;
}

class BlockValueDao {
  /**
   * 按条目主键列出积木数据（默认排除软删），附带 templateBlock 信息供 service 映射
   * @param {number|string} itemId 条目主键
   * @param {{transaction?: object, includeDeleted?: boolean}} [options={}] 选项
   * @returns {Promise<object[]>} 积木数据行
   */
  async listByItem(itemId, options = {}) {
    const m = model();
    if (!m) return [];
    const where = { itemId: Number(itemId) };
    if (!options.includeDeleted) where.deletedAt = null;
    const rows = await m.findAll({
      where,
      order: [['id', 'ASC']],
      ...(options.transaction ? { transaction: options.transaction } : {})
    });
    return rows.map(plain);
  }

  /**
   * 按 (itemId, templateBlockId) 取一条
   * @param {number|string} itemId 条目主键
   * @param {number|string} templateBlockId 模板积木位主键
   * @param {{transaction?: object}} [options={}] 选项
   * @returns {Promise<object|null>} 行
   */
  async findOne(itemId, templateBlockId, options = {}) {
    const m = model();
    if (!m) return null;
    const row = await m.findOne({
      where: { itemId: Number(itemId), templateBlockId: Number(templateBlockId), deletedAt: null },
      ...(options.transaction ? { transaction: options.transaction } : {})
    });
    return plain(row);
  }

  /**
   * 批量插入（同一事务内由 item.service 调用）
   * @param {object[]} rows 列值数组
   * @param {{transaction?: object}} [options={}] 选项
   * @returns {Promise<object[]>} 落库后的行
   */
  async bulkCreate(rows, options = {}) {
    const m = model();
    if (!m) return [];
    if (!Array.isArray(rows) || !rows.length) return [];
    const created = await m.bulkCreate(rows, {
      validate: true,
      ...(options.transaction ? { transaction: options.transaction } : {})
    });
    return created.map(plain);
  }

  /**
   * 新建一条（同事务内逐条写时用）
   * @param {object} payload 列值
   * @param {{transaction?: object}} [options={}] 选项
   * @returns {Promise<object>} 落库后的行
   */
  async create(payload, options = {}) {
    const m = model();
    if (!m) throw new Error('CONFLICT:数据库模型未初始化，请先执行迁移');
    const row = await m.create(payload, options.transaction ? { transaction: options.transaction } : {});
    return plain(row);
  }

  /**
   * 按主键更新（PATCH 积木位用）
   * @param {number|string} id 主键
   * @param {object} patch 更新列
   * @param {{transaction?: object}} [options={}] 选项
   * @returns {Promise<boolean>} 是否命中
   */
  async updateById(id, patch, options = {}) {
    const m = model();
    if (!m) return false;
    const [affected] = await m.update(patch, {
      where: { id: Number(id) },
      ...(options.transaction ? { transaction: options.transaction } : {})
    });
    return Number(affected || 0) > 0;
  }

  /**
   * 软删某条目的全部积木数据（删条目 / 撤单时用）
   * @param {number|string} itemId 条目主键
   * @param {object|null} deletedBy 删除人
   * @param {{transaction?: object}} [options={}] 选项
   * @returns {Promise<number>} 影响行数
   */
  async softDeleteByItem(itemId, deletedBy = null, options = {}) {
    const m = model();
    if (!m) return 0;
    const [affected] = await m.update(
      { deletedAt: new Date(), deletedBy: deletedBy || null },
      {
        where: { itemId: Number(itemId), deletedAt: null },
        ...(options.transaction ? { transaction: options.transaction } : {})
      }
    );
    return Number(affected || 0);
  }

  /**
   * 物理删除某条目的全部积木数据（极少用，默认软删）
   * @param {number|string} itemId 条目主键
   * @param {{transaction?: object}} [options={}] 选项
   * @returns {Promise<number>} 影响行数
   */
  async removeByItem(itemId, options = {}) {
    const m = model();
    if (!m) return 0;
    return Number(
      (await m.destroy({
        where: { itemId: Number(itemId) },
        ...(options.transaction ? { transaction: options.transaction } : {})
      })) || 0
    );
  }
}

const blockValueDao = new BlockValueDao();

export { BlockValueDao };
export default blockValueDao;

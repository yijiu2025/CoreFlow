/**
 * 藏宝阁模板↔积木绑定 DAO（vault_template_blocks）
 *
 * 模板通过本表主动声明绑定哪些积木 + sort_order。条目写入时按 templateId
 * 取启用的积木位，逐位校验 other 并创建 block_values（§1.3 / §4.1）。
 *
 * 只负责行读写；无 DB 时降级为空数组（单测 / 未迁移环境）。
 *
 * 设计依据：createDocs/vault-template-block-db-design.md §1.3
 *
 * @author yijiu2025
 * @since 2026-12-13
 */
import { getModel } from '../../../framework/persistence/db/index.js';
import { createLogger } from '../../../framework/support/log/index.js';

const log = createLogger('app.dao-template-block');

function model() {
  try {
    return getModel('VaultTemplateBlock');
  } catch (err) {
    log.warn('VaultTemplateBlock 模型未就绪，返回 null', { err });
    return null;
  }
}

function plain(row) {
  if (!row) return null;
  return typeof row.get === 'function' ? row.get({ plain: true }) : row;
}

class TemplateBlockDao {
  /**
   * 列出模板的积木位（默认只启用、排除软删，按 sort_order）
   * @param {number|string} templateId 模板主键
   * @param {{includeDisabled?: boolean, transaction?: object}} [options={}] 选项
   * @returns {Promise<object[]>} 积木位行（含 blockId / sortOrder / config）
   */
  async listByTemplate(templateId, options = {}) {
    const m = model();
    if (!m) return [];
    const where = { templateId: Number(templateId), deletedAt: null };
    if (!options.includeDisabled) where.enabled = true;
    const rows = await m.findAll({
      where,
      order: [
        ['sortOrder', 'ASC'],
        ['id', 'ASC']
      ],
      ...(options.transaction ? { transaction: options.transaction } : {})
    });
    return rows.map(plain);
  }

  /**
   * 按主键取单个积木位
   * @param {number|string} id 主键
   * @returns {Promise<object|null>} 行
   */
  async findById(id) {
    const m = model();
    if (!m) return null;
    return plain(await m.findByPk(Number(id)));
  }

  /**
   * 新建积木位（模板管理写）
   * @param {object} payload 列值
   * @param {{transaction?: object}} [options={}] 选项
   * @returns {Promise<object>} 行
   */
  async create(payload, options = {}) {
    const m = model();
    if (!m) throw new Error('CONFLICT:数据库模型未初始化，请先执行迁移');
    return plain(await m.create(payload, options.transaction ? { transaction: options.transaction } : {}));
  }

  /**
   * 更新积木位（停用而非删除用 enabled=false）
   * @param {number|string} id 主键
   * @param {object} patch 更新列
   * @returns {Promise<boolean>} 是否命中
   */
  async updateById(id, patch) {
    const m = model();
    if (!m) return false;
    const [affected] = await m.update(patch, { where: { id: Number(id) } });
    return Number(affected || 0) > 0;
  }

  /**
   * 软删积木位（仅未被 block_values 引用时由 service 调用；有数据的只能停用）
   * @param {number|string} id 主键
   * @param {object|null} deletedBy 删除人
   * @returns {Promise<boolean>} 是否命中
   */
  async softDeleteById(id, deletedBy = null) {
    const m = model();
    if (!m) return false;
    const [affected] = await m.update(
      { deletedAt: new Date(), deletedBy: deletedBy || null, enabled: false },
      { where: { id: Number(id), deletedAt: null } }
    );
    return Number(affected || 0) > 0;
  }

  /**
   * 检查积木位是否已被 block_values 引用（决定能否删除）
   * @param {number|string} id 模板积木位主键
   * @returns {Promise<number>} 引用行数
   */
  async countValuesByTemplateBlock(id) {
    try {
      const ValueModel = getModel('VaultBlockValue');
      if (!ValueModel) return 0;
      return Number(await ValueModel.count({ where: { templateBlockId: Number(id), deletedAt: null } }));
    } catch {
      return 0;
    }
  }
}

const templateBlockDao = new TemplateBlockDao();

export { TemplateBlockDao };
export default templateBlockDao;

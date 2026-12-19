/**
 * 藏宝阁内容模板 DAO（vault_templates）
 *
 * 只负责行读写；闭集校验与模板聚合全部在
 * `services/template.service.js`。未跑迁移或单元测试无 DB 时，读操作平滑
 * 降级为空数组（调用方得到空模板名录）。
 *
 * @author yijiu2025
 * @since 2026-12-11
 */
import { getModel } from '../../../framework/persistence/db/index.js';
import { createLogger } from '../../../framework/support/log/index.js';

const log = createLogger('app.dao-template-dao-js');

/**
 * 取模型（单元测试无 DB 时允许返回 null）
 * @returns {object|null} Sequelize Model
 */
function model() {
  try {
    return getModel('VaultTemplate');
  } catch (err) {
    log.warn('VaultTemplate 模型未就绪，返回 null', { err });
    return null;
  }
}

/**
 * 判断是否「表尚未迁移 / DB 未连接」类可降级错误
 * @param {unknown} err 捕获到的异常
 * @returns {boolean} 是否可降级为空表
 */
function isTableUnavailable(err) {
  const code = String(err?.original?.code || err?.parent?.code || err?.code || '');
  const msg = String(err?.message || '');
  return (
    code === 'ER_NO_SUCH_TABLE' ||
    msg.includes("doesn't exist") ||
    msg.includes('not initialized') ||
    msg.includes('Model not found')
  );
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

class TemplateDao {
  /**
   * 列出全部 DB 模板（表未迁移时降级为空数组）
   * @returns {Promise<object[]>} 模板行
   */
  async listAll() {
    const m = model();
    if (!m) return [];
    try {
      const rows = await m.findAll({
        order: [
          ['sortOrder', 'ASC'],
          ['id', 'ASC']
        ]
      });
      return rows.map(plain);
    } catch (err) {
      if (isTableUnavailable(err)) return [];
      throw err;
    }
  }

  /**
   * 按编码取单条模板
   * @param {string} code 模板编码
   * @returns {Promise<object|null>} 行
   */
  async findByCode(code) {
    const m = model();
    if (!m) return null;
    try {
      const row = await m.findOne({ where: { code } });
      return plain(row);
    } catch (err) {
      if (isTableUnavailable(err)) return null;
      throw err;
    }
  }

  /**
   * 按主键取单条模板
   * @param {number|string} id 模板主键
   * @returns {Promise<object|null>} 行
   */
  async findById(id) {
    const m = model();
    if (!m) return null;
    try {
      return plain(await m.findOne({ where: { id: Number(id) } }));
    } catch (err) {
      if (isTableUnavailable(err)) return null;
      throw err;
    }
  }

  /**
   * 创建模板行
   * @param {object} payload 列值
   * @returns {Promise<object>} 落库后的行
   */
  async create(payload) {
    const m = model();
    if (!m) throw new Error('CONFLICT:数据库模型未初始化，请先执行迁移');
    const row = await m.create(payload);
    return plain(row);
  }

  /**
   * 按编码更新
   * @param {string} code 模板编码
   * @param {object} patch 更新列
   * @returns {Promise<object|null>} 更新后的行
   */
  async updateByCode(code, patch) {
    const m = model();
    if (!m) throw new Error('CONFLICT:数据库模型未初始化，请先执行迁移');
    await m.update(patch, { where: { code } });
    return this.findByCode(code);
  }

  /**
   * 按编码删除
   * @param {string} code 模板编码
   * @returns {Promise<boolean>} 是否删除成功
   */
  async deleteByCode(code) {
    const m = model();
    if (!m) return false;
    const affected = await m.destroy({ where: { code } });
    return Number(affected || 0) > 0;
  }
}

const templateDao = new TemplateDao();

export { templateDao };
export default templateDao;

/**
 * 藏宝阁积木 DAO（vault_blocks）
 *
 * 只负责行读写；内置清单合并、权限与校验在 services/block.service.js。
 * 未迁移 / 无 DB 时读操作降级为空数组，内置积木仍可用。
 *
 * @author yijiu2025
 * @since 2026-12-11
 */
import { getModel } from '../../../framework/persistence/db/index.js';
import { createLogger } from '../../../framework/support/log/index.js';

const log = createLogger('app.dao-block-dao-js');

function model() {
  try {
    return getModel('VaultBlock');
  } catch (err) {
    log.warn('VaultBlock 模型未就绪，返回 null', { err });
    return null;
  }
}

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

function plain(row) {
  if (!row) return null;
  return typeof row.get === 'function' ? row.get({ plain: true }) : row;
}

class BlockDao {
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

  async findByCode(code) {
    const m = model();
    if (!m) return null;
    try {
      return plain(await m.findOne({ where: { code } }));
    } catch (err) {
      if (isTableUnavailable(err)) return null;
      throw err;
    }
  }

  async create(payload) {
    const m = model();
    if (!m) throw new Error('CONFLICT:数据库模型未初始化，请先执行迁移');
    return plain(await m.create(payload));
  }

  async updateByCode(code, patch) {
    const m = model();
    if (!m) throw new Error('CONFLICT:数据库模型未初始化，请先执行迁移');
    await m.update(patch, { where: { code } });
    return this.findByCode(code);
  }

  async deleteByCode(code) {
    const m = model();
    if (!m) return false;
    return Number((await m.destroy({ where: { code } })) || 0) > 0;
  }
}

const blockDao = new BlockDao();

export { blockDao };
export default blockDao;

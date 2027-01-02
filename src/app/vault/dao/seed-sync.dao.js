/**
 * 藏宝阁积木种子同步 DAO（vault_blocks / vault_template_blocks）
 *
 * 只负责种子同步所需的行读写，planSync / computeSeedHash 等纯判据仍在
 * services/seed-sync.js，避免把业务判断混进 DAO。
 *
 * @author yijiu2025
 * @since 2026-12-13
 */
import { Op } from 'sequelize';
import { getModel } from '../../../framework/persistence/db/index.js';

/** 取模型：每次现取，避免模块加载早于 sequelize 初始化 */
function model(name) {
  return getModel(name);
}

class SeedSyncDao {
  /** 取内置积木现有行（含软删，避免重复插入） */
  async listBuiltinBlocks() {
    return model('VaultBlock').findAll({ where: { source: 'builtin' }, raw: true });
  }

  /** 取被模板积木位引用的 blockId */
  async listReferencedBlockIds(ids) {
    const TemplateBlock = model('VaultTemplateBlock');
    if (!TemplateBlock || ids.length === 0) return [];
    const refs = await TemplateBlock.findAll({
      where: { blockId: { [Op.in]: ids } },
      attributes: ['blockId'],
      raw: true
    });
    return refs.map(r => Number(r.blockId)).filter(Boolean);
  }

  /** 事务内插入积木行 */
  async insertBlock(payload, transaction) {
    return model('VaultBlock').create(payload, { transaction });
  }

  /** 事务内按 code 更新积木行 */
  async updateBlock(code, patch, transaction) {
    return model('VaultBlock').update(patch, { where: { code }, transaction });
  }

  /** 事务入口（积木行读写共用同一事务） */
  async transaction() {
    return model('VaultBlock').sequelize.transaction();
  }
}

const seedSyncDao = new SeedSyncDao();

export { SeedSyncDao };
export default seedSyncDao;

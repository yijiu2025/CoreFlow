/**
 * 藏宝阁库概览快照 DAO（vault_catalog_snapshots）
 *
 * 只负责快照行的 upsert / 读取，以及与条目统计相关的 SQL 聚合；
 * 可见性档位映射（public / vip / admin）与判据复用留给 services/catalog-snapshot.service.js。
 *
 * @author yijiu2025
 * @since 2026-12-14
 */
import { getModel } from '../../../framework/persistence/db/index.js';

/** 取模型：每次现取，避免模块加载早于 sequelize 初始化 */
function model() {
  return getModel('VaultCatalogSnapshot');
}

class CatalogSnapshotDao {
  /** 按可见性分组统计条目数（SQL GROUP BY，绝不拉全表明细） */
  async aggregateItemTotals() {
    const [rows] = await getModel('VaultItem').sequelize.query(`
      SELECT visibility,
             COUNT(*) AS items,
             SUM(CASE WHEN collection_id IS NULL THEN 1 ELSE 0 END) AS unfiled
      FROM vault_items
      WHERE deleted_at IS NULL
      GROUP BY visibility
    `);
    return rows;
  }

  /** 幂等写入 id=1 的快照行 */
  async upsert(snapshot) {
    return model().upsert(snapshot);
  }

  /** 读单行快照 */
  async read() {
    const row = await model().findByPk(1);
    return row ? (typeof row.get === 'function' ? row.get({ plain: true }) : row) : null;
  }
}

const catalogSnapshotDao = new CatalogSnapshotDao();

export { CatalogSnapshotDao };
export default catalogSnapshotDao;

/**
 * 藏宝阁库概览快照重算（应对上亿条目）
 *
 * 由定时任务（scheduler/catalog-snapshot.js）调用，把「库里有多少条目」预聚合成
 * 一行快照；`/catalog` 请求只读这一行，O(1)，不再全表扫 vault_items。
 * 集合树计数由 `/collections` 实时聚合（仅小表与集合计数），不落快照。
 *
 * === 两条铁律 ===
 * 1. 聚合全部用 SQL GROUP BY 在数据库层做，只把「分组结果」（几十~几百行）拉回
 *    Node，绝不把上亿明细拉到内存。
 * 2. 可见性分层不退化：快照按 public/vip/admin 三档各存一份 totals，请求时按角色
 *    选一档。判据复用 access.service#canRead，不另起一套。
 *
 * @author yijiu2025
 * @since 2026-12-14
 */

import { getModel } from '../../../framework/persistence/db/index.js';
import { createLogger } from '../../../framework/support/log/index.js';
import { canRead } from './access.service.js';

const log = createLogger('app.vault.catalog-snapshot');

/** 可见性三档（顺序：低 → 高），判据复用 canRead */
const TIERS = ['public', 'vip', 'admin'];
const TIER_ROLES = { public: [], vip: ['vault_vip'], admin: ['vault_admin'] };

/** 按可见性分组的统计条 */
async function aggregateTotals() {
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

/**
 * 按可见档位映射 totals
 * @param {Array} rows aggregateTotals 结果
 * @returns {object} {public:{items,unfiled}, vip:{...}, admin:{...}}
 */
function mapTotalsByTier(rows = []) {
  const result = {};
  for (const tier of TIERS) {
    const roles = TIER_ROLES[tier];
    const acc = { items: 0, unfiled: 0 };
    for (const row of rows) {
      if (!canRead(row.visibility, roles)) continue;
      acc.items += Number(row.items) || 0;
      acc.unfiled += Number(row.unfiled) || 0;
    }
    result[tier] = acc;
  }
  return result;
}

/**
 * 重算并写入快照（幂等：始终 upsert id=1 那一行）
 * @param {{now?: Date}} options 便于测试注入时间
 * @returns {Promise<object>} 写入的快照摘要
 */
async function rebuild({ now = new Date() } = {}) {
  const totalsRows = await aggregateTotals();
  const totals = mapTotalsByTier(totalsRows);
  const snapshot = {
    id: 1,
    totals,
    builtAt: now
  };

  await getModel('VaultCatalogSnapshot').upsert(snapshot);
  log.info('库概览快照已重算', { items: totals.admin.items });
  return { builtAt: now, totals: totals.admin };
}

/**
 * 让快照在写操作后立刻反映真实数据。
 *
 * 背景：`/catalog` 只读这一行快照，而快照原本靠小时级定时任务重算。写操作主动
 * 失效，在返回前同步重算，保证紧接着的 `/catalog` 读到的一定是最新数据。
 *
 * 设计：
 *   · 同步 await：写操作返回时快照已更新，无「50ms 内又读到旧值」的竞态；
 *   · 绝不阻断主操作：重算失败只记日志，写操作照常成功返回；
 *   · 幂等：rebuild() 始终 upsert id=1 那一行，安全可重复；
 *   · 聚合是 SQL GROUP BY（几十~几百行），非全表拉明细，开销可控。
 *
 * @returns {Promise<void>} 不抛错（错误被吞掉并记日志）
 */
async function invalidate() {
  try {
    await rebuild();
  } catch (err) {
    log.warn('写操作后快照失效重算失败（不影响本次写操作）', { err });
  }
}

/**
 * 读快照（单行）
 * @returns {Promise<object|null>}
 */
async function read() {
  const row = await getModel('VaultCatalogSnapshot').findByPk(1);
  return row ? row.get({ plain: true }) : null;
}

export { TIERS, TIER_ROLES, rebuild, invalidate, read, mapTotalsByTier };

const catalogSnapshot = { rebuild, invalidate, read, TIERS, TIER_ROLES };

export default catalogSnapshot;

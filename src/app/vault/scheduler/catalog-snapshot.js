/**
 * 藏宝阁库概览快照任务（应用级，由 scheduler 按 `src/app/<app>/scheduler/` 约定发现）
 *
 * 每轮重算 vault_catalog_snapshot（按可见档位的统计条 total）。
 *
 * "近 7 天热度 / 精选"已移除；条目热度排序改由 `vault_items.access_count` 与
 * `/search?sort=featured` 承担。快照只保留状态统计，请求期 O(1)。
 *
 * 配置（data/scheduler_config.json → tasks.catalog-snapshot）：
 * - `enabled`：开关；`intervalHours`：重算间隔（默认 1 小时）。
 *
 * @author yijiu2025
 * @since 2026-12-14
 */

import catalogSnapshot from '../services/catalog-snapshot.service.js';
import { createLogger } from '../../../framework/support/log/index.js';

const log = createLogger('app.vault.scheduler.catalog-snapshot');

const catalogSnapshotTask = {
  /**
   * @param {object} app Fastify 实例（本任务不强依赖）
   * @param {object} taskConfig 任务配置
   * @returns {Promise<void>}
   */
  async run(app, taskConfig) {
    const summary = await catalogSnapshot.rebuild();
    log.info(`📊 [Scheduler:vault-catalog] 快照条目 ${summary.totals.items}`);
  }
};

export default catalogSnapshotTask;

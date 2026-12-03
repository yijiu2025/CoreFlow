/**
 * 审计日志保留清理任务
 *
 * `audit_logs` 是所有安全事件（登录/权限变更/密码修改/防火墙配置变更…）的唯一落点，
 * 此前只有管理后台的手动删除，没有任何自动保留策略 —— 表会随运行时间无限增长，
 * 最终拖慢所有带 created_at 排序的查询，且没有可控的回收窗口。
 *
 * 本任务沿用调度器的周期锁（一个周期内全集群只跑一次），按 `retentionDays`
 * 删除过期行。默认 365 天（在 scheduler/index.js 的 DEFAULT_CONFIG 里），
 * 可通过 data/scheduler_config.json 调整或关闭。
 *
 * 🔴 删除分批进行：单条 DELETE 一次删掉几十万行会长时间持锁，阻塞在线写入审计。
 *    每批最多 batchSize 行，删到不足一批即停。
 *
 * @author yijiu2025
 * @since 2026-12-03
 */
import { getModel } from '../../../persistence/db/index.js';
import { C } from '../../../../utils/index.js';
import { createLogger } from '../../../support/log/index.js';

const log = createLogger('framework.scheduler.tasks.audit-log-cleanup');

/**
 * 删除 created_at 早于保留窗口的审计行
 *
 * @param {number} retentionDays 保留天数；0 = 只保留当天（需运维显式配置）
 * @param {number} [batchSize=1000] 每批删除行数
 * @returns {Promise<number>} 实际删除行数
 */
async function pruneOldAuditLogs(retentionDays, batchSize = 1000) {
  const days = Number(retentionDays);
  if (!Number.isFinite(days) || days < 0) {
    throw new TypeError('retentionDays 必须是 >= 0 的数字');
  }
  const batch = Number(batchSize);
  if (!Number.isInteger(batch) || batch < 1) {
    throw new TypeError('batchSize 必须是 >= 1 的整数');
  }

  const cutoff = new Date(Date.now() - days * 86_400_000);
  const { sequelize } = getModel('AuditLog');

  let total = 0;
  for (;;) {
    // 派生表包一层：MySQL 不允许 DELETE 的子查询直接引用目标表
    // （"You can't specify target table for update in FROM clause"）。
    const [result] = await sequelize.query(
      `DELETE FROM audit_logs WHERE id IN (
         SELECT id FROM (
           SELECT id FROM audit_logs WHERE created_at < :cutoff ORDER BY id LIMIT :batch
         ) AS expired
       )`,
      { replacements: { cutoff, batch } }
    );
    const affected = Number(result?.affectedRows ?? 0);
    total += affected;
    if (affected < batch) break;
  }
  return total;
}

const auditLogCleanupTask = {
  /**
   * @param {object} app Fastify 实例（本任务不强依赖）
   * @param {object} taskConfig { enabled, intervalHours, retentionDays, batchSize }
   */
  async run(app, taskConfig) {
    const retentionDays = taskConfig?.retentionDays ?? 365;
    const batchSize = taskConfig?.batchSize ?? 1000;
    if (retentionDays === 0) {
      log.warn('⚠️ [Scheduler:auditLogCleanup] retentionDays=0：将删除全部历史审计日志（含今日之前所有行）');
    }
    const deleted = await pruneOldAuditLogs(retentionDays, batchSize);
    if (deleted > 0) {
      log.info(
        `🧹 [Scheduler:auditLogCleanup] ${C.cyan}清理过期审计日志: ${deleted} 行（超 ${retentionDays} 天）${C.reset}`
      );
    }
  }
};

export default auditLogCleanupTask;
export { pruneOldAuditLogs };

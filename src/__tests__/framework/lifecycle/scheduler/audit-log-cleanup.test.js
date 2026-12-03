/**
 * 审计日志保留策略回归
 *
 * 钉住三件事：
 *   1. pruneOldAuditLogs 分批删除到不足一批为止（避免几十万行单条 DELETE 长锁）；
 *   2. SQL 用派生表包一层（MySQL 不允许 DELETE 子查询直接引用目标表）且 cutoff 正确；
 *   3. 调度器默认配置带审计清理任务（365 天 / 1000 行），避免运维不知情下无限增长。
 *
 * 只替换 DB 模型来源，被测任务与调度器配置都是真身。
 *
 * @author yijiu2025
 * @since 2026-12-03
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';

let batches = [];
let nextBatch = () => 100;
const fakeSequelize = {
  query: async (sql, opts) => {
    batches.push({ sql, opts });
    const n = nextBatch();
    return [{ affectedRows: n }, {}];
  }
};

jest.unstable_mockModule('../../../../framework/persistence/db/index.js', () => ({
  getModel: () => ({ sequelize: fakeSequelize })
}));

const { pruneOldAuditLogs } = await import('../../../../framework/lifecycle/scheduler/tasks/audit-log-cleanup.js');

beforeEach(() => {
  batches = [];
  nextBatch = () => 100;
});

describe('pruneOldAuditLogs', () => {
  it('分批删除直到不足一批，返回实际删除总数', async () => {
    let call = 0;
    nextBatch = () => (call++ === 0 ? 100 : 3);

    const deleted = await pruneOldAuditLogs(30, 100);

    expect(deleted).toBe(103);
    expect(batches).toHaveLength(2);
  });

  it('DELETE 子查询用派生表包裹，且按保留天数算 cutoff', async () => {
    nextBatch = () => 0; // 第一批就不足，只跑一轮

    await pruneOldAuditLogs(365, 500);

    expect(batches).toHaveLength(1);
    expect(batches[0].sql).toContain('DELETE FROM audit_logs');
    expect(batches[0].sql).toContain('AS expired');
    expect(batches[0].opts.replacements.batch).toBe(500);
    const cutoff = batches[0].opts.replacements.cutoff;
    expect(cutoff.getTime()).toBeLessThanOrEqual(Date.now() - 365 * 86_400_000);
  });

  it('空表不产生额外批次', async () => {
    nextBatch = () => 0;
    expect(await pruneOldAuditLogs(365, 1000)).toBe(0);
    expect(batches).toHaveLength(1);
  });

  it('拒绝非法参数（retentionDays < 0 / batchSize < 1）', async () => {
    await expect(pruneOldAuditLogs(-1)).rejects.toThrow(/retentionDays/);
    await expect(pruneOldAuditLogs(30, 0)).rejects.toThrow(/batchSize/);
    expect(batches).toHaveLength(0);
  });
});

describe('调度器默认配置', () => {
  it('包含审计清理任务，默认保留 365 天、每批 1000 行', async () => {
    const { DEFAULT_CONFIG } = await import('../../../../framework/lifecycle/scheduler/index.js');
    expect(DEFAULT_CONFIG.tasks['audit-log-cleanup']).toEqual({
      enabled: true,
      intervalHours: 24,
      retentionDays: 365,
      batchSize: 1000
    });
  });
});

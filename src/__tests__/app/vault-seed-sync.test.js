/**
 * 内置积木种子同步 planSync 判据测试
 *
 * 判据：seed_hash 存的是「上次同步落库的种子哈希」，
 * 管理员改过的判据 = DB 当前内容哈希 ≠ seed_hash。
 */
import { describe, expect, it } from '@jest/globals';
import { computeRowHash, computeSeedHash, planSync } from '../../app/vault/services/seed-sync.js';

const seedEntry = {
  code: 'file-block',
  name: '文件积木',
  description: '说明',
  groupId: 'other',
  fieldSchema: [],
  fileSlots: [],
  specPrompt: '',
  sampleValues: {},
  version: 1,
  protocol: 1,
  enabled: true,
  source: 'builtin'
};

function rowFromSeed(entry, extra = {}) {
  return {
    ...entry,
    seedHash: computeSeedHash(entry),
    deletedAt: null,
    ...extra
  };
}

describe('vault seed-sync planSync', () => {
  it('种子升级（DB 未被管理员改过）时应用更新，不被误判为管理员修改', () => {
    const existing = rowFromSeed(seedEntry);
    const nextSeed = { ...seedEntry, version: 2, description: '种子升级说明' };
    const plan = planSync({ seed: [nextSeed], existing: [existing] });
    expect(plan.updates).toHaveLength(1);
    expect(plan.updates[0].patch).toMatchObject({ version: 2, description: '种子升级说明' });
    expect(plan.skips).toEqual([]);
  });

  it('管理员改过契约（DB 内容哈希 ≠ seed_hash）时保留 DB 值', () => {
    const existing = rowFromSeed(seedEntry, { description: '管理员手改' });
    const nextSeed = { ...seedEntry, version: 2 };
    const plan = planSync({ seed: [nextSeed], existing: [existing] });
    expect(plan.updates).toEqual([]);
    expect(plan.skips).toEqual([expect.objectContaining({ code: 'file-block', reason: 'modified_by_admin' })]);
  });

  it('DB 无此 code 时插入；种子删除且无引用时软删', () => {
    const plan = planSync({ seed: [seedEntry], existing: [] });
    expect(plan.inserts).toHaveLength(1);
    expect(plan.inserts[0].seedHash).toBe(computeSeedHash(seedEntry));

    const removedSeed = { ...seedEntry, code: 'old-block', name: '旧块' };
    const removedRow = rowFromSeed(removedSeed);
    const plan2 = planSync({ seed: [seedEntry], existing: [removedRow] });
    expect(plan2.softDeletes).toEqual([expect.objectContaining({ code: 'old-block', referenced: false })]);
    expect(computeRowHash(removedRow)).toBe(removedRow.seedHash);
  });
});

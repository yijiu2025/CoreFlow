/**
 * 发送审批流：全员 / 强弹先进 pending_approval，审批通过才回到可发送状态
 *
 * 这里守的是"不能绕过审批"：任何改动让敏感批次直接落到 draft/scheduled，
 * 管理员就会在不知情的情况下群发全员。
 *
 * @author yijiu2025
 * @since 2026-11-23
 */
process.env.NODE_ENV = 'test';

import { describe, it, expect, beforeEach, jest } from '@jest/globals';

const state = { batches: new Map(), seq: 0 };

jest.unstable_mockModule('../../../framework/persistence/db/index.js', () => ({
  getModel: () => null
}));

jest.unstable_mockModule('../../../app/notice/dao/send-governance.dao.js', () => ({
  default: {
    createBatch: async payload => {
      const batch = { id: ++state.seq, ...payload };
      state.batches.set(batch.id, batch);
      return { ...batch };
    },
    findBatch: async id => state.batches.get(Number(id)) || null,
    transitionStatus: async (id, from, to) => {
      const batch = state.batches.get(Number(id));
      if (!batch || batch.status !== from) return false;
      batch.status = to;
      return true;
    },
    findDueBatchIds: async () => [],
    findFailedDeliveries: async () => []
  }
}));

jest.unstable_mockModule('../../../app/notice/services/delivery.service.js', () => ({
  MAX_RECIPIENTS: 200,
  normalizeImages: images => (Array.isArray(images) ? images.slice(0, 6) : []),
  normalizeCardActions: actions => (Array.isArray(actions) ? actions.slice(0, 8) : []),
  send: async () => ({ total: 0, sent: 0, failed: 0, skipped: 0 })
}));

const service = await import('../../../app/notice/services/send-governance.service.js');

beforeEach(() => {
  state.batches.clear();
  state.seq = 0;
});

describe('发送审批', () => {
  it('全员草稿进待审批，普通草稿不受影响', async () => {
    const sensitive = await service.createDraft({
      eventCode: 'admin.announcement',
      allUsers: true,
      userIds: [],
      forcePopup: false
    });
    expect(sensitive.status).toBe('pending_approval');

    const normal = await service.createDraft({
      eventCode: 'admin.announcement',
      allUsers: false,
      userIds: [1],
      forcePopup: false
    });
    expect(normal.status).toBe('draft');
  });

  it('强弹草稿同样要审批', async () => {
    const batch = await service.createDraft({
      eventCode: 'system.alert',
      allUsers: false,
      userIds: [1],
      forcePopup: true
    });
    expect(batch.status).toBe('pending_approval');
  });

  it('待审批批次不能直接发送，审批通过后才可发送', async () => {
    const batch = await service.createDraft({
      eventCode: 'admin.announcement',
      allUsers: true,
      userIds: [],
      forcePopup: false
    });
    await expect(service.sendBatch(batch.id)).rejects.toThrow(/待审批/);

    const approved = await service.approveBatch(batch.id, { approved: true, reviewedBy: 7 });
    expect(approved.status).toBe('draft');
    await expect(service.sendBatch(batch.id)).resolves.toBeTruthy();
  });

  it('驳回后批次不可再发送', async () => {
    const batch = await service.createDraft({
      eventCode: 'admin.announcement',
      allUsers: true,
      userIds: [],
      forcePopup: false
    });
    const rejected = await service.approveBatch(batch.id, { approved: false, note: '范围过大' });
    expect(rejected.status).toBe('rejected');
    await expect(service.sendBatch(batch.id)).rejects.toThrow(/不允许立即发送/);
    await expect(service.approveBatch(batch.id, { approved: true })).rejects.toThrow(/不需要审批/);
  });

  it('敏感定时批次审批通过后回到 scheduled 等定时执行', async () => {
    const at = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const batch = await service.createSchedule(
      { eventCode: 'admin.announcement', allUsers: true, userIds: [], forcePopup: false },
      at
    );
    expect(batch.status).toBe('pending_approval');

    const approved = await service.approveBatch(batch.id, { approved: true });
    expect(approved.status).toBe('scheduled');
  });
});

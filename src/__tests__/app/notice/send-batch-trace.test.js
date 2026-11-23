/**
 * 直接 POST /send 也必须落批次账本
 *
 * 真实加载 delivery.service，DAO 里只补上 createBatch / updateBatchSummary 两个
 * 新增方法，验证 summary.batchId、消息与日志的 batch_id 归属以及汇总回写。
 *
 * @author yijiu2025
 * @since 2026-11-23
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';

const state = { batches: [], logs: [], messages: [], emails: [], summary: null };

jest.unstable_mockModule('../../../framework/support/log/index.js', () => ({
  default: { info() {}, warn() {}, error() {} }
}));

jest.unstable_mockModule('../../../framework/support/notice/services/email.js', () => ({
  default: {
    send: async (target, subject, body) => {
      state.emails.push({ target, subject, body });
      return true;
    }
  }
}));

jest.unstable_mockModule('../../../app/notice/dao/notice-center.dao.js', () => ({
  default: {
    createBatch: async payload => {
      const batch = { id: 77, ...payload };
      state.batches.push(batch);
      return batch;
    },
    updateBatchSummary: async (id, summary) => {
      state.summary = { id, ...summary };
    },
    findTemplate: async () => null,
    findTemplateByCode: async () => null,
    findEnabledTemplate: async () => null,
    findUserContacts: async () => [
      { id: 1, email: 'user1@example.com' },
      { id: 2, email: 'user2@example.com' }
    ],
    listSubscriptions: async () => [],
    listPreferences: async () => [],
    listAllActiveUserIds: async () => [1, 2],
    createMessage: async row => state.messages.push(row),
    // 真实 DAO 返回带 id 的 model；回填走 UPDATE 同一条，不能 INSERT 第二条
    createDeliveryLog: async row => ({ id: state.logs.push(row) }),
    updateDeliveryLog: async (id, patch) => {
      const row = state.logs[Number(id) - 1];
      if (row) Object.assign(row, patch);
      return true;
    }
  }
}));

const { send } = await import('../../../app/notice/services/delivery.service.js');

beforeEach(() => {
  state.batches = [];
  state.logs = [];
  state.messages = [];
  state.emails = [];
  state.summary = null;
});

describe('直接 send 的批次留痕', () => {
  it('summary 带 batchId，消息/日志带 batch_id，汇总回写批次', async () => {
    const summary = await send({ eventCode: 'admin.announcement', userIds: [1] });

    expect(summary).toMatchObject({ batchId: 77, total: 1, sent: 1, failed: 0 });
    expect(state.batches).toHaveLength(1);
    expect(state.batches[0]).toMatchObject({ eventCode: 'admin.announcement', source: 'direct', status: 'sent' });
    expect(state.messages[0]).toMatchObject({ userId: 1, batchId: 77 });
    expect(state.logs[0]).toMatchObject({ channel: 'inapp', status: 'sent', batchId: 77 });
    expect(state.summary).toMatchObject({ id: 77, sent: 1 });
  });

  it('retryPairs 只发列出的 (用户, 渠道)，不扩大到其它组合', async () => {
    const summary = await send({
      eventCode: 'user.created',
      userIds: [1, 2],
      retryPairs: [{ userId: 1, channel: 'email' }]
    });

    expect(summary).toMatchObject({ total: 1, sent: 1, failed: 0 });
    expect(state.logs).toHaveLength(1);
    expect(state.logs[0]).toMatchObject({ userId: 1, channel: 'email', status: 'sent' });
    expect(state.emails).toHaveLength(1);
    expect(state.messages).toHaveLength(0);
  });
});

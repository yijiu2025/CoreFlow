/**
 * 发送治理服务：草稿 / 定时 / 立即发送 / 精准重发 / 撤回 / 定时领取
 *
 * 真实加载 send-governance.service.js，DAO 与 delivery.service 在模块边界换成内存桩；
 * 状态流转用带 WHERE 语义的 transitionStatus 模拟，能验证"抢不到就不发"。
 *
 * @author yijiu2025
 * @since 2026-11-23
 */
process.env.NODE_ENV = 'test';

import { describe, it, expect, beforeEach, jest } from '@jest/globals';

const state = {
  ctx: null,
  failedPairs: [],
  receipts: [],
  stats: null,
  dueIds: [],
  denyClaimFor: new Set(),
  sendCalls: [],
  // 注入投递汇总：默认部分成功；测试可覆盖为「全失败/error 为空」等边界
  sendSummary: null
};

jest.unstable_mockModule('../../../framework/support/log/index.js', () => ({
  default: { info() {}, warn() {}, error() {} }
}));

jest.unstable_mockModule('../../../app/notice/dao/send-governance.dao.js', () => ({
  default: {
    createBatch: payload => state.ctx.dao.createBatch(payload),
    findBatch: id => state.ctx.dao.findBatch(id),
    pageBatches: query => state.ctx.dao.pageBatches(query),
    transitionStatus: (...args) => state.ctx.dao.transitionStatus(...args),
    findDueBatchIds: (...args) => state.ctx.dao.findDueBatchIds(...args),
    findFailedDeliveries: (...args) => state.ctx.dao.findFailedDeliveries(...args),
    recallMessages: (...args) => state.ctx.dao.recallMessages(...args),
    listReceipts: (...args) => state.ctx.dao.listReceipts(...args),
    stats: (...args) => state.ctx.dao.stats(...args),
    updateBatchSummary: (...args) => state.ctx.dao.updateBatchSummary(...args)
  }
}));

jest.unstable_mockModule('../../../app/notice/services/delivery.service.js', () => ({
  MAX_RECIPIENTS: 200,
  normalizeImages: images => (Array.isArray(images) ? images.slice(0, 6) : []),
  normalizeCardActions: actions => (Array.isArray(actions) ? actions.slice(0, 8) : []),
  send: async options => {
    state.sendCalls.push(options);
    return state.sendSummary || { total: 2, sent: 1, failed: 1, skipped: 0, batchId: options.batchId };
  }
}));

const service = await import('../../../app/notice/services/send-governance.service.js');

function createFakeDao() {
  const batches = new Map();
  let nextId = 1;
  const transitions = [];
  return {
    transitions,
    async createBatch(payload) {
      const row = {
        id: nextId++,
        ...payload,
        total: 0,
        sent: 0,
        failed: 0,
        skipped: 0,
        createdAt: new Date()
      };
      batches.set(row.id, row);
      return { ...row };
    },
    async findBatch(id) {
      const row = batches.get(Number(id));
      return row ? { ...row, config: { ...row.config } } : null;
    },
    async pageBatches({ status = '', pageNum = 1, pageSize = 20 } = {}) {
      let rows = [...batches.values()].filter(row => !status || row.status === status);
      rows = rows.slice((pageNum - 1) * pageSize, pageNum * pageSize);
      return { rows, total: batches.size };
    },
    async transitionStatus(id, from, to, extra = {}) {
      transitions.push([Number(id), from, to]);
      if (state.denyClaimFor.has(Number(id))) return false;
      const row = batches.get(Number(id));
      if (!row || row.status !== from) return false;
      Object.assign(row, extra, { status: to });
      return true;
    },
    async findDueBatchIds(now, limit = 5) {
      return state.dueIds.slice(0, limit);
    },
    async findFailedDeliveries(id) {
      return state.failedPairs;
    },
    async recallMessages(id) {
      return 2;
    },
    async listReceipts(id) {
      return state.receipts;
    },
    async stats(from, to) {
      return state.stats || { logs: [], batches: [], messages: 0, read: 0 };
    },
    async updateBatchSummary(id, summary) {
      const row = batches.get(Number(id));
      if (row) Object.assign(row, summary);
    }
  };
}

const validConfig = {
  eventCode: 'admin.announcement',
  userIds: [1],
  payload: { title: '维护' },
  channels: ['inapp', 'email']
};

beforeEach(() => {
  state.ctx = { dao: createFakeDao() };
  state.failedPairs = [];
  state.receipts = [];
  state.stats = null;
  state.dueIds = [];
  state.denyClaimFor = new Set();
  state.sendCalls = [];
  state.sendSummary = null;
});

describe('草稿与定时批次', () => {
  it('草稿按常量顺序归一渠道并记录创建人', async () => {
    const batch = await service.createDraft(validConfig, 7);
    expect(batch.status).toBe('draft');
    expect(batch.createdBy).toBe(7);
    expect(batch.config.channels).toEqual(['email', 'inapp']);
  });

  it('非法配置明确报错：未知事件 / 空收件人 / 非白名单强弹', async () => {
    await expect(service.createDraft({ ...validConfig, eventCode: 'nope' })).rejects.toThrow('未知事件');
    await expect(service.createDraft({ ...validConfig, userIds: [] })).rejects.toThrow('userIds 不能为空');
    await expect(service.createDraft({ ...validConfig, eventCode: 'user.created', forcePopup: true })).rejects.toThrow(
      '不允许强制弹窗'
    );
  });

  it('高影响草稿：默认 draft，bypassApproval 仍 draft，forceApproval 强制进审批队列', async () => {
    const highImpact = { ...validConfig, allUsers: true };
    expect((await service.createDraft(highImpact)).status).toBe('pending_approval');
    // 超管 bypass：存草稿不进审批（保留既有特权，从草稿箱仍可直发）
    expect((await service.createDraft(highImpact, 7, { bypassApproval: true })).status).toBe('draft');
    // 高影响通知在发送页点「提交审批」：即使超管也强制进审批
    expect((await service.createDraft(highImpact, 7, { bypassApproval: true, forceApproval: true })).status).toBe(
      'pending_approval'
    );
  });

  it('定时只接受未来 1 年内；合法时 status=scheduled', async () => {
    const past = new Date(Date.now() - 60 * 1000).toISOString();
    const tooFar = new Date(Date.now() + 366 * 24 * 60 * 60 * 1000).toISOString();
    await expect(service.createSchedule(validConfig, past)).rejects.toThrow('未来时间');
    await expect(service.createSchedule(validConfig, tooFar)).rejects.toThrow('最多提前 1 年');

    const soon = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const batch = await service.createSchedule(validConfig, soon, 9);
    expect(batch.status).toBe('scheduled');
    expect(batch.source).toBe('schedule');
    expect(batch.createdBy).toBe(9);
  });
});

describe('执行 / 重发 / 撤回', () => {
  it('立即发送草稿：带 batchId 调投递，状态流转 draft → processing → sent', async () => {
    const draft = await service.createDraft(validConfig);
    const result = await service.sendBatch(draft.id, { origin: 'https://example.com' });

    expect(state.sendCalls).toHaveLength(1);
    expect(state.sendCalls[0]).toMatchObject({ batchId: draft.id, eventCode: 'admin.announcement' });
    expect(state.sendCalls[0].origin).toBe('https://example.com');
    expect(result.status).toBe('sent');
    expect(state.ctx.dao.transitions).toEqual([
      [draft.id, 'draft', 'processing'],
      [draft.id, 'processing', 'sent']
    ]);
  });

  it('全失败（error 为空）的批次标 failed，不能再显示已发送', async () => {
    const draft = await service.createDraft(validConfig);
    // delivery 把逐条失败写进 failed 日志，summary.error 为空 —— 旧判据会误标 sent
    state.sendSummary = { total: 3, sent: 0, failed: 3, skipped: 0, batchId: draft.id };
    const result = await service.sendBatch(draft.id);

    expect(result.status).toBe('failed');
    expect(state.ctx.dao.transitions).toEqual([
      [draft.id, 'draft', 'processing'],
      [draft.id, 'processing', 'failed']
    ]);
  });

  it('全员落在免打扰被跳过（无成功也无失败）仍算正常执行 sent', async () => {
    const draft = await service.createDraft(validConfig);
    state.sendSummary = { total: 0, sent: 0, failed: 0, skipped: 3, batchId: draft.id };
    const result = await service.sendBatch(draft.id);
    expect(result.status).toBe('sent');
  });

  it('明确 error 且零投递仍标 failed', async () => {
    const draft = await service.createDraft(validConfig);
    state.sendSummary = { total: 0, sent: 0, failed: 0, skipped: 0, batchId: draft.id, error: 'userIds 为空' };
    const result = await service.sendBatch(draft.id);
    expect(result.status).toBe('failed');
  });

  it('重发只带失败 (userId, channel) 组合', async () => {
    const draft = await service.createDraft(validConfig);
    await service.sendBatch(draft.id);
    state.failedPairs = [
      { userId: 1, channel: 'email' },
      { userId: 2, channel: 'inapp' }
    ];

    const result = await service.retryBatch(draft.id);
    expect(result.retried).toBe(2);
    expect(state.sendCalls).toHaveLength(2);
    expect(state.sendCalls[1].retryPairs).toEqual(state.failedPairs);
  });

  it('审批通过即发送：无定时批次自动投递到 sent；驳回不投递', async () => {
    const highImpact = { ...validConfig, allUsers: true };
    const batch = await service.createDraft(highImpact, 7, { forceApproval: true });
    expect(batch.status).toBe('pending_approval');

    const approved = await service.approveBatch(batch.id, { approved: true, reviewedBy: 8 });
    expect(approved.status).toBe('sent');
    expect(state.sendCalls).toHaveLength(1);
    expect(state.sendCalls[0]).toMatchObject({ batchId: batch.id, eventCode: 'admin.announcement' });

    const rejectedBatch = await service.createDraft(highImpact, 7, { forceApproval: true });
    const rejected = await service.approveBatch(rejectedBatch.id, { approved: false, reviewedBy: 8 });
    expect(rejected.status).toBe('rejected');
    expect(state.sendCalls).toHaveLength(1);
  });

  it('定时批次审批通过后保持 scheduled，不立即投递', async () => {
    const soon = new Date(Date.now() + 60 * 1000).toISOString();
    const highImpact = { ...validConfig, allUsers: true };
    const batch = await service.createSchedule(highImpact, soon, 7);
    expect(batch.status).toBe('pending_approval');

    const approved = await service.approveBatch(batch.id, { approved: true, reviewedBy: 8 });
    expect(approved.status).toBe('scheduled');
    expect(state.sendCalls).toHaveLength(0);
  });

  it('撤回：定时批次取消；已发批次软删消息并标记 recalled', async () => {
    const soon = new Date(Date.now() + 60 * 1000).toISOString();
    const scheduled = await service.createSchedule(validConfig, soon);
    const cancelled = await service.recallBatch(scheduled.id);
    expect(cancelled.status).toBe('cancelled');
    expect(cancelled.cancelled).toBe(true);
    expect(cancelled.recalled).toBe(2);

    const draft = await service.createDraft(validConfig);
    const sent = await service.sendBatch(draft.id);
    const recalled = await service.recallBatch(sent.id);
    expect(recalled.status).toBe('recalled');
  });
});

describe('定时领取与统计', () => {
  it('claimDueBatch 只返回条件更新抢到的批次', async () => {
    const soon = new Date(Date.now() + 60 * 1000).toISOString();
    const first = await service.createSchedule(validConfig, soon);
    const second = await service.createSchedule(validConfig, soon);
    state.dueIds = [first.id, second.id];
    // 第一个批次被别的实例抢走：条件更新返回 false
    state.denyClaimFor.add(first.id);

    const claimed = await service.claimDueBatch(state.ctx.dao, new Date());
    expect(claimed.id).toBe(second.id);
    expect(state.ctx.dao.transitions).toContainEqual([first.id, 'scheduled', 'processing']);
    expect(state.ctx.dao.transitions).toContainEqual([second.id, 'scheduled', 'processing']);
  });

  it('回执统计已读数；没有到期的批次时 claimDueBatch 返回 null', async () => {
    state.receipts = [
      { userId: 1, username: '甲', readAt: new Date().toISOString(), forcePopup: true, popupConfirmedAt: null },
      { userId: 2, username: '乙', readAt: null, forcePopup: false, popupConfirmedAt: null }
    ];
    const draft = await service.createDraft(validConfig);
    const receipts = await service.getReceipts(draft.id);
    expect(receipts).toMatchObject({ total: 2, readCount: 1 });

    expect(await service.claimDueBatch(state.ctx.dao, new Date())).toBeNull();
  });

  it('统计按批次汇总计数，渠道标签来自常量，readRate 为比例', async () => {
    state.stats = {
      logs: [
        { channel: 'email', status: 'sent' },
        { channel: 'email', status: 'failed' },
        { channel: 'inapp', status: 'sent' }
      ],
      batches: [{ total: 5, sent: 3, failed: 1, skipped: 1 }],
      messages: 10,
      read: 4
    };
    const result = await service.getStats({ from: '2026-11-01', to: '2026-11-30' });
    expect(result).toMatchObject({ total: 5, sent: 3, failed: 1, skipped: 1, readRate: 0.4 });
    expect(result.byChannel).toEqual([
      { channel: 'email', label: '邮件', sent: 1, failed: 1 },
      { channel: 'inapp', label: '站内', sent: 1, failed: 0 }
    ]);
  });

  it('统计按 DAO 下推的 GROUP BY 聚合行累加，不把 cnt 当成一条', async () => {
    state.stats = {
      logs: [
        { channel: 'email', status: 'sent', cnt: 120 },
        { channel: 'email', status: 'failed', cnt: 3 },
        { channel: 'inapp', status: 'sent', cnt: 88 }
      ],
      batches: [{ total: 211, sent: 208, failed: 3, skipped: 0 }],
      messages: 88,
      read: 44
    };
    const result = await service.getStats({ from: '2026-11-01', to: '2026-11-30' });
    expect(result.total).toBe(211);
    expect(result.byChannel).toEqual([
      { channel: 'email', label: '邮件', sent: 120, failed: 3 },
      { channel: 'inapp', label: '站内', sent: 88, failed: 0 }
    ]);
  });
});

/**
 * 循环定时计划：规则计算 + 审批生命周期 + 到期触发
 *
 * 真实加载 schedule.service.js，DAO 与发送层换成内存桩。重点验证
 * "按规则推进下一次时间" 和 "条件更新抢锁后才生成 batch" —— 这两处错了
 * 分别会表现为「每天都发在错误时间」和「多实例重复发信」，都不会报错。
 *
 * @author yijiu2025
 * @since 2026-11-29
 */
process.env.NODE_ENV = 'test';

import { describe, it, expect, beforeEach, jest } from '@jest/globals';

const state = {
  schedules: new Map(),
  batches: [],
  sendCalls: [],
  seq: 0,
  claimBlocked: false
};

function makeSchedule(patch = {}) {
  const id = ++state.seq;
  const row = {
    id,
    name: '每日提醒',
    eventCode: 'admin.announcement',
    status: 'active',
    repeatType: 'daily',
    repeatRule: { timezoneOffset: 0, times: ['09:00'] },
    nextRunAt: new Date('2026-11-30T09:00:00.000Z'),
    runCount: 0,
    maxRuns: null,
    endAt: null,
    approvalStatus: 'none',
    createdBy: 7,
    config: { eventCode: 'admin.announcement', channels: ['email'] },
    ...patch
  };
  state.schedules.set(id, row);
  return row;
}

jest.unstable_mockModule('../../../app/notice/dao/schedule.dao.js', () => ({
  default: {
    create: async payload => {
      const row = makeSchedule(payload);
      return { ...row };
    },
    findById: async id => {
      const row = state.schedules.get(Number(id));
      return row ? { ...row } : null;
    },
    page: async () => ({ rows: [], total: 0 }),
    update: async (id, patch) => {
      const row = state.schedules.get(Number(id));
      if (!row) return false;
      Object.assign(row, patch);
      return true;
    },
    findDue: async () => [],
    claim: async (id, expected, patch) => {
      if (state.claimBlocked) return false;
      const row = state.schedules.get(Number(id));
      if (!row || row.status !== 'active') return false;
      if (new Date(row.nextRunAt).getTime() !== new Date(expected).getTime()) return false;
      Object.assign(row, patch);
      return true;
    },
    pageBatches: async () => ({ rows: [], total: 0 })
  }
}));

jest.unstable_mockModule('../../../app/notice/dao/send-governance.dao.js', () => ({
  default: {
    createBatch: async payload => {
      const batch = { id: ++state.seq, status: 'draft', ...payload };
      state.batches.push(batch);
      return batch;
    },
    findBatch: async id => state.batches.find(item => item.id === Number(id)) || null
  }
}));

jest.unstable_mockModule('../../../app/notice/services/send-governance.service.js', () => ({
  normalizeBatchConfig: config => ({ eventCode: 'admin.announcement', ...config }),
  needsApproval: config => Boolean(config.allUsers || config.forcePopup),
  sendBatch: async (id, options) => {
    state.sendCalls.push({ id, options });
    return { id, status: 'sent' };
  }
}));

jest.unstable_mockModule('../../../app/notice/services/event-registry.service.js', () => ({
  ensureLoaded: async () => {}
}));

jest.unstable_mockModule('../../../framework/support/log/index.js', () => ({
  default: { error: () => {}, warn: () => {}, info: () => {} }
}));

const service = await import('../../../app/notice/services/schedule.service.js');

beforeEach(() => {
  state.schedules.clear();
  state.batches = [];
  state.sendCalls = [];
  state.seq = 0;
  state.claimBlocked = false;
});

describe('循环规则计算', () => {
  it('normalizeRepeat 丢弃非法时间，缺省回落到 09:00', () => {
    expect(service.normalizeRepeat('daily', { times: ['9:00', '25:99', '18:30'] }).repeatRule.times).toEqual(['18:30']);
    expect(service.normalizeRepeat('daily', { times: ['bad'] }).repeatRule.times).toEqual(['09:00']);
  });

  it('daily 找下一个时间点，含跨天', () => {
    const rule = { timezoneOffset: 0, times: ['09:00', '18:00'] };
    expect(service.nextAfter('daily', rule, new Date('2026-11-30T08:00:00.000Z')).toISOString()).toBe(
      '2026-11-30T09:00:00.000Z'
    );
    expect(service.nextAfter('daily', rule, new Date('2026-11-30T09:00:00.000Z')).toISOString()).toBe(
      '2026-11-30T18:00:00.000Z'
    );
    expect(service.nextAfter('daily', rule, new Date('2026-11-30T19:00:00.000Z')).toISOString()).toBe(
      '2026-12-01T09:00:00.000Z'
    );
  });

  it('daily 按 UTC+8 偏移计算墙上时间', () => {
    const rule = { timezoneOffset: 480, times: ['09:00'] };
    // UTC 00:30 = 北京 08:30 → 下次是北京 09:00 = UTC 01:00
    expect(service.nextAfter('daily', rule, new Date('2026-11-30T00:30:00.000Z')).toISOString()).toBe(
      '2026-11-30T01:00:00.000Z'
    );
  });

  it('weekly 只落在指定星期，interval 按固定分钟推进', () => {
    // 2026-11-30 是周一(1)，指定周三(3)
    expect(
      service
        .nextAfter('weekly', { timezoneOffset: 0, times: ['09:00'], weekdays: [3] }, new Date('2026-11-30T09:00:00Z'))
        .toISOString()
    ).toBe('2026-12-02T09:00:00.000Z');
    expect(service.nextAfter('interval', { everyMinutes: 90 }, new Date('2026-11-30T09:00:00Z')).toISOString()).toBe(
      '2026-11-30T10:30:00.000Z'
    );
  });
});

describe('创建与审批', () => {
  it('敏感任务首次进入待审批；超管创建直接 approved + active', async () => {
    const pending = await service.create(
      {
        name: '全员通知',
        config: { eventCode: 'admin.announcement', allUsers: true },
        repeatType: 'daily',
        repeatRule: { times: ['09:00'] }
      },
      1
    );
    expect(pending).toMatchObject({ status: 'pending_approval', approvalStatus: 'pending' });

    const approved = await service.create(
      {
        name: '超管全员通知',
        config: { eventCode: 'admin.announcement', allUsers: true },
        repeatType: 'daily',
        repeatRule: { times: ['09:00'] }
      },
      1,
      { bypassApproval: true }
    );
    expect(approved).toMatchObject({ status: 'active', approvalStatus: 'approved' });
  });

  it('审批通过后转 active；不能审批自己创建的计划', async () => {
    const row = makeSchedule({ approvalStatus: 'pending', status: 'pending_approval', createdBy: 7 });
    await expect(service.approve(row.id, { reviewedBy: 7 })).rejects.toThrow('不能审批自己创建的计划');
    const done = await service.approve(row.id, { reviewedBy: 9, note: 'ok' });
    expect(done).toMatchObject({ status: 'active', approvalStatus: 'approved', approvedBy: 9 });
  });

  it('createdBy 为字符串时同样拦截自审（BIGINT 驱动返回字符串，不得绕过）', async () => {
    const row = makeSchedule({ approvalStatus: 'pending', status: 'pending_approval', createdBy: '7' });
    // 旧判据用严格相等：'7' === 7 为 false，会让创建者自己审过
    await expect(service.approve(row.id, { reviewedBy: 7 })).rejects.toThrow('不能审批自己创建的计划');
    // 换人审批仍正常放行
    const done = await service.approve(row.id, { reviewedBy: 9 });
    expect(done).toMatchObject({ status: 'active', approvalStatus: 'approved' });
  });
});

describe('到期触发', () => {
  it('抢锁成功后生成 batch 并复用 sendBatch，计划推进到下一次', async () => {
    const row = makeSchedule({
      nextRunAt: new Date('2026-11-30T09:00:00.000Z'),
      repeatRule: { timezoneOffset: 0, times: ['09:00'] }
    });
    const batch = await service.triggerOnce(row);
    expect(batch).toMatchObject({ status: 'draft', source: 'schedule', scheduleId: row.id });
    expect(state.sendCalls).toHaveLength(1);
    expect(state.schedules.get(row.id)).toMatchObject({
      runCount: 1,
      status: 'active',
      lastRunAt: new Date('2026-11-30T09:00:00.000Z')
    });
    expect(new Date(state.schedules.get(row.id).nextRunAt).toISOString()).toBe('2026-12-01T09:00:00.000Z');
  });

  it('没抢到锁就不生成 batch（多实例互斥）', async () => {
    const row = makeSchedule();
    state.claimBlocked = true;
    expect(await service.triggerOnce(row)).toBeNull();
    expect(state.batches).toHaveLength(0);
    expect(state.sendCalls).toHaveLength(0);
  });

  it('达到 maxRuns 后置 ended，不再排下一次', async () => {
    const row = makeSchedule({ maxRuns: 1, repeatRule: { timezoneOffset: 0, times: ['09:00'] } });
    await service.triggerOnce(row);
    expect(state.schedules.get(row.id)).toMatchObject({ status: 'ended', runCount: 1, nextRunAt: null });
  });
});

describe('编辑与再次开启', () => {
  it('改重复方式/时间会重算 nextRunAt，且不重置 runCount', async () => {
    const row = makeSchedule({
      runCount: 2,
      nextRunAt: new Date('2026-11-30T09:00:00Z'),
      repeatType: 'daily',
      repeatRule: { timezoneOffset: 0, times: ['09:00'] }
    });
    const updated = await service.update(row.id, {
      repeatType: 'weekly',
      repeatRule: { timezoneOffset: 0, times: ['18:30'], weekdays: [3] },
      maxRuns: 5,
      name: '周报提醒'
    });
    expect(updated).toMatchObject({ repeatType: 'weekly', maxRuns: 5, name: '周报提醒', runCount: 2 });
    // 从"现在前一秒"起算，下一次周三 18:30 必须是未来
    expect(new Date(updated.nextRunAt).getTime()).toBeGreaterThan(Date.now());
  });

  it('指定未来 scheduledAt 直接作为下次执行时间；过去时间被拒', async () => {
    const row = makeSchedule({ repeatType: 'once', nextRunAt: new Date('2026-11-30T09:00:00Z') });
    const future = new Date(Date.now() + 3600 * 1000);
    const updated = await service.update(row.id, { scheduledAt: future.toISOString() });
    expect(new Date(updated.nextRunAt).getTime()).toBe(future.getTime());
    await expect(service.update(row.id, { scheduledAt: '2020-01-01T00:00:00Z' })).rejects.toThrow('未来时间');
  });

  it('重启 ended 计划：按规则重排、次数清零、转 active', async () => {
    const row = makeSchedule({ status: 'ended', runCount: 3, nextRunAt: null, approvalStatus: 'approved' });
    const restarted = await service.restart(row.id);
    expect(restarted).toMatchObject({ status: 'active', runCount: 0 });
    expect(new Date(restarted.nextRunAt).getTime()).toBeGreaterThan(Date.now());
  });

  it('驳回 / 待审批计划不能直接重启；运行中计划不能重启', async () => {
    const rejected = makeSchedule({ status: 'ended', approvalStatus: 'rejected' });
    await expect(service.restart(rejected.id)).rejects.toThrow('已被驳回');
    const pending = makeSchedule({ status: 'ended', approvalStatus: 'pending' });
    await expect(service.restart(pending.id)).rejects.toThrow('尚未审批');
    const active = makeSchedule({ status: 'active', approvalStatus: 'approved' });
    await expect(service.restart(active.id)).rejects.toThrow('不能再次开启');
  });
});

/**
 * 频率上限：按事件设置每人每日上限，超限的人在投递前被过滤
 *
 * @author yijiu2025
 * @since 2026-11-23
 */
process.env.NODE_ENV = 'test';

import { describe, it, expect, jest } from '@jest/globals';

const state = {
  rule: { maxPerDay: 2, enabled: true },
  todayRows: []
};

jest.unstable_mockModule('../../../framework/persistence/db/index.js', () => ({
  getModel: name => {
    if (name === 'notice.NoticeRateRule') {
      return {
        findOne: async () => (state.rule ? { get: () => ({ ...state.rule }) } : null)
      };
    }
    if (name === 'notice.NoticeDeliveryLog') {
      return {
        findAll: async () => state.todayRows.map(userId => ({ userId }))
      };
    }
    return null;
  }
}));

const service = await import('../../../app/notice/services/rate-limit.service.js');

describe('频率上限', () => {
  it('超过上限的收件人被跳过，未超限的照常投递', async () => {
    // 用户 1 今日已收 2 条（达上限），用户 2 已收 1 条，用户 3 没收到
    state.todayRows = [1, 1, 2];
    const result = await service.filterRecipients([1, 2, 3], 'user.created');
    expect(result).toEqual({ allowed: [2, 3], limited: [1] });
  });

  it('没配规则时全部放行', async () => {
    state.rule = null;
    const result = await service.filterRecipients([1, 2], 'user.created');
    expect(result).toEqual({ allowed: [1, 2], limited: [] });
  });

  it('规则停用或上限为 0 都表示不限', async () => {
    state.rule = { maxPerDay: 1, enabled: false };
    expect((await service.filterRecipients([1, 2], 'user.created')).limited).toEqual([]);
    state.rule = { maxPerDay: 0, enabled: true };
    expect((await service.filterRecipients([1, 2], 'user.created')).limited).toEqual([]);
  });

  it('保存规则拒绝负数与非整数', async () => {
    await expect(service.saveRule({ eventCode: 'a.b', maxPerDay: -1 })).rejects.toThrow(/非负整数/);
    await expect(service.saveRule({ eventCode: 'a.b', maxPerDay: 1.5 })).rejects.toThrow(/非负整数/);
  });
});

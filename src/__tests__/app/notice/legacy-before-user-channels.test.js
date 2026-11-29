/**
 * 迁移前代码路径兼容
 *
 * notice_user_channels 表还没建（或 DAO 桩是迁移前的版本）时，
 * send() 不能因为多读了绑定而崩掉：没有 listUserChannelsByUserIds 方法就跳过，
 * 渠道与投递行为与本次改造前完全一致。
 *
 * @author yijiu2025
 * @since 2026-11-23
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';

const state = { users: [{ id: 1, email: 'user@example.com' }], logs: [], messages: [], emails: [], webhookUrl: '' };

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
    findTemplate: async () => null,
    findTemplateByCode: async () => null,
    findEnabledTemplate: async () => null,
    findUserContacts: async () => state.users,
    listSubscriptions: async () => [],
    listPreferences: async () => [],
    listAllActiveUserIds: async () => state.users.map(user => user.id),
    // 故意不提供 listUserChannelsByUserIds —— 模拟迁移前 DAO
    createMessage: async row => {
      state.messages.push(row);
      return { id: 1 };
    },
    createDeliveryLog: async row => {
      state.logs.push(row);
      return { id: 1 };
    }
  }
}));

jest.unstable_mockModule('../../../app/notice/dao/notice.js', () => ({
  default: { getConfig: async () => ({ url: state.webhookUrl, token: '', mentionAll: false }) }
}));

const { send, sendViaChannel } = await import('../../../app/notice/services/delivery.service.js');

beforeEach(() => {
  state.logs = [];
  state.messages = [];
  state.emails = [];
  state.webhookUrl = '';
});

describe('迁移前 DAO（无批量绑定方法）', () => {
  it('自动投递仍按事件默认渠道，send 不抛异常', async () => {
    const summary = await send({ eventCode: 'admin.announcement', userIds: [1] });
    expect(summary).toMatchObject({ total: 1, sent: 1, failed: 0 });
    expect(summary.error).toBeUndefined();
    expect(state.messages).toHaveLength(1);
    expect(state.logs[0].channel).toBe('inapp');
  });

  it('锁定事件按默认渠道发邮件+站内，不受 DAO 缺批量绑定方法影响', async () => {
    const summary = await send({ eventCode: 'user.created', userIds: [1] });
    expect(summary).toMatchObject({ total: 2, sent: 2 });
    expect(state.emails).toHaveLength(1);
    expect(state.messages).toHaveLength(1);
  });

  it('飞书没有绑定时明确失败，不会因 DAO 缺方法而假成功', async () => {
    await expect(sendViaChannel('feishu', { subject: '标题', body: '正文' })).resolves.toEqual({
      ok: false,
      error: '该渠道需要先在通知偏好里绑定个人机器人'
    });
  });
});

/**
 * 手动发送「指定渠道」的投递回归
 *
 * 约定：channels 为空 = 原链路（订阅/偏好/事件默认）；传了 = 管理员显式指定，
 * 只往这些渠道投且绕过订阅/用户开关（与手选模板同口径），免打扰仍按渠道偏好判定。
 * 与手选模板正交（模板决定内容、渠道决定发到哪）；与强弹冲突时必须明确报错，不能静默少发一路。
 *
 * @author yijiu2025
 * @since 2026-11-23
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';

const state = {
  templates: new Map(),
  users: [],
  subscriptions: [],
  preferences: [],
  messages: [],
  logs: [],
  emails: []
};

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
    findTemplate: async id => state.templates.get(Number(id)) || null,
    findTemplateByCode: async () => null,
    findEnabledTemplate: async () => null,
    findUserContacts: async () => state.users,
    listSubscriptions: async () => state.subscriptions,
    listPreferences: async () => state.preferences,
    listAllActiveUserIds: async () => state.users.map(user => user.id),
    createMessage: async row => {
      state.messages.push(row);
      return { id: state.messages.length };
    },
    createDeliveryLog: async row => {
      state.logs.push(row);
      return { id: state.logs.length };
    }
  }
}));

const { send, buildDeliveries } = await import('../../../app/notice/services/delivery.service.js');
const { getEvent } = await import('../../../app/notice/constants.js');

function addTemplate({ id, code, name, channel, subject = '', body = '<p>正文</p>', enabled = true }) {
  const plain = { id, code, name, channel, subject, body, variables: [], enabled };
  state.templates.set(id, { ...plain, get: () => plain });
}

beforeEach(() => {
  state.templates.clear();
  state.users = [{ id: 1, email: 'user@example.com' }];
  state.subscriptions = [];
  state.preferences = [];
  state.messages = [];
  state.logs = [];
  state.emails = [];
});

describe('buildDeliveries：显式渠道绕过订阅，但不越过手选模板', () => {
  it('传了渠道就用它，忽略全局订阅与事件默认渠道', () => {
    const deliveries = buildDeliveries({
      event: getEvent('admin.announcement'),
      userIds: [1],
      subscriptions: [{ channel: 'inapp', enabled: false }],
      allowedChannels: ['email', 'inapp']
    });

    expect(deliveries.map(item => item.channel)).toEqual(['email', 'inapp']);
  });

  it('显式渠道优先于手选模板渠道：多渠道时逐路投递，不再被模板收窄成一路', () => {
    const deliveries = buildDeliveries({
      event: getEvent('user.created'),
      userIds: [1],
      allowedChannels: ['email', 'inapp'],
      overrideChannel: 'inapp'
    });

    expect(deliveries.map(item => item.channel)).toEqual(['email', 'inapp']);
  });

  it('空数组 = 不限制，回到事件默认渠道', () => {
    const deliveries = buildDeliveries({
      event: getEvent('admin.announcement'),
      userIds: [1],
      allowedChannels: []
    });

    expect(deliveries.map(item => item.channel)).toEqual(['inapp']);
  });

  it('锁定事件：管理员路由多渠道生效，用户偏好不参与决策', () => {
    const deliveries = buildDeliveries({
      event: getEvent('user.created'),
      userIds: [1],
      // 路由放开邮件+站内；用户偏好却想把站内关掉
      subscriptions: [{ channel: ['email', 'inapp'], enabled: true }],
      preferences: [{ userId: 1, channel: 'inapp', enabled: false }]
    });

    // 必达事件不受用户开关影响，只认管理员配的渠道
    expect(deliveries.map(item => item.channel)).toEqual(['email', 'inapp']);
  });

  it('锁定事件无路由时回落事件默认渠道（邮件+站内）', () => {
    const deliveries = buildDeliveries({
      event: getEvent('user.created'),
      userIds: [1],
      subscriptions: []
    });

    expect(deliveries.map(item => item.channel)).toEqual(['email', 'inapp']);
  });
});

describe('send：显式渠道的校验与实际投递', () => {
  it('默认只走站内的事件，指定邮件渠道后确实发邮件且站内没有消息', async () => {
    const summary = await send({
      eventCode: 'admin.announcement',
      userIds: [1],
      payload: { title: '维护' },
      channels: ['email']
    });

    expect(summary).toMatchObject({ total: 1, sent: 1, failed: 0 });
    expect(state.emails).toHaveLength(1);
    expect(state.messages).toHaveLength(0);
    expect(state.logs.map(row => row.channel)).toEqual(['email']);
  });

  it('多渠道一次投递：顺序跟常量表，不被调用方传参顺序带偏', async () => {
    const summary = await send({
      eventCode: 'user.created',
      userIds: [1],
      channels: ['inapp', 'email']
    });

    expect(summary).toMatchObject({ total: 2, sent: 2, failed: 0 });
    expect(state.logs.map(row => row.channel)).toEqual(['email', 'inapp']);
  });

  it('手选模板与渠道正交：站内模板也能发邮件，两路都收这封内容', async () => {
    addTemplate({
      id: 21,
      code: 'user.create',
      name: '站内公告',
      channel: 'inapp',
      subject: '统一标题',
      body: '<p>统一正文</p>'
    });

    const summary = await send({
      eventCode: 'admin.announcement',
      userIds: [1],
      templateId: 21,
      channels: ['email', 'inapp']
    });

    expect(summary).toMatchObject({ total: 2, sent: 2, failed: 0 });
    expect(state.emails[0].subject).toBe('统一标题');
    expect(state.emails[0].body).toContain('统一正文');
    expect(state.messages[0].title).toBe('统一标题');
    expect(state.messages[0].body).toContain('统一正文');
  });

  it('强弹 + 渠道未含站内时明确报错', async () => {
    const summary = await send({
      eventCode: 'admin.announcement',
      userIds: [1],
      forcePopup: true,
      channels: ['email']
    });

    expect(summary.total).toBe(0);
    expect(summary.error).toContain('强制弹窗只支持站内渠道');
    expect(state.emails).toHaveLength(0);
  });

  it('手选邮件模板 + 渠道含站内 + 强弹：两路都用手选模板，站内那条带 forcePopup', async () => {
    addTemplate({
      id: 31,
      code: 'test',
      name: '维护邮件',
      channel: 'email',
      subject: '【维护】{{title}}',
      body: '<p>{{title}}</p>'
    });
    state.autoTemplate = null;

    const summary = await send({
      eventCode: 'admin.announcement',
      userIds: [1],
      payload: { title: '今晚维护' },
      templateId: 31,
      forcePopup: true,
      channels: ['email', 'inapp']
    });

    expect(summary).toMatchObject({ total: 2, sent: 2, failed: 0 });
    expect(state.emails).toHaveLength(1);
    expect(state.emails[0].subject).toBe('【维护】今晚维护');
    // 站内那一路也用手选模板渲染（模板对所有渠道统一），但要带强弹标记
    expect(state.messages).toHaveLength(1);
    expect(state.messages[0]).toMatchObject({ userId: 1, eventCode: 'admin.announcement', forcePopup: true });
    expect(state.messages[0].title).toBe('【维护】今晚维护');
    expect(state.logs.map(row => row.channel)).toEqual(['email', 'inapp']);
  });

  it('同上手选站内模板 + 多渠道 + 强弹：站内那一路仍用手选模板渲染并带强弹', async () => {
    addTemplate({
      id: 32,
      code: 'anything',
      name: '公告',
      channel: 'inapp',
      subject: '【公告】{{title}}',
      body: '<p>{{title}}</p>'
    });

    const summary = await send({
      eventCode: 'admin.announcement',
      userIds: [1],
      payload: { title: '站内公告' },
      templateId: 32,
      forcePopup: true,
      channels: ['email', 'inapp']
    });

    expect(summary).toMatchObject({ total: 2, sent: 2 });
    expect(state.messages[0]).toMatchObject({ title: '【公告】站内公告', forcePopup: true });
  });

  it('未知渠道明确报错，不静默只发已知的那几路', async () => {
    const summary = await send({
      eventCode: 'user.created',
      userIds: [1],
      channels: ['email', 'carrier-pigeon']
    });

    expect(summary.total).toBe(0);
    expect(summary.error).toContain('未知渠道');
    expect(state.emails).toHaveLength(0);
    expect(state.messages).toHaveLength(0);
  });

  it('不传 channels 时行为不变：仍按事件默认渠道', async () => {
    const summary = await send({ eventCode: 'admin.announcement', userIds: [1] });

    expect(summary.sent).toBe(1);
    expect(state.messages).toHaveLength(1);
    expect(state.logs[0].channel).toBe('inapp');
  });
});

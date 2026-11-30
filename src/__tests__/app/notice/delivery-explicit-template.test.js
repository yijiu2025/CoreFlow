/**
 * 手动发送「指定模板」的投递回归（解耦后）
 *
 * 🔴 新模型：模板是纯内容（无 code / 无 channel）。手选模板只决定"发哪一封正文"，
 *    渠道由调用方显式 channels 决定，没给就走事件订阅路由表 / 偏好 / 默认渠道。
 *
 * 本套件钉住：
 * - 手选模板：正文用所选模板渲染，渠道按显式 channels 投递（编码与模板命名无关）；
 * - 无显式渠道：走事件默认渠道（路由表为空时），仍用手选模板正文；
 * - 自动模式：由 route → template_id → 模板渲染，缺失用兜底正文；
 * - 强弹只走站内：显式渠道不含站内明确报错；含站内则写 forcePopup。
 *
 * @author yijiu2025
 * @since 2026-11-22
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';

const state = {
  templates: new Map(),
  users: [],
  subscriptions: [],
  preferences: [],
  autoTemplate: null,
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
    findEnabledTemplate: async () => state.autoTemplate,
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

const { send } = await import('../../../app/notice/services/delivery.service.js');

/** 造一行 Sequelize 形状的纯内容模板 */
function addTemplate({ id, name, subject = '', body = '<p>正文</p>', enabled = true, format = 'text' }) {
  const plain = { id, name, subject, body, variables: [], enabled, format };
  state.templates.set(id, { ...plain, get: () => plain });
}

beforeEach(() => {
  state.templates.clear();
  state.users = [{ id: 1, email: 'user@example.com' }];
  state.subscriptions = [];
  state.preferences = [];
  state.autoTemplate = null;
  state.messages = [];
  state.logs = [];
  state.emails = [];
});

describe('html 模板：邮件原样、站内白名单清洗', () => {
  it('html 模板投递：站内只存清洗后的安全 HTML，邮件保留原样', async () => {
    addTemplate({
      id: 9,
      name: 'HTML 公告',
      subject: '公告',
      format: 'html',
      body: '<h2>维护通知</h2><script>alert(1)</script><p onclick="bad()">正文</p>'
    });

    const summary = await send({
      eventCode: 'admin.announcement',
      userIds: [1],
      payload: {},
      templateId: 9,
      channels: ['inapp', 'email']
    });

    expect(summary).toMatchObject({ total: 2, sent: 2, failed: 0 });

    const inapp = state.messages[0];
    expect(inapp.body).toContain('<h2>维护通知</h2>');
    expect(inapp.body).toContain('正文');
    expect(inapp.body).not.toContain('alert(1)');
    expect(inapp.body).not.toContain('<script');
    expect(inapp.body).not.toContain('onclick');

    const email = state.emails[0];
    expect(email.body).toContain('<h2>维护通知</h2>');
  });
});

describe('手选模板：只决定正文，渠道由显式 channels 决定', () => {
  it('手选模板配显式站内渠道：正文用模板，走站内', async () => {
    addTemplate({ id: 7, name: '用户创建站内信', subject: '欢迎', body: '<p>你好 {{name}}</p>' });

    const summary = await send({
      eventCode: 'user.created',
      userIds: [1],
      payload: { name: '张三' },
      templateId: 7,
      channels: ['inapp']
    });

    expect(summary).toMatchObject({ total: 1, sent: 1, failed: 0 });
    expect(state.messages).toHaveLength(1);
    expect(state.messages[0]).toMatchObject({ userId: 1, eventCode: 'user.created', title: '欢迎' });
    expect(state.messages[0].body).toContain('你好 张三');
    expect(state.logs[0].channel).toBe('inapp');
  });

  it('手选模板配显式邮件渠道：即使事件默认只有站内也照发邮件', async () => {
    addTemplate({ id: 8, name: '测试邮件', subject: '【公告】{{title}}', body: '<p>{{title}}</p>' });

    const summary = await send({
      eventCode: 'admin.announcement',
      userIds: [1],
      payload: { title: '系统维护' },
      templateId: 8,
      channels: ['email']
    });

    expect(summary).toMatchObject({ total: 1, sent: 1, failed: 0 });
    expect(state.emails).toHaveLength(1);
    expect(state.emails[0].target).toBe('user@example.com');
    expect(state.emails[0].subject).toBe('【公告】系统维护');
    expect(state.messages).toHaveLength(0);
    expect(state.logs[0].channel).toBe('email');
  });

  it('手选模板可一次投多个显式渠道，各路都用同一封正文', async () => {
    addTemplate({ id: 11, name: '多渠道公告', subject: '公告 {{title}}', body: '<p>{{title}}</p>' });

    const summary = await send({
      eventCode: 'admin.announcement',
      userIds: [1],
      payload: { title: '系统维护' },
      templateId: 11,
      channels: ['email', 'inapp']
    });

    expect(summary).toMatchObject({ total: 2, sent: 2, failed: 0 });
    expect(state.emails).toHaveLength(1);
    expect(state.emails[0].subject).toBe('公告 系统维护');
    expect(state.messages).toHaveLength(1);
    expect(state.messages[0].body).toContain('系统维护');
    expect(state.logs.map(row => row.channel).sort()).toEqual(['email', 'inapp']);
  });

  it('无显式渠道时走事件默认渠道（站内），正文仍用手选模板', async () => {
    addTemplate({ id: 9, name: '公告', subject: '默认渠道公告', body: '<p>正文 {{name}}</p>' });

    const summary = await send({
      eventCode: 'admin.announcement',
      userIds: [1],
      payload: { name: '张三' },
      templateId: 9
    });

    // admin.announcement 默认渠道是站内，路由表为空时回落到它
    expect(summary.sent).toBe(1);
    expect(state.messages[0].title).toBe('默认渠道公告');
    expect(state.logs[0].channel).toBe('inapp');
  });

  it('停用的模板仍拒绝手选，不静默回落自动匹配', async () => {
    addTemplate({ id: 12, name: '停用模板', enabled: false });

    const summary = await send({ eventCode: 'user.created', userIds: [1], templateId: 12, channels: ['inapp'] });

    expect(summary.total).toBe(0);
    expect(summary.error).toContain('已停用');
    expect(state.messages).toHaveLength(0);
    expect(state.logs).toHaveLength(0);
  });

  it('强弹 + 显式非站内渠道明确报错，不静默丢掉弹窗', async () => {
    addTemplate({ id: 13, name: '测试邮件', body: '<p>x</p>' });

    const summary = await send({
      eventCode: 'admin.announcement',
      userIds: [1],
      templateId: 13,
      channels: ['email'],
      forcePopup: true
    });

    expect(summary.total).toBe(0);
    expect(summary.error).toContain('强制弹窗只支持站内');
    expect(state.emails).toHaveLength(0);
    expect(state.messages).toHaveLength(0);
  });

  it('强弹 + 站内渠道会写入 forcePopup 标记', async () => {
    addTemplate({ id: 14, name: '公告', subject: '公告', body: '<p>x</p>' });

    const summary = await send({
      eventCode: 'admin.announcement',
      userIds: [1],
      templateId: 14,
      channels: ['inapp'],
      forcePopup: true
    });

    expect(summary.sent).toBe(1);
    expect(state.messages[0].forcePopup).toBe(true);
  });
});

describe('自动模式：路由命中模板才用它渲染', () => {
  it('findEnabledTemplate 返回模板时用它渲染，不传 templateId 不走手选分支', async () => {
    state.autoTemplate = { subject: '自动标题', body: '<p>自动正文</p>', variables: [] };

    const summary = await send({ eventCode: 'admin.announcement', userIds: [1] });

    expect(summary.sent).toBe(1);
    expect(state.messages[0].title).toBe('自动标题');
    expect(state.messages[0].body).toContain('自动正文');
  });

  it('没有匹配路由时用兜底正文，不静默失败', async () => {
    const summary = await send({ eventCode: 'admin.announcement', userIds: [1] });

    expect(summary.sent).toBe(1);
    expect(state.messages[0].title).toBe('[管理员公告]');
    expect(state.messages[0].body).toContain('管理员手动下发的通知');
  });
});

describe('通知有效期与发送来源', () => {
  it('ttlMinutes 正数：站内消息带过期时刻，日志带 source', async () => {
    const before = Date.now();
    const summary = await send({
      eventCode: 'admin.announcement',
      userIds: [1],
      channels: ['inapp'],
      ttlMinutes: 60,
      source: 'module'
    });

    expect(summary.sent).toBe(1);
    const expires = new Date(state.messages[0].expiresAt).getTime();
    expect(expires).toBeGreaterThanOrEqual(before + 60 * 60 * 1000 - 5000);
    expect(expires).toBeLessThanOrEqual(Date.now() + 60 * 60 * 1000 + 5000);
    expect(state.logs[0].source).toBe('module');
  });

  it('不传 ttlMinutes / source：消息永不过期，日志来源默认 manual', async () => {
    const summary = await send({ eventCode: 'admin.announcement', userIds: [1], channels: ['inapp'] });
    expect(summary.sent).toBe(1);
    expect(state.messages[0].expiresAt).toBe(null);
    expect(state.logs[0].source).toBe('manual');
  });

  it('ttlMinutes 非正数按永不过期处理', async () => {
    await send({ eventCode: 'admin.announcement', userIds: [1], channels: ['inapp'], ttlMinutes: 0 });
    expect(state.messages[0].expiresAt).toBe(null);
  });
});

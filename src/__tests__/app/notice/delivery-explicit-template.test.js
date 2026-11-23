/**
 * 手动发送「指定模板」的投递回归
 *
 * 线上症状：模板页有 test / user.create 两封模板，发送页却一个都选不了。
 * 原因是把「自动匹配的编码约定」误当成「手选模板的准入条件」。
 *
 * 本套件钉住拆开后的两条链路：
 * - 手选模板：模板决定内容 + 渠道，编码随意；渠道不被事件订阅/用户开关吃掉
 * - 自动模式：仍按事件码（code 或 code.渠道）匹配模板，缺失用兜底正文
 * 同时钉住强弹只走站内消息：手选邮件模板 + 强弹明确报错，不能静默"以为弹了"。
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
    findTemplateByCode: async () => null,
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

/** 造一行 Sequelize 形状的模板（投递层读 .get({ plain: true })） */
function addTemplate({ id, code, name, channel, subject = '', body = '<p>正文</p>', enabled = true }) {
  const plain = { id, code, name, channel, subject, body, variables: [], enabled };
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

describe('手选模板：内容由模板决定，编码不参与准入', () => {
  it('模板编码 user.create 与事件 user.created 不一致，仍能按站内模板投递', async () => {
    addTemplate({
      id: 7,
      code: 'user.create',
      name: '用户创建站内信',
      channel: 'inapp',
      subject: '欢迎',
      body: '<p>你好 {{name}}</p>'
    });

    const summary = await send({
      eventCode: 'user.created',
      userIds: [1],
      payload: { name: '张三' },
      templateId: 7
    });

    expect(summary).toMatchObject({ total: 1, sent: 1, failed: 0 });
    expect(state.messages).toHaveLength(1);
    expect(state.messages[0]).toMatchObject({ userId: 1, eventCode: 'user.created', title: '欢迎' });
    expect(state.messages[0].body).toContain('你好 张三');
    expect(state.logs[0].channel).toBe('inapp');
  });

  it('手选邮件模板会覆盖事件默认渠道，即使编码叫 test', async () => {
    addTemplate({
      id: 8,
      code: 'test',
      name: '测试邮件',
      channel: 'email',
      subject: '【公告】{{title}}',
      body: '<p>{{title}}</p>'
    });

    // admin.announcement 的默认渠道只有站内；手选邮件模板就该改走邮件
    const summary = await send({
      eventCode: 'admin.announcement',
      userIds: [1],
      payload: { title: '系统维护' },
      templateId: 8
    });

    expect(summary).toMatchObject({ total: 1, sent: 1, failed: 0 });
    expect(state.emails).toHaveLength(1);
    expect(state.emails[0].target).toBe('user@example.com');
    expect(state.emails[0].subject).toBe('【公告】系统维护');
    expect(state.messages).toHaveLength(0);
    expect(state.logs[0].channel).toBe('email');
  });

  it('停用的模板仍拒绝手选，不静默回落自动匹配', async () => {
    addTemplate({ id: 9, code: 'user.created', name: '停用模板', channel: 'inapp', enabled: false });

    const summary = await send({ eventCode: 'user.created', userIds: [1], templateId: 9 });

    expect(summary.total).toBe(0);
    expect(summary.error).toContain('已停用');
    expect(state.messages).toHaveLength(0);
    expect(state.logs).toHaveLength(0);
  });

  it('手选多渠道模板：一封模板同时投递到数组里的每个渠道', async () => {
    addTemplate({
      id: 11,
      code: 'multi',
      name: '多渠道公告',
      channel: ['email', 'inapp'],
      subject: '公告 {{title}}',
      body: '<p>{{title}}</p>'
    });

    const summary = await send({
      eventCode: 'admin.announcement',
      userIds: [1],
      payload: { title: '系统维护' },
      templateId: 11
    });

    expect(summary).toMatchObject({ total: 2, sent: 2, failed: 0 });
    expect(state.emails).toHaveLength(1);
    expect(state.emails[0].subject).toBe('公告 系统维护');
    expect(state.messages).toHaveLength(1);
    expect(state.messages[0].body).toContain('系统维护');
    expect(state.logs.map(row => row.channel).sort()).toEqual(['email', 'inapp']);
  });

  it('强弹 + 非站内模板明确报错，不静默丢掉弹窗', async () => {
    addTemplate({ id: 8, code: 'test', name: '测试邮件', channel: 'email', body: '<p>x</p>' });

    const summary = await send({
      eventCode: 'admin.announcement',
      userIds: [1],
      templateId: 8,
      forcePopup: true
    });

    expect(summary.total).toBe(0);
    expect(summary.error).toContain('强制弹窗只支持站内');
    expect(state.emails).toHaveLength(0);
    expect(state.messages).toHaveLength(0);
  });

  it('强弹 + 站内模板会写入 forcePopup 标记，前端才能弹出遮罩', async () => {
    addTemplate({ id: 10, code: 'anything', name: '公告', channel: 'inapp', subject: '公告', body: '<p>x</p>' });

    const summary = await send({
      eventCode: 'admin.announcement',
      userIds: [1],
      templateId: 10,
      forcePopup: true
    });

    expect(summary.sent).toBe(1);
    expect(state.messages[0].forcePopup).toBe(true);
  });
});

describe('自动模式不变：仍按事件码 + 渠道匹配', () => {
  it('findEnabledTemplate 返回模板时用它渲染，不传 templateId 不走手选分支', async () => {
    state.autoTemplate = { subject: '自动标题', body: '<p>自动正文</p>', variables: [] };

    const summary = await send({ eventCode: 'admin.announcement', userIds: [1] });

    expect(summary.sent).toBe(1);
    expect(state.messages[0].title).toBe('自动标题');
    expect(state.messages[0].body).toContain('自动正文');
  });

  it('没有匹配模板时用兜底正文，不静默失败', async () => {
    const summary = await send({ eventCode: 'admin.announcement', userIds: [1] });

    expect(summary.sent).toBe(1);
    expect(state.messages[0].title).toBe('[管理员公告]');
    expect(state.messages[0].body).toContain('管理员手动下发的通知');
  });
});

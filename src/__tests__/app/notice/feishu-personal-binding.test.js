/**
 * 个人渠道绑定：飞书消息格式 / 安全 URL / 绑定优先 / 显式渠道语义
 *
 * 用本机临时 HTTP 服务验证真实 sender 发出的请求体与地址；DAO 桩提供加密后的个人绑定，
 * 验证 send() 能一次性按收件人换目标，且不会改动管理员手选的渠道集合。
 *
 * @author yijiu2025
 * @since 2026-11-23
 */
process.env.APP_SECRET = 'notice-test-app-secret-0123456789-abcdefghijklmnop';

import http from 'node:http';
import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';

const state = {
  users: [
    { id: 1, email: 'user@example.com' },
    { id: 2, email: 'user2@example.com' }
  ],
  bindings: [],
  logs: [],
  messages: [],
  emails: [],
  globalWebhookUrl: '',
  globalWebhookToken: ''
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
    findTemplate: async () => null,
    findTemplateByCode: async () => null,
    findEnabledTemplate: async () => null,
    findUserContacts: async () => state.users,
    listSubscriptions: async () => [],
    listPreferences: async () => [],
    listAllActiveUserIds: async () => state.users.map(user => user.id),
    // 批量方法：迁移后由 notice-center.dao 委托给 user-channel.dao
    listUserChannelsByUserIds: async ids => state.bindings.filter(row => ids.includes(row.userId)),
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
  default: {
    getConfig: async () => ({ url: state.globalWebhookUrl, token: state.globalWebhookToken, mentionAll: false })
  }
}));

const { encryptSecret } = await import('../../../framework/security/crypto/symmetric.js');
const { buildFeishuPayload, sendFeishu } = await import('../../../app/notice/services/feishu.service.js');
const { sendViaChannel, buildDeliveries, send } = await import('../../../app/notice/services/delivery.service.js');
const { getEvent } = await import('../../../app/notice/constants.js');

/** 启动一个记录请求体与请求头的临时服务 */
async function startServer(records) {
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', chunk => {
      raw += chunk;
    });
    req.on('end', () => {
      records.push({ headers: req.headers, body: raw ? JSON.parse(raw) : null });
      res.writeHead(204);
      res.end();
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { server, url: `http://127.0.0.1:${server.address().port}/hook` };
}

function stopServer(server) {
  server.closeAllConnections?.();
  server.close();
}

function bind(userId, channel, url, enabled = true) {
  state.bindings.push({
    id: state.bindings.length + 1,
    userId,
    channel,
    label: '我的机器人',
    target: encryptSecret(url),
    enabled
  });
}

beforeEach(() => {
  state.bindings = [];
  state.logs = [];
  state.messages = [];
  state.emails = [];
  state.globalWebhookUrl = '';
  state.globalWebhookToken = '';
  process.env.NOTICE_WEBHOOK_ALLOW_PRIVATE = '1';
});

afterEach(() => {
  delete process.env.NOTICE_WEBHOOK_ALLOW_PRIVATE;
});

describe('飞书 sender：消息格式与安全 URL', () => {
  it('请求体固定为 msg_type=text + content.text=标题\\n正文', () => {
    expect(buildFeishuPayload({ title: '标题', body: '正文' })).toEqual({
      msg_type: 'text',
      content: { text: '标题\n正文' }
    });
  });

  it('真实 POST 飞书机器人地址，8 秒内返回成功', async () => {
    const received = [];
    const { server, url } = await startServer(received);
    try {
      await expect(sendFeishu({ url }, { title: '维护', body: '今晚升级' })).resolves.toEqual({ ok: true });
      expect(received).toHaveLength(1);
      expect(received[0].body).toEqual({ msg_type: 'text', content: { text: '维护\n今晚升级' } });
      expect(received[0].headers['content-type']).toContain('application/json');
    } finally {
      stopServer(server);
    }
  });

  it('私网地址默认拒绝；非法/空地址不抛异常返回失败', async () => {
    delete process.env.NOTICE_WEBHOOK_ALLOW_PRIVATE;
    await expect(sendFeishu({ url: 'http://127.0.0.1:8080/hook' }, { title: 'x', body: 'y' })).resolves.toMatchObject({
      ok: false,
      error: expect.stringContaining('公网 http(s)')
    });
    await expect(sendFeishu({ url: 'javascript:alert(1)' }, {})).resolves.toMatchObject({ ok: false });
    await expect(sendFeishu({}, {})).resolves.toMatchObject({ ok: false, error: expect.stringContaining('未配置') });
  });
});

describe('sendViaChannel：个人绑定是飞书的投递前提', () => {
  it('未绑定个人机器人时明确失败，不返回假成功', async () => {
    await expect(
      sendViaChannel('feishu', { subject: '标题', body: '<p>正文</p>', personalConfig: null })
    ).resolves.toEqual({ ok: false, error: '该渠道需要先在通知偏好里绑定个人机器人' });
  });

  it('有个人绑定时按飞书格式发送', async () => {
    const received = [];
    const { server, url } = await startServer(received);
    try {
      const result = await sendViaChannel('feishu', {
        subject: '标题',
        body: '<p>正文</p>',
        personalConfig: { target: url }
      });
      expect(result).toEqual({ ok: true });
      expect(received[0].body.content.text).toBe('标题\n正文');
    } finally {
      stopServer(server);
    }
  });
});

describe('buildDeliveries：个人绑定优先级与回落', () => {
  it('用户有启用中的绑定时，自动渠道就是绑定渠道，不叠加默认邮件/站内', () => {
    const deliveries = buildDeliveries({
      event: getEvent('admin.announcement'),
      userIds: [1],
      personalBindings: [
        { userId: 1, channel: 'webhook', enabled: true },
        { userId: 1, channel: 'feishu', enabled: true }
      ]
    });
    expect(deliveries.map(item => item.channel)).toEqual(['feishu', 'webhook']);
  });

  it('强制弹窗即使用户只绑定了外部渠道也强制保留站内载体', () => {
    const deliveries = buildDeliveries({
      event: getEvent('admin.announcement'),
      userIds: [1],
      requireInapp: true,
      personalBindings: [{ userId: 1, channel: 'feishu', enabled: true }]
    });
    // 弹窗正文写在站内消息里：即使个人绑定把渠道换成飞书，也必须补回 inapp，
    // 否则弹窗无处可弹但 summary 误报成功。
    expect(deliveries.map(item => item.channel)).toEqual(['inapp', 'feishu']);
  });

  it('既没有偏好记录也没有个人绑定时只剩站内；锁定事件按默认渠道发邮件+站内', () => {
    expect(buildDeliveries({ event: getEvent('admin.announcement'), userIds: [1] }).map(item => item.channel)).toEqual([
      'inapp'
    ]);
    expect(
      buildDeliveries({
        event: getEvent('user.created'),
        userIds: [1],
        personalBindings: [{ userId: 1, channel: 'feishu', enabled: true }]
      }).map(item => item.channel)
    ).toEqual(['email', 'inapp']);
  });

  it('停用的绑定不参与自动投递；有偏好无绑定时仍按偏好回落', () => {
    expect(
      buildDeliveries({
        event: getEvent('admin.announcement'),
        userIds: [1],
        personalBindings: [{ userId: 1, channel: 'feishu', enabled: false }]
      }).map(item => item.channel)
    ).toEqual(['inapp']);
    expect(
      buildDeliveries({
        event: getEvent('admin.announcement'),
        userIds: [1],
        preferences: [
          { userId: 1, channel: 'email', enabled: true },
          { userId: 1, channel: 'inapp', enabled: false }
        ]
      }).map(item => item.channel)
    ).toEqual(['email']);
  });

  it('管理员显式渠道优先，个人绑定只换目标不改渠道集合', () => {
    const deliveries = buildDeliveries({
      event: getEvent('admin.announcement'),
      userIds: [1],
      allowedChannels: ['email', 'inapp'],
      personalBindings: [{ userId: 1, channel: 'feishu', enabled: true }]
    });
    expect(deliveries.map(item => item.channel)).toEqual(['email', 'inapp']);
  });
});

describe('send：按收件人使用个人绑定', () => {
  it('手动事件命中飞书绑定时投递到个人机器人，不再写站内消息', async () => {
    const received = [];
    const { server, url } = await startServer(received);
    try {
      bind(1, 'feishu', url);
      const summary = await send({ eventCode: 'admin.announcement', userIds: [1], payload: { title: '维护' } });
      expect(summary).toMatchObject({ total: 1, sent: 1, failed: 0 });
      expect(received).toHaveLength(1);
      expect(received[0].body).toEqual({
        msg_type: 'text',
        content: { text: expect.stringContaining('维护') }
      });
      expect(state.messages).toHaveLength(0);
      expect(state.logs[0].channel).toBe('feishu');
    } finally {
      stopServer(server);
    }
  });

  it('webhook 个人绑定覆盖全局地址，日志里的目标只留掩码', async () => {
    const personal = [];
    const global = [];
    const personalServer = await startServer(personal);
    const globalServer = await startServer(global);
    try {
      bind(1, 'webhook', personalServer.url);
      state.globalWebhookUrl = globalServer.url;
      state.globalWebhookToken = 'global-secret';
      const summary = await send({ eventCode: 'admin.announcement', userIds: [1] });
      expect(summary.sent).toBe(1);
      expect(personal).toHaveLength(1);
      expect(global).toHaveLength(0);
      // 全局签名密钥不能跟着个人地址一起外发
      expect(personal[0].headers.authorization).toBeUndefined();
      expect(personal[0].headers['x-notice-signature']).toBeUndefined();
      expect(state.logs[0].target).toContain('****');
    } finally {
      stopServer(personalServer.server);
      stopServer(globalServer.server);
    }
  });

  it('显式渠道 + 个人绑定：渠道集合不被改写，目标也不错位', async () => {
    const received = [];
    const { server, url } = await startServer(received);
    try {
      bind(1, 'webhook', url);
      const summary = await send({
        eventCode: 'admin.announcement',
        userIds: [1],
        channels: ['email'],
        payload: { title: '维护' }
      });
      expect(summary).toMatchObject({ total: 1, sent: 1 });
      expect(state.emails).toHaveLength(1);
      expect(received).toHaveLength(0);
      expect(state.logs.map(row => row.channel)).toEqual(['email']);
    } finally {
      stopServer(server);
    }
  });

  it('锁定事件个人绑定不参与投递：默认仍发邮件+站内，不会改投飞书', async () => {
    const received = [];
    const { server, url } = await startServer(received);
    try {
      bind(1, 'feishu', url);
      const summary = await send({ eventCode: 'user.created', userIds: [1] });
      expect(summary).toMatchObject({ total: 2, sent: 2 });
      expect(state.emails).toHaveLength(1);
      expect(received).toHaveLength(0);
    } finally {
      stopServer(server);
    }
  });

  it('批量绑定不下发到无关用户：每个收件人只用自己的地址', async () => {
    const received = [];
    const { server, url } = await startServer(received);
    try {
      bind(1, 'feishu', url);
      const summary = await send({ eventCode: 'admin.announcement', userIds: [1, 2] });
      expect(summary.total).toBe(2);
      expect(received).toHaveLength(1);
      // 用户 2 没绑定 → 回落站内
      expect(state.messages).toHaveLength(1);
      expect(state.messages[0].userId).toBe(2);
    } finally {
      stopServer(server);
    }
  });
});

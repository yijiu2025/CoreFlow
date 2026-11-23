/**
 * Webhook 渠道：安全地址 / 签名 / 失败日志
 *
 * 真实加载 webhook.service 与 delivery.service，用本机临时 HTTP 服务验证请求契约；
 * 私网默认拒绝，联调可通过 allowPrivate 放开。失败一律写 failed 日志，不抛给调用方。
 *
 * @author yijiu2025
 * @since 2026-11-23
 */
import http from 'node:http';
import crypto from 'node:crypto';
import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';

const state = {
  users: [{ id: 1, email: 'user@example.com' }],
  logs: [],
  messages: [],
  webhookUrl: ''
};

jest.unstable_mockModule('../../../framework/support/log/index.js', () => ({
  default: { info() {}, warn() {}, error() {} }
}));

jest.unstable_mockModule('../../../framework/support/notice/services/email.js', () => ({
  default: { send: async () => true }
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

jest.unstable_mockModule('../../../app/notice/dao/notice.js', () => ({
  default: { getConfig: async () => ({ url: state.webhookUrl, token: '', mentionAll: false }) }
}));

const { isAllowedWebhookUrl, isPrivateHostname } = await import('../../../app/notice/services/url-safety.js');
const { sendWebhook, SIGNATURE_HEADER } = await import('../../../app/notice/services/webhook.service.js');
const { send } = await import('../../../app/notice/services/delivery.service.js');

/** 启动一个只在内存里记请求的临时服务 */
async function startServer(handler) {
  const server = http.createServer(handler);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return {
    server,
    url: `http://127.0.0.1:${server.address().port}/hook`
  };
}

function stopServer(server) {
  server.closeAllConnections?.();
  server.close();
}

beforeEach(() => {
  state.logs = [];
  state.messages = [];
  state.webhookUrl = '';
  delete process.env.NOTICE_WEBHOOK_ALLOW_PRIVATE;
});

afterEach(() => {
  delete process.env.NOTICE_WEBHOOK_ALLOW_PRIVATE;
});

describe('URL 安全校验', () => {
  it('只放行公网 http(s)，私网/回环/元数据地址与危险协议一律拒绝', () => {
    expect(isAllowedWebhookUrl('https://example.com/hook')).toBe(true);
    expect(isAllowedWebhookUrl('http://127.0.0.1:8080/hook')).toBe(false);
    expect(isAllowedWebhookUrl('http://localhost/hook')).toBe(false);
    expect(isAllowedWebhookUrl('http://10.1.2.3/hook')).toBe(false);
    expect(isAllowedWebhookUrl('http://192.168.1.1/hook')).toBe(false);
    expect(isAllowedWebhookUrl('http://169.254.169.254/latest/meta-data')).toBe(false);
    expect(isAllowedWebhookUrl('http://2130706433/hook')).toBe(false);
    expect(isAllowedWebhookUrl('javascript:alert(1)')).toBe(false);
    expect(isAllowedWebhookUrl('data:text/plain,x')).toBe(false);
    expect(isAllowedWebhookUrl('https://user:pass@example.com/hook')).toBe(false);
    expect(isPrivateHostname('::1')).toBe(true);
    expect(isPrivateHostname('fd00::1')).toBe(true);
  });

  it('显式 allowPrivate 才放开本地回环（本地联调用）', () => {
    expect(isAllowedWebhookUrl('http://127.0.0.1:1234/hook', { allowPrivate: true })).toBe(true);
  });
});

describe('请求契约', () => {
  it('body 字段固定，token 生成 Bearer 与可验证的 HMAC-SHA256 签名', async () => {
    let received = null;
    const { server, url } = await startServer((req, res) => {
      let buf = '';
      req.on('data', chunk => {
        buf += chunk;
      });
      req.on('end', () => {
        received = { headers: req.headers, raw: buf };
        res.writeHead(204);
        res.end();
      });
    });

    try {
      const result = await sendWebhook(
        { url, token: 'secret', mentionAll: true },
        { eventCode: 'system.alert', title: '标题', body: '正文', images: ['/a.png'] },
        { allowPrivate: true }
      );
      expect(result).toEqual({ ok: true });
      expect(JSON.parse(received.raw)).toEqual({
        eventCode: 'system.alert',
        title: '标题',
        body: '正文',
        images: ['/a.png'],
        timestamp: expect.any(String)
      });
      expect(received.headers.authorization).toBe('Bearer secret');
      expect(received.headers['x-notice-mention-all']).toBe('true');
      const expected = `sha256=${crypto.createHmac('sha256', 'secret').update(received.raw).digest('hex')}`;
      expect(received.headers[SIGNATURE_HEADER.toLowerCase()]).toBe(expected);
    } finally {
      stopServer(server);
    }
  });

  it('地址非法时不发请求，直接返回失败原因', async () => {
    const result = await sendWebhook({ url: 'javascript:alert(1)' }, { eventCode: 'system.alert' });
    expect(result.ok).toBe(false);
    expect(result.error).toContain('公网 http(s)');
  });

  it('非 2xx 与超时都返回失败而不是抛异常', async () => {
    let received = 0;
    const { server, url } = await startServer((req, res) => {
      received += 1;
      res.writeHead(500);
      res.end('bad');
    });
    try {
      const badStatus = await sendWebhook({ url }, {}, { allowPrivate: true });
      expect(badStatus).toMatchObject({ ok: false });
      expect(badStatus.error).toContain('HTTP 500');
    } finally {
      stopServer(server);
    }

    const hang = await startServer(() => {});
    try {
      const timedOut = await sendWebhook({ url: hang.url }, {}, { allowPrivate: true, timeoutMs: 30 });
      expect(timedOut.ok).toBe(false);
      expect(timedOut.error).toContain('超时');
    } finally {
      stopServer(hang.server);
    }
    expect(received).toBe(1);
  });
});

describe('投递层失败日志', () => {
  it('webhook 连接失败时写 failed 日志，send 不抛异常', async () => {
    process.env.NOTICE_WEBHOOK_ALLOW_PRIVATE = '1';
    state.webhookUrl = 'http://127.0.0.1:1/hook';

    const summary = await send({
      eventCode: 'admin.announcement',
      userIds: [1],
      channels: ['webhook'],
      payload: { title: '维护' }
    });

    expect(summary.failed).toBe(1);
    expect(state.logs).toHaveLength(1);
    expect(state.logs[0]).toMatchObject({ channel: 'webhook', status: 'failed' });
    expect(state.logs[0].error).toMatch(/Webhook|ECONNREFUSED|超时/);
  });
});

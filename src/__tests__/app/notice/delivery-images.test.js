/**
 * 通知图片投递回归
 *
 * 钉住三条：
 *   1. 图片 URL 只认本项目上传路径，外链 / data: / javascript: 一律丢弃（邮件 HTML 的注入面）；
 *   2. 邮件正文拼绝对地址（邮件客户端不认相对路径），且非法 origin 不带图；
 *   3. 站内消息带 images 落库，正文仍保留原来的纯文本剥离。
 *
 * @author yijiu2025
 * @since 2026-11-23
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';

const state = {
  templates: new Map(),
  users: [],
  preferences: [],
  subscriptions: [],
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

const { send, normalizeImages, normalizeCardActions, absoluteImageUrls, absolutizeInlineImages, appendImagesToHtml } =
  await import('../../../app/notice/services/delivery.service.js');

const VALID = '/notice/images/u/1/img-0123456789abcdef.jpg';

beforeEach(() => {
  state.templates.clear();
  state.users = [{ id: 1, email: 'user@example.com' }];
  state.preferences = [];
  state.subscriptions = [];
  state.messages = [];
  state.logs = [];
  state.emails = [];
});

describe('normalizeImages：只认本项目上传路径', () => {
  it('合法上传 URL 保留，重复去重，超过 6 张截断', () => {
    const urls = Array.from({ length: 8 }, (_, i) => `/notice/images/u/1/img-${String(i).padStart(16, '0')}.png`);
    expect(normalizeImages([...urls, VALID])).toHaveLength(6);
  });

  it('外链 / data: / javascript: / 伪造路径一律丢弃', () => {
    expect(
      normalizeImages([
        VALID,
        'https://evil.example/track.png',
        'data:image/png;base64,AAAA',
        'javascript:alert(1)',
        '/notice/images/u/1/../../etc/passwd',
        '/admin/u/1/avatar-abc.jpg'
      ])
    ).toEqual([VALID]);
  });
});

describe('absoluteImageUrls / appendImagesToHtml：邮件正文', () => {
  it('只接受 http(s) origin，非法协议不带图', () => {
    expect(absoluteImageUrls([VALID], 'https://example.com/')).toEqual([`https://example.com${VALID}`]);
    expect(absoluteImageUrls([VALID], 'javascript:alert(1)')).toEqual([]);
    expect(absoluteImageUrls([VALID], '')).toEqual([]);
  });

  it('图片以 img 标签追加到正文，URL 仍做 HTML 转义', () => {
    const html = appendImagesToHtml('<p>正文</p>', [`https://example.com${VALID}`]);
    expect(html).toContain('<p>正文</p>');
    expect(html).toContain(`src="https://example.com${VALID}"`);
    expect(html).toContain('<img');
  });

  it('正文内嵌的站内相对图片拼成绝对地址，外链/协议相对/data 保持原样', () => {
    const html =
      '<img src="/notice/images/u/1/a.png" />' +
      '<img src="https://cdn.example.com/b.jpg" />' +
      '<img src="//evil.example/c.png" />' +
      '<img src="data:image/png;base64,xxx" />';
    const result = absolutizeInlineImages(html, 'https://notice.example.com');
    expect(result).toContain('src="https://notice.example.com/notice/images/u/1/a.png"');
    expect(result).toContain('src="https://cdn.example.com/b.jpg"');
    expect(result).toContain('src="//evil.example/c.png"');
    expect(result).toContain('src="data:image/png;base64,xxx"');
    expect(absolutizeInlineImages(html, '')).toBe(html);
  });
});

describe('normalizeCardActions：卡片按钮只留可安全渲染的形状', () => {
  it('保留 http(s) 链接与合法动作名，丢弃 javascript: 和恶意动作', () => {
    expect(
      normalizeCardActions([
        { label: '查看详情', url: 'https://example.com/detail', action: 'read' },
        { label: '危险链接', url: 'javascript:alert(1)' },
        { label: '坏动作', action: 'onclick=alert(1)' },
        { label: '' },
        null
      ])
    ).toEqual([{ label: '查看详情', action: 'read', url: 'https://example.com/detail' }]);
  });

  it('站内相对路径保留（同源导航自动带 cookie），协议相对与危险协议丢弃', () => {
    expect(
      normalizeCardActions([
        { label: '去处理', url: '/system/notice?id=1' },
        { label: '协议相对', url: '//evil.example/x' },
        { label: '反斜杠', url: '/\\evil.example/x' },
        { label: '数据协议', url: 'data:text/html,x' }
      ])
    ).toEqual([{ label: '去处理', url: '/system/notice?id=1' }]);
  });

  it('最多 8 个按钮，文案截到 24 字', () => {
    const list = Array.from({ length: 10 }, (_, i) => ({ label: `按钮${i}`, action: `a${i}` }));
    const result = normalizeCardActions(list);
    expect(result).toHaveLength(8);
    expect(result[0].label.length).toBeLessThanOrEqual(24);
  });
});

describe('send：图片随通知下发', () => {
  it('站内消息带 images 落库，正文仍是纯文本', async () => {
    const summary = await send({
      eventCode: 'admin.announcement',
      userIds: [1],
      images: [VALID, 'https://evil.example/x.png']
    });

    expect(summary).toMatchObject({ total: 1, sent: 1 });
    expect(state.messages[0].images).toEqual([VALID]);
    expect(typeof state.messages[0].body).toBe('string');
  });

  it('站内消息带上规整后的卡片按钮', async () => {
    await send({
      eventCode: 'admin.announcement',
      userIds: [1],
      cardActions: [
        { label: '去处理', url: 'https://example.com/todo', action: 'read' },
        { label: '危险', url: 'javascript:alert(1)' }
      ]
    });
    expect(state.messages[0].cardActions).toEqual([
      { label: '去处理', action: 'read', url: 'https://example.com/todo' }
    ]);
  });

  it('邮件正文内嵌绝对地址图片，非法 origin 则只有正文', async () => {
    const ok = await send({
      eventCode: 'admin.announcement',
      userIds: [1],
      channels: ['email'],
      images: [VALID],
      origin: 'https://example.com'
    });
    expect(ok.sent).toBe(1);
    expect(state.emails[0].body).toContain(`https://example.com${VALID}`);

    state.emails = [];
    await send({
      eventCode: 'admin.announcement',
      userIds: [1],
      channels: ['email'],
      images: [VALID],
      origin: 'javascript:alert(1)'
    });
    expect(state.emails[0].body).not.toContain('<img');
  });
});

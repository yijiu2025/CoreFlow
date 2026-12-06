/**
 * 邮件追踪：签名令牌 / 正文注入 / 打开与点击落库
 *
 * 这里守两条会静默失效的规则：
 *   1. 令牌必须验签且过期（否则任何人都能伪造打开率）；
 *   2. 点击只能跳 http(s)（否则追踪链接变成开放重定向跳 javascript:）。
 *
 * @author yijiu2025
 * @since 2026-11-23
 */
process.env.NODE_ENV = 'test';
process.env.NOTICE_TRACK_SECRET = 'test-track-secret';

import { describe, it, expect, beforeEach, jest } from '@jest/globals';

const state = { log: null, clicks: [] };

jest.unstable_mockModule('../../../framework/persistence/db/index.js', () => ({
  getModel: name => {
    if (name === 'notice.NoticeDeliveryLog') {
      return {
        findOne: async () => state.log
      };
    }
    if (name === 'notice.NoticeLinkClick') {
      return {
        create: async payload => {
          state.clicks.push(payload);
          return payload;
        }
      };
    }
    return null;
  }
}));

const tracking = await import('../../../app/notice/services/tracking.service.js');

/** 造一条可更新的假日志 */
function fakeLog() {
  return {
    id: 9,
    openedAt: null,
    clickedAt: null,
    update: async function (fields) {
      Object.assign(this, fields);
    }
  };
}

beforeEach(() => {
  state.log = fakeLog();
  state.clicks = [];
});

describe('追踪令牌', () => {
  it('签名后的令牌可解析，篡改即拒绝', () => {
    const token = tracking.createToken({ u: 7, e: 'user.created', b: 2, ts: Date.now() });
    expect(tracking.parseToken(token)).toMatchObject({ u: 7, e: 'user.created', b: 2 });
    expect(tracking.parseToken(`${token}x`)).toBeNull();
    expect(tracking.parseToken('garbage')).toBeNull();
  });

  it('过期令牌不认', () => {
    const token = tracking.createToken({
      u: 7,
      e: 'user.created',
      b: 2,
      ts: Date.now() - 8 * 24 * 60 * 60 * 1000
    });
    expect(tracking.parseToken(token)).toBeNull();
  });
});

describe('邮件正文注入', () => {
  it('追加打开像素并把 http(s) 链接换成点击追踪', () => {
    const html = '<p>欢迎 <a href="https://example.com/act">点这里</a></p>';
    const out = tracking.injectTracking(html, {
      userId: 7,
      eventCode: 'user.created',
      batchId: 2,
      origin: 'https://admin.example.com'
    });
    expect(out).toContain('/api/notice/v1/track/open?t=');
    expect(out).toContain('/api/notice/v1/track/click?t=');
    expect(out).not.toContain('href="https://example.com/act"');
  });

  it('非 http(s) origin 不注入，避免把收件人引到奇怪域名', () => {
    const html = '<a href="https://example.com/act">x</a>';
    expect(tracking.injectTracking(html, { userId: 7, origin: 'javascript:alert(1)' })).toBe(html);
  });
});

describe('打开与点击记录', () => {
  it('首次打开写 openedAt，再打开不覆盖', async () => {
    const token = tracking.createToken({ u: 7, e: 'user.created', b: 2, ts: Date.now() });
    await tracking.recordOpen(token);
    const first = state.log.openedAt;
    expect(first).toBeTruthy();
    state.log.update = async () => {
      throw new Error('不应重复写入');
    };
    await expect(tracking.recordOpen(token)).resolves.toBeTruthy();
    expect(state.log.openedAt).toBe(first);
  });

  it('合法点击跳目标 URL 并留审计；javascript: 目标被拒', async () => {
    const good = tracking.createToken({
      u: 7,
      e: 'user.created',
      b: 2,
      ts: Date.now(),
      url: 'https://example.com/act'
    });
    expect(await tracking.recordClick(good)).toBe('https://example.com/act');
    expect(state.clicks).toHaveLength(1);

    const bad = tracking.createToken({ u: 7, e: 'user.created', b: 2, ts: Date.now(), url: 'javascript:alert(1)' });
    expect(await tracking.recordClick(bad)).toBeNull();
    expect(state.clicks).toHaveLength(1);
  });
});

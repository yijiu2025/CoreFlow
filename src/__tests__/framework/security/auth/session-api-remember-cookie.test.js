/**
 * updateRememberMeCookies：sid cookie 名必须按会话所属应用分名
 *
 * 根因同 verify-challenge：`cookieScopedByApp` 打开后浏览器里只有 `sid_<app>`，
 * 若「记住我」切换写裸 `sid`，该会话就对所有应用可见（隔离失效），且这个请求的
 * 专属 cookie 也没被改 TTL。契约：写 `sidCookieName(appId)`，关开关时仍为裸 `sid`。
 *
 * @author yijiu2025
 * @since 2026-12-16
 */
import { beforeEach, describe, expect, jest, test } from '@jest/globals';

let cookieScopedByApp = false;

jest.unstable_mockModule('../../../../framework/security/auth/session/session-config.js', () => ({
  authSessionConfig: () => ({ cookieScopedByApp })
}));

jest.unstable_mockModule('../../../../framework/persistence/redis/index.js', () => ({
  getStore: () => ({ get: async () => null, set: async () => {} }),
  createRingQueue: jest.fn(() => ({ push() {}, list: () => [], clear() {}, size: () => 0 }))
}));

const updateRememberMe = jest.fn();
jest.unstable_mockModule('../../../../framework/security/auth/session/session.js', () => ({
  createSession: jest.fn(),
  updateRememberMe,
  switchSessionByRefreshToken: jest.fn(),
  revokeRememberMe: jest.fn()
}));

jest.unstable_mockModule('../../../../framework/persistence/db/index.js', () => ({ getModel: jest.fn() }));
jest.unstable_mockModule('../../../../framework/security/jwt/index.js', () => ({ verify: jest.fn() }));
jest.unstable_mockModule('../../../../framework/support/log/index.js', () => ({
  default: { info() {}, warn() {}, error() {}, debug() {} },
  createLogger: () => ({ info() {}, warn() {}, error() {}, debug() {} }),
  log: { info() {}, warn() {}, error() {}, debug() {} }
}));

const { updateRememberMeCookies } = await import('../../../../framework/security/auth/session/session-api.service.js');

function makeReply() {
  const set = [];
  const cleared = [];
  return {
    set,
    cleared,
    setCookie(name, value, opts) {
      set.push({ name, value, opts });
      return this;
    },
    clearCookie(name, opts) {
      cleared.push({ name, opts });
      return this;
    }
  };
}

beforeEach(() => {
  cookieScopedByApp = false;
  updateRememberMe.mockReset().mockResolvedValue({ refreshToken: 'rt-1' });
});

describe('updateRememberMeCookies：sid cookie 按应用分名', () => {
  test('cookieScopedByApp 开启：写 sid_<appId>，不写裸 sid', async () => {
    cookieScopedByApp = true;
    const reply = makeReply();

    const result = await updateRememberMeCookies(7, 'uid-7', 'sid-1', 3, true, reply, 'vault');

    expect(result).toMatchObject({ ok: true, rememberMe: true, accountKey: 'uid-7' });
    const sidCookie = reply.set.find(c => c.name === 'sid_vault');
    expect(sidCookie).toBeDefined();
    expect(reply.set.some(c => c.name === 'sid')).toBe(false);
  });

  test('cookieScopedByApp 开启且 appId 缺失：回落裸 sid（sidCookieName 既有语义）', async () => {
    cookieScopedByApp = true;
    const reply = makeReply();

    await updateRememberMeCookies(7, 'uid-7', 'sid-1', 0, false, reply);

    expect(reply.set.some(c => c.name === 'sid')).toBe(true);
  });

  test('cookieScopedByApp 关闭：保持旧行为写裸 sid', async () => {
    cookieScopedByApp = false;
    const reply = makeReply();

    await updateRememberMeCookies(7, 'uid-7', 'sid-1', 0, false, reply, 'vault');

    expect(reply.set.some(c => c.name === 'sid')).toBe(true);
    expect(reply.set.some(c => c.name === 'sid_vault')).toBe(false);
  });

  test('admin 应用写 sid_admin，不会写裸 sid 或别的应用名', async () => {
    cookieScopedByApp = true;
    const reply = makeReply();

    await updateRememberMeCookies(7, 'uid-7', 'sid-2', 1, false, reply, 'admin');

    expect(reply.set.some(c => c.name === 'sid_admin')).toBe(true);
    expect(reply.set.some(c => c.name === 'sid')).toBe(false);
    expect(reply.set.some(c => c.name === 'sid_vault')).toBe(false);
  });
});

import { beforeEach, describe, expect, jest, test } from '@jest/globals';
import { getMapStore, MapStore } from '../../../../framework/persistence/redis/map-store.js';

const tokenStore = getMapStore('session_token');
const createSession = jest.fn();
const stores = new Map([['session_token', tokenStore]]);

/*
 * 🔴 整模块替换的 mock 必须覆盖**依赖链上所有被具名导入的符号**，否则是
 *    "套件加载失败、0 个用例"，看着像源码坏了，实际只是替身落后于源码。
 *    `createRingQueue` 由 `security/auth/audit/audit-logger.js` 具名导入
 *    （审计环形缓冲），它在 session-api.service 的依赖链里 ⇒ 必须补。
 *    给一个惰性空实现即可：本套件不测审计缓冲。
 */
jest.unstable_mockModule('../../../../framework/persistence/redis/index.js', () => ({
  getStore(prefix) {
    if (!stores.has(prefix)) stores.set(prefix, getMapStore(prefix));
    return stores.get(prefix);
  },
  createRingQueue: jest.fn(() => ({
    push() {},
    list: () => [],
    clear() {},
    size: () => 0
  }))
}));
jest.unstable_mockModule('../../../../framework/security/auth/session/session.js', () => ({
  createSession,
  updateRememberMe: jest.fn(),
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

const { bindSessionToCookie } = await import('../../../../framework/security/auth/session/session-api.service.js');

const sessionData = {
  userId: 7,
  uid: 'uid-7',
  username: 'alice',
  email: 'alice@example.test',
  appId: 'app',
  rememberMe: false
};
const request = { ip: '127.0.0.1', headers: { 'user-agent': 'test' } };
const makeReply = () => ({ setCookie: jest.fn(), clearCookie: jest.fn() });

beforeEach(() => {
  for (const prefix of stores.keys()) MapStore.clear(prefix);
  createSession.mockReset();
  createSession.mockResolvedValue({ sessionId: 'sid', refreshToken: null, familyId: 'family' });
});

describe('session_token 原子消费', () => {
  test('同一临时 token 的并发绑定只能创建一个正式 Session，且 token 被删除', async () => {
    await tokenStore.set('once', sessionData, 60);

    const results = await Promise.all([
      bindSessionToCookie('once', request, makeReply()),
      bindSessionToCookie('once', request, makeReply())
    ]);

    expect(results.filter(result => result.ok)).toHaveLength(1);
    expect(results.filter(result => !result.ok && result.statusCode === 401)).toHaveLength(1);
    expect(createSession).toHaveBeenCalledTimes(1);
    expect(await tokenStore.ttl('once')).toBe(-2);
  });

  test('无效 token 返回 401，缺失 token 返回 400，均不得创建 Session', async () => {
    expect(await bindSessionToCookie('missing', request, makeReply())).toMatchObject({ ok: false, statusCode: 401 });
    expect(await bindSessionToCookie('', request, makeReply())).toMatchObject({ ok: false, statusCode: 400 });
    expect(createSession).not.toHaveBeenCalled();
  });
});

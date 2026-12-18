/**
 * verify-challenge 会话归属测试
 *
 * 根因：`/api/auth` 是共享系统（system.json 不声明 app_id），插件按候选表
 * 「裸 sid + 请求里实际存在的所有 sid_*（按名字排序）」取第一个签名有效的会话。
 * 浏览器同时握有 `sid_admin` 与 `sid_vault` 时字典序靠前的 `sid_admin` 先命中 →
 * vault 前端做完人机验证，确认的却是 admin 会话、更新的也是 admin 基准，
 * 续期还写回 `Set-Cookie: sid_admin=...`。
 *
 * 契约：调用方带 `app`（body 或 query）时，按该应用精确取会话（`sid_<app>` + 裸 sid），
 * 并以该会话的身份/会话 id/应用做 token 绑定校验与基准更新；不带时回落
 * `request.state.user`（兼容旧调用）。
 *
 * @author yijiu2025
 * @since 2026-12-16
 */
import { describe, test, expect, jest, beforeEach } from '@jest/globals';

/** 捕获注册路由的 handler */
let verifyRoute = null;

jest.unstable_mockModule('../../api/guard.js', () => ({
  registerGroupMetadata: () => undefined,
  registerSecureRoute: (_fastify, options) => {
    verifyRoute = options;
    return { name: options.name, fullUrl: `/api/auth${options.url}`, method: options.method };
  }
}));

const getSession = jest.fn();
const confirmVerifyToken = jest.fn();
const updateSessionBaseline = jest.fn();
const getSessionTokenDevice = jest.fn();
const getDeviceId = jest.fn();
const computeDeviceFingerprint = jest.fn();
const registerRiskVerifyUrl = jest.fn();

jest.unstable_mockModule('../../framework/security/auth/index.js', () => ({
  getSession,
  confirmVerifyToken,
  updateSessionBaseline,
  getSessionTokenDevice,
  getDeviceId,
  computeDeviceFingerprint,
  registerRiskVerifyUrl
}));

const { default: registerVerifyChallengeRoutes } = await import('../../api/auth/v1/verify-challenge.js');
registerVerifyChallengeRoutes({});
if (!verifyRoute) throw new Error('verify-challenge 路由未注册到测试桩');

/** reply 桩：记录 result.success / result.fail */
function makeReply() {
  const calls = [];
  const reply = {
    calls,
    result: {
      success: (message, data) => {
        calls.push({ kind: 'success', message, data });
        return { kind: 'success', message, data };
      },
      fail: (message, data, status) => {
        calls.push({ kind: 'fail', message, data, status });
        return { kind: 'fail', message, data, status };
      }
    },
    last: () => calls[calls.length - 1]
  };
  return reply;
}

const vaultSession = {
  userId: 42,
  uid: 'vault-uid-42',
  sessionId: 'sid-vault',
  appId: 'vault',
  accessCount: 1
};
const adminSession = {
  userId: 42,
  uid: 'admin-uid-42',
  sessionId: 'sid-admin-1',
  appId: 'admin',
  accessCount: 1
};

/** 构造 mock request */
function mockRequest({ body, query, user, verifyToken = 'tok-1' } = {}) {
  return {
    body,
    query,
    cookies: { sid_admin: 'signed-admin', sid_vault: 'signed-vault' },
    headers: { 'user-agent': 'jest', ...(verifyToken ? { 'x-verify-token': verifyToken } : {}) },
    ip: '127.0.0.1',
    state: user ? { user } : {}
  };
}

beforeEach(() => {
  getSession.mockReset();
  confirmVerifyToken.mockReset().mockResolvedValue(true);
  updateSessionBaseline.mockReset().mockResolvedValue(undefined);
  getSessionTokenDevice.mockReset().mockResolvedValue(null);
  getDeviceId.mockReset().mockResolvedValue('dev-1');
  computeDeviceFingerprint.mockReset().mockReturnValue('fp-1');
  registerRiskVerifyUrl.mockReset();
});

describe('verify-challenge：带 app 提示按应用精确取会话', () => {
  test('body.app=vault → getSession 只认 vault，confirm 与基准更新都落到 vault 会话', async () => {
    // 插件在共享系统里解出的是 admin（字典序先命中）—— 必须被 app 提示覆盖
    getSession.mockResolvedValue(vaultSession);
    const reply = makeReply();
    const request = mockRequest({ body: { app: 'vault' }, user: adminSession });

    await verifyRoute.handler(request, reply);

    expect(getSession).toHaveBeenCalledWith({ cookies: request.cookies, reply, appId: 'vault' });
    expect(confirmVerifyToken).toHaveBeenCalledWith('tok-1', {
      userId: 42,
      sessionId: 'sid-vault',
      appId: 'vault'
    });
    expect(updateSessionBaseline).toHaveBeenCalledWith('sid-vault', {
      deviceId: 'dev-1',
      deviceFingerprint: 'fp-1',
      ip: '127.0.0.1',
      userAgent: 'jest'
    });
    expect(computeDeviceFingerprint).toHaveBeenCalledWith(expect.objectContaining({ uid: 'vault-uid-42' }));
    expect(reply.last()).toMatchObject({ kind: 'success', data: { verified: true } });
  });

  test('query.app 同样生效（body 无 app 时回落 query）', async () => {
    getSession.mockResolvedValue(vaultSession);
    const reply = makeReply();
    const request = mockRequest({ body: {}, query: { app: 'vault' } });

    await verifyRoute.handler(request, reply);

    expect(getSession).toHaveBeenCalledWith(expect.objectContaining({ appId: 'vault' }));
    expect(confirmVerifyToken).toHaveBeenCalledWith(
      'tok-1',
      expect.objectContaining({ sessionId: 'sid-vault', appId: 'vault' })
    );
  });

  test('app 归一化（大小写 / 非法字符清洗，与 logout 同口径）', async () => {
    getSession.mockResolvedValue(vaultSession);
    const reply = makeReply();

    await verifyRoute.handler(mockRequest({ body: { app: '  Vault! ' } }), reply);

    expect(getSession).toHaveBeenCalledWith(expect.objectContaining({ appId: 'vault' }));
  });

  test('app 提示取不到对应会话 → 401，不消费 token、不更新基准', async () => {
    getSession.mockResolvedValue(null);
    const reply = makeReply();
    const request = mockRequest({ body: { app: 'vault' }, user: adminSession });

    await verifyRoute.handler(request, reply);

    expect(reply.last()).toMatchObject({ kind: 'fail', status: 401 });
    expect(confirmVerifyToken).not.toHaveBeenCalled();
    expect(updateSessionBaseline).not.toHaveBeenCalled();
  });
});

describe('verify-challenge：无 app 提示回落 request.state.user（兼容旧调用）', () => {
  test('不调用 getSession，用插件解出的会话做绑定校验与基准更新', async () => {
    const reply = makeReply();
    const request = mockRequest({ user: { userId: 42, uid: 'uid-42', sessionId: 'sid-legacy', appId: 'vault' } });

    await verifyRoute.handler(request, reply);

    expect(getSession).not.toHaveBeenCalled();
    expect(confirmVerifyToken).toHaveBeenCalledWith('tok-1', {
      userId: 42,
      sessionId: 'sid-legacy',
      appId: 'vault'
    });
    expect(updateSessionBaseline).toHaveBeenCalledWith('sid-legacy', expect.any(Object));
    expect(reply.last().kind).toBe('success');
  });

  test('无登录态 → 401', async () => {
    const reply = makeReply();
    await verifyRoute.handler(mockRequest(), reply);
    expect(reply.last()).toMatchObject({ kind: 'fail', status: 401 });
    expect(confirmVerifyToken).not.toHaveBeenCalled();
  });
});

describe('verify-challenge：token 绑定校验失败不更新基准', () => {
  test('confirmVerifyToken 返回 false → 400，不调 updateSessionBaseline', async () => {
    getSession.mockResolvedValue(vaultSession);
    confirmVerifyToken.mockResolvedValue(false);
    const reply = makeReply();

    await verifyRoute.handler(mockRequest({ body: { app: 'vault' } }), reply);

    expect(reply.last()).toMatchObject({ kind: 'fail', status: 400 });
    expect(updateSessionBaseline).not.toHaveBeenCalled();
  });

  test('缺 x-verify-token → 400，且不取会话', async () => {
    getSession.mockResolvedValue(vaultSession);
    const reply = makeReply();
    await verifyRoute.handler(mockRequest({ body: { app: 'vault' }, verifyToken: null }), reply);

    expect(reply.last()).toMatchObject({ kind: 'fail', status: 400 });
    expect(getSession).not.toHaveBeenCalled();
  });
});

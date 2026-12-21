/**
 * Bearer 认证路径的 requestAppId 解析 + 令牌 app_id 作用域校验
 *
 * 回归点：auth 插件曾在 Bearer 认证成功后提前 return，导致 request.state.requestAppId
 * 始终是 undefined，guard 的 isSessionAppMismatch 对个人令牌（及 OAuth JWT）恒为 false，
 * 令牌 app_id 作用域形同虚设。
 */
import { describe, it, expect, beforeAll, afterAll, afterEach } from '@jest/globals';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import authPlugin from '../../../../framework/security/auth/plugin.js';
import {
  registerApiTokenAuthenticator,
  resetApiTokenAuthenticatorForTesting
} from '../../../../framework/security/auth/index.js';
import { registerApiBinding } from '../../../../framework/config/app-registry.js';
import { createGuard } from '../../../../api/guard.js';

const users = {
  vault: {
    sub: 'uid-1',
    userId: 1,
    appId: 'vault',
    tokenType: 'api_token',
    roles: [],
    permissions: { allows: [], denies: [] }
  },
  admin: {
    sub: 'uid-1',
    userId: 1,
    appId: 'admin',
    tokenType: 'api_token',
    roles: [],
    permissions: { allows: [], denies: [] }
  }
};

describe('Bearer 请求的 requestAppId 与令牌作用域校验', () => {
  let app;

  beforeAll(async () => {
    registerApiBinding('/api/vault', 'vault');
    app = Fastify({ logger: false });
    await app.register(cookie);
    await app.register(authPlugin);

    app.get('/api/vault/v1/probe', async request => ({
      requestAppId: request.state?.requestAppId,
      userAppId: request.state?.user?.appId,
      tokenType: request.state?.user?.tokenType
    }));

    // 手动挂 guard（共享系统 / 不同应用场景同理）
    app.get('/api/vault/v1/guarded', { preHandler: createGuard('vault', 'vaultProbe') }, async () => ({ ok: true }));

    await app.ready();
  });

  afterEach(() => {
    resetApiTokenAuthenticatorForTesting();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('Bearer 个人令牌路径：request.state.requestAppId 已赋值', async () => {
    registerApiTokenAuthenticator(async plain => (plain === 'tok-vault' ? users.vault : null));
    const res = await app.inject({
      method: 'GET',
      url: '/api/vault/v1/probe',
      headers: { authorization: 'Bearer tok-vault' }
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      requestAppId: 'vault',
      userAppId: 'vault',
      tokenType: 'api_token'
    });
  });

  it('Bearer 未命中：requestAppId 同样已赋值（供后续未登录流程/守卫使用）', async () => {
    registerApiTokenAuthenticator(async () => null);
    const res = await app.inject({
      method: 'GET',
      url: '/api/vault/v1/probe',
      headers: { authorization: 'Bearer nope' }
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().requestAppId).toBe('vault');
  });

  it('guard：令牌作用域与请求应用不一致 → 403 TOKEN_APP_SCOPE_MISMATCH', async () => {
    registerApiTokenAuthenticator(async plain => (plain === 'tok-admin' ? users.admin : null));
    const res = await app.inject({
      method: 'GET',
      url: '/api/vault/v1/guarded',
      headers: { authorization: 'Bearer tok-admin' }
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().data?.reason).toBe('TOKEN_APP_SCOPE_MISMATCH');
  });

  it('guard：令牌作用域与请求应用一致 → 放行', async () => {
    registerApiTokenAuthenticator(async plain => (plain === 'tok-vault' ? users.vault : null));
    const res = await app.inject({
      method: 'GET',
      url: '/api/vault/v1/guarded',
      headers: { authorization: 'Bearer tok-vault' }
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });
  });
});

/**
 * 令牌管理路由：仅交互式登录会话可操作（拒绝 api_token / bearer）
 *
 * 对应安全审查 高-2：被盗的长期令牌 / OAuth 授权不得自己铸造新令牌。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, jest } from '@jest/globals';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import globalsLoader from '../../framework/lifecycle/loader/registry/00-globals.js';

const calls = { list: 0, create: 0, revoke: 0, listAppId: undefined, createBody: null };

jest.unstable_mockModule('../../app/user/services/token.service.js', () => {
  class TokenServiceError extends Error {
    constructor(message, statusCode = 400) {
      super(message);
      this.name = 'TokenServiceError';
      this.statusCode = statusCode;
    }
  }
  const tokenService = {
    list: async (userId, appId) => {
      calls.list += 1;
      calls.listAppId = appId;
      return { tokens: [], availableScopes: [], availableApps: [], availablePermissions: [], maxTokens: 20 };
    },
    create: async body => {
      calls.create += 1;
      calls.createBody = body;
      return {
        id: 1,
        name: body.name,
        prefix: 'abcdefghijkl',
        appId: body.appId || 'admin',
        permissions: body.permissions ?? null,
        scopes: body.scopes || ['profile'],
        token: 'plain-token',
        expiresAt: null,
        expired: false
      };
    },
    revoke: async () => {
      calls.revoke += 1;
    }
  };
  return { default: tokenService, TokenServiceError };
});

const { default: registerTokenRoutes } = await import('../../api/user/v1/tokens.js');

describe('令牌管理路由：仅交互式会话', () => {
  let app;
  let currentUser = null;

  beforeAll(async () => {
    app = Fastify({ logger: false });
    await app.register(cookie);
    await app.register(globalsLoader);
    app.addHook('onRequest', async request => {
      request.state = { user: currentUser };
    });
    await app.register(registerTokenRoutes, { prefix: '/api/user' });
    await app.ready();
  });

  afterAll(async () => {
    await app?.close();
  });

  beforeEach(() => {
    calls.list = 0;
    calls.create = 0;
    calls.revoke = 0;
    calls.listAppId = undefined;
    calls.createBody = null;
  });

  it('api_token 调 list / create / revoke 全部 403，且不触达 tokenService', async () => {
    currentUser = { sub: 'u-1', userId: 1, tokenType: 'api_token' };

    const list = await app.inject({ method: 'GET', url: '/api/user/v1/tokens' });
    const create = await app.inject({ method: 'POST', url: '/api/user/v1/tokens', payload: { name: 'x' } });
    const revoke = await app.inject({ method: 'DELETE', url: '/api/user/v1/tokens/1' });

    for (const res of [list, create, revoke]) {
      expect(res.statusCode).toBe(403);
      expect(res.json().message).toContain('仅支持浏览器登录会话');
    }
    expect(calls).toMatchObject({ list: 0, create: 0, revoke: 0 });
  });

  it('OAuth bearer（tokenType=bearer）同样 403', async () => {
    currentUser = { sub: 'u-1', userId: 1, tokenType: 'bearer' };
    const create = await app.inject({ method: 'POST', url: '/api/user/v1/tokens', payload: { name: 'x' } });
    expect(create.statusCode).toBe(403);
    expect(calls.create).toBe(0);
  });

  it('交互式会话（无 tokenType）可以正常列表 / 创建 / 吊销，并透传作用域与具体权限', async () => {
    currentUser = { sub: 'u-1', userId: 1 };

    const list = await app.inject({ method: 'GET', url: '/api/user/v1/tokens?appId=vault' });
    expect(list.statusCode).toBe(200);
    expect(calls.listAppId).toBe('vault');

    const create = await app.inject({
      method: 'POST',
      url: '/api/user/v1/tokens',
      payload: { name: 'AI 入库', appId: 'vault', permissions: ['vault:item:read'], expiresInDays: 30 }
    });
    expect(create.statusCode).toBe(200);
    expect(create.json().data.prefix).toBe('abcdefghijkl');
    expect(calls.createBody).toMatchObject({
      userId: 1,
      name: 'AI 入库',
      appId: 'vault',
      permissions: ['vault:item:read'],
      expiresInDays: 30
    });

    const revoke = await app.inject({ method: 'DELETE', url: '/api/user/v1/tokens/1' });
    expect(revoke.statusCode).toBe(200);
    expect(calls.list).toBe(1);
    expect(calls.create).toBe(1);
    expect(calls.revoke).toBe(1);
  });
});

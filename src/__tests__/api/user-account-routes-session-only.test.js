/**
 * 共享账号敏感接口：仅交互式登录会话可调用
 *
 * 对应安全审查 P1-1：会话管理 / 注销申请 / 第三方绑定挂在共享用户中心
 * （requestAppId=null，guard 不做应用归属/作用域校验），必须由路由自身拒绝
 * 个人令牌（api_token）与 OAuth Bearer（bearer）。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from '@jest/globals';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import globalsLoader from '../../framework/lifecycle/loader/registry/00-globals.js';
import registerSessionsRoutes from '../../api/user/v1/sessions.js';
import registerDeactivationRoutes from '../../api/user/v1/deactivation.js';
import registerIdentityRoutes from '../../api/user/v1/identities.js';

const ROUTES = [
  { method: 'GET', url: '/api/user/v1/sessions' },
  { method: 'GET', url: '/api/user/v1/sessions/devices' },
  { method: 'POST', url: '/api/user/v1/sessions/kick', payload: { sessionId: 'x' } },
  { method: 'POST', url: '/api/user/v1/sessions/kick-all' },
  { method: 'DELETE', url: '/api/user/v1/identities/1' },
  { method: 'POST', url: '/api/user/v1/deactivation/apply', payload: { scope: 'all' } },
  { method: 'GET', url: '/api/user/v1/deactivation/pending' },
  { method: 'GET', url: '/api/user/v1/identities' }
];

describe('共享账号敏感接口：仅交互式会话', () => {
  let app;
  let currentUser = null;

  beforeAll(async () => {
    app = Fastify({ logger: false });
    await app.register(cookie);
    await app.register(globalsLoader);
    app.addHook('onRequest', async request => {
      request.state = { user: currentUser };
    });
    await app.register(registerSessionsRoutes, { prefix: '/api/user' });
    await app.register(registerDeactivationRoutes, { prefix: '/api/user' });
    await app.register(registerIdentityRoutes, { prefix: '/api/user' });
    await app.ready();
  });

  afterAll(async () => {
    await app?.close();
  });

  beforeEach(() => {
    currentUser = null;
  });

  for (const tokenType of ['api_token', 'bearer', 'client_token']) {
    it(`${tokenType} 调这些端点全部 403（不进入业务 service）`, async () => {
      currentUser = { sub: 'u-1', userId: 1, tokenType, roles: [], permissions: { allows: [], denies: [] } };
      for (const route of ROUTES) {
        const res = await app.inject({
          method: route.method,
          url: route.url,
          payload: route.payload
        });
        expect({ tokenType, route: `${route.method} ${route.url}`, status: res.statusCode }).toEqual({
          tokenType,
          route: `${route.method} ${route.url}`,
          status: 403
        });
        expect(res.json().message).toContain('仅支持浏览器登录会话');
      }
    });
  }
});

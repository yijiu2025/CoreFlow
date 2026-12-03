/**
 * 权限守卫「组级 × API 级」级联与 all/any 语义的真实请求集成测试
 *
 * 为什么需要这一层：
 * - 现有 `permission-403-integration.test.js` 覆盖防火墙单模块 API 级（any / deny / 通配），
 *   但没有验证**组级声明与 API 级叠加**时是否会互相短路。
 * - `guard-wiring.test.js` 只做静态接线校验，证明不了真实 HTTP 请求的拦截顺序。
 * - 本测试驱动真实链路：Fastify → onRequest 注入登录态 → 三级级联 guard → handler，
 *   用 app.inject 断言状态码，覆盖以下绕过路径：
 *     ① 组级 requireLogin 是否仍生效（API 级无声明时）
 *     ② 组级 allowRoles 不满足时能否被 API 级权限"抵消"
 *     ③ { all: [...] } 是否要求全部满足（不能只满足一个）
 *     ④ { any: [...] } 是否任一满足即放行
 *     ⑤ deny 在组级/API 级之间是否统一优先
 *     ⑥ 公开路由（无登录无权限）是否真的可匿名访问
 *
 * 只 mock guard 配置持久化（内存树），不碰鉴权判据本身。
 *
 * @author yijiu2025
 * @since 2026-12-03
 */
import { describe, test, expect, jest, beforeAll, afterAll } from '@jest/globals';
import Fastify from 'fastify';

// guard 配置持久化 → 内存树，测试不写 DB
jest.unstable_mockModule('../../app/guard/dao/guard-config.dao.js', () => ({
  default: {
    loadFromDB: async () => ({ configs: {}, version: 0, versions: {} }),
    saveToDB: async (configs, dbVersions) => {
      const versions = {};
      const maxVersion = Math.max(0, ...Object.values(dbVersions || {})) + 1;
      for (const key of Object.keys(configs)) versions[key] = maxVersion;
      return { maxVersion, updated: [], versions };
    }
  }
}));

const { setRegistrationContext, registerSecureRoute, registerGroupMetadata } = await import('../../api/guard.js');
const { registerSystemMetadata } = await import('../../api/guard-config.js');
const globalsLoader = (await import('../../framework/lifecycle/loader/registry/00-globals.js')).default;

const SYS = 'perm-cascade-e2e';
const P = {
  READ: 'perm:read',
  WRITE: 'perm:write',
  ADMIN: 'perm:admin',
  OTHER: 'perm:other'
};

function makeUser(allows = [], denies = [], extra = {}) {
  return {
    sub: 'uid-uuid-string',
    userId: 7,
    appId: 'admin',
    roles: [],
    permissions: { allows, denies },
    ...extra
  };
}

/** 注册测试路由：组级声明 + 各 API 级组合 */
async function registerTestRoutes(fastify) {
  registerGroupMetadata({
    name: 'cascadeGroup',
    alias: '级联测试组',
    prefix: '',
    enabled: true,
    requireLogin: true,
    allowRoles: ['cascade_admin']
  });

  // API 级无声明：只靠组级 requireLogin + allowRoles
  registerSecureRoute(fastify, {
    name: 'cascadeGroupOnly',
    method: 'GET',
    url: '/cascade/group-only',
    handler: async (req, reply) => reply.result.success('ok', { via: 'group' })
  });

  // API 级 requirePermission；组级仍要求角色
  registerSecureRoute(fastify, {
    name: 'cascadeApiPerm',
    method: 'GET',
    url: '/cascade/api-perm',
    requirePermission: P.READ,
    handler: async (req, reply) => reply.result.success('ok', { via: 'api' })
  });

  // { all: [...] } 要求两个权限都满足
  registerSecureRoute(fastify, {
    name: 'cascadeAll',
    method: 'GET',
    url: '/cascade/all',
    requirePermission: { all: [P.READ, P.WRITE] },
    handler: async (req, reply) => reply.result.success('ok', { via: 'all' })
  });

  // { any: [...] } 任一满足即放行
  registerSecureRoute(fastify, {
    name: 'cascadeAny',
    method: 'GET',
    url: '/cascade/any',
    requirePermission: { any: [P.READ, P.WRITE] },
    handler: async (req, reply) => reply.result.success('ok', { via: 'any' })
  });

  // 公开路由：显式豁免组级登录与角色（用独立系统，见下方 registerPublicRoutes）
}

/** 独立系统：完全公开的路由（无组级登录、无角色） */
async function registerPublicRoutes(fastify) {
  registerGroupMetadata({
    name: 'publicGroup',
    alias: '公开组',
    prefix: '',
    enabled: true,
    requireLogin: false
  });
  registerSecureRoute(fastify, {
    name: 'publicPing',
    method: 'GET',
    url: '/public/ping',
    handler: async (req, reply) => reply.result.success('pong', {})
  });
}

let app;

beforeAll(async () => {
  app = Fastify({ logger: false });
  app.decorateRequest('state', null);
  app.addHook('onRequest', async request => {
    const raw = request.headers['x-test-user'];
    if (!raw) return;
    request.state = { ...(request.state || {}), user: JSON.parse(raw) };
  });
  await app.register(globalsLoader);

  setRegistrationContext(SYS);
  registerSystemMetadata(SYS, { name: '权限级联集成测试', prefix: '' });
  await registerTestRoutes(app);
  await app.ready();

  // 公开路由单独建一个 app 实例（不同系统上下文，组级无登录要求）
  publicApp = Fastify({ logger: false });
  publicApp.decorateRequest('state', null);
  await publicApp.register(globalsLoader);
  setRegistrationContext('perm-public-e2e');
  registerSystemMetadata('perm-public-e2e', { name: '公开路由测试', prefix: '' });
  await registerPublicRoutes(publicApp);
  await publicApp.ready();
});

let publicApp;

afterAll(async () => {
  if (app) await app.close();
  if (publicApp) await publicApp.close();
});

function send(method, url, { allows = [], denies = [], roles = [], auth = true } = {}) {
  const headers = {};
  if (auth) headers['x-test-user'] = JSON.stringify(makeUser(allows, denies, { roles }));
  return app.inject({ method, url, headers });
}

describe('权限守卫级联：组级 × API 级', () => {
  test('未登录 → 401（组级 requireLogin 生效，API 级无声明也一样）', async () => {
    const res = await send('GET', '/cascade/group-only', { auth: false });
    expect(res.statusCode).toBe(401);
  });

  test('已登录但无组级角色 → 403，API 级权限不能抵消组级角色', async () => {
    // 用户有 READ 权限，但没有 cascade_admin 角色
    const res = await send('GET', '/cascade/api-perm', { allows: [P.READ] });
    expect(res.statusCode).toBe(403);
    expect(res.json().message).toContain('cascade_admin');
  });

  test('组级角色满足 + API 级权限满足 → 200', async () => {
    const res = await send('GET', '/cascade/api-perm', { allows: [P.READ], roles: ['cascade_admin'] });
    expect(res.statusCode).toBe(200);
    expect(res.json().data.via).toBe('api');
  });

  test('组级角色满足但 API 级权限缺失 → 403', async () => {
    const res = await send('GET', '/cascade/api-perm', { allows: [P.OTHER], roles: ['cascade_admin'] });
    expect(res.statusCode).toBe(403);
    expect(res.json().message).toContain(P.READ);
  });

  test('{ all } 只满足其中一个 → 403（不能用一个权限蒙混）', async () => {
    const onlyRead = await send('GET', '/cascade/all', { allows: [P.READ], roles: ['cascade_admin'] });
    expect(onlyRead.statusCode).toBe(403);
    const onlyWrite = await send('GET', '/cascade/all', { allows: [P.WRITE], roles: ['cascade_admin'] });
    expect(onlyWrite.statusCode).toBe(403);
  });

  test('{ all } 两个都满足 → 200', async () => {
    const res = await send('GET', '/cascade/all', {
      allows: [P.READ, P.WRITE],
      roles: ['cascade_admin']
    });
    expect(res.statusCode).toBe(200);
  });

  test('{ any } 任一满足 → 200', async () => {
    const res = await send('GET', '/cascade/any', { allows: [P.WRITE], roles: ['cascade_admin'] });
    expect(res.statusCode).toBe(200);
  });

  test('deny 在组级角色满足时仍压过 API 级 allows', async () => {
    const res = await send('GET', '/cascade/api-perm', {
      allows: [P.READ],
      denies: [P.READ],
      roles: ['cascade_admin']
    });
    expect(res.statusCode).toBe(403);
  });

  test('通配（角色 + 权限）在级联下仍生效', async () => {
    const res = await send('GET', '/cascade/api-perm', {
      allows: ['perm:*'],
      roles: ['cascade_admin']
    });
    expect(res.statusCode).toBe(200);
  });

  test('公开路由：完全匿名可访问（无登录无权限）', async () => {
    const res = await publicApp.inject({ method: 'GET', url: '/public/ping' });
    expect(res.statusCode).toBe(200);
    expect(res.json().message).toBe('pong');
  });
});

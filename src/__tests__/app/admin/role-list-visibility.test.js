/**
 * 角色列表的可见应用：必须是数据源侧收窄，不是列出来再置灰
 *
 * 应用管理页拿到的已经是"你能管的那些应用"。角色页以前却把已注册应用的角色
 * 全列出来，只把无权行标 `manageable:false` —— 一个只有 notice 角色的管理员
 * 会在列表里看到 admin / oauth / firewall 的角色行，点进去全灰。
 *
 * 本套件用真实 handler + 全量 DAO 桩，钉住"路由把白名单交给 DAO"这件事；
 * 白名单算法本身（canWriteApp）由 access-scope.test.js 的真实函数覆盖。
 *
 * @author yijiu2025
 * @since 2026-11-23
 */
import { beforeEach, describe, expect, jest } from '@jest/globals';

/** 按 options.name 收集路由 handler */
const handlers = {};

jest.unstable_mockModule('../../../api/guard.js', () => ({
  registerGroupMetadata: () => undefined,
  registerSecureRoute: (_fastify, options) => {
    handlers[options.name] = options.handler;
    return { name: options.name, url: options.url };
  }
}));

const page = jest.fn();
jest.unstable_mockModule('../../../app/admin/dao/role.dao.js', () => ({
  default: { page },
  MENU_LOCKED_CODE: 'MENU_LOCKED',
  isProtectedRoleCode: () => false,
  isRankLockedRole: () => false,
  extractPermissions: () => ({ allows: [], denies: [] })
}));

jest.unstable_mockModule('../../../app/admin/dao/menu.dao.js', () => ({ default: {} }));
jest.unstable_mockModule('../../../app/admin/services/menu-visibility.service.js', () => ({
  selfServiceMenuIds: () => []
}));
jest.unstable_mockModule('../../../framework/security/auth/index.js', () => ({
  logAuditEvent: async () => undefined
}));
jest.unstable_mockModule('../../../app/admin/utils/respond.js', () => ({ withFail: fn => fn }));
jest.unstable_mockModule('../../../app/admin/utils/permissions.js', () => ({ hasPermissionLike: () => true }));
jest.unstable_mockModule('../../../app/admin/services/data-scope.service.js', () => ({
  assertScopeConfigurable: () => undefined
}));
jest.unstable_mockModule('../../../app/admin/services/button-grant.service.js', () => ({
  invalidateButtonGrants: async () => undefined
}));

/** 当前管理员可见的应用（由路由交给 DAO，算法在 access-scope 里单独测） */
const visibleRoleAppIds = jest.fn(() => ['GLOBAL', 'notice']);
const actor = { userId: 7 };
const getActorScope = jest.fn(async () => actor);

jest.unstable_mockModule('../../../app/admin/services/access-scope.service.js', () => ({
  appLabel: id => `标签:${id}`,
  canWriteApp: () => true,
  visibleRoleAppIds,
  getActorScope,
  assertCanManageRole: () => undefined,
  roleManageBlock: () => null,
  assertRankBelowActor: () => undefined,
  assertRankChangeAllowed: () => undefined,
  assertCanGrantCodes: () => undefined
}));

jest.unstable_mockModule('../../../framework/config/app-registry.js', () => ({
  listAppIds: () => ['GLOBAL', 'admin', 'notice', 'oauth', 'firewall']
}));

const { default: registerRoleRoutes } = await import('../../../api/admin/v1/roles.js');
await registerRoleRoutes({});

const REGISTERED = ['GLOBAL', 'admin', 'notice', 'oauth', 'firewall'];

async function callList(query = {}) {
  const reply = { result: { success: jest.fn(() => ({ ok: true })) } };
  await handlers.adminRoleList({ query, state: { user: { userId: 7 } }, ip: '127.0.0.1', headers: {} }, reply);
  return reply;
}

beforeEach(() => {
  page.mockReset().mockResolvedValue({ rows: [], total: 0 });
  visibleRoleAppIds.mockClear().mockReturnValue(['GLOBAL', 'notice']);
  getActorScope.mockClear().mockResolvedValue(actor);
});

describe('GET /roles 的应用可见性', () => {
  test('白名单由 visibleRoleAppIds 现算，并原样交给 DAO（不是全量注册表）', async () => {
    await callList({ pageNum: 1, pageSize: 20 });

    expect(getActorScope).toHaveBeenCalledWith(7);
    expect(visibleRoleAppIds).toHaveBeenCalledWith(actor, REGISTERED);
    expect(page).toHaveBeenCalledTimes(1);
    expect(page.mock.calls[0][0].appIds).toEqual(['GLOBAL', 'notice']);
  });

  test('已注册但无权的应用：直接返回空，不查库', async () => {
    const reply = await callList({ appId: 'firewall' });

    expect(page).not.toHaveBeenCalled();
    expect(reply.result.success.mock.calls[0][1]).toEqual({ rows: [], total: 0, pageNum: 1, pageSize: 20 });
  });

  test('有权的应用筛选照常透传给 DAO', async () => {
    await callList({ appId: 'notice' });

    expect(page).toHaveBeenCalledTimes(1);
    expect(page.mock.calls[0][0]).toMatchObject({ appId: 'notice', appIds: ['GLOBAL', 'notice'] });
  });
});

/**
 * 新建角色时的初始菜单授权：**缺省**与**显式空数组**是两件事
 *
 * 需求原话是"个人设置虽然默认有，但开关还是要支持"。这句话落到代码上是两条：
 *
 *   1. 不传 `menuIds`（界面上建角色的正常路径）→ 落「个人设置」那一组；
 *   2. 显式传 `menuIds: []` → 一条都不授，调用方说了算。
 *
 * 第二条容易被"顺手加个 `default: []`"或"`length > 0` 才算数"破坏 —— 两种写法都会
 * 把两者压成同一个值，此后**再也没法表达"这个角色什么菜单都没有"**，而脚本批量建
 * 角色正是靠它避免被塞进额外授权。所以这里钉的是"两个分支各走各的"。
 *
 * 用真实 handler（`registerSecureRoute` 打桩收集），DAO 全部打桩：
 * 断的是"路由做了什么决定"，不是 SQL。
 *
 * @author yijiu2025
 * @since 2026-11-22
 */
import { beforeEach, describe, expect, jest } from '@jest/globals';

/** 收集路由 handler（按 options.name） */
const handlers = {};

jest.unstable_mockModule('../../../api/guard.js', () => ({
  registerGroupMetadata: () => undefined,
  registerSecureRoute: (_fastify, options) => {
    handlers[options.name] = options.handler;
    return { name: options.name, fullUrl: options.url, method: options.method };
  }
}));

const create = jest.fn();
const isCodeTaken = jest.fn();
jest.unstable_mockModule('../../../app/admin/dao/role.dao.js', () => ({
  default: { create, isCodeTaken },
  MENU_LOCKED_CODE: 'MENU_LOCKED',
  isProtectedRoleCode: () => false,
  isRankLockedRole: () => false,
  extractPermissions: () => ({ allows: [], denies: [] })
}));

const tree = jest.fn();
const setRoleMenus = jest.fn();
jest.unstable_mockModule('../../../app/admin/dao/menu.dao.js', () => ({
  default: { tree, setRoleMenus }
}));

jest.unstable_mockModule('../../../app/admin/services/access-scope.service.js', () => ({
  appLabel: () => '管理后台',
  canWriteApp: () => true,
  visibleRoleAppIds: (_actor, ids) => ['GLOBAL', ...ids],
  getActorScope: async () => ({ maxRank: 99, apps: ['admin'] }),
  assertCanManageRole: () => undefined,
  roleManageBlock: () => null,
  assertRankBelowActor: () => undefined,
  assertRankChangeAllowed: () => undefined,
  assertCanGrantCodes: () => undefined
}));

jest.unstable_mockModule('../../../app/admin/services/data-scope.service.js', () => ({
  assertScopeConfigurable: () => undefined
}));

const invalidateButtonGrants = jest.fn();
jest.unstable_mockModule('../../../app/admin/services/button-grant.service.js', () => ({
  invalidateButtonGrants
}));

jest.unstable_mockModule('../../../framework/security/auth/index.js', () => ({
  logAuditEvent: async () => undefined
}));

jest.unstable_mockModule('../../../framework/config/app-registry.js', () => ({
  listAppIds: () => ['admin']
}));

/*
 * 必须在所有 mock 注册之后再用动态 import 加载：静态 import 会被提升到 mock 之前，
 * 那样路由拿到的是真 DAO（会去连库）。
 */
const { default: registerRoleRoutes } = await import('../../../api/admin/v1/roles.js');
await registerRoleRoutes({});

/** 「个人设置」这一组在树里的样子（id 与线上一致，但断言只认名字） */ const SELF_SERVICE_TREE = [
  { id: 1, name: '工作台', type: 'menu', path: '/dashboard', permission: 'admin:dashboard:read', children: [] },
  {
    id: 59,
    name: '个人设置',
    type: 'dir',
    path: null,
    permission: null,
    children: [
      { id: 60, name: '个人资料', type: 'menu', path: '/settings/profile', permission: null, children: [] },
      { id: 56, name: '通知偏好', type: 'menu', path: '/settings/notice', permission: null, children: [] },
      { id: 61, name: '外观与主题', type: 'menu', path: '/settings/theme', permission: null, children: [] }
    ]
  }
];

/** 伪造 reply：只实现 handler 用到的 `result.success` */
const fakeReply = () => ({
  result: { success: jest.fn(() => ({ ok: true })) }
});

const callCreate = body => {
  const request = {
    body,
    state: { user: { userId: 26, roles: ['superadmin'], permissions: ['*'] } },
    ip: '127.0.0.1',
    headers: {}
  };
  return handlers.adminRoleCreate(request, fakeReply());
};

beforeEach(() => {
  create.mockReset().mockResolvedValue({ id: 77 });
  isCodeTaken.mockReset().mockResolvedValue(false);
  tree.mockReset().mockResolvedValue(SELF_SERVICE_TREE);
  setRoleMenus.mockReset().mockResolvedValue(undefined);
  invalidateButtonGrants.mockReset();
});

describe('新建角色的初始菜单授权', () => {
  test('不传 menuIds 时落「个人设置」默认授权', async () => {
    await callCreate({ code: 'ops_probe', name: '运维' });

    expect(setRoleMenus).toHaveBeenCalledTimes(1);
    const [roleId, ids] = setRoleMenus.mock.calls[0];
    expect(roleId).toBe(77);
    /* 目录 + 三个子页；不含工作台（它不是自助页，权限码不为空） */
    expect([...ids].sort((a, b) => a - b)).toEqual([56, 59, 60, 61]);
  });

  test('显式传空数组时一条都不授', async () => {
    await callCreate({ code: 'ops_probe', name: '运维', menuIds: [] });

    expect(setRoleMenus).not.toHaveBeenCalled();
  });

  test('显式传一组时按调用方说的来（不被默认值追加）', async () => {
    await callCreate({ code: 'ops_probe', name: '运维', menuIds: [1] });

    expect(setRoleMenus).toHaveBeenCalledTimes(1);
    expect(setRoleMenus.mock.calls[0][1]).toEqual([1]);
  });

  test('只有缺省才去查菜单树（显式给定时不查）', async () => {
    await callCreate({ code: 'ops_probe', name: '运维', menuIds: [] });
    expect(tree).not.toHaveBeenCalled();
  });
});

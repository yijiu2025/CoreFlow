/**
 * 应用总览服务（应用管理页的数据装配）
 *
 * 三条容易写错的性质：
 *   ① 角色/菜单/权限码按**权限命名空间**统计，不是按 appId（console → admin）；
 *   ② 访问策略归一：没声明 / 两个数组都空 ⇒ null（前端显示"不限"）；声明了就三项俱在；
 *   ③ OAuth 客户端按 client_id 是否等于 appId 判有/无，而不是数行数。
 *
 * 不连库：DAO 用 `unstable_mockModule` 替换（路径必须钉到具体文件 —— mock 门面不生效）。
 * 被测的是真实 service，不手抄逻辑。
 *
 * @author yijiu2025
 * @since 2026-11-21
 */
import { describe, it, expect, beforeAll, jest } from '@jest/globals';

const roleCounts = new Map([
  ['admin', 3],
  ['posecraft', 2]
]);
const menuCounts = new Map([['admin', 35]]);
const clientIds = new Set(['posecraft']);

jest.unstable_mockModule('../../../app/admin/dao/app-overview.dao.js', () => ({
  default: {
    roleCounts: async () => roleCounts,
    menuCounts: async () => menuCounts,
    oauthClientIds: async () => clientIds
  }
}));

const stateOverrides = new Map();
const baseState = appId => ({
  appId,
  status: 'enabled',
  desiredStatus: 'enabled',
  effectiveStatus: 'enabled',
  pendingRestart: false,
  version: 0,
  builtin: false,
  installedAt: new Date().toISOString(),
  updatedAt: null,
  updatedBy: null,
  lastOperation: null,
  overrides: { name: null, description: null }
});
const readState = appId => ({ ...baseState(appId), ...(stateOverrides.get(String(appId)) || {}) });
jest.unstable_mockModule('../../../framework/config/app-lifecycle.js', () => ({
  getAppState: readState,
  listAppStates: ids => [...new Set([...(ids || []), ...stateOverrides.keys()])].map(readState),
  mergeOverrides: (appId, config) => {
    const overrides = readState(appId).overrides || {};
    return { ...config, name: overrides.name || config.name, description: overrides.description ?? config.description };
  }
}));

let mod;
let registerAppConfig;
let actionMetaRegistry;

beforeAll(async () => {
  mod = await import('../../../app/admin/services/app-overview.service.js');
  ({ registerAppConfig } = await import('../../../framework/config/app-registry.js'));
  ({ actionMetaRegistry } = await import('../../../framework/security/pbac/index.js'));

  /* 两个应用：console 的权限命名空间是 admin（映射关系是本页最容易踩的坑） */
  registerAppConfig({
    app_id: 'console',
    name: '管理后台',
    description: '控制台',
    permission_app_id: 'admin',
    default_role: 'admin_viewer',
    access: { anyPermission: ['admin:*'], anyRole: [], denyMessage: '无权限' },
    hosts: ['console.example.com']
  });
  registerAppConfig({
    app_id: 'posecraft',
    name: 'PoseCraft',
    description: '',
    default_role: '',
    access: { anyPermission: [], anyRole: [] }
  });
  /* 权限码数量来自各应用注册的元数据；这里塞一条替身，验证聚合口径 */
  actionMetaRegistry.push({ domain: 'posecraft', actions: [{ code: 'a' }, { code: 'b' }] });

  /*
   * `admin` 只作为 console 的权限命名空间存在（与线上一致）：它有自己的 config，
   * 但没有 OAuth 客户端、不承载登录。清单里不该单独成行。
   */
  registerAppConfig({ app_id: 'admin', name: '管理后台', description: 'IAM 权限管理' });
});

describe('normalizeAccess', () => {
  it('未声明 / 两个数组都空 ⇒ null（= 不限制）', () => {
    expect(mod.normalizeAccess(undefined)).toBeNull();
    expect(mod.normalizeAccess(null)).toBeNull();
    expect(mod.normalizeAccess({ anyPermission: [], anyRole: [] })).toBeNull();
  });

  it('声明了就四项俱在（缺的补空，避免前端出现 undefined 分支）', () => {
    expect(mod.normalizeAccess({ anyRole: ['superadmin'] })).toEqual({
      anyPermission: [],
      anyRole: ['superadmin'],
      selfService: false,
      denyMessage: ''
    });
  });

  it('自助区准入只认严格 true（字符串 / 数字一律当关闭）', () => {
    // 这个开关被误开等于"任何注册用户都能进后台"，类型宽松就是给配置错误开门
    expect(mod.normalizeAccess({ anyPermission: ['admin:*'], selfService: true }).selfService).toBe(true);
    expect(mod.normalizeAccess({ anyPermission: ['admin:*'], selfService: 'true' }).selfService).toBe(false);
    expect(mod.normalizeAccess({ anyPermission: ['admin:*'], selfService: 1 }).selfService).toBe(false);
  });
});

describe('listAppsOverview', () => {
  it('只作为命名空间的应用不单独成行（否则会出现两行同名、同一组数字）', async () => {
    const apps = await mod.listAppsOverview();
    expect(apps.some(a => a.appId === 'admin')).toBe(false);
    expect(apps.some(a => a.appId === 'console')).toBe(true);
  });

  it('统计按权限命名空间归并：console 显示的是 admin 的角色/菜单数', async () => {
    const apps = await mod.listAppsOverview();
    const consoleApp = apps.find(a => a.appId === 'console');
    expect(consoleApp.permissionAppId).toBe('admin');
    expect(consoleApp.counts.roles).toBe(3);
    expect(consoleApp.counts.menus).toBe(35);
    /* console 自己没注册 OAuth 客户端 */
    expect(consoleApp.counts.oauthClients).toBe(0);
  });

  it('OAuth 客户端按 client_id 判定，权限码数按 domain 聚合', async () => {
    const apps = await mod.listAppsOverview();
    const posecraft = apps.find(a => a.appId === 'posecraft');
    expect(posecraft.counts.oauthClients).toBe(1);
    expect(posecraft.counts.permissionCodes).toBeGreaterThanOrEqual(2);
  });

  it('按 appId 升序，保证刷新时行序稳定', async () => {
    const apps = await mod.listAppsOverview();
    const ids = apps.map(a => a.appId);
    expect(ids).toEqual([...ids].sort());
  });

  it('hosts / defaultRole 缺失时给空值而不是 undefined', async () => {
    const apps = await mod.listAppsOverview();
    const posecraft = apps.find(a => a.appId === 'posecraft');
    expect(posecraft.hosts).toEqual([]);
    expect(posecraft.defaultRole).toBe('');
    expect(posecraft.access).toBeNull();
  });
});

describe('按应用授权：没管理码的应用整行不出现', () => {
  /** 只持有 posecraft 管理码的操作者 */
  const posecraftOnly = {
    roles: ['admin_operator'],
    permissions: { allows: ['admin:app:read', 'admin:app:posecraft:manage'], denies: [] }
  };

  it('只返回有 admin:app:<appId>:manage 的应用', async () => {
    const apps = await mod.listAppsOverview(posecraftOnly);
    expect(apps.map(a => a.appId)).toEqual(['posecraft']);
  });

  it('超管 / admin:* / admin:app:* 不受限（与"授予上限"同一判据）', async () => {
    for (const actor of [
      { roles: ['superadmin'], permissions: { allows: [], denies: [] } },
      { roles: [], permissions: { allows: ['admin:*'], denies: [] } },
      { roles: [], permissions: { allows: ['admin:app:*'], denies: [] } }
    ]) {
      const apps = await mod.listAppsOverview(actor);
      expect(apps.map(a => a.appId)).toContain('posecraft');
      expect(apps.map(a => a.appId)).toContain('console');
    }
  });

  it('deny 压过 allow：被显式拒绝的应用不出现', async () => {
    const denied = {
      roles: [],
      permissions: { allows: ['admin:*'], denies: ['admin:app:posecraft:manage'] }
    };
    const apps = await mod.listAppsOverview(denied);
    expect(apps.some(a => a.appId === 'posecraft')).toBe(false);
  });

  it('管理码按应用拼，不用静态注册表（新增应用不会漏授权）', () => {
    expect(mod.appManageCode('retroweb')).toBe('admin:app:retroweb:manage');
    expect(mod.canManageApp(posecraftOnly, 'posecraft')).toBe(true);
    expect(mod.canManageApp(posecraftOnly, 'retroweb')).toBe(false);
  });
});

describe('生命周期字段与 manifest 发现', () => {
  const superAdmin = { roles: ['superadmin'], permissions: { allows: ['*'], denies: [] } };

  it('无 manifest 的旧应用回退原逻辑，生命周期字段仍有默认值', async () => {
    const apps = await mod.listAppsOverview(superAdmin);
    const consoleApp = apps.find(app => app.appId === 'console');
    expect(consoleApp.hasManifest).toBe(false);
    expect(consoleApp).toMatchObject({ status: 'enabled', pendingRestart: false, version: 0 });
    expect(consoleApp.actions.enable).toBe(false);
    expect(consoleApp.actions.disable).toBe(true);
    expect(consoleApp.actions.edit).toBe(true);
  });

  it('磁盘有 manifest 的内置应用进入清单，内置动作置灰', async () => {
    const apps = await mod.listAppsOverview(superAdmin);
    const notice = apps.find(app => app.appId === 'notice');
    expect(notice).toMatchObject({ name: '通知中心', builtin: true, hasManifest: true });
    expect(notice.apiSystems).toContain('Notice');
    expect(notice.actions.disable).toBe(false);
    expect(notice.actions.uninstall).toBe(false);
  });

  it('卸载状态从已安装清单移除，但出现在候选清单', async () => {
    stateOverrides.set('notice', { status: 'uninstalled', desiredStatus: 'uninstalled' });
    try {
      const apps = await mod.listAppsOverview(superAdmin);
      expect(apps.some(app => app.appId === 'notice')).toBe(false);
      const candidates = await mod.listAppCandidates(superAdmin);
      const candidate = candidates.find(app => app.appId === 'notice');
      expect(candidate).toBeTruthy();
      expect(candidate.installed).toBe(false);
      expect(candidate.actions.install).toBe(true);
    } finally {
      stateOverrides.delete('notice');
    }
  });

  it('业务版本从状态层下发，与 CAS 的 version 互不干扰', async () => {
    stateOverrides.set('posecraft', { version: 7, appVersion: '1.2.3' });
    try {
      const apps = await mod.listAppsOverview(superAdmin);
      const posecraft = apps.find(app => app.appId === 'posecraft');
      expect(posecraft.appVersion).toBe('1.2.3');
      expect(posecraft.version).toBe(7);
      /* 没有业务版本的应用显式给 null，不让前端拿到 undefined */
      const consoleApp = apps.find(app => app.appId === 'console');
      expect(consoleApp.appVersion).toBeNull();
    } finally {
      stateOverrides.delete('posecraft');
    }
  });

  it('状态层没记业务版本时回落磁盘 manifest 声明', async () => {
    const apps = await mod.listAppsOverview(superAdmin);
    const notice = apps.find(app => app.appId === 'notice');
    expect(notice.appVersion).toBe(1);
  });

  it('name/description 覆盖由状态层合并，准入策略保持代码声明', async () => {
    stateOverrides.set('posecraft', { overrides: { name: '展示名', description: '展示说明' } });
    try {
      const apps = await mod.listAppsOverview(superAdmin);
      const posecraft = apps.find(app => app.appId === 'posecraft');
      expect(posecraft.name).toBe('展示名');
      expect(posecraft.description).toBe('展示说明');
    } finally {
      stateOverrides.delete('posecraft');
    }
  });
});

/**
 * 应用生命周期接口与编排测试
 *
 * 用"捕获路由注册 + 直接调用 handler"的方式测端点（与 session-routes.test.js 同模式）：
 * 既验证每个端点的权限码 / schema 声明，又验证 handler → service → 状态层 → 审计的完整链路。
 *
 * 状态层用内存替身钉住写入结果；守卫（内置 / 后台自身 / 最后一个启用 / 依赖方）和
 * confirmAppId 收口全部走真实 service。
 *
 * @author yijiu2025
 * @since 2026-12-04
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';

/** 捕获的路由定义 */
const routes = new Map();
jest.unstable_mockModule('../../api/guard.js', () => ({
  registerGroupMetadata: () => undefined,
  registerSecureRoute: (_fastify, options) => {
    routes.set(options.name, options);
    return options;
  }
}));

/** 内存状态层 */
const lifecycleState = new Map();
let restartRequested = false;
const makeState = appId => ({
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
const clone = state => ({
  ...state,
  overrides: { ...state.overrides },
  lastOperation: state.lastOperation ? { ...state.lastOperation } : null
});
const getAppState = appId => clone(lifecycleState.get(String(appId)) || makeState(String(appId)));
const listAppStates = ids => {
  const all = new Set([...(ids || []), ...lifecycleState.keys()]);
  return [...all].map(getAppState);
};
const updateAppState = jest.fn(async (appId, patch = {}, options = {}) => {
  const current = getAppState(appId);
  if (options.expectedVersion !== undefined && options.expectedVersion !== current.version) {
    const err = new Error('VERSION_CONFLICT:版本冲突');
    err.code = 'VERSION_CONFLICT';
    throw err;
  }
  const next = clone(current);
  if (patch.status) {
    next.status = patch.status;
    next.desiredStatus = patch.status;
  }
  if (patch.overrides) next.overrides = { ...next.overrides, ...patch.overrides };
  if (patch.installedAt) next.installedAt = patch.installedAt;
  next.version = current.version + 1;
  next.pendingRestart = next.desiredStatus !== next.effectiveStatus;
  next.lastOperation = { type: options.operation, from: current.status, to: next.status, version: next.version };
  lifecycleState.set(String(appId), clone(next));
  if (next.pendingRestart) restartRequested = true;
  return clone(next);
});
jest.unstable_mockModule('../../framework/config/app-lifecycle.js', () => ({
  getAppState,
  listAppStates,
  updateAppState,
  requestRestart: jest.fn(async () => {
    restartRequested = true;
    return { marker: '/tmp/restart-requested', autoRestart: false };
  }),
  isRestartRequested: () => restartRequested,
  initializeAppLifecycleOnBoot: () => ({ synced: [], clearedRestartMarker: false }),
  mergeOverrides: (_appId, config) => config,
  AppLifecycleError: class AppLifecycleError extends Error {}
}));

/** 审计 */
const logAuditEvent = jest.fn(async () => undefined);
/*
 * 🔴 这个 mock 是**整模块替换**，缺一个具名导出，整条 import 链就当场 SyntaxError
 *    （"does not provide an export named 'xxx'"），表现为"套件加载失败、0 个用例"，
 *    看起来像源码坏了，实际只是替身没跟上。
 *
 *    清单来源：`apps.js` → `listWebMounts`（`framework/ingress/http/web-apps.js`）
 *    → 该文件 import 了 `getSession`（控制台壳的按挂载点取会话）。
 *    ⇒ 以后 apps.js 的依赖链再多吃一个 auth 具名导出，这里要同步补。
 */
jest.unstable_mockModule('../../framework/security/auth/index.js', () => ({
  logAuditEvent,
  getSession: jest.fn(async () => null),
  checkAppAccess: jest.fn(async () => ({ allowed: true })),
  // 控制台换签：本套件只测生命周期，走到这里说明用例本身跑偏了
  grantAppSession: jest.fn(async () => ({
    ok: false,
    statusCode: 500,
    body: { code: 500, message: 'mock', data: null }
  }))
}));

/** DAO 与守卫域依赖：本测试不连库 */
jest.unstable_mockModule('../../app/admin/dao/app-overview.dao.js', () => ({
  default: {
    roleCounts: async () => new Map(),
    menuCounts: async () => new Map(),
    oauthClientIds: async () => new Set()
  }
}));
jest.unstable_mockModule('../../api/guard-config.js', () => ({
  syncGuardConfigFromDb: jest.fn(async () => undefined)
}));
jest.unstable_mockModule('../../app/guard/services/app-api.service.js', () => ({
  listAppSystems: () => [],
  toggleAppNode: () => ({ ok: true }),
  updateAppNode: () => ({ ok: true }),
  countAppApis: () => ({ total: 0, enabled: 0 }),
  togglePatchOf: () => ({ ok: true })
}));
jest.unstable_mockModule('../../app/guard/services/stepup.service.js', () => ({
  createChallenge: jest.fn(),
  verifyChallenge: jest.fn()
}));
jest.unstable_mockModule('../../app/guard/services/app-switch-policy.service.js', () => ({
  getApiSwitchPolicy: () => ({ requireStepUp: true }),
  setApiSwitchPolicy: jest.fn()
}));
jest.unstable_mockModule('../../app/guard/services/authority.js', () => ({ isSuperAdmin: () => true }));

const { default: registerAppRoutes } = await import('../../api/admin/v1/apps.js');
const { registerAppConfig } = await import('../../framework/config/app-registry.js');
const { ADMIN_PERMISSIONS } = await import('../../app/admin/permission/index.js');
await registerAppRoutes({});

/** 管理员：不受限（单测里不需要真鉴权链路，静态权限码单独断言） */
const actor = {
  userId: 7,
  roles: ['superadmin'],
  permissions: { allows: ['*'], denies: [] }
};

/**
 * reply 桩
 *
 * @returns {object} 记录调用
 */
function makeReply() {
  const calls = [];
  let status = 200;
  const reply = {
    code(value) {
      status = value;
      return reply;
    },
    send(body) {
      calls.push({ kind: 'error', status, body });
      return reply;
    }
  };
  reply.result = {
    success: (message, data) => {
      calls.push({ kind: 'success', status, message, data });
      return reply;
    },
    fail: (message, data) => {
      calls.push({ kind: 'fail', status, message, data });
      return reply;
    }
  };
  reply.last = () => calls[calls.length - 1];
  return reply;
}

/**
 * 调 handler
 *
 * @param {string} name 路由名
 * @param {object} [over={}] 请求覆盖
 * @returns {Promise<object>} reply.last()
 */
async function invoke(name, over = {}) {
  const reply = makeReply();
  await routes
    .get(name)
    .handler({ state: { user: actor }, ip: '127.0.0.1', headers: {}, params: {}, body: {}, ...over }, reply);
  return reply.last();
}

beforeEach(() => {
  lifecycleState.clear();
  restartRequested = false;
  logAuditEvent.mockClear();
  updateAppState.mockClear();
  registerAppConfig({ app_id: 'demoapp', name: '演示应用', description: '', builtin: false, default_role: null });
  registerAppConfig({ app_id: 'otherapp', name: '另一个应用', description: '', builtin: false, default_role: null });
});

describe('端点注册与权限码', () => {
  it('5 类生命周期端点齐全，读 / 编辑 / 生命周期分权', () => {
    expect(routes.get('adminAppCandidates').requirePermission).toBe(ADMIN_PERMISSIONS.APP.READ);
    expect(routes.get('adminAppDetail').requirePermission).toBe(ADMIN_PERMISSIONS.APP.READ);
    expect(routes.get('adminAppStatusUpdate').requirePermission).toBe(ADMIN_PERMISSIONS.APP.LIFECYCLE);
    expect(routes.get('adminAppInstall').requirePermission).toBe(ADMIN_PERMISSIONS.APP.LIFECYCLE);
    expect(routes.get('adminAppUninstall').requirePermission).toBe(ADMIN_PERMISSIONS.APP.LIFECYCLE);
    expect(routes.get('adminAppUpdate').requirePermission).toBe(ADMIN_PERMISSIONS.APP.MANAGE);
    expect(routes.get('adminAppRestartRequest').requirePermission).toBe(ADMIN_PERMISSIONS.APP.LIFECYCLE);
  });

  it('编辑补丁只接受 name / description；卸载必须带 confirmAppId', () => {
    const patch = routes.get('adminAppUpdate').schema.body.properties.patch;
    expect(Object.keys(patch.properties)).toEqual(['name', 'description']);
    expect(patch.additionalProperties).toBe(false);
    expect(routes.get('adminAppUninstall').schema.body.required).toContain('confirmAppId');
  });

  it('清单返回 pendingRestartCount 与重启标记状态', async () => {
    const res = await invoke('adminAppList');
    expect(res.kind).toBe('success');
    expect(res.data).toMatchObject({ pendingRestartCount: 0, restartRequested: false });
    expect(res.data.apps.every(app => 'actions' in app && 'status' in app)).toBe(true);
  });
});

describe('启停与版本冲突', () => {
  it('停用写 disabled / pendingRestart，并写审计', async () => {
    const res = await invoke('adminAppStatusUpdate', {
      params: { appId: 'demoapp' },
      body: { status: 'disabled', reason: '演练' }
    });
    expect(res.kind).toBe('success');
    expect(res.data.state.status).toBe('disabled');
    expect(res.data.state.pendingRestart).toBe(true);
    expect(logAuditEvent).toHaveBeenCalledTimes(1);
    expect(logAuditEvent.mock.calls[0][0]).toMatchObject({
      type: 'APP_DISABLED',
      appId: 'demoapp',
      details: { from: 'enabled', to: 'disabled', reason: '演练' }
    });
    expect(restartRequested).toBe(true);
  });

  it('expectedVersion 过期返回 409，不写审计', async () => {
    const res = await invoke('adminAppStatusUpdate', {
      params: { appId: 'demoapp' },
      body: { status: 'disabled', expectedVersion: 9 }
    });
    expect(res.status).toBe(409);
    expect(res.body.message).toContain('版本');
    expect(logAuditEvent).not.toHaveBeenCalled();
  });

  it('内置应用禁止停用（BUILTIN_PROTECTED）', async () => {
    const res = await invoke('adminAppStatusUpdate', {
      params: { appId: 'notice' },
      body: { status: 'disabled' }
    });
    expect(res.status).toBe(403);
    expect(res.body.message).toContain('内置');
    expect(lifecycleState.get('notice')).toBeUndefined();
  });

  it('管理后台自身禁止停用', async () => {
    registerAppConfig({ app_id: 'admin', name: '管理后台', builtin: false, default_role: null });
    const res = await invoke('adminAppStatusUpdate', {
      params: { appId: 'admin' },
      body: { status: 'disabled' }
    });
    expect(res.status).toBe(403);
  });

  it('最后一个启用中的应用禁止停用', async () => {
    /* 只有 demoapp：内置 manifest 都默认 enabled，先把它们全部置为 disabled */
    for (const id of ['admin', 'firewall', 'guard', 'notice', 'oauth21', 'user', 'otherapp']) {
      lifecycleState.set(id, {
        ...makeState(id),
        status: 'disabled',
        desiredStatus: 'disabled',
        effectiveStatus: 'disabled'
      });
    }
    const res = await invoke('adminAppStatusUpdate', {
      params: { appId: 'demoapp' },
      body: { status: 'disabled' }
    });
    expect(res.status).toBe(409);
    expect(res.body.message).toContain('至少一个');
  });
});

describe('安装 / 卸载 / 编辑', () => {
  it('卸载要求 confirmAppId 完全匹配，不匹配直接 400', async () => {
    const res = await invoke('adminAppUninstall', {
      params: { appId: 'demoapp' },
      body: { confirmAppId: 'demoap' }
    });
    expect(res.status).toBe(400);
    expect(lifecycleState.get('demoapp')).toBeUndefined();
    expect(logAuditEvent).not.toHaveBeenCalled();
  });

  it('卸载成功写 uninstalled 并审计，随后可重新安装', async () => {
    const off = await invoke('adminAppUninstall', {
      params: { appId: 'demoapp' },
      body: { confirmAppId: 'demoapp', reason: '下线' }
    });
    expect(off.kind).toBe('success');
    expect(off.data.state.status).toBe('uninstalled');
    expect(logAuditEvent.mock.calls[0][0].type).toBe('APP_UNINSTALLED');

    const on = await invoke('adminAppInstall', { params: { appId: 'demoapp' }, body: {} });
    expect(on.kind).toBe('success');
    expect(on.data.state.status).toBe('enabled');
    expect(logAuditEvent).toHaveBeenCalledTimes(2);
    expect(logAuditEvent.mock.calls[1][0].type).toBe('APP_INSTALLED');
  });

  it('已卸载应用出现在候选清单，且编辑被拒', async () => {
    lifecycleState.set('demoapp', { ...makeState('demoapp'), status: 'uninstalled', desiredStatus: 'uninstalled' });
    lifecycleState.set('notice', { ...makeState('notice'), status: 'uninstalled', desiredStatus: 'uninstalled' });
    const candidates = await invoke('adminAppCandidates');
    expect(candidates.data.apps.map(app => app.appId)).toContain('notice');
    const list = await invoke('adminAppList');
    expect(list.data.apps.map(app => app.appId)).not.toContain('demoapp');

    const edit = await invoke('adminAppUpdate', {
      params: { appId: 'demoapp' },
      body: { patch: { name: '新名字' } }
    });
    expect(edit.status).toBe(403);
  });

  it('运行时拒绝 access / defaultRole / appId 绕过 schema 写入', async () => {
    for (const patch of [{ access: {} }, { defaultRole: 'x' }, { appId: 'other' }, { name: 'A', access: {} }]) {
      const res = await invoke('adminAppUpdate', { params: { appId: 'demoapp' }, body: { patch } });
      expect(res.status).toBe(400);
    }
    expect(lifecycleState.get('demoapp')).toBeUndefined();
  });

  it('编辑只写 overrides，保留 name 之外的字段', async () => {
    const res = await invoke('adminAppUpdate', {
      params: { appId: 'demoapp' },
      body: { patch: { name: '新演示' } }
    });
    expect(res.kind).toBe('success');
    expect(res.data.state.overrides.name).toBe('新演示');
    expect(logAuditEvent.mock.calls[0][0].type).toBe('APP_UPDATED');
  });
});

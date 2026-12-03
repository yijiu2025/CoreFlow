/**
 * 防火墙 API 权限 403 真实请求集成测试
 *
 * 为什么需要这一层：审查发现现有权限测试几乎都是静态断言（读源码块、比权限码常量），
 * 它们能证明"声明写了 WRITE"，却证明不了"真实 HTTP 请求真的被 403 拦下"。
 * 这里驱动**真实**链路：Fastify → onRequest 注入登录态 → registerSecureRoute 生成的
 * 三级级联 guard → 真实路由 handler；用 app.inject 发真实请求，断言状态码。
 *
 * 只替换三处外部依赖，且都不碰鉴权判据本身：
 *   1. guard-config DAO —— 注册路由只改内存配置树，测试不写 DB；
 *   2. 配置读取 / 持久化 —— 内存配置，PATCH 不污染 data/firewall_config.json；
 *   3. 审计写入 —— 只记录调用，不写审计表。
 * guard 的 checkPermission / 通配 / deny 优先全部走真实实现。
 *
 * @author yijiu2025
 * @since 2026-12-02
 */
import { describe, test, expect, jest, beforeAll, afterAll } from '@jest/globals';
import Fastify from 'fastify';

// ── Mock 1：guard 配置持久化。路由注册只应写内存配置树 ──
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

// ── Mock 2a：配置读取。给 isUserManuallyBlocked 与 settings handler 一个稳定内存源 ──
const memSettings = {
  defense: {
    manualBlacklistUsers: [],
    manualBlacklistIps: [],
    manualWhitelistIps: []
  }
};
jest.unstable_mockModule('../../framework/ingress/firewall/interface/config-access.js', () => ({
  readSecuritySettings: () => memSettings,
  registerSettingsReader: () => {},
  hasSettingsReader: () => true
}));

// ── Mock 2b：持久化写改内存，避免 PATCH 200 场景污染真实 data 目录 ──
// spread requireActual 保留完整导出面：窄 mock 会让别的 import 点炸加载。
jest.unstable_mockModule('../../framework/ingress/firewall/config/persisted.js', async () => {
  const actual = await jest.requireActual('../../framework/ingress/firewall/config/persisted.js');
  return {
    ...actual,
    getServerNode: () => ({ ...actual.DEFAULT_SERVER_NODE }),
    updatePersistedSettings: patch => ({ value: { ...memSettings, ...patch }, misplaced: [] }),
    updateServerNodeMetadata: patch => ({ ...actual.DEFAULT_SERVER_NODE, ...patch })
  };
});

// ── Mock 3：审计写入。🔴 钉具体文件而非门面（auth/index.js 有 141 个导出，
// 门面 re-export 会读到这里的活绑定；mock 门面本身不生效，且 requireActual 展开
// 会在其依赖图含异步 mock 时炸加载）。显式给出该文件全部 7 个导出，避免窄桩。 ──
const auditCalls = [];
jest.unstable_mockModule('../../framework/security/auth/audit/audit-logger.js', () => {
  const noop = async () => {};
  return {
    logAuditEvent: jest.fn(async event => {
      auditCalls.push(event);
    }),
    getAuditLogs: jest.fn(async () => []),
    logLogin: noop,
    logLogout: noop,
    logKick: noop,
    logPasswordChange: noop,
    logRegister: noop
  };
});

const { setRegistrationContext } = await import('../../api/guard.js');
const { registerSystemMetadata } = await import('../../api/guard-config.js');
const registerConsoleFirewallRoutes = (await import('../../api/admin/v1/firewall.js')).default;
const globalsLoader = (await import('../../framework/lifecycle/loader/registry/00-globals.js')).default;
const { ADMIN_PERMISSIONS } = await import('../../app/admin/permission/index.js');

const { READ, WRITE, WALL, ALL } = ADMIN_PERMISSIONS.FIREWALL;
const SYS = 'fw-perm-403-e2e';
const SETTINGS = '/v1/firewall/settings';
const PANEL = '/v1/firewall/panel';
const NODE = '/v1/firewall/node';

/**
 * 构造认证态。形状对齐 plugin.js / bearer-auth.js 的装配契约：
 * sub 是对外 UUID（checkNodeIdentity 要求非空），userId 是数字主键。
 */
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

let app;

beforeAll(async () => {
  app = Fastify({ logger: false });
  app.decorateRequest('state', null);

  // 模拟认证插件：onRequest 里按请求头注入 state.user。不带头 = 未登录。
  // guard 的 preHandler 在路由匹配后执行，能读到这里写入的 user。
  app.addHook('onRequest', async request => {
    const raw = request.headers['x-test-user'];
    if (!raw) return;
    request.state = { ...(request.state || {}), user: JSON.parse(raw) };
  });

  await app.register(globalsLoader); // reply.result.success / forbidden / unauth

  setRegistrationContext(SYS);
  registerSystemMetadata(SYS, { name: '防火墙权限集成测试', prefix: '' });
  // 直接调用注册函数（与生产 loader 一致），路由挂在 app 根作用域，钩子必定生效
  await registerConsoleFirewallRoutes(app);
  await app.ready();
});

afterAll(async () => {
  if (app) await app.close();
});

/** 发一个真实请求。auth=false 表示不注入登录态 */
function send(method, url, { allows = [], denies = [], body, auth = true } = {}) {
  const headers = {};
  if (auth) headers['x-test-user'] = JSON.stringify(makeUser(allows, denies));
  return app.inject({ method, url, headers, payload: body });
}

describe('防火墙 API 权限：真实请求 403 行为', () => {
  test('未登录访问读接口 → 401（不是 403）', async () => {
    const res = await send('GET', SETTINGS, { auth: false });
    expect(res.statusCode).toBe(401);
    expect(res.json().message).toContain('登录');
  });

  test('登录但无防火墙权限：读接口 403，且提示点名所需权限码', async () => {
    const res = await send('GET', SETTINGS, { allows: ['user:profile:read'] });
    expect(res.statusCode).toBe(403);
    expect(res.json().message).toContain(READ);
  });

  test('登录但无防火墙权限：写接口 403', async () => {
    const res = await send('PATCH', SETTINGS, { allows: ['user:profile:read'], body: {} });
    expect(res.statusCode).toBe(403);
    expect(res.json().message).toContain(WRITE);
  });

  test('仅 READ：可读 settings，不可写 settings', async () => {
    expect((await send('GET', SETTINGS, { allows: [READ] })).statusCode).toBe(200);
    const write = await send('PATCH', SETTINGS, { allows: [READ], body: {} });
    expect(write.statusCode).toBe(403);
    expect(write.json().message).toContain(WRITE);
  });

  test('仅 WALL：能读 any(READ/WALL) 的 node，不能读 settings、更不能写', async () => {
    expect((await send('GET', NODE, { allows: [WALL] })).statusCode).toBe(200);
    expect((await send('GET', SETTINGS, { allows: [WALL] })).statusCode).toBe(403);
    expect((await send('PATCH', SETTINGS, { allows: [WALL], body: {} })).statusCode).toBe(403);
  });

  test('仅 WRITE：可写 settings，但读写权限互不隐含（读仍 403）', async () => {
    const before = auditCalls.length;
    const write = await send('PATCH', SETTINGS, { allows: [WRITE], body: {} });
    expect(write.statusCode).toBe(200);
    expect(auditCalls.length).toBe(before + 1);
    expect(auditCalls.at(-1).type).toBe('FIREWALL_SETTINGS_UPDATE');
    expect((await send('GET', SETTINGS, { allows: [WRITE] })).statusCode).toBe(403);
  });

  test('面板配置独立低权限：WALL 可读、READ 可读、无权限 403', async () => {
    expect((await send('GET', PANEL, { auth: false })).statusCode).toBe(401);
    expect((await send('GET', PANEL, { allows: ['user:profile:read'] })).statusCode).toBe(403);
    // 大屏只持 WALL 时不能读完整 settings，但必须能读自己要渲染的面板开关
    expect((await send('GET', SETTINGS, { allows: [WALL] })).statusCode).toBe(403);
    const wallRes = await send('GET', PANEL, { allows: [WALL] });
    expect(wallRes.statusCode).toBe(200);
    expect(typeof wallRes.json().data.showTrajectory).toBe('boolean');
    expect((await send('GET', PANEL, { allows: [READ] })).statusCode).toBe(200);
    // 写权限不隐含面板读权限（与 settings 口径一致）
    expect((await send('GET', PANEL, { allows: [WRITE] })).statusCode).toBe(403);
  });

  test('PATCH 面板键进审计：showTrajectory 变更出现在 changedKeys', async () => {
    const before = auditCalls.length;
    const write = await send('PATCH', SETTINGS, { allows: [WRITE], body: { showTrajectory: false } });
    expect(write.statusCode).toBe(200);
    expect(auditCalls.length).toBe(before + 1);
    expect(auditCalls.at(-1).type).toBe('FIREWALL_SETTINGS_UPDATE');
    expect(auditCalls.at(-1).details.changedKeys).toContain('showTrajectory');
    expect(write.json().data.changedKeys).toContain('showTrajectory');
  });

  test('PATCH 审计记变更前后值：普通值留痕、Webhook URL 脱敏', async () => {
    const write = await send('PATCH', SETTINGS, {
      allows: [WRITE],
      body: { defense: { alert: { enabled: true, webhookUrl: 'https://hooks.example.com/secret-token' } } }
    });
    expect(write.statusCode).toBe(200);
    const details = auditCalls.at(-1).details;
    expect(details.changedKeys).toContain('alert');
    expect(details.changes.alert.after.enabled).toBe(true);
    expect(details.changes.alert.after.webhookUrl).toBe('[REDACTED]');
    // 凭据绝不能进审计表（DB + Redis 环形缓冲双写）
    expect(JSON.stringify(details)).not.toContain('secret-token');
  });

  test('通配 admin:firewall:* / admin:* 可读写，user:* 不越域', async () => {
    expect((await send('GET', SETTINGS, { allows: [ALL] })).statusCode).toBe(200);
    expect((await send('PATCH', SETTINGS, { allows: [ALL], body: {} })).statusCode).toBe(200);
    expect((await send('PATCH', SETTINGS, { allows: ['admin:*'], body: {} })).statusCode).toBe(200);
    expect((await send('PATCH', SETTINGS, { allows: ['user:*'], body: {} })).statusCode).toBe(403);
  });

  test('deny 压过 allows：显式拒绝 WRITE 时即使 allows 含 WRITE 仍 403', async () => {
    const res = await send('PATCH', SETTINGS, { allows: [WRITE], denies: [WRITE], body: {} });
    expect(res.statusCode).toBe(403);
  });

  test('deny 压过通配：denies 钉住 write 时 admin:* 也进不来', async () => {
    const res = await send('PATCH', SETTINGS, { allows: ['admin:*'], denies: [WRITE], body: {} });
    expect(res.statusCode).toBe(403);
  });
});

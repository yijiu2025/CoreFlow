/**
 * 守卫成功日志：被拒请求不得记"安全校验通过"
 *
 * createGuard 的 1/2 级校验后都有 `if (reply.sent) return;`，3 级（API 级）曾漏掉，
 * 于是 API 级返回 403 后仍执行末尾的 `log.info('🛡️ [Guard] 安全校验通过')`。
 * 请求确实被拒，不影响鉴权，但监控/排障会被这条日志误导。
 *
 * 这里直接驱动真实 `createGuard`（不是 applyGuardLogic 副本），spy 真实 logger 的 info：
 * 先证明"被拒时确实记了成功日志"（红灯），修复后同一断言应转为不记（绿灯）。
 * 对照组保证不是"把所有成功日志都关掉"的假绿。
 *
 * @author yijiu2025
 * @since 2026-12-02
 */
import { describe, test, expect, jest, beforeAll } from '@jest/globals';

// spy logger。🔴 用同步工厂 + 显式全量导出：log 模块 `export * from 'wb-logkit'`，
// 在 async 工厂里 requireActual 会报 "require() cannot be used to load ES Module"。
// 依赖图里实际用到 createLogger / log / logStdout / configureLog / setLogContextProvider。
const infoCalls = [];
jest.unstable_mockModule('../framework/support/log/index.js', () => {
  const noop = () => {};
  const logger = {
    info: (...args) => infoCalls.push(args),
    warn: noop,
    error: noop,
    debug: noop,
    fatal: noop,
    config: noop,
    always: { info: (...args) => infoCalls.push(args), warn: noop, error: noop },
    dev: { info: noop, warn: noop, error: noop },
    prod: { info: noop, warn: noop, error: noop },
    file: { info: noop, warn: noop, error: noop }
  };
  return {
    createLogger: jest.fn(() => logger),
    log: logger,
    logStdout: noop,
    configureLog: noop,
    setLogContextProvider: noop,
    initLogErrorTraps: noop,
    default: logger
  };
});

const { createGuard, setRegistrationContext } = await import('../api/guard.js');
const { registerSystemMetadata, registerGroupMetadata, registerApiMetadata } = await import('../api/guard-config.js');

const SYS = 'guard-log-e2e';
const API = 'api-perm-denied';

function makeReply() {
  const reply = { sent: false, statusCode: 200, body: null, calls: [] };
  const record = name => msg => {
    reply.calls.push({ name, msg });
    reply.sent = true;
    reply.statusCode = name === 'unauth' ? 401 : name === 'forbidden' ? 403 : 200;
    return reply;
  };
  reply.result = {
    success: record('success'),
    unauth: record('unauth'),
    forbidden: record('forbidden'),
    badRequest: record('badRequest')
  };
  reply.code = c => {
    reply.statusCode = c;
    return reply;
  };
  reply.send = b => {
    reply.sent = true;
    reply.body = b;
    return reply;
  };
  return reply;
}

function makeRequest(allows = []) {
  return {
    ip: '127.0.0.1',
    state: {
      user: {
        sub: 'uid-uuid-string',
        userId: 7,
        appId: 'admin',
        roles: [],
        permissions: { allows, denies: [] }
      }
    },
    routeOptions: { config: {} }
  };
}

const successLogs = () => infoCalls.filter(args => String(args[0]).includes('安全校验通过'));

beforeAll(() => {
  setRegistrationContext(SYS);
  registerSystemMetadata(SYS, { name: '守卫日志测试', prefix: '' });
  registerGroupMetadata({ name: 'g' });
  // 只给 API 级挂权限闸：1/2 级必须放行，才能单独验证 3 级拒绝后的日志行为
  registerApiMetadata(SYS, 'g', API, { requirePermission: 'probe:read', requireLogin: true });
});

describe('守卫成功日志：3 级拒绝后不得记通过', () => {
  test('对照组：权限足够时确实记"安全校验通过"', async () => {
    infoCalls.length = 0;
    const reply = makeReply();
    await createGuard(SYS, 'g', API)(makeRequest(['probe:read']), reply);
    expect(reply.sent).toBe(false);
    expect(successLogs()).toHaveLength(1);
  });

  test('API 级 403 后不得记"安全校验通过"', async () => {
    infoCalls.length = 0;
    const reply = makeReply();
    await createGuard(SYS, 'g', API)(makeRequest([]), reply);
    expect(reply.statusCode).toBe(403);
    expect(reply.calls[0].name).toBe('forbidden');
    // 🔴 修复前这里会拿到 1 条"安全校验通过" —— 证明测试真的踩在被修的支路上
    expect(successLogs()).toHaveLength(0);
  });
});

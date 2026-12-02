/**
 * 防火墙 CLI 审计与参数解析回归测试
 *
 * 两个真实缺陷的护栏：
 *   1. `args()` 原用 process.argv.slice(3)，拿到的是子命令名（unblock/ban…）
 *      而不是参数值 —— CLI 解封/拉黑实际把子命令名当成 IP 写进名单。
 *   2. `unblock` / `clear` 是高危写操作，却没调用 logAuditEvent —— 审计表漏记。
 *
 * 直接加载真身 CLI 插件，只 mock 它的依赖（含审计落库出口），
 * 断言真身确实按正确参数调用了正确接口、并留下审计。
 *
 * @author yijiu2025
 * @since 2026-12-02
 */
import { describe, test, expect, jest, beforeEach } from '@jest/globals';

const auditCalls = [];
let activeBlocks = [];
const removed = [];
let cleared = false;
const applyCalls = [];

jest.unstable_mockModule('../../framework/support/cli/index.js', () => ({
  printTable: jest.fn(),
  printInfo: jest.fn(),
  printError: jest.fn(),
  printWarning: jest.fn(),
  printSuccess: jest.fn(),
  printLine: jest.fn(),
  printKeyValue: jest.fn(),
  createRl: () => ({}),
  ask: async () => 'y',
  closeRl: jest.fn()
}));

jest.unstable_mockModule('../../framework/support/log/index.js', () => ({
  logStdout: jest.fn(),
  createLogger: () => ({ warn: jest.fn(), info: jest.fn(), error: jest.fn() })
}));

jest.unstable_mockModule('../../framework/ingress/firewall/block-manager.js', () => ({
  getActiveBlocks: async () => activeBlocks,
  removeBlock: async ip => removed.push({ kind: 'ip', value: ip }),
  removeBlockFp: async fp => removed.push({ kind: 'fingerprint', value: fp }),
  removeBlockDevice: async dev => removed.push({ kind: 'device', value: dev })
}));

jest.unstable_mockModule('../../framework/ingress/firewall/telemetry/store.js', () => ({
  getSummaryAggregated: async () => ({}),
  clearAll: async () => {
    cleared = true;
  }
}));

jest.unstable_mockModule('../../app/firewall/dao/dao.js', () => ({
  readSecuritySettings: () => ({ defense: { manualBlacklistIps: [], manualWhitelistIps: [] } }),
  updatePersistedSettings: jest.fn(),
  applyListChange: (defense, list, op, values) => {
    applyCalls.push({ list, op, values });
    return { applied: values, defense, invalid: [], total: values.length };
  }
}));

jest.unstable_mockModule('../../app/firewall/dao/firewall-audit.dao.js', () => ({
  listFirewallAudit: async () => []
}));

jest.unstable_mockModule('../../framework/security/auth/index.js', () => ({
  logAuditEvent: async event => {
    auditCalls.push(event);
  }
}));

const cli = (await import('../../app/firewall/cli/index.js')).default;

const ORIGINAL_ARGV = process.argv;
function setArgv(...params) {
  process.argv = ['node', 'scripts/cli.js', 'firewall', ...params];
}

beforeEach(() => {
  auditCalls.length = 0;
  activeBlocks = [];
  removed.length = 0;
  cleared = false;
  applyCalls.length = 0;
  process.argv = ORIGINAL_ARGV;
});

describe('防火墙 CLI 参数与审计', () => {
  test('unblock 用真实 IP 解封，并记 FIREWALL_LIST_CHANGE', async () => {
    const ip = '198.51.100.77';
    activeBlocks = [{ ip, kind: 'ip' }];
    setArgv('unblock', ip);

    await cli.subcommands.unblock.handler();

    expect(removed).toEqual([{ kind: 'ip', value: ip }]);
    expect(auditCalls).toHaveLength(1);
    expect(auditCalls[0].type).toBe('FIREWALL_LIST_CHANGE');
    expect(auditCalls[0].details).toMatchObject({
      list: 'blocked',
      op: 'remove',
      kind: 'ip',
      count: 1,
      values: [ip]
    });
  });

  test('clear 清空遥测并记 FIREWALL_TELEMETRY_CLEAR', async () => {
    setArgv('clear');

    await cli.subcommands.clear.handler();

    expect(cleared).toBe(true);
    expect(auditCalls).toHaveLength(1);
    expect(auditCalls[0].type).toBe('FIREWALL_TELEMETRY_CLEAR');
  });

  test('ban 用真实 IP 参数，不再把子命令名写进名单', async () => {
    const ip = '198.51.100.88';
    setArgv('ban', ip);

    await cli.subcommands.ban.handler();

    expect(applyCalls).toEqual([{ list: 'blackIps', op: 'add', values: [ip] }]);
    expect(auditCalls[0].details).toMatchObject({ list: 'blackIps', op: 'add', values: [ip] });
  });
});

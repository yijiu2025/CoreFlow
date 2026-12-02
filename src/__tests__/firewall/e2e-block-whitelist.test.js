/**
 * 防火墙端到端链路测试：封禁 → 解封 → 手动白名单
 *
 * 为什么需要这一层：审查发现的 P0（手动白名单只在配置层、执行层零命中）
 * 正是单元/契约测试看不见的 —— 每个函数单独都对，串起来才暴露。
 * 这里注册**真实** `firewallCorePlugin`（真实 onRequest 钩子 + 真实 pipeline +
 * 真实 block-manager + 真实内存降级 Redis），只替换配置来源，用 `app.inject`
 * 发真实请求，断言四段链路的 HTTP 结果。
 *
 * 对照组贯穿全程：每段先确认前一段确实拦/放，避免"本来就如此"的假绿。
 *
 * @author yijiu2025
 * @since 2026-12-02
 */
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { describe, test, expect, jest, beforeAll, afterAll, beforeEach } from '@jest/globals';
import Fastify from 'fastify';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fw-e2e-'));
process.env.FW_TRAFFIC_STATS_FILE = path.join(tmpDir, 'traffic_stats.json');

const { DEFAULT_SECURITY_SETTINGS } = await import('../../framework/ingress/firewall/config/defaults.js');

const settings = {
  ...DEFAULT_SECURITY_SETTINGS,
  defense: {
    ...DEFAULT_SECURITY_SETTINGS.defense,
    enableFirewall: true,
    enableGlobalBlock: true,
    // 关掉会产生挑战/自动封禁的检测器，让断言只反映"封禁闸门"本身
    enableChallenge: false,
    enableRateLimit: false,
    enableEndpointRateLimit: false,
    enableAutoBlacklist: false,
    enableBotChallenge: false,
    enableBruteForce: false,
    enableGeoFilter: false,
    enableConnLimit: false,
    manualWhitelistIps: [],
    manualBlacklistIps: []
  }
};

jest.unstable_mockModule('../../framework/ingress/firewall/interface/config-access.js', () => ({
  readSecuritySettings: () => settings,
  registerSettingsReader: () => {},
  hasSettingsReader: () => true
}));

const { firewallCorePlugin } = await import('../../framework/ingress/firewall/bootstrap.js');
const { setBlock, removeBlock } = await import('../../framework/ingress/firewall/block-manager.js');
const { resetMemoryState } = await import('../../framework/ingress/firewall/util/redis.js');

const IP = '203.0.113.77';
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

let app;

beforeAll(async () => {
  app = Fastify({ logger: false });
  app.get('/api/e2e/probe', async () => ({ ok: true }));
  await app.register(firewallCorePlugin);
  await app.ready();
});

afterAll(async () => {
  if (app) await app.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

beforeEach(async () => {
  await resetMemoryState();
  settings.defense.manualWhitelistIps = [];
  settings.defense.manualBlacklistIps = [];
});

/** 发一次真实请求，返回 HTTP 状态码 */
async function probe(ip = IP) {
  const res = await app.inject({
    method: 'GET',
    url: '/api/e2e/probe',
    remoteAddress: ip,
    headers: { 'user-agent': UA }
  });
  return res.statusCode;
}

describe('防火墙端到端：封禁 / 解封 / 手动白名单', () => {
  test('未封禁时请求放行（对照组）', async () => {
    expect(await probe()).toBe(200);
  });

  test('Redis 命中封禁 → 请求被拦；解封后放行', async () => {
    expect(await probe()).toBe(200); // 对照组

    await setBlock(IP, { status: 'BLOCKED', source: 'manual', permanent: true });
    expect(await probe()).toBe(429); // BLOCKED = 临时封禁（429），SCANNER 才是 403

    expect(await removeBlock(IP)).toBe(true);
    expect(await probe()).toBe(200);
  });

  test('P0：手动白名单存在时，即使 Redis 命中封禁也放行', async () => {
    await setBlock(IP, { status: 'BLOCKED', source: 'manual', permanent: true });
    expect(await probe()).toBe(429); // 对照组：加白名单前确实被拦

    settings.defense.manualWhitelistIps = [IP];
    expect(await probe()).toBe(200);
  });

  test('手动黑名单恒检查（无 Redis 封禁）→ 403', async () => {
    expect(await probe()).toBe(200); // 对照组

    settings.defense.manualBlacklistIps = [IP];
    expect(await probe()).toBe(403);
  });

  test('白名单优先于黑名单与 Redis 封禁', async () => {
    await setBlock(IP, { status: 'BLOCKED', source: 'manual', permanent: true });
    settings.defense.manualBlacklistIps = [IP];
    expect(await probe()).toBe(429); // 对照组

    settings.defense.manualWhitelistIps = [IP];
    expect(await probe()).toBe(200);
  });

  test('白名单按精确 IP 匹配，不误放行其它 IP', async () => {
    const other = '203.0.113.78';
    settings.defense.manualWhitelistIps = [other];
    await setBlock(IP, { status: 'BLOCKED', source: 'manual', permanent: true });
    expect(await probe(IP)).toBe(429);
    expect(await probe(other)).toBe(200);
  });
});

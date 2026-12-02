/**
 * 手动白名单执行点回归测试（P0 · 2026-12-02 审查发现）
 *
 * 缺陷背景：`manualWhitelistIps` 此前只在配置层定义，防护核心从不读它 ——
 * 面板「移入白名单」返回成功，但该 IP 被 Redis 封禁时照样被拦。
 * 本测试直接加载真身 `checkGlobalBlock`，用真实内存 Redis 写入封禁态，
 * 只把配置来源替换成可写副本（与 bot-detector.test.js 同一手法），
 * 断言「手动白名单存在时即使 Redis 命中封禁也放行」。
 *
 * 每组都先测对照组（不加白名单时被拦），避免「本来就放行」的假绿。
 *
 * @author yijiu2025
 * @since 2026-12-02
 */
import { describe, test, expect, jest, beforeEach } from '@jest/globals';

const { DEFAULT_SECURITY_SETTINGS } = await import('../../framework/ingress/firewall/config/defaults.js');

const settings = {
  ...DEFAULT_SECURITY_SETTINGS,
  defense: {
    ...DEFAULT_SECURITY_SETTINGS.defense,
    manualWhitelistIps: [],
    manualBlacklistIps: []
  }
};

// 只替换配置来源，不替换被测逻辑（真身经 util/shared.js → config-access.js 读配置）
jest.unstable_mockModule('../../framework/ingress/firewall/interface/config-access.js', () => ({
  readSecuritySettings: () => settings,
  registerSettingsReader: () => {},
  hasSettingsReader: () => true
}));

const { checkGlobalBlock, setBlock } = await import('../../framework/ingress/firewall/block-manager.js');
const { resetMemoryState } = await import('../../framework/ingress/firewall/util/redis.js');

const IP = '203.0.113.99';

/** 调用封禁检查，把抛出的封禁错误当返回值（不抛则 null） */
async function blocked(ip) {
  try {
    await checkGlobalBlock(ip);
    return null;
  } catch (err) {
    return err;
  }
}

beforeEach(async () => {
  await resetMemoryState();
  settings.defense.manualWhitelistIps = [];
  settings.defense.manualBlacklistIps = [];
});

describe('手动白名单执行点', () => {
  test('Redis 命中封禁且 IP 在手动白名单 → 放行', async () => {
    await setBlock(IP, { status: 'BLOCKED', permanent: true });

    // 对照组：不加白名单时确实被 Redis 封禁拦住
    expect(await blocked(IP)).not.toBeNull();

    settings.defense.manualWhitelistIps = [IP];
    expect(await blocked(IP)).toBeNull();
  });

  test('手动白名单优先于手动黑名单 → 放行', async () => {
    settings.defense.manualBlacklistIps = [IP];
    expect(await blocked(IP)).not.toBeNull();

    settings.defense.manualWhitelistIps = [IP];
    expect(await blocked(IP)).toBeNull();
  });

  test('手动黑名单恒检查（无 Redis 封禁）→ 403 永久封禁', async () => {
    settings.defense.manualBlacklistIps = [IP];
    const err = await blocked(IP);
    expect(err).not.toBeNull();
    expect(err.statusCode).toBe(403);
    expect(err.headers?.['Retry-After']).toBeTruthy();
  });

  test('手动白名单按精确 IP 匹配，不误放行相似 IP', async () => {
    const other = '203.0.113.100';
    settings.defense.manualWhitelistIps = [other];
    await setBlock(IP, { status: 'BLOCKED', permanent: true });
    expect(await blocked(IP)).not.toBeNull();
    expect(await blocked(other)).toBeNull();
  });
});

/**
 * 防火墙内存增长压力测试
 *
 * 把此前分散修复的三处上限串成一组真身压力验证：
 *   1. 告警冷却表 alertCooldown（ALERT_COOLDOWN_MAX=5000）—— 6000 个不同目标后仍有界；
 *   2. 限流器缓存 limiterCache（MAX_LIMITERS=32）—— 100 个不同 keyPrefix 不无限建 store；
 *   3. 遥测三表（见 telemetry-bounds.test.js）—— 持续 10000 事件仍稳定在上限内。
 *
 * 外加一个真实缺陷回归：冷却表满时，对**已存在**的 key 重复告警不该淘汰别人的记录
 * （原实现只判 size >= MAX，不判 key 是否已存在，会误删最早插入的无关 IP）。
 *
 * 只替换配置来源与旁路依赖，被测模块都是真身。
 *
 * @author yijiu2025
 * @since 2026-12-03
 */
import { describe, test, expect, jest } from '@jest/globals';

const { DEFAULT_SECURITY_SETTINGS } = await import('../../framework/ingress/firewall/config/defaults.js');

const cfg = {
  defense: {
    ...DEFAULT_SECURITY_SETTINGS.defense,
    enableEndpointRateLimit: true,
    alert: {
      enabled: true,
      email: '',
      recipients: [],
      webhookUrl: '',
      allowPrivateWebhook: false,
      cooldownMs: 0 // 让每次 sendAlert 都走到 rememberCooldown
    }
  }
};

jest.unstable_mockModule('../../framework/ingress/firewall/util/shared.js', () => ({
  getConfig: () => cfg,
  ipRequestTimestamps: new Map()
}));
jest.unstable_mockModule('../../framework/ingress/firewall/telemetry-sink.js', () => ({
  recordFirewallEvent: jest.fn()
}));
jest.unstable_mockModule('../../framework/ingress/firewall/block-manager.js', () => ({
  setBlock: jest.fn(async () => {})
}));

const { sendAlert, __test__cooldownState } = await import('../../framework/ingress/firewall/engine/auto-responder.js');
const { checkRateLimit } = await import('../../framework/ingress/firewall/engine/detectors/rate-limiter.js');

describe('告警冷却表压力（上限 5000）', () => {
  test('6000 个不同目标后冷却表不超过 5000 条', async () => {
    for (let i = 0; i < 6000; i++) {
      const ip = `198.51.${(i >> 8) & 255}.${i & 255}`;
      await sendAlert(ip, 'SCAN', {});
    }
    expect(__test__cooldownState().size).toBeLessThanOrEqual(5000);
  });

  test('重复告警已存在的 key 不得误淘汰其它 IP 的冷却记录', async () => {
    // 自给自足填满：即使单独跑本用例也不依赖前序测试
    let fill = 0;
    while (__test__cooldownState().size < 5000) {
      await sendAlert(`fill-${fill++}`, 'OTHER', {});
    }
    const before = __test__cooldownState();
    const oldest = before.keys[0];
    const newest = before.keys[before.keys.length - 1];

    // 对最新插入的 key 再告警：原实现会从最早开始删，误伤 oldest。
    // 🔴 必须从完整 cooldownKey（形如 "ip|TYPE"）拆出原始 ip/type，
    //    否则 sendAlert(newest, 'OTHER') 会拼出 "ip|TYPE|OTHER" 这个全新 key，
    //    反而真的触发淘汰，测试就测不到「已存在 key 续期」这条分支了。
    const sep = newest.lastIndexOf('|');
    const newestIp = newest.slice(0, sep);
    const newestType = newest.slice(sep + 1);
    await sendAlert(newestIp, newestType, {});
    const after = __test__cooldownState();

    expect(after.size).toBeLessThanOrEqual(5000);
    // 🔴 修复前这里失败：oldest 被无端淘汰
    expect(after.keys).toContain(oldest);
  });
});

describe('限流器缓存压力（上限 32）', () => {
  test('100 个不同 keyPrefix 下 createRateLimit 调用次数不无限增长', async () => {
    const capture = [];
    const req = {
      ip: '203.0.113.9',
      server: {
        createRateLimit: opts => {
          capture.push(opts);
          return async () => ({ isAllowed: false, isExceeded: false });
        }
      }
    };
    for (let i = 0; i < 100; i++) {
      await checkRateLimit(req, { keyPrefix: `PRESSURE-${i}`, limit: 5 });
    }
    expect(capture.length).toBeLessThanOrEqual(32);
  });
});

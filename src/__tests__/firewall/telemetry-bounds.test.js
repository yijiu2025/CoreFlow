/**
 * 遥测内存上限回归测试
 *
 * regionStats 的 key 是 `<地区>-<城市>`，历史上没有上限 —— 伪造地域/代理
 * 轮换可让这张表无界增长。本测试灌入 700 个不同地域，断言裁剪到上限内。
 *
 * @author yijiu2025
 * @since 2026-12-02
 */
import { describe, test, expect, beforeAll, afterAll } from '@jest/globals';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fw-telemetry-bounds-'));
process.env.FW_TRAFFIC_STATS_FILE = path.join(tmpDir, 'traffic_stats.json');

const { startTelemetry, stopTelemetry, resetTelemetry, __test__statsSizes } =
  await import('../../framework/ingress/firewall/telemetry/store.js');
const { recordFirewallEvent } = await import('../../framework/ingress/firewall/telemetry-sink.js');

beforeAll(() => {
  startTelemetry();
  resetTelemetry();
});

afterAll(async () => {
  await stopTelemetry();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe('遥测分布表上限', () => {
  test('700 个不同地域被裁剪到 500 以内', () => {
    for (let i = 0; i < 700; i++) {
      recordFirewallEvent({
        region: `Region${i}`,
        city: `City${i}`,
        ip: `192.0.2.${(i % 250) + 1}`,
        url: '/probe',
        blocked: false
      });
    }
    const sizes = __test__statsSizes();
    expect(sizes.regions).toBeLessThanOrEqual(500);
  });

  test('IP 与路径表同样有界', () => {
    for (let i = 0; i < 2300; i++) {
      recordFirewallEvent({
        region: 'Region',
        city: 'City',
        ip: `198.51.100.${(i % 250) + 1}`,
        url: `/probe/${i % 600}`,
        blocked: false
      });
    }
    const sizes = __test__statsSizes();
    expect(sizes.ips).toBeLessThanOrEqual(2000);
    expect(sizes.paths).toBeLessThanOrEqual(500);
  });

  test('10000 次持续事件后三表仍稳定在上限内（压力）', () => {
    resetTelemetry();
    for (let i = 0; i < 10000; i++) {
      recordFirewallEvent({
        region: `Region${i % 2000}`,
        city: `City${i % 2000}`,
        ip: `203.0.${(i >> 8) & 255}.${i & 255}`,
        url: `/api/${i % 2000}`,
        blocked: false
      });
    }
    const sizes = __test__statsSizes();
    expect(sizes.regions).toBeLessThanOrEqual(500);
    expect(sizes.ips).toBeLessThanOrEqual(2000);
    expect(sizes.paths).toBeLessThanOrEqual(500);
  });
});

/**
 * 告警 Webhook SSRF 防护回归测试
 *
 * Webhook URL 来自管理后台配置，不校验就能让服务器主动 POST 到
 * 127.0.0.1 / 169.254.169.254（云元数据）/ 内网服务。这里直接加载真身
 * `notifyAttack`，只替换配置来源与旁路依赖，断言真身确实拦下危险目标、
 * 放行公网目标，且显式开关能打开内网目标。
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
    alert: {
      enabled: true,
      email: '',
      webhookUrl: '',
      cooldownMs: 0,
      allowPrivateWebhook: false
    }
  }
};

jest.unstable_mockModule('../../framework/ingress/firewall/interface/config-access.js', () => ({
  readSecuritySettings: () => settings,
  registerSettingsReader: () => {},
  hasSettingsReader: () => true
}));

jest.unstable_mockModule('../../framework/ingress/firewall/telemetry-sink.js', () => ({
  recordFirewallEvent: jest.fn()
}));

jest.unstable_mockModule('../../framework/ingress/firewall/block-manager.js', () => ({
  setBlock: jest.fn()
}));

const { notifyAttack } = await import('../../framework/ingress/firewall/engine/auto-responder.js');

const fetchMock = jest.fn(async () => ({ ok: true }));
global.fetch = fetchMock;

/** 用给定 URL 触发一次告警，返回 fetch 是否被调用 */
async function fire(ip, webhookUrl, allowPrivate = false) {
  settings.defense.alert.webhookUrl = webhookUrl;
  settings.defense.alert.allowPrivateWebhook = allowPrivate;
  await notifyAttack(ip, 'SSRF_TEST', { probe: true });
  return fetchMock.mock.calls.length;
}

beforeEach(() => {
  fetchMock.mockClear();
  settings.defense.alert.webhookUrl = '';
  settings.defense.alert.allowPrivateWebhook = false;
});

describe('告警 Webhook SSRF 防护', () => {
  test('环回地址被拒绝', async () => {
    expect(await fire('203.0.113.1', 'http://127.0.0.1:8080/hook')).toBe(0);
  });

  test('云元数据链路本地地址被拒绝', async () => {
    expect(await fire('203.0.113.2', 'http://169.254.169.254/latest/meta-data')).toBe(0);
  });

  test('私网地址被拒绝', async () => {
    expect(await fire('203.0.113.3', 'http://10.0.0.5/hook')).toBe(0);
    expect(await fire('203.0.113.4', 'http://192.168.1.1/hook')).toBe(0);
  });

  test('IPv6 环回与 ULA 被拒绝', async () => {
    expect(await fire('203.0.113.5', 'http://[::1]:8080/hook')).toBe(0);
    expect(await fire('203.0.113.6', 'http://[fc00::1]/hook')).toBe(0);
  });

  test('非 http(s) 协议被拒绝', async () => {
    expect(await fire('203.0.113.7', 'file:///etc/passwd')).toBe(0);
  });

  test('URL 内嵌凭据被拒绝', async () => {
    expect(await fire('203.0.113.8', 'http://user:pass@8.8.8.8/hook')).toBe(0);
  });

  test('公网 IP 正常发送', async () => {
    expect(await fire('203.0.113.9', 'http://8.8.8.8/hook')).toBe(1);
  });

  test('显式打开开关后允许内网目标', async () => {
    expect(await fire('203.0.113.10', 'http://127.0.0.1:8080/hook', true)).toBe(1);
  });
});

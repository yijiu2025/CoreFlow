/**
 * 告警邮件收件人注入契约测试
 *
 * 钉住 framework 与 app 的边界：engine 只把配置里的固定邮箱 + 多源收件人
 * 描述交给注入的发送器，不在 framework 里查 DB、也不反向依赖 app。
 *
 * @author yijiu2025
 * @since 2026-12-02
 */
import { describe, test, expect, jest } from '@jest/globals';

const { DEFAULT_SECURITY_SETTINGS } = await import('../../framework/ingress/firewall/config/defaults.js');

const settings = {
  ...DEFAULT_SECURITY_SETTINGS,
  defense: {
    ...DEFAULT_SECURITY_SETTINGS.defense,
    alert: {
      enabled: true,
      email: 'ops@example.com',
      recipients: ['user:1', 'permission:admin:firewall:read'],
      webhookUrl: '',
      allowPrivateWebhook: false,
      cooldownMs: 0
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

const { registerEmailAlertSender, notifyAttack } =
  await import('../../framework/ingress/firewall/engine/auto-responder.js');

const sender = jest.fn(async () => {});
registerEmailAlertSender(sender);

describe('告警邮件收件人注入', () => {
  test('固定邮箱与多源收件人描述一并交给发送器', async () => {
    await notifyAttack('203.0.113.50', 'BIND_TEST', {});

    expect(sender).toHaveBeenCalledTimes(1);
    const [targets, subject, html] = sender.mock.calls[0];
    expect(targets).toEqual([
      { type: 'email', value: 'ops@example.com' },
      { type: 'user', value: '1' },
      { type: 'permission', value: 'admin:firewall:read' }
    ]);
    expect(subject).toContain('BIND_TEST');
    expect(html).toContain('203.0.113.50');
  });
});

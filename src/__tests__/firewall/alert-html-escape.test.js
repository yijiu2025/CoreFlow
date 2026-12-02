/**
 * 告警邮件 HTML 转义回归测试
 *
 * `sendAlert` 把 `details`（可能含攻击者可控的 path / User-Agent）经
 * `JSON.stringify` 拼进邮件 HTML：`<p>${message.replace(/\n/g,'<br>')}</p>`。
 * JSON.stringify 不转义 `<` / `>`，于是 `<img src=x onerror=...>` 会原样进入
 * 邮件正文 —— 邮件客户端虽多禁 JS，但可注入追踪像素、伪造链接做钓鱼。
 *
 * 直接驱动真身 `sendAlert`，只替换配置来源与旁路依赖，断言 HTML 被转义。
 * 对照组确保正常内容（含换行→<br>）不被破坏。
 *
 * @author yijiu2025
 * @since 2026-12-03
 */
import { describe, test, expect, jest, beforeEach } from '@jest/globals';

const { DEFAULT_SECURITY_SETTINGS } = await import('../../framework/ingress/firewall/config/defaults.js');

const settings = {
  ...DEFAULT_SECURITY_SETTINGS,
  defense: {
    ...DEFAULT_SECURITY_SETTINGS.defense,
    alert: {
      enabled: true,
      email: 'ops@example.com',
      recipients: [],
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
jest.unstable_mockModule('../../framework/ingress/firewall/block-manager.js', () => ({
  setBlock: jest.fn()
}));

const { sendAlert, registerEmailAlertSender } =
  await import('../../framework/ingress/firewall/engine/auto-responder.js');

const sent = [];
registerEmailAlertSender(async (targets, subject, html) => {
  sent.push({ targets, subject, html });
});

beforeEach(() => {
  sent.length = 0;
});

describe('告警邮件 HTML 转义', () => {
  test('攻击者可控字段里的 HTML 标签被转义，不得原样进入邮件正文', async () => {
    const evil = '<img src=x onerror="alert(1)">';
    await sendAlert('203.0.113.91', 'SCAN', { path: evil, ua: '<script>alert(2)</script>' });

    expect(sent).toHaveLength(1);
    const html = sent[0].html;
    // 🔴 修复前这两条会失败：JSON.stringify 把 <img>/<script> 原样拼进 HTML
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<script');
    expect(html).toContain('&lt;img');
    expect(html).toContain('&lt;script');
    // 引号也要转义：JSON.stringify 的 \" 会变成 \&quot;，不能留裸引号破坏 HTML 属性上下文
    expect(html).not.toContain('"alert(1)"');
    expect(html).toContain('&quot;');
  });

  test('对照组：正常内容仍完整显示，换行转成 <br>', async () => {
    await sendAlert('203.0.113.92', 'SCAN', { path: '/api/normal?a=1' });

    expect(sent).toHaveLength(1);
    expect(sent[0].html).toContain('/api/normal?a=1');
    expect(sent[0].html).toContain('<br>');
    expect(sent[0].subject).toContain('SCAN');
  });

  test('邮件主题里的类型不被 HTML 转义影响（纯文本语义）', async () => {
    await sendAlert('203.0.113.93', 'BRUTE_FORCE', {});
    expect(sent[0].subject).toBe('[安全告警] BRUTE_FORCE 攻击检测');
  });
});

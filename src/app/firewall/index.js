/**
 * 防火墙应用层入口
 *
 * 唯一职责：把 framework 留出的告警注入点接到**通知系统**。
 * framework 不得 import app，所以 `auto-responder.js` 只持有函数引用；
 * 这里在 init 期把「用通知系统的发信服务发邮件」注册进去。
 *
 * 🔴 为什么邮件走这里、Webhook 仍在 framework：
 *   邮件能力集中在 `framework/support/notice`（统一 SMTP 配置、队列、日志）；
 *   Webhook 告警不依赖任何 app，留在本模块直发，避免为了同一个动作引入跨应用依赖。
 *   两边都不改变防护主流程 —— 告警是旁路，发送失败只记日志。
 *
 * @author yijiu2025
 * @since 2026-12-02
 */
import { createLogger } from '../../framework/support/log/index.js';
import { registerEmailAlertSender } from '../../framework/ingress/firewall/engine/auto-responder.js';
import { resolveAlertEmails } from '../../framework/ingress/firewall/engine/alert-recipients.js';

const log = createLogger('app.firewall');

let registered = false;

/**
 * 注册攻击告警的发送器（幂等，重复调用安全）
 *
 * 邮件发送器内部动态 import 通知系统的 emailService：
 * app 层可以依赖 framework，反向不行；动态 import 又把发信依赖推迟到真正告警时，
 * 让 config.js 读取阶段保持轻量。
 */
function registerFirewallAlertSenders() {
  if (registered) return;
  registered = true;

  registerEmailAlertSender(async (targets, subject, html) => {
    // 多源收件人解析在 framework 层完成（User / Role / InlinePolicy / SysDept），
    // 这里只负责把解析出的邮箱逐个交给统一发信通道。
    const emails = await resolveAlertEmails(targets);
    if (!emails.length) {
      log.warn('[Firewall] 告警收件人解析结果为空，本次跳过邮件');
      return;
    }
    const { default: emailService } = await import('../../framework/support/notice/services/email.js');
    let failed = 0;
    for (const to of emails) {
      try {
        const ok = await emailService.send(to, subject, html);
        if (!ok) failed++;
      } catch {
        failed++;
      }
    }
    // 全军覆没才抛，让 auto-responder 记一条 warn；部分失败不阻塞其余收件人
    if (failed === emails.length) throw new Error('通知系统邮件服务返回发送失败');
  });

  log.info('[Firewall] 攻击告警邮件已接入通知系统发信通道');
}

export { registerFirewallAlertSenders };

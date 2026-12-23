/**
 * 邮件发送器
 * 支持真实 SMTP 与 JSON 调试模式（不发信，把邮件内容打到日志）。
 */
import nodemailer from 'nodemailer';

/**
 * 创建邮件发送器
 *
 * @param {object} options 配置
 * @param {object} options.smtp SMTP 配置
 * @param {string} options.mailTo 收件人
 * @param {string} options.mailPrefix 主题前缀
 * @param {string} options.mode smtp | json
 * @returns {{ configured: boolean, mode: string, mailTo: string, send: Function }}
 */
function createMailer(options) {
  const { smtp = {}, mailTo = '', mailPrefix = '', mode = 'smtp' } = options;
  const isJson = mode === 'json';
  let transporter = null;
  let configError = '';

  if (isJson) {
    transporter = nodemailer.createTransport({ jsonTransport: true });
  } else if (!smtp.host) {
    configError = 'SMTP_SERVER 未配置';
  } else if (!mailTo) {
    configError = 'COC_MAIL_TO（或 SMTP_USER）未配置';
  } else {
    transporter = nodemailer.createTransport({
      host: smtp.host,
      port: smtp.port,
      secure: Boolean(smtp.secure),
      requireTLS: !smtp.secure,
      auth: smtp.user ? { user: smtp.user, pass: smtp.pass } : undefined,
      tls: { rejectUnauthorized: true },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 30000
    });
  }

  /**
   * 发送邮件（不抛异常，返回统一结果）
   *
   * @param {{ subject: string, html: string, text: string }} message 邮件内容
   * @returns {Promise<{ ok: boolean, messageId?: string, error?: string }>}
   */
  async function send(message) {
    if (!transporter) return { ok: false, error: configError || '邮件服务未配置' };
    if (!mailTo) return { ok: false, error: '收件邮箱未配置' };
    try {
      const info = await transporter.sendMail({
        from: smtp.from || smtp.user || 'coc-tracker@localhost',
        to: mailTo,
        subject: `${mailPrefix}${message.subject}`,
        text: message.text,
        html: message.html
      });
      if (isJson) {
        console.log(`[coc-tracker] [json-mail] ${info.message}`);
      }
      return { ok: true, messageId: info.messageId || '' };
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : String(err) };
    }
  }

  return {
    configured: Boolean(transporter),
    mode: isJson ? 'json' : 'smtp',
    mailTo,
    send
  };
}

export { createMailer };

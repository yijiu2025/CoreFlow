/**
 * URL 安全判定（邮件 Markdown 链接 与 Webhook 回调地址共用一份判据）
 *
 * 两处虽然威胁模型不同（邮件里是"别放出 javascript:/data:"，Webhook 里是
 * "别借服务端身份打内网"），但基础解析规则必须一致：只认 http(s)、拒绝凭据、
 * 拒绝控制字符。分成 `isSafeLinkUrl`（链接用）与 `isAllowedWebhookUrl`（更严，
 * 额外拒绝私网/回环/链路本地）两个出口，避免调用方各自拼正则后分叉。
 *
 * @author yijiu2025
 * @since 2026-11-23
 */

/**
 * 解析并做基础校验
 *
 * @param {unknown} raw 原始 URL
 * @returns {URL|null} 合法时返回 URL 对象
 */
function hasControlChar(value) {
  for (const char of value) {
    const code = char.codePointAt(0);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

function parseHttpUrl(raw) {
  const value = String(raw ?? '').trim();
  if (!value || hasControlChar(value)) return null;
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password) return null;
  if (!parsed.hostname) return null;
  return parsed;
}

/**
 * 私网 / 回环 / 链路本地 / 保留地址判定
 *
 * 不依赖 DNS 解析：解析结果会被缓存或劫持，"域名解析到内网"是经典 SSRF 手法。
 * 这里只按字面量判断，宁可多拦一个内网域名，也不放行服务端打内网。
 *
 * @param {string} host 主机名（URL.hostname，已去掉端口）
 * @returns {boolean}
 */
function isPrivateHostname(host) {
  const name = String(host || '')
    .toLowerCase()
    .replace(/^\[|\]$/g, '');
  if (!name) return true;
  if (name === 'localhost' || name.endsWith('.localhost') || name.endsWith('.local') || name.endsWith('.internal')) {
    return true;
  }

  // IPv6：回环 ::1、唯一本地 fc00::/7、链路本地 fe80::/10；IPv4 映射地址拆出 v4 再判
  if (name.includes(':')) {
    if (name === '::1' || name.startsWith('::ffff:')) {
      const mapped = name.slice(7);
      return /^\d+(\.\d+){3}$/.test(mapped) ? isPrivateHostname(mapped) : true;
    }
    return /^(fc|fd|fe[89ab])/i.test(name);
  }

  const parts = name.split('.');
  // 十进制整数 IP（如 2130706433 = 127.0.0.1）、主机名里带非数字段：保守拒绝
  if (!/^[\d.]+$/.test(name)) return false;
  if (parts.length !== 4 || parts.some(part => part === '' || Number(part) > 255)) return true;
  const [a, b] = parts.map(Number);
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 192 && b === 0) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224) return true;
  return false;
}

/**
 * 邮件链接是否安全（只要求 http(s)，内网链接在邮件里不构成服务端 SSRF）
 *
 * @param {unknown} raw 原始 URL
 * @returns {boolean}
 */
function isSafeLinkUrl(raw) {
  return parseHttpUrl(raw) !== null;
}

/**
 * 卡片按钮链接是否安全：http(s) 绝对地址，或本站单 / 开头的相对路径
 *
 * 站内相对路径允许的原因：卡片按钮在同源页面渲染，<a href="/path"> 的导航
 * 会由浏览器自动带上同源 cookie（本项目即 cookie 登录态），从而"带 cookie 请求"。
 * 拒绝 // 协议相对（会跳出到别的 host）、反斜杠（部分浏览器当协议相对）、
 * javascript:/data: 等危险协议。
 *
 * @param {unknown} raw 原始 URL
 * @returns {boolean}
 */
function isSafeCardActionUrl(raw) {
  const value = String(raw ?? '').trim();
  if (!value || hasControlChar(value)) return false;
  // 站内相对路径：单 / 开头，且第二个字符不能是 / 或 \（否则等价于 //evil.com）
  if (value.startsWith('/')) {
    return !/^\/[\\/]/.test(value) && !value.includes('\\');
  }
  return isSafeLinkUrl(value);
}

/**
 * Webhook 回调地址是否允许请求
 *
 * @param {unknown} raw 原始 URL
 * @param {{allowPrivate?: boolean}} [options] allowPrivate=true 时放开内网（本地联调用）
 * @returns {boolean}
 */
function isAllowedWebhookUrl(raw, { allowPrivate = false } = {}) {
  const parsed = parseHttpUrl(raw);
  if (!parsed) return false;
  return allowPrivate || !isPrivateHostname(parsed.hostname);
}

export { parseHttpUrl, isPrivateHostname, isSafeLinkUrl, isSafeCardActionUrl, isAllowedWebhookUrl };

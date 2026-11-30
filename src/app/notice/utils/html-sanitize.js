/**
 * 通知正文 HTML 白名单清洗（后端）
 *
 * 背景（2026-11-30）：模板新增 html 格式后，站内消息不再只存纯文本。
 * 🔴 安全边界：清洗必须发生在**写入数据库之前** —— 前端 v-html 只渲染库里的内容，
 *    绝不接受模板原文。任何绕过本函数的写入都会把 XSS 带进收件人页面。
 *
 * 规则（与 scaffold/src/utils/notice-html.ts 保持一致，改一处必须同步另一处）：
 *   · 只放行白名单标签与属性，其余标签转义为可见文本；
 *   · 整块删除 script/style/iframe/object/svg/form 等危险元素；
 *   · 拒绝所有 on* 事件属性与 javascript:/data:/file:/vbscript: 协议；
 *   · URL 先去掉 HTML 实体再判协议，防止 java&#115;cript: 绕过。
 *
 * @author yijiu2025
 * @since 2026-11-30
 */

/** 允许保留的标签 */
const ALLOWED_TAGS = new Set([
  'p',
  'br',
  'hr',
  'div',
  'span',
  'blockquote',
  'pre',
  'code',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'del',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'ul',
  'ol',
  'li',
  'dl',
  'dt',
  'dd',
  'a',
  'img',
  'figure',
  'figcaption',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
  'caption',
  // 安全语义标签：无脚本/样式/表单能力，放行后站内消息能正确展示常见邮件版式
  'section',
  'article',
  'header',
  'footer',
  'main',
  'nav',
  'aside',
  'time',
  'small',
  'sub',
  'sup',
  'mark'
]);

/** 允许保留的属性；on* 永远不在其中 */
const ALLOWED_ATTRS = new Set([
  'href',
  'src',
  'alt',
  'title',
  'class',
  'target',
  'rel',
  'width',
  'height',
  'colspan',
  'rowspan',
  'start',
  'type'
]);

/** 需要连内容一起删除的元素 */
const DROP_ELEMENTS = [
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'form',
  'input',
  'button',
  'select',
  'textarea',
  'svg',
  'math',
  'link',
  'meta',
  'base',
  'audio',
  'video',
  'source',
  'template',
  'noscript'
];

/** 无闭合标签 */
const VOID_TAGS = new Set(['br', 'hr', 'img']);

const ESCAPE_MAP = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
};

function escapeHtml(text) {
  return String(text ?? '').replace(/[&<>"']/g, char => ESCAPE_MAP[char]);
}

/** 去掉控制字符，避免正则里出现 \x00-\x1f 触发 no-control-regex */
function stripControlChars(value) {
  let out = '';
  for (const char of String(value ?? '')) {
    const code = char.charCodeAt(0);
    if (code < 0x20 || code === 0x7f) continue;
    out += char;
  }
  return out;
}

/**
 * URL 白名单：协议先剥实体再判断，挡住 java&#115;cript: 这类绕过
 */
function isSafeUrl(value) {
  const raw = stripControlChars(value).trim();
  if (!raw) return false;
  const decoded = raw.replace(/&[#a-z0-9]+;/gi, '').toLowerCase();
  if (/^(javascript|vbscript|file|data):/.test(decoded)) return false;
  return true;
}

/** 属性串清洗：只留白名单属性，href/src 再过协议校验 */
function sanitizeAttributes(rawAttrs) {
  const out = [];
  const pattern = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
  let match;
  while ((match = pattern.exec(rawAttrs || '')) !== null) {
    const name = match[1].toLowerCase();
    if (!ALLOWED_ATTRS.has(name)) continue;
    const value = match[2] ?? match[3] ?? match[4] ?? '';
    if ((name === 'href' || name === 'src') && !isSafeUrl(value)) continue;
    out.push(`${name}="${escapeHtml(value)}"`);
  }
  return out.length ? ` ${out.join(' ')}` : '';
}

/**
 * 完整 HTML 文档只取 body 内容（与前端 notice-html.ts 同步）
 *
 * 管理员常直接复制邮件工具生成的整段 HTML（含 DOCTYPE/html/head/body）。
 * 这些结构标签不在白名单，原样清洗会被转义成可见文本。这里只剥外壳，
 * body 内部仍走完整白名单清洗，安全边界不变。
 *
 * @param {string} input
 * @returns {string}
 */
function extractHtmlBody(input) {
  const text = String(input ?? '');
  const hasDocShell = /<!doctype\s+html/i.test(text) || /<html\b[^>]*>/i.test(text);
  if (!hasDocShell) return text;

  const bodyMatch = /<body\b[^>]*>([\s\S]*?)<\/body\s*>/i.exec(text);
  if (bodyMatch) return bodyMatch[1];

  return text
    .replace(/<!doctype[^>]*>/gi, '')
    .replace(/<head\b[^>]*>[\s\S]*?<\/head\s*>/gi, '')
    .replace(/<\/?html\b[^>]*>/gi, '');
}

/**
 * 把模板渲染出的 HTML 清成可安全 v-html 的片段
 *
 * @param {string} input 渲染后的 HTML（可能来自管理员模板）
 * @returns {string} 只含白名单标签/属性的 HTML
 */
function sanitizeNoticeHtml(input) {
  let text = extractHtmlBody(String(input ?? ''));

  // 注释先删，避免注释里的标签被当成真标签
  text = text.replace(/<!--[\s\S]*?-->/g, '');

  // 危险元素连内容一起删（含自闭合写法）
  for (const tag of DROP_ELEMENTS) {
    text = text.replace(new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}\\s*>`, 'gi'), '');
    text = text.replace(new RegExp(`<${tag}\\b[^>]*\\/?>`, 'gi'), '');
  }

  // 剩余标签逐个过白名单；不在名单里的转义成可见文本
  text = text.replace(/<\/?([a-zA-Z][a-zA-Z0-9-]*)\b([^>]*)>/g, (match, rawName, rawAttrs) => {
    const tag = rawName.toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) return escapeHtml(match);
    if (match.startsWith('</')) return VOID_TAGS.has(tag) ? '' : `</${tag}>`;
    const attrs = sanitizeAttributes(rawAttrs);
    // 链接统一加固：即使模板没写，也补上 rel，避免 opener 反向控制
    const extra = tag === 'a' ? ' rel="noopener noreferrer"' : '';
    return `<${tag}${attrs}${extra}>`;
  });

  return text;
}

export { sanitizeNoticeHtml, escapeHtml, isSafeUrl };

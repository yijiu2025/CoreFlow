/**
 * 通知正文 HTML 白名单清洗（前端）
 *
 * 规则与后端 src/app/notice/utils/html-sanitize.js 一一对应，改一处必须同步另一处。
 * 前端用途：模板编辑器预览、审批预览、路由预览的 v-html 入口。
 * 站内消息正文由后端清洗后才入库，前端展示时不需要再清洗（但多洗一次也安全）。
 */

const ALLOWED_TAGS = new Set([
  'p', 'br', 'hr', 'div', 'span', 'blockquote', 'pre', 'code',
  'strong', 'b', 'em', 'i', 'u', 's', 'del',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'ul', 'ol', 'li', 'dl', 'dt', 'dd',
  'a', 'img', 'figure', 'figcaption',
  'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'caption',
  // 安全语义标签：无脚本/样式/表单能力，放行后预览能正确展示常见邮件版式
  'section', 'article', 'header', 'footer', 'main', 'nav', 'aside',
  'time', 'small', 'sub', 'sup', 'mark'
]);

const ALLOWED_ATTRS = new Set([
  'href', 'src', 'alt', 'title', 'class', 'target', 'rel',
  'width', 'height', 'colspan', 'rowspan', 'start', 'type'
]);

const DROP_ELEMENTS = [
  'script', 'style', 'iframe', 'object', 'embed', 'form', 'input',
  'button', 'select', 'textarea', 'svg', 'math', 'link', 'meta',
  'base', 'audio', 'video', 'source', 'template', 'noscript'
];

const VOID_TAGS = new Set(['br', 'hr', 'img']);

const ESCAPE_MAP: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
};

function escapeHtml(input: string): string {
  return String(input ?? '').replace(/[&<>"']/g, char => ESCAPE_MAP[char]);
}

function stripControlChars(value: string): string {
  let out = '';
  for (const char of String(value ?? '')) {
    const code = char.charCodeAt(0);
    if (code < 0x20 || code === 0x7f) continue;
    out += char;
  }
  return out;
}

function isSafeUrl(value: string): boolean {
  const raw = stripControlChars(value).trim();
  if (!raw) return false;
  const decoded = raw.replace(/&[#a-z0-9]+;/gi, '').toLowerCase();
  if (/^(javascript|vbscript|file|data):/.test(decoded)) return false;
  return true;
}

function sanitizeAttributes(rawAttrs: string): string {
  const out: string[] = [];
  const pattern = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
  let match: RegExpExecArray | null;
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
 * 完整 HTML 文档只取 body 内容
 *
 * 管理员常直接复制邮件工具生成的整段 HTML（含 DOCTYPE/html/head/body）。
 * 这些结构标签不在白名单，原样清洗会被转义成可见文本，预览看起来像"HTML 没解析"。
 * 🔴 只剥外壳，body 内部仍走完整白名单清洗，安全边界不变。
 */
function extractHtmlBody(input: string): string {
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

/** 把 HTML 清成可安全 v-html 的片段 */
export function sanitizeNoticeHtml(input: string): string {
  let text = extractHtmlBody(String(input ?? ''));
  text = text.replace(/<!--[\s\S]*?-->/g, '');

  for (const tag of DROP_ELEMENTS) {
    text = text.replace(new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}\\s*>`, 'gi'), '');
    text = text.replace(new RegExp(`<${tag}\\b[^>]*\\/?>`, 'gi'), '');
  }

  text = text.replace(/<\/?([a-zA-Z][a-zA-Z0-9-]*)\b([^>]*)>/g, (match, rawName: string, rawAttrs: string) => {
    const tag = rawName.toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) return escapeHtml(match);
    if (match.startsWith('</')) return VOID_TAGS.has(tag) ? '' : `</${tag}>`;
    const attrs = sanitizeAttributes(rawAttrs);
    const extra = tag === 'a' ? ' rel="noopener noreferrer"' : '';
    return `<${tag}${attrs}${extra}>`;
  });

  return text;
}

export { escapeHtml, isSafeUrl };

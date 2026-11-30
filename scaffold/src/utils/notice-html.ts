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
  'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'caption'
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

/** 把 HTML 清成可安全 v-html 的片段 */
export function sanitizeNoticeHtml(input: string): string {
  let text = String(input ?? '');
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

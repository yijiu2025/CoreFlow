/**
 * HTML 结构检查（模板编辑器实时提示用）
 *
 * 只做"标签配对"这一层轻量检查，不冒充完整 HTML 校验器：
 * 模板正文最终还会经过前后端白名单清洗，这里的目标是让管理员
 * 在写代码时立刻发现漏闭合 / 错配，而不是拦住所有合法片段。
 *
 * 🔴 两个坑：
 *   1. 注释与 script/style 内容里可能出现假的 `<div>`，必须先按等长空格遮蔽，
 *      否则索引错位、还会报出一堆不存在的标签。
 *   2. `<p>/<li>/<td>` 等标签的结束标签在 HTML 里可以省略，不能当成"没闭合"误报。
 */
interface HtmlStructureIssue {
  message: string;
  from: number;
  to: number;
  severity: 'error' | 'warning';
}

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr'
]);

/** 结束标签可省略：遇到孤立结束标签时不报"多余"，遇到开始标签时不入栈 */
const OPTIONAL_END_TAGS = new Set([
  'p', 'li', 'dt', 'dd', 'tr', 'td', 'th', 'thead', 'tbody', 'tfoot',
  'colgroup', 'option', 'optgroup', 'rt', 'rp'
]);

const TAG_RE = /<\/?([a-zA-Z][a-zA-Z0-9-]*)\b[^>]*>/g;

function maskIgnoredRegions(source: string): string {
  let masked = source.replace(/<!--[\s\S]*?-->/g, match => ' '.repeat(match.length));
  masked = masked.replace(
    /<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,
    match => ' '.repeat(match.length)
  );
  return masked;
}

function lastIndexOfTag(stack: Array<{ tag: string }>, tag: string): number {
  for (let i = stack.length - 1; i >= 0; i -= 1) {
    if (stack[i].tag === tag) return i;
  }
  return -1;
}

function checkHtmlStructure(source: string): HtmlStructureIssue[] {
  const issues: HtmlStructureIssue[] = [];
  const masked = maskIgnoredRegions(String(source ?? ''));
  const stack: Array<{ tag: string; from: number; to: number }> = [];
  let match: RegExpExecArray | null;
  TAG_RE.lastIndex = 0;

  while ((match = TAG_RE.exec(masked)) !== null) {
    const raw = match[0];
    const tag = match[1].toLowerCase();
    const from = match.index;
    const to = from + raw.length;

    if (raw.startsWith('</')) {
      const openIndex = lastIndexOfTag(stack, tag);
      if (openIndex >= 0) {
        if (openIndex === stack.length - 1) {
          stack.pop();
        } else {
          // 内层标签还没闭合就被外层结束标签截断，逐个报出来（不能静默隐式闭合）
          for (let i = stack.length - 1; i > openIndex; i -= 1) {
            const unclosed = stack[i];
            issues.push({
              message: `<${unclosed.tag}> 没有闭合（在 </${tag}> 之前）`,
              from: unclosed.from,
              to: unclosed.to,
              severity: 'error'
            });
          }
          stack.length = openIndex;
        }
      } else if (!OPTIONAL_END_TAGS.has(tag)) {
        issues.push({
          message: `多余的结束标签 </${tag}>`,
          from,
          to,
          severity: 'error'
        });
      }
      continue;
    }

    if (VOID_TAGS.has(tag) || /\/\s*>$/.test(raw)) continue;

    if (OPTIONAL_END_TAGS.has(tag)) {
      // 同名开始标签再次出现 ⇒ 上一个隐式闭合，避免把 <li> 连写误报成未闭合
      const openIndex = lastIndexOfTag(stack, tag);
      if (openIndex >= 0) stack.length = openIndex;
      continue;
    }

    stack.push({ tag, from, to });
  }

  for (const open of stack) {
    issues.push({
      message: `<${open.tag}> 没有闭合`,
      from: open.from,
      to: open.to,
      severity: 'warning'
    });
  }

  return issues.sort((a, b) => a.from - b.from);
}

/**
 * 保守的 HTML 美化：只给块级标签补换行、按层级缩进。
 *
 * 🔴 刻意不压缩 `> <` 之间的空白——行内空格在邮件正文里可能有语义，
 * 抹掉会改变内容。所以"格式化"只调整版式，不改写文本。
 */
function formatHtmlSource(source: string): string {
  const text = String(source ?? '');
  if (!text.trim()) return text;
  const blockTags =
    'div|p|h[1-6]|ul|ol|li|table|thead|tbody|tfoot|tr|td|th|blockquote|pre|section|article|figure|figcaption|dl|dt|dd';
  const withBreaks = text.replace(
    new RegExp(`<(\\/?)(?:${blockTags})\\b`, 'gi'),
    (match, slash: string) => {
      const tag = match.replace(/^<\/?/, '').toLowerCase();
      // <p>/<li>/<td> 的结束标签可省略，单独换行会把内容拆成两行
      if (slash && OPTIONAL_END_TAGS.has(tag)) return match;
      return `\n${match}`;
    }
  );
  const lines = withBreaks
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean);

  let depth = 0;
  return lines
    .map(line => {
      const closing = /^<\//.test(line);
      if (closing) depth = Math.max(0, depth - 1);
      const output = `${'  '.repeat(depth)}${line}`;
      const tagMatch = /^<([a-zA-Z][\w-]*)\b/.exec(line);
      const tag = tagMatch?.[1].toLowerCase() || '';
      const selfClosing = /\/\s*>$/.test(line);
      if (!closing && !selfClosing && !VOID_TAGS.has(tag) && !OPTIONAL_END_TAGS.has(tag)) {
        depth += 1;
      }
      return output;
    })
    .join('\n');
}

export { VOID_TAGS, OPTIONAL_END_TAGS, checkHtmlStructure, formatHtmlSource };
export type { HtmlStructureIssue };

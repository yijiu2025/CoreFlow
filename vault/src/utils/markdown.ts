/**
 * 极简 Markdown 渲染器（零依赖，纯函数）
 *
 * 为什么自己写而不引 marked：vault 前端依赖是刻意收敛的闭集，加库要动 package.json /
 * lock / CI 构建，内网拉包还有失败风险。集合文档只用常见语法，这个子集足够。
 *
 * [!] 安全边界（对应项目「meta 是用户数据，不拼 HTML」的约定）：
 *   1. 所有用户文本在拼进标签**之前**一律 escapeHtml（& < > " '）；
 *   2. 标签只由本文件的正则生成，用户输入永远进不了标签名/属性名位置；
 *   3. 链接/图片 URL 走 safeUrl 白名单：只放行 http(s) / mailto / 相对路径 / #，
 *      javascript: / data: / vbscript: 一律降级成 '#'，杜绝 XSS。
 *   4. 代码块内容整块 escape，不再跑行内解析（代码示例里的 ** / [] 不会被误渲染）。
 *
 * 支持的语法：# 标题 / 无序列表 / 有序列表 / ``` 代码块 / > 引用 / 表格 /
 * --- 分割线 / **粗体** / *斜体* / `行内代码` / [链接](url) / ![图片](url) / 软换行。
 *
 * @author yijiu2025
 * @since 2026-12-11
 */

/** HTML 实体转义：任何拼进输出的原文都要先过这里 */
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * URL 白名单：只放行安全协议。
 *
 * 传入的是**已经 escape 过**的串（& → &amp; 等）；危险协议的关键字
 * （javascript: / data: 等）里没有会被 escape 的字符，可直接匹配。
 *
 * @param url escape 后的 URL
 * @returns 原 URL（安全）或 '#'（危险）
 */
function safeUrl(url: string): string {
  const trimmed = url.trim();
  // http(s) / mailto / 协议相对 // / 绝对路径 / 相对路径(. 或 /) / 锚点
  if (/^(https?:\/\/|mailto:|\/\/|\/|\.{1,2}\/|#)/i.test(trimmed)) return url;
  return '#';
}

/** 行内解析：输入原始文本 → escape → 套轻量标记 → 返回安全 HTML */
function renderInline(raw: string): string {
  let s = escapeHtml(raw);

  // 行内代码优先：用占位符保护，避免里面的 ** / [] 被后续规则误解析
  const codes: string[] = [];
  s = s.replace(/`([^`]+)`/g, (_match, code: string) => {
    codes.push(`<code>${code}</code>`);
    return `\u0000CODE${codes.length - 1}\u0000`;
  });

  // URL 捕获允许一层括号（如 javascript:alert(1)），否则危险链接会残留一个右括号。
  // 字符类里排除空白，避免把后面正文吞进来。
  const urlPattern = '((?:[^()\\s]|\\([^()\\s]*\\))+)';

  // 图片 ![alt](url) —— 必须先于链接，否则会被链接规则吃掉一半
  s = s.replace(new RegExp('!\\[([^\\]]*)\\]\\(' + urlPattern + '\\)', 'g'), (_match, alt: string, url: string) => {
    const u = safeUrl(url);
    return u === '#' ? alt : `<img src="${u}" alt="${alt}" loading="lazy">`;
  });
  // 链接 [text](url)
  s = s.replace(new RegExp('\\[([^\\]]+)\\]\\(' + urlPattern + '\\)', 'g'), (_match, text: string, url: string) => {
    const u = safeUrl(url);
    return u === '#' ? text : `<a href="${u}" target="_blank" rel="noopener noreferrer">${text}</a>`;
  });

  // 粗体 → 斜体（先长后短，避免 ** 被 * 抢先匹配）
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/__([^_]+)__/g, '<strong>$1</strong>');
  s = s.replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
  s = s.replace(/_([^_\n]+)_/g, '<em>$1</em>');

  // 还原行内代码
  s = s.replace(/\u0000CODE(\d+)\u0000/g, (_match, i: string) => codes[Number(i)] ?? '');
  return s;
}

/** 表格行切分：去掉首尾的 |，按 | 分段并 trim */
function splitRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map(cell => cell.trim());
}

/** 判断一行是不是表格分隔行（| --- | :---: |） */
function isTableDivider(line: string): boolean {
  if (!line.includes('|')) return false;
  const stripped = line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .replace(/[\s:|]/g, '');
  return stripped.length > 0 && /^-+$/.test(stripped);
}

/** 当前行是否是某个块级结构的起点（用于段落中断） */
function isBlockStart(lines: string[], i: number): boolean {
  const line = lines[i];
  if (/^\s*(```|~~~)/.test(line)) return true;
  if (/^#{1,6}\s+/.test(line)) return true;
  if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) return true;
  if (/^\s*>\s?/.test(line)) return true;
  if (/^\s*[-*+]\s+/.test(line)) return true;
  if (/^\s*\d+\.\s+/.test(line)) return true;
  if (line.includes('|') && i + 1 < lines.length && isTableDivider(lines[i + 1])) return true;
  return false;
}

/**
 * 把 Markdown 渲染成安全 HTML 字符串（调用方用 v-html 渲染）
 *
 * @param md 原始 Markdown 文本
 * @returns HTML 字符串；空文档返回 ''
 */
export function renderMarkdown(md: string): string {
  if (!md || !String(md).trim()) return '';
  const lines = String(md).replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // 代码块（``` 或 ~~~）—— 整块 escape，不跑行内解析
    const fence = line.match(/^\s*(```|~~~)(.*)$/);
    if (fence) {
      const markerChar = fence[1][0];
      const lang = fence[2].trim().replace(/[^a-zA-Z0-9-]/g, '');
      const buf: string[] = [];
      i += 1;
      const closeRe = new RegExp('^\\s*' + (markerChar === '`' ? '`' : '~') + '{3,}');
      while (i < lines.length && !closeRe.test(lines[i])) {
        buf.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1; // 跳过闭合围栏（未闭合则到文件尾，正常收尾）
      const cls = lang ? ` class="language-${lang}"` : '';
      out.push(`<pre><code${cls}>${escapeHtml(buf.join('\n'))}</code></pre>`);
      continue;
    }

    // 空行
    if (!line.trim()) {
      i += 1;
      continue;
    }

    // 标题
    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      const level = heading[1].length;
      out.push(`<h${level}>${renderInline(heading[2])}</h${level}>`);
      i += 1;
      continue;
    }

    // 分割线
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      out.push('<hr>');
      i += 1;
      continue;
    }

    // 引用（连续的 > 行合并成一段）
    if (/^\s*>\s?/.test(line)) {
      const buf: string[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        buf.push(lines[i].replace(/^\s*>\s?/, ''));
        i += 1;
      }
      out.push(`<blockquote>${renderInline(buf.join(' '))}</blockquote>`);
      continue;
    }

    // 表格（表头 + 分隔行 + 若干数据行）
    if (line.includes('|') && i + 1 < lines.length && isTableDivider(lines[i + 1])) {
      const header = splitRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        rows.push(splitRow(lines[i]));
        i += 1;
      }
      const thead = header.map(cell => `<th>${renderInline(cell)}</th>`).join('');
      const tbody = rows
        .map(row => `<tr>${row.map(cell => `<td>${renderInline(cell)}</td>`).join('')}</tr>`)
        .join('');
      out.push(`<table><thead><tr>${thead}</tr></thead><tbody>${tbody}</tbody></table>`);
      continue;
    }

    // 无序列表
    if (/^\s*[-*+]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        items.push(renderInline(lines[i].replace(/^\s*[-*+]\s+/, '')));
        i += 1;
      }
      out.push(`<ul>${items.map(item => `<li>${item}</li>`).join('')}</ul>`);
      continue;
    }

    // 有序列表
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(renderInline(lines[i].replace(/^\s*\d+\.\s+/, '')));
        i += 1;
      }
      out.push(`<ol>${items.map(item => `<li>${item}</li>`).join('')}</ol>`);
      continue;
    }

    // 段落：连续普通行合成一段，软换行用 <br>
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !isBlockStart(lines, i)) {
      para.push(renderInline(lines[i].trim()));
      i += 1;
    }
    if (para.length) {
      out.push(`<p>${para.join('<br>')}</p>`);
    } else {
      // 防御：理论上到不了这里（前面块级都接住了），但避免死循环
      i += 1;
    }
  }

  return out.join('\n');
}

export default renderMarkdown;

/**
 * 通知模板正文的安全渲染
 *
 * === 为什么自己写，不引 markdown 库 ===
 * 模板正文由管理员填写，还要塞进预览的 `v-html`。现成的 markdown 库默认放行原始 HTML，
 * 一旦有人把 `<img onerror=...>` 写进正文，预览就成了脚本执行现场。这里只做**白名单**：
 * 先把用户内容整体转义，再由拼装函数吐出有限的几个标签与 class，原始 HTML 永远进不来。
 *
 * 支持的语法：#~###### 标题、-/* 无序列表、1. 有序列表、> 引用、``` 围栏代码、
 * **粗体**、*斜体*、`行内代码`、[文字](https://…)（只放 http(s)，拒绝 javascript:/data:）、
 * ![说明](/notice/images/…)（图片只放 http(s) 或本站相对路径）。
 *
 * @author yijiu2025
 * @since 2026-11-23
 */

/** 变量声明（与接口契约同形，前端内部使用） */
export interface NoticeVariableDef {
  key: string;
  label: string;
  description: string;
  defaultValue: string;
  required: boolean;
  example: string;
}

const ESCAPE_MAP: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
};

/** 把任意文本转成可安全插进 HTML 的字符串 */
export function escapeNoticeHtml(input: string): string {
  return String(input ?? '').replace(/[&<>"']/g, char => ESCAPE_MAP[char]);
}

/**
 * 用变量的「示例值」或「默认值」替换 {{key}}，再交给渲染器。
 * 两者都为空时保留占位符，让管理员一眼看出这里还缺内容。
 */
export function substituteNoticeVariables(text: string, defs: NoticeVariableDef[]): string {
  const values = new Map<string, string>();
  for (const def of defs || []) {
    const key = String(def.key || '').trim();
    if (!key) continue;
    const sample = String(def.example || '').trim() || String(def.defaultValue || '').trim();
    values.set(key, sample || `{{${key}}}`);
  }
  return String(text || '').replace(/\{\{\s*([\w.]+)\s*\}\}/g, (match, key: string) => values.get(key) ?? match);
}

/** 行内元素：转义后再识别有限语法；行内代码先取出来，避免里面的 * 被当成强调 */
function renderInline(raw: string): string {
  let text = escapeNoticeHtml(raw);
  const codeSlots: string[] = [];

  text = text.replace(/`([^`\n]+)`/g, (_match, code: string) => {
    const slot = codeSlots.push(`<code class="nmd-code">${code}</code>`) - 1;
    return `\u0000${slot}\u0000`;
  });

  text = text.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  text = text.replace(/\*([^*\n]+)\*/g, '<em>$1</em>');

/* 图片先于链接识别，否则 ![alt](url) 会被当成 [alt](url) 链接处理 */
  text = text.replace(/!\[([^\]\n]*)\]\(((?:[^()]|\([^()]*\))+)\)/g, (match, alt: string, href: string) => {
    /* 转义阶段把 & 变成了 &amp;，校验前还原；本站相对路径 /... 与 http(s) 都放行 */
    const url = href.replace(/&amp;/g, '&');
    if (/\s/.test(url) || !(/^https?:\/\//i.test(url) || /^\/(?!\/)/.test(url))) return alt;
    return `<img class="nmd-img" src="${escapeNoticeHtml(url)}" alt="${alt}" style="max-width:100%;height:auto;" />`;
  });

  /* 允许 URL 里有一层括号（如 ?a=(1)），这样被拒绝的链接也不会留下一个孤零零的右括号 */
  text = text.replace(/\[([^\]\n]+)\]\(((?:[^()]|\([^()]*\))+)\)/g, (match, label: string, href: string) => {
    /* 转义阶段把 & 变成了 &amp;，校验前还原；只认 http(s)，其余一律降级为纯文字 */
    const url = href.replace(/&amp;/g, '&');
    if (/\s/.test(url) || !/^https?:\/\//i.test(url)) return label;
    return `<a class="nmd-link" href="${escapeNoticeHtml(url)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
  });

  return text.replace(/\u0000(\d+)\u0000/g, (_match, index: string) => codeSlots[Number(index)] ?? '');
}

/** 当前行是否开启一个新的块（用于把普通行合并成段落） */
function isBlockStart(line: string): boolean {
  return (
    /^\s*```/.test(line) ||
    /^#{1,6}\s+/.test(line) ||
    /^\s*>\s?/.test(line) ||
    /^\s*[-*]\s+/.test(line) ||
    /^\s*\d+\.\s+/.test(line)
  );
}

/**
 * Markdown → 安全 HTML
 *
 * 输出标签仅：h1~h6 / p / br / ul / ol / li / blockquote / pre / code / strong / em / a。
 * 属性仅：class，以及 a 的 href / target / rel。任何用户原始 HTML 都已被转义。
 */
export function renderNoticeMarkdown(source: string): string {
  const lines = String(source || '').replace(/\r\n?/g, '\n').split('\n');
  const html: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (!line.trim()) {
      i += 1;
      continue;
    }

    /* 围栏代码：整段原样转义，内部不再解析任何语法 */
    if (/^\s*```/.test(line)) {
      const buffer: string[] = [];
      i += 1;
      while (i < lines.length && !/^\s*```/.test(lines[i])) {
        buffer.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      html.push(`<pre class="nmd-pre"><code class="nmd-code">${escapeNoticeHtml(buffer.join('\n'))}</code></pre>`);
      continue;
    }

    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      const level = heading[1].length;
      html.push(`<h${level} class="nmd-h">${renderInline(heading[2])}</h${level}>`);
      i += 1;
      continue;
    }

    if (/^\s*>\s?/.test(line)) {
      const buffer: string[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        buffer.push(lines[i].replace(/^\s*>\s?/, ''));
        i += 1;
      }
      html.push(`<blockquote class="nmd-quote">${renderInline(buffer.join(' '))}</blockquote>`);
      continue;
    }

    if (/^\s*[-*]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
        items.push(`<li>${renderInline(lines[i].replace(/^\s*[-*]\s+/, ''))}</li>`);
        i += 1;
      }
      html.push(`<ul class="nmd-list">${items.join('')}</ul>`);
      continue;
    }

    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(`<li>${renderInline(lines[i].replace(/^\s*\d+\.\s+/, ''))}</li>`);
        i += 1;
      }
      html.push(`<ol class="nmd-list">${items.join('')}</ol>`);
      continue;
    }

    const paragraph: string[] = [];
    while (i < lines.length && lines[i].trim() && !isBlockStart(lines[i])) {
      paragraph.push(renderInline(lines[i].trim()));
      i += 1;
    }
    html.push(`<p class="nmd-p">${paragraph.join('<br />')}</p>`);
  }

  return html.join('');
}

/** 纯文本正文：只转义并保留换行，不做任何 markdown 解析 */
export function renderNoticePlainText(source: string): string {
  return escapeNoticeHtml(source).replace(/\r\n?|\n/g, '<br />');
}

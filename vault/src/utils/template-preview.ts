/**
 * 模板展示页预览：用假数据把「模板编辑草稿」渲染成展示页效果
 *
 * 与积木预览（block-preview.ts）的区别：积木预览看单块，模板预览看整页——
 * 按模板 blocks 编排（与详情页 / 新建页同一口径）渲染 6 块积木：
 * 概况（身份 + 预览图封面流）/ 规格速览 / 结构图 / 提示词 / 文件 / meta。
 * 未声明 blocks 的老模板回落 detailSections 白名单，与详情页零回归。
 *
 * [!] 预览只读、不写库；页面整体塞进 sandbox iframe，与真实渲染同一套协议。
 *
 * @author yijiu2025
 * @since 2026-12-11
 */
import type { VaultTemplate } from '@/api/types';
import { coverFlowStyleOf } from './template-blocks';
import { buildSandboxBootstrap } from './block-protocol';
import { renderMarkdown } from './markdown';
import { mockLayoutMeta } from './block-preview';
import { BLOCK_DISPLAY_CSS, renderBuiltinBlock } from './block-display';
import { readBlockMeta } from './meta-blocks';

function escapeHtml(raw: string): string {
  return raw.replace(/[<>&"']/g, ch => {
    const map: Record<string, string> = {
      '<': '&lt;',
      '>': '&gt;',
      '&': '&amp;',
      '"': '&quot;',
      "'": '&#39;'
    };
    return map[ch] || ch;
  });
}

/** 内联 SVG 假图（与 block-preview 同款，无网络请求） */
function svgDataUrl(label: string, hue: number): string {
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="560" height="340" viewBox="0 0 560 340">' +
    '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">' +
    `<stop offset="0" stop-color="hsl(${hue},68%,56%)"/>` +
    `<stop offset="1" stop-color="hsl(${(hue + 55) % 360},68%,36%)"/>` +
    '</linearGradient></defs>' +
    '<rect width="100%" height="100%" fill="url(#g)"/>' +
    `<text x="50%" y="50%" fill="#fff" font-size="24" font-family="sans-serif" ` +
    `text-anchor="middle" dominant-baseline="middle">${escapeHtml(label)}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export interface PreviewDisplayFile {
  role: string;
  name: string;
  mime: string;
  url: string;
}

export interface TemplatePreviewData {
  files: PreviewDisplayFile[];
  slotContents: Record<string, string>;
  meta: Record<string, unknown>;
}

/** 按模板 slots 造一份假条目数据（含 meta / slotContents / files） */
export function buildTemplatePreviewData(tpl: VaultTemplate): TemplatePreviewData {
  const files: PreviewDisplayFile[] = [];
  const slotContents: Record<string, string> = {};
  let i = 0;
  for (const slot of tpl.slots ?? []) {
    const isMd = slot.type === 'markdown' || slot.ui === 'markdown';
    if (isMd) {
      slotContents[slot.key] =
        `# ${slot.label || slot.key}\n\n这是填入 **${escapeHtml(slot.label || slot.key)}** 的示例 Markdown。\n\n` +
        '- 第一条示例\n- 第二条示例\n\n> 预览使用假数据，不会写入数据库。';
      continue;
    }
    if (!slot.role || slot.role === 'meta') continue;
    const multiple = Boolean((slot.editor ?? {}).multiple);
    const count = multiple ? 3 : 1;
    const mime = String(slot.accept || '').startsWith('image/') ? 'image/svg+xml' : 'application/octet-stream';
    for (let n = 0; n < count; n++) {
      const label = `${slot.label || slot.key} ${n + 1}`;
      files.push({
        role: slot.role,
        name: mime === 'image/svg+xml' ? `${label}.svg` : `${label}.bin`,
        mime,
        url: mime === 'image/svg+xml' ? svgDataUrl(label, (i++ * 67) % 360) : ''
      });
    }
  }
  return {
    files,
    slotContents,
    meta: {
      ...mockLayoutMeta(),
      templateCode: tpl.code,
      title: `${tpl.name || '模板'} · 示例条目`
    }
  };
}

/** 规格图积木的声明式预览：与详情页同一套 meta 字段，紧凑表示意 */
function renderSpecPreview(meta: Record<string, unknown>): string {
  const arr = (v: unknown): Record<string, unknown>[] =>
    Array.isArray(v)
      ? (v.filter(x => x && typeof x === 'object' && !Array.isArray(x)) as Record<string, unknown>[])
      : [];
  const obj = (v: unknown): Record<string, unknown> =>
    v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  const txt = (v: unknown): string => (typeof v === 'string' ? v : '');
  const cell = (label: string, value: string): string =>
    value ? `<tr><th>${escapeHtml(label)}</th><td>${escapeHtml(value)}</td></tr>` : '';

  // 结构积木字段：双读兼容老扁平 meta 与新 meta.blocks['layout-structure']
  const m = readBlockMeta(meta, 'layout-structure');
  const canvas = obj(m.canvas);
  const grid = obj(m.grid);
  const ratios = arr(m.ratios);
  const place = obj(m.place);
  const rel = arr(m.rel);
  const collapse = arr(m.collapse);
  const assertBoxes = arr(m.assert);
  const tracks = arr(place.tracks);

  const rows: string[] = [];
  rows.push(
    cell(
      '技术',
      arr(m.tech)
        .map(x => txt(x))
        .filter(Boolean)
        .join(' / ')
    )
  );
  rows.push(
    cell('画布', [txt(canvas.ratio), txt(canvas.breakpoint), txt(canvas.scaleMethod)].filter(Boolean).join(' · '))
  );
  rows.push(
    cell(
      '配色',
      arr(canvas.themes)
        .map(x => txt(x))
        .filter(Boolean)
        .join(' · ')
    )
  );
  rows.push(cell('栅格', [txt(grid.columns), txt(grid.rows), txt(grid.note)].filter(Boolean).join(' · ')));
  rows.push(
    cell(
      '比例',
      ratios
        .map(x => `${txt(x.element)} ${txt(x.size)}`)
        .filter(Boolean)
        .join(' · ')
    )
  );
  rows.push(
    cell(
      '放置树',
      tracks
        .map(x => txt(x.label) || txt(x.id))
        .filter(Boolean)
        .join(' → ')
    )
  );
  rows.push(cell('相对关系', rel.map(x => `${txt(x.type)} ${txt(x.a)}→${txt(x.b)}`).join(' · ')));
  rows.push(cell('断点', collapse.map(x => `${txt(x.at)} ${txt(x.changeText)}`).join(' · ')));
  rows.push(
    cell(
      '断言框',
      assertBoxes.length
        ? `${assertBoxes.length} 块：${assertBoxes.map(x => txt(x.label) || txt(x.id)).join('、')}`
        : ''
    )
  );
  rows.push(cell('场景', txt(m.useCase)));
  return `<table class="pv-table"><tbody>${rows.join('')}</tbody></table>`;
}

/** 封面流样式（概况积木 config.flow）：coverflow / grid / row / stack，默认 coverflow */
function coverFlowOf(tpl: VaultTemplate): string {
  const entry = (tpl.blocks ?? []).find(item => item.code === 'layout-overview');
  return coverFlowStyleOf(entry?.config);
}

/** 概况积木：身份（名字/简介/标签/publicId）+ 预览图封面流（与详情页封面卡同构） */
/** 模板假数据 → 积木显示组件入参（标题/标签等从模板草稿取） */
function asDisplayData(tpl: VaultTemplate, data: TemplatePreviewData) {
  return {
    files: data.files,
    text: Object.values(data.slotContents)[0] ?? '',
    meta: data.meta,
    title: String(data.meta.title ?? '') || `${tpl.name || '模板'} · 示例条目`,
    summary: tpl.description || '一句话介绍：用假数据填入积木组件，查看加载后的显示效果。',
    tags: tpl.defaults?.tags ?? [],
    publicId: 'PREVIEW000'
  };
}

/** 每块积木正文：优先用积木自带 display.html，回落内置渲染器 */
function renderBlockBody(code: string, tpl: VaultTemplate, data: TemplatePreviewData, customHtml = ''): string {
  return renderBuiltinBlock(code, asDisplayData(tpl, data), coverFlowOf(tpl), customHtml);
}

/** 按积木编码取自带展示片段（来自 /blocks 的 displayHtml） */
function displayHtmlOf(blocks: Array<{ code: string; displayHtml?: string }> | undefined, code: string): string {
  return blocks?.find(b => b.code === code)?.displayHtml || '';
}

/** detailSections 示意（老模板回落路径，与详情页旧板块一一对应） */
function renderDetailSection(key: string, tpl: VaultTemplate, data: TemplatePreviewData): string {
  if (key === 'spec') {
    return renderSpecPreview(data.meta);
  }
  if (key === 'prompt') {
    return `<pre class="pv-pre">${escapeHtml(tpl.aiPrompt || '（模板未提供提示词）')}</pre>`;
  }
  if (key === 'metaRows') {
    const rows = (tpl.metaFields ?? []).slice(0, 6);
    if (!rows.length) return '<p class="pv-empty">（模板未配置专属字段）</p>';
    return (
      '<table class="pv-table"><tbody>' +
      rows.map(f => `<tr><th>${escapeHtml(f.label || f.key)}</th><td>示例值</td></tr>`).join('') +
      '</tbody></table>'
    );
  }
  if (key === 'files') {
    return data.files.length
      ? `<ul class="pv-filelist">${data.files
          .map(f => `<li> ${escapeHtml(f.name)} <em>${escapeHtml(f.role)}</em></li>`)
          .join('')}</ul>`
      : '<p class="pv-empty">（无文件）</p>';
  }
  if (key === 'metaJson') {
    return `<pre class="pv-pre">${escapeHtml(JSON.stringify(data.meta, null, 2))}</pre>`;
  }
  if (key === 'doc') {
    return `<div class="pv-md">${renderMarkdown('# 示例文档\n\n这是模板启用 **Markdown 文档** 板块后的展示效果。\n\n- 支持列表\n- 支持 `行内代码`')}</div>`;
  }
  return `<p class="pv-empty">${escapeHtml(key)} 板块</p>`;
}

const SECTION_LABELS: Record<string, string> = {
  spec: '规格与轨道树',
  prompt: 'AI 复刻提示词',
  metaRows: '专属字段表',
  files: '文件清单',
  metaJson: '原始 meta JSON',
  doc: 'Markdown 文档'
};

const PREVIEW_CSS =
  '<style>' +
  '*{box-sizing:border-box}' +
  'html,body{margin:0;padding:0}' +
  'body{font:13px/1.6 system-ui,-apple-system,"Segoe UI",sans-serif;color:var(--mauth-text-mid,#334155);background:var(--mauth-surface-2,#f8fafc)}' +
  '.pv{max-width:880px;margin:0 auto;padding:18px;display:flex;flex-direction:column;gap:14px}' +
  '.pv-hero{display:flex;flex-direction:column;gap:12px;padding:16px;border-radius:14px;' +
  'background:var(--mauth-surface-1,#fff);border:1px solid var(--mauth-border,#e2e8f0)}' +
  '.pv-hero__row{display:flex;gap:16px;align-items:center}' +
  '.pv-cover{flex:0 0 220px;height:140px;border-radius:10px;overflow:hidden;background:#e2e8f0}' +
  '.pv-cover img{width:100%;height:100%;object-fit:cover}' +
  '.pv-eyebrow{font-size:10.5px;letter-spacing:.1em;color:var(--mauth-text-faint,#94a3b8);font-weight:600}' +
  '.pv h1{margin:4px 0;font-size:20px;line-height:1.3;color:var(--mauth-text-mid,#1e293b)}' +
  '.pv-hero p{margin:0 0 8px;font-size:12px;color:var(--mauth-text-faint,#94a3b8)}' +
  '.pv-tags{display:flex;gap:6px;flex-wrap:wrap}' +
  '.pv-tag{padding:2px 9px;border-radius:999px;font-size:11px;color:var(--mauth-primary,#6366f1);' +
  'background:color-mix(in srgb,var(--mauth-primary,#6366f1) 12%,transparent)}' +
  '.pv-tag--pid{font-family:ui-monospace,monospace;color:var(--mauth-text-faint,#94a3b8)}' +
  /* 封面流 4 版式（概况积木 config.flow）：与详情页同名同义，预览只做静态示意 */
  '.pv-flow{display:flex;gap:10px;overflow-x:auto;padding-top:12px;border-top:1px solid var(--mauth-border,#e2e8f0)}' +
  '.pv-flow img{height:120px;flex:none;border-radius:10px;border:1px solid var(--mauth-border,#e2e8f0)}' +
  /* coverflow：中间一张抬高放大，两侧依次压暗缩小（rotateY 留意 3D 视差） */
  '.pv-flow--coverflow{justify-content:center;overflow:hidden;perspective:600px;min-height:150px}' +
  '.pv-flow--coverflow img{transition:transform .35s ease,opacity .35s ease}' +
  '.pv-flow--coverflow img:nth-child(1){transform:rotateY(28deg) scale(.86);opacity:.72}' +
  '.pv-flow--coverflow img:nth-child(2){transform:scale(1.06);z-index:2;border-color:var(--mauth-primary,#6366f1)}' +
  '.pv-flow--coverflow img:nth-child(3){transform:rotateY(-28deg) scale(.86);opacity:.72}' +
  /* grid：自动换行网格 */
  '.pv-flow--grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(120px,1fr));overflow:visible}' +
  '.pv-flow--grid img{width:100%;height:auto;aspect-ratio:4/3;object-fit:cover}' +
  /* row：一行横排、溢出横滑（默认样式即此，类名保留对齐详情页） */
  /* stack：层叠——中间一张在前，左右两张压在身后露边 */
  '.pv-flow--stack{position:relative;min-height:150px;overflow:hidden;justify-content:center}' +
  '.pv-flow--stack img{position:absolute;top:8px;left:50%;transition:transform .35s ease,opacity .35s ease}' +
  '.pv-flow--stack img:nth-child(1){transform:translateX(calc(-50% - 28px)) scale(.82);opacity:.7}' +
  '.pv-flow--stack img:nth-child(2){transform:translateX(-50%) scale(1.02);z-index:2;border-color:var(--mauth-primary,#6366f1)}' +
  '.pv-flow--stack img:nth-child(3){transform:translateX(calc(-50% + 28px)) scale(.82);opacity:.7}' +
  '.pv-note{padding:8px 12px;border-radius:9px;font-size:11.5px;' +
  'background:color-mix(in srgb,var(--mauth-warn,#f59e0b) 12%,transparent);color:var(--mauth-warn,#b45309)}' +
  '.pv-sec{padding:14px 16px;border-radius:12px;background:var(--mauth-surface-1,#fff);' +
  'border:1px solid var(--mauth-border,#e2e8f0)}' +
  '.pv-sec h2{margin:0 0 10px;font-size:13px;color:var(--mauth-primary,#6366f1);font-weight:600;' +
  'display:flex;align-items:center;gap:8px;flex-wrap:wrap}' +
  '.pv-sec h2 code{font:10.5px ui-monospace,monospace;color:var(--mauth-text-faint,#94a3b8);font-weight:400}' +
  '.pv-specbar{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}' +
  '.pv-specbar__card{display:flex;flex-direction:column;gap:4px;padding:10px 12px;border-radius:10px;' +
  'background:var(--mauth-surface-2,#f8fafc);border:1px solid var(--mauth-border,#e2e8f0)}' +
  '.pv-specbar__card em{font-style:normal;font-size:10.5px;color:var(--mauth-text-faint,#94a3b8)}' +
  '.pv-specbar__card strong{font-size:14px;color:var(--mauth-text-mid,#1e293b);word-break:break-all}' +
  '.pv-empty{margin:0;color:var(--mauth-text-faint,#94a3b8);font-size:12px}' +
  '.pv-md{font-size:13px;line-height:1.7;color:var(--mauth-text-mid,#334155)}' +
  '.pv-md h1{font-size:17px}.pv-md h2{font-size:15px}.pv-md h3{font-size:13px}' +
  '.pv-md code{font-family:ui-monospace,monospace;background:#f1f5f9;padding:1px 4px;border-radius:4px}' +
  '.pv-md pre{white-space:pre-wrap;background:#f1f5f9;padding:10px;border-radius:8px}' +
  '.pv-table{width:100%;border-collapse:collapse;font-size:12px}' +
  '.pv-table th,.pv-table td{padding:6px 10px;border-bottom:1px solid var(--mauth-border,#e2e8f0);text-align:left}' +
  '.pv-table th{width:120px;color:var(--mauth-text-faint,#94a3b8);font-weight:500}' +
  '.pv-pre{margin:0;padding:10px;border-radius:8px;background:#f1f5f9;font:11.5px/1.6 ui-monospace,monospace;' +
  'white-space:pre-wrap;word-break:break-word}' +
  '.pv-filelist{margin:0;padding-left:18px;font-size:12px}' +
  '.pv-filelist em{font-size:10.5px;color:var(--mauth-text-faint,#94a3b8)}' +
  '.pv-foot{padding:8px;text-align:center;font-size:11px;color:var(--mauth-text-faint,#94a3b8)}' +
  '</style>';

/** 生成模板展示页预览 srcdoc（整页，自包含，可看填入假数据后的效果） */
export function buildTemplateDisplayPreview(
  tpl: VaultTemplate,
  blockDefs?: Array<{ code: string; displayHtml?: string }>
): string {
  const data = buildTemplatePreviewData(tpl);
  // blocks 声明优先（与详情页 / 新建页同口径：enabled + order）；老模板回落 detailSections
  const blocks = tpl.blocks?.length ? [...tpl.blocks].sort((a, b) => a.order - b.order) : null;

  let html = PREVIEW_CSS + BLOCK_DISPLAY_CSS + '<div class="pv">';
  html += renderBuiltinBlock(
    'layout-overview',
    asDisplayData(tpl, data),
    coverFlowOf(tpl),
    displayHtmlOf(blockDefs, 'layout-overview')
  );
  html += '<div class="pv-note">[提示] 这是用假数据渲染的展示页预览，不会写入数据库；实际效果以条目详情页为准。</div>';

  if (blocks) {
    for (const block of blocks) {
      if (!block.enabled || block.code === 'layout-overview') continue;
      html += renderBlockBody(block.code, tpl, data, displayHtmlOf(blockDefs, block.code));
    }
  } else {
    for (const key of tpl.detailSections ?? []) {
      if (key === 'gallery' || key === 'liveHtml') continue;
      html +=
        '<section class="pv-sec"><h2>' +
        escapeHtml(SECTION_LABELS[key] || key) +
        ` <code>${escapeHtml(key)}</code></h2>` +
        renderDetailSection(key, tpl, data) +
        '</section>';
    }
  }

  // Markdown 槽位：与详情页 mdslots 同源，只渲染有内容的
  for (const slot of tpl.slots ?? []) {
    if (slot.type !== 'markdown' && slot.ui !== 'markdown') continue;
    const text = data.slotContents[slot.key] ?? '';
    if (!text.trim()) continue;
    html +=
      '<section class="pv-sec"><h2>' +
      escapeHtml(slot.label || slot.key) +
      ' <code>markdown</code></h2>' +
      `<div class="pv-md">${renderMarkdown(text)}</div></section>`;
  }

  html += '<div class="pv-foot">模板预览 · 假数据 · 不写库</div></div>';

  return (
    buildSandboxBootstrap({
      data: { files: data.files, slotContents: data.slotContents, meta: data.meta },
      token: 'tpl-preview',
      blockCode: tpl.code || 'template-preview',
      blockVersion: 1,
      mode: 'display'
    }) + html
  );
}

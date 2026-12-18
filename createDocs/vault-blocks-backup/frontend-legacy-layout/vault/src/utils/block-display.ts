/**
 * 内置积木「显示组件」预览渲染器
 *
 * 只吃假数据，输出与详情页积木同一套结构/类名的 HTML 片段，供 sandbox srcdoc 使用。
 * [!] 不是整页：每个函数只渲染一块积木，模板预览按 blocks 顺序逐块拼装。
 * [!] 样式变量都带 fallback：srcdoc iframe 不继承父页 CSS 变量。
 *
 * @author yijiu2025
 * @since 2026-12-12
 */
import { templateBlockName, templateBlockIcon, iconSvg } from './template-blocks';
import { readBlockMeta } from './meta-blocks';

export interface DisplayFile {
  role: string;
  name: string;
  mime: string;
  url: string;
}

export interface BlockDisplayData {
  files: DisplayFile[];
  text: string;
  meta: Record<string, unknown>;
  title?: string;
  summary?: string;
  tags?: string[];
  publicId?: string;
}

const BUILTIN_CODES = new Set([
  'layout-overview',
  'layout-specbar',
  'layout-structure',
  'layout-prompt',
  'layout-files',
  'layout-meta'
]);

export function isBuiltinBlockCode(code: string): boolean {
  return BUILTIN_CODES.has(code);
}

function esc(raw: string): string {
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

function obj(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}
function arr(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value)
    ? (value.filter(x => x && typeof x === 'object' && !Array.isArray(x)) as Record<string, unknown>[])
    : [];
}
function txt(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** 封面流样式：与 coverFlowStyleOf 同一闭集 */
function flowClass(flow: string): string {
  const allowed = new Set(['coverflow', 'grid', 'row', 'stack']);
  return `bd-flow--${allowed.has(flow) ? flow : 'coverflow'}`;
}

/** 概况积木：身份 + 预览图封面流（与详情页 cover / preview 同构） */
function renderOverview(data: BlockDisplayData, flow: string): string {
  const images = data.files.filter(f => f.url && (f.mime.startsWith('image/') || f.role === 'preview'));
  const cover = data.files.find(f => f.role === 'cover' && f.url) || images[0];
  const tags = (data.tags ?? []).slice(0, 6);
  const slides = images
    .map((file, i) => {
      const offset = i - Math.floor(images.length / 2);
      const transform =
        flow === 'grid' || flow === 'row'
          ? ''
          : `transform:translate(-50%,-50%) translateX(${offset * 62}px) translateZ(${
              Math.abs(offset) * -70
            }px) rotateY(${offset * -18}deg) scale(${1 - Math.abs(offset) * 0.08});opacity:${
              1 - Math.abs(offset) * 0.18
            };z-index:${10 - Math.abs(offset)}`;
      return (
        `<div class="bd-slide${offset === 0 ? ' is-active' : ''}" style="${transform}">` +
        `<div class="bd-cardface"><img src="${esc(file.url)}" alt="${esc(file.name)}"></div></div>`
      );
    })
    .join('');
  return (
    '<section class="bd-overview">' +
    `<h1 class="bd-title">${esc(data.title || '示例条目')}</h1>` +
    `<p class="bd-summary">${esc(data.summary || '一句话介绍：这块积木显示条目的身份与预览图。')}</p>` +
    '<div class="bd-meta">' +
    `<div class="bd-taglist">${tags.map(t => `<span class="bd-tag">#${esc(t)}</span>`).join('')}</div>` +
    `<span class="bd-pid"><b>PUBLICID</b> <code>${esc(data.publicId || 'PREVIEW000')}</code></span>` +
    '</div>' +
    (cover ? `<div class="bd-cover"><img src="${esc(cover.url)}" alt="示例封面"></div>` : '') +
    (slides ? `<div class="bd-stage"><div class="bd-flow ${flowClass(flow)}">${slides}</div></div>` : '') +
    '</section>'
  );
}

/** 规格速览积木：4 张指标卡 */
function renderSpecbar(data: BlockDisplayData): string {
  const meta = readBlockMeta(data.meta, 'layout-specbar');
  const raw = arr(meta.specbar);
  let cards = raw.map(x => ({ label: txt(x.label), value: txt(x.value) })).filter(x => x.label || x.value);
  if (!cards.length) {
    const structure = readBlockMeta(data.meta, 'layout-structure');
    const canvas = obj(structure.canvas);
    const grid = obj(structure.grid);
    cards = [
      { label: '画布比例', value: txt(canvas.ratio) },
      { label: '栅格轨道', value: txt(grid.columns) },
      { label: '断点', value: txt(canvas.breakpoint) },
      { label: '主题', value: arr(canvas.themes).map(txt).filter(Boolean).join(' / ') }
    ].filter(x => x.value);
  }
  return (
    '<div class="bd-specbar">' +
    cards
      .slice(0, 4)
      .map(x => `<div class="bd-spec"><em>${esc(x.label)}</em><strong>${esc(x.value)}</strong></div>`)
      .join('') +
    '</div>'
  );
}

/** 结构图积木：按真实 meta 字段渲染规格表 */
function renderStructure(data: BlockDisplayData): string {
  const m = readBlockMeta(data.meta, 'layout-structure');
  const canvas = obj(m.canvas);
  const grid = obj(m.grid);
  const ratios = arr(m.ratios);
  const place = obj(m.place);
  const tracks = arr(place.tracks);
  const collapse = arr(m.collapse);
  const asserts = arr(m.assert);
  const rows: Array<[string, string]> = [
    ['技术', arr(m.tech).map(txt).filter(Boolean).join(' / ')],
    ['画布', [txt(canvas.ratio), txt(canvas.breakpoint), txt(canvas.scaleMethod)].filter(Boolean).join(' · ')],
    ['栅格', [txt(grid.columns), txt(grid.rows), txt(grid.note)].filter(Boolean).join(' · ')],
    [
      '比例',
      ratios
        .map(x => `${txt(x.element)} ${txt(x.w)}×${txt(x.h)}`)
        .filter(Boolean)
        .join(' · ')
    ],
    [
      '放置树',
      tracks
        .map(x => txt(x.label) || txt(x.id))
        .filter(Boolean)
        .join(' → ')
    ],
    ['断点', collapse.map(x => `${txt(x.at)} ${txt(x.track)} ${txt(x.note)}`).join(' · ')],
    ['断言框', asserts.length ? `${asserts.length} 块：${asserts.map(x => txt(x.label) || txt(x.id)).join('、')}` : ''],
    ['场景', txt(m.useCase)]
  ];
  return (
    '<table class="bd-table"><tbody>' +
    rows
      .filter(row => row[1])
      .map(row => `<tr><th>${esc(row[0])}</th><td>${esc(row[1])}</td></tr>`)
      .join('') +
    '</tbody></table>'
  );
}

/** 复刻提示词 */
function renderPrompt(data: BlockDisplayData): string {
  const prompt = txt(readBlockMeta(data.meta, 'layout-prompt').prompt).trim();
  return `<pre class="bd-pre">${esc(prompt || '（示例：把这份版式结构交给其他 AI 复刻）')}</pre>`;
}

/** 文件清单 */
function renderFiles(data: BlockDisplayData): string {
  return data.files.length
    ? `<ul class="bd-files">${data.files.map(f => `<li> ${esc(f.name)} <em>${esc(f.role)}</em></li>`).join('')}</ul>`
    : '<p class="bd-empty">（示例：暂无文件）</p>';
}

/** 结构化字段（meta 原文） */
function renderMeta(data: BlockDisplayData): string {
  return `<pre class="bd-pre">${esc(JSON.stringify(data.meta, null, 2))}</pre>`;
}

/**
 * 从积木自带的 display.html 提取可内联进预览页的片段
 *
 * display.html 是完整 HTML 文档（含 <html>/<style>/<script>），直接塞进预览页会破坏结构。
 * 这里只取 <body> 内的内容：脚本读 window.__VAULT_DATA__（预览 bootstrap 已注入），
 * 自带 CSS 用 <style> 一并带出（srcdoc 作用域内，不污染宿主）。
 *
 * @param html 积木 display.html 全文
 * @returns body 片段（含内联 style）；无 body 时返回空串
 */
export function inlineBlockDisplay(html: string): string {
  if (!html || typeof html !== 'string') return '';
  const bodyMatch = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  if (!bodyMatch) return '';
  let body = bodyMatch[1];
  // display.html 的 head 里那段 <style> 一并内联，保证积木自带样式生效
  const styleMatch = html.match(/<style[^>]*>([\s\S]*?)<\/style>/i);
  const style = styleMatch ? `<style>${styleMatch[1]}</style>` : '';
  // 去掉文档里对 vaultReady 的调用：预览页是单一 sandbox，不需要每块都报 ready
  body = body.replace(/if\s*\(window\.vaultReady\)\s*window\.vaultReady\(\);?/g, '');
  return style + body;
}

/** 渲染一块内置积木（只输出该块），未知编码给通用占位 */
export function renderBuiltinBlock(code: string, data: BlockDisplayData, flow = 'coverflow', customHtml = ''): string {
  // 积木自带展示片段优先：body 自带完整的 .bd-block 结构，直接返回不再包裹，真正自治
  const injected = inlineBlockDisplay(customHtml);
  if (injected) return injected;
  const head =
    '<header class="bd-head"><span class="bd-icon">' +
    iconSvg(templateBlockIcon(code as Parameters<typeof templateBlockIcon>[0])) +
    '</span><strong>' +
    esc(templateBlockName(code as Parameters<typeof templateBlockName>[0])) +
    '</strong><code>' +
    esc(code) +
    '</code></header>';
  let body = '';
  if (code === 'layout-overview') body = renderOverview(data, flow);
  else if (code === 'layout-specbar') body = renderSpecbar(data);
  else if (code === 'layout-structure') body = renderStructure(data);
  else if (code === 'layout-prompt') body = renderPrompt(data);
  else if (code === 'layout-files') body = renderFiles(data);
  else if (code === 'layout-meta') body = renderMeta(data);
  else body = `<p class="bd-empty">${esc(code)} · 积木显示组件</p>`;
  return `<section class="bd-block">${head}${body}</section>`;
}

/** 与详情页积木同款的可视样式（fallback 覆盖 srcdoc 不继承父页变量的情况） */
export const BLOCK_DISPLAY_CSS =
  '<style>' +
  '*{box-sizing:border-box}' +
  'html,body{margin:0;padding:12px}' +
  'body{font:13px/1.6 system-ui,-apple-system,"Segoe UI",sans-serif;color:var(--mauth-text-mid,#334155);background:var(--mauth-surface-2,#f8fafc)}' +
  '.bd-block{display:flex;flex-direction:column;gap:10px;padding:14px 16px;border-radius:12px;' +
  'background:var(--mauth-surface-1,#fff);border:1px solid var(--mauth-border,#e2e8f0)}' +
  '.bd-head{display:flex;align-items:center;gap:8px;color:var(--mauth-primary,#6366f1)}' +
  '.bd-head code{font:10.5px ui-monospace,monospace;color:var(--mauth-text-faint,#94a3b8);font-weight:400}' +
  '.bd-title{margin:0;font-size:20px;line-height:1.3;font-weight:700}' +
  '.bd-summary{margin:0;color:var(--mauth-text-mid,#475569)}' +
  '.bd-meta{display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:center}' +
  '.bd-taglist{display:flex;gap:6px;flex-wrap:wrap}' +
  '.bd-tag{padding:2px 9px;border-radius:999px;border:1px solid var(--mauth-border,#e2e8f0);' +
  'background:var(--mauth-surface-2,#f8fafc);color:var(--mauth-text-mid,#475569);font-size:11px}' +
  '.bd-pid{padding:3px 10px;border-radius:999px;border:1px solid color-mix(in srgb,var(--mauth-primary,#6366f1) 24%,#e2e8f0);' +
  'background:color-mix(in srgb,var(--mauth-primary,#6366f1) 6%,#fff);font-size:11px}' +
  '.bd-pid b{color:var(--mauth-primary,#6366f1);letter-spacing:.05em}' +
  '.bd-pid code{font-family:ui-monospace,monospace}' +
  '.bd-cover{height:150px;border-radius:10px;overflow:hidden;background:#e2e8f0}' +
  '.bd-cover img{width:100%;height:100%;object-fit:cover}' +
  '.bd-stage{position:relative;height:clamp(190px,30vw,320px);border:1px solid var(--mauth-border,#e2e8f0);' +
  'border-radius:10px;background:var(--mauth-surface-2,#f8fafc);overflow:hidden;perspective:1200px}' +
  '.bd-flow{position:absolute;inset:8px;transform-style:preserve-3d}' +
  '.bd-slide{position:absolute;top:50%;left:50%;width:clamp(150px,30vw,320px);aspect-ratio:4/3;' +
  'transition:transform .4s ease;transform-style:preserve-3d}' +
  '.bd-cardface{width:100%;height:100%;border-radius:12px;overflow:hidden;border:1px solid var(--mauth-border,#e2e8f0);' +
  'background:var(--mauth-surface-1,#fff);box-shadow:0 14px 30px -12px rgba(15,23,42,.25)}' +
  '.bd-slide.is-active .bd-cardface{border-color:var(--mauth-primary,#6366f1)}' +
  '.bd-cardface img{display:block;width:100%;height:100%;object-fit:contain}' +
  '.bd-flow--grid{position:static;display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:10px;transform-style:flat}' +
  '.bd-flow--grid .bd-slide,.bd-flow--row .bd-slide{position:static;width:100%;transform:none!important;opacity:1!important}' +
  '.bd-flow--row{position:static;display:flex;gap:10px;overflow-x:auto;padding:6px;transform-style:flat}' +
  '.bd-flow--row .bd-slide{flex:0 0 180px}' +
  '.bd-specbar{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px}' +
  '.bd-spec{display:flex;flex-direction:column;gap:4px;padding:10px 12px;border-radius:10px;' +
  'background:var(--mauth-surface-2,#f8fafc);border:1px solid var(--mauth-border,#e2e8f0)}' +
  '.bd-spec em{font-style:normal;font-size:10.5px;color:var(--mauth-text-faint,#94a3b8)}' +
  '.bd-spec strong{font-size:14px;word-break:break-all}' +
  '.bd-table{width:100%;border-collapse:collapse;font-size:12px}' +
  '.bd-table th,.bd-table td{padding:6px 10px;border-bottom:1px solid var(--mauth-border,#e2e8f0);text-align:left}' +
  '.bd-table th{width:96px;color:var(--mauth-text-faint,#94a3b8);font-weight:500}' +
  '.bd-pre{margin:0;padding:10px;border-radius:8px;background:var(--mauth-surface-2,#f8fafc);' +
  'font:11.5px/1.6 ui-monospace,monospace;white-space:pre-wrap;word-break:break-word}' +
  '.bd-files{margin:0;padding-left:18px;font-size:12px}' +
  '.bd-files em{font-size:10.5px;color:var(--mauth-text-faint,#94a3b8)}' +
  '.bd-empty{margin:0;color:var(--mauth-text-faint,#94a3b8);font-size:12px}' +
  '</style>';

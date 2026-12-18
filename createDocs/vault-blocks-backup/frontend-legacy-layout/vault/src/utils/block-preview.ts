/**
 * 积木预览工具：填充假数据，生成「编辑控件预览」与「内容显示预览」的 sandbox srcdoc
 *
 * 预览不依赖真实条目/文件：按积木的 ui/accept/renderer 造一组假数据，
 * 图片用内联 SVG data URL（iframe 里不发起网络请求），再走与真实渲染同一套
 * buildSandboxBootstrap 协议，保证预览效果 = 实际效果。
 *
 * @author yijiu2025
 * @since 2026-12-11
 */
import type { VaultBlock } from '@/api/types';
import { buildSandboxBootstrap } from './block-protocol';
import { BLOCK_DISPLAY_CSS, isBuiltinBlockCode, renderBuiltinBlock } from './block-display';
import { readBlockMeta, writeBlockMeta } from './meta-blocks';

export interface PreviewFile {
  role: string;
  name: string;
  mime: string;
  url: string;
}

/** 预览假数据（与 sandbox bootstrap 注入的 __VAULT_DATA__ 同形状） */
export interface PreviewData {
  files: PreviewFile[];
  text: string;
  meta: Record<string, unknown>;
  /** 允许作为 Record<string, unknown> 传给 sandbox bootstrap */
  [key: string]: unknown;
}

const MOCK_MARKDOWN =
  '# 示例说明\n\n这是一段用于预览的 **Markdown** 文本。\n\n' +
  '- 支持列表\n- 支持 `行内代码`\n\n> 预览使用假数据，不写入数据库。';

function escapeXml(raw: string): string {
  return raw.replace(/[<>&"']/g, ch => {
    const map: Record<string, string> = {
      '<': '&lt;',
      '>': '&gt;',
      '&': '&amp;',
      '"': '&quot;',
      "'": '&apos;'
    };
    return map[ch] || ch;
  });
}

/** 内联 SVG 假图（data URL，iframe sandbox 里可直接渲染，无网络请求） */
function svgDataUrl(label: string, hue: number, width = 480, height = 300): string {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">` +
    `<stop offset="0" stop-color="hsl(${hue},68%,56%)"/>` +
    `<stop offset="1" stop-color="hsl(${(hue + 55) % 360},68%,36%)"/>` +
    `</linearGradient></defs>` +
    `<rect width="100%" height="100%" fill="url(#g)"/>` +
    `<text x="50%" y="50%" fill="#ffffff" font-size="26" font-family="sans-serif" ` +
    `text-anchor="middle" dominant-baseline="middle">${escapeXml(label)}</text>` +
    `</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/**
 * 版式积木共用的结构化假 meta（新契约：积木字段收进 blocks 命名空间）
 *
 * 🔴 身份字段（title/summary/tags/publicId）不在 meta 里 —— 它们是 __VAULT_DATA__ 顶层字段
 *    （见 buildPreviewData / BlockDisplayData）。这里只用 writeBlockMeta 装积木字段，
 *    模拟真实条目的 meta.blocks 结构，让预览走与线上一致的双读路径。
 */
export function mockLayoutMeta(): Record<string, unknown> {
  let meta: Record<string, unknown> = {};
  meta = writeBlockMeta(meta, 'layout-prompt', {
    prompt: '复刻这份版式：通栏主视觉吃满宽度，右侧窄栏放信息卡；820px 以下转单列。'
  });
  meta = writeBlockMeta(meta, 'layout-specbar', {
    specbar: [
      { label: '画布比例', value: '14:9' },
      { label: '栅格轨道', value: 'repeat(12, 1fr)' },
      { label: '断点', value: '820px' },
      { label: '主题', value: 'light / dark' }
    ]
  });
  meta = writeBlockMeta(meta, 'layout-structure', {
    tech: ['HTML', 'CSS', 'container-query'],
    canvas: { ratio: '14:9', scaleMethod: 'cqw 派生 em', breakpoint: '820px', themes: ['light', 'dark'] },
    grid: { columns: 'repeat(12, 1fr)', rows: 'auto', note: '主区 8 栏 + 侧栏 4 栏' },
    ratios: [
      { element: '主卡', w: 72, h: 100, ref: 'canvas', note: '通栏主视觉' },
      { element: '右栏', w: 28, h: 100, ref: 'canvas', note: '信息列表' }
    ],
    place: {
      id: 'root',
      dir: 'column',
      gap: '16px',
      tracks: [
        { id: 'main', label: '主卡', size: '72%' },
        { id: 'side', label: '右栏', size: '28%' }
      ]
    },
    rel: [{ type: 'align', a: 'main', b: 'side', value: 'stretch', note: '顶部对齐' }],
    collapse: [{ at: 820, track: 'main / side', dir: 'row', to: 'column', gap: '12px', note: '转单列' }],
    assert: [
      { id: 'root.main', box: [0.04, 0.08, 0.7, 0.6], label: '主卡' },
      { id: 'root.side', box: [0.76, 0.08, 0.2, 0.6], label: '右栏' }
    ],
    useCase: '产品落地页首屏 / 作品集整页展示'
  });
  meta = writeBlockMeta(meta, 'layout-overview', {
    interactions: ['点击卡片居中', '左右箭头', '键盘方向键', '鼠标滚轮', '触摸横滑', '进度滑块']
  });
  return meta;
}

/** 按积木 ui/accept/renderer 造一组假数据 */
export function buildPreviewData(block: VaultBlock): PreviewData {
  const meta = mockLayoutMeta();

  // 概况积木：与详情页同构的身份 + 多张预览图（内联 SVG，不发起网络请求）
  if (block.code === 'layout-overview') {
    const images = Array.from({ length: 4 }, (_, i) => ({
      role: i === 0 ? 'cover' : 'preview',
      name: `预览图 ${i + 1}.svg`,
      mime: 'image/svg+xml',
      url: svgDataUrl(`${block.name || '预览'} ${i + 1}`, (i * 67) % 360, 560, 340)
    }));
    return {
      files: images,
      text: '',
      meta,
      title: '示例条目 · 预览',
      summary: '这是一段用于预览的假数据：标题、简介、标签与预览图都来自示例，不会写入数据库。',
      tags: ['示例标签', 'Cover Flow', '版式'],
      publicId: 'PREVIEW000'
    };
  }

  const role = block.code || 'preview';
  const multiple = Boolean(block.editor?.multiple);
  const count = multiple ? 4 : 1;
  const files: PreviewFile[] = [];

  for (let i = 0; i < count; i++) {
    const label = `${block.name || '示例'} ${i + 1}`;
    let mime = 'application/octet-stream';
    let url = '';
    if (block.ui === 'image' || String(block.accept || '').startsWith('image/')) {
      mime = 'image/svg+xml';
      url = svgDataUrl(label, (i * 67) % 360);
    } else if (block.ui === 'video') {
      mime = 'video/mp4';
    } else if (block.ui === 'audio') {
      mime = 'audio/mpeg';
    } else if (block.ui === 'model3d') {
      mime = 'model/gltf-binary';
    } else if (block.ui === 'document') {
      mime = 'application/pdf';
    } else if (block.ui === 'code') {
      mime = 'text/html';
    }
    files.push({
      role,
      name: block.ui === 'markdown' ? '示例.md' : `${label}.${extOf(mime)}`,
      mime,
      url
    });
  }

  // spec 积木不收文件：数据来自 meta 专属字段，预览里造一份同形状的结构化假数据
  if (block.ui === 'spec') {
    return { files: [], text: '', meta };
  }

  return {
    files,
    text: block.ui === 'markdown' ? MOCK_MARKDOWN : '',
    meta
  };
}

function extOf(mime: string): string {
  if (mime === 'image/svg+xml') return 'svg';
  if (mime === 'video/mp4') return 'mp4';
  if (mime === 'audio/mpeg') return 'mp3';
  if (mime === 'model/gltf-binary') return 'glb';
  if (mime === 'application/pdf') return 'pdf';
  if (mime === 'text/html') return 'html';
  return 'bin';
}

/** spec 积木显示预览：按 meta 专属字段画紧凑规格表 */
function specPreviewHtml(data: PreviewData): string {
  const obj = (v: unknown): Record<string, unknown> =>
    v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  const arr = (v: unknown): Record<string, unknown>[] =>
    Array.isArray(v)
      ? (v.filter(x => x && typeof x === 'object' && !Array.isArray(x)) as Record<string, unknown>[])
      : [];
  const txt = (v: unknown): string => (typeof v === 'string' ? v : '');
  // 结构积木字段：双读兼容老扁平 meta 与新 meta.blocks['layout-structure']
  const m = readBlockMeta(data.meta, 'layout-structure');
  const canvas = obj(m.canvas);
  const grid = obj(m.grid);
  const ratios = arr(m.ratios);
  const tracks = arr(obj(m.place).tracks);
  const rows: Array<[string, string]> = [
    [
      '技术',
      arr(m.tech)
        .map(x => txt(x))
        .filter(Boolean)
        .join(' / ')
    ],
    ['画布', [txt(canvas.ratio), txt(canvas.breakpoint)].filter(Boolean).join(' · ')],
    ['栅格', [txt(grid.columns), txt(grid.rows)].filter(Boolean).join(' · ')],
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
    [
      '断点',
      arr(m.collapse)
        .map(x => `${txt(x.at)} ${txt(x.track)} ${txt(x.note)}`)
        .join(' · ')
    ],
    ['断言框', `${arr(m.assert).length} 块`]
  ];
  return (
    '<div style="font:13px/1.6 system-ui,sans-serif;color:#334155;padding:8px">' +
    '<b style="color:#6366f1">结构缩略图 · 比例表 · 放置树 · 断点</b>' +
    '<table style="width:100%;border-collapse:collapse;margin-top:10px">' +
    rows
      .filter(row => row[1])
      .map(
        row =>
          `<tr><th style="width:80px;text-align:left;color:#94a3b8;font-weight:500;padding:4px 6px;border-bottom:1px solid #e2e8f0">${escapeXml(
            row[0]
          )}</th><td style="padding:4px 6px;border-bottom:1px solid #e2e8f0">${escapeXml(row[1])}</td></tr>`
      )
      .join('') +
    '</table></div>'
  );
}

/** 声明式显示预览（无 codeHtml 时按 renderer 造一段只读 HTML） */
function declarativeDisplayHtml(block: VaultBlock, data: PreviewData): string {
  const renderer = block.renderer || 'gallery';
  const label = escapeXml(block.name || '积木');
  const card =
    '<div style="font:13px/1.6 system-ui,sans-serif;color:#475569;border:1px dashed #cbd5e1;' +
    'border-radius:10px;padding:16px;text-align:center">' +
    `<b>${label}</b><br><span style="font-size:11px;color:#94a3b8">声明式渲染 · ${escapeXml(renderer)}</span></div>`;

  if (renderer === 'spec') {
    return specPreviewHtml(data);
  }
  if (renderer === 'gallery' && data.files.some(f => f.mime === 'image/svg+xml')) {
    const imgs = data.files
      .filter(f => f.url)
      .map(f => `<img src="${f.url}" alt="${escapeXml(f.name)}" style="height:180px;flex:none;border-radius:10px">`)
      .join('');
    return `<div style="display:flex;gap:12px;overflow-x:auto;padding:8px">${imgs}</div>`;
  }
  if (renderer === 'markdown') {
    return `<div style="font:14px/1.7 system-ui,sans-serif;color:#334155;padding:8px"><pre style="white-space:pre-wrap">${escapeXml(data.text)}</pre></div>`;
  }
  if (renderer === 'files' || renderer === 'document') {
    const items = data.files
      .map(f => `<li style="font:13px system-ui,sans-serif;color:#475569"> ${escapeXml(f.name)}</li>`)
      .join('');
    return `<ul style="list-style:none;margin:0;padding:8px">${items}</ul>`;
  }
  return card;
}

/** 内容显示预览 srcdoc：有 codeHtml 走代码片段，否则走声明式 */
export function buildBlockDisplayPreview(block: VaultBlock): string {
  const data = buildPreviewData(block);
  const html = isBuiltinBlockCode(block.code)
    ? BLOCK_DISPLAY_CSS + renderBuiltinBlock(block.code, data)
    : block.codeHtml && block.codeHtml.trim()
      ? block.codeHtml
      : declarativeDisplayHtml(block, data);
  return (
    buildSandboxBootstrap({
      data,
      token: 'preview',
      blockCode: block.code,
      blockVersion: 1,
      mode: 'display'
    }) + html
  );
}

/** 编辑控件预览 srcdoc：模拟新建页里这个积木的填写控件 */
export function buildBlockEditorPreview(block: VaultBlock): string {
  const data = buildPreviewData(block);
  const multiple = Boolean(block.editor?.multiple);
  const accept = escapeXml(block.accept || '');
  const hint = escapeXml(block.description || '按提示填写该积木内容');

  let control = '';
  if (block.ui === 'spec') {
    const fields = Array.isArray(block.editor?.fields) ? block.editor.fields : [];
    control =
      '<div style="font:12px/1.7 system-ui,sans-serif;color:#475569">' +
      '<div style="padding:8px 10px;border-radius:8px;background:#f1f5f9;margin-bottom:8px">' +
      '不传文件 —— 在新建页「专属字段」里填写，保存后由声明式渲染器生成规格图</div>' +
      (fields.length
        ? `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:8px">${fields
            .map(
              f =>
                `<div style="border:1px solid #e2e8f0;border-radius:8px;padding:8px"><b>${escapeXml(
                  String((f as Record<string, unknown>).label || '')
                )}</b><code style="display:block;font-size:11px;color:#6366f1">${escapeXml(
                  String((f as Record<string, unknown>).key || '')
                )} · ${escapeXml(String((f as Record<string, unknown>).type || 'json'))}</code></div>`
            )
            .join('')}</div>`
        : '') +
      '</div>';
  } else if (block.ui === 'markdown') {
    control =
      `<textarea style="width:100%;min-height:120px;box-sizing:border-box;border:1px solid #cbd5e1;` +
      `border-radius:8px;padding:10px;font:13px/1.6 system-ui,sans-serif;resize:vertical">${escapeXml(data.text)}</textarea>`;
  } else if (block.ui === 'image' && data.files.some(f => f.url)) {
    control = `<div style="display:flex;gap:10px;flex-wrap:wrap">${data.files
      .map(
        f =>
          `<div style="text-align:center"><img src="${f.url}" alt="${escapeXml(f.name)}" ` +
          `style="height:90px;border-radius:8px;border:1px solid #cbd5e1"><div style="font:11px system-ui;color:#64748b">${escapeXml(f.name)}</div></div>`
      )
      .join('')}</div>`;
  } else {
    control =
      `<div style="border:1px dashed #94a3b8;border-radius:10px;padding:22px;text-align:center;` +
      `color:#64748b;font:13px system-ui,sans-serif">点击选择 ${escapeXml(block.name || '文件')}<br>` +
      `<span style="font-size:11px;color:#94a3b8">${accept || '任意格式'}${multiple ? ' · 可多选' : ''}</span></div>`;
  }

  const html =
    `<div style="font:13px/1.6 system-ui,sans-serif;color:#334155;padding:6px">` +
    `<div style="display:flex;align-items:center;gap:8px;margin-bottom:8px"><b>${escapeXml(block.name || '积木')}</b>` +
    `<code style="font-size:11px;color:#6366f1">${escapeXml(block.code)}</code></div>` +
    `<p style="margin:0 0 10px;font-size:12px;color:#64748b">${hint}</p>` +
    control +
    `</div>`;

  return (
    buildSandboxBootstrap({
      data,
      token: 'preview',
      blockCode: block.code,
      blockVersion: 1,
      mode: 'editor'
    }) + html
  );
}

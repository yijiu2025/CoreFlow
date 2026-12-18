/**
 * 积木预览数据：按积木自身的数据契约（fieldSchema / fileSlots / sampleValues）
 * 生成一份「假条目」数据，供预览时构造真实 ItemViewContext 用真实组件渲染。
 *
 * 数据来源优先级：
 *   1. `sampleValues` 里声明的 JSON 样例（`sampleValues.files` 为示例文件清单；
 *      其余键为 `other` 字段样例，或对象形式的场景样例取第一组）；
 *   2. 未声明样例时按 fileSlots / fieldSchema 契约派生兜底假数据。
 *
 * 不依赖真实条目/文件，也不存在针对固定 code 的内置布局特判 —— 图片用内联
 * SVG data URL。组件本身不感知「预览」：拿到的是与详情页同构的 ctx。
 *
 * @author yijiu2025
 * @since 2026-12-11
 */
import type { VaultBlock, VaultFieldSchema } from '@/api/types';

export interface PreviewFile {
  role: string;
  index: number;
  name: string;
  mime: string;
  size: number;
  updatedAt: string;
  url: string;
}

/** 预览假数据 */
export interface PreviewData {
  files: PreviewFile[];
  text: string;
  fields: Record<string, unknown>;
  /** 允许作为 Record<string, unknown> 传给预览组件 */
  [key: string]: unknown;
}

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

/** 内联 SVG 假图（data URL，可直接渲染，无网络请求） */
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

/** 按文件选择器类型（ui / accept）推断假文件 MIME */
function mimeFor(ui: string, accept: string): string {
  const acc = String(accept || '').toLowerCase();
  if (ui === 'image' || acc.startsWith('image/') || /\.(png|jpe?g|webp|gif|svg)/.test(acc)) return 'image/svg+xml';
  if (ui === 'video' || acc.startsWith('video/')) return 'video/mp4';
  if (ui === 'audio' || acc.startsWith('audio/')) return 'audio/mpeg';
  if (ui === 'model3d' || /\.(glb|gltf|obj|fbx|stl)/.test(acc)) return 'model/gltf-binary';
  if (ui === 'document' || acc.includes('pdf')) return 'application/pdf';
  if (ui === 'code' || /\.(html?|vue|js|ts|css)/.test(acc)) return 'text/html';
  if (acc.includes('json')) return 'application/json';
  if (acc.includes('zip')) return 'application/zip';
  return 'application/octet-stream';
}

function extOf(mime: string): string {
  if (mime === 'image/svg+xml') return 'svg';
  if (mime === 'video/mp4') return 'mp4';
  if (mime === 'audio/mpeg') return 'mp3';
  if (mime === 'model/gltf-binary') return 'glb';
  if (mime === 'application/pdf') return 'pdf';
  if (mime === 'text/html') return 'html';
  if (mime === 'application/json') return 'json';
  if (mime === 'application/zip') return 'zip';
  return 'bin';
}

/** 字段声明 → 一个示例值（只用于预览填表） */
function sampleFieldValue(field: VaultFieldSchema): unknown {
  const type = String(field.type || 'string');
  if (type === 'markdown') return '# 示例内容\n\n这是一段用于预览的 **Markdown** 文本。';
  if (type === 'text') return '示例文本内容';
  if (type === 'number') return 1;
  if (type === 'boolean') return true;
  if (type === 'color') return '#6366f1';
  if (type === 'enum') return Array.isArray(field.values) && field.values.length ? field.values[0] : '选项一';
  if (type === 'array') return [{ label: '示例项', value: '1' }];
  if (type === 'object' || type === 'json') return {};
  return field.label ? `示例${field.label}` : '示例文本';
}

/** 按积木契约造一组假数据（不依赖任何固定积木 code） */
export function buildPreviewData(block: VaultBlock): PreviewData {
  const ui = String(block.ui || 'any');
  const accept = String(block.accept || '');

  // 字段样例：sampleValues（对象）优先，其次若为「场景 → 对象」多组样例取第一组对象
  // 未声明的预览保留键（files 示例文件清单 / item 条目信息样例）不参与 other 字段
  const fields: Record<string, unknown> = {};
  const samples = block.sampleValues as Record<string, unknown> | null | undefined;
  const declaredKeys = new Set((block.fieldSchema ?? []).map(field => field?.key).filter(Boolean));
  const isReserved = (key: string): boolean => (key === 'files' || key === 'item') && !declaredKeys.has(key);
  if (samples && typeof samples === 'object' && !Array.isArray(samples)) {
    const entries = Object.entries(samples).filter(([key]) => !isReserved(key));
    const firstObj = entries.find(([, v]) => v && typeof v === 'object' && !Array.isArray(v))?.[1] as
      Record<string, unknown> | undefined;
    const isFlat = entries.every(([, v]) => v == null || typeof v !== 'object' || Array.isArray(v));
    if (isFlat) {
      for (const [key, value] of entries) fields[key] = value;
    } else if (firstObj) Object.assign(fields, firstObj);
  }
  let text = '';
  for (const field of block.fieldSchema ?? []) {
    if (!field?.key) continue;
    if (fields[field.key] === undefined) fields[field.key] = sampleFieldValue(field);
    if (field.type === 'markdown' && typeof fields[field.key] === 'string') text = String(fields[field.key]);
    if (field.type === 'text' && !text && typeof fields[field.key] === 'string') text = String(fields[field.key]);
  }

  const files = sampleFiles(block);

  return { files, text, fields };
}

/** 示例文件默认更新时间（JSON 未写 updatedAt 时用） */
const PREVIEW_FILE_UPDATED_AT = '2026-12-17T10:00:00';
/** 示例文件默认体积（JSON 未写 size 时用） */
const PREVIEW_FILE_DEFAULT_SIZE = 245760;

/**
 * 取积木的示例文件清单（真实条目 files 同构，供预览上下文填充）
 *
 * 优先读 `sampleValues.files`（JSON 样例，角色/名称/类型/大小/时间均可写）；
 * 未声明时按 fileSlots / fieldSchema 契约派生兜底假文件。图片类型给内联 SVG。
 *
 * @param block 积木定义
 * @returns 示例文件数组
 */
export function sampleFiles(block: VaultBlock): PreviewFile[] {
  const ui = String(block.ui || 'any');
  const accept = String(block.accept || '');
  const samples = block.sampleValues as Record<string, unknown> | null | undefined;
  const raw =
    samples &&
    typeof samples === 'object' &&
    !Array.isArray(samples) &&
    Array.isArray((samples as Record<string, unknown>).files)
      ? ((samples as Record<string, unknown>).files as unknown[])
      : null;
  if (raw) {
    return raw
      .filter((f): f is Record<string, unknown> => Boolean(f) && typeof f === 'object' && !Array.isArray(f))
      .map((f, i) => {
        const mime = String(f.mime || 'application/octet-stream');
        const name = String(f.name || `示例文件-${i + 1}.${extOf(mime)}`);
        const label = name.replace(/\.[^.]+$/, '');
        const size = Number(f.size);
        return {
          role: String(f.role || ''),
          index: Number.isInteger(Number(f.index)) ? Number(f.index) : i,
          name,
          mime,
          size: Number.isFinite(size) && size >= 0 ? size : PREVIEW_FILE_DEFAULT_SIZE,
          updatedAt: String(f.updatedAt || PREVIEW_FILE_UPDATED_AT),
          url:
            /^image\//.test(mime) || /^data:image\//.test(String(f.url || ''))
              ? String(f.url || svgDataUrl(label, (i * 67) % 360))
              : String(f.url || '')
        };
      });
  }

  const files: PreviewFile[] = [];
  const slots = Array.isArray(block.fileSlots) ? block.fileSlots : [];
  const push = (role: string, label: string, mime: string, seed: number): void => {
    files.push({
      role,
      index: files.length,
      name: `${label}.${extOf(mime)}`,
      mime,
      size: PREVIEW_FILE_DEFAULT_SIZE,
      updatedAt: PREVIEW_FILE_UPDATED_AT,
      url: mime === 'image/svg+xml' ? svgDataUrl(label, seed % 360) : ''
    });
  };
  if (slots.length) {
    slots.forEach((fs, idx) => {
      const slotAccept = String(fs.accept || accept || '');
      const mime = mimeFor(ui, slotAccept);
      const count = fs.multiple ? 4 : 1;
      for (let i = 0; i < count; i++) {
        const label = `${block.name || fs.label || fs.slot || '示例'} ${idx + 1}${count > 1 ? '-' + (i + 1) : ''}`;
        push(String(fs.role || fs.slot || 'attachment'), label, mime, i * 67 + idx * 23);
      }
    });
  } else if (!(block.fieldSchema ?? []).length) {
    const count = block.editor?.multiple ? 4 : 1;
    const mime = mimeFor(ui, accept);
    for (let i = 0; i < count; i++) {
      push(String(block.code || 'preview'), `${block.name || '示例'} ${i + 1}`, mime, i * 67);
    }
  }
  return files;
}

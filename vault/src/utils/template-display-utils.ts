/**
 * 模板管理页展示辅助（纯函数）
 *
 * 从 standard/templates/index.vue 拆出：来源徽标、控件名、HTML 规则切换、枚举文本、JSON 解析。
 * 不依赖组件实例；组件通过 import 使用，保持与拆分前逐字一致的行为。
 *
 * @author yijiu2025
 * @since 2026-12-12
 */
import { createLogger } from 'wb-logkit';
import type { VaultTemplate, VaultTemplateSlot } from '@/api/types';

const log = createLogger('vault:template-display-utils');

export function sourceBadge(tpl: VaultTemplate): string {
  if (tpl.source === 'builtin') return tpl.overridden ? '内置·已覆写' : '内置文件';
  return '自定义';
}

/** 展示控件中文名（积木的选项与已存槽位都用它） */
const UI_LABELS: Record<string, string> = {
  image: '图片',
  code: '源码',
  video: '视频',
  audio: '音频',
  model3d: '3D 模型',
  document: '文档',
  any: '任意文件',
  markdown: 'Markdown 文本'
};

export function uiLabel(ui: string | undefined): string {
  return UI_LABELS[ui || 'image'] || ui || '图片';
}

export function hasHtmlRule(slot: VaultTemplateSlot): boolean {
  return Boolean(slot.onPick?.some(r => r.whenExt.includes('html')));
}

export function toggleHtmlRule(slot: VaultTemplateSlot, checked: boolean): void {
  if (!checked) {
    delete slot.onPick;
    return;
  }
  const metaPatch: Record<string, unknown> =
    slot.role === 'cover' ? { cover: { type: 'html' } } : { cover: { animated: true } };
  slot.onPick = [{ whenExt: ['html', 'htm'], setMeta: metaPatch }];
}

export function enumValuesText(field: { values?: string[] }): string {
  return (field.values ?? []).join(', ');
}

export function setEnumValues(field: { values?: string[] }, raw: string): void {
  field.values = raw
    .split(/[,，]/)
    .map(s => s.trim())
    .filter(Boolean);
}

/** 解析 JSON 对象；录入中语法未闭合时返回 fallback，不打断编辑 */
export function parseJsonObject(raw: string, fallback: Record<string, unknown>): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : fallback;
  } catch (err) {
    log.warn('meta JSON 解析失败（录入中），保留草稿', { err });
    return fallback;
  }
}

export function blockSourceBadge(block: { source?: string; overridden?: boolean }): string {
  if (block.source === 'builtin') return block.overridden ? '内置·已覆写' : '内置文件';
  if (block.source === 'file') return '文件';
  return '自定义';
}

/** 积木渲染器选项（积木库展示用） */
export const RENDERER_OPTIONS = [
  { value: 'gallery', label: '图集 / 封面流' },
  { value: 'iframe', label: 'HTML 沙箱运行' },
  { value: 'video', label: '视频播放器' },
  { value: 'audio', label: '音频播放器' },
  { value: 'model3d', label: '3D 模型预览' },
  { value: 'document', label: '文档列表' },
  { value: 'markdown', label: 'Markdown 原文' },
  { value: 'files', label: '文件清单' },
  { value: 'spec', label: '规格图（结构/比例/断点）' },
  { value: 'custom', label: '自定义代码片段' }
];

/** 积木编辑弹窗 · 控件类型选项 */
export const UI_OPTIONS = [
  { value: 'image', label: '图片' },
  { value: 'code', label: '源码' },
  { value: 'video', label: '视频' },
  { value: 'audio', label: '音频' },
  { value: 'model3d', label: '3D 模型' },
  { value: 'document', label: '文档' },
  { value: 'any', label: '任意文件' },
  { value: 'markdown', label: 'Markdown 文本' },
  { value: 'spec', label: '规格图（读 meta）' }
];

/** 积木编辑弹窗 · 分组选项 */
export const GROUP_OPTIONS = [
  { value: 'visual', label: '视觉' },
  { value: 'code', label: '代码' },
  { value: 'media', label: '媒体' },
  { value: 'model3d', label: '3D' },
  { value: 'doc', label: '文档' },
  { value: 'other', label: '其他' }
];

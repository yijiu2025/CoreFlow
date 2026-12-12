/**
 * 新建页槽位展示辅助（纯函数）
 *
 * 从 ItemCreate.vue 拆出：槽位中文名、控件文案、编辑 UI 声明与文本域参数。
 * 不依赖组件实例与响应式状态；需要模板级 fallback 的函数由调用方显式传入。
 *
 * @author yijiu2025
 * @since 2026-12-12
 */
import { createLogger } from 'wb-logkit';
import { roleBlock } from '@/constants/vault';

const log = createLogger('vault:item-create-slot');
import type { SlotState } from '@/theme/views/new';

/** 槽位的控件中文名（版式只渲染，不认识 constants） */
export function slotBlockLabel(slot: SlotState): string {
  if (slot.type === 'markdown') return 'Markdown 原文';
  if (slot.role === 'meta') return '专属字段';
  return roleBlock(slot.role).name;
}

const SLOT_UI_LABELS: Record<string, string> = {
  image: '图片',
  code: '源码',
  video: '视频',
  audio: '音频',
  model3d: '3D 模型',
  document: '文档',
  any: '任意文件',
  markdown: 'Markdown 文本',
  spec: '规格图'
};

export function slotUiLabel(slot: SlotState): string {
  return SLOT_UI_LABELS[slot.ui || 'image'] || slot.ui || '图片';
}

/** 声明式优先：积木 editor.fields[0].label 决定按钮文案，没有则用控件名 */
export function slotPickerLabel(slot: SlotState): string {
  const fields = slot.editor?.fields;
  if (Array.isArray(fields) && fields.length) {
    const first = fields[0] as Record<string, unknown>;
    if (typeof first?.label === 'string' && first.label.trim()) return first.label.trim();
  }
  return slotUiLabel(slot);
}

/** 槽位卡排版：积木/槽位声明优先，其次调用方传入的模板级 fallback */
export function slotEditorLayout(slot: SlotState, fallbackLayout: unknown): string {
  if (typeof slot.editor?.layout === 'string') return slot.editor.layout;
  return typeof fallbackLayout === 'string' ? fallbackLayout : 'vertical';
}

export function slotEditorClass(slot: SlotState, fallbackLayout: unknown): string {
  const layout = slotEditorLayout(slot, fallbackLayout);
  return ['horizontal', 'grid', 'coverflow', 'row', 'stack'].includes(layout) ? `slot--${layout}` : '';
}

/** 同 role 是否允许多个文件（后端已支持同 role 多文件） */
export function slotIsMultiple(slot: SlotState): boolean {
  return Boolean(slot.editor?.multiple);
}

export function slotTextareaRows(slot: SlotState): number {
  const minHeight = slot.editor?.minHeight;
  return typeof minHeight === 'number' ? Math.max(4, Math.round(minHeight / 24)) : 6;
}

export function slotTextareaPlaceholder(slot: SlotState): string {
  return typeof slot.editor?.placeholder === 'string' ? slot.editor.placeholder : slot.hint || '写 Markdown 原文…';
}

/**
 * 解析 meta 文本为对象；录入中 JSON 未闭合时返回空对象（不打断编辑）
 * @param raw 原始文本
 * @returns 对象或空对象
 */
export function parseMetaObject(raw: string): Record<string, unknown> {
  if (!raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch (err) {
    log.warn('meta 解析失败，返回空对象', { err });
    return {};
  }
}

/** 同一份文件不重复挂到同一个槽位（按 名字+大小+修改时间 判同） */
export function sameFile(a: File, b: File): boolean {
  return a.name === b.name && a.size === b.size && a.lastModified === b.lastModified;
}

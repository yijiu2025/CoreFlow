/**
 * 模板管理页展示辅助（纯函数）
 *
 * 从 standard/templates/index.vue 拆出：来源徽标、JSON 解析。
 * 不依赖组件实例；组件通过 import 使用。
 *
 * @author yijiu2025
 * @since 2026-12-12
 */
import { createLogger } from 'wb-logkit';

const log = createLogger('vault:template-display-utils');

/** 解析 JSON 对象；录入中语法未闭合时返回 fallback，不打断编辑 */
export function parseJsonObject(raw: string, fallback: Record<string, unknown>): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : fallback;
  } catch (err) {
    log.warn('JSON 解析失败（录入中），保留草稿', { err });
    return fallback;
  }
}

/** 积木来源徽标：内置（种子同步）/ 自定义（管理员新建） */
export function blockSourceBadge(block: { source?: string }): string {
  return block.source === 'builtin' ? '内置' : '自定义';
}

/** 积木编辑弹窗 · 分组选项 */
export const GROUP_OPTIONS = [
  { value: 'visual', label: '视觉' },
  { value: 'code', label: '代码' },
  { value: 'media', label: '媒体' },
  { value: 'model3d', label: '3D' },
  { value: 'doc', label: '文档' },
  { value: 'other', label: '其他' }
];

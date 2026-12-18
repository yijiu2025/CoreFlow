/**
 * 条目详情页 · 编辑表单纯逻辑
 *
 * 从 ItemDetail.vue 拆出：标签拆分等纯表单逻辑。
 *
 * @author yijiu2025
 * @since 2026-12-12
 */

/** 标签拆分：按逗号/顿号/空白切，去空去重，单个 ≤40 字、最多 30 个 */
export function parseTags(text: string): string[] {
  const out: string[] = [];
  for (const raw of String(text ?? '').split(/[,，、\s]+/)) {
    const tag = raw.trim().slice(0, 40);
    if (!tag || out.includes(tag)) continue;
    out.push(tag);
    if (out.length >= 30) break;
  }
  return out;
}

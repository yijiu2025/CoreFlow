/**
 * 条目积木位读取（新契约唯一入口）
 *
 * 后端条目详情返回 `item.blocks[] = [{ code, name, other, files }]`，
 * 旧版的 `item.meta` / `item.slotContents` 已从数据库与接口彻底删除。
 * 所有展示 / 编辑层读积木字段一律走这里，不再经 meta 视图层转手。
 *
 * @author yijiu2025
 * @since 2026-12-16
 */
import type { VaultBlockData, VaultItem } from '@/api/types';

type BlockLike = Pick<VaultBlockData, 'code' | 'other'> | null | undefined;

/** 取某个积木的 `other`（未绑定 / 无数据返回空对象） */
export function blockOther(blocks: ReadonlyArray<BlockLike> | null | undefined, code: string): Record<string, unknown> {
  if (!Array.isArray(blocks)) return {};
  const hit = blocks.find(block => block && block.code === code);
  const other = hit?.other;
  return other && typeof other === 'object' && !Array.isArray(other) ? (other as Record<string, unknown>) : {};
}

/** 取条目详情里某个积木的 `other` */
export function itemBlockOther(item: VaultItem | null | undefined, code: string): Record<string, unknown> {
  return blockOther(item?.blocks, code);
}

/**
 * 找某个键落在哪个积木的 `other` 里（流水线展示用；找不到返回 null）
 *
 * 新契约下同一字段键按模板的 fieldSchema 归属某个积木，键本身不再全局唯一；
 * 旧槽位未声明积木时按顺序扫，取第一个命中的积木。
 */
export function findBlockKey(
  blocks: ReadonlyArray<BlockLike> | null | undefined,
  key: string
): { code: string; value: unknown } | null {
  if (!Array.isArray(blocks)) return null;
  for (const block of blocks) {
    if (!block?.code) continue;
    const other = block.other;
    if (other && typeof other === 'object' && !Array.isArray(other) && key in other) {
      return { code: block.code, value: (other as Record<string, unknown>)[key] };
    }
  }
  return null;
}

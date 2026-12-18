/**
 * 积木预览数据辅助（旧版式积木预览的 meta 命名空间读写）
 *
 * 仅服务于 `block-preview.ts` / `block-display.ts` 的离线预览 mock：
 * 把若干积木字段收进 `meta.blocks[code]` 命名空间，读出时按积木认领的键过滤。
 * 条目真实数据已迁移到 `item.blocks[]`（见 `utils/item-blocks.ts`），新代码不要再使用本文件。
 *
 * @author yijiu2025
 * @since 2026-12-13
 */
import type { TemplateBlockCode } from '@/api/types';

/** 预览 mock 中积木 → 认领字段键（仅供 block-preview / block-display 使用） */
export const BLOCK_META_FIELDS: Readonly<Record<string, readonly string[]>> = {
  'layout-overview': ['interactions', 'replicatePrompt', 'params', 'autoPlay', 'visual', 'usage'],
  'layout-specbar': ['specbar'],
  'layout-structure': ['tech', 'canvas', 'grid', 'ratios', 'place', 'rel', 'collapse', 'assert', 'useCase'],
  'layout-prompt': ['prompt']
};

export const META_BLOCKS_KEY = 'blocks';

type MetaObject = Record<string, unknown>;

function asObject(value: unknown): MetaObject {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as MetaObject) : {};
}

function blocksOf(meta: unknown): MetaObject {
  return asObject(asObject(meta)[META_BLOCKS_KEY]);
}

/** 读某积木的字段（新结构 meta.blocks[code] 优先，顶层同名旧键兜底） */
export function readBlockMeta(meta: unknown, code: TemplateBlockCode | string): MetaObject {
  const ns = blocksOf(meta)[code];
  const fields = BLOCK_META_FIELDS[code] ?? [];
  const flat = asObject(meta);
  const out: MetaObject = {};
  for (const key of fields) {
    if (ns && typeof ns === 'object' && !Array.isArray(ns) && key in (ns as MetaObject)) {
      out[key] = (ns as MetaObject)[key];
    } else if (key in flat) {
      out[key] = flat[key];
    }
  }
  return out;
}

/** 把一组字段写进积木命名空间（只改 meta.blocks[code]，并从顶层移除同名旧键） */
export function writeBlockMeta(meta: unknown, code: TemplateBlockCode | string, values: MetaObject): MetaObject {
  const next: MetaObject = { ...asObject(meta) };
  const blocks: MetaObject = { ...blocksOf(next) };
  const ns: MetaObject = { ...asObject(blocks[code]) };

  for (const [key, value] of Object.entries(values)) {
    if (value === '' || value === undefined) delete ns[key];
    else ns[key] = value;
  }

  if (Object.keys(ns).length) blocks[code] = ns;
  else delete blocks[code];

  if (Object.keys(blocks).length) next[META_BLOCKS_KEY] = blocks;
  else delete next[META_BLOCKS_KEY];

  for (const key of BLOCK_META_FIELDS[code] ?? []) delete next[key];
  return next;
}

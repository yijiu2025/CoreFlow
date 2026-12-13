/**
 * meta 契约层：固定身份段 + 封面段 + 积木段（读写单一来源）
 *
 * 🔴 背景：vault_items.meta 是自由 JSON object。历史上所有字段都**平铺**在同一层，
 *    来源混杂且职责不清：
 *      - 积木 UI 字段（specbar / canvas / place …）
 *      - AI 入库规范字段（replicatePrompt / params / interactions …）
 *      - 前端展示标记（animatedCover / coverIsHtml）
 *      - 身份字段（title / summary / tags / status）其实在顶层列，不在 meta
 *    后果：同一字段出现两处（tech 既在顶层又在 blocks）、换模板留孤儿、AI 与前端各读一套。
 *
 * 方案：把 meta 视图分三段（读写都走本文件）：
 *    meta = {
 *      identity: { name, summary, publicId, tags, status },   ← 投影自条目顶层列（不落库，避免双写漂移）
 *      cover:    { type, url, animated },                     ← type/animated 落库；url 投影自 files（不落库）
 *      blocks:   { 'layout-overview': {...}, 'layout-specbar': {...} },  ← 积木 UI + AI 描述字段
 *      templateCode / tokens / vars / docMd …                ← AI 数据契约，保持顶层
 *    }
 *
 * 🔴 identity / cover.url 是**投影**：读时从条目顶层列 / files 合成，写仍走各自的专用字段。
 *    不在 meta 里复制存储 —— 项目反复踩过「双写漂移」的坑，这里从根上避免。
 *
 * 🔴 双读兜底：老条目字段平铺在顶层（animatedCover / coverIsHtml / interactions …），
 *    readCover / readBlockMeta 自动回落到老键。老数据不迁移也能照常显示。
 *
 * 🔴 字段归属唯一来源：BLOCK_META_FIELDS 必须与各 blocks/<code>/manifest.json 的
 *    editor.fields[].key 一致；layout-overview 额外认领 AI 描述字段（无 UI，由「专属字段」写入）。
 */
import type { TemplateBlockCode } from '@/api/types';

/** 绑定了 meta 字段的积木 → 它认领的键（与 block manifest editor.fields 同源） */
export const BLOCK_META_FIELDS: Readonly<Record<string, readonly string[]>> = {
  // 概况积木：身份/封面流展示 + AI 描述字段（interactions 有读点，其余供 AI/API 读取）
  'layout-overview': ['interactions', 'replicatePrompt', 'params', 'autoPlay', 'visual', 'usage'],
  'layout-specbar': ['specbar'],
  'layout-structure': ['tech', 'canvas', 'grid', 'ratios', 'place', 'rel', 'collapse', 'assert', 'useCase'],
  'layout-prompt': ['prompt']
};

export const META_BLOCKS_KEY = 'blocks';
/** 固定身份段键（投影，不落库） */
export const META_IDENTITY_KEY = 'identity';
/** 封面段键（落库 type/animated；url 投影） */
export const META_COVER_KEY = 'cover';

type MetaObject = Record<string, unknown>;

/** 身份段投影所需的最小条目形状（与 VaultItem 顶层列对齐） */
export interface IdentitySource {
  title?: string;
  summary?: string;
  publicId?: string;
  tags?: string[];
  status?: string;
}

/** 封面段投影所需的最小文件形状 */
export interface CoverFileSource {
  role?: string;
  url?: string;
  name?: string;
}

export interface VaultMetaIdentity {
  name: string;
  summary: string;
  publicId: string;
  tags: string[];
  status: string;
}

export interface VaultMetaCover {
  /** 封面类型：image（图片）| html（自包含 HTML 动效封面）| 空（无封面） */
  type: 'image' | 'html' | '';
  /** 资源地址：投影自 files 的 cover/preview，不落库进 meta */
  url: string;
  /** 展示图是否为动效（老 meta.animatedCover） */
  animated: boolean;
}

function asObject(value: unknown): MetaObject {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as MetaObject) : {};
}

function boolOr(value: unknown, fallback = false): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

/** 取 meta.blocks 容器（没有就空对象，不改原值） */
function blocksOf(meta: unknown): MetaObject {
  return asObject(asObject(meta)[META_BLOCKS_KEY]);
}

/**
 * 读某积木的字段（双读：新结构优先，老扁平字段回落）
 *
 * 老条目字段平铺在顶层，新条目在 meta.blocks[code] 里。
 * 两者合并——新结构里有的键优先，没有的键从顶层补，保证迁移期不丢数据。
 */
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

/** 读某积木的单个字段 */
export function readBlockField(meta: unknown, code: TemplateBlockCode | string, key: string): unknown {
  return readBlockMeta(meta, code)[key];
}

/**
 * 把一组字段写进积木命名空间（只改 meta.blocks[code]，不碰其它键）
 *
 * 传入的 meta 可以是 null/undefined；返回新对象（不改入参）。
 * 同时从**顶层移除**这些键——迁移后不再留两份，避免双写漂移。
 */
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

/** 删除整个积木命名空间（积木被移除/停用时调用） */
export function deleteBlockNamespace(meta: unknown, code: TemplateBlockCode | string): MetaObject {
  const next: MetaObject = { ...asObject(meta) };
  const blocks: MetaObject = { ...blocksOf(next) };
  delete blocks[code];
  if (Object.keys(blocks).length) next[META_BLOCKS_KEY] = blocks;
  else delete next[META_BLOCKS_KEY];
  for (const key of BLOCK_META_FIELDS[code] ?? []) delete next[key];
  return next;
}

/**
 * 归一老 meta：把顶层的积木字段搬进 meta.blocks（迁移/首次编辑时调用）
 *
 * 不在命名空间里的键（模板 metaFields、templateCode、tokens）原样保留在顶层。
 * 幂等：已经是新结构的条目再跑一次结果不变。
 */
export function normalizeMetaShape(meta: unknown): MetaObject {
  const next: MetaObject = { ...asObject(meta) };
  const blocks: MetaObject = { ...blocksOf(next) };

  for (const [code, fields] of Object.entries(BLOCK_META_FIELDS)) {
    const flat = asObject(meta);
    const ns: MetaObject = { ...asObject(blocks[code]) };
    let moved = false;
    for (const key of fields) {
      if (!(key in ns) && key in flat) {
        ns[key] = flat[key];
        moved = true;
      }
    }
    if (moved) blocks[code] = ns;
    for (const key of fields) delete next[key];
  }

  if (Object.keys(blocks).length) next[META_BLOCKS_KEY] = blocks;
  else delete next[META_BLOCKS_KEY];
  return next;
}

/** 是否已是新结构（有 meta.blocks 且至少一个命名空间） */
export function isNamespaced(meta: unknown): boolean {
  return Object.keys(blocksOf(meta)).length > 0;
}

/* ───────────────────── 封面段 ───────────────────── */

/**
 * 读封面段（双读：新 meta.cover 优先，老顶层标记回落）
 *
 * url 只从 meta.cover.url 读；展示层要拿真实资源地址请用 metaViewOf（投影 files）。
 */
export function readCover(meta: unknown): VaultMetaCover {
  const flat = asObject(meta);
  const own = asObject(flat[META_COVER_KEY]);
  let type: VaultMetaCover['type'] = '';
  if (own.type === 'image' || own.type === 'html') type = own.type;
  else if (boolOr(flat.coverIsHtml)) type = 'html';
  else if (typeof flat.cover === 'string' && flat.cover) type = 'image';
  return {
    type,
    url: typeof own.url === 'string' ? own.url : '',
    animated: own.animated !== undefined ? boolOr(own.animated) : boolOr(flat.animatedCover)
  };
}

/**
 * 写封面段（写 meta.cover，清掉顶层老标记）
 *
 * 只覆盖传入的键，避免「换封面只改 isHtml 却把 animated 洗掉」。
 */
export function writeCover(meta: unknown, patch: Partial<VaultMetaCover>): MetaObject {
  const next: MetaObject = { ...asObject(meta) };
  const cover: MetaObject = { ...(asObject(next[META_COVER_KEY]) as MetaObject), ...readCover(next) };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    if (value === '' && (key === 'type' || key === 'url')) delete cover[key];
    else cover[key] = value;
  }
  if (Object.keys(cover).length) next[META_COVER_KEY] = cover;
  else delete next[META_COVER_KEY];
  // 老顶层标记清掉：已搬进 cover 段，留着会出现两处且互相打架
  delete next.animatedCover;
  delete next.coverIsHtml;
  return next;
}

/* ───────────────────── 契约视图 ───────────────────── */

/**
 * 合成完整的 meta 契约视图：identity（投影顶层列）+ cover（投影 files）+ blocks + 其余契约字段
 *
 * 🔴 这是给「展示层 / AI 读 meta」用的只读视图；不要把它整体写回 meta ——
 *    identity 与 cover.url 是投影值，写回会造成双写漂移。写请走 writeCover / writeBlockMeta，
 *    身份字段走条目专用接口（title/summary/tags/status）。
 */
export function metaViewOf(meta: unknown, entry: IdentitySource & { files?: CoverFileSource[] }): MetaObject {
  const base = normalizeMetaShape(meta);
  const identity: VaultMetaIdentity = {
    name: entry.title ?? '',
    summary: entry.summary ?? '',
    publicId: entry.publicId ?? '',
    tags: Array.isArray(entry.tags) ? entry.tags : [],
    status: entry.status ?? ''
  };
  const cover = readCover(base);
  const files = Array.isArray(entry.files) ? entry.files : [];
  const coverFile =
    files.find(f => f && f.role === 'cover' && typeof f.url === 'string' && f.url) ||
    files.find(f => f && typeof f.url === 'string' && f.url);
  if (coverFile) {
    cover.url = String(coverFile.url);
    if (!cover.type) cover.type = coverFile.role === 'source' ? 'html' : 'image';
  }
  return { ...base, [META_IDENTITY_KEY]: identity, [META_COVER_KEY]: cover };
}

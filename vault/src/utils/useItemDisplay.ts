/**
 * 条目详情页 · 展示用派生值
 *
 * 从 ItemDetail.vue 拆出：品类/状态/可见性文案、面包屑、meta 摊平与原文。
 * 依赖的响应式状态由 options 注入。
 *
 * @author yijiu2025
 * @since 2026-12-12
 */
import { computed, type Ref } from 'vue';
import type { VaultCollection, VaultItem, VaultTemplate } from '@/api/types';
import type { ItemCollectionCrumb, ItemMetaRow } from '@/theme/views/item';
import { KIND_META, isVaultKind } from '@/constants/vault';
import { formatBytes, formatDateTime } from '@/utils/format';
import { pathTo } from '@/utils/tree';

export interface ItemDisplayOptions {
  item: Ref<VaultItem | null>;
  itemTemplate: Ref<VaultTemplate | null>;
  collections: Ref<VaultCollection[]>;
  hasDetailSection: (key: string) => boolean;
}

export function useItemDisplay(opts: ItemDisplayOptions) {
  const { item, itemTemplate, collections, hasDetailSection } = opts;

const kindName = computed(() => {
  const base = item.value && isVaultKind(item.value.kind) ? KIND_META[item.value.kind].name : item.value?.kind || '—';
  const tplName = itemTemplate.value?.name?.trim();
  return tplName && tplName !== base ? `${tplName} · ${base}` : base;
});

const statusText = computed(() => {
  const status = item.value?.status ?? '';
  return status === 'ready' ? '就绪' : status === 'archived' ? '已归档' : status === 'draft' ? '草稿' : status || '—';
});

/**
 * 可见性文案
 *
 * [!] 别写「可匿名读」：public 的语义是**跨用户可读**，取文件仍然要登录
 *    （`files.js` 已裁决永不落副本、永不匿名）。旧文案是从废弃方案里带过来的，
 *    写着会让用户以为可以拿链接贴到公网。
 */
const visibilityText = computed(() => (item.value?.visibility === 'public' ? '公开（同库其他人可见）' : '私有'));

/**
 * 集合路径（面包屑逐级可点）
 *
 * 用 `pathTo` 拿整条链而不是拼好的字符串：串起来之后每一级就没有 id 了，
 * 想去中间那一层只能回库浏览再自己筛。未归类时是空数组。
 */
const collectionCrumbs = computed<ItemCollectionCrumb[]>(() => {
  const id = item.value?.collectionId ?? null;
  if (id == null) return [];
  return pathTo(collections.value, id).map(node => ({ id: node.id, name: node.name }));
});

const updatedText = computed(() => formatDateTime(item.value?.updatedAt));

/**
 * 体积摘要（文件区标题右侧）
 *
 * 原来这条是 `baseRows` 里的一行「体积」。页头一句话介绍下面已经排了
 * 品类 / 状态 / 可见性 / 更新时间，再挂一张三项的基础信息表，等于把
 * 「标签」「所属集合」「体积」三个不同层级的信息拉到同一权重 —— 而
 * 所属集合在面包屑末尾、体积在文件区标题，各自都有更合适的位置。
 *
 * [!] 不写「N 个文件」：它出现在 `文件` 这个标题右边，写成「文件 2 个文件 · 126 KB」
 *    是把同一个词说了两遍。判据见 `docs/standards/ui-copy-density.md` §4。
 */
const filesSummary = computed(() => {
  const data = item.value;
  if (!data) return '';
  return `${data.files?.length ?? 0} 个 · ${formatBytes(data.totalBytes)}`;
});

/**
 * meta 摊平：标量直出、数组逗号连、对象/其余转 JSON
 *
 * 只摊一层 —— 再深就该让人看原文（`metaJson` 提供了折叠的原文）。
 *
 * @param value meta 里的一个值
 * @returns 展示文本
 */
function flatValue(value: unknown): string {
  if (value == null) return '—';
  if (typeof value === 'string') return value || '—';
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) {
    return value
      .map(entry => (typeof entry === 'object' ? JSON.stringify(entry) : String(entry)))
      .join('、');
  }
  return JSON.stringify(value);
}

/**
 * 规格区的键 —— 这些字段由「规格」区按语义渲染，不再摊进「品类专属字段」。
 *
 * `place` 是一棵十几层的轨道树，摊平成一列 JSON 串既读不懂也把整页撑走形；
 * `canvas` / `grid` 摊平是整段 `{...}`，`ratios` 8 条挤成一坨 —— 每行都超宽。
 * 它们的原文仍在页面最底部的 `metaJson` 折叠里，一处没丢。
 */
const SPEC_META_KEYS = new Set([
  'tech',
  'canvas',
  'grid',
  'ratios',
  'useCase',
  'place',
  'rel',
  'collapse',
  'assert'
]);

const metaRows = computed<ItemMetaRow[]>(() => {
  if (!hasDetailSection('metaRows')) return [];
  return Object.entries(item.value?.meta ?? {})
    .filter(([key]) => !SPEC_META_KEYS.has(key))
    .map(([key, value]) => ({
      key,
      label: key,
      value: flatValue(value)
    }));
});

const metaJson = computed(() => {
  if (!hasDetailSection('metaJson')) return '';
  const meta = item.value?.meta ?? null;
  if (!meta || Object.keys(meta).length === 0) return '';
  return JSON.stringify(meta, null, 2);
});

  return {
    kindName, statusText, visibilityText, collectionCrumbs, updatedText,
    filesSummary, flatValue, SPEC_META_KEYS, metaRows, metaJson
  };
}

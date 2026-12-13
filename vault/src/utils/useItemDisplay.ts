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
import { useTaxonomyStore } from '@/stores/taxonomy';
import { fileUrl } from '@/api/vault';
import { formatBytes, formatDateTime } from '@/utils/format';
import { pathTo } from '@/utils/tree';
import { getFileVersion } from '@/utils/cover';
import { metaViewOf, readBlockMeta } from './meta-blocks';

export interface ItemDisplayOptions {
  item: Ref<VaultItem | null>;
  itemTemplate: Ref<VaultTemplate | null>;
  collections: Ref<VaultCollection[]>;
  hasDetailSection: (key: string) => boolean;
}

export function useItemDisplay(opts: ItemDisplayOptions) {
  const { item, itemTemplate, collections, hasDetailSection } = opts;
  const taxonomy = useTaxonomyStore();

  const kindName = computed(() => {
    const base =
      item.value && taxonomy.isVaultKind(item.value.kind)
        ? taxonomy.kindName(item.value.kind)
        : item.value?.kind || '—';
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
      return value.map(entry => (typeof entry === 'object' ? JSON.stringify(entry) : String(entry))).join('、');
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
  const SPEC_META_KEYS = new Set(['tech', 'canvas', 'grid', 'ratios', 'useCase', 'place', 'rel', 'collapse', 'assert']);

  /**
   * 本条目 `meta` 里实际存在的结构化字段名。
   *
   * 新结构下这些字段住在 `meta.blocks['layout-structure']`，老条目在顶层。
   * 用 readBlockMeta 双读，版式不写死字段清单 —— 换一套模板自动跟着变。
   */
  const structuredMetaKeys = computed(() =>
    [...SPEC_META_KEYS].filter(key => readBlockMeta(item.value?.meta, 'layout-structure')[key] !== undefined)
  );

  const metaRows = computed<ItemMetaRow[]>(() => {
    if (!hasDetailSection('metaRows')) return [];
    return (
      Object.entries(item.value?.meta ?? {})
        // `blocks` 是命名空间容器，整坨 JSON 摊平成一列读不懂 —— 原文在 metaJson 折叠里
        .filter(([key]) => !SPEC_META_KEYS.has(key) && key !== 'blocks')
        .map(([key, value]) => ({
          key,
          label: key,
          value: flatValue(value)
        }))
    );
  });

  /**
   * meta 契约视图（identity 投影 + cover 投影 + blocks + 顶层 AI 契约）
   *
   * 🔴 这是给「结构化字段（meta）· 供 AI 读取复刻」面板用的**只读视图**：
   *    identity 取条目顶层列、cover.url 取 files，都是投影值，不落库。
   *    用户要核对数据库原文请用页面上的「查看接口原文」—— 那里显示原始 API 信封。
   *    编辑入口（metaToText(data.meta)）读的是原始 meta，绝不用本视图回写，避免双写漂移。
   */
  const metaContractView = computed(() => {
    const data = item.value;
    if (!data) return null;
    return metaViewOf(data.meta, {
      title: data.title,
      summary: data.summary,
      publicId: data.publicId,
      tags: data.tags,
      status: data.status,
      files: (data.files ?? []).map(f => ({
        role: f.role,
        name: f.name,
        url: fileUrl(data.publicId, f.role, f.index ?? 0, getFileVersion(data.publicId, f.role))
      }))
    });
  });

  const metaJson = computed(() => {
    if (!hasDetailSection('metaJson')) return '';
    const meta = metaContractView.value;
    if (!meta || Object.keys(meta).length === 0) return '';
    return JSON.stringify(meta, null, 2);
  });

  return {
    kindName,
    statusText,
    visibilityText,
    collectionCrumbs,
    updatedText,
    filesSummary,
    flatValue,
    SPEC_META_KEYS,
    structuredMetaKeys,
    metaRows,
    metaJson
  };
}

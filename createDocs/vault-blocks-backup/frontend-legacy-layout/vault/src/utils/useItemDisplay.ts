/**
 * 条目详情页 · 展示用派生值
 *
 * 从 ItemDetail.vue 拆出：品类/可见性文案、面包屑、meta 摊平与原文。
 * 依赖的响应式状态由 options 注入。
 *
 * @author yijiu2025
 * @since 2026-12-12
 */
import { computed, type Ref } from 'vue';
import type { VaultCollection, VaultItem, VaultTemplate } from '@/api/types';
import type { ItemCollectionCrumb, ItemMetaRow } from '@/theme/views/item';
import { fileUrl } from '@/api/vault';
import { formatBytes, formatDateTime } from '@/utils/format';
import { pathTo } from '@/utils/tree';
import { getFileVersion } from '@/utils/cover';
import { blockOther } from './item-blocks';
import { visibilityMeta } from './visibility';

export interface ItemDisplayOptions {
  item: Ref<VaultItem | null>;
  itemTemplate: Ref<VaultTemplate | null>;
  collections: Ref<VaultCollection[]>;
  hasDetailSection: (key: string) => boolean;
}

export function useItemDisplay(opts: ItemDisplayOptions) {
  const { item, itemTemplate, collections, hasDetailSection } = opts;

  /**
   * 品类展示名（模板即类别）
   *
   * 唯一来源是条目绑定的模板名；旧实现先拿已删除的 `taxonomy.kinds` 闭集翻译
   * `item.kind` 再拼模板名，两处早就不一致了。现在只读模板名，取不到时回落 `—`。
   */
  const kindName = computed(() => itemTemplate.value?.name?.trim() || '—');

  /**
   * 可见性三档文案（词表见 `utils/visibility.ts`）
   *
   * 后端只有 public / vip_only / admin_only 三档（`private` 早已废弃），
   * 顶栏只放短标签（`公开` / `高级会员` / `仅管理员`），完整解释进 `visibilityHint`
   * 当 title；别写「可匿名读」——public 是**跨用户可读**，取文件仍需登录。
   */
  const visibilityView = computed(() => visibilityMeta(item.value?.visibility));
  const visibilityText = computed(() => visibilityView.value.short);
  const visibilityHint = computed(() => visibilityView.value.hint);
  const visibilityTone = computed(() => visibilityView.value.tone);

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
   * 本条目结构积木里实际存在的结构化字段名。
   *
   * 字段住在 `item.blocks[].other`（结构积木），不再有全局 meta；
   * 版式不写死字段清单 —— 换一套模板自动跟着变。
   */
  const structuredMetaKeys = computed(() =>
    [...SPEC_META_KEYS].filter(key => blockOther(item.value?.blocks, 'layout-structure')[key] !== undefined)
  );

  const metaRows = computed<ItemMetaRow[]>(() => {
    if (!hasDetailSection('metaRows')) return [];
    const rows: ItemMetaRow[] = [];
    for (const block of item.value?.blocks ?? []) {
      const other = block.other && typeof block.other === 'object' ? block.other : {};
      for (const [key, value] of Object.entries(other)) {
        if (SPEC_META_KEYS.has(key) || value === '' || value == null) continue;
        rows.push({
          key: `${block.code}.${key}`,
          label: key,
          value: flatValue(value)
        });
      }
    }
    return rows;
  });

  /**
   * 结构化字段契约视图（identity 投影 + 各积木 other/files）
   *
   * 🔴 这是给「结构化字段 · 供 AI 读取复刻」面板用的**只读视图**：
   *    identity 取条目顶层列，各积木数据直接列 `blocks[code] = { name, other, files }`。
   *    用户要核对数据库原文请用页面上的「查看接口原文」—— 那里显示原始 API 信封。
   */
  const metaContractView = computed(() => {
    const data = item.value;
    if (!data) return null;
    const blocks: Record<string, unknown> = {};
    for (const block of data.blocks ?? []) {
      if (!block?.code) continue;
      blocks[block.code] = {
        name: block.name || block.code,
        other: block.other ?? {},
        files: (block.files ?? []).map(file => ({
          role: file.role,
          slot: file.slot ?? '',
          index: file.index ?? 0,
          name: file.name ?? '',
          url: fileUrl(data.publicId, file.role, file.index ?? 0, getFileVersion(data.publicId, file.role))
        }))
      };
    }
    return {
      identity: {
        name: data.title,
        summary: data.summary,
        publicId: data.publicId,
        tags: data.tags ?? []
      },
      templateCode: itemTemplate.value?.code ?? '',
      blocks
    };
  });

  const metaJson = computed(() => {
    if (!hasDetailSection('metaJson')) return '';
    const meta = metaContractView.value;
    if (!meta || Object.keys(meta).length === 0) return '';
    return JSON.stringify(meta, null, 2);
  });

  return {
    kindName,
    visibilityText,
    visibilityHint,
    visibilityTone,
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

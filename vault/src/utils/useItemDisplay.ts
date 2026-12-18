/**
 * 条目详情页 · 展示用派生值
 *
 * 从 ItemDetail.vue 拆出：品类、面包屑、体积摘要。
 * 依赖的响应式状态由 options 注入。
 *
 * @author yijiu2025
 * @since 2026-12-12
 */
import { computed, type Ref } from 'vue';
import type { VaultCollection, VaultItem, VaultTemplate } from '@/api/types';
import type { ItemCollectionCrumb } from '@/theme/views/item';
import { formatBytes } from '@/utils/format';
import { pathTo } from '@/utils/tree';

export interface ItemDisplayOptions {
  item: Ref<VaultItem | null>;
  itemTemplate: Ref<VaultTemplate | null>;
  collections: Ref<VaultCollection[]>;
}

export function useItemDisplay(opts: ItemDisplayOptions) {
  const { item, itemTemplate, collections } = opts;

  /**
   * 品类展示名（模板即类别）
   *
   * 唯一来源是条目绑定的模板名；旧实现先拿已删除的 `taxonomy.kinds` 闭集翻译
   * `item.kind` 再拼模板名，两处早就不一致了。现在只读模板名，取不到时回落 `—`。
   */
  const kindName = computed(() => itemTemplate.value?.name?.trim() || '—');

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

  /**
   * 体积摘要（文件区标题右侧）
   *
   * [!] 不写「N 个文件」：它出现在 `文件` 这个标题右边，写成「文件 2 个文件 · 126 KB」
   *    是把同一个词说了两遍。判据见 `docs/standards/ui-copy-density.md` §4。
   */
  const filesSummary = computed(() => {
    const data = item.value;
    if (!data) return '';
    return `${data.files?.length ?? 0} 个 · ${formatBytes(data.totalBytes)}`;
  });

  return {
    kindName,
    collectionCrumbs,
    filesSummary
  };
}

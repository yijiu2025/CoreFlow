/**
 * 库浏览 · 画廊派生与层级转场（纯前端视图状态）
 *
 * 从 `standard/library/index.vue` 拆出：把 `ctx`（宿主结论）组装成结果区要画的
 * 格子列表（集合入口 / 条目二选一）与层级转场动画标记；不发起请求、不写业务口径。
 *
 * @author yijiu2025
 * @since 2026-12-17
 */
import { computed, ref, watch, type ComputedRef, type Ref } from 'vue';
import type { LibraryTreeRow, LibraryViewContext } from '@/theme/views/library';
import type { GalleryCollectionItem, GalleryItem } from './types';

export interface LibraryGalleryApi {
  /** 画廊格子列表（当前层全是集合入口或全是条目，不混排） */
  galleryItems: ComputedRef<GalleryItem[]>;
  /** 层级切换动画方向（in = 下钻，out = 回跳） */
  galleryAnim: Ref<'' | 'in' | 'out'>;
  /** 每次层级变化 +1，作为画廊容器的 key 强制重放入场 */
  galleryKey: Ref<number>;
  /** 是否可以返回上一级 */
  canGoBack: ComputedRef<boolean>;
  /** 返回上一级（与面包屑共用容器函数） */
  goBack(): void;
  /** 下钻到某集合 */
  drillCollection(id: number): void;
  /** 侧栏首行「全部资源 / 精选」 */
  allRow: ComputedRef<LibraryTreeRow | undefined>;
  /** 一级集合（depth 0） */
  rootRows: ComputedRef<LibraryTreeRow[]>;
  /** 集合总数（侧栏「集合树管理」右侧计数） */
  collectionCount: ComputedRef<number>;
  /** 当前选中集合的祖先链 id 集合（决定侧栏哪一支展开） */
  pathIds: ComputedRef<Set<number>>;
  /** 某个集合的直接子集合 */
  childrenOf(id: number): LibraryTreeRow[];
}

/**
 * 组装库浏览的视图派生状态
 *
 * @param ctx 库浏览版式上下文（宿主容器构造）
 * @returns 画廊数据与层级转场 API
 */
export function useLibraryGallery(ctx: LibraryViewContext): LibraryGalleryApi {
  const { tree, crumb, cards, searching, featured, unfiled, selectFeatured, selectCollection } = ctx;

  /** 当前层所在的集合 id；`null` = 顶层「精选」 */
  const currentCollectionId = computed<number | null>(() => {
    const tail = crumb.value[crumb.value.length - 1];
    return tail ? tail.id : null;
  });

  /** 当前层的容器卡片 = 当前集合的直接子集合（树是扁平三层表） */
  const childCollections = computed<GalleryCollectionItem[]>(() =>
    tree.value
      .filter(row => row.id !== null && row.parentId === currentCollectionId.value)
      .map(row => ({
        type: 'collection' as const,
        key: `collection-${row.id}`,
        id: row.id as number,
        name: row.name,
        count: row.count,
        depth: row.depth,
        cover: row.cover || '',
        coverType: row.coverType || '',
        coverPosition: row.coverPosition || '',
        docMd: row.docMd || ''
      }))
  );

  /** 当前层是否有子集合（决定画集合入口还是条目格子） */
  const hasChildren = computed(() => childCollections.value.length > 0);

  /**
   * 结果区口径切换：普通浏览且当前层有子集合时画集合入口；
   * 搜索态 / 未归类 / 精选态画条目（内容靠搜索展示）。
   */
  const showCollectionTiles = computed(
    () => !featured.value && !searching.value && !unfiled.value && hasChildren.value
  );

  /** 同构小格子：当前层要么全是集合入口，要么全是条目，不混排 */
  const galleryItems = computed<GalleryItem[]>(() => {
    if (showCollectionTiles.value) return childCollections.value;
    return cards.value.map(card => ({
      type: 'leaf' as const,
      key: `item-${card.publicId}`,
      card
    }));
  });

  /** 导航栈序列化：只用来判定「下钻 / 回跳 / 同层切换」 */
  const crumbKey = computed(() => crumb.value.map(node => node.id).join('/'));
  const galleryAnim = ref<'' | 'in' | 'out'>('');
  const galleryKey = ref(0);
  const lastCrumbDepth = ref(crumb.value.length);
  const lastCrumbKey = ref(crumbKey.value);

  watch(crumbKey, () => {
    const depth = crumb.value.length;
    if (depth > lastCrumbDepth.value) galleryAnim.value = 'in';
    else if (depth < lastCrumbDepth.value) galleryAnim.value = 'out';
    else galleryAnim.value = crumbKey.value === lastCrumbKey.value ? '' : 'in';

    lastCrumbDepth.value = depth;
    lastCrumbKey.value = crumbKey.value;
    galleryKey.value += 1;
  });

  /** 顶层不可返回；集合层返回父级，一级集合 / 未归类返回顶层（精选） */
  const canGoBack = computed(() => crumb.value.length > 0 || unfiled.value);

  /** 返回上一级（与面包屑回跳共用容器函数） */
  function goBack(): void {
    if (unfiled.value) {
      selectFeatured();
      return;
    }
    const depth = crumb.value.length;
    if (!depth) return;
    const parent = depth > 1 ? crumb.value[depth - 2] : null;
    // 顶层现在是「精选」而不是「全部资源」，所以从一级集合返回要回精选视图
    if (parent) selectCollection(parent.id);
    else selectFeatured();
  }

  /** 下钻到某集合（容器负责重算 crumb / cards） */
  function drillCollection(id: number): void {
    selectCollection(id);
  }

  /** 侧栏首行（`tree` 的第一行，`id === null`，即「全部资源 / 精选」） */
  const allRow = computed(() => tree.value[0]);

  /** 一级集合（depth 0，排除首行） */
  const rootRows = computed(() => tree.value.filter(row => row.id !== null && row.depth === 0));

  /** 集合总数（侧栏「集合树管理」右侧的数字） */
  const collectionCount = computed(() => Math.max(0, tree.value.length - 1));

  /** 当前选中集合的祖先链 id 集合（含自己）：决定侧栏哪一支展开 */
  const pathIds = computed(() => new Set(crumb.value.map(node => node.id)));

  /** 某个集合的直接子集合 */
  function childrenOf(id: number): LibraryTreeRow[] {
    return tree.value.filter(row => row.id !== null && row.parentId === id);
  }

  return {
    galleryItems,
    galleryAnim,
    galleryKey,
    canGoBack,
    goBack,
    drillCollection,
    allRow,
    rootRows,
    collectionCount,
    pathIds,
    childrenOf
  };
}

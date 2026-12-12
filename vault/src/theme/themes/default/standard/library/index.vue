<script setup lang="ts">
/**
 * 库浏览 · 版式（桌面端）
 *
 * 只渲染 `ctx`：筛选值、卡片封面 URL、结果口径文案都由容器算好。本文件里没有
 * 任何请求、路由跳转或"要不要筛"的判断 —— 连"去集合树"都是 `ctx.goCollections()`，
 * 版式不 import vue-router（主题包要能脱离本仓的路由表单独跑）。
 *
 * === 这一版改了什么（按设计稿）===
 *   ① **删掉整块页头**。上一版是「LIBRARY · 你的可读资源 / 库浏览 / 大搜索框 /
 *      刷新 / 上传新建 / 口径副标题」六件套占掉一屏的 1/5，而它承载的信息量是
 *      「你已经在库浏览页了」—— 顶栏已经说过一次。现在顶部只剩一行：
 *      品类胶囊 + 一个紧凑搜索。
 *   ② **品类从侧栏搬到顶部横排**（设计稿第 4 张）。9 个品类在 268px 侧栏里要换行
 *      三次、每行两个，扫读成本极高；横排一列看全，选中态也更清楚。
 *      （这一行随后整块删除：库里实际只有一种 kind，它只渲染出一枚孤零零的胶囊，
 *      看起来像 bug。手机端的「筛选」按钮移进了结果区表头。）
 *   ③ **侧栏从「筛选器」改成「导航视图」**（设计稿第 2 张）。上一版侧栏把
 *      「品类 / 集合 / 标签」三组并列，用户看不出哪组是"我在哪"、哪组是"筛什么"。
 *      现在：视图导航（库浏览 / 集合树管理）→ 一级集合 → 标签 → 底部主 CTA。
 *   ④ **新增「未归类 (null)」一行**：一条集合都没挂的条目。清理库时最常问的就是
 *      这句，上一版只能靠导出数据自己算。
 *   ⑤ 子集合不再由结果区顶部的 tab 条承接，改为在侧栏当前路径下缩进展开；
 *      面包屑与「已选条件」胶囊整块删除 —— 筛选值本来就在各自的控件上亮着
 *      （集合在侧栏、标签在标签区、关键词在搜索框），再列一遍只是让用户
 *      认两处、点两处才知道自己筛了什么。
 *   ⑥ **结果区改成分形下钻画廊**：集合 = 容器卡片（点它 `selectCollection(id)`
 *      进入下一级同构画廊），条目 = 叶子卡片（点它 `openItem()` 打开详情）。
 *      导航栈直接复用 `crumb`，面包屑/返回按钮都走容器已有的选择函数；
 *      层级切换用纯 CSS zoom-in/out 动效，卡片阵列是 Flex 流式折行。
 *
 * 本地状态只有**纯展示**的三项：
 *   · `filtersOpen` —— 手机端筛选抽屉的开合；
 *   · `brokenCovers` —— 图片加载失败的封面，回落成占位块（后端可能删过 cover
 *     文件，这里不该出现一个破图图标）。
 *   · `galleryAnim` / `galleryKey` —— 下钻方向的缩放动效与重放 key。
 *
 * @author yijiu2025
 * @since 2026-12-07
 */
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import type { LibraryCard, LibraryViewContext } from '@/theme/views/library';
const props = defineProps<{ ctx: LibraryViewContext }>();

const {
  q,
  tree,
  cards,
  searching,
  featured,
  total,
  page,
  pageCount,
  loading,
  error,
  submitSearch,
  selectFeatured,
  selectCollection,
  selectUnfiled,
  unfiled,
  unfiledCount,
  setPage,
  resetFilters,
  openItem,
  goCreate,
  goCollections,
  refresh,
  crumb,
  copyPublicId,
  copiedId,
  replaceCover,
  replacingCover,
  updateCollection
} = props.ctx;

/** 手机端筛选抽屉 */
const filtersOpen = ref(false);

/** 封面加载失败的地址（纯展示状态） */
const brokenCovers = ref<Set<string>>(new Set());

/** 画廊里的一张卡片：集合（可下钻）或条目（打开详情） */
type GalleryItem =
  | {
      type: 'collection';
      key: string;
      id: number;
      name: string;
      count: number;
      depth: number;
      cover: string;
      coverHtml: string;
      /** 集合说明（纯文字，右键编辑时回填） */
      docMd: string;
    }
  | { type: 'leaf'; key: string; card: LibraryCard };

/**
 * 侧栏「一级集合 (Depth 0)」
 *
 * 只列第一层。子集合不铺在这里，而是**只展开当前选中路径上的那一支**
 * （见模板里的 `pathIds` / `childrenOf`）：侧栏 268px，三层全展开后每行只剩
 * 十几个像素，名字会被挤成两行 —— 想看的看不见，不想看的占满屏。
 */
const rootRows = computed(() => tree.value.filter(row => row.id !== null && row.depth === 0));

/** 「全部资源」那一行（`tree` 的首行，`id === null`） */
const allRow = computed(() => tree.value[0]);

/** 集合总数（侧栏「集合树管理」右侧的数字） */
const collectionCount = computed(() => Math.max(0, tree.value.length - 1));

/** 当前选中集合的祖先链 id 集合（含自己）：决定侧栏哪一支展开 */
const pathIds = computed(() => new Set(crumb.value.map(node => node.id)));

/** 某个集合的直接子集合（只下一层；三层分类在 268px 侧栏里再缩进会没法读） */
function childrenOf(id: number) {
  return tree.value.filter(row => row.id !== null && row.parentId === id);
}

/** 当前层所在的集合 id；`null` = 顶层「全部资源」 */
const currentCollectionId = computed<number | null>(() => {
  const tail = crumb.value[crumb.value.length - 1];
  return tail ? tail.id : null;
});

/**
 * 当前层的容器卡片 = 当前集合的直接子集合。
 * `tree` 是扁平三层表，`parentId` 已由容器算好，这里不自己拼路径。
 */
const childCollections = computed(() => {
  const parentId = currentCollectionId.value;
  return tree.value
    .filter(row => row.id !== null && row.parentId === parentId)
    .map(row => ({
      id: row.id as number,
      name: row.name,
      count: row.count,
      depth: row.depth,
      cover: row.cover || '',
      coverHtml: row.coverHtml || '',
      docMd: row.docMd || ''
    }));
});

/** 当前层是否有子集合（决定画集合入口还是条目格子） */
const hasChildren = computed(() => childCollections.value.length > 0);

/**
 * 结果区口径切换
 *
 * 🔴 普通浏览 + 当前层有子集合 → **只画集合小格子**，条目一律不直接铺
 *    （用户口径：顶层只显示集合，内容通过搜索展示，一般不直接展示）。
 *    搜索态 / 没有子集合的叶子集合 / 未归类 → 才画条目小格子。
 *    这样「卡片滑动」的条目只会在下钻到它自己那一层、或搜索命中时出现，
 *    不会再跟着「动效」父层一起显示。
 */
const showCollectionTiles = computed(() => !featured.value && !searching.value && !unfiled.value && hasChildren.value);

/** 同构小格子的数据：要么全是集合入口，要么全是条目，不再混排 */
const galleryItems = computed<GalleryItem[]>(() => {
  if (showCollectionTiles.value) {
    return childCollections.value.map(row => ({
      type: 'collection' as const,
      key: `collection-${row.id}`,
      ...row
    }));
  }
  return cards.value.map(card => ({
    type: 'leaf' as const,
    key: `item-${card.publicId}`,
    card
  }));
});

/** 导航栈的序列化结果：只用它判定「下钻 / 回跳 / 同层切换」 */
const crumbKey = computed(() => crumb.value.map(node => node.id).join('/'));

/** 层级切换方向：in = 下钻，out = 回跳 */
const galleryAnim = ref<'' | 'in' | 'out'>('');
/** 每次层级变化换 key，强制重放入场动画 */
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

/** 顶层不可返回；集合层返回父级，一级集合返回顶层 */
const canGoBack = computed(() => crumb.value.length > 0);

/** 返回上一级（与面包屑回跳共用同一个容器函数） */
function goBack(): void {
  const depth = crumb.value.length;
  if (!depth) return;
  const parent = depth > 1 ? crumb.value[depth - 2] : null;
  // 顶层现在是「精选」而不是「全部资源」，所以从一级集合返回要回精选视图
  if (parent) selectCollection(parent.id);
  else selectFeatured();
}

/** 点容器卡片：下钻到该集合（容器自己负责重算 crumb / cards） */
function drillCollection(id: number): void {
  selectCollection(id);
}

/**
 * 标记封面加载失败
 *
 * @param url 图片地址
 * @returns 无
 */
function markBroken(url: string): void {
  const next = new Set(brokenCovers.value);
  next.add(url);
  brokenCovers.value = next;
}

/** 卡片是否要画占位块 */
function showCover(url: string | null): boolean {
  return Boolean(url) && !brokenCovers.value.has(url as string);
}

/**
 * 条目封面的内联样式
 *
 * 密集格子固定方形，`cardRatio` 不参与这里的布局（否则同一行高度参差，不再是宫格）；
 * `cardBg` 在容器层已收敛成合法 CSS `url(...)`，这里原样落到 style 上当封面背景。
 */
function coverStyle(card: LibraryCard): Record<string, string> {
  return card.cardBg ? { background: card.cardBg } : {};
}

/* ── 卡片右键：换封面 ─────────────────────────────────────────────────── */

/**
 * 右键菜单的目标卡片
 *
 * 只挂在条目格子（`lib__tile--leaf`）上，集合格子不挂 —— 集合封面是另一套
 * （集合管理页），混进同一个菜单会让人以为改的是同一张图。
 * 坐标用视口坐标 + fixed 定位：菜单 Teleport 到 body，不受结果卡 overflow 裁剪。
 */
const coverMenu = ref<{ publicId: string; title: string; x: number; y: number } | null>(null);
const coverInput = ref<HTMLInputElement | null>(null);

/**
 * 待替换目标的 publicId —— 与菜单状态解耦
 *
 * 🔴 不能依赖 `coverMenu.value`：点「更换封面」时 `coverInput.click()` 派发的 synthetic
 *    click（bubbles=true）会冒泡到 document 上的 `onDocClick`，把菜单关掉。等用户选完
 *    文件、change 触发时 `coverMenu.value` 已经是 null —— 这就是「换了没反应」的根因。
 *    菜单项自己的 `@click.stop` 只挡真实用户点击的冒泡，挡不住 input 那次 synthetic
 *    click（input 在 `.lib__covermenu` 外，是 Teleport 内的兄弟节点）。
 *    所以在点菜单项时就锁定目标，change 时直接读它，不再看菜单是否还开着。
 */
const pendingCoverId = ref('');

function openCoverMenu(event: MouseEvent, card: LibraryCard): void {
  // 换封面进行中不允许再开一个菜单（避免对同一条目并发删/传）
  if (replacingCover.value) return;
  coverMenu.value = {
    publicId: card.publicId,
    title: card.title,
    x: Math.max(8, Math.min(event.clientX, window.innerWidth - 196)),
    y: Math.max(8, Math.min(event.clientY, window.innerHeight - 124))
  };
}

function closeCoverMenu(): void {
  coverMenu.value = null;
}

/** 点「更换封面」→ 锁定目标并打开文件选择框（图片封面 or HTML 动态封面都收） */
function pickCoverFile(): void {
  pendingCoverId.value = coverMenu.value?.publicId ?? '';
  coverInput.value?.click();
}

/**
 * 选完文件立即替换
 *
 * 先关菜单再发请求：菜单开着时用户继续点卡片会误以为可以重复操作。
 * 失败提示由容器写入 `error`（页头那一块），这里不另弹窗打断。
 */
async function onPickCoverFile(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = ''; // 同一个文件再选一次也能触发 change
  const targetId = pendingCoverId.value;
  pendingCoverId.value = '';
  closeCoverMenu();
  if (!file || !targetId) return;
  await replaceCover(targetId, file);
}

/** 菜单项：打开详情（复用容器动作，版式不碰路由） */
function menuOpenItem(): void {
  const target = coverMenu.value;
  closeCoverMenu();
  if (target) openItem(target.publicId);
}

/** 菜单项：复制 publicId */
function menuCopyId(): void {
  const target = coverMenu.value;
  closeCoverMenu();
  if (target) copyPublicId(target.publicId);
}

/* ── 集合卡片右键：编辑名字 / 说明 ───────────────────────────────────── */

interface CollectionMenuTarget {
  id: number;
  name: string;
  docMd: string;
  x: number;
  y: number;
}

/** 当前右键的集合卡片（与条目封面菜单分开：两套动作不混在一个菜单里） */
const collectionMenu = ref<CollectionMenuTarget | null>(null);

function openCollectionMenu(event: MouseEvent, item: Extract<GalleryItem, { type: 'collection' }>): void {
  collectionMenu.value = {
    id: item.id,
    name: item.name,
    docMd: item.docMd,
    x: Math.max(8, Math.min(event.clientX, window.innerWidth - 196)),
    y: Math.max(8, Math.min(event.clientY, window.innerHeight - 96))
  };
}

function closeCollectionMenu(): void {
  collectionMenu.value = null;
}

/** 编辑弹窗草稿：只带名字和纯文字说明，封面留给集合管理页 */
const editingCollection = ref<{ id: number; name: string; docMd: string } | null>(null);
const editSaving = ref(false);
const editError = ref('');

/** 菜单项：关菜单 → 打开编辑弹窗（用树里现值的快照回填） */
function menuEditCollection(): void {
  const target = collectionMenu.value;
  closeCollectionMenu();
  closeCoverMenu();
  if (!target) return;
  editingCollection.value = { id: target.id, name: target.name, docMd: target.docMd };
  editError.value = '';
}

/** 遮罩点击必须传函数，不能直接写表达式（v-mask-close 同款约束） */
function closeEdit(): void {
  editingCollection.value = null;
  editError.value = '';
}

/** 只点遮罩本身才关；点弹窗内部不关 */
function onEditMaskClick(event: MouseEvent): void {
  if (event.target === event.currentTarget) closeEdit();
}

/** 保存：只提交名字 + 说明，容器负责重拉目录 */
async function saveEdit(): Promise<void> {
  const target = editingCollection.value;
  if (!target || editSaving.value) return;
  const name = target.name.trim();
  if (!name) {
    editError.value = '集合名不能为空';
    return;
  }
  editSaving.value = true;
  editError.value = '';
  try {
    const ok = await updateCollection(target.id, { name, docMd: target.docMd });
    if (ok) closeEdit();
    else editError.value = error.value || '保存失败，请重试';
  } finally {
    editSaving.value = false;
  }
}

/** 弹窗开着就锁滚动 + 听 Esc；immediate 必须有（挂载时可能已开） */
let editScrollBefore = '';
let editLocked = false;
function onEditKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') closeEdit();
}
watch(
  editingCollection,
  target => {
    if (target) {
      editScrollBefore = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      editLocked = true;
      document.addEventListener('keydown', onEditKeydown);
    } else if (editLocked) {
      document.body.style.overflow = editScrollBefore;
      editLocked = false;
      document.removeEventListener('keydown', onEditKeydown);
    }
  },
  { immediate: true }
);
onBeforeUnmount(() => {
  if (editLocked) document.body.style.overflow = editScrollBefore;
  document.removeEventListener('keydown', onEditKeydown);
});

/** 点空白处 / Esc 关菜单（挂 document，菜单本身 @click.stop 不误关） */
function onDocClick(): void {
  if (coverMenu.value) closeCoverMenu();
  if (collectionMenu.value) closeCollectionMenu();
}
function onDocKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape') return;
  closeCoverMenu();
  closeCollectionMenu();
}
watch([coverMenu, collectionMenu], ([cover, collection]) => {
  if (cover || collection) {
    document.addEventListener('click', onDocClick);
    document.addEventListener('keydown', onDocKeydown);
  } else {
    document.removeEventListener('click', onDocClick);
    document.removeEventListener('keydown', onDocKeydown);
  }
});

</script>

<template>
  <div class="lib" :class="{ 'lib--drawer': filtersOpen }" data-mauth-view="default">
    <div class="lib__body">
      <!-- ① 导航视图（设计稿第 2 张）：视图导航 → 一级集合 → 标签 → 主 CTA -->
      <aside class="lib__side panel" aria-label="导航视图">
        <div class="lib__drawer-head">
          <strong>导航视图</strong>
          <button class="btn btn--ghost btn--sm" type="button" @click="filtersOpen = false">收起</button>
        </div>

        <div class="lib__side-head">
          <span class="lib__side-title">导航视图</span>
        </div>

        <nav class="lib__nav" aria-label="视图">
          <button class="lib__nav-row lib__nav-row--on" type="button" @click="resetFilters">
            <svg
              class="lib__nav-icon"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.7"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M4.5 4.5h6v6h-6z M13.5 4.5h6v6h-6z M4.5 13.5h6v6h-6z M13.5 13.5h6v6h-6z" />
            </svg>
            <span class="lib__nav-name">库浏览</span>
            <!-- 这里原本还有一个 `{{ total }}`。删掉：同一屏里「全部资源」那一行
                 已经是这个数字，分页里还有一处「共 N 条」。三个位置写同一个数，
                 用户会去比较它们是不是同一个（尤其筛选后两个数字刷新时机不同）。 -->
          </button>

          <button class="lib__nav-row" type="button" @click="goCollections">
            <svg
              class="lib__nav-icon"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.7"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M9.5 3.5h5v4h-5z M3.5 16.5h5v4h-5z M15.5 16.5h5v4h-5z M12 7.5v3 M6 16.5v-3h12v3" />
            </svg>
            <span class="lib__nav-name">集合树管理</span>
            <span class="lib__nav-n">{{ collectionCount }}</span>
          </button>
        </nav>

        <section class="lib__group">
          <div class="lib__group-head">
            <span>一级集合</span>
          </div>

          <div class="lib__rows">
            <button
              class="lib__row"
              :class="{ 'lib__row--on': allRow?.active }"
              type="button"
              @click="selectFeatured"
            >
              <svg
                class="lib__row-icon"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.7"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="M3.5 6.5h17v13h-17z M3.5 10.5h17 M7 6.5v4" />
              </svg>
              <span class="lib__row-name">精选</span>
              <span class="lib__row-n">{{ allRow?.count ?? 0 }}</span>
            </button>

            <div v-for="row in rootRows" :key="row.id ?? 0" class="lib__row-group">
              <button
                class="lib__row"
                :class="{ 'lib__row--on': row.active }"
                type="button"
                @click="selectCollection(row.id)"
              >
                <svg
                  class="lib__row-icon"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.7"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <path d="M3.5 7.2A1.7 1.7 0 0 1 5.2 5.5h4l1.8 2.3h7.8a1.7 1.7 0 0 1 1.7 1.7v9.3a1.7 1.7 0 0 1-1.7 1.7H5.2a1.7 1.7 0 0 1-1.7-1.7z" />
                </svg>
                <span class="lib__row-name">{{ row.name }}</span>
                <span class="lib__row-n">{{ row.count }}</span>
              </button>

              <!-- 子集合只在「当前选中路径」上展开一层：侧栏 268px，三层缩进后
                   名字会被挤成两行，比不显示还难读。 -->
              <template v-if="pathIds.has(row.id as number)">
                <button
                  v-for="child in childrenOf(row.id as number)"
                  :key="child.id ?? 0"
                  class="lib__row lib__row--sub"
                  :class="{ 'lib__row--on': child.active }"
                  type="button"
                  @click="selectCollection(child.id)"
                >
                  <span class="lib__row-name">{{ child.name }}</span>
                  <span class="lib__row-n">{{ child.count }}</span>
                </button>
              </template>
            </div>

            <!-- 未归类：一条集合都没挂的条目。
                 这里曾经写着「未归类 (null)」，注释还辩解说「`(null)` 告诉人
                 collection_id 是 NULL」—— 那是给写 SQL 的人看的。用户只需要知道
                 这一行是"还没归到任何集合里的那些"，`(null)` 与 `collection_id`
                 都是实现词汇。 -->
            <button
              class="lib__row"
              :class="{ 'lib__row--on': unfiled }"
              type="button"
              @click="selectUnfiled"
            >
              <svg
                class="lib__row-icon"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.7"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="M3.5 7.2A1.7 1.7 0 0 1 5.2 5.5h4l1.8 2.3h7.8a1.7 1.7 0 0 1 1.7 1.7v9.3a1.7 1.7 0 0 1-1.7 1.7H5.2a1.7 1.7 0 0 1-1.7-1.7z" />
                <path d="M9.5 13.6h5" />
              </svg>
              <span class="lib__row-name">未归类</span>
              <!-- 全库口径的条数（`catalog.totals.unfiled`），不是 `unfiled ? total : '—'`：
                   原来没选中时画横杠、选中时变成"筛选后的总数"，同一个位置两种含义。 -->
              <span class="lib__row-n">{{ unfiledCount ?? '—' }}</span>
            </button>
          </div>
        </section>

        <!-- 底部主 CTA：与顶栏那个「+ 新建入库」是同一个动作，这里只放大、加个加号。
             曾经写成「新建入库（两阶段）」—— 「两阶段」是上传流程的实现术语，
             用户走一遍就知道了，写在按钮上等于让人先学一套词再动手。 -->
        <button class="lib__cta" type="button" @click="goCreate">
          <span class="lib__cta-plus" aria-hidden="true">+</span>
          新建入库
        </button>

        <!-- 手机端抽屉的收口按钮 -->
        <button class="btn btn--primary lib__drawer-apply" type="button" @click="filtersOpen = false">
          看 {{ total }} 条结果
        </button>
      </aside>

      <!-- 抽屉遮罩（手机端） -->
      <button
        v-if="filtersOpen"
        class="lib__mask"
        type="button"
        aria-label="关闭筛选"
        @click="filtersOpen = false"
      ></button>

      <!-- ② 结果区
           整块是一张卡片，搜索行是它的表头。以前搜索行裸露在卡片上方，
           右列就从「搜索行」开始、真正的卡片再往下 44px —— 左栏卡片顶边与右列
           卡片顶边差着一整行，扫一眼就是"右边整体矮了一截"。
           搜索是这一列内容的筛选器，本来就属于这张卡，放进表头之后两列顶边齐平，
           那 44px 空档也不再存在。 -->
      <section class="lib__results panel">
        <!-- 工具行：返回 + 当前位置 + 搜索 + 刷新。
             这里曾经挂过一句「库里的全部条目 · 命中 N 条 · 共 N 个集合 · 占用 N B」——
             其中「共 N 个集合」与左侧栏同一个数字重复，「占用 N B」与"浏览库"这件事无关，
             「库里的全部条目」是在解释界面自己。命中条数在分页里已经有，整句删掉。
             （判据见 `docs/standards/ui-copy-density.md`） -->
        <div class="lib__head">
          <button
            class="lib__back"
            type="button"
            :disabled="!canGoBack"
            title="返回上一级画廊"
            @click="goBack"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="m14.5 5.5-6 6.5 6 6.5" />
            </svg>
            <span>返回</span>
          </button>

          <!-- 当前位置：箭头串起集合路径。
               🔴 精选与一级集合（前端开发等）是**并列**视图，不是它的祖先。
               原来这里把「精选」写死成第一节点，于是「精选 › 前端开发 › 组件」
               把精选伪装成前端开发的父级 —— 点它却跳到全库热门，语义全错。
               现在：在集合里只画集合自己的路径；精选态单独画一枚「精选」。
               回精选走侧栏那一行或「返回」，都不经过这条面包屑。 -->
          <nav class="lib__trail" aria-label="当前位置">
            <template v-if="crumb.length">
              <template v-for="(node, index) in crumb" :key="node.id">
                <svg v-if="index > 0" class="lib__trail-arrow" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="m9.5 5 7 7-7 7" />
                </svg>
                <button
                  class="lib__trail-node"
                  :class="{ 'lib__trail-node--on': node.current }"
                  type="button"
                  @click="selectCollection(node.id)"
                >
                  {{ node.name }}
                </button>
              </template>
            </template>
            <button v-else class="lib__trail-node lib__trail-node--on" type="button" @click="selectFeatured">
              精选
            </button>
          </nav>

          <!-- 手机端唯一的抽屉入口（侧栏在 ≤820 变抽屉）。桌面上 `display: none`。
               上一版它在品类胶囊行里，那一行整块删掉后挪到这里。 -->
          <button class="btn btn--ghost btn--sm lib__filter-toggle" type="button" @click="filtersOpen = true">
            筛选
          </button>

          <form class="lib__search" role="search" @submit.prevent="submitSearch">
            <svg
              class="lib__search-icon"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.9"
              stroke-linecap="round"
              aria-hidden="true"
            >
              <circle cx="11" cy="11" r="6.4" />
              <path d="m16 16 4.4 4.4" />
            </svg>
            <input v-model="q" class="lib__search-input" type="search" placeholder="搜标题 / 介绍 / 标签" />
            <button class="lib__search-btn" type="submit" title="搜索（回车）">搜索</button>
          </form>

          <button class="lib__refresh" type="button" :disabled="loading" @click="refresh">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M20 12a8 8 0 1 1-2.6-5.9" />
              <path d="M20 4v4.6h-4.6" />
            </svg>
          </button>
        </div>

        <!-- 失败与空库必须分开画。
             请求失败时 `cards` 也是空的，两个分支会同时成立 ⇒ 上面一行红字、下面一句
             「这个口径下没有条目 / 换个筛选」，等于把"没请求到"说成"你筛空了"，
             用户会去改筛选，越改越空。失败就只说失败，并给一个重试。 -->
        <div v-if="error" class="empty lib__empty">
          <strong>{{ error }}</strong>
          <button class="btn btn--ghost btn--sm" type="button" :disabled="loading" @click="refresh">重试</button>
        </div>

        <!-- 下面三条都带 `!error`：失败块在上面已经画过，这里再画一次"空库"就是
             把"没请求到"说成"你筛空了"。
             🔴 空/骨架一律看 `galleryItems`，不能看 `cards`：普通浏览只画集合格子，
                当前层直属条目本来就是空的（如「动效」），拿 `cards` 判空会把集合格子
                整个跳过，直接显示"这个口径下没有条目"。 -->
        <div v-if="!error && loading && !galleryItems.length" class="lib__grid">
          <div v-for="n in 12" :key="n" class="panel lib__skeleton">
            <div class="lib__skeleton-cover"></div>
            <div class="lib__skeleton-line"></div>
            <div class="lib__skeleton-line lib__skeleton-line--short"></div>
          </div>
        </div>

        <div v-else-if="!error && !galleryItems.length" class="empty lib__empty">
          <strong>这个口径下没有条目</strong>
          <button class="btn btn--ghost btn--sm" type="button" @click="goCreate">上传第一条</button>
        </div>

        <template v-else-if="!error">
          <!-- 密集入口画廊：每一层都是同一套小格子阵列。
               有子集合且非搜索 → 只画集合格子（下钻）；否则画条目格子（搜索结果 / 叶子集合）。 -->
          <div
            :key="galleryKey"
            class="lib__grid lib__gallery"
            :class="galleryAnim ? 'lib__gallery--' + galleryAnim : ''"
          >
            <template v-for="item in galleryItems" :key="item.key">
              <!-- 集合入口格子：代码生成的动态流光背景 + 四宫格图标，点它下钻 -->
              <article
                v-if="item.type === 'collection'"
                class="lib__tile lib__tile--collection"
                role="button"
                tabindex="0"
                :aria-label="`进入集合 ${item.name}`"
                @click="drillCollection(item.id)"
                @contextmenu.prevent="openCollectionMenu($event, item)"
                @keydown.enter.prevent="drillCollection(item.id)"
                @keydown.space.prevent="drillCollection(item.id)"
              >
                <div class="lib__tile-art">
                  <span class="lib__tile-flow" aria-hidden="true"></span>
                  <!-- 集合封面：coverHtml 用 sandbox iframe 跑代码，cover 用 <img>；两者都没有才画四宫格占位。
                       iframe sandbox 只给 allow-scripts —— 动效照跑，但拿不到父页 cookie/DOM。 -->
                  <template v-if="item.coverHtml">
                    <iframe
                      class="lib__tile-collection-cover"
                      :srcdoc="item.coverHtml"
                      sandbox="allow-scripts"
                      tabindex="-1"
                      aria-hidden="true"
                    ></iframe>
                  </template>
                  <img
                    v-else-if="item.cover"
                    class="lib__tile-collection-cover"
                    :src="item.cover"
                    :alt="item.name"
                    loading="lazy"
                  />
                  <span v-else class="lib__tile-icon" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
                      <rect x="3.5" y="3.5" width="7" height="7" rx="1.4" />
                      <rect x="13.5" y="3.5" width="7" height="7" rx="1.4" />
                      <rect x="3.5" y="13.5" width="7" height="7" rx="1.4" />
                      <rect x="13.5" y="13.5" width="7" height="7" rx="1.4" stroke-dasharray="2 1.6" />
                    </svg>
                  </span>
                  <span class="lib__tile-n">{{ item.count }}</span>
                </div>
                <div class="lib__tile-meta">
                  <strong class="lib__tile-name">{{ item.name }}</strong>
                  <span class="lib__tile-sub">{{ item.count }} 条内容</span>
                </div>
              </article>

              <!-- 条目格子：封面/首字 + 动态流光，点它开详情；右键可换封面 -->
              <article
                v-else
                class="lib__tile lib__tile--leaf"
                :class="{ 'lib__tile--busy': replacingCover === item.card.publicId }"
                @contextmenu.prevent="openCoverMenu($event, item.card)"
              >
                <button
                  class="lib__tile-art"
                  :style="coverStyle(item.card)"
                  type="button"
                  @click="openItem(item.card.publicId)"
                >
                  <span class="lib__tile-flow" aria-hidden="true"></span>
                  <template v-if="!item.card.cardBg">
                    <!-- 动态封面：iframe 直连文件接口（?inline=1），浏览器自己流式加载+缓存。
                         srcdoc 那套把几十 KB 源码塞进 DOM 属性的做法已删。
                         sandbox 只给 allow-scripts：动效照跑，但脚本拿不到父页 cookie/DOM。 -->
                    <iframe
                      v-if="item.card.animatedSrc"
                      class="lib__tile-html"
                      :src="item.card.animatedSrc"
                      sandbox="allow-scripts"
                      loading="lazy"
                      tabindex="-1"
                      aria-hidden="true"
                    ></iframe>
                    <!-- 动效条目兜底：小格子里循环播放代码生成的迷你封面流，不用 GIF -->
                    <div v-else-if="item.card.animatedCover" class="lib__miniflow" aria-hidden="true">
                      <span class="lib__miniflow-card"></span>
                      <span class="lib__miniflow-card"></span>
                      <span class="lib__miniflow-card"></span>
                      <span class="lib__miniflow-card"></span>
                      <span class="lib__miniflow-card"></span>
                    </div>
                    <img
                      v-else-if="showCover(item.card.coverUrl)"
                      :src="item.card.coverUrl as string"
                      :alt="item.card.title"
                      loading="lazy"
                      @error="markBroken(item.card.coverUrl as string)"
                    />
                    <span v-else class="lib__tile-ph" aria-hidden="true">{{ (item.card.title || '藏').slice(0, 1) }}</span>
                  </template>
                  <span v-if="item.card.kindName" class="lib__tile-kind">{{ item.card.kindName }}</span>
                </button>
                <div class="lib__tile-meta">
                  <strong class="lib__tile-name">{{ item.card.title }}</strong>
                  <button class="lib__tile-copy" type="button" @click="copyPublicId(item.card.publicId)">
                    {{ copiedId === item.card.publicId ? '已复制' : '复制' }}
                  </button>
                </div>
              </article>
            </template>
          </div>

          <!-- ③ 分页 / 总数：总数任何时候都显示；只有真的多页时才出翻页按钮。
               以前整个条带挂在 `pageCount > 1` 上，一页时连「共 N 条」都看不到。 -->
          <div class="lib__pager">
            <button
              v-if="pageCount > 1"
              class="btn btn--sm"
              type="button"
              :disabled="page <= 1 || loading"
              @click="setPage(page - 1)"
            >
              上一页
            </button>
            <span class="muted">
              共 {{ total }} 条<template v-if="pageCount > 1"> · 第 {{ page }} / {{ pageCount }} 页</template>
            </span>
            <button
              v-if="pageCount > 1"
              class="btn btn--sm"
              type="button"
              :disabled="page >= pageCount || loading"
              @click="setPage(page + 1)"
            >
              下一页
            </button>
          </div>
        </template>
      </section>
    </div>

    <!-- 集合卡片右键菜单：编辑名字 / 纯文字说明（封面仍在集合管理页改） -->
    <Teleport to="body">
      <div
        v-if="collectionMenu"
        class="lib__covermenu"
        :style="{ left: collectionMenu.x + 'px', top: collectionMenu.y + 'px' }"
        role="menu"
        @click.stop
      >
        <div class="lib__covermenu-title">{{ collectionMenu.name }}</div>
        <button
          class="lib__covermenu-item lib__covermenu-item--on"
          type="button"
          role="menuitem"
          @click="menuEditCollection"
        >
          编辑集合…
        </button>
      </div>
    </Teleport>

    <!-- 编辑集合弹窗：Teleport 到 body（结果卡 overflow 会裁），令牌在 documentElement 上继续生效 -->
    <Teleport to="body">
      <div v-if="editingCollection" class="lib__editmask" @click="onEditMaskClick">
        <div class="lib__editmodal" role="dialog" aria-modal="true" aria-label="编辑集合">
          <div class="lib__editmodal-head">
            <strong>编辑集合</strong>
            <button
              class="lib__editmodal-close"
              type="button"
              aria-label="关闭"
              title="关闭"
              @click="closeEdit"
            >❌</button>
          </div>
          <div class="lib__editmodal-body">
            <label class="lib__editlabel" for="lib-edit-name">集合名</label>
            <input
              id="lib-edit-name"
              v-model="editingCollection.name"
              class="input"
              maxlength="100"
              placeholder="集合名"
            />
            <label class="lib__editlabel" for="lib-edit-doc">集合说明（纯文字）</label>
            <textarea
              id="lib-edit-doc"
              v-model="editingCollection.docMd"
              class="input lib__editarea"
              rows="7"
              placeholder="写一段这个集合的说明、用法或备注…"
            ></textarea>
            <p class="lib__edithint">按原样保存和显示，不需要 Markdown 语法；上限 400KB。</p>
            <p v-if="editError" class="lib__editerror">{{ editError }}</p>
          </div>
          <div class="lib__editmodal-foot">
            <button class="btn btn--ghost btn--sm" type="button" @click="closeEdit">取消</button>
            <button
              class="btn btn--primary btn--sm"
              type="button"
              :disabled="editSaving || !editingCollection.name.trim()"
              @click="saveEdit"
            >
              {{ editSaving ? '保存中…' : '保存' }}
            </button>
          </div>
        </div>
      </div>
    </Teleport>

    <!-- 卡片右键菜单：Teleport 到 body，脱离结果卡的 overflow；
         令牌挂在 documentElement 上，所以这里继续用 --mauth-* 变量即可。
         换封面进行中整张卡片降透明度 + 禁止再点，避免并发删/传。 -->
    <Teleport to="body">
      <div
        v-if="coverMenu"
        class="lib__covermenu"
        :style="{ left: coverMenu.x + 'px', top: coverMenu.y + 'px' }"
        role="menu"
        @click.stop
      >
        <div class="lib__covermenu-title">{{ coverMenu.title }}</div>
        <button
          class="lib__covermenu-item lib__covermenu-item--on"
          type="button"
          role="menuitem"
          :disabled="Boolean(replacingCover)"
          @click="pickCoverFile"
        >
          {{ replacingCover === coverMenu.publicId ? '更换中…' : '更换封面…' }}
        </button>
        <button class="lib__covermenu-item" type="button" role="menuitem" @click="menuOpenItem">
          查看详情
        </button>
        <button class="lib__covermenu-item" type="button" role="menuitem" @click="menuCopyId">
          复制 ID
        </button>
      </div>
      <input
        ref="coverInput"
        class="lib__cover-input"
        type="file"
        accept="image/*,.html,.htm"
        @change="onPickCoverFile"
      />
    </Teleport>
  </div>
</template>

<style scoped>
.lib {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

/* 紧凑搜索：与口径文案同排，最大 260px。上一版它独占 560px 的跑道 */
.lib__search {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: 0 1 260px;
  min-width: 168px;
  height: 34px;
  padding: 0 4px 0 10px;
  border-radius: 999px;
  border: 1px solid var(--mauth-border);
  background: var(--mauth-surface);
  transition: border-color 0.15s, box-shadow 0.15s;
}

.lib__search:focus-within {
  border-color: var(--mauth-primary);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--mauth-primary) 14%, transparent);
}

.lib__search-icon {
  flex: 0 0 auto;
  width: 15px;
  height: 15px;
  color: var(--mauth-text-faint);
}

.lib__search-input {
  flex: 1 1 auto;
  min-width: 0;
  height: 100%;
  border: 0;
  outline: none;
  background: transparent;
  color: var(--mauth-text);
  font: inherit;
  font-size: 12.5px;
}

.lib__search-input::placeholder {
  color: var(--mauth-text-faint);
}

.lib__search-btn {
  flex: 0 0 auto;
  height: 26px;
  padding: 0 11px;
  border: 0;
  border-radius: 999px;
  background: color-mix(in srgb, var(--mauth-primary) 12%, transparent);
  color: var(--mauth-primary);
  font: inherit;
  font-size: 11.5px;
  font-weight: 600;
  cursor: pointer;
  transition: background-color 0.15s;
}

.lib__search-btn:hover {
  background: color-mix(in srgb, var(--mauth-primary) 20%, transparent);
}

.lib__refresh {
  display: grid;
  place-items: center;
  flex: 0 0 auto;
  width: 34px;
  height: 34px;
  border: 1px solid var(--mauth-border);
  border-radius: 999px;
  background: var(--mauth-surface);
  color: var(--mauth-text-mid);
  cursor: pointer;
  transition: color 0.15s, border-color 0.15s;
}

.lib__refresh svg {
  width: 15px;
  height: 15px;
}

.lib__refresh:hover:not(:disabled) {
  color: var(--mauth-primary);
  border-color: color-mix(in srgb, var(--mauth-primary) 34%, var(--mauth-border));
}

.lib__refresh:disabled {
  opacity: 0.45;
  cursor: default;
}

/* ── 主体：侧栏 + 结果 ────────────────────────────────────────────────── */

.lib__body {
  display: grid;
  grid-template-columns: 268px minmax(0, 1fr);
  gap: 16px;
  /* 高度占满：两列都撑到视口可用高度，别在下半屏留一大片空白 */
  align-items: stretch;
  min-height: calc(100vh - 106px);
}

/* 侧栏：桌面端吸顶，滚动时导航一直在手边；高度跟着主体撑满 */
.lib__side {
  position: sticky;
  top: 76px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 14px;
  height: calc(100vh - 106px);
  max-height: calc(100vh - 106px);
  overflow-y: auto;
}

.lib__drawer-head,
.lib__drawer-apply,
.lib__mask,
.lib__filter-toggle {
  display: none;
}

/* 侧栏分组标题行。这里曾经挂过 `/catalog` 接口路径 —— 那是给开发看的，
   用户不需要知道数据从哪个接口来，已删除（见 docs/standards/ui-copy-density.md） */
.lib__side-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  padding: 0 2px;
}

.lib__side-title {
  color: var(--mauth-text-mid);
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.04em;
}

.lib__nav {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.lib__nav-row {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  height: 38px;
  padding: 0 11px;
  border: 1px solid transparent;
  border-radius: 11px;
  background: transparent;
  color: var(--mauth-text-mid);
  font: inherit;
  font-size: 13px;
  text-align: left;
  cursor: pointer;
  transition: background-color 0.15s, color 0.15s, border-color 0.15s;
}

.lib__nav-row:hover {
  background: var(--mauth-surface-2);
  color: var(--mauth-text);
}

/* 视图导航的选中态是**实心主色胶囊**（设计稿第 2 张）：
   它是"我在哪个视图"，全局唯一，值得最重的一档视觉 */
.lib__nav-row--on {
  background: var(--mauth-primary);
  border-color: var(--mauth-primary);
  color: var(--mauth-primary-fg);
  font-weight: 600;
  box-shadow: 0 10px 20px -14px color-mix(in srgb, var(--mauth-primary) 90%, transparent);
}

.lib__nav-icon {
  flex: 0 0 auto;
  width: 16px;
  height: 16px;
  opacity: 0.9;
}

.lib__nav-name {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.lib__nav-n {
  flex: 0 0 auto;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  opacity: 0.78;
}

.lib__group {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding-top: 11px;
  border-top: 1px solid var(--mauth-border);
}

.lib__group-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  padding: 0 2px;
  color: var(--mauth-text-mid);
  font-size: 11.5px;
  letter-spacing: 0.02em;
}

.lib__rows {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

/* 一级集合与它的子集合是一组：组内沿用同样的 2px 行距，
   否则 `.lib__rows` 的 gap 只会落在组与组之间，子行会贴在一起。 */
.lib__row-group {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

/* 集合行：白底 + 主色描边 = 选中（视图导航那一行是实心主色，两者靠这个分开） */
.lib__row {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-height: 34px;
  padding: 5px 9px;
  border: 1px solid transparent;
  border-radius: 10px;
  background: transparent;
  color: var(--mauth-text-mid);
  font: inherit;
  font-size: 12.5px;
  text-align: left;
  cursor: pointer;
  transition: background-color 0.14s, color 0.14s, border-color 0.14s;
}

.lib__row:hover {
  background: var(--mauth-surface-2);
  color: var(--mauth-text);
}

.lib__row--on {
  border-color: color-mix(in srgb, var(--mauth-primary) 42%, transparent);
  background: var(--mauth-surface);
  color: var(--mauth-primary);
  font-weight: 600;
}

/* 子集合：缩进一层、字号降一档。侧栏只有 268px，三层缩进会把名字挤成两行，
   所以只展开当前选中路径的直接下一层。 */
.lib__row--sub {
  padding-left: 30px;
  font-size: 12.5px;
}

.lib__row--sub .lib__row-name {
  color: var(--mauth-text-mid);
}

.lib__row--sub.lib__row--on .lib__row-name {
  color: var(--mauth-text);
}

.lib__row-icon {
  flex: 0 0 auto;
  width: 15px;
  height: 15px;
  opacity: 0.7;
}

.lib__row--on .lib__row-icon {
  opacity: 1;
}

.lib__row-name {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.lib__row-n {
  flex: 0 0 auto;
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
  opacity: 0.66;
}

/* 底部主 CTA：渐变（主色 → 主色第二端）。与顶栏那个纯色按钮是同一个动作，
   这里多一句「两阶段」，因为侧栏是看流程的地方 */
.lib__cta {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  width: 100%;
  height: 40px;
  margin-top: 2px;
  border: 0;
  border-radius: 12px;
  background: linear-gradient(120deg, var(--mauth-primary), var(--mauth-primary-2, var(--mauth-primary)));
  color: var(--mauth-primary-fg);
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  box-shadow: 0 12px 24px -16px color-mix(in srgb, var(--mauth-primary) 95%, transparent);
  transition: transform 0.15s, box-shadow 0.15s, filter 0.15s;
}

.lib__cta:hover {
  transform: translateY(-1px);
  filter: brightness(1.05);
  box-shadow: 0 16px 28px -16px color-mix(in srgb, var(--mauth-primary) 95%, transparent);
}

.lib__cta-plus {
  font-size: 15px;
  font-weight: 400;
  line-height: 1;
  opacity: 0.9;
}

/* ── 结果区 ───────────────────────────────────────────────────────────── */

.lib__results {
  min-width: 0;
  align-self: stretch;
  /* 与左栏同一套内边距（`.lib__side` 也是 14px）。两列的外框顶边对齐之后，
     内部的第一个元素也要落在同一条基线上 —— 否则框齐了、字还是错开的。 */
  padding: 14px;
}

/* 结果卡的表头：返回 + 位置 + 搜索 + 刷新，右对齐。
   下面那条线是「控制区 / 内容区」的分界：没有它，搜索胶囊看起来就是网格里的
   一个普通元素，用户会以为它跟着卡片一起滚。 */
.lib__head {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
  flex-wrap: wrap;
  margin-bottom: 10px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--mauth-border);
}

/* 返回上一级：顶层禁用，集合层可用。与面包屑共用 selectCollection */
.lib__back {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex: 0 0 auto;
  height: 28px;
  padding: 0 9px;
  border: 1px solid var(--mauth-border);
  border-radius: 8px;
  background: var(--mauth-surface);
  color: var(--mauth-text-mid);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
  transition: color 0.15s, border-color 0.15s, background-color 0.15s;
}

.lib__back svg {
  width: 13px;
  height: 13px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.lib__back:hover:not(:disabled) {
  color: var(--mauth-primary);
  border-color: color-mix(in srgb, var(--mauth-primary) 38%, var(--mauth-border));
  background: color-mix(in srgb, var(--mauth-primary) 8%, var(--mauth-surface));
}

.lib__back:disabled {
  opacity: 0.42;
  cursor: default;
}

/* 当前位置。`margin-right: auto` 把它顶到最左，右边搜索与刷新照旧靠右 ——
   这样不用改 `.lib__head` 的 justify-content，也就不会让搜索框跳到中间去。 */
.lib__trail {
  display: flex;
  align-items: center;
  gap: 2px;
  min-width: 0;
  margin-right: auto;
  overflow: hidden;
  white-space: nowrap;
}

.lib__trail-node {
  flex: 0 1 auto;
  min-width: 0;
  padding: 3px 6px;
  border: 0;
  border-radius: 7px;
  background: none;
  color: var(--mauth-text-mid);
  font: inherit;
  font-size: 12.5px;
  cursor: pointer;
  overflow: hidden;
  text-overflow: ellipsis;
}

.lib__trail-node:hover {
  color: var(--mauth-text);
  background: color-mix(in srgb, var(--mauth-text) 7%, transparent);
}

/* 末端 = 当前所在层，不再给 hover 反馈（点了也没地方去） */
.lib__trail-node--on {
  color: var(--mauth-text);
  font-weight: 500;
  cursor: default;
}

.lib__trail-arrow {
  flex: 0 0 auto;
  width: 12px;
  height: 12px;
  fill: none;
  stroke: var(--mauth-text-faint);
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
  opacity: 0.8;
}

/* ── 分形画廊：Flex 流式网格（无新增断点，靠 flex-basis 自适应折行） ── */

.lib__grid {
  display: grid;
  /* 密集小格子：固定列宽，不随容器拉伸；同一视图内每张完全等宽等高。 */
  grid-template-columns: repeat(auto-fill, minmax(132px, 132px));
  justify-content: start;
  align-items: start;
  gap: 12px;
}

.lib__grid > * {
  width: 132px;
  max-width: 100%;
  min-width: 0;
}

/* ── 密集入口小格子 ─────────────────────────────────────────────────── */

.lib__tile {
  display: flex;
  flex-direction: column;
  min-width: 0;
  border: 1px solid var(--mauth-border);
  border-radius: 12px;
  background: var(--mauth-surface);
  overflow: hidden;
  cursor: pointer;
  transition: transform 0.16s ease, border-color 0.16s ease, box-shadow 0.16s ease;
}

.lib__tile:hover {
  transform: translateY(-2px);
  border-color: color-mix(in srgb, var(--mauth-primary) 34%, var(--mauth-border));
  box-shadow: 0 14px 28px -20px color-mix(in srgb, var(--mauth-text) 34%, transparent);
}

.lib__tile-art {
  position: relative;
  display: grid;
  place-items: center;
  width: 100%;
  aspect-ratio: 1 / 1;
  padding: 0;
  border: 0;
  overflow: hidden;
  background: color-mix(in srgb, var(--mauth-primary) 7%, var(--mauth-surface-2));
  color: var(--mauth-text);
  cursor: pointer;
}

/* 代码生成的动态背景：两团主色光斑缓慢游走，hover 加速，无需外部 GIF 资源 */
.lib__tile-flow {
  position: absolute;
  inset: -35%;
  background:
    radial-gradient(38% 38% at 32% 30%, color-mix(in srgb, var(--mauth-primary) 30%, transparent), transparent 72%),
    radial-gradient(34% 34% at 70% 66%, color-mix(in srgb, var(--mauth-primary-2, var(--mauth-primary)) 22%, transparent), transparent 72%);
  animation: libTileFlow 11s ease-in-out infinite alternate;
  pointer-events: none;
}

.lib__tile:hover .lib__tile-flow {
  animation-duration: 5s;
}

@keyframes libTileFlow {
  from {
    transform: translate3d(-5%, -4%, 0) scale(1);
  }
  to {
    transform: translate3d(5%, 5%, 0) scale(1.18);
  }
}

/* 集合封面：z-index:1 盖住流光，与条目封面同层；pointer-events:none 让点击穿透到下钻 */
.lib__tile-collection-cover {
  position: absolute;
  inset: 0;
  z-index: 1;
  width: 100%;
  height: 100%;
  border: 0;
  object-fit: cover;
  display: block;
  pointer-events: none;
}

.lib__tile--leaf .lib__tile-art img {
  position: relative;
  z-index: 1;
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
  transition: transform 0.4s cubic-bezier(0.22, 1, 0.36, 1);
}

.lib__tile--leaf:hover .lib__tile-art img {
  transform: scale(1.05);
}

.lib__tile-ph {
  position: relative;
  z-index: 1;
  font-size: 34px;
  font-weight: 700;
  color: color-mix(in srgb, var(--mauth-primary) 50%, transparent);
  user-select: none;
}

/* 迷你封面流：代码生成的循环动效预览，替代静态截图（无 GIF 依赖） */
/* 动态封面：跑条目自己的 HTML；pointer-events:none 让点击穿透到外层卡片进详情 */
.lib__tile-html {
  position: absolute;
  inset: 0;
  z-index: 1;
  width: 100%;
  height: 100%;
  border: 0;
  background: transparent;
  pointer-events: none;
}

.lib__miniflow {
  position: relative;
  z-index: 1;
  width: 100%;
  height: 100%;
  perspective: 300px;
  transform-style: preserve-3d;
}

.lib__miniflow-card {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 38%;
  height: 62%;
  margin: -31% 0 0 -19%;
  border-radius: 6px;
  box-shadow: 0 6px 18px -8px color-mix(in srgb, var(--mauth-text) 60%, transparent);
  animation: libMiniFlow 5s ease-in-out infinite;
}

.lib__miniflow-card:nth-child(1) {
  animation-delay: 0s;
  background: linear-gradient(160deg, color-mix(in srgb, var(--mauth-primary) 55%, white), var(--mauth-primary));
}
.lib__miniflow-card:nth-child(2) {
  animation-delay: -1s;
  background: linear-gradient(160deg, color-mix(in srgb, var(--mauth-primary) 80%, white), color-mix(in srgb, var(--mauth-primary) 75%, black));
}
.lib__miniflow-card:nth-child(3) {
  animation-delay: -2s;
  background: var(--mauth-primary);
}
.lib__miniflow-card:nth-child(4) {
  animation-delay: -3s;
  background: linear-gradient(160deg, color-mix(in srgb, var(--mauth-primary) 85%, black), color-mix(in srgb, var(--mauth-primary) 45%, white));
}
.lib__miniflow-card:nth-child(5) {
  animation-delay: -4s;
  background: color-mix(in srgb, var(--mauth-primary) 70%, black);
}

@keyframes libMiniFlow {
  0% {
    transform: translateX(-60px) translateZ(-26px) rotateY(50deg) scale(0.84);
    opacity: 0.35;
    z-index: 1;
  }
  14% {
    transform: translateX(0) translateZ(16px) rotateY(0) scale(1);
    opacity: 1;
    z-index: 5;
  }
  28% {
    transform: translateX(60px) translateZ(-26px) rotateY(-50deg) scale(0.84);
    opacity: 0.35;
    z-index: 1;
  }
  100% {
    transform: translateX(60px) translateZ(-26px) rotateY(-50deg) scale(0.84);
    opacity: 0.35;
    z-index: 1;
  }
}

.lib__tile-icon {
  position: relative;
  z-index: 1;
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  border-radius: 12px;
  background: color-mix(in srgb, var(--mauth-surface) 78%, transparent);
  backdrop-filter: blur(6px);
  color: var(--mauth-primary);
}

.lib__tile-icon svg {
  width: 22px;
  height: 22px;
}

.lib__tile-n,
.lib__tile-kind {
  position: absolute;
  z-index: 2;
  top: 6px;
  padding: 2px 7px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--mauth-surface) 82%, transparent);
  backdrop-filter: blur(6px);
  white-space: nowrap;
}

.lib__tile-n {
  right: 6px;
  color: var(--mauth-primary);
  font-size: 10.5px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.lib__tile-kind {
  left: 6px;
  color: var(--mauth-text-mid);
  font-size: 10px;
}

.lib__tile-meta {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  padding: 8px 9px 9px;
}

.lib__tile-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  font-weight: 600;
  line-height: 1.35;
}

.lib__tile-sub,
.lib__tile-copy {
  color: var(--mauth-text-faint);
  font-size: 10.5px;
}

.lib__tile-copy {
  align-self: flex-start;
  padding: 0;
  border: 0;
  background: none;
  font: inherit;
  cursor: pointer;
}

.lib__tile-copy:hover {
  color: var(--mauth-primary);
}

/* 换封面的那张卡片：压暗 + 拒绝指针事件，别让用户连点开第二个菜单 */
.lib__tile--busy {
  opacity: 0.62;
  pointer-events: none;
}

/* ── 卡片右键菜单 ─────────────────────────────────────────────────────── */

.lib__covermenu {
  position: fixed;
  z-index: 2100; /* 高于业务弹窗：右键时通常没有别的弹窗，但保险起见压住 */
  display: flex;
  flex-direction: column;
  min-width: 188px;
  padding: 6px;
  border: 1px solid var(--mauth-border);
  border-radius: 12px;
  background: var(--mauth-surface);
  box-shadow: 0 18px 40px -18px color-mix(in srgb, var(--mauth-text) 55%, transparent);
  /* Teleport 到 body 后不继承原容器字号，这里显式给一套 */
  font-family: var(--mauth-font, inherit);
  font-size: 12.5px;
  color: var(--mauth-text);
}

.lib__covermenu-title {
  padding: 4px 9px 7px;
  border-bottom: 1px solid var(--mauth-border);
  color: var(--mauth-text-faint);
  font-size: 11.5px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.lib__covermenu-item {
  padding: 8px 9px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.lib__covermenu-item:hover:not(:disabled) {
  background: var(--mauth-surface-2);
  color: var(--mauth-text);
}

.lib__covermenu-item--on {
  color: var(--mauth-primary);
  font-weight: 600;
}

.lib__covermenu-item:disabled {
  opacity: 0.55;
  cursor: default;
}

.lib__cover-input {
  display: none;
}

/* ── 集合右键「编辑集合」弹窗 ───────────────────────────────────────── */

.lib__editmask {
  --fs-sm: 12.5px;
  --fs-base: 14px;
  --fs-lg: 17px;
  position: fixed;
  inset: 0;
  /* 低于 confirm-mask(2000)，高于普通业务面板；右键菜单打开时会先关掉 */
  z-index: 1500;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  overflow: auto;
  background: color-mix(in srgb, var(--mauth-text) 38%, transparent);
  backdrop-filter: blur(2px);
  /* Teleport 到 body 后不继承原容器字号，这里显式给一套 */
  font-family: var(--mauth-font, inherit);
  font-size: var(--fs-base);
  color: var(--mauth-text);
}

.lib__editmodal {
  display: flex;
  flex-direction: column;
  width: 100%;
  max-width: min(520px, 94vw);
  max-height: min(680px, calc(100dvh - 40px));
  overflow: hidden;
  border: 1px solid var(--mauth-border-strong);
  border-radius: var(--mauth-radius);
  background: var(--mauth-surface);
  box-shadow: 0 24px 60px var(--mauth-shadow-color);
}

.lib__editmodal-head,
.lib__editmodal-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 16px;
  flex: none;
}

.lib__editmodal-head {
  border-bottom: 1px solid var(--mauth-border);
  font-size: var(--fs-lg);
}

.lib__editmodal-close {
  padding: 2px 6px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  cursor: pointer;
  font-size: var(--fs-base);
}

.lib__editmodal-close:hover {
  background: var(--mauth-surface-2);
}

.lib__editmodal-body {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 16px;
  overflow: auto;
}

.lib__editlabel {
  color: var(--mauth-text-mid);
  font-size: var(--fs-sm);
  font-weight: 600;
}

.lib__editarea {
  width: 100%;
  resize: vertical;
  line-height: 1.6;
}

.lib__edithint {
  margin: 0;
  color: var(--mauth-text-faint);
  font-size: var(--fs-sm);
}

.lib__editerror {
  margin: 0;
  color: var(--mauth-warn, #f59e0b);
  font-size: var(--fs-sm);
}

/* 层级切换：下钻 zoom-in / 回跳 zoom-out，强化空间纵深 */
@keyframes libDrillIn {
  from {
    opacity: 0;
    transform: scale(0.95) translateY(8px);
  }
  to {
    opacity: 1;
    transform: scale(1) translateY(0);
  }
}

@keyframes libDrillOut {
  from {
    opacity: 0;
    transform: scale(1.04) translateY(-6px);
  }
  to {
    opacity: 1;
    transform: scale(1) translateY(0);
  }
}

.lib__gallery--in {
  animation: libDrillIn 0.34s cubic-bezier(0.16, 1, 0.3, 1) both;
}

.lib__gallery--out {
  animation: libDrillOut 0.34s cubic-bezier(0.16, 1, 0.3, 1) both;
}

/* 结果卡里的条目：外层 `.panel` 已经带了一道 40px 的扩散影，里面这层再叠一道，
   白底上会糊出一圈灰晕 —— 两层投影叠在一起，看起来像没擦干净。里面只留 1px
   的贴地影，层级靠边框和 hover 的抬升区分。 */
.lib__results .card,
.lib__skeleton {
  box-shadow: 0 1px 2px color-mix(in srgb, var(--mauth-text) 8%, transparent);
}

.lib__skeleton {
  padding: 10px;
}

.lib__skeleton-cover {
  aspect-ratio: 4 / 3;
  border-radius: var(--mauth-radius-sm, 12px);
  background: var(--mauth-surface-2);
}

.lib__skeleton-line {
  height: 11px;
  margin-top: 9px;
  border-radius: 5px;
  background: var(--mauth-surface-2);
}

.lib__skeleton-line--short {
  width: 60%;
}

.lib__empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
}

/* ── 卡片 ─────────────────────────────────────────────────────────────── */

.card {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  transition: transform 0.16s ease, box-shadow 0.16s ease, border-color 0.16s ease;
}

.card:hover {
  transform: translateY(-3px);
  border-color: color-mix(in srgb, var(--mauth-primary) 28%, var(--mauth-border));
  box-shadow:
    0 2px 4px color-mix(in srgb, var(--mauth-text) 10%, transparent),
    0 24px 46px -26px color-mix(in srgb, var(--mauth-text) 20%, transparent);
}

/* 容器卡片：与叶子卡共用 .card 骨架，只额外给键盘焦点一个实环。
   以前的 3D 叠层阴影 + min-height:188px 让它在同一网格里明显比叶子卡矮一截、
   又没有封面区 —— 现在两类卡都是 cover + main + foot，尺寸自然一致。 */
.lib__fractal-card--container {
  min-width: 0;
  outline: none;
  cursor: pointer;
}

.lib__fractal-card--container:focus-visible {
  outline: 2px solid color-mix(in srgb, var(--mauth-primary) 58%, transparent);
  outline-offset: 2px;
}

/* 两类卡共用封面骨架：比例可由条目 meta 覆盖（内联 style），缺省 4 / 3 */
.lib__fractal-cover {
  position: relative;
  aspect-ratio: 4 / 3;
  border-radius: var(--mauth-radius-sm, 12px);
  overflow: hidden;
  display: grid;
  place-items: center;
}

/* 集合封面：主色渐变 + 居中四宫格，右上角子集徽章（与叶子卡 kind 徽章同位） */
.lib__fractal-cover--container {
  background:
    radial-gradient(120% 96% at 50% 0%, color-mix(in srgb, var(--mauth-primary) 16%, transparent), transparent 72%),
    color-mix(in srgb, var(--mauth-primary) 8%, var(--mauth-surface-2));
}

.lib__fractal-cover-icon {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  border-radius: 14px;
  background: color-mix(in srgb, var(--mauth-primary) 16%, transparent);
  color: var(--mauth-primary);
}

.lib__fractal-cover-icon svg {
  width: 24px;
  height: 24px;
}

.lib__fractal-badge {
  position: absolute;
  right: 8px;
  top: 8px;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 3px 8px;
  border: 1px solid color-mix(in srgb, var(--mauth-primary) 30%, transparent);
  border-radius: 999px;
  background: color-mix(in srgb, var(--mauth-surface) 82%, transparent);
  backdrop-filter: blur(6px);
  color: var(--mauth-primary);
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
}

.lib__fractal-badge svg {
  width: 11px;
  height: 11px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2.2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.lib__fractal-main {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.lib__fractal-kicker {
  color: var(--mauth-text-faint);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

.lib__fractal-title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  line-height: 1.35;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.lib__fractal-sub {
  margin: 0;
  color: var(--mauth-text-mid);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}

.lib__fractal-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  /* 与叶子卡 .card__foot 用同一套内边距 / 字号，两类卡的脚注落在同一条基线上 */
  padding: 8px 12px 10px;
  border-top: 1px solid var(--mauth-border);
  color: var(--mauth-primary);
  font-size: 11px;
  font-weight: 600;
}

.lib__fractal-card--leaf {
  min-width: 0;
}

.card__open {
  display: flex;
  flex-direction: column;
  gap: 10px;
  /* Flex 网格会把同一行卡片拉到等高（比例不同的卡片高度不同）。
     让内容区吃掉剩余高度，脚注才能贴到卡片底边，而不是浮在半空。 */
  flex: 1 1 auto;
  padding: 10px 10px 8px;
  border: 0;
  background: transparent;
  color: inherit;
  text-align: left;
  cursor: pointer;
}

.card__cover {
  /* 比例 / 圆角 / overflow / 居中由共用的 .lib__fractal-cover 提供，这里只保留
     叶子卡专属的占位底 —— 内联 cardBg 会整块盖掉这层 background。 */
  background:
    radial-gradient(
      120% 96% at 50% 0%,
      color-mix(in srgb, var(--mauth-primary) 8%, transparent),
      transparent 72%
    ),
    var(--mauth-surface-2);
}

.card__cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
  transition: transform 0.4s cubic-bezier(0.22, 1, 0.36, 1);
}

.card:hover .card__cover img {
  transform: scale(1.04);
}

.card__placeholder {
  font-size: 28px;
  font-weight: 700;
  line-height: 1;
  /* 首字占位：主色淡染 + 一点内阴影，读起来像压印而不是纯文字 */
  color: color-mix(in srgb, var(--mauth-primary) 46%, transparent);
  text-shadow: 0 1px 0 color-mix(in srgb, var(--mauth-surface) 60%, transparent);
  user-select: none;
}

.card__kind {
  position: absolute;
  left: 8px;
  top: 8px;
  background: color-mix(in srgb, var(--mauth-surface) 82%, transparent);
  backdrop-filter: blur(6px);
}

.card__public {
  position: absolute;
  right: 8px;
  top: 8px;
  backdrop-filter: blur(6px);
}

.card__body {
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
}

.card__title {
  font-size: 14px;
  font-weight: 600;
  line-height: 1.35;
  display: -webkit-box;
  -webkit-line-clamp: 1;
  line-clamp: 1;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.card__summary {
  font-size: 12px;
  color: var(--mauth-text-mid);
  line-height: 1.5;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  min-height: 36px;
}

.card__tags {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
}

.card__foot {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 12px 10px;
  border-top: 1px solid var(--mauth-border);
  font-size: 11px;
  color: var(--mauth-text-faint);
  min-width: 0;
}

.card__foot-row {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
}

/* 「N 个文件」不参与压缩：窄卡片里它被挤成两行（「0 个文」/「件」）比截断集合名更难读 */
.card__files {
  flex: 0 0 auto;
  white-space: nowrap;
}

/* publicId 一键复制：AI 优先应用里最高频的动作，所以给它一条通栏按钮，
   而不是塞在角落的小图标 —— 手指点得中，扫一眼也能读到那 12 个字符 */
.card__id {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  width: 100%;
  min-width: 0;
  padding: 3px 7px;
  border: 1px solid var(--mauth-border);
  border-radius: 7px;
  background: color-mix(in srgb, var(--mauth-text) 4%, transparent);
  color: var(--mauth-text-mid);
  font: inherit;
  cursor: pointer;
  transition: border-color 0.15s, color 0.15s, background 0.15s;
}

.card__id:hover {
  border-color: color-mix(in srgb, var(--mauth-primary) 40%, transparent);
  color: var(--mauth-primary);
}

.card__id-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: var(--mauth-font-mono, ui-monospace, monospace);
  font-size: 10.5px;
  letter-spacing: 0.01em;
}

.card__id-hint {
  flex: 0 0 auto;
  font-size: 10px;
  opacity: 0.65;
}

.card__id-hint--ok {
  color: var(--mauth-primary);
  font-weight: 600;
  opacity: 1;
}

.card__coll {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.card__time {
  margin-left: auto;
  white-space: nowrap;
}

.lib__pager {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  margin-top: 18px;
  font-size: 12.5px;
}

/* ── 手机端：侧栏变抽屉 ───────────────────────────────────────────────── */

@media (max-width: 820px) {
  .lib__body {
    grid-template-columns: minmax(0, 1fr);
  }

  .lib__filter-toggle {
    display: inline-flex;
    flex: 0 0 auto;
  }

  /* 口径行也拆两行：口径文案一行，搜索 + 刷新一行 */
  .lib__head {
    gap: 8px;
  }

  .lib__search {
    flex: 1 1 auto;
    min-width: 0;
  }

  .lib__side {
    position: fixed;
    z-index: 40;
    left: 0;
    right: 0;
    bottom: 0;
    top: auto;
    /* 覆盖桌面端的撑满高度：抽屉按内容走，最多 84vh */
    height: auto;
    max-height: 84vh;
    border-radius: var(--mauth-radius, 16px) var(--mauth-radius, 16px) 0 0;
    border-bottom: 0;
    padding: 14px 14px calc(14px + env(safe-area-inset-bottom));
    transform: translateY(108%);
    transition: transform 0.22s ease;
    overflow-y: auto;
  }

  .lib--drawer .lib__side {
    transform: translateY(0);
  }

  .lib__drawer-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 14px;
  }

  /* 抽屉里已经有一个「导航视图」标题，桌面端那行重复 */
  .lib__side-head {
    display: none;
  }

  .lib__mask {
    display: block;
    position: fixed;
    inset: 0;
    z-index: 30;
    border: 0;
    background: color-mix(in srgb, var(--mauth-canvas) 62%, transparent);
    backdrop-filter: blur(2px);
  }

  .lib__drawer-apply {
    display: inline-flex;
    margin-top: 4px;
  }

  /* 手机端让小格子均分填满一行（仍是等宽等高的宫格），不新增断点 */
  .lib__grid {
    grid-template-columns: repeat(auto-fill, minmax(132px, 1fr));
    gap: 10px;
  }

  .card__summary {
    font-size: 11.5px;
    min-height: 34px;
  }

  .card__foot {
    padding: 6px 10px 8px;
  }

  .card__time {
    display: none;
  }
}
</style>

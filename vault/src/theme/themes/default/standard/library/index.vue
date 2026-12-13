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
import BlockIcon from '@/components/BlockIcon.vue';
import type { LibraryCard, LibraryViewContext } from '@/theme/views/library';
import { buildCoverPrompt, COVER_BRIEF_PLACEHOLDER } from '@/utils/cover-prompt';
import {
  COVER_PRESETS,
  COVER_HTML_MAX,
  fileToCoverHtml,
  emptyCoverTabs,
  type CoverEditorTab,
  type CoverHtmlByTab
} from '@/utils/cover-editor';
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
 * [!] 普通浏览 + 当前层有子集合 → **只画集合小格子**，条目一律不直接铺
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

/** 顶层不可返回；集合层返回父级，一级集合 / 未归类返回顶层（精选） */
const canGoBack = computed(() => crumb.value.length > 0 || unfiled.value);

/** 返回上一级（与面包屑回跳共用同一个容器函数） */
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
 * [!] 不能依赖 `coverMenu.value`：点「更换封面」时 `coverInput.click()` 派发的 synthetic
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
  /** 封面现值，供「设置封面」弹窗回填（改封面时不洗掉另一个字段） */
  cover: string;
  coverHtml: string;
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
    cover: item.cover,
    coverHtml: item.coverHtml,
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

/* ── 设置封面弹窗（库页集合卡片右键新增入口）───────────────────────────
 * 封面编辑的纯逻辑（预设 / 文件转 HTML / 压缩 / 400KB 上限）收在
 * utils/cover-editor，与集合管理页共用一份；这里只管弹窗的显示态。
 */
const coverEditing = ref<{ id: number; name: string; cover: string; coverHtml: string } | null>(null);
const coverTab = ref<CoverEditorTab>('preset');
const coverTabs = ref<CoverHtmlByTab>(emptyCoverTabs());
const coverUrl = ref('');
const activePreset = ref('');
const coverUploading = ref(false);
const coverSaving = ref(false);
const coverError = ref('');
const coverFileInput = ref<HTMLInputElement | null>(null);
const coverDragging = ref(false);

/** 当前 tab 的 HTML（提交/预览都取它） */
const currentCoverHtml = computed(() => coverTabs.value[coverTab.value]);

/** 生成封面的提示词（与集合管理页同一模板） */
const promptBrief = ref('');
const generatedPrompt = computed(() => buildCoverPrompt(promptBrief.value));
const promptCopied = ref(false);
let promptTimer: ReturnType<typeof setTimeout> | undefined;

async function copyPrompt(): Promise<void> {
  const text = generatedPrompt.value;
  try {
    await navigator.clipboard.writeText(text);
    promptCopied.value = true;
    if (promptTimer) clearTimeout(promptTimer);
    promptTimer = setTimeout(() => (promptCopied.value = false), 1800);
  } catch {
    window.prompt('复制下面的提示词，贴给 AI 生成封面代码：', text);
  }
}

/** 右键「设置封面…」→ 关菜单、开弹窗，用右键时抓到的现值回填 */
function menuEditCover(): void {
  const target = collectionMenu.value;
  closeCollectionMenu();
  closeCoverMenu();
  closeEdit();
  if (!target) return;
  coverEditing.value = { id: target.id, name: target.name, cover: target.cover, coverHtml: target.coverHtml };
  coverTabs.value = emptyCoverTabs();
  coverTabs.value.code = target.coverHtml;
  // 已有 HTML 封面 → 落在代码 tab；只有图片 URL → 保留 URL、落在预设页
  coverTab.value = target.coverHtml ? 'code' : 'preset';
  activePreset.value = '';
  coverUrl.value = target.cover;
  coverError.value = '';
  promptBrief.value = '';
}

function closeCoverEditor(): void {
  coverEditing.value = null;
  coverError.value = '';
}

function onCoverMaskClick(event: MouseEvent): void {
  if (event.target === event.currentTarget) closeCoverEditor();
}

/** 选预设：写进 preset tab，清掉图片 URL（二者互斥，优先 HTML） */
function pickPreset(preset: (typeof COVER_PRESETS)[number]): void {
  activePreset.value = preset.id;
  coverTabs.value = { ...coverTabs.value, preset: preset.html };
  coverUrl.value = '';
  coverError.value = '';
}

function setCoverTab(tab: CoverEditorTab): void {
  coverTab.value = tab;
}

/** 文件 → 封面 HTML：走共享的 fileToCoverHtml，超限拦截（点击选择与拖拽共用） */
async function applyCoverFile(file: File): Promise<void> {
  coverUploading.value = true;
  coverError.value = '';
  try {
    const html = await fileToCoverHtml(file);
    if (html.length > COVER_HTML_MAX) {
      coverError.value = '封面太大（上限 400KB），换张小一点的图';
      return;
    }
    coverTabs.value = { ...coverTabs.value, upload: html };
    coverTab.value = 'upload';
    coverUrl.value = '';
    activePreset.value = '';
  } catch (err) {
    coverError.value = err instanceof Error ? err.message : '读取文件失败';
  } finally {
    coverUploading.value = false;
  }
}

/** input change：取第一个文件后清空 value，保证同一个文件能再次选 */
async function onCoverFile(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  await applyCoverFile(file);
}

/** 拖拽文件到上传区 */
function onCoverDrop(event: DragEvent): void {
  coverDragging.value = false;
  if (coverUploading.value) return;
  const file = event.dataTransfer?.files?.[0];
  if (file) void applyCoverFile(file);
}

/** 清掉封面：提交两个空串，卡片回到默认流光 */
function clearCover(): void {
  coverTabs.value = emptyCoverTabs();
  coverUrl.value = '';
  activePreset.value = '';
  coverTab.value = 'preset';
}

/** 保存封面：只提交 cover + coverHtml，不碰名字/说明 */
async function saveCover(): Promise<void> {
  const target = coverEditing.value;
  if (!target || coverSaving.value || coverUploading.value) return;
  coverSaving.value = true;
  coverError.value = '';
  try {
    const ok = await updateCollection(target.id, {
      cover: coverUrl.value.trim(),
      coverHtml: currentCoverHtml.value.trim()
    });
    if (ok) closeCoverEditor();
    else coverError.value = error.value || '保存封面失败，请重试';
  } finally {
    coverSaving.value = false;
  }
}

/** 编辑弹窗 / 封面弹窗共用一个滚动锁 —— 两个 watch 各锁一次会互相覆盖 */
let dialogScrollBefore = '';
let dialogLocked = false;
function onDialogKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape') return;
  if (coverEditing.value) closeCoverEditor();
  else if (editingCollection.value) closeEdit();
}
watch(
  [editingCollection, coverEditing],
  ([edit, cover]) => {
    const open = Boolean(edit || cover);
    if (open && !dialogLocked) {
      dialogScrollBefore = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      dialogLocked = true;
      document.addEventListener('keydown', onDialogKeydown);
    } else if (!open && dialogLocked) {
      document.body.style.overflow = dialogScrollBefore;
      dialogLocked = false;
      document.removeEventListener('keydown', onDialogKeydown);
    }
  },
  { immediate: true }
);
onBeforeUnmount(() => {
  if (dialogLocked) document.body.style.overflow = dialogScrollBefore;
  document.removeEventListener('keydown', onDialogKeydown);
  if (promptTimer) clearTimeout(promptTimer);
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
            <button class="lib__row" :class="{ 'lib__row--on': allRow?.active }" type="button" @click="selectFeatured">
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
                  <path
                    d="M3.5 7.2A1.7 1.7 0 0 1 5.2 5.5h4l1.8 2.3h7.8a1.7 1.7 0 0 1 1.7 1.7v9.3a1.7 1.7 0 0 1-1.7 1.7H5.2a1.7 1.7 0 0 1-1.7-1.7z"
                  />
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
            <button class="lib__row" :class="{ 'lib__row--on': unfiled }" type="button" @click="selectUnfiled">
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
                <path
                  d="M3.5 7.2A1.7 1.7 0 0 1 5.2 5.5h4l1.8 2.3h7.8a1.7 1.7 0 0 1 1.7 1.7v9.3a1.7 1.7 0 0 1-1.7 1.7H5.2a1.7 1.7 0 0 1-1.7-1.7z"
                />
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
          <button class="lib__back" type="button" :disabled="!canGoBack" title="返回上一级画廊" @click="goBack">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="m14.5 5.5-6 6.5 6 6.5" />
            </svg>
            <span>返回</span>
          </button>

          <!-- 当前位置：箭头串起集合路径。
               [!] 精选与一级集合（前端开发等）是**并列**视图，不是它的祖先。
               原来这里把「精选」写死成第一节点，于是「精选 › 前端开发 › 组件」
               把精选伪装成前端开发的父级 —— 点它却跳到全库热门，语义全错。
               现在：在集合里只画集合自己的路径；精选态单独画一枚「精选」。
               回精选走侧栏那一行或「返回」，都不经过这条面包屑。 -->
          <nav class="lib__trail" aria-label="当前位置">
            <!-- 未归类是与精选并列的一级视图，不是它的子级 ⇒ 不画「精选 › 未归类」，
                 只画一枚高亮的「未归类」；点击回精选（与下面 v-else 那枚同职）。 -->
            <button
              v-if="unfiled"
              class="lib__trail-node lib__trail-node--on"
              type="button"
              title="返回精选"
              @click="selectFeatured"
            >
              未归类
            </button>
            <template v-else-if="crumb.length">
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
             [!] 空/骨架一律看 `galleryItems`，不能看 `cards`：普通浏览只画集合格子，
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
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.7"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    >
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
                    <span v-else class="lib__tile-ph" aria-hidden="true">{{
                      (item.card.title || '藏').slice(0, 1)
                    }}</span>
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

    <!-- 集合卡片右键菜单：编辑名字/说明 + 设置封面（就地弹窗，不必跳集合管理页） -->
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
          @click="menuEditCover"
        >
          设置封面…
        </button>
        <button class="lib__covermenu-item" type="button" role="menuitem" @click="menuEditCollection">编辑集合…</button>
      </div>
    </Teleport>

    <!-- 编辑集合弹窗：Teleport 到 body（结果卡 overflow 会裁），令牌在 documentElement 上继续生效 -->
    <Teleport to="body">
      <div v-if="editingCollection" class="lib__editmask" @click="onEditMaskClick">
        <div class="lib__editmodal" role="dialog" aria-modal="true" aria-label="编辑集合">
          <div class="lib__editmodal-head">
            <strong>编辑集合</strong>
            <button class="lib__editmodal-close" type="button" aria-label="关闭" title="关闭" @click="closeEdit">
              <BlockIcon name="x" />
            </button>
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

    <!-- 设置封面弹窗：Teleport 到 body（结果卡 overflow 会裁）；
         封面四种方式（预设/上传/代码/URL）的纯逻辑与集合管理页共用 utils/cover-editor。 -->
    <Teleport to="body">
      <div v-if="coverEditing" class="lib__editmask" @click="onCoverMaskClick">
        <div class="lib__editmodal lib__covermodal" role="dialog" aria-modal="true" aria-label="设置封面">
          <div class="lib__editmodal-head">
            <strong>设置封面 · {{ coverEditing.name }}</strong>
            <button class="lib__editmodal-close" type="button" aria-label="关闭" title="关闭" @click="closeCoverEditor">
              <BlockIcon name="x" />
            </button>
          </div>
          <div class="lib__editmodal-body">
            <div class="lib__cover-tabs" role="tablist">
              <button
                v-for="tab in ['preset', 'upload', 'code'] as CoverEditorTab[]"
                :key="tab"
                class="lib__cover-tab"
                :class="{ 'lib__cover-tab--on': coverTab === tab }"
                type="button"
                role="tab"
                :aria-selected="coverTab === tab"
                @click="setCoverTab(tab)"
              >
                {{ tab === 'preset' ? '预设' : tab === 'upload' ? '上传' : '代码' }}
              </button>
            </div>

            <!-- 预设 -->
            <div v-if="coverTab === 'preset'" class="lib__cover-presets">
              <button
                v-for="preset in COVER_PRESETS"
                :key="preset.id"
                class="lib__cover-preset"
                :class="{ 'lib__cover-preset--on': activePreset === preset.id }"
                type="button"
                @click="pickPreset(preset)"
              >
                <iframe
                  class="lib__cover-preset-thumb"
                  :srcdoc="preset.html"
                  sandbox=""
                  tabindex="-1"
                  aria-hidden="true"
                ></iframe>
                <span>{{ preset.label }}</span>
              </button>
            </div>

            <!-- 上传：整块即上传区，点哪都能选文件，也能直接拖进来；有文件就地显示预览 -->
            <div v-else-if="coverTab === 'upload'">
              <button
                type="button"
                class="lib__cover-dropzone"
                :class="{ 'lib__cover-dropzone--on': coverDragging, 'lib__cover-dropzone--filled': !!coverTabs.upload }"
                :disabled="coverUploading"
                @click="coverFileInput?.click()"
                @dragover.prevent="coverDragging = true"
                @dragleave.prevent="coverDragging = false"
                @drop.prevent="onCoverDrop"
              >
                <template v-if="coverTabs.upload">
                  <iframe
                    class="lib__cover-dropzone-preview"
                    :srcdoc="coverTabs.upload"
                    sandbox="allow-scripts"
                    title="上传封面预览"
                  ></iframe>
                  <span class="lib__cover-dropzone-change">{{ coverUploading ? '读取中…' : '点击更换封面' }}</span>
                </template>
                <template v-else>
                  <svg class="lib__cover-dropzone-icon" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      d="M12 16V4m0 0L7 9m5-5 5 5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.6"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    />
                  </svg>
                  <strong>{{
                    coverDragging ? '松开即可上传' : coverUploading ? '读取中…' : '点击选择文件，或拖到这里'
                  }}</strong>
                  <span class="lib__cover-dropzone-hint"
                    >图片自动压到 640px 以内；GIF 保留动画；支持 SVG / HTML。上限 400KB，建议 1:1。</span
                  >
                </template>
              </button>
              <input
                ref="coverFileInput"
                class="lib__cover-file"
                type="file"
                accept="image/*,.svg,.html,.htm"
                @change="onCoverFile"
              />
            </div>

            <!-- 代码 -->
            <div v-else class="lib__cover-code">
              <textarea
                v-model="coverTabs.code"
                class="input lib__cover-area"
                rows="7"
                spellcheck="false"
                placeholder="<style>…</style><div>…</div>（自包含 HTML，内联 CSS/JS）"
              ></textarea>
              <p class="lib__edithint">在 sandbox iframe 里渲染：脚本能跑，但拿不到页面 cookie/DOM。上限 400KB。</p>
              <details class="lib__cover-prompt">
                <summary>生成提示词（点开查看 · 可折叠）</summary>
                <div class="lib__cover-prompt-inner">
                  <button class="btn btn--ghost btn--sm" type="button" @click="copyPrompt">
                    {{ promptCopied ? '已复制' : '复制提示词' }}
                  </button>
                  <pre class="lib__cover-prompt-text">{{ generatedPrompt }}</pre>
                  <label class="lib__editlabel" for="lib-cover-brief">补充：具体要生成啥内容（可选）</label>
                  <textarea
                    id="lib-cover-brief"
                    v-model="promptBrief"
                    class="input"
                    rows="2"
                    :placeholder="COVER_BRIEF_PLACEHOLDER"
                  ></textarea>
                </div>
              </details>
            </div>

            <!-- 预览 + URL 兜底（预设/上传页各自带缩略图，只有代码页需要这块预览） -->
            <div v-if="coverTab === 'code'" class="lib__cover-preview">
              <iframe
                v-if="currentCoverHtml"
                class="lib__cover-preview-frame"
                :srcdoc="currentCoverHtml"
                sandbox="allow-scripts"
                title="封面预览"
              ></iframe>
              <img v-else-if="coverUrl" class="lib__cover-preview-frame" :src="coverUrl" alt="封面预览" />
              <span v-else class="lib__cover-preview-empty">还没有封面内容</span>
            </div>
            <input
              v-model="coverUrl"
              class="input lib__cover-url"
              maxlength="500"
              placeholder="或填图片 URL（http(s)），留空则用上面的封面"
            />
            <p v-if="coverError" class="lib__editerror">{{ coverError }}</p>
          </div>
          <div class="lib__editmodal-foot">
            <button
              v-if="coverEditing.cover || coverEditing.coverHtml"
              class="btn btn--ghost btn--sm"
              type="button"
              @click="clearCover"
            >
              清除封面
            </button>
            <button class="btn btn--ghost btn--sm" type="button" @click="closeCoverEditor">取消</button>
            <button
              class="btn btn--primary btn--sm"
              type="button"
              :disabled="coverSaving || coverUploading"
              @click="saveCover"
            >
              {{ coverSaving ? '保存中…' : '保存封面' }}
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
        <button class="lib__covermenu-item" type="button" role="menuitem" @click="menuOpenItem">查看详情</button>
        <button class="lib__covermenu-item" type="button" role="menuitem" @click="menuCopyId">复制 ID</button>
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

<style scoped src="./styles/index.css"></style>

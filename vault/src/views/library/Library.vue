<script setup lang="ts">
/**
 * 库浏览 —— 业务容器
 *
 * 只有这一页知道「数据从哪来」，且每个数据源各自独立取：
 *   · 状态统计条（totals）→ `GET /catalog`
 *   · 集合树 → `GET /collections`
 *   · 模板名册（卡片角标）→ 模板 store（`GET /templates`）
 *   · 结果集 → `GET /search`
 * 版式（`themes/default/<设备>/library/`）只画。
 *
 * 三处刻意收敛的地方：
 *   ① **筛选状态是唯一真相**：template / collection / q 都在这里，URL 只读一次
 *      （从集合管理页跳进来带 `?collection=`），之后不再回写 —— 回写会让"分享一条
 *      带筛选的链接"变成隐性 API，而 AI 走的是 `/search` 而不是页面地址；
 *   ② **封面优先级**由服务端 `/search` 算好（`item.cover`: `{ role, type, url }`，
 *      优先级 cover → preview → thumb）；外链图片 URL 直接用 `<img>`，HTML 封面走 iframe；
 *   ③ 请求带 epoch：连点筛选时后到的旧响应必须丢弃，否则列表会"闪回上一组结果"。
 *
 * @author yijiu2025
 * @since 2026-12-07
 */
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ThemeView } from 'skinsuite/vue';
import { fileUrl, liveCoverUrl, updateCollection as patchCollection, uploadCollectionCover } from '@/api/vault';
import {
  clearItemCoverFiles,
  getCoverVersion,
  replaceItemCover,
  resolveItemCoverSource,
  saveItemCoverPosition
} from '@/utils/cover';
import { normalizeCoverPosition } from '@/utils/cover-editor';
import type { VaultCatalog, VaultCollection, VaultItemCover, VaultItemSummary, VaultSearchParams } from '@/api/types';
import { useTemplateStore } from '@/stores/templates';
import { useCollectionsStore } from '@/stores/collections';
import { useLibraryStore } from '@/stores/library';
import { useSessionStore } from '@/stores/session';
import { COLLECTION_MANAGE_CODES } from '@/utils/permission';
import { relativeTime, copyText } from '@/utils/format';
import { collectionPath, findNode, flattenTree, pathTo, subtreeIds, subtreeItemCount } from '@/utils/tree';
import { useRenderDevice } from '@/views/device/useRenderDevice';
import { createLogger } from 'wb-logkit';
import type {
  LibraryCard,
  LibraryCrumb,
  LibraryTabRow,
  LibraryTreeRow,
  LibraryViewContext
} from '@/theme/views/library';

const log = createLogger('vault:library');

const route = useRoute();
const router = useRouter();
const device = useRenderDevice();
const templateStore = useTemplateStore();
const collectionsStore = useCollectionsStore();
const libraryStore = useLibraryStore();
const session = useSessionStore();

/** 能否进入集合树管理（collection:write 或创作者 item:write） */
const canManageCollections = computed(() => session.hasAnyPermission(COLLECTION_MANAGE_CODES));

/** 每页条数（网格 4 列 × 6 行 = 24，一屏半） */
const PAGE_SIZE = 24;

/** 从 query 读一次初始筛选（`?collection=` / `?template=` / `?q=`） */
function readQuery(): { collection: number | null; templateIds: number[]; q: string } {
  const asText = (value: unknown): string => (Array.isArray(value) ? String(value[0] ?? '') : String(value ?? ''));
  const collectionRaw = Number(asText(route.query.collection));
  return {
    collection: Number.isFinite(collectionRaw) && collectionRaw > 0 ? collectionRaw : null,
    // 模板即类别：URL 里带的是模板 id（逗号分隔），取代旧 kind 字符串
    templateIds: asText(route.query.template)
      .split(',')
      .map(item => Number(item.trim()))
      .filter(n => Number.isInteger(n) && n > 0),
    q: asText(route.query.q)
  };
}

const initial = readQuery();

/* ── 筛选状态（唯一真相） ─────────────────────────────────────────────── */
const q = ref(initial.q);
/** 模板即类别：选中的模板 id 列表（取代旧 kind 字符串） */
const selectedTemplateIds = ref<number[]>(initial.templateIds);
const collectionId = ref<number | null>(initial.collection);

/**
 * 「未归类」口径（`collection_id IS NULL`）
 *
 * 独立于 `collectionId` 的一个布尔，而不是复用 `collectionId = -1` 之类的哨兵：
 * 哨兵会被 `findNode()` 当成真实 id 去找、找不到再回落，一路都是隐性分支。
 * 两者互斥 —— 任何一侧被选中，另一侧必须清空（见 `selectCollection` / `selectUnfiled`）。
 */
const unfiled = ref(false);

/**
 * 「精选」视图：按访问量降序展示全库资源。
 */
const featured = ref(initial.collection == null && !initial.q && initial.templateIds.length === 0);

/* ── 数据 ─────────────────────────────────────────────────────────────── */
/** 状态统计条（仅 totals：items / unfiled） */
const status = ref<VaultCatalog>({});
/** 集合树（走集合 store，首次加载后跨页面共享缓存，点击内容不再重复拉） */
const collections = computed<VaultCollection[]>(() => collectionsStore.collections);
const items = ref<VaultItemSummary[]>([]);
const total = ref(0);
/**
 * 「未归类」条数
 */
const unfiledCount = computed(() => status.value.totals?.unfiled ?? null);
const page = ref(1);
const loading = ref(true);
const error = ref('');

/** 请求 epoch：旧响应回来时直接丢弃 */
let epoch = 0;

/** 当前筛选快照（避免并发修改） */
function currentQuery(): VaultSearchParams {
  return {
    q: q.value,
    templateId: selectedTemplateIds.value,
    collection: selectedCollectionIds(),
    sort: featured.value ? 'featured' : undefined,
    page: page.value,
    pageSize: PAGE_SIZE
  };
}

/**
 * 拉结果集
 *
 * @returns 无
 */
async function loadResults(force = false): Promise<void> {
  const myEpoch = ++epoch;
  loading.value = true;
  error.value = '';
  try {
    // 走库 store 缓存：同一查询（筛选 + 页码）命中缓存直接复用；写操作后由版本号失效重取
    const result = await libraryStore.search(currentQuery(), force);
    if (myEpoch !== epoch) return;
    items.value = result.items;
    total.value = result.total;
    page.value = result.page;
  } catch (err) {
    if (myEpoch !== epoch) return;
    error.value = err instanceof Error ? err.message : '加载失败';
    items.value = [];
    total.value = 0;
    log.warn('搜索结果加载失败', err);
  } finally {
    if (myEpoch === epoch) loading.value = false;
  }
}

/**
 * 拉状态统计条（只走 `/catalog`，按 store 缓存）
 *
 * @param force 手动刷新时强制重取
 * @returns 无
 */
async function loadStatus(force = false): Promise<void> {
  status.value = await libraryStore.loadCatalog(force);
}

/**
 * 拉集合树（走集合 store，首次加载后共享缓存）
 *
 * 失败不阻塞结果区：树退化为空，搜索仍可用。
 *
 * @returns 无
 */
async function loadCollections(force = false): Promise<void> {
  await collectionsStore.load(force);
}

/**
 * 首次进入（走缓存，不重复请求）
 *
 * @returns 无
 */
async function init(): Promise<void> {
  await Promise.all([loadStatus(), loadCollections(), templateStore.load()]);
  await loadResults();
}

/**
 * 手动刷新（刷新按钮 / 重试按钮）：全部强制重取
 *
 * @returns 无
 */
async function refresh(): Promise<void> {
  await Promise.all([loadStatus(true), loadCollections(true), templateStore.load()]);
  await loadResults(true);
}

/**
 * 路由 query 变化时同步筛选状态
 */
watch(
  () => route.query.collection,
  raw => {
    const text = Array.isArray(raw) ? String(raw[0] ?? '') : String(raw ?? '');
    const next = Number(text);
    const id = Number.isFinite(next) && next > 0 ? next : null;
    if (id === null || id === collectionId.value) return;
    featured.value = false;
    unfiled.value = false;
    collectionId.value = id;
    page.value = 1;
    void loadResults();
  }
);

/* ── 版式上下文里的派生值 ─────────────────────────────────────────────── */

/** 集合树：首行「全部」+ 展开 */
const tree = computed<LibraryTreeRow[]>(() => {
  const rows = flattenTree(collections.value).map(({ node, depth }) => ({
    id: node.id,
    name: node.name,
    depth,
    parentId: node.parentId ?? null,
    /*
     * 整棵子树的条目数，不是这一层的直接计数。
     * 父集合自己通常不挂条目（条目都归在最下面那层），用 `node.itemCount` 会让
     * 侧栏写着 0、点进去却有 5 条 —— 和 tab 上那个 0 是同一个坑，两处必须同口径。
     */
    count: subtreeItemCount(node),
    active: collectionId.value === node.id,
    // 封面随树下发：库页集合格子靠它渲染，树组装时漏掉就永远显示默认流光
    cover: node.cover || '',
    // 封面显示位置（CSS object-position；仅图片型封面生效）
    coverPosition: node.coverPosition || '',
    // 说明随树下发：右键「编辑集合」要用现值回填，不能让用户在空框里重填
    docMd: node.docMd || ''
  }));
  return [
    {
      id: null,
      name: '精选',
      depth: 0,
      parentId: null,
      count: status.value.totals?.items ?? total.value,
      active: collectionId.value == null && !unfiled.value
    },
    ...rows
  ];
});

/**
 * 是否处于搜索/筛选态
 */
const searching = computed(() => Boolean(q.value.trim()) || selectedTemplateIds.value.length > 0);

/**
 * 当前选中集合要查哪些 id
 */
function selectedCollectionIds(): number | number[] | 'none' | null {
  if (unfiled.value) return 'none';
  const id = collectionId.value;
  if (id == null) return null;
  if (!searching.value) return id; // 普通浏览：只看这一层的直属条目
  const node = findNode(collections.value, id);
  if (!node) return id; // 树里找不到（目录还没加载完）就退回单值，别把查询弄崩
  const ids = subtreeIds(node);
  return ids.length > 1 ? ids : id;
}

/**
 * 二级分类 tab 条
 */
const tabRows = computed<LibraryTabRow[]>(() => {
  if (unfiled.value) return [];
  const id = collectionId.value;
  if (id == null) return [];
  const path = pathTo(collections.value, id);
  return path
    .map((node, index) => ({
      parentId: node.id,
      parentName: node.name,
      parentCount: subtreeItemCount(node),
      level: index,
      items: (node.children ?? []).map(child => ({
        id: child.id,
        name: child.name,
        count: subtreeItemCount(child),
        active: path[index + 1]?.id === child.id
      })),
      activeId: path[index + 1]?.id ?? null
    }))
    .filter(row => row.items.length > 0);
});

/**
 * 当前选中集合的祖先链（面包屑）
 */
const crumb = computed<LibraryCrumb[]>(() => {
  if (unfiled.value) return [];
  const id = collectionId.value;
  if (id == null) return [];
  const path = pathTo(collections.value, id);
  return path.map((node, index) => ({
    id: node.id,
    name: node.name,
    depth: Number(node.depth ?? index) || index,
    current: index === path.length - 1
  }));
});

/**
 * 卡片角标文案：条目所用模板的名字（模板即类别）
 */
function templateNameOf(item: VaultItemSummary): string {
  return templateStore.byId(item.templateId)?.name || '';
}

/**
 * 条目卡片封面地址：有 `cover.url` 用 `cover.url`（外链原样、同源文件补版本戳），
 * 旧服务端未下发 `url` 时回退按 role 拼同源文件地址。
 */
function cardCoverUrl(publicId: string, cover: VaultItemCover, version: number): string {
  const raw = cover.url || fileUrl(publicId, cover.role, 0);
  if (/^https?:\/\//i.test(raw)) return raw;
  return raw.includes('?') ? `${raw}&v=${version}` : version > 0 ? `${raw}?v=${version}` : raw;
}

/** 卡片：封面角色与是否 HTML 由服务端 `item.cover` 直接给出 */
const cards = computed<LibraryCard[]>(() =>
  items.value.map(item => {
    const cover = item.cover ?? null;
    // [!] 换封面后版本戳变化 → URL 变化 → <img>/<iframe> 的 src 真的更新，浏览器重发请求。
    //    不加这个，src 字符串一模一样，Vue 不更新 DOM，用户看到的就是「换了没反应」。
    const cv = getCoverVersion(item.publicId);
    // [!] 入口卡片封面只读服务端选的 `cover.role`（cover → preview → thumb）——
    //    与详情页展示图（source）严格分开。type=html（显式字段）→ iframe inline 跑动效；
    //    否则 <img>。
    const coverIsHtml = cover?.type === 'html';
    return {
      publicId: item.publicId,
      title: item.title || '(未命名)',
      summary: item.summary || '还没写介绍',
      // 模板是唯一绑定层：角标显示条目所用模板名（templateId → 模板清单），
      // 不再显示历史 kind 闭集名。
      kindName: templateNameOf(item),
      tags: item.tags ?? [],
      // [!] 封面地址优先用服务端算好的 `cover.url`：
      //    · 外链图片 URL（text/uri-list）→ 原样用（外链不能拼同源版本戳）
      //    · 普通图片文件 → 同源文件地址 + `cv` 版本戳（换封面后浏览器必然重取）
      coverUrl: cover && !coverIsHtml ? cardCoverUrl(item.publicId, cover, cv) : null,
      coverPosition: cover && !coverIsHtml ? normalizeCoverPosition(cover.position) || '50% 50%' : '50% 50%',
      // 旧契约的 meta.cardBg / meta.cardRatio 已随 meta 删除，卡片背景与比例固定默认值
      cardBg: '',
      cardRatio: '',
      animatedCover: coverIsHtml,
      animatedSrc: coverIsHtml && cover ? liveCoverUrl(item.publicId, 0, cv, cover.role) : '',
      fileCount: item.fileCount ?? 0,
      visibility: item.visibility,
      collectionText: collectionPath(collections.value, item.collectionId),
      updatedText: relativeTime(item.updatedAt)
    };
  })
);

/** 总页数 */
const pageCount = computed(() => Math.max(1, Math.ceil(total.value / PAGE_SIZE)));

/* ── 动作 ─────────────────────────────────────────────────────────────── */

/** 切到「精选」（按访问量排序的全库资源）；与集合 / 未归类 / 筛选互斥 */
function selectFeatured(): void {
  featured.value = true;
  q.value = '';
  selectedTemplateIds.value = [];
  collectionId.value = null;
  unfiled.value = false;
  page.value = 1;
  void loadResults();
}

/** 提交搜索（清空输入后回车 = 取消关键词）；搜索即退出精选 */
function submitSearch(): void {
  featured.value = false;
  page.value = 1;
  void loadResults();
}

/** 选集合（`null` = 精选）；选集合必然退出精选与「未归类」 */
function selectCollection(id: number | null): void {
  featured.value = false;
  unfiled.value = false;
  collectionId.value = id;
  page.value = 1;
  void loadResults();
}

/** 切到「未归类」（与精选 / 选集合互斥） */
function selectUnfiled(): void {
  featured.value = false;
  unfiled.value = true;
  collectionId.value = null;
  page.value = 1;
  void loadResults();
}

/** 翻页 */
function setPage(next: number): void {
  const target = Math.min(Math.max(1, next), pageCount.value);
  if (target === page.value) return;
  page.value = target;
  void loadResults();
}

/** 清空全部筛选（回到精选） */
function resetFilters(): void {
  q.value = '';
  featured.value = true;
  selectedTemplateIds.value = [];
  collectionId.value = null;
  unfiled.value = false;
  page.value = 1;
  void loadResults();
}

/** 打开条目详情 */
function openItem(publicId: string): void {
  void router.push({ name: 'item', params: { publicId } });
}

/** 去集合树管理页 */
function goCollections(): void {
  void router.push({ name: 'collections' });
}

/** 刚复制成功的 id（1.6s 后清空，卡片上的按钮据此切成「已复制」） */
const copiedId = ref('');

/** 复制 publicId 的定时器（连点两次时把上一个取消，别让第一枚按钮提前复位） */
let copiedTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * 复制条目的 12 位 publicId
 *
 * 这是本应用最高频的动作：把 id 粘给 AI，让它 `GET /items/:publicId`。
 * 失败不弹窗打断 —— 返回 false 就什么都不做，用户再点一次即可。
 *
 * @param publicId 条目 id
 * @returns 无
 */
function copyPublicId(publicId: string): void {
  void copyText(publicId).then(ok => {
    if (!ok) return;
    copiedId.value = publicId;
    if (copiedTimer) clearTimeout(copiedTimer);
    copiedTimer = setTimeout(() => {
      copiedId.value = '';
      copiedTimer = null;
    }, 1600);
  });
}

/**
 * 替换条目封面（卡片右键菜单用）
 *
 * @param publicId 条目 id
 * @param file 新封面文件（真图片二进制 / .url 文本 / .html 文本）
 * @param position 可选：图片型封面的显示位置（`"X% Y%"`；不传保持原位置）
 * @param coverType 可选：显式封面类型（'image'/'url'/'html'；随上传落 `cover_type`）
 * @returns 无
 */
const replacingCover = ref('');
async function replaceCover(publicId: string, file: File, position?: string, coverType?: string): Promise<void> {
  if (replacingCover.value) return;
  replacingCover.value = publicId;
  error.value = '';
  try {
    await replaceItemCover(publicId, file, position, coverType);
    await loadResults();
  } catch (err) {
    error.value = err instanceof Error ? err.message : '更换封面失败';
    log.warn('更换封面失败', { publicId, err });
  } finally {
    replacingCover.value = '';
  }
}

/**
 * 读取某条目的当前封面（库页「更换封面」弹窗回填用）
 *
 * @param publicId 条目 id
 * @returns `{ html, url, position }`；失败向上抛出（由调用方决定是否轻提示）
 */
async function loadItemCover(publicId: string): Promise<{ html: string; url: string; position: string }> {
  return resolveItemCoverSource(publicId);
}

/**
 * 清除某条目的封面（库页「更换封面」弹窗里的「清除封面」）
 *
 * 删光该条目 `cover` role 的文件并 bump 版本戳，最后重拉结果集让卡片立刻回到默认占位。
 *
 * @param publicId 条目 id
 * @returns 无
 */
async function clearItemCover(publicId: string): Promise<void> {
  if (replacingCover.value) return;
  replacingCover.value = publicId;
  error.value = '';
  try {
    await clearItemCoverFiles(publicId);
    // 清除封面时显示位置一并归零（下次新设封面回到默认居中）
    await saveItemCoverPosition(publicId, '');
    await loadResults();
  } catch (err) {
    error.value = err instanceof Error ? err.message : '清除封面失败';
    log.warn('清除封面失败', { publicId, err });
    throw err;
  } finally {
    replacingCover.value = '';
  }
}

/**
 * 改集合名字 / 说明 / 封面（库页集合卡片右键编辑 + 设置封面弹窗）
 */
async function updateCollection(
  id: number,
  patch: { name?: string; docMd?: string; cover?: string; coverPosition?: string }
): Promise<boolean> {
  error.value = '';
  try {
    await patchCollection(id, patch);
    // 只刷新集合树：改集合名/封面/文档不影响状态 totals 与结果集
    // 写操作后必须强制重取（绕过缓存），侧栏与卡片才会立刻同步
    await collectionsStore.load(true);
    return true;
  } catch (err) {
    error.value = err instanceof Error ? err.message : '保存集合失败';
    log.warn('保存集合失败', { id, err });
    return false;
  }
}

/**
 * 上传集合封面图片（设置封面弹窗选了本地图时走 multipart，后端落真图片文件）
 *
 * @param id 集合主键
 * @param file 已压缩的图片文件（弹窗保存链路经 coverPayloadToFile 压缩）
 * @param position 可选：封面显示位置（`"X% Y%"`）
 * @returns 成功与否（版式据此关弹窗）
 */
async function uploadCollectionCoverById(id: number, file: File, position?: string): Promise<boolean> {
  error.value = '';
  try {
    await uploadCollectionCover(id, file, position);
    // 上传后必须强制重取集合树（封面地址带行更新时间戳，重取后 URL 自变）
    await collectionsStore.load(true);
    return true;
  } catch (err) {
    error.value = err instanceof Error ? err.message : '封面上传失败';
    log.warn('集合封面上传失败', { id, err });
    return false;
  }
}

/** 去上传页；带上当前集合，点「入库」就进当前目录 */
function goCreate(): void {
  const query = collectionId.value != null && !featured.value ? { collection: String(collectionId.value) } : {};
  void router.push({ name: 'new', query });
}

const ctx: LibraryViewContext = {
  q,
  tree,
  tabRows,
  crumb,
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
  canManageCollections,
  refresh,
  copyPublicId,
  copiedId,
  replaceCover,
  replacingCover,
  loadItemCover,
  clearItemCover,
  updateCollection,
  uploadCollectionCover: uploadCollectionCoverById
};

onMounted(() => {
  // 状态条走 /catalog、集合树走 /collections、模板名册走模板 store（/templates）
  // 均走各自 store 缓存；写操作后由版本号 / force 失效
  void init();
});
</script>

<template>
  <!-- 页面长什么样在主题包里；容器只准备 ctx -->
  <ThemeView page="library" :device="device" :ctx="ctx" scope="inherit" />
</template>

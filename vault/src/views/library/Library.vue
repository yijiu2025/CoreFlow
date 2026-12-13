<script setup lang="ts">
/**
 * 库浏览 —— 业务容器
 *
 * 只有这一页知道「数据从哪来」：`GET /catalog` 给分类树 + 计数 + 标签云，
 * `GET /search` 给结果集。版式（`themes/default/<设备>/library/`）只画。
 *
 * 三处刻意收敛的地方：
 *   ① **筛选状态是唯一真相**：kind / collection / tag / q 都在这里，URL 只读一次
 *      （从集合管理页跳进来带 `?collection=`），之后不再回写 —— 回写会让"分享一条
 *      带筛选的链接"变成隐性 API，而 AI 走的是 `/search` 而不是页面地址；
 *   ② **封面优先级**由这里判（`cover` → `preview` → `thumb`），版式拿到的是 URL；
 *   ③ 请求带 epoch：连点筛选时后到的旧响应必须丢弃，否则列表会"闪回上一组结果"。
 *
 * @author yijiu2025
 * @since 2026-12-07
 */
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ThemeView } from 'skinsuite/vue';
import {
  fetchCatalog,
  fetchTemplates,
  searchItems,
  fileUrl,
  liveCoverUrl,
  updateCollection as patchCollection
} from '@/api/vault';
import { getCoverVersion, replaceItemCover } from '@/utils/cover';
import { readCover } from '@/utils/meta-blocks';
import type { VaultCatalog, VaultItemSummary } from '@/api/types';
import { useTaxonomyStore } from '@/stores/taxonomy';
import { relativeTime, copyText } from '@/utils/format';
import { collectionPath, findNode, flattenTree, pathTo, subtreeIds, subtreeItemCount } from '@/utils/tree';
import { useRenderDevice } from '@/views/device/useRenderDevice';
import { createLogger } from 'wb-logkit';
import type {
  LibraryCard,
  LibraryCrumb,
  LibraryKindFacet,
  LibraryTabRow,
  LibraryTagFacet,
  LibraryTreeRow,
  LibraryViewContext
} from '@/theme/views/library';

const log = createLogger('vault:library');

const route = useRoute();
const router = useRouter();
const device = useRenderDevice();
const taxonomy = useTaxonomyStore();

/** 每页条数（网格 4 列 × 6 行 = 24，一屏半） */
const PAGE_SIZE = 24;

/** 从 query 读一次初始筛选（`?collection=` / `?kind=` / `?tag=` / `?q=`） */
function readQuery(): { collection: number | null; kinds: string[]; tags: string[]; q: string } {
  const asText = (value: unknown): string => (Array.isArray(value) ? String(value[0] ?? '') : String(value ?? ''));
  const collectionRaw = Number(asText(route.query.collection));
  return {
    collection: Number.isFinite(collectionRaw) && collectionRaw > 0 ? collectionRaw : null,
    kinds: asText(route.query.kind)
      .split(',')
      .map(item => item.trim())
      .filter(Boolean),
    tags: asText(route.query.tag)
      .split(',')
      .map(item => item.trim())
      .filter(Boolean),
    q: asText(route.query.q)
  };
}

const initial = readQuery();

/* ── 筛选状态（唯一真相） ─────────────────────────────────────────────── */
const q = ref(initial.q);
const selectedKinds = ref<string[]>(initial.kinds);
const collectionId = ref<number | null>(initial.collection);
const selectedTags = ref<string[]>(initial.tags);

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
 *
 * [!] 它替代了原来「全部资源」这个顶层菜单 —— 顶层不再有「啥都铺出来」的入口，
 *    只有热门精选；想找具体内容走搜索，想按分类看走集合下钻。
 */
/**
 * [!] 带 `?collection=` 进来（详情页面包屑「4卡滑动」就是这条路径）时，
 *    **不能停在精选态**：版式的 `showCollectionTiles` 要求 `!featured`，否则当前层
 *    即使有子集合也不画集合格子；而不少集合自己不挂条目、只有子集合，于是结果区
 *    一片空白 —— 用户说的「点这里打开内容空白」正是这个。
 *    带 kind / tag / q 进来属于搜索态，同样不算精选。
 */
const featured = ref(
  initial.collection == null && !initial.q && initial.kinds.length === 0 && initial.tags.length === 0
);

/* ── 数据 ─────────────────────────────────────────────────────────────── */
const catalog = ref<VaultCatalog>({ kinds: [], collections: [], tags: [] });
const items = ref<VaultItemSummary[]>([]);
const total = ref(0);
/**
 * 「未归类」条数
 *
 * 取 `catalog.totals.unfiled`（后端全库口径），**不要从 `items` 里数**：后者只有
 * 当前这一页（≤ 20 条），数出来永远是个小数字，而且随筛选一起变 —— 用户看到
 * 「未归类 3」会以为已经整理干净了。
 *
 * 后端没发这个字段时返回 `null`（版式画 `—`），**不要兜成 0** —— 0 是一个结论
 * （「一条都没漏」），未知就是未知。
 */
const unfiledCount = computed(() => catalog.value.totals?.unfiled ?? null);
const page = ref(1);
const loading = ref(true);
const error = ref('');

/** 请求 epoch：旧响应回来时直接丢弃 */
let epoch = 0;

/** 当前筛选快照（避免并发修改） */
function currentQuery(): Parameters<typeof searchItems>[0] {
  return {
    q: q.value,
    kind: selectedKinds.value,
    collection: selectedCollectionIds(),
    tags: selectedTags.value,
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
async function loadResults(): Promise<void> {
  const myEpoch = ++epoch;
  loading.value = true;
  error.value = '';
  try {
    const result = await searchItems(currentQuery());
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
 * 拉分类树 / 计数 / 标签云
 *
 * @returns 无
 */
async function loadCatalog(): Promise<void> {
  try {
    catalog.value = await fetchCatalog();
  } catch (err) {
    // 目录失败不该把结果区也清空：搜索仍然可用，标签与树退化为空
    log.warn('分类目录加载失败', err);
  }
}

/**
 * 首次进入 / 刷新
 *
 * [!] 必须**先目录、后结果**，不能 `Promise.all` 并发：
 *    `selectedCollectionIds()` 要靠分类树把「选中一级分类」展开成整棵子树的 id 串。
 *    并发时 search 往往抢在 catalog 之前发出（实测两个请求同时起飞、search 先回），
 *    那一刻树还是空的 → `findNode` 找不到 → 退回单值父级 id → 子集合里的条目一条都查不到，
 *    页面表现为「点进有子分类的分类，列表是空的」，而 tab 上的计数却正常（计数来自 catalog）。
 *
 * @returns 无
 */
async function refresh(): Promise<void> {
  await loadCatalog();
  await loadResults();
}

/**
 * 路由 query 变化时同步筛选状态
 *
 * 从详情页点面包屑会换路由名 → 组件重新挂载，setup 里的 `readQuery()` 已经能读到。
 * 但在库页内部只改 query（同一个组件被复用）时 setup 不会重跑，这里兜住，
 * 避免「URL 变了、列表没变」。同时保证 `featured` 一定退出，见上面的初始化注释。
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

/** kind 筛选条：9 个闭集全列出来（计数为 0 也列，否则用户以为库里没有这类） */
/**
 * 品类胶囊 —— **按库里真有的数据出**，不按闭集铺一遍
 *
 * 闭集（服务端 taxonomy.kinds）回答的是"能传什么"，那是上传页与 `/spec` 的职责；库浏览页回答的是
 * "我这儿有什么"。所以只列 `catalog.kinds` 里**计数 > 0** 的品类，并按数量降序
 * —— 常用的排前面，没有数据的根本不出现在这一行。
 *
 * 这样也顺手解决了"点了某个品类还是空列表"的问题：列出来的每个胶囊点下去都一定有条目。
 * 一条都没有时这一行整个不出现（版式用 `.lib__kinds--empty` 收掉），不画空行。
 */
const kinds = computed<LibraryKindFacet[]>(() => {
  const counts = new Map<string, number>();
  for (const row of catalog.value.kinds ?? []) {
    // [!] 后端这里的字段叫 `key`（不是 `kind`），见 `api/types.ts` 的同名注释
    if (!taxonomy.isVaultKind(row.key)) continue;
    const count = Number(row.count) || 0;
    if (count > 0) counts.set(row.key, count);
  }
  /*
   * 选中了、但已经一条都不剩的品类要补回来。
   *
   * 这一行现在是**取消品类筛选**的唯一入口：页头那枚「全部品类」已经删掉，
   * 已选条件那一行按设计也不列品类（见版式里 `chips` 的注释）。如果照"计数 > 0"
   * 把它滤掉，就会出现：筛着品类 X → 删掉最后一条 X → 胶囊消失、筛选还在 →
   * 列表永远空，而且没有任何地方能把它撤掉。
   * 补一条 `count: 0` 的胶囊，它的语义是"点一下取消"，不是"再筛一次"。
   */
  for (const kind of selectedKinds.value) {
    if (taxonomy.isVaultKind(kind) && !counts.has(kind)) counts.set(kind, 0);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([kind, count]) => ({
      kind,
      name: taxonomy.kindName(kind),
      count,
      active: selectedKinds.value.includes(kind)
    }));
});

/** 集合树：首行「全部」+ 三层展开 */
const tree = computed<LibraryTreeRow[]>(() => {
  const rows = flattenTree(catalog.value.collections).map(({ node, depth }) => ({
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
    // 封面两个字段随树下发：库页集合格子靠它们渲染，树组装时漏掉就永远显示默认流光
    cover: node.cover || '',
    coverHtml: node.coverHtml || '',
    // 说明随树下发：右键「编辑集合」要用现值回填，不能让用户在空框里重填
    docMd: node.docMd || ''
  }));
  return [
    {
      id: null,
      name: '精选',
      depth: 0,
      parentId: null,
      count: catalog.value.totals?.items ?? total.value,
      active: collectionId.value == null && !unfiled.value
    },
    ...rows
  ];
});

/** 一级集合（去掉首行「全部资源」）—— 侧栏「一级集合 (Depth 0)」分组只列这一批 */
const rootRows = computed(() => tree.value.filter(row => row.id !== null && row.depth === 0));

/** 集合总数（侧栏「集合树管理」行右侧的数字） */
const collectionCount = computed(() => Math.max(0, tree.value.length - 1));

/**
 * 是否处于搜索/筛选态
 *
 * [!] 普通浏览时画廊只画集合入口，条目不直接铺（用户口径：内容通过搜索展示，
 *    一般不直接展示）。只有关键词 / 品类 / 标签任一命中时才算搜索态，
 *    此时结果区才显示条目，且查询允许跨层。
 */
const searching = computed(
  () => Boolean(q.value.trim()) || selectedKinds.value.length > 0 || selectedTags.value.length > 0
);

/**
 * 当前选中集合要查哪些 id
 *
 * [!] 普通浏览只查**当前集合直属**条目，不展开子树。选中「动效」时如果展开整棵子树，
 *    会把「卡片滑动」里的条目也查出来 → 深层内容上浮到父层、而且一直跟着父层显示。
 *    搜索态才展开整棵子树，保证「内容通过搜索展示」能跨层命中。
 *
 * 「未归类」直接返回 `'none'`（后端认这个字面量），不走树查找。
 */
function selectedCollectionIds(): number | number[] | 'none' | null {
  if (unfiled.value) return 'none';
  const id = collectionId.value;
  if (id == null) return null;
  if (!searching.value) return id; // 普通浏览：只看这一层的直属条目
  const node = findNode(catalog.value.collections, id);
  if (!node) return id; // 树里找不到（目录还没加载完）就退回单值，别把查询弄崩
  const ids = subtreeIds(node);
  return ids.length > 1 ? ids : id;
}

/**
 * 二级分类 tab 条
 *
 * 按「根 → 当前选中」这条路径逐级展开：路径上每个节点贡献一行「它的子集合」。
 * 选中一级 A → 一行（A 的子集合）；再点 A1 → 两行（A 的子集合里 A1 高亮 + A1 的子集合）。
 * 最多三层，所以实际最多两行，不会堆成瀑布。
 *
 * 数字一律用 `subtreeItemCount`（整棵子树），不用 `child.itemCount`（只算这一层）：
 * 父集合自己不挂条目，用直接计数会让 tab 上写着 0、点进去却有 5 条。
 */
const tabRows = computed<LibraryTabRow[]>(() => {
  if (unfiled.value) return [];
  const id = collectionId.value;
  if (id == null) return [];
  const path = pathTo(catalog.value.collections, id);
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
 *
 * 与 `tabRows` 同源（都是 `pathTo`），区别是它回答「我在哪一层」而不是「这一层有哪些兄弟」。
 * 未选中集合时为空数组 —— 版式据此决定要不要画面包屑行。
 */
const crumb = computed<LibraryCrumb[]>(() => {
  if (unfiled.value) return [];
  const id = collectionId.value;
  if (id == null) return [];
  const path = pathTo(catalog.value.collections, id);
  return path.map((node, index) => ({
    id: node.id,
    name: node.name,
    depth: Number(node.depth ?? index) || index,
    current: index === path.length - 1
  }));
});

/** 标签云（最多 24 个，避免一屏全是标签把列表挤走） */
const tags = computed<LibraryTagFacet[]>(() =>
  catalog.value.tags.slice(0, 24).map(row => ({
    tag: row.tag,
    count: row.count,
    active: selectedTags.value.includes(row.tag)
  }))
);

/**
 * 卡片背景 / 比例收敛（来自条目 meta）
 *
 * 数据来自后端 meta，但仍按白名单收敛后才交给版式写进内联 style：
 * - 比例只认固定几档，非法值回退空串（版式再回退 4 / 3）。
 * - 背景只认 http(s) 图片地址，构造成 CSS `url()`；其余（颜色 / 渐变 / 脚本）
 *   一律不拼进 style，避免把不可信字符串写成 CSS。
 */
const CARD_RATIOS = new Set(['4 / 3', '1 / 1', '16 / 9', '3 / 2', '9 / 16', '2 / 1']);
function normalizeCardRatio(raw: unknown): string {
  const v = typeof raw === 'string' ? raw.trim() : '';
  return CARD_RATIOS.has(v) ? v : '';
}
function normalizeCardBg(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const v = raw.trim();
  if (!/^https?:\/\/[^\s"'<>]+$/i.test(v)) return '';
  return `center / cover no-repeat url("${v.replace(/"/g, '%22')}")`;
}

/**
 * 模板名映射（code → name）：卡片角标要显示条目所用模板的名字。
 *
 * 模板清单从 `/api/vault/v1/templates` 拉一次（失败静默回落空表，角标退回 code）。
 */
const templateNames = ref<Map<string, string>>(new Map());
async function loadTemplateNames(): Promise<void> {
  try {
    const res = await fetchTemplates(false);
    templateNames.value = new Map(res.templates.map(tpl => [tpl.code, tpl.name]));
  } catch (err) {
    log.warn('模板清单加载失败，卡片角标退回模板编码', err);
  }
}

/**
 * 卡片角标文案：条目所用模板的名字
 *
 * 条目落库时已写 `meta.templateCode`（见 ItemCreate 提交），这里只查名字。
 * 找不到模板（老条目 / 模板已删）时退回 `meta.templateCode` 本身，最后退回空串不渲染角标。
 */
function templateNameOf(item: VaultItemSummary): string {
  const meta = item.meta && typeof item.meta === 'object' ? item.meta : {};
  const code = typeof meta.templateCode === 'string' ? meta.templateCode.trim() : '';
  if (!code) return '';
  return templateNames.value.get(code) ?? code;
}

/** 卡片：封面 role 的优先级在这里判完 */
const cards = computed<LibraryCard[]>(() =>
  items.value.map(item => {
    const roles = item.roles ?? [];
    const coverRole =
      roles.find(role => role === 'cover') ??
      (roles.includes('preview') ? 'preview' : roles.includes('thumb') ? 'thumb' : null);
    const meta = item.meta && typeof item.meta === 'object' ? item.meta : {};
    // [!] 换封面后版本戳变化 → URL 变化 → <img>/<iframe> 的 src 真的更新，浏览器重发请求。
    //    不加这个，src 字符串一模一样，Vue 不更新 DOM，用户看到的就是「换了没反应」。
    const cv = getCoverVersion(item.publicId);
    // [!] 入口卡片封面只读 `cover` role —— 与详情页展示图（source）严格分开。
    //    cover 是 HTML（meta.cover.type === 'html'，老条目回落 meta.coverIsHtml）→ iframe inline 跑动效；是图片 → <img>。
    const hasCover = roles.includes('cover');
    const coverIsHtml = hasCover && readCover(meta).type === 'html';
    return {
      publicId: item.publicId,
      title: item.title || '(未命名)',
      summary: item.summary || '还没写介绍',
      // 模板是唯一绑定层：角标显示条目所用模板名（meta.templateCode → 模板清单），
      // 不再显示历史 kind 闭集名（新建条目 kind 统一兜底 'component'，那儿永远是「组件片段」）。
      kindName: templateNameOf(item),
      tags: item.tags ?? [],
      coverUrl: coverIsHtml ? null : coverRole ? fileUrl(item.publicId, coverRole, 0, cv) : null,
      cardBg: normalizeCardBg(meta.cardBg),
      cardRatio: normalizeCardRatio(meta.cardRatio),
      animatedCover: coverIsHtml,
      animatedSrc: coverIsHtml ? liveCoverUrl(item.publicId, 0, cv, 'cover') : '',
      fileCount: item.fileCount ?? 0,
      visibility: item.visibility,
      collectionText: collectionPath(catalog.value.collections, item.collectionId),
      updatedText: relativeTime(item.updatedAt)
    };
  })
);

/** 总页数 */
const pageCount = computed(() => Math.max(1, Math.ceil(total.value / PAGE_SIZE)));

/** 已生效的筛选条数 */
const activeFilters = computed(
  () =>
    selectedKinds.value.length +
    selectedTags.value.length +
    (collectionId.value != null || unfiled.value ? 1 : 0) +
    (q.value.trim() ? 1 : 0)
);

/* ── 动作 ─────────────────────────────────────────────────────────────── */

/** 切到「精选」（按访问量排序的全库资源）；与集合 / 未归类 / 筛选互斥 */
function selectFeatured(): void {
  featured.value = true;
  q.value = '';
  selectedKinds.value = [];
  selectedTags.value = [];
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

/** 切换品类多选 */
function toggleKind(kind: string): void {
  featured.value = false;
  selectedKinds.value = selectedKinds.value.includes(kind)
    ? selectedKinds.value.filter(item => item !== kind)
    : [...selectedKinds.value, kind];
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

/** 切换标签 */
function toggleTag(tag: string): void {
  featured.value = false;
  selectedTags.value = selectedTags.value.includes(tag)
    ? selectedTags.value.filter(item => item !== tag)
    : [...selectedTags.value, tag];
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
  selectedKinds.value = [];
  selectedTags.value = [];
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
 * 后端同 role 是追加，所以「换封面」= 删光旧文件 + 传新文件，语义收在
 * `@/utils/cover`，与详情页编辑弹窗共用同一套 —— 这正是用户说的「编辑和上传
 * 不同步」的根因：两边各写一套，一边改了另一边没改。
 *
 * [!] 图片和 HTML 都收，但**都只替换 `cover` role**（库页入口卡片封面）：
 *    HTML 是动态封面形态，库页卡片用 iframe inline 跑它；详情页展示图 `source`
 *    是另一块，换封面绝不碰。分流在 util 里做，这里不拦文件类型 ——
 *    早期在这里把 HTML 拒掉是错的，已撤销。
 * 成功后重拉结果集，库页卡片封面立刻刷新，不用手动点刷新。
 *
 * @param publicId 条目 id
 * @param file 新封面文件（图片 / HTML）
 * @returns 无
 */
const replacingCover = ref('');
async function replaceCover(publicId: string, file: File): Promise<void> {
  if (replacingCover.value) return;
  replacingCover.value = publicId;
  error.value = '';
  try {
    await replaceItemCover(publicId, file);
    await loadResults();
  } catch (err) {
    error.value = err instanceof Error ? err.message : '更换封面失败';
    log.warn('更换封面失败', { publicId, err });
  } finally {
    replacingCover.value = '';
  }
}

/**
 * 改集合名字 / 说明 / 封面（库页集合卡片右键编辑 + 设置封面弹窗）
 *
 * [!] 只提交调用方明确传入的字段，不从别处拼完整对象：设置封面时带 cover/coverHtml，
 *    改名字时只带 name/docMd —— 混在一起会把对方已存的值洗掉。
 *    成功后重拉目录，侧栏与卡片立刻同步，不用刷新整页。
 */
async function updateCollection(
  id: number,
  patch: { name?: string; docMd?: string; cover?: string; coverHtml?: string }
): Promise<boolean> {
  error.value = '';
  try {
    await patchCollection(id, patch);
    await loadCatalog();
    return true;
  } catch (err) {
    error.value = err instanceof Error ? err.message : '保存集合失败';
    log.warn('保存集合失败', { id, err });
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
  kinds,
  tree,
  tabRows,
  crumb,
  tags,
  cards,
  searching,
  featured,
  total,
  page,
  pageCount,
  loading,
  error,
  activeFilters,
  submitSearch,
  toggleKind,
  selectFeatured,
  selectCollection,
  selectUnfiled,
  unfiled,
  unfiledCount,
  toggleTag,
  setPage,
  resetFilters,
  openItem,
  goCreate,
  goCollections,
  refresh,
  copyPublicId,
  copiedId,
  replaceCover,
  replacingCover,
  updateCollection
};

onMounted(() => {
  void taxonomy.load();
  void loadTemplateNames();
  void refresh();
});
</script>

<template>
  <!-- 页面长什么样在主题包里；容器只准备 ctx -->
  <ThemeView page="library" :device="device" :ctx="ctx" scope="inherit" />
</template>

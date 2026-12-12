<script setup lang="ts">
/**
 * 条目详情 —— 业务容器
 *
 * 只做四件事：取详情、定封面、按 role 分组、把 meta 摊平成可读行。
 *
 * 三个判断留在这里而不是版式里：
 *   ① 预览图取哪个 role（`preview` → `cover` → `thumb`）—— 版式不做优先级；
 *   ② `meta` 怎么显示（标量直出、数组逗号连、对象转 JSON）—— 版式不解释语义；
 *   ③ 删除 / 发布要不要二次确认 —— 这是业务决策，不是排版。
 *
 * @author yijiu2025
 * @since 2026-12-07
 */
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import type { Ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ThemeView } from 'skinsuite/vue';
import {
  deleteItem,
  deleteItemFile,
  fetchBlocks,
  fetchCatalog,
  fetchItemEnvelope,
  fetchTemplate,
  fileUrl,
  liveCoverUrl,
  publishItem,
  updateItem,
  uploadItemFile
} from '@/api/vault';
import type { VaultBlock, VaultCollection, VaultItem, VaultTemplate } from '@/api/types';
import {
  DEFAULT_TEMPLATES,
  KIND_META,
  PREVIEW_ROLES,
  ROLES,
  ROLE_GROUPS,
  ROLE_META,
  isVaultKind,
  roleBlock,
  roleLabel
} from '@/constants/vault';
import { copyText, formatBytes, formatDateTime, isImageMime } from '@/utils/format';
import { renderMarkdown } from '@/utils/markdown';
import {
  getFileVersion,
  replaceItemCover,
  replaceItemRoleFiles
} from '@/utils/cover';
import { flattenTree, pathTo } from '@/utils/tree';
import { useRenderDevice } from '@/views/device/useRenderDevice';
import { createLogger } from 'wb-logkit';
import { blockAlive, TEMPLATE_BLOCK_ORDER, coverFlowStyleOf, type CoverFlowStyle } from '@/utils/template-blocks';
import { buildSandboxBootstrap, DISPLAY_MESSAGE_TYPES, parseVaultMessage, randomToken } from '@/utils/block-protocol';
import type { TemplateBlockCode } from '@/api/types';
import type {
  ItemCollectionCrumb,
  ItemDraft,
  ItemEditSlot,
  ItemFileGroup,
  ItemGalleryImage,
  ItemMetaRow,
  ItemPlaceNode,
  ItemRoleOption,
  ItemSpec,
  ItemSpecAssert,
  ItemSpecCanvas,
  ItemSpecCollapse,
  ItemSpecGrid,
  ItemSpecRatio,
  ItemSpecRel,
  ItemViewContext
} from '@/theme/views/item';

const log = createLogger('vault:item');

const route = useRoute();
const router = useRouter();
const device = useRenderDevice();

const item = ref<VaultItem | null>(null);
const itemTemplate = ref<VaultTemplate | null>(null);
const collections = ref<VaultCollection[]>([]);
/**
 * GET /items/:id 的原始响应信封（编辑弹窗「API 返回的数据」直接显示它）
 *
 * [!] 不用前端拼：`fetchItemEnvelope` 原样保留 `{ code, message, data }`，后端多给/少给
 *    一个字段（比如 `data.missingRequiredRoles`）这里立刻看得见。用 `fetchItem` 摊平后
 *    再还原，等于自己编一份返回体 —— 用户问「返回的全不全」时就骗过去了。
 */
const apiEnvelope = ref<unknown>(null);
/** 全库标签云（编辑弹窗的标签搜索候选项；随详情的 catalog 一起取，不另发请求） */
const catalogTags = ref<Array<{ tag: string; count: number }>>([]);
const loading = ref(true);
const error = ref('');
const copied = ref(false);
const publishing = ref(false);
const publishError = ref('');

/* ── 改元数据 ────────────────────────────────────────────────────────── */

const editing = ref(false);
const saving = ref(false);
const editError = ref('');
const metaError = ref('');
const draft = reactive<ItemDraft>({
  title: '',
  summary: '',
  tags: '',
  collectionId: null,
  visibility: 'private',
  status: 'draft',
  meta: '{}',
  prompt: ''
});

/* ── 删单个文件 ──────────────────────────────────────────────────────── */

/**
 * 正在删的那个文件的键（`role#index`，空串 = 没有进行中的删除）
 *
 * 用键不用布尔：删 A 的时候 B 那行不该跟着变成「删除中…」。
 * 也不能只用 role —— 同一个 role 现在可以挂多张，按 role 删会连带删掉别的。
 */
const removingKey = ref('');

/* ── 附件（编辑弹窗里的一个分区） ────────────────────────────────────── */

/** 附件区是否展开（`openUpload` 进来时直接展开） */
const attachOpen = ref(false);
/** 默认落 `attachment`：闭集里最中性的一个，猜错也不会顶掉必需文件 */
const uploadRole = ref('attachment');
const uploading = ref(false);
const uploadProgress = ref(0);
const uploadError = ref('');

/** publicId（路由参数，正常不会为空） */
const publicId = computed(() => String(route.params.publicId ?? ''));

/**
 * 预览区直接跑 HTML 的条目白名单
 *
 * 不是所有带 source 文件的条目都该把效果图换掉 —— 版式 A/B/C/D 那些图片条目照旧
 * 走图集。这里只登记明确要求「看真实运行效果」的那一条；将来别的条目要开，
 * 加一个 publicId 即可，版式与静态资源都不用改。
 */
const LIVE_HTML_PREVIEW_IDS = new Set(['4ExUPS6PDbip']);
/** 同源静态副本（`public/vault-live/`，生产直出 / dev 由 Vite 代理） */
const LIVE_HTML_ASSET = 'vault-live/3d-cover-flow.html';

/**
 * 可交互详情页展示图地址（空串 = 普通图片图集）
 *
 * [!] 优先跑**条目自己的** source：`meta.animatedCover === true` 且有 source role 时
 *    直接给 `?inline=1` 的文件地址，浏览器像加载 GIF 一样自己流式加载 ——
 *    不再 fetch 整份 HTML 塞进 srcdoc（那既臃肿、翻页还重复拉）。
 *
 * [!] 这是**详情页展示图**（source role），跟入口卡片封面（cover）严格分开：
 *    换封面只 bump cover 版本，这里的 URL 绝不能跟着变，否则用户会看到
 *    「我换的是卡片封面，详情页展示图却被重载/改掉」—— 已踩过一次。
 *
 * [!] 静态副本只作老条目兜底：挂在源站根 `/vault-live/`（后端 `web-apps.js` 的
 *    public/ 兜底直出，dev 由 Vite 代理）。绝不能相对 `<base href="/vault/">` 拼：
 *    那样会得到 `/vault/vault-live/…`，命中 vault 的 SPA mount、iframe 套娃白屏。
 */
const enabledSections = computed<Set<string> | null>(() => {
  const list = itemTemplate.value?.detailSections;
  return Array.isArray(list) && list.length > 0 ? new Set(list) : null;
});

function hasDetailSection(key: string): boolean {
  return enabledSections.value === null || enabledSections.value.has(key);
}

/* ── 模板积木开关与排序 ─────────────────────────────────────────────────
 *
 * 模板决定内容显示什么、按什么顺序显示：与新建页 blockGroups 同口径——
 * blocks 声明优先（enabled / order），未声明 blocks 的老模板全部启用、
 * 用默认顺序，旧板块仍由 detailSections 白名单控制，零回归。
 *
 * [!] 积木库是开关源：库里停用 / 删除的积木全端消失（模板里不见、内容里不渲染），
 *    库清单没加载成功时降级放行，不让一次接口失败把整页板块藏没。
 * [!] 编排里没声明的积木板块不渲染（老模板 blocks=null 才全开）：从模板 x 移除
 *    一块积木 = 内容里这块消失，与新建页「未声明即停用」同一判据。
 */
function blockOn(code: string): boolean {
  if (!blockAlive(code, blockLibReady.value ? blockByCode.value : null)) return false;
  const list = itemTemplate.value?.blocks;
  if (!list?.length) return true;
  const found = list.find(item => item.code === code);
  return found ? Boolean(found.enabled) : false;
}

/** 积木排序的 CSS order 值（order × 10；老模板按 TEMPLATE_BLOCK_ORDER 默认序） */
function blockOrder(code: string): number {
  const list = itemTemplate.value?.blocks;
  const idx = TEMPLATE_BLOCK_ORDER.indexOf(code as TemplateBlockCode);
  const fallback = idx >= 0 ? idx + 1 : 9;
  if (!list?.length) return fallback * 10;
  const found = list.find(item => item.code === code);
  return (found ? found.order : fallback) * 10;
}

/**
 * 封面流样式（概况积木 config.flow）：模板决定预览图怎么排。
 * coverflow=3D 居中压邻座（默认）/ grid=网格 / row=横向滑动 / stack=层叠轮播。
 * 判定与模板编辑器下拉、模板预览同一闭集（coverFlowStyleOf）。
 */
const coverFlowStyle = computed<CoverFlowStyle>(() => {
  const list = itemTemplate.value?.blocks;
  const found = list?.find(item => item.code === 'layout-overview');
  return coverFlowStyleOf(found?.config);
});

/**
 * 模板编排里的「额外积木」：不属于内置布局六块、来自积木库的（含自定义代码片段积木）。
 * 详情页按模板顺序把它们渲染出来，做到「装一块积木 + 加进模板 = 新增一种展示」。
 */
const extraBlocks = computed(() => {
  const list = itemTemplate.value?.blocks ?? [];
  const out: Array<{ code: string; name: string; codeHtml: string; order: number }> = [];
  for (const entry of list) {
    if (BUILTIN_LAYOUT_CODES.has(entry.code)) continue;
    if (!entry.enabled) continue;
    const block = blockByCode.value.get(entry.code);
    // 积木已删除（查不到）或库里已停用 → 不渲染，与模板编辑端同一口径
    if (!block || block.enabled === false) continue;
    out.push({
      code: entry.code,
      name: block.name || entry.code,
      codeHtml: block.codeHtml || '',
      order: entry.order
    });
  }
  return out.sort((a, b) => a.order - b.order);
});

/** 内置布局六块（有专用渲染器，不走 sandbox） */
const BUILTIN_LAYOUT_CODES = new Set<string>(TEMPLATE_BLOCK_ORDER);

/** 积木库列表（含自定义积木的 codeHtml）；加载失败降级空表，详情页主体不受影响 */
const blockList = ref<VaultBlock[]>([]);

/** 积木库是否加载成功：失败时 blockOn 降级放行（库没来 ≠ 积木被删） */
const blockLibReady = ref(false);

/** 积木库按编码索引（供额外积木渲染查 codeHtml） */
const blockByCode = computed(() => {
  const map = new Map<string, VaultBlock>();
  for (const block of blockList.value) map.set(block.code, block);
  return map;
});

/** 额外积木 sandbox iframe 的一次性 token（display 方向只收 ready/error/navigate） */
const extraBlockToken = randomToken();
const extraBlockErrors = ref<Record<string, string>>({});

/** 额外积木的 sandbox srcdoc：数据作为内联 JSON 注入，脚本跑在 allow-scripts iframe 里 */
function extraBlockSrc(block: { code: string; codeHtml: string }): string {
  if (!block.codeHtml) return '';
  return (
    buildSandboxBootstrap({
      data: {
        files: (item.value?.files ?? []).map(file => ({
          role: file.role,
          name: file.name,
          mime: file.mime,
          url: fileUrl(publicId.value, file.role, file.index ?? 0, getFileVersion(publicId.value, file.role))
        })),
        meta: item.value?.meta ?? {},
        title: item.value?.title ?? '',
        summary: item.value?.summary ?? ''
      },
      token: extraBlockToken,
      blockCode: block.code,
      blockVersion: 1,
      mode: 'display'
    }) + block.codeHtml
  );
}

function onExtraBlockMessage(event: MessageEvent): void {
  const msg = parseVaultMessage(event.data, extraBlockToken, DISPLAY_MESSAGE_TYPES);
  if (!msg || msg.type !== 'error') return;
  const key = typeof msg.blockCode === 'string' ? msg.blockCode : '';
  if (!key) return;
  extraBlockErrors.value = {
    ...extraBlockErrors.value,
    [key]: String((msg.payload as Record<string, unknown>).message || '未知错误')
  };
}

const liveHtmlSrc = computed(() => {
  if (typeof document === 'undefined' || !hasDetailSection('liveHtml')) return '';
  const data = item.value;
  const meta = data?.meta && typeof data.meta === 'object' ? (data.meta as Record<string, unknown>) : null;
  const hasSource = (data?.files ?? []).some(file => file.role === 'source');
  if (meta?.animatedCover === true && hasSource) {
    // 版本戳只认 `source`：换卡片封面不会重载这里，换展示图才会。
    return liveCoverUrl(publicId.value, 0, getFileVersion(publicId.value, 'source'));
  }
  if (LIVE_HTML_PREVIEW_IDS.has(publicId.value)) return `${window.location.origin}/${LIVE_HTML_ASSET}`;
  return '';
});

/**
 * 取详情 + 集合树（面包屑要显示集合路径）
 *
 * @returns 无
 */
/**
 * 加载序号：每次 load 递增，响应回来时对不上就丢弃。
 * 防「/item/A → /item/B」快速切换时 A 的慢响应覆盖 B 的新数据（SPA 复用组件实例）。
 */
let loadSeq = 0;

/**
 * 条目没绑模板、或 templateCode 指向的模板已删时的兜底。
 * 所有内容都要按模板显示 —— 老条目（缺 templateCode）按 kind 套内置模板，
 * 不再让 itemTemplate=null 导致编辑槽位空、板块全开、页面"没模板"的样子。
 */
function fallbackTemplate(code: string, kind: string): VaultTemplate | null {
  const list = DEFAULT_TEMPLATES;
  return (
    list.find(tpl => tpl.code === code) ??
    list.find(tpl => tpl.code === kind) ??
    list.find(tpl => tpl.code === 'layout') ??
    list[0] ??
    null
  );
}

async function load(): Promise<void> {
  const seq = ++loadSeq;
  loading.value = true;
  error.value = '';
  try {
    const [detail, catalog] = await Promise.all([
      fetchItemEnvelope(publicId.value),
      // 集合树失败不该挡住详情
      fetchCatalog().catch(() => null)
    ]);
    if (seq !== loadSeq) return; // 已被更新的加载取代，丢弃这份过期响应
    item.value = detail.item;
    apiEnvelope.value = detail.envelope;
    collections.value = catalog?.collections ?? [];
    catalogTags.value = catalog?.tags ?? [];
    const metaObj = detail.item.meta && typeof detail.item.meta === 'object' ? detail.item.meta : null;
    const tplCode = typeof metaObj?.templateCode === 'string' && metaObj.templateCode.trim()
      ? metaObj.templateCode.trim()
      : detail.item.kind;
    const tpl = await fetchTemplate(tplCode).catch(() => null);
    if (seq !== loadSeq) return;
    // 模板缺失（老条目 / 模板已删）按 kind 套内置模板，保证每条内容都有模板显示
    itemTemplate.value = tpl ?? fallbackTemplate(tplCode, detail.item.kind);
  } catch (err) {
    if (seq !== loadSeq) return;
    error.value = err instanceof Error ? err.message : '加载失败';
    item.value = null;
    itemTemplate.value = null;
    apiEnvelope.value = null;
    log.warn('条目详情加载失败', { publicId: publicId.value, err });
  } finally {
    if (seq === loadSeq) loading.value = false;
  }
}

/** 拉积木库（供额外积木渲染查 codeHtml + 存活判定）；失败不阻塞详情主体 */
async function loadBlocks(): Promise<void> {
  try {
    const result = await fetchBlocks(true);
    blockList.value = result.blocks ?? [];
    blockLibReady.value = true;
  } catch (err) {
    log.warn('积木库加载失败，额外积木将不渲染', { err });
    blockList.value = [];
    blockLibReady.value = false;
  }
}

/**
 * 图集：这件条目下所有能内联展示的图片
 *
 * 早先只认 `PREVIEW_ROLES` 里的**一个** role 的一张图，于是多张效果图无处可放、
 * 画布上留一大片空白。现在同一个 role 可以挂多张（后端 `?i=` 定位），这里把它们
 * 摊成一个列表交给版式做封面流。
 *
 * 排序：`preview`/`cover`/`thumb` 这三个「门面」role 优先，其余按分组顺序，
 * 同 role 内按上传先后（`index`）。门面 role 排前面是因为它们才是「这件东西长什么样」
 * 的答案，`turnaround-*` 那种是补充视角。
 */
const gallery = computed<ItemGalleryImage[]>(() => {
  const files = item.value?.files ?? [];
  const facade = PREVIEW_ROLES as readonly string[];
  const rank = (role: string): number => {
    const at = facade.indexOf(role);
    if (at >= 0) return at;
    const group = ROLE_META[role]?.group ?? 'other';
    return facade.length + ROLE_GROUPS.findIndex(item => item.id === group);
  };

  return files
    .filter(file => isImageMime(file.mime))
    .slice()
    .sort((a, b) => rank(a.role) - rank(b.role) || (a.index ?? 0) - (b.index ?? 0))
    .map(file => {
      const index = file.index ?? 0;
      return {
        key: `${file.role}#${index}`,
        role: file.role,
        roleLabel: roleLabel(file.role),
        name: file.name,
        url: fileUrl(publicId.value, file.role, index, getFileVersion(publicId.value, file.role)),
        sizeText: formatBytes(file.size),
        dimText: file.width && file.height ? `${file.width} × ${file.height}` : ''
      };
    });
});

/** 当前看第几张（0 基） */
const galleryIndex = ref(0);

/** 当前这张（图集为空时 null） */
const galleryCurrent = computed<ItemGalleryImage | null>(() => gallery.value[galleryIndex.value] ?? null);

/*
 * 图集变短时把游标夹回来：删掉最后一张后 `galleryIndex` 还停在旧位置的话，
 * 页面会突然变成「暂无预览图」，而其实还有别的图。
 */
watch(gallery, list => {
  if (galleryIndex.value > list.length - 1) galleryIndex.value = Math.max(0, list.length - 1);
});

/**
 * 跳到第 N 张（越界按环形取模）
 *
 * 环形而不是夹紧：封面流左右键在最后一张上按「下一张」应该回到第一张，
 * 按到边界就没反应会让人以为坏了。
 *
 * @param index 目标位置（可为负）
 */
function galleryGo(index: number): void {
  const total = gallery.value.length;
  if (!total) return;
  galleryIndex.value = ((index % total) + total) % total;
}

const galleryPrev = (): void => galleryGo(galleryIndex.value - 1);
const galleryNext = (): void => galleryGo(galleryIndex.value + 1);

/** 放大看（灯箱） */
const lightboxOpen = ref(false);

function openLightbox(): void {
  if (galleryCurrent.value) lightboxOpen.value = true;
}

function closeLightbox(): void {
  lightboxOpen.value = false;
}

/** 当前这张的地址（无图时 null） */
const previewUrl = computed(() => galleryCurrent.value?.url ?? null);

/**
 * 预览图下方那行说明
 *
 * 原来写的是 `${roleLabel(role)} · ${role}` —— 「预览图 · preview」。中文名后面
 * 跟一个英文闭集值，等于把同一个意思说两遍，而且后面那半是接口词汇。用户在这张图
 * 下面想知道的是"这是哪个文件"，所以第二段换成文件名。
 */
const previewCaption = computed(() => {
  const image = galleryCurrent.value;
  if (!image) return '暂无预览图';
  return `${image.roleLabel} · ${image.name}`;
});

/**
 * 动态预览下方的交互提示 —— 内容**全部来自数据库的 `meta.interactions`**
 *
 * [!] 之前这行字是写死在版式里的「动态封面预览 · 点击卡片 / 方向键 / 滚轮 / 拖动滑块」，
 *    等于把「这件东西怎么玩」这种内容塞进框架：换个条目还是同一句话，其他 AI 通过
 *    接口也读不到、改不了。现在框架只负责摆位置，文案取自条目自己的 `meta.interactions`
 *    （数组原样拼），没有就是空串、整行不渲染。
 */
const previewHint = computed(() => {
  const raw = (item.value?.meta as Record<string, unknown> | null)?.interactions;
  if (!Array.isArray(raw)) return '';
  return raw.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).join(' / ');
});

/**
 * 预览图文件名 —— 只给 `<a download>` 当默认文件名
 *
 * `previewCaption` 前面带了「效果图 · 」这层说明，直接拿它当文件名，用户下载到的
 * 就是「效果图 · preview-d.png」这种带中文前缀的文件。下载要的是原名。
 */
const previewFileName = computed(() => galleryCurrent.value?.name ?? '');

/**
 * 能不能改 / 能不能删
 *
 * [!] 由服务端下发（`item.canEdit` / `item.canDelete`），前端不自己判管理员 ——
 *    管理员身份是会话里自动展开的 `vault_admin` 隐式角色，前端拿不到完整角色表。
 *    缺字段一律按「没有权限」处理：藏掉编辑入口的代价，远小于让访客看见一个按了会 403 的键。
 */
const canEdit = computed(() => Boolean(item.value?.canEdit));
const canDelete = computed(() => Boolean(item.value?.canDelete));

/**
 * 预览模式：作者把自己当访客看
 *
 * 打开后编辑入口全隐藏，只剩「它长什么样」。访客恒为 false 也不影响 ——
 * 版式渲染编辑键的条件是 `canEdit && !previewMode`，访客在第一个条件上就出局了。
 */
const previewMode = ref(false);

function togglePreviewMode(): void {
  if (!canEdit.value) return;
  previewMode.value = !previewMode.value;
}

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

/* ── Markdown 文档板块（模板 detailSections 含 'doc' 才启用） ──────────────
 *
 * [!] 内容存 `item.meta.docMd`，不新增数据库列：meta 已是自由 JSON object，
 *    模板板块又没有独立的存储通道，塞这里最省事，也天然跟着条目一起发布/导出。
 * [!] 保存必须**回读再合**：meta 里还有 tech/canvas/grid/ratios/assert 等结构化字段，
 *    拿旧快照整份写回会把它们洗掉（已四踩）。saveDoc 里重新拉详情再合 docMd。
 * [!] 内置模板默认不含 'doc'，只有模板管理里显式勾选的模板，其条目才显示这一块。
 */

/**
 * 模板是否启用了文档板块
 *
 * [!] 必须 itemTemplate 已加载才判：hasDetailSection 在模板未加载/加载失败（null）时
 *    返回 true（其余板块靠各自内容条件兜着），doc 板块若照用会在模板到位前闪一下，
 *    违背「不显式挂 doc 板块就不渲染」的约定。
 */
const docEnabled = computed(() => itemTemplate.value != null && hasDetailSection('doc'));
/** 文档原文（从 meta.docMd 读；非空字符串才算有内容） */
const docMd = computed<string>(() => {
  if (!docEnabled.value) return '';
  const raw = (item.value?.meta as Record<string, unknown> | null)?.docMd;
  return typeof raw === 'string' ? raw : '';
});
/** 阅读态：把 md 渲染成安全 HTML（markdown.ts 先转义再解析 + 链接白名单） */
const docHtml = computed(() => (docMd.value.trim() ? renderMarkdown(docMd.value) : ''));
/** 编辑态 */
const docEditing = ref(false);
/** 编辑草稿 */
const docDraft = ref('');
/** 编辑态右栏实时渲染 */
const docDraftHtml = computed(() => (docDraft.value.trim() ? renderMarkdown(docDraft.value) : ''));
/** 保存中 */
const docSaving = ref(false);
/** 编辑/保存错误（只在文档板块内显示，不污染页面顶部 error） */
const docError = ref('');

function startDocEdit(): void {
  docDraft.value = docMd.value;
  docError.value = '';
  docEditing.value = true;
}

function cancelDocEdit(): void {
  if (docSaving.value) return;
  docEditing.value = false;
  docError.value = '';
}

async function saveDoc(): Promise<void> {
  if (docSaving.value) return;
  docSaving.value = true;
  docError.value = '';
  try {
    // 回读最新详情：meta 可能被编辑弹窗/上传 onPick 改过，拿旧 item.value.meta 会互相覆盖。
    const fresh = await fetchItemEnvelope(publicId.value);
    const raw = fresh.item?.meta;
    const meta: Record<string, unknown> =
      raw && typeof raw === 'object' && !Array.isArray(raw)
        ? { ...(raw as Record<string, unknown>) }
        : {};
    const text = docDraft.value;
    if (text.trim()) meta.docMd = text;
    else delete meta.docMd;
    await updateItem(publicId.value, { meta });
    docEditing.value = false;
    await load();
  } catch (err) {
    docError.value = err instanceof Error ? err.message : '文档保存失败';
  } finally {
    docSaving.value = false;
  }
}

/**
 * Markdown 槽位：模板里声明 `type: 'markdown'` 的槽位，原文在 `item.slotContents[slot.key]`。
 *
 * [!] 与 doc 板块（meta.docMd）彻底分开：槽位内容走独立列，一块 slot 一段，
 *    这里只做只读展示；编辑入口在新建页，排版编辑后续再做。
 */
const mdSlotSections = computed(() => {
  const slots = itemTemplate.value?.slots ?? [];
  const contents = item.value?.slotContents ?? {};
  return slots
    .filter(slot => slot.type === 'markdown')
    .map(slot => {
      const raw = contents[slot.key];
      const text = typeof raw === 'string' ? raw : '';
      return {
        key: slot.key,
        label: slot.label || slot.key,
        text,
        html: text.trim() ? renderMarkdown(text) : ''
      };
    })
    .filter(section => section.html);
});

/* ── 编辑弹窗：按模板槽位编辑 ─────────────────────────────────────────────
 *
 * [!] 编辑弹窗的文件槽位不是「选 role 上传」的通用表单，而是跟着模板 slots 走：
 *    slots 由积木 Manifest（editor.fields / accept / display）自动派生，
 *    模板作者不再手配；role 由槽位给定，用户不需要（也不应该）再手填。
 * [!] Markdown 槽位原文走 item.slotContents（独立于 meta.docMd），保存时写回同一列。
 */

/** 展示控件中文名（与新建页同一套映射，模板里的 ui 是英文 id） */
const EDIT_SLOT_UI_LABELS: Record<string, string> = {
  image: '图片',
  code: '源码',
  video: '视频',
  audio: '音频',
  model3d: '3D 模型',
  document: '文档',
  any: '任意文件',
  markdown: 'Markdown 文本',
  spec: '规格图'
};

/**
 * 当前条目的模板槽位（按模板顺序）
 *
 * 每个文件槽位把自己 role 下已挂的文件带出来：同一个 role 可挂多张（按 index），
 * 所以这里是数组而不是单个文件。删除用 `role#index`，与图集/文件区同一把键。
 */
const editSlots = computed<ItemEditSlot[]>(() => {
  const tpl = itemTemplate.value;
  if (!tpl) return [];
  const files = item.value?.files ?? [];
  return (tpl.slots ?? []).map(slot => {
    const type: 'file' | 'markdown' = slot.type === 'markdown' ? 'markdown' : 'file';
    const ui = slot.ui || (type === 'markdown' ? 'markdown' : 'image');
    const blockLabel =
      type === 'markdown'
        ? 'Markdown 原文'
        : slot.role === 'meta'
          ? '专属字段'
          : roleBlock(slot.role).name;
    const matched =
      type === 'file' && slot.role !== 'meta'
        ? files.filter(file => file.role === slot.role)
        : [];
    return {
      key: slot.key,
      label: slot.label || slot.key,
      type,
      role: slot.role,
      ui,
      accept: slot.accept || '',
      hint: slot.hint || '',
      required: Boolean(slot.required),
      blockLabel,
      uiLabel: EDIT_SLOT_UI_LABELS[ui] || ui || '图片',
      files: matched.map(file => {
        const index = file.index ?? 0;
        return {
          key: `${file.role}#${index}`,
          role: file.role,
          name: file.name,
          sizeText: formatBytes(file.size),
          url: fileUrl(publicId.value, file.role, index, getFileVersion(publicId.value, file.role))
        };
      })
    };
  });
});

/** Markdown 槽位编辑草稿（slot.key → 原文），保存时整份写回 slotContents */
const editSlotContents = ref<Record<string, string>>({});

function patchEditSlotContent(key: string, text: string): void {
  editSlotContents.value = { ...editSlotContents.value, [key]: text };
}

/** 进编辑态时，从已保存的 slotContents 填草稿；只认模板声明的 Markdown 槽位 */
function resetEditSlotContents(): void {
  const source = item.value?.slotContents ?? {};
  const next: Record<string, string> = {};
  for (const slot of editSlots.value) {
    if (slot.type !== 'markdown') continue;
    const raw = source[slot.key];
    next[slot.key] = typeof raw === 'string' ? raw : '';
  }
  editSlotContents.value = next;
}

/** 往模板文件槽位传文件：role 由槽位给定，不经过用户选择 */
async function uploadEditSlotFile(slot: ItemEditSlot, file: File): Promise<void> {
  await uploadFileTo(slot.role, file);
}

/** 删掉槽位下某个已挂文件（键已是 `role#index`，复用文件区同一套删除） */
async function removeEditSlotFile(key: string): Promise<void> {
  await removeFile(key);
}

/**
 * GET /api/vault/v1/items/:id 的返回预览
 *
 * 用户要能直接看到「API 访问这个资源时到底返回什么、全不全」。这里显示的是
 * `fetchItemEnvelope` 留下的**接口原始响应体**（`{ code, message, data }`），
 * 不是前端还原的假数据 —— 后端加了字段、或 `missingRequiredRoles` 算出了缺哪个
 * 必需 role，这里立刻看得见。加载失败时为空串（版式整块不渲染）。
 */
const apiPayloadJson = computed(() => {
  const raw = apiEnvelope.value;
  if (!raw) return '';
  try {
    return JSON.stringify(raw, null, 2);
  } catch (err) {
    log.warn('meta 序列化失败，返回空串', { err });
    return '';
  }
});

/** 上面那份预览对应的真实接口地址（新标签打开，可核对后端原文） */
const apiItemUrl = computed(() => {
  const origin = typeof window === 'undefined' ? '' : window.location.origin;
  return `${origin}/api/vault/v1/items/${encodeURIComponent(publicId.value)}`;
});

/* ── 规格：把 meta 里的结构化字段解成人能读的东西 ────────────────────── */

const DIR_TEXT: Record<string, string> = { row: '横排', column: '竖排' };
const ALIGN_TEXT: Record<string, string> = {
  start: '交叉首端',
  center: '交叉居中',
  end: '交叉末端',
  stretch: '交叉撑满'
};
const JUSTIFY_TEXT: Record<string, string> = {
  start: '首端对齐',
  center: '主轴居中',
  end: '末端对齐',
  between: '两端对齐',
  around: '环绕分布'
};
const REL_TYPE_TEXT: Record<string, string> = {
  equal: '等量',
  align: '对齐',
  ratio: '占比',
  pin: '贴靠',
  overhang: '越界'
};
const AXIS_TEXT: Record<string, string> = { w: '宽', h: '高' };
const EDGE_TEXT: Record<string, string> = { left: '左', right: '右', top: '上', bottom: '下', center: '中' };

/** 取对象（数组与 null 都不算对象） */
function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** 转展示文本（对象/数组不展开，交给 `metaJson`） */
function asText(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
}

/** 0–1 的归一化值 → 百分比字符串（`0.103` → `10.3%`），assert 框与缩略图共用 */
function asPercent(value: unknown): string {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return '0%';
  return `${Math.round(num * 1000) / 10}%`;
}

/** `352:156` → `352 / 156`（CSS `aspect-ratio` 可用形态；解析不了返回空串） */
function ratioToCss(ratio: string): string {
  const parts = ratio.split(':').map(part => Number(part.trim()));
  const [w, h] = parts;
  return parts.length === 2 && Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0
    ? `${w} / ${h}`
    : '';
}

/**
 * 把带根的名字路径切成「与 `assert.id` 同一套名字」
 *
 * `place` 的 `path` 是 `root/mid/main`（从舞台根开始），`assert` 的 `id` 是 `mid/main`
 * （从舞台下一层开始）。三处联动高亮靠同一个键对上，去掉根那一段就够了。
 */
function stripRoot(key: string, rootPath: string): string {
  return rootPath && key.startsWith(`${rootPath}/`) ? key.slice(rootPath.length + 1) : key;
}

/**
 * 去掉括号里的补充说明：`主卡（折线吃满）` → `主卡`
 *
 * `ratios.element` 是人随手写的短名，`place.label` 往往带一句解释。比例表要挂到
 * 轨道树上，只能拿去掉括号的主干去比 —— 比整串相等可靠。
 */
function baseLabel(text: string): string {
  return text.replace(/[（(][^）)]*[）)]/g, '').trim();
}

/** `rel` 一条的数值/方向读法 */
function relValue(type: string, row: Record<string, unknown>): string {
  const axis = AXIS_TEXT[asText(row.axis)] ?? '';
  const edge = EDGE_TEXT[asText(row.edge)] ?? '';
  const value = Number(row.value);
  const by = Number(row.by);
  switch (type) {
    case 'equal':
      return axis ? `等${axis}` : '等量';
    case 'align':
      return edge ? `${edge}端对齐` : '对齐';
    case 'ratio':
      return Number.isFinite(value) ? `占${axis || '尺寸'} ${Math.round(value * 100)}%` : '';
    case 'pin':
      return edge ? `贴${edge}端` : '贴靠';
    case 'overhang':
      return Number.isFinite(by) ? `越出${edge} ${Math.round(by * 100)}%` : '越界';
    default:
      return '';
  }
}

/**
 * 一轨的尺寸 → 它在同级里的占比（`72fr` → `72%`）；换不出来给空串
 *
 * `fr` 是「同级剩余空间按份数分」，所以**必须知道同级所有轨道的份数之和**才换得出来：
 * `72fr + 28fr` 的份数和是 100，`72fr` 就是 72%；写成 `3fr + 360px` 时分母一半是
 * 份数、一半是像素，没有同一个参照，怎么算都是编的 —— 那就留空。
 * 本来就写 `%` 的轨道原样返回，它已经是同级占比。
 *
 * @param size 尺寸原文
 * @param siblings 同级轨道（含自己）
 * @returns 百分比字符串（一位小数）；算不出来为空串
 */
function sharePct(size: string, siblings: Record<string, unknown>[]): string {
  const text = String(size || '').trim();
  if (/^[\d.]+%$/.test(text)) return text;

  const match = text.match(/^([\d.]+)\s*fr$/i);
  if (!match) return '';

  const sizes = siblings.map(track => String(asText(track.size) || '').trim());
  if (!sizes.length || !sizes.every(item => /^[\d.]+\s*fr$/i.test(item))) return '';

  const sum = sizes.reduce((acc, item) => acc + Number(item.replace(/fr$/i, '')), 0);
  if (!(sum > 0)) return '';
  const pct = (Number(match[1]) / sum) * 100;
  return `${Math.round(pct * 10) / 10}%`;
}

/**
 * `place` 轨道树 → 有序平铺
 *
 * 位置 = 祖先链 + 兄弟下标，所以平铺时把画树要的两件事一起算出来：
 * `rails`（每一位祖先是否还有后续兄弟 ⇒ 竖线要不要继续）、`isLast`（末枝）、
 * `depth`（缩进）。版式因此不需要递归，也不用认识 `tracks` 这个词。
 *
 * @param raw `meta.place` 原值
 * @param assertKeys `meta.assert` 里出现过的名字路径集合 —— 用来给每一轨找最近的、画在图上的祖先
 * @returns 先序遍历数组（第一条恒为舞台根；无 place 时为空）
 */
function flattenPlace(raw: unknown, assertKeys: Set<string> = new Set()): ItemPlaceNode[] {
  const out: ItemPlaceNode[] = [];
  const root = asRecord(raw);
  if (!root) return out;

  /** 根的名字路径：子轨要切掉它，才与 `assert.id` 同一套名字 */
  let rootPath = '';

  const walk = (
    node: Record<string, unknown>,
    depth: number,
    rails: boolean[],
    isLast: boolean,
    parentPath: string,
    siblings: Record<string, unknown>[]
  ): void => {
    const id = asText(node.id);
    const path = parentPath && id ? `${parentPath}/${id}` : parentPath || id;
    if (depth === 0) rootPath = path;

    // 图上画框的只有一部分轨道：自己没框就往最近的、有框的祖先挂
    const relPath = depth === 0 ? '' : stripRoot(path, rootPath);
    const segments = relPath ? relPath.split('/') : [];
    let syncKey = '';
    for (let take = segments.length; take > 0; take -= 1) {
      const candidate = segments.slice(0, take).join('/');
      if (assertKeys.has(candidate)) {
        syncKey = candidate;
        break;
      }
    }

    const tracks = (Array.isArray(node.tracks) ? node.tracks : [])
      .map(asRecord)
      .filter((track): track is Record<string, unknown> => track !== null);

    const rule: string[] = [];
    const dir = asText(node.dir);
    if (DIR_TEXT[dir]) rule.push(DIR_TEXT[dir]);
    // 间距 0 = 没设间距，写出来只是噪声（`横排 · 间距 0`）
    const gapText = asText(node.gap);
    if (gapText && !/^0(px|rem|em|%)?$/.test(gapText)) rule.push(`间距 ${gapText}`);
    const align = asText(node.align);
    if (ALIGN_TEXT[align]) rule.push(ALIGN_TEXT[align]);
    const justify = asText(node.justify);
    if (JUSTIFY_TEXT[justify]) rule.push(JUSTIFY_TEXT[justify]);

    /*
     * 布局样式：能直接抄进 CSS 的那一行（参照稿每轨写 `subgrid · gap 5fr`）。
     * 间距有两种写法 —— 设了 `gap` 数值，或单独放一条 `role:"gap"` 的轨（5fr）。
     * 后者才是「按份数切出来的缝」，两者都给时才轮得到数值。
     */
    const gapTrack = tracks.find(track => track.role === 'gap');
    const style: string[] = [];
    if (tracks.length) style.push('subgrid');
    if (dir === 'row' || dir === 'column') style.push(dir);
    const gapToken = gapTrack ? asText(gapTrack.size) : '';
    if (gapToken) style.push(`gap ${gapToken}`);
    else if (gapText && !/^0(px|rem|em|%)?$/.test(gapText)) style.push(`gap ${gapText}`);
    if (justify) style.push(`justify ${justify}`);
    if (align) style.push(`align ${align}`);

    out.push({
      id,
      path,
      relPath,
      syncKey,
      label: asText(node.label) || (node.role === 'gap' ? '间隙' : id || '未命名轨道'),
      size: asText(node.size),
      sizePct: sharePct(asText(node.size), siblings),
      // `auto` 是 CSS 关键字，不是尺寸：印在「尺寸」列里读者只会看到一串英文，
      // 换成中文之后才知道这是「高度由内容决定」。像素读数算得出来时用不到它。
      sizeRaw: asText(node.size) === 'auto' ? '自适应' : asText(node.size),
      style: style.join(' · '),
      boxW: null,
      boxH: null,
      rule: rule.join(' · '),
      // 说明由调用方按比例表同名补齐（`spec` 里那段 `ratioNotes`）：这里只看轨道树，
      // 拿不到 `meta.ratios`。
      note: '',
      isGap: node.role === 'gap',
      hasTracks: tracks.length > 0,
      depth,
      rails,
      isLast
    });

    tracks.forEach((track, index) =>
      walk(track, depth + 1, [...rails, !isLast], index === tracks.length - 1, path, tracks)
    );
  };

  walk(root, 0, [], true, '', [root]);
  return out;
}

/**
 * 规格（画布 / 轨道树 / 关系 / 断点 / 验收框）
 *
 * [!] 全部在这里算完再交给版式：版式不读 `meta`、不做单位换算、不遍历树。
 *    「一件资产长什么样」是业务语义，不是排版。
 */
const spec = computed<ItemSpec>(() => {
  const empty: ItemSpec = {
    tech: [],
    canvas: null,
    grid: null,
    ratios: [],
    useCase: '',
    place: [],
    rel: [],
    collapse: [],
    assert: [],
    hasSpec: false
  };

  const meta = asRecord(item.value?.meta);
  if (!meta) return empty;

  const tech = (Array.isArray(meta.tech) ? meta.tech : []).map(asText).filter(Boolean);

  const canvasRaw = asRecord(meta.canvas);
  const canvas: ItemSpecCanvas | null = canvasRaw
    ? {
        ratio: asText(canvasRaw.ratio),
        ratioCss: ratioToCss(asText(canvasRaw.ratio)),
        scaleMethod: asText(canvasRaw.scaleMethod),
        breakpoint: asText(canvasRaw.breakpoint),
        themes: (Array.isArray(canvasRaw.themes) ? canvasRaw.themes : []).map(asText).filter(Boolean)
      }
    : null;

  const gridRaw = asRecord(meta.grid);
  const grid: ItemSpecGrid | null = gridRaw
    ? {
        columns: asText(gridRaw.columns),
        rows: asText(gridRaw.rows),
        note: asText(gridRaw.note)
      }
    : null;

  // 断言框的 `id` 已经是「相对根的名字路径」：先收成集合，轨道树据此给每一轨
  // 找最近的、画在图上的祖先（`ringRow` → `rightCol`）
  const assertKeys = new Set(
    (Array.isArray(meta.assert) ? meta.assert : [])
      .map(asRecord)
      .filter((row): row is Record<string, unknown> => row !== null)
      .map(row => asText(row.id))
      .filter(Boolean)
  );

  const place = flattenPlace(meta.place, assertKeys);

  /*
   * 轨道树每行右侧的说明：取比例表里**同名**（去掉括号）那条的 `note`。
   *
   * 树行右半边原本只有 `rule`，而 `rule` 由轴的排布拼出来 —— 叶子轨既没有轴、
   * 也没有间距，于是「主卡 / 右栏 / 底部条」这几行右侧恒空，一整列看下来像数据没读到。
   * 这些轨的说明本来就写在 `ratios[].note` 里（`通栏` / `折线吃满宽度…`），同名即取。
   */
  const ratioNotes = new Map<string, string>();
  for (const row of Array.isArray(meta.ratios) ? meta.ratios : []) {
    const raw = asRecord(row);
    if (!raw) continue;
    const key = baseLabel(asText(raw.element));
    const note = asText(raw.note);
    if (key && note && !ratioNotes.has(key)) ratioNotes.set(key, note);
  }
  for (const node of place) node.note = ratioNotes.get(baseLabel(node.label)) ?? '';

  // 比例表只有人写的名字（`主卡`）、没有 id：拿去掉括号的主干去比，挂到同名轨道上。
  // 一个名字对上多条轨道时取先序第一条 —— 同一套版式里重名的多半是「卡片」这类泛称。
  const syncByLabel = new Map<string, string>();
  for (const node of place) {
    const base = baseLabel(node.label);
    if (base && !syncByLabel.has(base)) syncByLabel.set(base, node.syncKey);
  }

  const ratios: ItemSpecRatio[] = (Array.isArray(meta.ratios) ? meta.ratios : [])
    .map(asRecord)
    .filter((row): row is Record<string, unknown> => row !== null)
    .map(row => {
      const element = asText(row.element);
      const w = asText(row.w);
      const h = asText(row.h);
      return {
        element: element || '—',
        w,
        h,
        // 合并成长 × 宽一列；分母仍是父轨道，与轨道树同一读法，不换成舞台占比
        sizeText: w || h ? `${w || '—'} × ${h || '—'}` : '—',
        ref: asText(row.ref),
        note: asText(row.note),
        syncKey: syncByLabel.get(baseLabel(element)) ?? ''
      };
    });

  const placeRoot = place[0]?.path ?? '';

  // id → 中文名：`rel` 的 a/b、`collapse` 的 track、`assert` 的末段路径都靠它翻人话
  const labelOf = new Map<string, string>();
  for (const node of place) if (node.id) labelOf.set(node.id, node.label);

  const rel: ItemSpecRel[] = (Array.isArray(meta.rel) ? meta.rel : [])
    .map(asRecord)
    .filter((row): row is Record<string, unknown> => row !== null)
    .map(row => {
      const type = asText(row.type);
      const a = asText(row.a);
      const b = asText(row.b) || asText(row.of) || asText(row.to);
      return {
        typeText: REL_TYPE_TEXT[type] ?? (type || '关系'),
        a,
        aLabel: labelOf.get(a) ?? a,
        b,
        bLabel: labelOf.get(b) ?? b,
        valueText: relValue(type, row),
        note: asText(row.note)
      };
    });

  const collapse: ItemSpecCollapse[] = (Array.isArray(meta.collapse) ? meta.collapse : [])
    .map(asRecord)
    .filter((row): row is Record<string, unknown> => row !== null)
    .map(row => {
      const track = asText(row.track);
      const dir = asText(row.dir);
      const to = asText(row.to);
      const change: string[] = [];
      if (to) change.push(to === 'drawer' ? '收成抽屉' : `收成 ${to}`);
      if (dir) change.push(`改${DIR_TEXT[dir] ?? dir}`);
      if (row.gap != null) change.push(`间距 ${asText(row.gap)}`);
      const at = asText(row.at);
      return {
        at: at ? `≤ ${at}px` : '—',
        track,
        trackLabel: labelOf.get(track) ?? track,
        changeText: change.join(' · ') || '—',
        note: asText(row.note)
      };
    });

  const assert: ItemSpecAssert[] = (Array.isArray(meta.assert) ? meta.assert : [])
    .map(asRecord)
    .filter((row): row is Record<string, unknown> => row !== null)
    .map(row => {
      const id = asText(row.id);
      const box = (Array.isArray(row.box) ? row.box : []).map(Number);
      const [x = 0, y = 0, w = 0, h = 0] = box;
      const leaf = id.split('/').pop() ?? '';
      const fullLabel = labelOf.get(leaf) ?? id;
      return {
        id,
        // 框里印短名：`主卡（折线吃满）` 这类括号里的是备注，不是元素名 ——
        // 30px 高的细条上多这五个字，字号就得缩到看不清（点名与备注分家见轨道树）。
        label: baseLabel(fullLabel) || id,
        syncKey: stripRoot(id, placeRoot),
        rect: { left: asPercent(x), top: asPercent(y), width: asPercent(w), height: asPercent(h) },
        posText: `x ${asPercent(x)} · y ${asPercent(y)}`,
        sizeText: `${asPercent(w)} × ${asPercent(h)}`,
        w,
        h,
        /*
         * 够宽够高才把读数印进框里。门槛按「塞得下 11px 字且不把 label 挤没」定：
         * 宽 16% 以下或高 8% 以下都是细条/窄柱，印上去就是两个词叠在一起。
         */
        roomy: w >= 0.16 && h >= 0.08
      };
    });

  /*
   * 轨道树每一轨的像素读数从哪来：库里只有「占父轨道的比例」，没有像素 ——
   * 像素只能借 `assert` 的框反推。自己没画框的容器轨（`中段` 就只有一个 4.9fr）
   * 取**子孙框的并集**：容器本来就是由子框围出来的，并集就是它在舞台上的位置。
   * 一条子框都没有的叶子轨（`左端` / `右端` 是 auto）算不出，留空由版式退回
   * `sizeRaw`，绝不编一个数出来。
   */
  if (assert.length) {
    const boxes = (Array.isArray(meta.assert) ? meta.assert : [])
      .map(asRecord)
      .filter((row): row is Record<string, unknown> => row !== null)
      .map(row => {
        const box = (Array.isArray(row.box) ? row.box : []).map(Number);
        return { id: asText(row.id), x: box[0] ?? 0, y: box[1] ?? 0, w: box[2] ?? 0, h: box[3] ?? 0 };
      });

    for (const node of place) {
      if (!node.relPath) {
        node.boxW = 1;
        node.boxH = 1;
        continue;
      }
      let x0 = Number.POSITIVE_INFINITY;
      let y0 = Number.POSITIVE_INFINITY;
      let x1 = Number.NEGATIVE_INFINITY;
      let y1 = Number.NEGATIVE_INFINITY;
      for (const item of boxes) {
        if (item.id !== node.relPath && !item.id.startsWith(`${node.relPath}/`)) continue;
        x0 = Math.min(x0, item.x);
        y0 = Math.min(y0, item.y);
        x1 = Math.max(x1, item.x + item.w);
        y1 = Math.max(y1, item.y + item.h);
      }
      if (x1 <= x0) continue;
      node.boxW = x1 - x0;
      node.boxH = y1 - y0;
    }
  }

  const useCase = asText(meta.useCase);

  // 规格板块两种开启方式：① 旧模板的 detailSections:['spec']；② 模板槽位声明
  // display.renderer:'spec'（绑定 layout-spec 积木）。后者让规格图像其它积木一样
  // 由模板槽位控制，而渲染逻辑仍复用本文件算好的 spec 视图模型，零重复。
  const specSlotEnabled = (itemTemplate.value?.slots ?? []).some(slot => {
    const display = (slot.display ?? {}) as Record<string, unknown>;
    return display.renderer === 'spec' || slot.ui === 'spec';
  });
  const hasSpec = (hasDetailSection('spec') || specSlotEnabled) && Boolean(
    tech.length ||
    canvas ||
    grid ||
    ratios.length ||
    place.length ||
    rel.length ||
    collapse.length ||
    assert.length ||
    useCase
  );

  return { tech, canvas, grid, ratios, useCase, place, rel, collapse, assert, hasSpec };
});

/**
 * 结构缩略图舞台的宽高比
 *
 * 验收框是百分比绝对定位的，舞台没有高度就塌成 0 —— 画布没写 `ratio` 时必须给个兜底。
 * 兜底是几何常量（一张横图的常见比例），不是模板内容；换模板只要写 `canvas.ratio` 就生效。
 */
const stageRatioCss = computed(() => spec.value.canvas?.ratioCss || '16 / 10');

/**
 * 本条目 `meta` 里实际存在的结构化字段名
 *
 * `SPEC_META_KEYS` 是「哪些键由规格区按语义渲染」的名单，但**用户实际写没写**是另一件事。
 * 版式里不写死字段清单，就靠这个 —— 换一套模板（`layout` / `anchors`）时这串自动跟着变。
 */
const structuredMetaKeys = computed(() =>
  Object.keys(item.value?.meta ?? {}).filter(key => SPEC_META_KEYS.has(key))
);

/* ── AI 复现提示词 ──────────────────────────────────────────────────────
 *
 * 这一段是「让别的模型照着生成同构结构」的唯一入口：把已经解好的 `spec` 反过来
 * 写成一份自洽的说明书（画布 → 轨道树 → 尺寸 → 验收坐标 → 断点 → 流外约束 → 输出要求）。
 *
 * [!] 内容全部来自 `spec`，不写死任何字段名或模板字面量 —— 换一套 `meta` 字段命名
 *    完全不同的模板，这段仍然成立（空的那一节直接不出现）。
 * [!] 验收坐标那一节必须留：没有可核对的数字，生成方只能"看着像"，
 *    结果尺寸比例全靠猜，复刻出来的东西对不上一处。
 */

const promptText = computed<string>(() => {
  if (!hasDetailSection('prompt')) return '';
  const data = item.value;
  if (!data) return '';
  // 作者手改过就用手改的（存进 meta.prompt），没改过才按结构化字段现算。
  const custom = (data.meta as Record<string, unknown> | null)?.prompt;
  if (typeof custom === 'string' && custom.trim()) return custom;
  const s = spec.value;
  if (!s.hasSpec) return '';

  const out: string[] = [];
  out.push(
    `请按下面这份描述复刻一个「${kindName.value}」类界面：只输出一个自包含的 HTML 文件` +
      `（CSS 内联，不引外部库、不用框架），结构要与它同构。`
  );

  out.push('', '## 资产');
  out.push(`- 标题：${data.title || '(未命名)'}`);
  out.push(`- 模板：${kindName.value}`);
  if (s.useCase) out.push(`- 适用：${s.useCase}`);
  if (s.tech.length) out.push(`- 技术栈：${s.tech.join(' / ')}`);
  if (s.canvas?.scaleMethod) out.push(`- 缩放方式：${s.canvas.scaleMethod}`);

  const canvas = s.canvas;
  if (canvas && (canvas.ratio || canvas.breakpoint || canvas.themes.length)) {
    out.push('', '## 画布');
    if (canvas.ratio) {
      const css = canvas.ratioCss ? `（aspect-ratio: ${canvas.ratioCss}）` : '';
      out.push(`- 宽高比：${canvas.ratio}${css}`);
    }
    if (canvas.breakpoint) out.push(`- 断点：${canvas.breakpoint}`);
    if (canvas.themes.length) out.push(`- 配色：${canvas.themes.join(' / ')}`);
  }

  const grid = s.grid;
  if (grid && (grid.columns || grid.rows || grid.note)) {
    out.push('', '## 行列切分');
    if (grid.columns) out.push(`- 列：${grid.columns}`);
    if (grid.rows) out.push(`- 行：${grid.rows}`);
    if (grid.note) out.push(`- 说明：${grid.note}`);
  }

  if (s.place.length) {
    out.push('', '## 轨道树（缩进 = 层级，括号里是机器路径）');
    for (const node of s.place) {
      // 尺寸带上同级占比：`72fr` 单独交给别人等于没给，他得自己去数同级份数和
      const size = node.size
        ? `${node.size}${node.sizePct && node.sizePct !== node.size ? `（同级 ${node.sizePct}）` : ''}`
        : '';
      const facts = [size, node.rule].filter(Boolean).join(' · ');
      const key = node.relPath ? `（${node.relPath}）` : '';
      out.push(`${'  '.repeat(node.depth)}- ${node.label}${key}${facts ? ` — ${facts}` : ''}`);
    }
  }

  if (s.ratios.length) {
    out.push('', '## 尺寸定义（宽 / 高均以父轨道的可用空间为分母）');
    for (const row of s.ratios) {
      const size = [row.w ? `宽 ${row.w}` : '', row.h ? `高 ${row.h}` : ''].filter(Boolean).join(' · ');
      const note = row.note || row.ref;
      out.push(`- ${row.element}：${size || '—'}${note ? `（${note}）` : ''}`);
    }
  }

  if (s.assert.length) {
    out.push('', '## 验收坐标（相对舞台左上角，x / y / 宽 / 高 均为百分比）');
    for (const box of s.assert) out.push(`- ${box.label}：${box.posText} · ${box.sizeText}`);
  }

  if (s.collapse.length) {
    out.push('', '## 断点收拢');
    for (const row of s.collapse) {
      const note = row.note ? `（${row.note}）` : '';
      out.push(`- ${row.at}：${row.trackLabel} · ${row.changeText}${note}`);
    }
  }

  if (s.rel.length) {
    out.push('', '## 流外约束（表达不了的位置关系）');
    for (const row of s.rel) {
      const value = row.valueText ? `（${row.valueText}）` : '';
      const note = row.note ? `；${row.note}` : '';
      out.push(`- ${row.typeText}：${row.aLabel} → ${row.bLabel}${value}${note}`);
    }
  }

  out.push('', '## 输出要求');
  out.push('- 结构照抄「轨道树」：缩进就是嵌套层级，父轨道的排布规则决定子轨道怎么排；class 名按路径起（`mid/right` → `.mid-right`），不要另造层级。');
  out.push('- 尺寸只用 fr / % / px，与「尺寸定义」一致；轨道之间的间距写在间隙轨道上，不要用 margin / gap 另凑一份。');
  out.push('- 叶子块只放一行占位文字，不放真实业务数据、不引外链图片。');
  if (canvas?.breakpoint) out.push(`- ${canvas.breakpoint} 处按「断点收拢」一节收缩，不要在别处另设断点。`);
  out.push('- 生成后按「验收坐标」逐个核对主块的位置与尺寸，误差不超过 2%；对不上就改尺寸，不要改坐标。');

  return out.join('\n');
});

/* ── AI 入库提示词 ──────────────────────────────────────────────────────
 *
 * 与上面那份方向相反：那份是「照着这个结构画一遍」，这份是「照着这套约定写一份
 * 能进库的数据」。用户真正的用途是把这段话丢给别的模型，让它产出一份 JSON，
 * 自己再灌进库 —— 所以它必须把**两个接口的顺序、字段上限、kind/role 闭集、
 * meta 的结构约定、跨字段的一致性硬约束**全讲清楚。
 *
 * [!] 品类与 role 清单从 `KIND_META` / `ROLE_GROUPS` / `ROLE_META` 生成，不手抄 ——
 *    后端加一个 kind 或 role，这段话跟着变，否则就成了教 AI 写一个传不上去的结构。
 * [!] `meta` 的键名必须写死：服务端只校验 meta 是 object（`items.js` 的 `META_BODY`），
 *    结构对不对全靠这份约定，后端不会替你拦。
 * [!] 分母差异那一条不能删：`ratios` 按父轨道、`assert` 按舞台，同一块两处数值不等，
 *    不先说明，收到的数据里这两组数一定互相打架。
 */

/**
 * 入库说明（给**作者**的，不渲染在页面上）
 *
 * [!] 这份不是页面内容：它教的是「AI 该往库里写什么」，读者是拿着这份说明去喂模型的人，
 *    不是浏览这个条目的访客。所以只出现在编辑弹窗（作者自己的工具位）里，
 *    页面上只留「复刻结构」那一份 —— 那份是给访客/其他 AI 复现用的，属于页面内容。
 */
const uploadPromptText = computed<string>(() => {
  const out: string[] = [];

  out.push(
    '你是往「藏宝阁」写数据的助手。任务：把一份设计资产写进这个库，让它能被库页面渲染、' +
      '也能被其他 AI 照着复刻。'
  );
  out.push('只输出一个 JSON（格式见最后一节），不要输出解释文字，不要包 Markdown 代码块。');

  out.push('', '## 第一步：建条目（POST /api/vault/v1/items）');
  out.push('必填 kind、title；其余可选。字段与上限：');
  out.push('- kind：品类闭集，只能取下列之一');
  for (const meta of Object.values(KIND_META)) out.push(`  - ${meta.id}（${meta.name}）：${meta.hint}`);
  out.push('- title：≤200 字，写成人能一眼认出这是什么的那句话');
  out.push('- summary：≤4000 字，一段话讲清它长什么样、用在什么场景；不要复述标题');
  out.push('- collectionId：整数或 null。先查目录拿 id，不要猜；猜错会挂到别人的集合下');
  out.push('- tags：≤30 个，每个 ≤40 字，按「界面元素名 / 视觉特征 / 适用场景」三类取');
  out.push('- status：draft（草稿）| ready（就绪）| archived（归档）。写完再置 ready');
  out.push('- visibility：private | public。public 表示同库其他人可读，不代表公网可访问');
  out.push('返回体里的 publicId 是后面所有调用的路径键。');

  out.push('', '## 第二步：挂文件（POST /api/vault/v1/items/<publicId>/files?role=<role>）');
  out.push('multipart 上传，字段名 file。role 是闭集。**同一个 role 可以挂多个文件**，');
  out.push('按上传先后排，第一张是主图；多张效果图就往同一个 role 上多传几次。');
  out.push('取第 N 张（0 基）用 GET /files/<role>?i=N，不传 i 就是第一张。');
  for (const group of ROLE_GROUPS) {
    const roles = ROLES.filter(role => ROLE_META[role]?.group === group.id);
    if (!roles.length) continue;
    out.push(`- ${group.name}：${roles.map(role => `${role} ${roleLabel(role)}`).join(' / ')}`);
  }
  out.push('各品类的必需文件（`|` 表示任一即可）：');
  for (const meta of Object.values(KIND_META)) {
    if (!meta.required.length) {
      out.push(`- ${meta.name}：无必需文件，资料放 attachment`);
      continue;
    }
    out.push(`- ${meta.name}：${meta.required.join(meta.requiredAny ? ' 或 ' : ' + ')}`);
  }
  out.push('图片一律挂 visual 组的 role（页面拿它当首屏大图），不要塞进 attachment。');

  out.push('', '## meta 该写成什么结构');
  out.push('meta 是自由 object，服务端不会校验内部 — 但这套界面按下面的键读，缺键就是不显示。');
  out.push('- tech：string[]，技术栈或呈现方式（如 纯 HTML+CSS / 无依赖）');
  out.push('- canvas：{ ratio, scaleMethod, breakpoint, themes }');
  out.push('  ratio 写成 宽:高（如 352:156），页面据此锁住舞台比例；');
  out.push('  breakpoint 只写一个（如 820px），全站断点只在这处声明；themes 是配色名数组');
  out.push('- grid：{ columns, rows, note }，如 columns 72fr 5fr 23fr、rows auto 4.0fr 2.8fr');
  out.push('  fr = 同级剩余空间按份数分；同级全是 fr 时，份数之和就是 100%');
  out.push('- place：轨道树，一个根节点，子轨道放进 tracks 数组递归下去');
  out.push('  节点形状 { id, label, size, dir, gap, align, justify, role, tracks }');
  out.push('  id 用英文短名（topbar / main / rightCol），拼起来就是名字路径 mid/right；');
  out.push('  size 只写 fr / % / px / auto，% 的分母是父轨道的可用空间；');
  out.push('  dir 取 row / column；align 取 start / center / end / stretch；');
  out.push('  justify 取 start / center / end / between / around；');
  out.push('  纯间隙轨道写 role: gap 且不挂内容，间距写在 gap 上，不要用 margin 另凑一份');
  out.push('- ratios：[{ element, w, h, ref, note }]，w / h 以**父轨道**为分母（如 72% / 100%）');
  out.push('- rel：[{ type, a, b, axis, edge, value, by, note }]，流表达不了的关系：');
  out.push('  type 取 equal（等量）/ align（对齐）/ ratio（占父轨道比例）/ pin（贴边）/ overhang（故意越界）');
  out.push('- collapse：[{ at, track, change, note }]，断点处这棵树怎么收：');
  out.push('  change 取 stack（竖排堆叠）/ drawer（收成抽屉）/ hide（隐藏）/ wrap（换行）');
  // [!] 字段名是 **box**，不是 rect：详情页读的是 `row.box`（`spec` 那段 `Array.isArray(row.box)`）。
  //    这里曾经写成 rect，AI 照提示词写出来的框一个都不画 —— 数据合法、页面空白，最难查的那种。
  out.push('- assert：[{ id, label, box }]，box 是 [x, y, w, h]，0–1 归一化，相对**舞台**左上角；');
  out.push('  id 必须与 place 的名字路径逐字一致，对不上的那块不画框也不参与联动');
  out.push('- useCase：一句话说清什么场景该用它、什么场景不该用');

  out.push('', '## 硬约束（写错这几条，数据能存进去但页面是空的）');
  out.push('- assert 的 id 必须在 place 里存在；ratios 的 element 尽量与 place 的 id 同名才会一起高亮');
  out.push('- ratios 的分母是父轨道，assert 的分母是舞台，所以同一块在两处的百分比不相等 ——');
  out.push('  不要为了「对齐」把其中一组改成另一组的数，改完画出来就是歪的');
  out.push('- 品类必需的文件必须全部挂上，缺一个详情页就显示「缺文件」');
  out.push('- meta 里只写结构与尺寸，不写渲染用的 CSS、不写真实业务数据');

  out.push('', '## 输出格式');
  out.push('{');
  out.push('  "item": { "kind": "...", "title": "...", "summary": "...", "tags": ["..."],');
  out.push('            "status": "ready", "visibility": "private", "meta": { ... } },');
  out.push('  "files": [ { "role": "preview", "path": "效果图.png" }, { "role": "source", "path": "index.html" } ]');
  out.push('}');

  return out.join('\n');
});

/** 复制提示词的短暂反馈 */
const promptCopied = ref(false);

/** 复制入库说明的短暂反馈（编辑弹窗里那个键） */
const ingestCopied = ref(false);

/**
 * 复制整段文本并点亮 1.8s
 *
 * 走 `copyText`（已有 `execCommand` 降级）—— 内网 http 下 `navigator.clipboard`
 * 是 undefined，只剩这一条路。
 */
async function copyWithFlash(text: string, flag: Ref<boolean>): Promise<void> {
  if (!text) return;
  const ok = await copyText(text);
  if (!ok) return;
  flag.value = true;
  setTimeout(() => (flag.value = false), 1800);
}

/** 页面上的「复刻结构」提示词 */
async function doCopyPrompt(): Promise<void> {
  await copyWithFlash(promptText.value, promptCopied);
}

/** 编辑弹窗里的「入库说明」 */
async function doCopyIngestGuide(): Promise<void> {
  await copyWithFlash(uploadPromptText.value, ingestCopied);
}

/**
 * 上传 role 的候选（按组排）
 *
 * 同一个 role 可以挂多个文件，所以「多传几张图」只要选同一个 role 再传一次。
 * `taken` 只表示这个 role 上已经有文件，界面上标一句「已有」，不是「将覆盖」。
 *
 * [!] 只给**这一条用得上**的角色，不摊 22 个闭集全集。摊全集的后果是：一条版式条目在
 *    「挂到哪个角色」里看见 3D 的正/后/左/右/顶/底视图、短剧的剧本/分镜 —— 这库根本
 *    没有的东西。候选 = 本品类必需 ∪ 这条已在用 ∪ 三张图门面（效果图/封面/缩略图）∪ 附件。
 *    用户仍可从这份短表里挑，需要新角色就换品类传，不再拿一份泛用清单糊上来。
 */
const uploadRoles = computed<ItemRoleOption[]>(() => {
  const data = item.value;
  const taken = new Set((data?.files ?? []).map(file => file.role));
  const candidates = new Set<string>([
    ...(data && isVaultKind(data.kind) ? KIND_META[data.kind].required : []),
    ...taken,
    ...PREVIEW_ROLES,
    'attachment'
  ]);
  return ROLE_GROUPS.flatMap(group =>
    ROLES.filter(role => candidates.has(role) && (ROLE_META[role]?.group ?? 'other') === group.id).map(role => ({
      group: group.id,
      groupName: group.name,
      role,
      label: roleLabel(role),
      taken: taken.has(role)
    }))
  );
});

/**
 * 打开编辑弹窗并直接展开附件区
 *
 * 默认选中「这个品类必需、但还没传」的第一个 role —— 用户点「上传文件」多半就是来补
 * 这个缺口的，默认值就该落在那儿；都齐了就落 `attachment`（额外资料）。
 *
 * [!] 但**没有封面时优先落 `cover`**：库页卡片只读 cover，落到 attachment 会让人
 *    以为「我传了图却没同步到封面」。显式「更换封面」按钮解决主动换图，这个默认值
 *    解决第一次补图时的困惑 —— 两处口径一致，才不会再出现「编辑和上传不同步」。
 *
 * 不再单独开一个弹窗：`role` 归到哪一档，得先看得见已经有什么文件，两件事拆在
 * 两个弹窗里用户没法比。所以这里只是「开编辑弹窗 + 把附件那一段打开」。
 */
function openUpload(): void {
  const data = item.value;
  if (!data) return;
  startEdit();
  const owned = new Set((data.files ?? []).map(file => file.role));
  const required = isVaultKind(data.kind) ? KIND_META[data.kind].required : [];
  uploadRole.value = !owned.has('cover')
    ? 'cover'
    : (required.find(role => !owned.has(role)) ?? 'attachment');
  uploadError.value = '';
  uploadProgress.value = 0;
  attachOpen.value = true;
}

/**
 * 传一个文件到指定 role
 *
 * [!] 同一个 role 可以有多个文件（后端按自增 id 排序），所以这里是**追加**，不是覆盖 ——
 *    前端不另做「已存在就拦下」的判断，界面上只标「已有 N 个」。
 * [!] 成功后**不关**弹窗：文件区就在这块底下，传完立刻能看到那一行多出来；
 *    关掉再让用户重新打开一次只是为了确认，反而多两步。
 *
 * @param role 目标角色（闭集，后端会校验与品类是否匹配）
 * @param file 浏览器 `File`
 * @returns 无（成功后重拉详情，`fileCount` / `totalBytes` 由服务端重算）
 */
async function uploadFileTo(role: string, file: File): Promise<void> {
  if (uploading.value) return;
  uploading.value = true;
  uploadError.value = '';
  uploadProgress.value = 0;
  try {
    await uploadItemFile(publicId.value, role, file, percent => {
      uploadProgress.value = percent;
    });
    await load();
  } catch (err) {
    uploadError.value = err instanceof Error ? err.message : '上传失败';
  } finally {
    uploading.value = false;
  }
}

/**
 * 弹窗里那条上传路径：role 取用户在下拉里选的那个
 *
 * @param file 浏览器 `File`
 * @returns 无
 */
async function uploadFile(file: File): Promise<void> {
  await uploadFileTo(uploadRole.value, file);
}

/**
 * 图集里的「＋」：就地追加一张，**不打开弹窗**
 *
 * 用户要的是「在这里上传显示多张图」—— 点加号再弹一个窗、再滚到文件区、再选 role、
 * 再选文件，四步只为加一张图，等于没做。追加而不是替换的口径与文件区一致：
 * 存到当前这张图所在的 role 上（没有图时落到门面 role `preview`），后端按 id 排在末尾。
 *
 * @param file 浏览器 `File`
 * @returns 无
 */
async function uploadGalleryImage(file: File): Promise<void> {
  const role = galleryCurrent.value?.role ?? (PREVIEW_ROLES[0] as string | undefined) ?? 'preview';
  await uploadFileTo(role, file);
}

/**
 * 换新封面 = 只替换 `cover` role（入口卡片封面）
 *
 * 用户之前「在编辑里传了图却看不到封面变化」，根因是上传默认落到 `attachment`
 * 角色，而库页只读 cover。这个动作把「换封面」变成显式按钮，不再靠用户猜 role。
 *
 * [!] 图片、HTML **都只替换 cover**，绝不碰 `source`（详情页展示图）。
 *    HTML 封面在库页卡片里用 iframe inline 跑动效，靠 `meta.coverIsHtml` 区分；
 *    `meta.animatedCover` 是展示图语义，换封面时绝不在本函数里改它。
 *    分流与版本戳都收在 `@/utils/cover`，与库页右键共用同一套。
 *
 * @param file 新封面文件（图片 / 自包含 HTML）
 * @returns 无
 */
const replacingCover = ref(false);
async function replaceCover(file: File): Promise<void> {
  if (replacingCover.value) return;
  replacingCover.value = true;
  uploadError.value = '';
  uploadProgress.value = 0;
  try {
    await replaceItemCover(publicId.value, file);
    await load();
  } catch (err) {
    uploadError.value = err instanceof Error ? err.message : '更换封面失败';
  } finally {
    replacingCover.value = false;
  }
}

/**
 * 换展示图 = 只替换 `source` role（详情页 iframe 跑的那份）
 *
 * 「更换封面」只动 `cover`，展示图是另一块，用户要能单独换。两者共用
 * `replaceItemRoleFiles`，但 role 不同、版本戳也按 role 隔离 —— 换展示图
 * 不会让库页卡片封面跟着重载。
 *
 * @param file 新的展示图（自包含 HTML / 图片 / 源码）
 * @returns 无
 */
const replacingDisplay = ref(false);
async function replaceDisplay(file: File): Promise<void> {
  if (replacingDisplay.value) return;
  replacingDisplay.value = true;
  uploadError.value = '';
  try {
    await replaceItemRoleFiles(publicId.value, 'source', file);
    await load();
  } catch (err) {
    uploadError.value = err instanceof Error ? err.message : '更换展示图失败';
  } finally {
    replacingDisplay.value = false;
  }
}

/** 按 role 分组（组序固定，未登记的 role 归「其他」，不让它在详情页消失） */
const groups = computed<ItemFileGroup[]>(() => {
  const files = item.value?.files ?? [];
  return ROLE_GROUPS.map(group => ({
    id: group.id,
    name: group.name,
    files: files
      .filter(file => (ROLE_META[file.role]?.group ?? 'other') === group.id)
      .sort((a, b) => roleLabel(a.role).localeCompare(roleLabel(b.role)) || (a.index ?? 0) - (b.index ?? 0))
      .map(file => {
        const index = file.index ?? 0;
        return {
          key: `${file.role}#${index}`,
          role: file.role,
          label: roleLabel(file.role),
          name: file.name,
          mime: file.mime,
          sizeText: formatBytes(file.size),
          url: fileUrl(publicId.value, file.role, index, getFileVersion(publicId.value, file.role))
        };
      })
  })).filter(group => group.files.length > 0);
});

/**
 * 复制 publicId（一键，给 AI 用）
 *
 * @returns 无
 */
async function doCopyPublicId(): Promise<void> {
  const ok = await copyText(publicId.value);
  copied.value = ok;
  if (ok) setTimeout(() => (copied.value = false), 1800);
}

/** 发布（private → public：只是打开"被发现"的开关，不落副本、不做匿名读） */
async function doPublish(): Promise<void> {
  publishing.value = true;
  publishError.value = '';
  try {
    await publishItem(publicId.value);
    await load();
  } catch (err) {
    publishError.value = err instanceof Error ? err.message : '发布失败';
  } finally {
    publishing.value = false;
  }
}

/**
 * 收回公开（public → private）
 *
 * 走 `PATCH /items/:publicId` 的 `visibility`，不另开端点 —— 后端 schema 收
 * `private|public` 两值，`item.service` 只把它写进 `patch.visibility`。
 *
 * [!] 与 `publish` 的区别要清楚：`publish` 是专用端点，会顺带把 `status` 置 `ready`；
 *    收回只翻可见性，**不动状态**。已就绪的资产收回私密后仍然是就绪的，
 *    文件与 `meta` 一个字节都不碰，所以来回切是无损的。
 */
async function doUnpublish(): Promise<void> {
  if (publishing.value) return;
  publishing.value = true;
  publishError.value = '';
  try {
    await updateItem(publicId.value, { visibility: 'private' });
    await load();
  } catch (err) {
    publishError.value = err instanceof Error ? err.message : '收回失败';
  } finally {
    publishing.value = false;
  }
}

/** 删除（二次确认；成功后回库浏览） */
async function doRemove(): Promise<void> {
  const title = item.value?.title || publicId.value;
  if (!window.confirm(`确定删除「${title}」？条目下的文件会一并清理，且不可恢复。`)) return;
  try {
    await deleteItem(publicId.value);
    void router.push({ name: 'library' });
  } catch (err) {
    error.value = err instanceof Error ? err.message : '删除失败';
  }
}

/**
 * 集合下拉
 *
 * 直接复用 `load()` 里已经取到的 `catalog.collections`（面包屑也要用它），
 * 不再单独发一次请求 —— 详情页为此多一次往返不值得，而且两次请求可能返回不同的树。
 */
const collectionOptions = computed(() =>
  flattenTree(collections.value).map(({ node, depth }) => ({ id: node.id, name: node.name, depth }))
);

/**
 * meta 的原始文本基线
 *
 * 进编辑态时记一份「没改过的样子」：保存时只有真改过才把 `meta` 带上。
 * 无条件回传整份 `meta` 等于每次改个标签都重写一遍结构化字段 —— 只要前端序列化
 * 与后端存的形态有任何差异（键序、缩进、数字精度），用户就会在自己没察觉的地方
 * 把轨道树洗掉一次。
 */
let metaBaseline = '';
/** 进入编辑时提示词的原文：没动过就不写进 meta，避免把自动生成的提示词冻死 */
let promptBaseline = '';

/** `meta` 对象 → 编辑区文本（缩进两格，人能改得动的形态） */
function metaToText(value: unknown): string {
  try {
    return JSON.stringify(value ?? {}, null, 2);
  } catch (err) {
    log.warn('meta 序列化失败，返回空对象', { err });
    return '{}';
  }
}

/**
 * 校验编辑区里的 `meta` JSON
 *
 * 报错要指到行列，不能只说「格式不对」—— 手改一百多行结构化字段的人，看到
 * 「JSON 无效」只能从头再数一遍括号。`JSON.parse` 的 message 里只有偏移量，
 * 这里把偏移量换成行列号。
 *
 * @param text 编辑区原文
 * @returns 解析后的对象；`null` 表示有错，原因已写进 `metaError`
 */
function parseMetaText(text: string): Record<string, unknown> | null {
  const raw = String(text ?? '').trim();
  if (!raw) return {};
  try {
    const value = JSON.parse(raw) as unknown;
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      metaError.value = 'meta 必须是一个对象（顶层用 { } 包住）';
      return null;
    }
    return value as Record<string, unknown>;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'JSON 无效';
    /*
     * 行列号两个来源：新版 V8 的 message 里直接带 `(line 12 column 5)`；
     * 老版只有 `at position 4812`，得自己按偏移数一遍。两种都要兜住，
     * 否则报错只给一个字符偏移量，手改一百多行结构化字段的人没法定位。
     */
    const native = /line (\d+) column (\d+)/i.exec(message);
    let where = '';
    if (native) {
      where = `（第 ${native[1]} 行第 ${native[2]} 列）`;
    } else {
      const at = /position (\d+)/i.exec(message);
      if (at) {
        const offset = Number(at[1]);
        const before = raw.slice(0, offset);
        const line = before.split('\n').length;
        const column = offset - before.lastIndexOf('\n');
        where = `（第 ${line} 行第 ${column} 列）`;
      }
    }
    const clean = message
      .replace(/\s*\(line \d+ column \d+\)\s*$/i, '')
      .replace(/\s*at position \d+.*$/i, '')
      .replace(/\s+in JSON at position.*$/i, '');
    metaError.value = `meta 不是合法 JSON${where}：${clean}`;
    return null;
  }
}

/**
 * 进编辑态
 *
 * [!] 每次都从 `item` 重填草稿，不要"保留上次没保存的内容"：
 *    用户点了取消就是不要了；下次进来还看到上次改了一半的标题，会以为已经保存过。
 */
function startEdit(): void {
  const data = item.value;
  if (!data) return;
  editError.value = '';
  metaError.value = '';
  uploadError.value = '';
  attachOpen.value = false;
  // 模板槽位草稿每次进编辑都从已保存值重填：取消后不该留着上次改了一半的 Markdown
  resetEditSlotContents();
  const metaText = metaToText(data.meta);
  metaBaseline = metaText;
  const initialPrompt = promptText.value;
  promptBaseline = initialPrompt;
  Object.assign(draft, {
    title: data.title ?? '',
    summary: data.summary ?? '',
    tags: (data.tags ?? []).join(', '),
    collectionId: data.collectionId ?? null,
    visibility: data.visibility === 'public' ? 'public' : 'private',
    status: data.status === 'ready' || data.status === 'archived' ? data.status : 'draft',
    meta: metaText,
    prompt: initialPrompt
  } satisfies ItemDraft);
  editing.value = true;
}

/**
 * 退出编辑态（丢弃草稿）
 *
 * 上传中不许关：进度条与失败原因都在这块里，关掉就无处可看，而请求还在跑。
 */
function cancelEdit(): void {
  if (saving.value || uploading.value) return;
  editing.value = false;
  editError.value = '';
  metaError.value = '';
  uploadError.value = '';
  attachOpen.value = false;
}

/**
 * 标签文本 → 数组
 *
 * 三种分隔符都认（`,` `，` `、`）加空白：用户从别处粘过来的标签串三种都可能有。
 * 上限跟后端 schema 对齐（`META_BODY.tags`：`maxItems: 30`、每项 `maxLength: 40`）——
 * 前端不截的话，用户打完 31 个标签点保存，收到的是 400 而不是"多了一个"。
 *
 * @param text 输入框原文
 * @returns 去重后的标签数组（最多 30 个，每个 ≤ 40 字）
 */
function parseTags(text: string): string[] {
  const out: string[] = [];
  for (const raw of String(text ?? '').split(/[,，、\s]+/)) {
    const tag = raw.trim().slice(0, 40);
    if (!tag || out.includes(tag)) continue;
    out.push(tag);
    if (out.length >= 30) break;
  }
  return out;
}

/**
 * 保存元数据
 *
 * `meta` 只在真改过时才带上（见 `metaBaseline`），且必须先过 `JSON.parse` ——
 * 保存一个语法错的 meta，后端会因为「是个 object」而照收，坏数据就此进库，
 * 详情页随后整块规格区静默消失。
 */
async function saveEdit(): Promise<void> {
  if (saving.value) return;
  const title = draft.title.trim();
  if (!title) {
    editError.value = '标题不能为空';
    return;
  }

  metaError.value = '';
  const metaChanged = draft.meta.trim() !== metaBaseline.trim();
  const parsedMeta = metaChanged ? parseMetaText(draft.meta) : null;
  if (metaChanged && !parsedMeta) return;

  // 提示词是 meta 里的一个键（prompt）：作者手改过才写回，没动过就保留原样。
  // 不清空时写空串会让 promptText 回落到「按结构化字段现算」，这是预期行为。
  const promptChanged = draft.prompt.trim() !== promptBaseline.trim();
  const nextMeta: Record<string, unknown> = parsedMeta
    ? { ...parsedMeta }
    : { ...((item.value?.meta as Record<string, unknown> | null) ?? {}) };
  if (promptChanged) {
    const text = draft.prompt.trim();
    if (text) nextMeta.prompt = text;
    else delete nextMeta.prompt;
  }
  const meta = metaChanged || promptChanged ? nextMeta : null;

  // 模板声明了 Markdown 槽位时，把草稿整份写回 slotContents。
  // 键已由 resetEditSlotContents 收窄到模板声明的 Markdown 槽位，不会把非法 key 写进库。
  const mdSlots = editSlots.value.filter(slot => slot.type === 'markdown');
  const slotContents = mdSlots.length ? { ...editSlotContents.value } : null;

  saving.value = true;
  editError.value = '';
  try {
    await updateItem(publicId.value, {
      title,
      summary: draft.summary.trim(),
      tags: parseTags(draft.tags),
      collectionId: draft.collectionId,
      visibility: draft.visibility,
      status: draft.status,
      ...(meta ? { meta } : {}),
      ...(slotContents ? { slotContents } : {})
    });
    editing.value = false;
    attachOpen.value = false;
    // 重新拉而不是用 PATCH 的返回值拼：集合名、updatedAt、后端归一化后的 tags 都以服务端为准
    await load();
  } catch (err) {
    editError.value = err instanceof Error ? err.message : '保存失败';
  } finally {
    saving.value = false;
  }
}

/**
 * 删单个文件的唯一实现
 *
 * 二次确认用**文件名或 role 中文名**（「效果图」而不是 `preview`）—— 用户要确认的是
 * "删哪一张图"，不是"删哪个字段"。删完重新拉详情：`fileCount` / `totalBytes` 由服务端
 * `recalculateStats()` 重算，前端不自己减。
 *
 * @param role 文件角色（闭集）
 * @param index 该 role 内的位置（0 基）
 * @param label 确认框里显示的名字
 * @returns 无
 */
async function doRemoveFile(role: string, index: number, label: string): Promise<void> {
  if (removingKey.value) return;
  if (!window.confirm(`删除「${label}」？文件本体也会一并清掉，且不可恢复。`)) return;
  const key = `${role}#${index}`;
  removingKey.value = key;
  try {
    await deleteItemFile(publicId.value, role, index);
    await load();
  } catch (err) {
    error.value = err instanceof Error ? err.message : '删除文件失败';
  } finally {
    removingKey.value = '';
  }
}

/**
 * 删文件清单里的某一行
 *
 * @param key 文件键（`role#index`）
 * @returns 无
 */
async function removeFile(key: string): Promise<void> {
  const [role, raw] = key.split('#');
  await doRemoveFile(role, Number(raw) || 0, roleLabel(role));
}

/**
 * 删图集里的某一张
 *
 * 与 `removeFile` 共用同一套请求，只是确认框里报文件名 —— 在图集上点删除时，
 * 用户看的是那张图，不是它的 role。
 *
 * @param key 图片键（`role#index`）
 * @returns 无
 */
async function removeGalleryImage(key: string): Promise<void> {
  const image = gallery.value.find(one => one.key === key);
  if (!image) return;
  await doRemoveFile(image.role, Number(key.split('#')[1]) || 0, image.name);
}

/** 返回上一页（无历史时回库浏览） */
function goBack(): void {
  if (window.history.length > 1) router.back();
  else void router.push({ name: 'library' });
}

/** 回库浏览 */
function goLibrary(): void {
  void router.push({ name: 'library' });
}

/** 去集合管理 */
function goCollections(): void {
  void router.push({ name: 'collections' });
}

/**
 * 跳到「库浏览」并按某一级集合筛
 *
 * 库浏览页的 `readQuery()` 认 `?collection=`（正整数 id），所以拼一个 id 就够了，
 * 不必新增路由。面包屑每一级都走这里。
 *
 * @param id 集合 id
 */
function goCollection(id: number): void {
  void router.push({ name: 'library', query: { collection: String(id) } });
}

const ctx: ItemViewContext = {
  item,
  loading,
  error,
  previewUrl,
  previewCaption,
  previewFileName,
  previewHint,
  liveHtmlSrc,
  gallery,
  galleryIndex,
  galleryCurrent,
  galleryGo,
  galleryPrev,
  galleryNext,
  removeGalleryImage,
  lightboxOpen,
  openLightbox,
  closeLightbox,
  canEdit,
  canDelete,
  previewMode,
  togglePreviewMode,
  stageRatioCss,
  structuredMetaKeys,
  kindName,
  statusText,
  visibilityText,
  collectionCrumbs,
  updatedText,
  filesSummary,
  metaRows,
  metaJson,
  apiPayloadJson,
  apiItemUrl,
  spec,
  groups,
  copied,
  publishing,
  publishError,
  copyPublicId: doCopyPublicId,
  publish: doPublish,
  unpublish: doUnpublish,
  promptText,
  uploadPromptText,
  ingestCopied,
  copyIngestGuide: doCopyIngestGuide,
  promptCopied,
  copyPrompt: doCopyPrompt,
  removeItem: doRemove,
  reload: () => void load(),
  back: goBack,
  goLibrary,
  goCollections,
  goCollection,
  editing,
  draft,
  saving,
  editError,
  metaError,
  collectionOptions,
  /** 标签搜索候选（按使用次数倒序，已在容器去重） */
  tagOptions: computed(() => catalogTags.value.map(row => row.tag)),
  startEdit,
  cancelEdit,
  saveEdit,
  removingKey,
  removeFile,
  attachOpen,
  openUpload,
  uploadRoles,
  uploadRole,
  uploading,
  uploadProgress,
  uploadError,
  uploadFile,
  uploadGalleryImage,
  replaceCover,
  replacingCover,
  replaceDisplay,
  replacingDisplay,
  docEnabled,
  docMd,
  docHtml,
  docEditing,
  docDraft,
  docDraftHtml,
  docSaving,
  docError,
  startDocEdit,
  cancelDocEdit,
  saveDoc,
  mdSlotSections,
  blockOn,
  blockOrder,
  coverFlowStyle,
  extraBlocks,
  extraBlockSrc,
  extraBlockErrors,
  editSlots,
  editSlotContents,
  patchEditSlotContent,
  uploadEditSlotFile,
  removeEditSlotFile
};

onMounted(() => {
  void load();
  void loadBlocks();
  window.addEventListener('message', onExtraBlockMessage);
});

// SPA 内「/item/A → /item/B」直切（历史回退、相关条目跳转）时组件实例被复用，
// 不重载就会显示旧条目。publicId 变了就重新拉取。
watch(publicId, (next, prev) => {
  if (next && next !== prev) void load();
});

onBeforeUnmount(() => {
  window.removeEventListener('message', onExtraBlockMessage);
});
</script>

<template>
  <ThemeView page="item" :device="device" :ctx="ctx" scope="inherit" />
</template>

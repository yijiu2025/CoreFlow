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
import { PREVIEW_ROLES, ROLES, ROLE_GROUPS, ROLE_META, roleBlock, roleLabel } from '@/constants/vault';
import { useTemplateStore } from '@/stores/templates';
import { useTaxonomyStore } from '@/stores/taxonomy';
import { copyText, formatBytes, formatDateTime, isImageMime } from '@/utils/format';
import { renderMarkdown } from '@/utils/markdown';
import { getFileVersion, replaceItemCover, replaceItemRoleFiles } from '@/utils/cover';
import { readCover } from '@/utils/meta-blocks';
import { flattenTree, pathTo } from '@/utils/tree';
import { useRenderDevice } from '@/views/device/useRenderDevice';
import { createLogger } from 'wb-logkit';
import { useItemPrompts } from '@/utils/useItemPrompts';
import { metaToText, parseTags } from '@/utils/item-edit-utils';
import { useItemDoc } from '@/utils/useItemDoc';
import { useItemDisplay } from '@/utils/useItemDisplay';
import { useItemGallery } from '@/utils/useItemGallery';
import { useItemEditSlots } from '@/utils/useItemEditSlots';
import { useItemFileActions } from '@/utils/useItemFileActions';
import { parseMetaText as parseMetaTextBase } from '@/utils/item-edit-utils';
import {
  asPercent,
  ratioToCss,
  stripRoot,
  baseLabel,
  relValue,
  sharePct,
  flattenPlace,
  deriveItemSpec
} from '@/utils/item-spec';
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
const templateStore = useTemplateStore();
const taxonomy = useTaxonomyStore();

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
  if (readCover(meta).animated === true && hasSource) {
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
  const list = templateStore.templates;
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
      fetchCatalog().catch(() => null),
      // 模板清单 + 权威枚举：兜底模板 / 品类名都从服务端读
      templateStore.load(),
      taxonomy.load()
    ]);
    if (seq !== loadSeq) return; // 已被更新的加载取代，丢弃这份过期响应
    item.value = detail.item;
    apiEnvelope.value = detail.envelope;
    collections.value = catalog?.collections ?? [];
    catalogTags.value = catalog?.tags ?? [];
    const metaObj = detail.item.meta && typeof detail.item.meta === 'object' ? detail.item.meta : null;
    const tplCode =
      typeof metaObj?.templateCode === 'string' && metaObj.templateCode.trim()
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

/**
 * Markdown 槽位：模板里声明 `type: 'markdown'` 的槽位，原文在 `item.slotContents[slot.key]`。
 *
 * [!] 与 doc 板块（meta.docMd）彻底分开：槽位内容走独立列，一块 slot 一段，
 *    这里只做只读展示；编辑入口在新建页，排版编辑后续再做。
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

/** 转展示文本（对象/数组不展开，交给 `metaJson`） */
function asText(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
}

/**
 * 规格（画布 / 轨道树 / 关系 / 断点 / 验收框）
 *
 * [!] 全部在这里算完再交给版式：版式不读 `meta`、不做单位换算、不遍历树。
 *    「一件资产长什么样」是业务语义，不是排版。
 */
const spec = computed<ItemSpec>(() =>
  deriveItemSpec(item.value?.meta, {
    hasSpecDetail: hasDetailSection('spec'),
    specSlotEnabled: (itemTemplate.value?.slots ?? []).some(slot => {
      const display = (slot.display ?? {}) as Record<string, unknown>;
      return display.renderer === 'spec' || slot.ui === 'spec';
    })
  })
);

/**
 * 结构缩略图舞台的宽高比
 *
 * 验收框是百分比绝对定位的，舞台没有高度就塌成 0 —— 画布没写 `ratio` 时必须给个兜底。
 * 兜底是几何常量（一张横图的常见比例），不是模板内容；换模板只要写 `canvas.ratio` 就生效。
 */
const stageRatioCss = computed(() => spec.value.canvas?.ratioCss || '16 / 10');

const {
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
  saveDoc
} = useItemDoc({ item, itemTemplate, hasDetailSection, publicId, reload: load });

const {
  kindName,
  statusText,
  visibilityText,
  collectionCrumbs,
  updatedText,
  filesSummary,
  SPEC_META_KEYS,
  structuredMetaKeys,
  metaRows,
  metaJson
} = useItemDisplay({ item, itemTemplate, collections, hasDetailSection });

const {
  gallery,
  galleryIndex,
  galleryCurrent,
  galleryGo,
  galleryPrev,
  galleryNext,
  lightboxOpen,
  openLightbox,
  closeLightbox,
  previewUrl,
  previewCaption,
  previewHint,
  previewFileName
} = useItemGallery({ item, publicId });

const {
  mdSlotSections,
  EDIT_SLOT_UI_LABELS,
  editSlots,
  editSlotContents,
  patchEditSlotContent,
  resetEditSlotContents,
  uploadEditSlotFile,
  removeEditSlotFile
} = useItemEditSlots({
  item,
  itemTemplate,
  publicId,
  uploadFileTo: (r, f) => uploadFileTo(r, f),
  removeFile: k => removeFile(k)
});

/** 封面 / 展示图替换中的标记（供文件操作 composable 注入使用） */
const replacingCover = ref(false);
const replacingDisplay = ref(false);

const {
  uploadRoles,
  openUpload,
  uploadFileTo,
  uploadFile,
  uploadGalleryImage,
  replaceCover,
  replaceDisplay,
  groups,
  doCopyPublicId,
  doPublish,
  doUnpublish,
  doRemove
} = useItemFileActions({
  item,
  publicId,
  startEdit,
  load,
  router,
  galleryCurrent,
  copied,
  uploadRole,
  uploadError,
  uploadProgress,
  uploading,
  attachOpen,
  replacingCover,
  replacingDisplay,
  error,
  publishing,
  publishError
});

const { promptText, uploadPromptText } = useItemPrompts({
  item,
  spec,
  kindName,
  hasDetailSection
});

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
  const parsedMeta = metaChanged ? parseMetaTextWrapped(draft.meta) : null;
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

function parseMetaTextWrapped(text: string): Record<string, unknown> | null {
  return parseMetaTextBase(text, msg => {
    metaError.value = msg;
  });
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

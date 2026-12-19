<script setup lang="ts">
/**
 * 条目详情 —— 业务容器
 *
 * 只做四件事：取详情、按模板编排积木、把模板绑定积木的编辑区适配成公共上下文、
 * 承接编辑弹窗的上传 / 发布 / 删除动作。
 *
 * 三个判断留在这里而不是版式里：
 *   ① 模板积木哪些可见（存活判定 + 顺序）—— 版式不做过滤；
 *   ② 模板槽位怎么对应到文件 role —— 版式不解释槽位契约；
 *   ③ 删除 / 发布要不要二次确认 —— 这是业务决策，不是排版。
 *
 * 编辑弹窗的文件上传与新建页同源：模板绑定了文件积木（`blocks/file-block/edit.vue`）才出现
 * 按积木渲染的编辑区，界面里先填 role（如「左视图」）→ 选文件 → 自动识别名称/大小/类型/修改时间；
 * 选中的文件先暂存在编辑区（待上传），点「保存」后才随元数据一起上传，取消则全部丢弃。
 *
 * @author yijiu2025
 * @since 2026-12-07
 */
import { computed, onMounted, reactive, ref, watch } from 'vue';
import type { Ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ThemeView } from 'skinsuite/vue';
import { deleteItemFile, fetchItemAiPrompt, fetchItemEnvelope, updateItem } from '@/api/vault';
import { useBlocksStore } from '@/stores/blocks';
import { useCollectionsStore } from '@/stores/collections';
import type { VaultCollection, VaultItem, VaultTemplate, VaultTemplateSlot } from '@/api/types';
import { blockAlive, getBlockComponent, getBlockEditComponent } from '@/blocks';
import { useTemplateStore } from '@/stores/templates';
import { useSessionStore } from '@/stores/session';
import { normalizeVaultVisibility, visibilityOptionsFor } from '@/utils/visibility';
import { COLLECTION_MANAGE_CODES, VAULT_PERMISSION } from '@/utils/permission';
import { copyText } from '@/utils/format';
import { flattenTree } from '@/utils/tree';
import { useRenderDevice } from '@/views/device/useRenderDevice';
import { createLogger } from 'wb-logkit';
import { useItemPrompts } from '@/utils/useItemPrompts';
import { parseTags } from '@/utils/item-edit-utils';
import { useItemDisplay } from '@/utils/useItemDisplay';
import { useItemFileActions } from '@/composables/useItemFileActions';
import { blockOther } from '@/utils/item-blocks';
import { sameFile, slotIsMultiple } from '@/utils/item-create-slot';
import { describePickedFile, describeStoredFile, roleValidationMessage } from '@/utils/block-edit';
import type { BlockEditContext, BlockEditFile, BlockEditSlot, BlockGroup } from '@/theme/views/block-edit';
import type { ItemDraft, ItemExtraBlock, ItemViewContext } from '@/theme/views/item';

const log = createLogger('vault:item');

const route = useRoute();
const router = useRouter();
const device = useRenderDevice();
const templateStore = useTemplateStore();
const session = useSessionStore();
const collectionsStore = useCollectionsStore();
const blocksStore = useBlocksStore();

const item = ref<VaultItem | null>(null);
const itemTemplate = ref<VaultTemplate | null>(null);
/** 集合树走 store 缓存（面包屑 / 编辑下拉直接读共享缓存，不再每次进详情都拉一次） */
const collections = computed<VaultCollection[]>(() => collectionsStore.collections);
/**
 * GET /items/:id 的原始响应信封（编辑弹窗「API 返回的数据」直接显示它）
 */
const apiEnvelope = ref<unknown>(null);
const loading = ref(true);
const error = ref('');
const publishing = ref(false);
const publishError = ref('');

/* ── 改元数据 ────────────────────────────────────────────────────────── */

const editing = ref(false);
const saving = ref(false);
const editError = ref('');
const draft = reactive<ItemDraft>({
  title: '',
  summary: '',
  tags: '',
  collectionId: null,
  visibility: 'public'
});

/**
 * 当前会话可选的可见性档位（由 `/permissions` 的 `entitlement.maxVisibility` 上限裁剪）
 */
const visibilityOptions = computed(() => visibilityOptionsFor(session.permissions));

/* ── 积木动态字段（与新建页同一口径：模板绑定积木 fieldSchema 派生） ──────── */

/** 动态字段声明（由模板绑定积木的 fieldSchema 派生） */
const metaFields = computed(() => itemTemplate.value?.metaFields ?? []);
/** 动态字段草稿值（key → 值） */
const metaFieldValues = ref<Record<string, unknown>>({});

/**
 * 用条目现有 blocks[].other + 模板 fieldSchema 默认值初始化动态字段草稿
 *
 * @returns 无
 */
function seedMetaFieldValues(): void {
  const tpl = itemTemplate.value;
  const base: Record<string, unknown> = {};
  for (const block of item.value?.blocks ?? []) {
    if (block?.other && typeof block.other === 'object') Object.assign(base, block.other);
  }
  const values: Record<string, unknown> = {};
  for (const field of tpl?.metaFields ?? []) {
    if (base[field.key] !== undefined) values[field.key] = base[field.key];
    else if (field.default !== undefined) values[field.key] = field.default;
  }
  metaFieldValues.value = values;
}

/**
 * 写回一个动态字段（空串 / undefined 视为不填）
 *
 * @param key   字段 key
 * @param value 新值
 * @returns 无
 */
function updateMetaField(key: string, value: unknown): void {
  const next = { ...metaFieldValues.value };
  if (value === '' || value === undefined) delete next[key];
  else next[key] = value;
  metaFieldValues.value = next;
}

/**
 * 把动态字段草稿映射成 `PATCH /items` 的 `blocks[]` 契约
 *
 * 与新建页 buildBlockPayload 同口径：按模板各积木位 `fieldSchema` 过滤，
 * 跳过 file 类型（文件走上传接口），只提交声明过的 key。
 *
 * @returns blocks 数组
 */
function buildEditBlockPayload(): Array<{ blockCode: string; other: Record<string, unknown> }> {
  const tpl = itemTemplate.value;
  const out: Array<{ blockCode: string; other: Record<string, unknown> }> = [];
  for (const tb of tpl?.blocks ?? []) {
    if (tb.enabled === false) continue;
    const code = String(tb.blockCode || tb.code || '').trim();
    if (!code) continue;
    const other: Record<string, unknown> = {};
    for (const field of tb.fieldSchema ?? []) {
      if (!field?.key || field.type === 'file') continue;
      const value = metaFieldValues.value[field.key];
      if (value !== undefined && value !== null && value !== '') other[field.key] = value;
    }
    out.push({ blockCode: code, other });
  }
  return out;
}

/* ── 删单个文件 ──────────────────────────────────────────────────────── */

/**
 * 正在删的那个文件的键（`role#index`，空串 = 没有进行中的删除）
 */
const removingKey = ref('');

/* ── 上传状态（编辑弹窗里的积木编辑区 / 封面替换共用） ────────────────── */

const uploading = ref(false);
const uploadProgress = ref(0);
const uploadError = ref('');

/** publicId（路由参数，正常不会为空） */
const publicId = computed(() => String(route.params.publicId ?? ''));

/* ── 模板积木编排与排序 ───────────────────────────────────────────────── */

/**
 * 模板积木位的 code / order 读取：兼容新旧契约。
 */
function tbCode(item: { blockCode?: string; code?: string }): string {
  return String(item.blockCode || item.code || '');
}
function tbOrder(item: { sortOrder?: number; order?: number }): number {
  const n = item.sortOrder ?? item.order;
  return Number.isFinite(n) ? Number(n) : 0;
}

/** 模板积木的 CSS order 基数（与额外积木的排序基数一致） */
const EXTRA_BLOCK_ORDER_BASE = 100;
function extraOrder(order: number, index: number): number {
  const n = Number.isFinite(order) && order > 0 ? order : index + 1;
  return EXTRA_BLOCK_ORDER_BASE + n * 10;
}

/**
 * 模板编排里的积木：全部绑定积木统一走这一个列表（含自定义积木），
 * 详情页按模板顺序把它们渲染出来。
 */
const extraBlocks = computed<ItemExtraBlock[]>(() => {
  const list = itemTemplate.value?.blocks ?? [];
  const out: ItemExtraBlock[] = [];
  for (const entry of list) {
    const code = tbCode(entry);
    if (!code) continue;
    if (entry.enabled === false) continue;
    if (!blockAlive(code, blocksStore.loaded ? blockByCode.value : null)) continue;
    const block = blockByCode.value.get(code);
    out.push({
      code,
      name: block?.name || code,
      order: tbOrder(entry),
      // 有 Vue 展示组件的积木（如 file-block）走组件渲染
      hasVueComponent: Boolean(getBlockComponent(code)),
      config: blockConfig(code)
    });
  }
  return out.sort((a, b) => a.order - b.order);
});

/** 版式里积木的 CSS order（按模板 sortOrder 展开，避免与内置 order 撞值） */
function extraBlockOrder(block: { order: number }): number {
  const index = extraBlocks.value.indexOf(block as (typeof extraBlocks.value)[number]);
  return extraOrder(block.order, index);
}

/**
 * 取条目里某块积木的显示配置（block_values.other）。
 */
function blockConfig(code: string): Record<string, unknown> {
  return blockOther(item.value?.blocks, code);
}

/** 供版式按 code 动态加载积木 Vue 展示组件 */
function loadBlockComponent(code: string) {
  return getBlockComponent(code);
}

/** 积木库走共享 store 缓存（点内容不再每次重复请求 /blocks）；加载失败降级放行 */
const blockByCode = computed(() => blocksStore.byCode);

/** 加序号防快速切条目时旧响应覆盖新数据 */
let loadSeq = 0;

/**
 * 条目没绑模板、或 templateCode 指向的模板已删时的兜底。
 *
 * 不再回落到 `templates[0]`：拿别的模板顶替会让编辑弹窗按别的模板渲染出
 * 本条目根本没绑定的积木编辑区（例如文件上传积木）。未绑定就是没有模板，
 * 相关区块按空渲染。
 */
function fallbackTemplate(_code: string): VaultTemplate | null {
  return null;
}

async function load(): Promise<void> {
  const seq = ++loadSeq;
  loading.value = true;
  error.value = '';
  try {
    const [detail] = await Promise.all([
      fetchItemEnvelope(publicId.value),
      collectionsStore.load().catch(() => null),
      // 模板清单走共享 store 缓存（首次加载后不再重复请求）；模板管理页写操作后已强制刷新
      templateStore.load(),
      blocksStore.load()
    ]);
    if (seq !== loadSeq) return;
    item.value = detail.item;
    apiEnvelope.value = detail.envelope;
    const tplId = detail.item.templateId;
    let tpl = tplId != null ? templateStore.byId(tplId) : null;
    if (!tpl && tplId != null) {
      // 缓存里查不到该 templateId（模板管理页刚新建 / 改名）：强制重拉一次再反查
      await templateStore.load(true);
      if (seq !== loadSeq) return;
      tpl = templateStore.byId(tplId);
    }
    if (seq !== loadSeq) return;
    if (tpl) {
      itemTemplate.value = tpl;
    } else {
      itemTemplate.value = fallbackTemplate('');
    }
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

/**
 * 当前会话是否持某权限码（按钮显隐用；函数直接转发，读 session 的响应式快照）
 *
 * @param code 权限码（如 `vault:item:write`）
 * @returns 是否持有
 */
function hasPermission(code: string): boolean {
  return session.hasPermission(code);
}

/** 本人创建或管理员（服务端下发的最小归属判据） */
const owned = computed(() => Boolean(item.value?.permissions?.owned));
/** 可编辑条目 = 有归属 + 持写码（真判定在后端 canWrite） */
const canEdit = computed(() => owned.value && session.hasPermission(VAULT_PERMISSION.ITEM_WRITE));

/**
 * 预览模式：作者把自己当访客看
 */
const previewMode = ref(false);

function togglePreviewMode(): void {
  if (!canEdit.value) return;
  previewMode.value = !previewMode.value;
}

const apiPayloadJson = computed(() => {
  const raw = apiEnvelope.value;
  if (!raw) return '';
  try {
    return JSON.stringify(raw, null, 2);
  } catch (err) {
    log.warn('接口响应序列化失败，返回空串', { err });
    return '';
  }
});

/** 上面那份预览对应的真实接口地址（新标签打开，可核对后端原文） */
const apiItemUrl = computed(() => {
  const origin = typeof window === 'undefined' ? '' : window.location.origin;
  return `${origin}/api/vault/v1/items/${encodeURIComponent(publicId.value)}`;
});

const { kindName, collectionCrumbs, filesSummary } = useItemDisplay({ item, itemTemplate, collections });

/** 封面替换中的标记（供文件操作 composable 注入使用） */
const replacingCover = ref(false);

const { uploadFileTo, replaceCover, coverSource, clearCover, doPublish, doUnpublish, doRemove } = useItemFileActions({
  item,
  publicId,
  load,
  router,
  uploadError,
  uploadProgress,
  uploading,
  replacingCover,
  error,
  publishing,
  publishError
});

const { uploadPromptText } = useItemPrompts();

/* ── 编辑弹窗：按模板引用的积木渲染编辑区（与新建页同一套组件） ───────── */

/** 每个槽位的 role 输入值（默认取槽位声明的 role） */
const slotRoles = ref<Record<string, string>>({});

/** 编辑弹窗里暂存的待上传文件行（选文件只暂存，点保存才上传） */
interface PendingRow extends BlockEditFile {
  slotKey: string;
  file: File;
}
const pendingRows = ref<PendingRow[]>([]);
let pendingSeq = 0;

/** 已落库文件行 */
type VaultFileRow = { file: NonNullable<VaultItem['files']>[number]; fallbackIndex: number };

/** role 校验（空串 = 合法） */
const roleError = roleValidationMessage;

/** 槽位当前 role 输入值（未输入过则回落到槽位默认 role） */
function currentSlotRole(slot: VaultTemplateSlot): string {
  return (slotRoles.value[slot.key] ?? slot.role ?? '').trim();
}

/** 更新某个槽位的 role 输入值 */
function setSlotRole(slotKey: string, role: string): void {
  slotRoles.value = { ...slotRoles.value, [slotKey]: role };
}

/** 当前模板声明的全部 role（自定义 role 槽位不重复认领这些） */
const declaredRoles = computed(() => {
  const set = new Set<string>();
  for (const slot of itemTemplate.value?.slots ?? []) {
    const role = String(slot.role || '').trim();
    if (role) set.add(role);
  }
  return set;
});

/** 槽位对应的已落库文件（allowCustomRoles 槽位同时收未被其他槽位声明的自定义 role） */
function storedFilesForSlot(slot: VaultTemplateSlot): VaultFileRow[] {
  const files = item.value?.files ?? [];
  const slotRole = String(slot.role || '').trim();
  return files
    .filter(file => {
      const role = String(file.role || '').trim();
      if (role === slotRole) return true;
      return Boolean(slot.allowCustomRoles) && !declaredRoles.value.has(role);
    })
    .map((file, fallbackIndex) => ({ file, fallbackIndex }));
}

/** 槽位视图：已落库文件 + 暂存待上传（或上传失败）的文件行 */
function slotView(slot: VaultTemplateSlot): BlockEditSlot {
  const stored: BlockEditFile[] = storedFilesForSlot(slot).map(({ file, fallbackIndex }) => {
    const info = describeStoredFile(file);
    const index = file.index ?? fallbackIndex;
    return {
      key: `${file.role}#${index}`,
      role: file.role,
      name: info.name,
      sizeText: info.sizeText,
      typeText: info.typeText,
      modifiedText: info.modifiedText,
      status: 'done',
      progress: 100,
      error: '',
      url: file.url
    };
  });
  const pending: BlockEditFile[] = pendingRows.value
    .filter(row => row.slotKey === slot.key)
    .map(({ slotKey: _slotKey, file: _file, ...row }) => row);
  return {
    key: slot.key,
    label: slot.label || slot.key,
    hint: slot.hint || '',
    accept: slot.accept || '',
    multiple: slotIsMultiple(slot),
    required: Boolean(slot.required),
    allowCustomRoles: Boolean(slot.allowCustomRoles),
    defaultRole: slot.role,
    role: currentSlotRole(slot),
    files: [...stored, ...pending]
  };
}

/** 模板槽位 key → 槽位定义（选文件 / 删文件时查） */
function findTplSlot(slotKey: string): VaultTemplateSlot | undefined {
  return (itemTemplate.value?.slots ?? []).find(slot => slot.key === slotKey);
}

/**
 * 选文件：只暂存到编辑区（待上传），不立即上传；点保存时再按 role 统一上传。
 * role 取槽位当前输入值，名称 / 大小 / 类型 / 修改时间自动识别。
 */
function pickFiles(slotKey: string, files: File[]): void {
  const slot = findTplSlot(slotKey);
  if (!slot) return;
  const role = currentSlotRole(slot);
  const roleErr = roleError(role);
  if (roleErr) {
    uploadError.value = roleErr;
    return;
  }
  uploadError.value = '';
  const multiple = slotIsMultiple(slot);
  const list = multiple ? files : files.slice(0, 1);
  if (!list.length) return;

  // 单文件槽：新选择替换本槽未上传的暂存行
  let next = multiple ? [...pendingRows.value] : pendingRows.value.filter(row => row.slotKey !== slotKey);
  for (const file of list) {
    if (multiple && next.some(row => row.slotKey === slotKey && row.role === role && sameFile(row.file, file))) {
      continue;
    }
    const info = describePickedFile(file);
    next = [
      ...next,
      {
        slotKey,
        key: `tmp-${++pendingSeq}`,
        role,
        file,
        name: info.name,
        sizeText: info.sizeText,
        typeText: info.typeText,
        modifiedText: info.modifiedText,
        status: 'ready',
        progress: 0,
        error: ''
      }
    ];
  }
  pendingRows.value = next;
}

/** 移除文件：临时行就地删，已落库文件走 doRemoveFile */
async function removeFileInSlot(slotKey: string, fileKey: string): Promise<void> {
  if (fileKey.startsWith('tmp-')) {
    pendingRows.value = pendingRows.value.filter(row => row.key !== fileKey);
    return;
  }
  const slot = findTplSlot(slotKey);
  const [role, raw] = fileKey.split('#');
  const index = Number(raw) || 0;
  const file = (item.value?.files ?? []).find(f => f.role === role && (f.index ?? 0) === index);
  const label = file?.name || (slot ? slot.label : '') || role;
  await doRemoveFile(role, index, label);
}

const blockGroups = computed<BlockGroup[]>(() => {
  const declared = itemTemplate.value?.blocks ?? [];
  const tplSlots = itemTemplate.value?.slots ?? [];
  const groups: BlockGroup[] = [];
  const claimed = new Set<string>();
  declared.forEach((entry, idx) => {
    if (entry.enabled === false) return;
    const code = String(entry.blockCode || entry.code || '').trim();
    if (!code) return;
    if (blocksStore.loaded && !blockAlive(code, blockByCode.value)) return;
    const block = blockByCode.value.get(code);
    const mine = tplSlots.filter(slot => (slot.block || '') === code).map(slot => slotView(slot));
    mine.forEach(slot => claimed.add(slot.key));
    // 该积木自己的动态字段（fieldSchema 原序）；无 edit.vue 的积木在块内渲染这些字段
    const schema = (entry as unknown as { fieldSchema?: Array<{ key?: string }> }).fieldSchema ?? [];
    const fields = (itemTemplate.value?.metaFields ?? []).filter(field => schema.some(f => f?.key === field.key));
    groups.push({
      code,
      name: block?.name || entry.name || code,
      short: block?.name || entry.name || code,
      desc: block?.description || '',
      icon: 'puzzle',
      enabled: true,
      order: tbOrder(entry) || idx + 1,
      slots: mine,
      fields
    });
  });
  const unassigned = tplSlots.filter(slot => !claimed.has(slot.key)).map(slot => slotView(slot));
  if (unassigned.length) {
    groups.push({
      code: '__unassigned',
      name: '未分组',
      short: '未分组',
      desc: '',
      icon: 'puzzle',
      enabled: true,
      order: 9999,
      slots: unassigned,
      fields: [],
      unassigned: true
    });
  }
  return groups.sort((a, b) => a.order - b.order);
});

const blockEditCtx: BlockEditContext = {
  busy: computed(() => uploading.value || saving.value || Boolean(removingKey.value)),
  immediate: false,
  loadBlockEditComponent: code => getBlockEditComponent(code),
  setSlotRole,
  roleError,
  pickFiles,
  removeFile: removeFileInSlot
};

/* ── 入库说明 ────────────────────────────────────────────────────────── */

/** 复制入库说明的短暂反馈（编辑弹窗里那个键） */
const ingestCopied = ref(false);

/**
 * 复制整段文本并点亮 1.8s
 */
async function copyWithFlash(text: string, flag: Ref<boolean>): Promise<void> {
  if (!text) return;
  const ok = await copyText(text);
  if (!ok) return;
  flag.value = true;
  setTimeout(() => (flag.value = false), 1800);
}

/** 编辑弹窗里的「入库说明」 */
async function doCopyIngestGuide(): Promise<void> {
  await copyWithFlash(uploadPromptText.value, ingestCopied);
}

/* ── 资源消费提示词（内容头 ID 胶囊旁的「AI 提示词」键） ─────────────── */

/** 取提示词进行中（按钮禁用防连点） */
const aiPromptLoading = ref(false);

/**
 * 复制「资源 AI 提示词」：取后端拼好的整段说明后写剪贴板
 *
 * 文案由 `GET /items/:id/ai-prompt` 下发（publicId / API 形态 / 各积木 specPrompt），
 * 前端不拼内容。失败原因写页面提示栈。
 */
async function doCopyAiPrompt(): Promise<void> {
  if (aiPromptLoading.value) return;
  const pid = publicId.value;
  if (!pid) return;
  aiPromptLoading.value = true;
  try {
    const prompt = await fetchItemAiPrompt(pid);
    if (!prompt) {
      error.value = 'AI 提示词为空（后端未返回内容）';
      return;
    }
    const ok = await copyText(prompt);
    if (!ok) error.value = '复制失败（浏览器拒绝了剪贴板写入）';
  } catch (err) {
    error.value = err instanceof Error ? err.message : '获取 AI 提示词失败';
  } finally {
    aiPromptLoading.value = false;
  }
}

const collectionOptions = computed(() =>
  flattenTree(collections.value).map(({ node, depth }) => ({ id: node.id, name: node.name, depth }))
);

/**
 * 进编辑态
 */
function startEdit(): void {
  const data = item.value;
  if (!data) return;
  editError.value = '';
  uploadError.value = '';
  pendingRows.value = [];
  slotRoles.value = {};
  Object.assign(draft, {
    title: data.title ?? '',
    summary: data.summary ?? '',
    tags: (data.tags ?? []).join(', '),
    collectionId: data.collectionId ?? null,
    visibility: normalizeVaultVisibility(data.visibility)
  } satisfies ItemDraft);
  seedMetaFieldValues();
  editing.value = true;
}

/**
 * 退出编辑态（丢弃草稿与暂存文件）
 *
 * 保存 / 上传中不许关：进度条与失败原因都在这块里，关掉就无处可看，而请求还在跑。
 */
function cancelEdit(): void {
  if (saving.value || uploading.value) return;
  editing.value = false;
  editError.value = '';
  uploadError.value = '';
  pendingRows.value = [];
}

/**
 * 保存（局部更新）：先提交元数据，再按顺序上传暂存的待上传文件
 *
 * 保存成功不自动关闭弹窗（保留上传动画与上传完的「已上传」结果可看）；
 * 任一文件上传失败则不关闭弹窗、保留失败行供重试保存；成功的行已从暂存区移除。
 */
async function saveEdit(): Promise<void> {
  if (saving.value || uploading.value) return;
  const title = draft.title.trim();
  if (!title) {
    editError.value = '标题不能为空';
    return;
  }

  saving.value = true;
  editError.value = '';
  uploadError.value = '';
  try {
    await updateItem(publicId.value, {
      title,
      summary: draft.summary.trim(),
      tags: parseTags(draft.tags),
      collectionId: draft.collectionId,
      visibility: draft.visibility,
      blocks: buildEditBlockPayload()
    });

    let failed = 0;
    for (const row of [...pendingRows.value]) {
      row.status = 'uploading';
      row.progress = 0;
      row.error = '';
      const saved = await uploadFileTo(row.role, row.file, percent => {
        row.progress = percent;
      });
      if (saved) {
        pendingRows.value = pendingRows.value.filter(item => item.key !== row.key);
      } else {
        failed += 1;
        row.status = 'error';
        row.progress = 0;
        row.error = uploadError.value || '上传失败';
      }
    }
    if (failed) {
      editError.value = `${failed} 个文件上传失败，请重试保存`;
      return;
    }

    pendingRows.value = [];
    // 保存成功后不自动关闭弹窗：让用户能看清上传进度与落库后的文件行
    await load();
  } catch (err) {
    editError.value = err instanceof Error ? err.message : '保存失败';
  } finally {
    saving.value = false;
  }
}

/**
 * 删单个文件的唯一实现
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
 * 删文件清单里的某一行（文件展示组件用）
 *
 * @param key 文件键（`role#index`）
 * @returns 无
 */
async function removeFile(key: string): Promise<void> {
  const [role, raw] = key.split('#');
  const index = Number(raw) || 0;
  const file = (item.value?.files ?? []).find(f => f.role === role && (f.index ?? 0) === index);
  await doRemoveFile(role, index, file?.name || role);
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

/** 能否进入集合管理（collection:write 或创作者 item:write） */
const canManageCollections = computed(() => session.hasAnyPermission(COLLECTION_MANAGE_CODES));

/**
 * 跳到「库浏览」并按某一级集合筛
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
  hasPermission,
  previewMode,
  togglePreviewMode,
  kindName,
  visibilityOptions,
  collectionCrumbs,
  filesSummary,
  apiPayloadJson,
  apiItemUrl,
  publishing,
  publishError,
  publish: doPublish,
  unpublish: doUnpublish,
  uploadPromptText,
  ingestCopied,
  copyIngestGuide: doCopyIngestGuide,
  aiPromptLoading,
  copyAiPrompt: doCopyAiPrompt,
  removeItem: doRemove,
  reload: () => void load(),
  back: goBack,
  goLibrary,
  goCollections,
  canManageCollections,
  goCollection,
  editing,
  draft,
  saving,
  editError,
  collectionOptions,
  startEdit,
  cancelEdit,
  saveEdit,
  removingKey,
  removeFile,
  uploading,
  uploadProgress,
  uploadError,
  replaceCover,
  replacingCover,
  coverSource,
  clearCover,
  extraBlocks,
  extraBlockOrder,
  blockConfig,
  loadBlockComponent,
  blockGroups,
  blockEditCtx,
  metaFields,
  metaFieldValues,
  updateMetaField
};

onMounted(() => {
  void load();
});

// SPA 内「/item/A → /item/B」直切时组件实例被复用，publicId 变了就重新拉取。
watch(publicId, (next, prev) => {
  if (next && next !== prev) void load();
});
</script>

<template>
  <ThemeView page="item" :device="device" :ctx="ctx" scope="inherit" />
</template>

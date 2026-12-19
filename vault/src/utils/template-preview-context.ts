/**
 * 预览上下文：用真实 `item/index.vue` 版式 / 真实积木展示组件渲染假条目
 *
 * 两种预览共用同一套只读上下文工厂（不写库、不发请求）：
 *   · 模板展示页预览（buildTemplatePreviewContext）：按草稿编排生成整页假条目；
 *   · 积木预览（buildBlockPreviewContext）：按单块积木契约为假条目造数据（示例文件
 *     来自 `sampleValues.files` JSON 或契约派生），直接喂给真实展示组件 `:ctx` 渲染。
 *
 * 预览上下文与真实详情页同构（item.files / blocks / permissions.owned / hasPermission）：
 *   · 默认「创作者视角」：`owned=true` + 写/删权限码，操作按钮（含文件删除）按真实逻辑渲染、
 *     但所有动作都是空操作，不写库、不发请求；
 *   · 可切换「访客视角」：`owned=false`、无权限码、`previewMode=true`，操作入口隐藏。
 * 组件内部不做任何预览特判。
 *
 * @author yijiu2025
 * @since 2026-12-17
 */
import { computed, reactive, ref, type Ref } from 'vue';
import type { VaultBlock, VaultFile, VaultItem, VaultTemplate } from '@/api/types';
import type { ItemDraft, ItemExtraBlock, ItemViewContext } from '@/theme/views/item';
import type { BlockEditContext, BlockGroup } from '@/theme/views/block-edit';
import { getBlockComponent, getBlockEditComponent } from '@/blocks';
import { buildPreviewData } from '@/utils/block-preview';
import { VISIBILITY_OPTIONS, normalizeVaultVisibility } from '@/utils/visibility';
import { formatBytes } from '@/utils/format';

const PREVIEW_UPDATED_AT = '2026-12-17T10:00:00';

/** 预览视角：创作者本人（展示管理入口）/ 访客（只读展示） */
export type PreviewView = 'visitor' | 'owner';

/** 创作者视角下放行的权限码（条目/积木展示与删除入口用到的码） */
const OWNER_PREVIEW_CODES = new Set(['vault:item:read', 'vault:item:write', 'vault:item:delete']);

/** 无操作异步函数（预览态所有交互都禁用） */
async function noop(): Promise<void> {
  return;
}

/** 预览上下文工厂入参 */
interface PreviewContextInput {
  /** 假条目（含 files / blocks / permissions） */
  mockItem: VaultItem;
  /** 模板编排里的积木（extraBlocks） */
  extraList: ItemExtraBlock[];
  /** 积木编辑分组（预览全只读） */
  blockGroups: BlockGroup[];
  /** 模板管理方的 metaFields（模板预览用；积木预览传空） */
  metaFields: ItemViewContext['metaFields'];
  /** 条目所属模板/积木的展示名 */
  kindName: string;
  /** 模板预览的草稿（用于草稿态回显；积木预览给只读占位） */
  draftSeed?: { tags: string; collectionId: number | null };
  /** 初始预览视角（缺省 owner：渲染创作者可见的完整按钮；可切 visitor） */
  view?: PreviewView;
}

/**
 * 构造只读的 ItemViewContext（与真实条目详情页同构）
 *
 * @param input 假条目与派生视图
 * @returns 可直接喂给 `item/index.vue` 或积木展示组件的 ItemViewContext
 */
function createPreviewContext(input: PreviewContextInput): ItemViewContext {
  const { mockItem, extraList, blockGroups, metaFields, kindName } = input;
  const item = ref<VaultItem | null>(mockItem) as Ref<VaultItem | null>;
  const loading = ref(false);
  const error = ref('');
  /** 视角：owner = 创作者本人（有归属 + 写/删权限码）；visitor = 访客（只读） */
  const ownerView = (input.view ?? 'owner') === 'owner';
  if (item.value) item.value.permissions = { owned: ownerView };
  /** 访客查看开关（同真实详情页「预览」按钮：只切换展示，不改归属） */
  const previewMode = ref(!ownerView);
  const togglePreviewMode = (): void => {
    previewMode.value = !previewMode.value;
  };
  /** 权限码：只有创作者视角放行展示层用到的码；所有写操作本身仍是空操作 */
  const hasPermission = (code: string): boolean => ownerView && OWNER_PREVIEW_CODES.has(String(code || ''));
  const collectionCrumbs = computed<Array<{ id: number; name: string }>>(() => []);
  const filesSummary = computed(() => `${mockItem.fileCount} 个 · ${formatBytes(mockItem.totalBytes)}`);
  const apiPayloadJson = computed(() => JSON.stringify(mockItem, null, 2));
  const apiItemUrl = computed(() => '');
  const publishing = ref(false);
  const publishError = ref('');
  const ingestCopied = ref(false);
  const uploadPromptText = computed(() => '');
  // 预览是假上下文：AI 提示词键给空实现（按钮点了不动作、不请求）
  const aiPromptLoading = ref(false);
  const copyAiPrompt = noop;
  const draftState = reactive<ItemDraft>({
    title: mockItem.title,
    summary: mockItem.summary,
    tags: input.draftSeed?.tags ?? mockItem.tags.join(', '),
    collectionId: input.draftSeed?.collectionId ?? null,
    visibility: mockItem.visibility as ItemDraft['visibility']
  });
  const editing = ref(false);
  const saving = ref(false);
  const editError = ref('');
  const collectionOptions = computed<Array<{ id: number; name: string; depth: number }>>(() => []);
  const removingKey = ref('');
  const uploading = ref(false);
  const uploadProgress = ref(0);
  const uploadError = ref('');
  const replacingCover = ref(false);

  const extraBlocks = computed<ItemExtraBlock[]>(() => extraList);
  const blockConfig = (code: string): Record<string, unknown> =>
    item.value?.blocks.find(b => b.code === code)?.other ?? {};

  /* ── 积木驱动编辑区 / 动态字段（预览全只读） ─────────────────────────── */
  const blockEditBusy = computed(() => true);
  const blockEditCtx: BlockEditContext = {
    busy: blockEditBusy,
    immediate: false,
    loadBlockEditComponent: code => getBlockEditComponent(code),
    setSlotRole: () => undefined,
    roleError: () => '',
    pickFiles: () => undefined,
    removeFile: () => undefined
  };
  const metaFieldValues = ref<Record<string, unknown>>({});
  const updateMetaField = (key: string, value: unknown): void => {
    const next = { ...metaFieldValues.value };
    if (value === '' || value === undefined) delete next[key];
    else next[key] = value;
    metaFieldValues.value = next;
  };

  return {
    item,
    loading,
    error,
    // 视角由 ownerView 驱动：创作者视角有权限码、访客视角无权限码
    hasPermission,
    previewMode,
    togglePreviewMode,
    kindName: computed(() => kindName),
    visibilityOptions: computed(() => [...VISIBILITY_OPTIONS]),
    collectionCrumbs,
    // 预览是只读的假上下文，不开放集合管理入口（与 item/index.vue 面包屑显隐契约对齐）
    canManageCollections: computed(() => false),
    filesSummary,
    apiPayloadJson,
    apiItemUrl,
    publishing,
    publishError,
    publish: noop,
    unpublish: noop,
    uploadPromptText,
    ingestCopied,
    copyIngestGuide: noop,
    aiPromptLoading,
    copyAiPrompt,
    removeItem: noop,
    reload: () => undefined,
    back: () => undefined,
    goLibrary: () => undefined,
    goCollections: () => undefined,
    goCollection: () => undefined,
    editing,
    draft: draftState,
    saving,
    editError,
    collectionOptions,
    startEdit: () => undefined,
    cancelEdit: () => undefined,
    saveEdit: noop,
    removingKey,
    removeFile: noop,
    uploading,
    uploadProgress,
    uploadError,
    replaceCover: noop,
    replacingCover,
    coverSource: computed(() => ({ html: '', url: '', position: '50% 50%' })),
    clearCover: noop,
    extraBlocks,
    extraBlockOrder: (block: { order: number }) => 100 + (Number(block.order) || 1) * 10,
    loadBlockComponent: (code: string) => getBlockComponent(code),
    blockConfig,
    blockGroups: computed<BlockGroup[]>(() => blockGroups),
    blockEditCtx,
    metaFields,
    metaFieldValues,
    updateMetaField
  };
}

/**
 * 构造模板预览用的条目上下文
 *
 * @param draft 模板草稿（响应式对象）
 * @param allBlocks 积木库全量（按 code 取契约与组件）
 * @param options.view 预览视角（默认创作者视角；访客视角隐藏操作入口）
 * @returns 可直接喂给 `item/index.vue` 的 ItemViewContext
 */
export function buildTemplatePreviewContext(
  draft: VaultTemplate,
  allBlocks: VaultBlock[],
  options: { view?: PreviewView } = {}
): ItemViewContext {
  const byCode = new Map((allBlocks ?? []).map(b => [b.code, b]));
  const enabledEntries = (draft.blocks ?? []).filter(b => {
    if (b.enabled === false) return false;
    const code = String(b.blockCode || b.code || '');
    const lib = byCode.get(code);
    return Boolean(code) && (!lib || lib.enabled !== false);
  });

  /** 拼假文件清单 + 条目积木位数据（按积木契约生成 fields / files） */
  const files: VaultFile[] = [];
  const itemBlocks: VaultItem['blocks'] = [];
  const extraList: ItemExtraBlock[] = [];
  enabledEntries.forEach((entry, idx) => {
    const code = String(entry.blockCode || entry.code || '');
    const lib = byCode.get(code);
    if (!lib) return;
    const data = buildPreviewData(lib);
    const other: Record<string, unknown> = { ...data.fields, ...(entry.config ?? {}) };
    const blockFiles = data.files.map((f, i) => {
      const row: VaultFile = {
        role: f.role,
        index: i,
        name: f.name,
        mime: f.mime,
        size: f.size,
        url: f.url || '',
        updatedAt: f.updatedAt || PREVIEW_UPDATED_AT
      };
      files.push({ ...row });
      return row;
    });
    itemBlocks.push({ code, name: lib.name || code, other, files: blockFiles });
    extraList.push({
      code,
      name: lib.name || code,
      order: Number(entry.sortOrder ?? entry.order ?? idx + 1) || idx + 1,
      hasVueComponent: Boolean(getBlockComponent(code)),
      config: (entry.config ?? {}) as Record<string, unknown>
    });
  });
  extraList.sort((a, b) => a.order - b.order);

  const totalBytes = files.reduce((sum, f) => sum + (Number(f.size) || 0), 0);
  const mockItem: VaultItem = {
    publicId: 'PREVIEW000',
    templateId: null,
    title: draft.name || draft.code || '未命名模板',
    summary: draft.description || '模板预览 · 示例条目（假数据，不写库）',
    tags: Array.isArray(draft.tags) ? [...draft.tags] : [],
    collectionId: null,
    visibility: normalizeVaultVisibility(draft.visibility),
    fileCount: files.length,
    creatorId: null,
    totalBytes,
    accessCount: 0,
    createdAt: PREVIEW_UPDATED_AT,
    updatedAt: PREVIEW_UPDATED_AT,
    files,
    blocks: itemBlocks,
    permissions: { owned: false }
  };

  const blockGroups: BlockGroup[] = enabledEntries.map((entry, idx) => {
    const code = String(entry.blockCode || entry.code || '');
    const lib = byCode.get(code);
    return {
      code,
      name: lib?.name || entry.name || code,
      short: lib?.name || entry.name || code,
      desc: lib?.description || '',
      icon: 'puzzle',
      enabled: true,
      order: Number(entry.sortOrder ?? entry.order ?? idx + 1) || idx + 1,
      slots: [],
      fields: []
    };
  });

  return createPreviewContext({
    mockItem,
    extraList,
    blockGroups,
    metaFields: computed(() => draft.metaFields ?? []),
    kindName: draft.name || draft.category || '—',
    draftSeed: { tags: draft.tags?.join(', ') ?? '', collectionId: null },
    view: options.view
  });
}

/**
 * 取积木样例里的「条目级信息样例」（`sampleValues.item` 保留键）
 *
 * 供展示条目基础字段（标题 / 简介 / publicId / 标签）的积木在预览时获得一份
 * 可读的假数据；未声明时返回空对象，由预览上下文回落到默认假条目值。
 *
 * @param block 积木定义
 * @returns 清洗后的条目样例（只取识别出的 4 个字段）
 */
function previewItemSample(block: VaultBlock): {
  title?: string;
  summary?: string;
  publicId?: string;
  tags?: string[];
} {
  const samples = block.sampleValues as Record<string, unknown> | null | undefined;
  const raw = samples && typeof samples === 'object' && !Array.isArray(samples) ? samples.item : null;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const row = raw as Record<string, unknown>;
  const out: { title?: string; summary?: string; publicId?: string; tags?: string[] } = {};
  if (typeof row.title === 'string' && row.title.trim()) out.title = row.title.trim();
  if (typeof row.summary === 'string' && row.summary.trim()) out.summary = row.summary.trim();
  if (typeof row.publicId === 'string' && row.publicId.trim()) out.publicId = row.publicId.trim();
  if (Array.isArray(row.tags)) {
    const tags = row.tags.map(tag => String(tag ?? '').trim()).filter(Boolean);
    if (tags.length) out.tags = tags;
  }
  return out;
}

/**
 * 构造单块积木预览用的条目上下文
 *
 * 假条目数据完全来自该积木的 `sampleValues`（JSON 样例）或契约派生：
 * 示例文件 = `sampleValues.files`，积木 other = 其余样例字段；真实展示组件拿到
 * 与详情页同构的 ctx，视角由 `options.view` 决定（默认创作者视角：操作按钮照常渲染；访客视角隐藏操作入口），组件内不做预览特判。`
 *
 * @param block 积木定义（含 sampleValues / fileSlots / fieldSchema）
 * @param options.view 预览视角（默认创作者视角；访客视角隐藏操作入口）
 * @returns 可直接喂给积木展示组件的 ItemViewContext
 */
export function buildBlockPreviewContext(block: VaultBlock, options: { view?: PreviewView } = {}): ItemViewContext {
  const data = buildPreviewData(block);
  const itemSample = previewItemSample(block);
  const files: VaultFile[] = data.files.map((f, i) => ({
    role: f.role,
    index: i,
    name: f.name,
    mime: f.mime,
    size: f.size,
    url: f.url || '',
    updatedAt: f.updatedAt || PREVIEW_UPDATED_AT
  }));
  const blockFiles = files.map(f => ({ ...f }));
  const totalBytes = files.reduce((sum, f) => sum + (Number(f.size) || 0), 0);
  const code = String(block.code || '');
  const name = block.name || code;
  const mockItem: VaultItem = {
    publicId: itemSample.publicId || 'PREVIEW000',
    templateId: null,
    title: itemSample.title || `${name} · 预览条目`,
    summary: itemSample.summary || '积木预览 · 示例条目（假数据，不写库）',
    tags: itemSample.tags ? [...itemSample.tags] : [],
    collectionId: null,
    visibility: 'public',
    fileCount: files.length,
    creatorId: null,
    totalBytes,
    accessCount: 0,
    createdAt: PREVIEW_UPDATED_AT,
    updatedAt: PREVIEW_UPDATED_AT,
    files,
    blocks: [{ code, name, other: data.fields, files: blockFiles }],
    permissions: { owned: false }
  };
  const extraList: ItemExtraBlock[] = [
    {
      code,
      name,
      order: 1,
      hasVueComponent: Boolean(getBlockComponent(code)),
      config: data.fields
    }
  ];
  return createPreviewContext({
    mockItem,
    extraList,
    blockGroups: [],
    metaFields: computed(() => []),
    kindName: name,
    view: options.view
  });
}

<script setup lang="ts">
/**
 * 模板管理 —— 业务容器
 *
 * 把「内置模板文件」与「数据库自定义/覆写模板」的加载、可视化+JSON 双模编辑、
 * 单文件 `.template.json` 导入导出、启停控制集中在这里；版式只负责展示和触发回调。
 *
 * @author yijiu2025
 * @since 2026-12-11
 */
import { computed, defineAsyncComponent, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { ThemeView } from 'skinsuite/vue';
import { getBlockComponent } from '@/blocks';
import { buildBlockDisplayPreview, buildBlockEditorPreview, buildPreviewData } from '@/utils/block-preview';
import { deriveMetaFields } from '@/utils/template-view';
import {
  createTemplate,
  deleteBlock,
  deleteTemplate,
  fetchBlocks,
  fetchTemplates,
  importTemplateFile,
  installBuiltinBlock,
  updateBlock,
  updateTemplate
} from '@/api/vault';
import type { VaultBlock, VaultTemplate, VaultTemplateBlock } from '@/api/types';
import { MARKDOWN_BLOCK, ROLE_GROUPS, ROLE_META, ROLES, roleBlock, roleLabel } from '@/constants/vault';
import { useRenderDevice } from '@/views/device/useRenderDevice';
import { useSessionStore } from '@/stores/session';
import type { OptionItem, RoleBlockOption, RoleGroupOption, TemplatesViewContext } from '@/theme/views/templates';

const router = useRouter();
const device = useRenderDevice();
const session = useSessionStore();

const allTemplates = ref<VaultTemplate[]>([]);
const serverCanManage = ref(false);
const canManage = computed(
  () => serverCanManage.value || session.hasPermission('vault:template:write')
);
const loading = ref(true);
const error = ref('');
const notice = ref('');
const busyCode = ref('');

const showDisabled = ref(false);
const keyword = ref('');

/* ── 模板分页（服务端分页，搜索词也下推） ───────────────────────────── */
const page = ref(1);
const pageSize = ref(20);
const total = ref(0);
const totalPages = ref(0);

/* ── 积木库 ──────────────────────────────────────────────────────────── */
const allBlocks = ref<VaultBlock[]>([]);
const serverCanManageBlocks = ref(false);
const canManageBlocks = computed(
  () => serverCanManageBlocks.value || session.hasPermission('vault:template:write')
);
const blockBusyCode = ref('');
const showDisabledBlocks = ref(false);

const blocks = computed(() => {
  return allBlocks.value.filter(block => showDisabledBlocks.value || block.enabled !== false);
});

/** 积木编辑器草稿：新建时给一套完整默认值（新契约：fieldSchema / fileSlots / specPrompt / sampleValues） */
function emptyBlock(): VaultBlock {
  return {
    id: 0,
    code: '',
    name: '',
    description: '',
    groupId: 'other',
    fieldSchema: [],
    fileSlots: [],
    specPrompt: '',
    sampleValues: {},
    version: 1,
    protocol: 1,
    accept: '',
    ui: 'any',
    renderer: 'files',
    editor: {},
    display: {},
    codeHtml: '',
    source: 'custom',
    installed: true,
    dbId: 0,
    enabled: true,
    sortOrder: 100
  };
}

const blockEditorOpen = ref(false);
const blockEditorMode = ref<'create' | 'edit'>('create');
const blockDraft = ref<VaultBlock>(emptyBlock());
const blockSaving = ref(false);
const blockError = ref('');

const ROLE_OPTIONS: readonly OptionItem[] = [
  ...ROLES.map(r => ({ value: r, label: `${roleLabel(r)} (${r})` })),
  { value: 'meta', label: '专属字段提示 (meta)' }
];

/** 按分组的积木：模板编辑页选一个 role 就把文件格式与展示控件一起带出来 */
const ROLE_GROUPS_OPTIONS: readonly RoleGroupOption[] = ROLE_GROUPS.map(group => ({
  id: group.id,
  name: group.name,
  blocks: ROLES.filter(r => ROLE_META[r]?.group === group.id).map(r => {
    const block = roleBlock(r);
    return {
      value: r,
      label: block.name,
      hint: block.hint,
      accept: block.accept,
      ui: block.ui,
      group: group.id
    };
  })
}));

const MARKDOWN_BLOCK_OPTION: RoleBlockOption = {
  value: 'markdown',
  label: MARKDOWN_BLOCK.name,
  hint: MARKDOWN_BLOCK.hint,
  accept: '',
  ui: MARKDOWN_BLOCK.ui,
  group: 'doc'
};

const CUSTOM_BLOCK_OPTION: RoleBlockOption = {
  value: '__custom__',
  label: '自定义图片…',
  hint: roleBlock('').hint,
  accept: roleBlock('').accept,
  ui: roleBlock('').ui,
  group: 'visual'
};

const DETAIL_SECTION_OPTIONS: readonly OptionItem[] = [
  { value: 'liveHtml', label: '实时 HTML 沙箱' },
  { value: 'gallery', label: '效果图 / 图集流' },
  { value: 'spec', label: '规格与轨道树' },
  { value: 'prompt', label: 'AI 复刻提示词' },
  { value: 'metaRows', label: '专属字段表' },
  { value: 'files', label: '文件清单' },
  { value: 'metaJson', label: '原始 meta JSON' },
  { value: 'doc', label: 'Markdown 文档（可编辑）' }
];

/** 模板编辑页默认 6 积木编排（固定封面之外；适用积木已按要求删除） */
const DEFAULT_TEMPLATE_BLOCKS: VaultTemplateBlock[] = [
  { code: 'layout-overview', enabled: true, order: 1 },
  { code: 'layout-specbar', enabled: true, order: 2 },
  { code: 'layout-structure', enabled: true, order: 3 },
  { code: 'layout-prompt', enabled: true, order: 4 },
  { code: 'layout-files', enabled: true, order: 5 },
  { code: 'layout-meta', enabled: true, order: 6 }
].map(item => ({ ...item, blockCode: item.code, sortOrder: item.order })) as VaultTemplateBlock[];

function emptyTemplate(): VaultTemplate {
  return {
    code: '',
    category: '',
    name: '',
    description: '',
    tags: [],
    version: '1.0',
    visibility: 'private',
    enabled: true,
    sortOrder: 100,
    defaults: { tags: [], visibility: 'private', meta: {} },
    slots: [
      {
        key: 'cover',
        label: '封面',
        role: 'cover',
        type: 'file',
        ui: 'image',
        accept: roleBlock('cover').accept,
        required: true,
        hint: '入口卡片封面：图片 / GIF / 自包含 HTML，默认必需'
      }
    ],
    metaFields: [],
    detailSections: ['liveHtml', 'gallery', 'spec', 'prompt', 'metaRows', 'files', 'metaJson'],
    aiPrompt: '',
    blocks: DEFAULT_TEMPLATE_BLOCKS.map(item => ({ ...item }))
  };
}

function toExportSpec(tpl: VaultTemplate): Record<string, unknown> {
  return {
    code: tpl.code,
    version: 1,
    name: tpl.name,
    description: tpl.description || '',
    enabled: tpl.enabled,
    sortOrder: tpl.sortOrder,
    defaults: tpl.defaults ?? { tags: [], visibility: 'private', meta: {} },
    slots: tpl.slots ?? [],
    metaFields: deriveMetaFields(tpl.blocks),
    detailSections: tpl.detailSections ?? DETAIL_SECTION_OPTIONS.map(o => o.value),
    aiPrompt: tpl.aiPrompt ?? '',
    editorUi: tpl.editorUi ?? null,
    displayUi: tpl.displayUi ?? null,
    blocks: tpl.blocks ?? DEFAULT_TEMPLATE_BLOCKS.map(item => ({ ...item }))
  };
}

/*
 * 搜索/启停过滤已下推到后端（见 reload 的 keyword / includeDisabled 参数），
 * 这里只做「已启用」兜底过滤：后端本应过滤，但万一 includeDisabled 的请求与
 * showDisabled 状态有一帧不同步，也不至于把停用项误显示出来。
 */
const templates = computed(() =>
  showDisabled.value ? allTemplates.value : allTemplates.value.filter(tpl => tpl.enabled !== false)
);

/** 模板清单的服务端版本指纹：带上它走增量，未变更时服务端不下发数组 */
let templatesRev = '';

/**
 * 拉模板清单（服务端分页 + 增量）
 *
 * @param force true = 写操作后强制回全量（清掉 rev）；平时带 rev 走增量，
 *              未变更则沿用当前列表，省掉整包传输与解析。
 *
 * [!] 翻页（page > 1）时服务端不会判 unchanged（否则那一页永远拿不到数据），
 *     所以每次翻页都实打实返回该页数据；第 1 页才享受 rev 增量。
 */
async function reload(force = false): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    const res = await fetchTemplates(
      showDisabled.value,
      force ? '' : templatesRev,
      page.value,
      pageSize.value,
      keyword.value.trim()
    );
    templatesRev = res.rev || templatesRev;
    if (!res.unchanged || !allTemplates.value.length) allTemplates.value = res.templates;
    serverCanManage.value = res.canManage;
    total.value = res.pagination?.total ?? allTemplates.value.length;
    totalPages.value = res.pagination?.totalPages ?? 1;
    // 页码越界（如删除后末页空了）回退到最后一页并重试一次
    if (totalPages.value > 0 && page.value > totalPages.value) {
      page.value = totalPages.value;
      await reload(true);
      return;
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : '加载模板列表失败';
  } finally {
    loading.value = false;
  }
}

/** 翻到第 n 页（1-based，越界忽略） */
function gotoPage(n: number): void {
  if (n < 1 || n > totalPages.value || n === page.value) return;
  page.value = n;
  void reload();
}

/* ── 积木库 CRUD ─────────────────────────────────────────────────────── */
async function reloadBlocks(): Promise<void> {
  try {
    const res = await fetchBlocks(true);
    allBlocks.value = res.blocks;
    serverCanManageBlocks.value = res.canManage;
  } catch (err) {
    error.value = err instanceof Error ? err.message : '加载积木列表失败';
  }
}

function openBlockEdit(block: VaultBlock): void {
  if (block.source === 'builtin' && !block.installed) {
    notice.value = `内置积木「${block.name}」需先安装才能编辑`;
    return;
  }
  blockEditorMode.value = 'edit';
  blockDraft.value = JSON.parse(JSON.stringify(block)) as VaultBlock;
  blockError.value = '';
  blockEditorOpen.value = true;
}

function closeBlockEditor(): void {
  if (blockSaving.value) return;
  blockEditorOpen.value = false;
}

async function saveBlockEditor(): Promise<void> {
  if (blockSaving.value) return;
  const draft = blockDraft.value;
  if (!draft.name.trim()) {
    blockError.value = '积木名字必填';
    return;
  }
  if (!draft.description.trim()) {
    blockError.value = '积木介绍必填';
    return;
  }
  if (draft.groupId.trim() && !/^[a-z0-9_-]{1,32}$/.test(draft.groupId.trim())) {
    blockError.value = '分组 id 格式不合法';
    return;
  }
  blockSaving.value = true;
  blockError.value = '';
  try {
    const payload = {
      name: draft.name.trim(),
      description: draft.description?.trim() ?? '',
      groupId: draft.groupId,
      fieldSchema: draft.fieldSchema ?? [],
      fileSlots: draft.fileSlots ?? [],
      specPrompt: draft.specPrompt?.trim() ?? '',
      sampleValues: draft.sampleValues ?? {},
      version: Number(draft.version) || 1,
      protocol: Number(draft.protocol) || 1,
      enabled: draft.enabled,
      sortOrder: Number(draft.sortOrder) || 0
    };
    await updateBlock(draft.code, payload);
    notice.value = `积木「${payload.name}」已更新`;
    blockEditorOpen.value = false;
    await reloadBlocks();
  } catch (err) {
    blockError.value = err instanceof Error ? err.message : '保存积木失败';
  } finally {
    blockSaving.value = false;
  }
}

async function installBlock(block: VaultBlock): Promise<void> {
  blockBusyCode.value = block.code;
  error.value = '';
  try {
    await installBuiltinBlock(block.code);
    notice.value = `已安装积木「${block.name}」`;
    await reloadBlocks();
  } catch (err) {
    error.value = err instanceof Error ? err.message : '安装积木失败';
  } finally {
    blockBusyCode.value = '';
  }
}

async function toggleBlockEnabled(block: VaultBlock): Promise<void> {
  blockBusyCode.value = block.code;
  error.value = '';
  try {
    await updateBlock(block.code, { enabled: !block.enabled });
    notice.value = block.enabled ? `已停用「${block.name}」` : `已启用「${block.name}」`;
    await reloadBlocks();
  } catch (err) {
    error.value = err instanceof Error ? err.message : '切换积木状态失败';
  } finally {
    blockBusyCode.value = '';
  }
}

async function removeBlock(block: VaultBlock): Promise<void> {
  const tip =
    block.source === 'builtin'
      ? `卸载内置积木「${block.name}」？卸载后勾选「显示已停用」可重新安装；已绑定它的模板位不会自动删除。`
      : `确定删除自定义积木「${block.name}」(${block.code})？已引用它的模板槽位不会自动删除。`;
  if (!window.confirm(tip)) return;
  blockBusyCode.value = block.code;
  error.value = '';
  try {
    const res = await deleteBlock(block.code);
    notice.value = res.action === 'uninstalled' ? `已卸载内置积木「${block.name}」` : `已删除积木「${block.name}」`;
    await reloadBlocks();
  } catch (err) {
    error.value = err instanceof Error ? err.message : '删除积木失败';
  } finally {
    blockBusyCode.value = '';
  }
}

/* ── 积木预览：假数据填充 + 编辑控件 / 显示效果双预览 ──────────────── */
/** 预览弹窗（积木库卡片、积木编辑弹窗均可触发；编辑弹窗里预览的是草稿） */
const blockPreviewOpen = ref(false);
const blockPreviewMode = ref<'display' | 'editor'>('display');
const blockPreviewBlock = ref<VaultBlock | null>(null);

function openBlockPreview(block: VaultBlock, mode: 'display' | 'editor' = 'display'): void {
  const draft = JSON.parse(JSON.stringify(block)) as VaultBlock;
  blockPreviewBlock.value = draft;
  blockPreviewMode.value = mode;
  blockPreviewOpen.value = true;
}

function closeBlockPreview(): void {
  blockPreviewOpen.value = false;
}

/** srcdoc 只在预览块/模式变化时重建，避免输入过程反复重载 iframe */
const blockPreviewSrc = computed(() => {
  const block = blockPreviewBlock.value;
  if (!blockPreviewOpen.value || !block) return '';
  return blockPreviewMode.value === 'editor' ? buildBlockEditorPreview(block) : buildBlockDisplayPreview(block);
});

/* ── 有 Vue 组件的积木（如 file-block）：预览直接渲染真实组件 ──────────
 * 这类积木没有「人工编辑控件」概念（配置由 AI 填 JSON），所以预览只有一个显示效果，
 * 用假文件列表 + sampleValues 里的配置喂给真实组件，所见即所得。
 */
const blockPreviewHasVue = computed(() => {
  const block = blockPreviewBlock.value;
  return Boolean(block && getBlockComponent(block.code));
});

const blockPreviewComponent = computed(() => {
  const block = blockPreviewBlock.value;
  if (!block) return null;
  const loader = getBlockComponent(block.code);
  return loader ? defineAsyncComponent(loader as () => Promise<never>) : null;
});

/** 预览假文件：走真实组件同款 shape（role/index/name/mime/size/url） */
const blockPreviewFiles = computed<Array<Record<string, unknown>>>(() => {
  const block = blockPreviewBlock.value;
  // 文件积木给一组逼真的示例文件（覆盖文档/图片/压缩包/数据/音频），其余积木走通用假数据
  if (block?.code === 'file-block') {
    const samples = [
      { role: 'cover', name: '封面主视觉.png', mime: 'image/png', size: 838860, updatedAt: '2026-12-15T10:24:00' },
      { role: 'turnaround-left', name: '角色左视图.png', mime: 'image/png', size: 524288, updatedAt: '2026-12-15T09:18:00' },
      { role: 'turnaround-right', name: '角色右视图.png', mime: 'image/png', size: 512000, updatedAt: '2026-12-14T16:42:00' },
      { role: 'doc', name: '版式设计说明.pdf', mime: 'application/pdf', size: 2457600, updatedAt: '2026-12-14T14:05:00' },
      { role: 'source', name: '源文件.zip', mime: 'application/zip', size: 12582912, updatedAt: '2026-12-13T11:30:00' },
      { role: '', name: '配色变量.json', mime: 'application/json', size: 3072, updatedAt: '2026-12-12T18:56:00' }
    ];
    return samples.map((f, i) => ({ ...f, index: i, url: '' }));
  }
  const data = block ? buildPreviewData(block) : null;
  return (data?.files ?? []).map((f, i) => ({
    role: f.role,
    index: i,
    name: f.name,
    mime: f.mime,
    size: 245760,
    url: '' // 预览不产生真实下载链接
  }));
});

/** 预览配置：优先取 sampleValues 的第一个样例，其次空对象（组件有兜底默认值） */
const blockPreviewConfig = computed<Record<string, unknown>>(() => {
  const block = blockPreviewBlock.value;
  const samples = block?.sampleValues as Record<string, Record<string, unknown>> | null | undefined;
  if (samples && typeof samples === 'object') {
    const first = Object.values(samples).find(v => v && typeof v === 'object' && !Array.isArray(v));
    if (first) return first;
  }
  return {};
});

/** 预览用的假数据原文（可折叠查看，确认注入了什么） */
const blockPreviewDataJson = computed(() => {
  const block = blockPreviewBlock.value;
  return block ? JSON.stringify(buildPreviewData(block), null, 2) : '';
});

function useTemplate(code: string): void {
  void router.push({ name: 'new', query: { template: code } });
}

function exportTemplate(tpl: VaultTemplate): void {
  const text = `${JSON.stringify(toExportSpec(tpl), null, 2)}\n`;
  const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${tpl.code}.template.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  notice.value = `已导出 ${tpl.code}.template.json，可直接放入后端 templates 目录或在其他环境导入`;
}

/* ── 弹窗编辑器（可视化 + 单文件 JSON 双向同步） ────────────────────── */
const editorOpen = ref(false);
const editorMode = ref<'create' | 'edit'>('create');
/** 打开编辑时的原始编码，保存时对比判断是否改名 */
const editorOriginalCode = ref('');
const editorDraft = ref<VaultTemplate>(emptyTemplate());
const editorJson = ref('');
const editorTab = ref<'visual' | 'json'>('visual');
const editorSaving = ref(false);
const editorError = ref('');

/* ── 模板展示页预览：按当前草稿填入假数据渲染整页 ──────────────────── */
const tplPreviewOpen = ref(false);

function openTemplatePreview(): void {
  // JSON 模式下先同步草稿，避免预览到上一次可视化编辑的旧内容
  if (editorTab.value === 'json' && !syncDraftFromJson()) return;
  tplPreviewOpen.value = true;
}

function closeTemplatePreview(): void {
  tplPreviewOpen.value = false;
}

function syncJsonFromDraft(): void {
  editorJson.value = JSON.stringify(toExportSpec(editorDraft.value), null, 2);
}

function syncDraftFromJson(): boolean {
  try {
    const parsed = JSON.parse(editorJson.value) as Partial<VaultTemplate>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      editorError.value = '模板 JSON 必须是对象';
      return false;
    }
    // 专属字段由积木 fieldSchema 单一来源派生，不接受 JSON 里手写的 metaFields
    const parsedBlocks = Array.isArray(parsed.blocks)
      ? normalizeDraftBlocks(parsed.blocks)
      : DEFAULT_TEMPLATE_BLOCKS.map(item => ({ ...item }));
    editorDraft.value = {
      ...emptyTemplate(),
      ...parsed,
      // JSON 模式里允许改编码；没写 code 时保留当前草稿值
      code: String(parsed.code || editorDraft.value.code || ''),
      slots: Array.isArray(parsed.slots) ? parsed.slots : [],
      metaFields: deriveMetaFields(parsedBlocks),
      defaults: parsed.defaults ?? { tags: [], visibility: 'private', meta: {} },
      detailSections: Array.isArray(parsed.detailSections)
        ? parsed.detailSections
        : DETAIL_SECTION_OPTIONS.map(o => o.value),
      blocks: parsedBlocks
    };
    sanitizeDraftBlocks();
    editorError.value = '';
    return true;
  } catch (err) {
    editorError.value = `JSON 格式有误：${err instanceof Error ? err.message : String(err)}`;
    return false;
  }
}

/** 草稿积木位：编辑器按 `{ code, enabled, order }` 读写，后端按 `{ blockCode, sortOrder }` 存取 */
type DraftTemplateBlock = Omit<VaultTemplateBlock, 'blockCode' | 'sortOrder' | 'code' | 'order'> & {
  blockCode?: string;
  sortOrder?: number;
  code?: string;
  order?: number;
};

/**
 * 归一积木编排到编辑器形状
 *
 * 后端模板接口返回/提交的 blocks 是 `{ blockCode, sortOrder, enabled, config }`，
 * 而可视化编辑器（增删、拖拽排序、封面流样式）一律读写 `{ code, order }`。
 * 打开编辑 / 复制 / JSON 同步时必须先归一，否则 `blk.code` 读不到，已选积木
 * 会整片不显示、还会被清洗逻辑误删。积木派生的只读字段（name / fieldSchema /
 * fileSlots / specPrompt）与 config 一并保留，供 `deriveMetaFields()` 推导。
 */
function normalizeDraftBlocks(raw: unknown): VaultTemplateBlock[] {
  if (!Array.isArray(raw)) return [];
  const out: Array<DraftTemplateBlock & Record<string, unknown>> = [];
  raw.forEach((entry, idx) => {
    if (!entry || typeof entry !== 'object') return;
    const item = entry as DraftTemplateBlock;
    const code = String(item.blockCode || item.code || '').trim();
    if (!code) return;
    const order = Number(item.sortOrder ?? item.order ?? idx + 1) || idx + 1;
    const next: DraftTemplateBlock & Record<string, unknown> = {
      code,
      enabled: item.enabled !== false,
      order
    };
    if (item.name) next.name = item.name;
    if (item.config && typeof item.config === 'object' && !Array.isArray(item.config)) {
      next.config = item.config;
    }
    if (Array.isArray(item.fieldSchema) && item.fieldSchema.length) next.fieldSchema = item.fieldSchema;
    if (Array.isArray(item.fileSlots) && item.fileSlots.length) next.fileSlots = item.fileSlots;
    if (typeof item.specPrompt === 'string' && item.specPrompt) next.specPrompt = item.specPrompt;
    out.push(next);
  });
  out.sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0));
  return out.map((item, i) => ({ ...item, order: i + 1 })) as unknown as VaultTemplateBlock[];
}

/**
 * 积木编排清洗：停用 / 删除的积木不在草稿里留引用
 *
 * 积木库是唯一开关源——库里停用（enabled=false）或整块删除的积木，模板编排里
 * 也「不见」：打开编辑器、JSON 同步时把死引用从草稿剔掉，保存后模板数据里同样
 * 不存在，新建与详情按同一口径不再渲染。积木库尚未加载时不清洗，避免误删整表。
 */
function sanitizeDraftBlocks(): void {
  if (!allBlocks.value.length) return;
  const alive = new Set(allBlocks.value.filter(b => b.enabled !== false).map(b => b.code));
  const list = editorDraft.value.blocks;
  if (!Array.isArray(list) || !list.length) return;
  editorDraft.value.blocks = list.filter(item => {
    const code = String((item as DraftTemplateBlock).blockCode || item.code || '').trim();
    return alive.has(code);
  });
}

function openCreate(): void {
  editorMode.value = 'create';
  editorOriginalCode.value = '';
  editorDraft.value = emptyTemplate();
  sanitizeDraftBlocks();
  editorTab.value = 'visual';
  editorError.value = '';
  syncJsonFromDraft();
  editorOpen.value = true;
}

function openEdit(tpl: VaultTemplate): void {
  editorMode.value = 'edit';
  editorOriginalCode.value = tpl.code;
  const draft = JSON.parse(JSON.stringify(tpl)) as VaultTemplate;
  // 后端 shape `{ blockCode, sortOrder }` → 编辑器 shape `{ code, order }`；老模板没有 blocks 时补默认 6 积木
  draft.blocks = normalizeDraftBlocks(draft.blocks);
  if (!draft.blocks.length) {
    draft.blocks = DEFAULT_TEMPLATE_BLOCKS.map(item => ({ ...item }));
  }
  editorDraft.value = draft;
  sanitizeDraftBlocks();
  editorTab.value = 'visual';
  editorError.value = '';
  syncJsonFromDraft();
  editorOpen.value = true;
}

function openDuplicate(tpl: VaultTemplate): void {
  const copy = JSON.parse(JSON.stringify(tpl)) as VaultTemplate;
  copy.code = `${tpl.code}-copy`;
  copy.name = `${tpl.name}（副本）`;
  delete copy.source;
  delete copy.overridden;
  copy.blocks = normalizeDraftBlocks(copy.blocks);
  editorMode.value = 'create';
  editorOriginalCode.value = '';
  editorDraft.value = copy;
  sanitizeDraftBlocks();
  editorTab.value = 'visual';
  editorError.value = '';
  syncJsonFromDraft();
  editorOpen.value = true;
}

function closeEditor(): void {
  if (editorSaving.value) return;
  editorOpen.value = false;
}

function switchEditorTab(tab: 'visual' | 'json'): void {
  if (tab === editorTab.value) return;
  if (tab === 'json') {
    syncJsonFromDraft();
    editorError.value = '';
    editorTab.value = 'json';
  } else if (syncDraftFromJson()) {
    editorTab.value = 'visual';
  }
}

async function saveEditor(): Promise<void> {
  if (editorTab.value === 'json' && !syncDraftFromJson()) return;
  const draft = editorDraft.value;
  const nextCode = draft.code.trim();
  const renaming = editorMode.value === 'edit' && editorOriginalCode.value !== nextCode;

  if (!/^[a-z0-9][a-z0-9_-]{1,63}$/.test(nextCode)) {
    editorError.value = '模板编码只能是小写字母/数字/短横线（2-64 位）';
    return;
  }
  if (renaming) {
    const ok = window.confirm(
      `模板编码「${editorOriginalCode.value}」改为「${nextCode}」= 新建「${nextCode}」并删除旧模板。\n` +
        `已有内容仍引用旧编码，不会自动迁移；旧模板的在线覆写也会丢失。确定继续？`
    );
    if (!ok) return;
  }

  editorSaving.value = true;
  editorError.value = '';
  try {
    const payload = {
      code: nextCode,
      name: draft.name.trim(),
      description: draft.description?.trim() ?? '',
      // slots 不再手配：后端按 blocks + 积木 Manifest 自动派生；只保留 cover 作种子
      slots: (draft.slots ?? []).filter(s => s && s.key === 'cover'),
      metaFields: deriveMetaFields(draft.blocks),
      defaults: draft.defaults ?? { tags: [], visibility: 'private', meta: {} },
      detailSections: draft.detailSections ?? DETAIL_SECTION_OPTIONS.map(o => o.value),
      aiPrompt: draft.aiPrompt ?? '',
      editorUi: draft.editorUi ?? null,
      displayUi: draft.displayUi ?? null,
      blocks: draft.blocks ?? DEFAULT_TEMPLATE_BLOCKS.map(item => ({ ...item })),
      enabled: draft.enabled,
      sortOrder: Number(draft.sortOrder) || 0
    };
    if (editorMode.value === 'create' || renaming) {
      await createTemplate(payload);
      if (renaming) {
        await deleteTemplate(editorOriginalCode.value);
        notice.value = `模板已改名：${editorOriginalCode.value} → ${nextCode}（已有条目引用未迁移）`;
        editorOriginalCode.value = nextCode;
      } else {
        notice.value = `模板「${payload.name}」已创建`;
      }
    } else {
      const { code: targetCode, ...patch } = payload;
      await updateTemplate(targetCode, patch);
      notice.value = `模板「${payload.name}」已更新`;
    }
    editorOpen.value = false;
    await reload(true);
  } catch (err) {
    editorError.value = err instanceof Error ? err.message : '保存模板失败';
  } finally {
    editorSaving.value = false;
  }
}

async function importFromJsonText(rawText: string, allowOverwrite: boolean): Promise<boolean> {
  error.value = '';
  notice.value = '';
  try {
    const parsed = JSON.parse(rawText) as Record<string, unknown>;
    const res = await importTemplateFile(parsed, allowOverwrite);
    notice.value = `${res.action === 'updated' ? '已覆写更新' : '已导入'}模板「${res.template.name}」(${res.template.code})`;
    await reload(true);
    return true;
  } catch (err) {
    error.value = err instanceof Error ? err.message : '导入模板文件失败';
    return false;
  }
}

async function toggleEnabled(tpl: VaultTemplate): Promise<void> {
  busyCode.value = tpl.code;
  error.value = '';
  try {
    await updateTemplate(tpl.code, { enabled: !tpl.enabled });
    notice.value = tpl.enabled ? `已停用「${tpl.name}」` : `已启用「${tpl.name}」`;
    await reload(true);
  } catch (err) {
    error.value = err instanceof Error ? err.message : '切换模板状态失败';
  } finally {
    busyCode.value = '';
  }
}

async function removeOrRevert(tpl: VaultTemplate): Promise<void> {
  const tip =
    tpl.source === 'builtin'
      ? `还原内置模板「${tpl.name}」的在线修改，恢复为模板文件原始定义？`
      : `确定删除自定义模板「${tpl.name}」(${tpl.code})？已用它创建的条目不受影响。`;
  if (!window.confirm(tip)) return;
  busyCode.value = tpl.code;
  error.value = '';
  try {
    const res = await deleteTemplate(tpl.code);
    notice.value = res.action === 'reverted' ? `已还原内置模板「${tpl.name}」` : `已删除模板「${tpl.name}」`;
    await reload(true);
  } catch (err) {
    error.value = err instanceof Error ? err.message : '操作失败';
  } finally {
    busyCode.value = '';
  }
}

const ctx: TemplatesViewContext = {
  templates,
  loading,
  error,
  canManage,
  showDisabled,
  keyword,
  page,
  pageSize,
  total,
  totalPages,
  gotoPage,
  roleOptions: ROLE_OPTIONS,
  roleGroups: ROLE_GROUPS_OPTIONS,
  markdownBlock: MARKDOWN_BLOCK_OPTION,
  customBlock: CUSTOM_BLOCK_OPTION,
  detailSectionOptions: DETAIL_SECTION_OPTIONS,
  busyCode,
  notice,

  blocks,
  allBlocks,
  canManageBlocks,
  blockBusyCode,
  showDisabledBlocks,
  blockEditorOpen,
  blockEditorMode,
  blockDraft,
  blockSaving,
  blockError,
  reloadBlocks,
  openBlockEdit,
  closeBlockEditor,
  saveBlockEditor,
  installBlock,
  toggleBlockEnabled,
  removeBlock,

  blockPreviewOpen,
  blockPreviewMode,
  blockPreviewBlock,
  blockPreviewSrc,
  blockPreviewDataJson,
  blockPreviewHasVue,
  blockPreviewComponent,
  blockPreviewFiles,
  blockPreviewConfig,
  openBlockPreview,
  closeBlockPreview,

  editorOpen,
  editorMode,
  editorDraft,
  editorJson,
  editorTab,
  editorSaving,
  editorError,
  tplPreviewOpen,
  openTemplatePreview,
  closeTemplatePreview,
  reload,
  useTemplate,
  exportTemplate,
  openCreate,
  openEdit,
  openDuplicate,
  closeEditor,
  switchEditorTab,
  saveEditor,
  importFromJsonText,
  toggleEnabled,
  removeOrRevert
};

/* 搜索词 / 显示停用项变化 → 回到第 1 页重拉（搜索词做防抖，别每敲一下都请求） */
let keywordTimer: ReturnType<typeof setTimeout> | null = null;
watch(keyword, () => {
  if (keywordTimer) clearTimeout(keywordTimer);
  keywordTimer = setTimeout(() => {
    page.value = 1;
    void reload();
  }, 250);
});
watch(showDisabled, () => {
  page.value = 1;
  void reload();
});

/* 操作反馈为浮动 toast：展示数秒后自动收起，避免长期占据版式 */
let noticeTimer: ReturnType<typeof setTimeout> | null = null;
watch([notice, error], ([msg, err]) => {
  if (noticeTimer) clearTimeout(noticeTimer);
  if (!msg && !err) return;
  noticeTimer = setTimeout(() => {
    notice.value = '';
    error.value = '';
  }, 4000);
});

onMounted(() => {
  void reload();
  void reloadBlocks();
});
</script>

<template>
  <ThemeView page="templates" :device="device" :ctx="ctx" scope="inherit" />
</template>

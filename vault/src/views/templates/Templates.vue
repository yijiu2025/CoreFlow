<script setup lang="ts">
/**
 * 模板管理 —— 业务容器
 *
 * 把模板清单与积木库的加载、可视化+JSON 双模编辑、单文件 `.template.json`
 * 导入导出、启停控制集中在这里；版式只负责展示和触发回调。
 * 模板唯一来源是数据库（不再有内置模板文件）。
 *
 * @author yijiu2025
 * @since 2026-12-11
 */
import { computed, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { ThemeView } from 'skinsuite/vue';
import { deriveMetaFields, deriveSlots } from '@/utils/template-view';
import {
  createTemplate,
  deleteBlock,
  deleteTemplate,
  fetchTemplates,
  importTemplateFile,
  installBuiltinBlock,
  updateBlock,
  updateTemplate
} from '@/api/vault';
import type { VaultBlock, VaultTemplate, VaultTemplateBlock } from '@/api/types';
import { useRenderDevice } from '@/views/device/useRenderDevice';
import { useSessionStore } from '@/stores/session';
import { TEMPLATE_MANAGE_CODES } from '@/utils/permission';
import { useBlocksStore } from '@/stores/blocks';
import { useTemplateStore } from '@/stores/templates';
import type { TemplatesViewContext } from '@/theme/views/templates';

const router = useRouter();
const device = useRenderDevice();
const session = useSessionStore();
const blocksStore = useBlocksStore();
const templateStore = useTemplateStore();

const allTemplates = ref<VaultTemplate[]>([]);
const serverCanManage = ref(false);
const canManage = computed(() => serverCanManage.value || session.hasAnyPermission(TEMPLATE_MANAGE_CODES));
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
/** 积木库走共享 store 缓存（首次进入拉一次，写操作后 force 重取） */
const allBlocks = computed<VaultBlock[]>(() => blocksStore.blocks);
const canManageBlocks = computed(() => blocksStore.canManage || session.hasAnyPermission(TEMPLATE_MANAGE_CODES));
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
    source: 'custom',
    installed: true,
    enabled: true,
    sortOrder: 100
  };
}

const blockEditorOpen = ref(false);
const blockEditorMode = ref<'create' | 'edit'>('create');
const blockDraft = ref<VaultBlock>(emptyBlock());
const blockSaving = ref(false);
const blockError = ref('');

function emptyTemplate(): VaultTemplate {
  return {
    code: '',
    category: '',
    name: '',
    description: '',
    tags: [],
    version: '1.0',
    visibility: 'public',
    enabled: true,
    sortOrder: 100,
    defaults: { tags: [], visibility: 'public', meta: {} },
    slots: [],
    metaFields: [],
    aiPrompt: '',
    blocks: []
  };
}

function toExportSpec(tpl: VaultTemplate): Record<string, unknown> {
  return {
    code: tpl.code,
    category: tpl.category,
    version: tpl.version || '1.0',
    name: tpl.name,
    description: tpl.description || '',
    visibility: tpl.visibility,
    tags: tpl.tags ?? [],
    enabled: tpl.enabled,
    sortOrder: tpl.sortOrder,
    aiPrompt: tpl.aiPrompt ?? '',
    blocks: (tpl.blocks ?? []).map((b, idx) => toBlockDraft(b, idx))
  };
}

/** 模板编辑草稿里的积木位：统一成 `{ code, name, enabled, order, config }` 编辑器形状 */
function toBlockDraft(entry: VaultTemplateBlock, idx: number): Record<string, unknown> {
  const item = entry as unknown as Record<string, unknown>;
  const code = String(item.blockCode || item.code || '').trim();
  const config =
    item.config && typeof item.config === 'object' && !Array.isArray(item.config)
      ? (item.config as Record<string, unknown>)
      : undefined;
  const out: Record<string, unknown> = {
    code,
    name: item.name,
    enabled: item.enabled !== false,
    order: Number(item.sortOrder ?? item.order ?? idx + 1) || idx + 1
  };
  if (config && Object.keys(config).length) out.config = config;
  return out;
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
    if (force) {
      // 写操作后同步共享模板缓存：条目详情 / 新建页读的是 templateStore，
      // 不刷新会出现「模板已解绑积木，编辑弹窗还按旧绑定渲染」。
      void templateStore.load(true);
    }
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
    await blocksStore.load(true);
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

/* ── 积木预览：假数据填给 Vue 展示组件，所见即所得 ─────────────────── */
/** 预览弹窗（积木库卡片、积木编辑弹窗均可触发；编辑弹窗里预览的是草稿） */
const blockPreviewOpen = ref(false);
const blockPreviewBlock = ref<VaultBlock | null>(null);

function openBlockPreview(block: VaultBlock): void {
  const draft = JSON.parse(JSON.stringify(block)) as VaultBlock;
  blockPreviewBlock.value = draft;
  blockPreviewOpen.value = true;
}

function closeBlockPreview(): void {
  blockPreviewOpen.value = false;
}

/* ── 有 Vue 组件的积木：预览直接渲染真实组件 ─────────────────────────── */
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
    // slots / metaFields 由积木契约单一来源派生，不接受 JSON 里手写的派生字段
    const parsedBlocks = Array.isArray(parsed.blocks) ? normalizeDraftBlocks(parsed.blocks) : [];
    editorDraft.value = {
      ...emptyTemplate(),
      ...parsed,
      // JSON 模式里允许改编码；没写 code 时保留当前草稿值
      code: String(parsed.code || editorDraft.value.code || ''),
      slots: deriveSlots(parsedBlocks),
      metaFields: deriveMetaFields(parsedBlocks),
      defaults: parsed.defaults ?? { tags: [], visibility: 'public', meta: {} },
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
  // 后端 shape `{ blockCode, sortOrder }` → 编辑器 shape `{ code, order }`
  draft.blocks = normalizeDraftBlocks(draft.blocks);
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

/** 草稿积木位 → 后端写入体 `{ blockCode, sortOrder, enabled, config }`；UI 名字不落库 */
function toBlockPayload(entry: VaultTemplateBlock): VaultTemplateBlock {
  const item = entry as unknown as Record<string, unknown>;
  const code = String(item.blockCode || item.code || '').trim();
  const config =
    item.config && typeof item.config === 'object' && !Array.isArray(item.config)
      ? (item.config as Record<string, unknown>)
      : undefined;
  const out: VaultTemplateBlock = {
    blockCode: code,
    code,
    sortOrder: Number(item.sortOrder ?? item.order ?? 0) || 0,
    order: Number(item.sortOrder ?? item.order ?? 0) || 0,
    enabled: item.enabled !== false
  };
  if (config && Object.keys(config).length) out.config = config;
  return out;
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
        `已有内容仍引用旧编码，不会自动迁移。确定继续？`
    );
    if (!ok) return;
  }

  editorSaving.value = true;
  editorError.value = '';
  try {
    const payload = {
      code: nextCode,
      category: draft.category ?? '',
      name: draft.name.trim(),
      description: draft.description?.trim() ?? '',
      tags: draft.tags ?? [],
      version: draft.version || '1.0',
      visibility: draft.visibility,
      aiPrompt: draft.aiPrompt ?? '',
      blocks: (draft.blocks ?? []).map(toBlockPayload),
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
    notice.value = `${res.action === 'updated' ? '已覆盖更新' : '已导入'}模板「${res.template.name}」(${res.template.code})`;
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

async function removeTemplate(tpl: VaultTemplate): Promise<void> {
  if (!window.confirm(`确定删除模板「${tpl.name}」(${tpl.code})？已用它创建的条目不受影响。`)) return;
  busyCode.value = tpl.code;
  error.value = '';
  try {
    await deleteTemplate(tpl.code);
    notice.value = `已删除模板「${tpl.name}」`;
    await reload(true);
  } catch (err) {
    error.value = err instanceof Error ? err.message : '删除模板失败';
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
  blockPreviewBlock,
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
  removeTemplate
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
  // 进页面走缓存（已加载过不重复请求 /blocks）；写操作后由 reloadBlocks(force) 强制刷新
  void blocksStore.load();
});
</script>

<template>
  <ThemeView page="templates" :device="device" :ctx="ctx" scope="inherit" />
</template>

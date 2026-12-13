<script setup lang="ts">
/**
 * 上传 / 新建 —— 业务容器（内容模板槽位 + 动态字段 + 统一上传）
 *
 * [!] 先选一起上传，不留残留。用户在填表阶段不创建条目，点「开始上传」时才：
 *      ① 校验标题 + 必填槽位齐了；
 *      ② `POST /items` 落元数据拿 publicId（携带 kind 与 templateCode）；
 *      ③ 立即串行上传所有已选槽位文件与额外文件。
 *
 * 内容模板来自 `/api/vault/v1/templates`（内置文件 + 模板管理合并，前端不再内置兜底）。
 * 选文件后的联动规则由模板自身的 `slot.onPick` 声明，不再硬编码某一个 kind。
 *
 * @author yijiu2025
 * @since 2026-12-07
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ThemeView } from 'skinsuite/vue';
import { createCollection, createItem, fetchBlocks, fetchCollections, publishItem, uploadItemFile } from '@/api/vault';
import type { VaultBlock, VaultCollection, VaultTemplate, VaultTemplateMetaField } from '@/api/types';
import { isAcceptableRole, ROLES, roleBlock, roleLabel } from '@/constants/vault';
import { useTaxonomyStore } from '@/stores/taxonomy';
import { emptyTemplate, useTemplateStore } from '@/stores/templates';
import { formatBytes } from '@/utils/format';
import {
  BLOCK_META_FIELDS,
  deleteBlockNamespace,
  META_BLOCKS_KEY,
  normalizeMetaShape,
  writeBlockMeta
} from '@/utils/meta-blocks';
import { blockAlive, TEMPLATE_BLOCK_META, TEMPLATE_BLOCK_ORDER } from '@/utils/template-blocks';
import { flattenTree } from '@/utils/tree';
import { useRenderDevice } from '@/views/device/useRenderDevice';
import { createLogger } from 'wb-logkit';
import { buildSandboxBootstrap, EDITOR_MESSAGE_TYPES, parseVaultMessage, randomToken } from '@/utils/block-protocol';
import {
  slotBlockLabel,
  slotUiLabel,
  slotPickerLabel,
  slotEditorClass as slotEditorClassBase,
  parseMetaObject,
  sameFile,
  slotIsMultiple,
  slotTextareaRows,
  slotTextareaPlaceholder
} from '@/utils/item-create-slot';
import type {
  AddableSlotFile,
  BlockGroup,
  CollectionOption,
  CreateViewContext,
  ExtraFileRow,
  SlotFileRow,
  SlotState,
  SpecbarMetric
} from '@/theme/views/new';

const log = createLogger('vault:create');

/** 绑定了 meta 字段的积木编码（用于切模板时清理未启用积木的命名空间） */
const BLOCK_META_FIELDS_KEYS = Object.keys(BLOCK_META_FIELDS);

const router = useRouter();
const route = useRoute();
const device = useRenderDevice();
const taxonomy = useTaxonomyStore();
const templateStore = useTemplateStore();

/* ── 表单基础信息 ─────────────────────────────────────────────────────── */
const title = ref('');
const summary = ref('');
const kind = ref<string>('layout');
const collectionId = ref<number | null>(null);
const tags = ref<string[]>([]);
const visibility = ref<'private' | 'public'>('private');
const metaText = ref('');

/* ── 模式：新建内容 / 新建目录 ─────────────────────────────────────────── */
const mode = ref<'content' | 'directory'>('content');
function setMode(next: 'content' | 'directory'): void {
  mode.value = next;
  error.value = '';
}

const dirName = ref('');
const dirCover = ref('');
const dirDescription = ref('');
const dirSelectedIds = ref<number[]>([]);
const dirBusy = ref(false);
const dirError = ref('');
const dirDone = ref<number | null>(null);

async function createDirectory(): Promise<void> {
  const name = dirName.value.trim();
  if (!name) {
    dirError.value = '先填目录名';
    return;
  }
  const parentId = dirSelectedIds.value.length ? dirSelectedIds.value[dirSelectedIds.value.length - 1] : null;
  dirBusy.value = true;
  dirError.value = '';
  dirDone.value = null;
  try {
    const created = await createCollection({
      name,
      parentId,
      description: dirDescription.value.trim(),
      cover: dirCover.value.trim()
    });
    dirDone.value = created.id;
    dirName.value = '';
    dirCover.value = '';
    dirDescription.value = '';
    await loadCollections();
  } catch (err) {
    dirError.value = err instanceof Error ? err.message : '新建目录失败';
  } finally {
    dirBusy.value = false;
  }
}

/* ── 内容模板与槽位 ───────────────────────────────────────────────────── */
const templatesLoading = ref(false);
/** 模板清单来自服务端 store；前端不再内置兜底模板 */
const frameworkTemplates = computed<VaultTemplate[]>(() => templateStore.templates);
const selectedTemplateCode = ref<string>('');

const framework = computed<VaultTemplate>(() => {
  const list = frameworkTemplates.value;
  return list.find(t => t.code === selectedTemplateCode.value) ?? list[0] ?? emptyTemplate();
});

const metaFields = computed<VaultTemplateMetaField[]>(() => framework.value.metaFields ?? []);
const metaFieldValues = ref<Record<string, unknown>>({});

/**
 * 模板级自定义编辑 UI（editorUi.codeHtml）
 *
 * 积木/模板可单独开发：代码片段在 sandbox iframe 里跑，通过 postMessage 回写槽位文本或 meta。
 * 用一次性 token 校验来源，避免任意窗口往表单里塞值。srcdoc 只在切换模板时重建，不随输入刷新。
 */
const editorToken = randomToken();
const customEditorSrc = ref('');
const customEditorError = ref('');

function rebuildCustomEditor(): void {
  const html = framework.value.editorUi?.codeHtml;
  if (!html) {
    customEditorSrc.value = '';
    customEditorError.value = '';
    return;
  }
  const bootstrap = buildSandboxBootstrap({
    data: {
      slotContents: slotContents.value,
      meta: parseMetaObject(metaText.value)
    },
    token: editorToken,
    blockCode: framework.value.code || 'template',
    blockVersion: 1,
    mode: 'editor'
  });
  customEditorSrc.value = bootstrap + html;
  customEditorError.value = '';
}

function onCustomEditorMessage(event: MessageEvent): void {
  const msg = parseVaultMessage(event.data, editorToken, EDITOR_MESSAGE_TYPES);
  if (!msg) return;
  if (msg.type === 'slot') {
    const key = String(msg.payload.key || '');
    const value = msg.payload.value;
    if (key && typeof value === 'string') patchSlotContent(key, value);
  } else if (msg.type === 'meta') {
    const patch = msg.payload;
    if (patch && typeof patch === 'object' && !Array.isArray(patch)) {
      applyMetaPatch(patch as Record<string, unknown>);
    }
  } else if (msg.type === 'error') {
    customEditorError.value = `积木运行出错：${String(msg.payload.message || '未知错误')}`;
  }
}

/** 记录上一次自动填入的 metaText，以便用户未手动修改时切换模板可自动替换 */
let lastAutoMetaSnapshot = '';

function buildInitialFieldValues(tpl: VaultTemplate, baseMeta: Record<string, unknown>): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const field of tpl.metaFields ?? []) {
    if (baseMeta[field.key] !== undefined) values[field.key] = baseMeta[field.key];
    else if (field.default !== undefined) values[field.key] = field.default;
  }
  return values;
}

function applyTemplateDefaults(tpl: VaultTemplate, forceMeta = false): void {
  // 模板已无「品类」字段：归属由名字 / 集合树链路 / 模板决定，条目 kind 统一兜底
  kind.value = 'component';
  const defTags = tpl.defaults?.tags ?? [];
  if (defTags.length && !tags.value.length) tags.value = [...defTags];
  if (tpl.defaults?.visibility && forceMeta) visibility.value = tpl.defaults.visibility;

  const canAutoSwapMeta = forceMeta || !metaText.value.trim() || metaText.value === lastAutoMetaSnapshot;
  // 模板默认 meta 先归一：积木字段进 blocks，kind/模板字段保持顶层
  const defaultMeta = normalizeMetaShape(tpl.defaults?.meta ?? {});
  // metaFields 是模板字段、不属于积木 UI，默认值补在顶层（即使已有 blocks 也要补）
  for (const field of tpl.metaFields ?? []) {
    if (defaultMeta[field.key] === undefined && field.default !== undefined) defaultMeta[field.key] = field.default;
  }

  if (canAutoSwapMeta) {
    const serialized = serializeMeta(defaultMeta);
    metaText.value = serialized;
    lastAutoMetaSnapshot = serialized;
    metaFieldValues.value = buildInitialFieldValues(tpl, flattenBlockMeta(defaultMeta));
  } else {
    // 用户手改过：不清空他的内容，但把不在新模板编排里的积木命名空间删掉
    const kept = pruneDisabledBlocks(parseMetaObject(metaText.value), tpl);
    metaText.value = serializeMeta(kept);
    metaFieldValues.value = buildInitialFieldValues(tpl, flattenBlockMeta(kept));
  }
}

/**
 * 把 meta.blocks 里的字段摊平成一个 key→value，供 buildInitialFieldValues 用。
 * 顶层字段原样带上；积木字段从命名空间取出（新结构），老扁平字段也已由 normalizeMetaShape 搬进来。
 */
function flattenBlockMeta(meta: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...meta };
  delete out[META_BLOCKS_KEY];
  const blocks = meta[META_BLOCKS_KEY];
  if (blocks && typeof blocks === 'object' && !Array.isArray(blocks)) {
    for (const ns of Object.values(blocks as Record<string, unknown>)) {
      if (ns && typeof ns === 'object' && !Array.isArray(ns)) Object.assign(out, ns);
    }
  }
  return out;
}

/** 删掉模板未启用的积木命名空间（模板 blocks 为空 = 老模板全部启用，不动） */
function pruneDisabledBlocks(meta: Record<string, unknown>, tpl: VaultTemplate): Record<string, unknown> {
  const declared = tpl.blocks?.length ? tpl.blocks : null;
  if (!declared) return meta;
  const enabled = new Set(declared.filter(b => b.enabled !== false).map(b => b.code));
  let next = meta;
  for (const code of BLOCK_META_FIELDS_KEYS) {
    if (!enabled.has(code)) next = deleteBlockNamespace(next, code);
  }
  return next;
}

/**
 * 某个 meta 键归属的积木命名空间（与 meta-blocks.BLOCK_META_FIELDS 同源）。
 * 属于积木 UI 字段的写进 meta.blocks[code]；kind 字段 / 模板 metaFields 归顶层，不动。
 */
function blockOfMetaKey(key: string): string | null {
  // 判据从 BLOCK_META_FIELDS 派生（单一来源），不再手写映射 —— 加字段只改那张表。
  for (const [code, fields] of Object.entries(BLOCK_META_FIELDS)) {
    if ((fields as readonly string[]).includes(key)) return code;
  }
  return null;
}

function updateMetaField(key: string, value: unknown): void {
  const code = blockOfMetaKey(key);
  if (code) {
    // 积木字段：读写都经命名空间，顶层旧键由 writeBlockMeta 清掉
    metaText.value = serializeMeta(writeBlockMeta(parseMetaObject(metaText.value), code, { [key]: value }));
  } else {
    // 模板 metaFields / kind 字段：保持顶层，行为不变
    const current = parseMetaObject(metaText.value);
    if (value === '' || value === undefined) delete current[key];
    else current[key] = value;
    metaText.value = serializeMeta(current);
  }
  metaFieldValues.value = { ...metaFieldValues.value, [key]: value };
}

/** metaText 统一序列化入口（空对象写空串，与历史行为一致） */
function serializeMeta(meta: Record<string, unknown>): string {
  return Object.keys(meta).length ? JSON.stringify(meta, null, 2) : '';
}

function applyMetaPatch(patch: Record<string, unknown>): void {
  const current = parseMetaObject(metaText.value);
  const next = { ...current, ...patch };
  metaText.value = JSON.stringify(next, null, 2);
  metaFieldValues.value = { ...metaFieldValues.value, ...patch };
}

/** 槽位文件不放进响应式数组：File 不该进响应式代理 */
const slotFiles = new Map<string, File>();
/** editor.multiple 的槽位：同 role 可挂多张，按选择顺序上传 */
const slotMultiFiles = new Map<string, File[]>();
/** 文件集合变更计数：版式用它刷新「从其他文件添加」列表（File 本身不进响应式） */
const fileRevision = ref(0);
function bumpFiles(): void {
  fileRevision.value += 1;
}
const slots = ref<SlotState[]>([]);
/** Markdown 槽位原文（slot.key → 文本），与文件槽位分开存 */
const slotContents = ref<Record<string, string>>({});

function patchSlotContent(key: string, text: string): void {
  slotContents.value = { ...slotContents.value, [key]: text };
}

/* ── 按模板 blocks 分组的 6 积木编辑区 ───────────────────────────────── */
/**
 * 积木库存活判定的数据源：库里停用 / 删除的积木，新建编辑区整组消失
 * （库里是唯一开关源，与模板编辑端、详情端同一口径）。加载失败降级放行。
 */
const blockList = ref<VaultBlock[]>([]);
const blockLibReady = ref(false);

function blockUsable(code: string): boolean {
  return blockAlive(code, blockLibReady.value ? blockByCode.value : null);
}

const blockByCode = computed(() => {
  const map = new Map<string, VaultBlock>();
  for (const block of blockList.value) map.set(block.code, block);
  return map;
});

/** 槽位归属哪块积木：优先 slot.block（新模板由积木 Manifest 派生），旧模板走 key/role/ui 启发式 */
function slotBlockCode(slot: SlotState): string {
  if (slot.block) return slot.block;
  const key = slot.key.toLowerCase();
  if (slot.ui === 'spec') return 'layout-structure';
  if (slot.type === 'markdown' || slot.role === 'prompt' || key.includes('prompt')) return 'layout-prompt';
  if (slot.role === 'preview' || slot.ui === 'image' || key.includes('preview') || key.includes('gallery')) {
    return 'layout-overview';
  }
  if (slot.role === 'meta' || key.includes('meta')) return 'layout-meta';
  return 'layout-overview';
}

/** 模板 blocks 编排 → 版式用的积木分组（顺序由模板决定；未声明 blocks 的老模板全部启用） */
const blockGroups = computed<BlockGroup[]>(() => {
  const tpl = framework.value;
  const declared = tpl.blocks?.length ? tpl.blocks : null;
  const byCode = new Map((declared ?? []).map(item => [item.code, item]));
  const allSlots = slots.value;
  const groups: BlockGroup[] = [];
  TEMPLATE_BLOCK_ORDER.forEach((code, idx) => {
    // 积木库停用 / 删除的积木整组消失：不显示、不收集、必填也不再拦
    if (!blockUsable(code)) return;
    const meta = TEMPLATE_BLOCK_META[code];
    const block = byCode.get(code);
    groups.push({
      ...meta,
      enabled: declared ? Boolean(block?.enabled) : true,
      order: block?.order ?? idx + 1,
      slots: allSlots.filter(slot => slotBlockCode(slot) === code)
    });
  });
  // 额外积木：模板从积木库加进来的（非内置布局六块）。有 meta 字段的进「专属字段」区。
  for (const entry of declared ?? []) {
    if ((TEMPLATE_BLOCK_ORDER as string[]).includes(entry.code)) continue;
    if (!blockUsable(entry.code)) continue;
    groups.push({
      code: entry.code,
      name: entry.code,
      short: entry.code,
      desc: '',
      icon: 'puzzle',
      enabled: Boolean(entry.enabled),
      order: entry.order,
      slots: []
    });
  }
  return groups.sort((a, b) => a.order - b.order);
});

/** 规格速览 4 指标：存 meta.specbar；没写过时从 canvas/grid 派生默认值 */
const specbarMetrics = computed<SpecbarMetric[]>(() => {
  const raw = metaFieldValues.value.specbar;
  if (Array.isArray(raw)) {
    return raw.map(item => {
      const obj = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
      return { label: String(obj.label ?? ''), value: String(obj.value ?? '') };
    });
  }
  const meta = metaFieldValues.value;
  const canvas = meta.canvas && typeof meta.canvas === 'object' ? (meta.canvas as Record<string, unknown>) : {};
  const grid = meta.grid && typeof meta.grid === 'object' ? (meta.grid as Record<string, unknown>) : {};
  const themes = Array.isArray(canvas.themes)
    ? canvas.themes.map(item => String(item)).join(' / ')
    : String(canvas.themes ?? '');
  return [
    { label: '画布比例', value: String(canvas.ratio ?? '') },
    { label: '栅格轨道', value: String(grid.columns ?? '') },
    { label: '断点', value: String(canvas.breakpoint ?? '') },
    { label: '主题', value: themes }
  ];
});

function updateSpecbarMetric(index: number, patch: Partial<SpecbarMetric>): void {
  const next = specbarMetrics.value.map((item, i) => (i === index ? { ...item, ...patch } : item));
  updateMetaField('specbar', next);
}

const promptText = computed(() => String(metaFieldValues.value.prompt ?? ''));
function updatePromptText(text: string): void {
  updateMetaField('prompt', text);
}

function rebuildSlots(): void {
  slots.value = framework.value.slots.map(slot => {
    const multi = slotMultiFiles.get(slot.key) ?? [];
    const single = slotFiles.get(slot.key);
    const file = multi[0] ?? single;
    const size = multi.length ? multi.reduce((sum, f) => sum + f.size, 0) : (single?.size ?? 0);
    return {
      ...slot,
      fileName: multi.length ? multi.map(f => f.name).join('、') : (single?.name ?? ''),
      sizeText: file ? formatBytes(size) : '',
      status: file ? ('ready' as const) : ('empty' as const),
      progress: 0,
      error: ''
    };
  });
}

function patchSlot(key: string, patch: Partial<Pick<SlotState, 'status' | 'progress' | 'error'>>): void {
  slots.value = slots.value.map(slot => (slot.key === key ? { ...slot, ...patch } : slot));
}

function selectFramework(code: string): void {
  const next = frameworkTemplates.value.find(t => t.code === code);
  if (!next) return;
  const changed = selectedTemplateCode.value !== next.code;
  selectedTemplateCode.value = next.code;
  if (changed) {
    slotFiles.clear();
    slotMultiFiles.clear();
    slotContents.value = {};
    bumpFiles();
  }
  applyTemplateDefaults(next, false);
  rebuildSlots();
  rebuildCustomEditor();
  error.value = '';
}

function pickSlotFile(slotKey: string, file: File): void {
  const slot = framework.value.slots.find(item => item.key === slotKey);
  if (!slot) return;
  if (slot.editor?.multiple) {
    const list = slotMultiFiles.get(slotKey) ?? [];
    if (list.some(item => sameFile(item, file))) return;
    slotMultiFiles.set(slotKey, [...list, file]);
  } else {
    slotFiles.set(slotKey, file);
  }
  rebuildSlots();
  bumpFiles();

  const ext = file.name.includes('.') ? file.name.slice(file.name.lastIndexOf('.') + 1).toLowerCase() : '';
  for (const rule of slot.onPick ?? []) {
    if (ext && rule.whenExt.includes(ext)) {
      applyMetaPatch(rule.setMeta);
    }
  }
}

function clearSlotFile(slotKey: string): void {
  slotMultiFiles.delete(slotKey);
  slotFiles.delete(slotKey);
  rebuildSlots();
  bumpFiles();
}

/** 同 role 多文件槽的逐项视图：版式用它画可删除的文件条目 */
function slotFileRows(slot: SlotState): SlotFileRow[] {
  const list = slot.editor?.multiple
    ? (slotMultiFiles.get(slot.key) ?? [])
    : (() => {
        const file = slotFiles.get(slot.key);
        return file ? [file] : [];
      })();
  return list.map((file, index) => ({ index, name: file.name, sizeText: formatBytes(file.size) }));
}

/** 删除多文件槽里的第 index 个；单文件槽按 key 清空 */
function removeSlotFileAt(slotKey: string, index: number): void {
  const slot = framework.value.slots.find(item => item.key === slotKey);
  if (!slot) return;
  if (slot.editor?.multiple) {
    const list = slotMultiFiles.get(slotKey) ?? [];
    if (index < 0 || index >= list.length) return;
    slotMultiFiles.set(
      slotKey,
      list.filter((_, i) => i !== index)
    );
  } else {
    slotFiles.delete(slotKey);
  }
  rebuildSlots();
  bumpFiles();
}

/** 可从「其它槽位 / 自由上传」加入目标槽位的文件（多文件槽才用得上） */
function addableFiles(excludeSlotKey: string): AddableSlotFile[] {
  const out: AddableSlotFile[] = [];
  for (const slot of slots.value) {
    if (slot.key === excludeSlotKey || slot.type === 'markdown' || slot.role === 'meta') continue;
    const list = slotMultiFiles.get(slot.key) ?? [];
    const single = slotFiles.get(slot.key);
    const files = list.length ? list : single ? [single] : [];
    files.forEach((file, index) =>
      out.push({
        id: `slot:${slot.key}:${index}`,
        source: 'slot',
        sourceKey: slot.key,
        index,
        label: slot.label || slot.key,
        name: file.name,
        sizeText: formatBytes(file.size)
      })
    );
  }
  for (const row of extraFiles.value) {
    const file = extraFileBlobs.get(row.id);
    if (!file) continue;
    out.push({
      id: `extra:${row.id}`,
      source: 'extra',
      sourceKey: String(row.id),
      index: 0,
      label: `其他文件 · ${row.role}`,
      name: file.name,
      sizeText: row.sizeText
    });
  }
  return out;
}

/** 把已选的别处文件加入目标多文件槽（不移动原槽位，便于一图多用） */
function addExistingFileToSlot(slotKey: string, source: 'slot' | 'extra', sourceKey: string, index: number): boolean {
  const slot = framework.value.slots.find(item => item.key === slotKey);
  if (!slot || !slot.editor?.multiple) return false;
  let file: File | undefined;
  if (source === 'slot') file = (slotMultiFiles.get(sourceKey) ?? [])[index];
  else file = extraFileBlobs.get(Number(sourceKey));
  if (!file) return false;
  const list = slotMultiFiles.get(slotKey) ?? [];
  if (list.some(item => sameFile(item, file!))) return false;
  slotMultiFiles.set(slotKey, [...list, file]);
  rebuildSlots();
  bumpFiles();
  return true;
}

/* ── 其他文件：模板槽位之外的自由上传 ─────────────────────────────────── */
const extraFileBlobs = new Map<number, File>();
const extraFiles = ref<ExtraFileRow[]>([]);
let extraSeq = 0;

const extraRoles: ReadonlyArray<{ value: string; label: string }> = ROLES.map(role => ({
  value: role,
  label: roleLabel(role)
}));

function addExtraFile(file: File, role: string): void {
  if (!file || !isAcceptableRole(role)) return;
  const id = ++extraSeq;
  extraFileBlobs.set(id, file);
  extraFiles.value = [
    ...extraFiles.value,
    { id, fileName: file.name, sizeText: formatBytes(file.size), role, status: 'ready', progress: 0, error: '' }
  ];
  bumpFiles();
}

function removeExtraFile(id: number): void {
  extraFileBlobs.delete(id);
  extraFiles.value = extraFiles.value.filter(row => row.id !== id);
  bumpFiles();
}

function patchExtra(id: number, patch: Partial<Pick<ExtraFileRow, 'status' | 'progress' | 'error'>>): void {
  extraFiles.value = extraFiles.value.map(row => (row.id === id ? { ...row, ...patch } : row));
}

/* ── 提交状态与派生 ───────────────────────────────────────────────────── */
const busy = ref(false);
const error = ref('');

type Stage = 'idle' | 'creating' | 'uploading' | 'done';
const stage = ref<Stage>('idle');
const publicId = ref<string | null>(null);

const collections = ref<VaultCollection[]>([]);
const collectionError = ref('');

const collectionOptions = computed<CollectionOption[]>(() =>
  flattenTree(collections.value).map(({ node, depth }) => ({ id: node.id, name: node.name, depth }))
);

const missingSlots = computed<string[]>(() => {
  // 死积木（库里停用 / 删除）的槽位整组不显示，必填也不该拦提交
  const visibleKeys = new Set(blockGroups.value.flatMap(group => group.slots.map(slot => slot.key)));
  return slots.value
    .filter(slot => {
      if (!visibleKeys.has(slot.key)) return false;
      if (slot.type === 'markdown') return slot.required && !(slotContents.value[slot.key] || '').trim();
      return slot.required && slot.status === 'empty';
    })
    .map(slot => slot.label);
});

const warnings = computed<string[]>(() => {
  const list: string[] = [];
  if (!summary.value.trim()) {
    list.push('还没写「一句话介绍」：AI 检索主要靠它判断要不要用这个条目');
  }
  if (metaText.value.trim()) {
    try {
      JSON.parse(metaText.value);
    } catch (err) {
      log.warn('专属字段 JSON 解析失败，提交时拦下', { err });
      list.push('专属字段不是合法 JSON，提交时会被拦下');
    }
  }
  return list;
});

const canSubmit = computed(() => {
  if (busy.value) return false;
  if (!title.value.trim()) return false;
  if (missingSlots.value.length) return false;
  if (metaText.value.trim()) {
    try {
      JSON.parse(metaText.value);
    } catch (err) {
      log.warn('meta JSON 解析失败，校验不通过', { err });
      return false;
    }
  }
  return true;
});

const fileSlotCount = computed(() => {
  // 死积木的槽位不显示也不上传，进度分母只算可见组里的文件槽
  const visibleKeys = new Set(blockGroups.value.flatMap(group => group.slots.map(slot => slot.key)));
  return (
    slots.value.filter(slot => visibleKeys.has(slot.key) && slot.role !== 'meta' && slot.type !== 'markdown').length +
    extraFiles.value.length
  );
});

const phase = computed(() => {
  if (stage.value === 'creating') return '正在创建元数据…';
  if (stage.value === 'uploading') {
    const finished =
      slots.value.filter(
        slot => slot.role !== 'meta' && slot.type !== 'markdown' && (slot.status === 'done' || slot.status === 'error')
      ).length + extraFiles.value.filter(row => row.status === 'done' || row.status === 'error').length;
    return `上传文件 ${Math.min(finished + 1, fileSlotCount.value)}/${fileSlotCount.value}`;
  }
  if (stage.value === 'done') return '已完成';
  return '待上传';
});

const overallPercent = computed(() => {
  if (stage.value === 'done') return 100;
  if (!fileSlotCount.value) return 0;
  const fileSlots = slots.value.filter(slot => slot.role !== 'meta' && slot.type !== 'markdown');
  const slotSum = fileSlots.reduce((acc, slot) => acc + (slot.status === 'done' ? 100 : Math.max(0, slot.progress)), 0);
  const extraSum = extraFiles.value.reduce(
    (acc, row) => acc + (row.status === 'done' ? 100 : Math.max(0, row.progress)),
    0
  );
  return Math.round((slotSum + extraSum) / (fileSlots.length + extraFiles.value.length));
});

/* ── 动作 ─────────────────────────────────────────────────────────────── */
function addTag(tag: string): void {
  const value = tag.trim().replace(/^#/, '');
  if (!value || tags.value.includes(value)) return;
  tags.value = [...tags.value, value];
}

function removeTag(tag: string): void {
  tags.value = tags.value.filter(item => item !== tag);
}

function currentKindPrompt(): string {
  const tpl = framework.value;
  const kindMeta = taxonomy.kind(kind.value);
  const basePrompt = tpl.aiPrompt?.trim() || kindMeta?.aiPrompt || '';
  const skeleton = Object.keys(tpl.defaults?.meta ?? {}).length
    ? JSON.stringify(tpl.defaults?.meta, null, 2)
    : kindMeta?.metaTemplate || '{}';
  return basePrompt ? `${basePrompt}\n\n【专属字段 meta 模板（直接粘贴可用）】\n${skeleton}` : '';
}

const kindPromptText = computed(() => currentKindPrompt());
const kindPromptCopied = ref(false);

async function copyKindPrompt(): Promise<void> {
  const text = currentKindPrompt();
  if (!text) return;
  let ok = false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      ok = true;
    }
  } catch (err) {
    log.warn('剪贴板写入失败，保留原行为', { err });
    // 兼容无剪贴板权限环境
  }
  if (!ok) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      ok = document.execCommand('copy');
      ta.remove();
    } catch (err) {
      log.warn('复制 AI 提示词失败', err);
    }
  }
  if (ok) {
    kindPromptCopied.value = true;
    window.setTimeout(() => {
      kindPromptCopied.value = false;
    }, 1800);
  }
}

function fillMetaTemplate(): void {
  if (metaText.value.trim()) return;
  applyTemplateDefaults(framework.value, true);
}

function goTemplates(): void {
  void router.push({ name: 'templates' });
}

async function submit(): Promise<void> {
  if (!canSubmit.value) {
    error.value = missingSlots.value.length
      ? `还缺必填内容：${missingSlots.value.join('、')}`
      : title.value.trim()
        ? '请先处理上面的提醒'
        : '还没填标题';
    return;
  }
  error.value = '';
  busy.value = true;

  stage.value = 'creating';
  try {
    const meta = metaText.value.trim() ? normalizeMetaShape(JSON.parse(metaText.value) as Record<string, unknown>) : {};
    if (!meta.templateCode) meta.templateCode = framework.value.code;
    publicId.value = await createItem({
      kind: kind.value,
      templateCode: framework.value.code,
      title: title.value.trim(),
      summary: summary.value.trim(),
      collectionId: collectionId.value,
      tags: tags.value,
      meta,
      slotContents: { ...slotContents.value },
      visibility: 'private'
    });
  } catch (err) {
    error.value = err instanceof Error ? err.message : '创建条目失败';
    stage.value = 'idle';
    busy.value = false;
    return;
  }

  stage.value = 'uploading';
  const targetId = publicId.value;
  for (const slot of slots.value) {
    if (slot.role === 'meta' || slot.type === 'markdown') continue;
    const files = slotMultiFiles.get(slot.key) ?? [];
    const candidates = files.length ? files : [slotFiles.get(slot.key)].filter((f): f is File => Boolean(f));
    if (!candidates.length) continue;
    for (let i = 0; i < candidates.length; i += 1) {
      patchSlot(slot.key, { status: 'uploading', progress: 0, error: '' });
      try {
        await uploadItemFile(targetId, slot.role, candidates[i], percent => patchSlot(slot.key, { progress: percent }));
        patchSlot(slot.key, { status: 'done', progress: 100, error: '' });
      } catch (err) {
        const message = err instanceof Error ? err.message : '上传失败';
        patchSlot(slot.key, { status: 'error', progress: 0, error: message });
        log.warn('文件上传失败', { slot: slot.key, role: slot.role, message });
        break;
      }
    }
  }

  const extraRows = [...extraFiles.value];
  for (const row of extraRows) {
    const file = extraFileBlobs.get(row.id);
    if (!file) continue;
    patchExtra(row.id, { status: 'uploading', progress: 0, error: '' });
    try {
      await uploadItemFile(targetId, row.role, file, percent => patchExtra(row.id, { progress: percent }));
      patchExtra(row.id, { status: 'done', progress: 100, error: '' });
    } catch (err) {
      const message = err instanceof Error ? err.message : '上传失败';
      patchExtra(row.id, { status: 'error', progress: 0, error: message });
      log.warn('其他文件上传失败', { role: row.role, message });
    }
  }

  const failed = slots.value.filter(slot => slot.status === 'error');
  const extraFailed = extraFiles.value.filter(row => row.status === 'error');
  if (failed.length || extraFailed.length) {
    error.value = `${failed.length + extraFailed.length} 个文件没传成功 —— 条目已建好，可重试或到详情页补传`;
    stage.value = 'idle';
    busy.value = false;
    return;
  }

  if (visibility.value === 'public' && publicId.value) {
    try {
      await publishItem(publicId.value);
    } catch (err) {
      error.value = err instanceof Error ? err.message : '发布失败（文件已上传，可到详情页重试发布）';
    }
  }

  stage.value = 'done';
  busy.value = false;
}

async function retryFailed(): Promise<void> {
  if (!publicId.value || busy.value) return;
  const failed = slots.value.filter(slot => slot.status === 'error');
  const extraFailed = extraFiles.value.filter(row => row.status === 'error');
  if (!failed.length && !extraFailed.length) return;
  busy.value = true;
  stage.value = 'uploading';
  for (const slot of failed) {
    const files = slotMultiFiles.get(slot.key) ?? [];
    const candidates = files.length ? files : [slotFiles.get(slot.key)].filter((f): f is File => Boolean(f));
    for (const file of candidates) {
      patchSlot(slot.key, { status: 'uploading', progress: 0, error: '' });
      try {
        await uploadItemFile(publicId.value, slot.role, file, percent => patchSlot(slot.key, { progress: percent }));
        patchSlot(slot.key, { status: 'done', progress: 100, error: '' });
      } catch (err) {
        patchSlot(slot.key, {
          status: 'error',
          error: err instanceof Error ? err.message : '上传失败'
        });
        break;
      }
    }
  }
  for (const row of extraFailed) {
    const file = extraFileBlobs.get(row.id);
    if (!file) continue;
    patchExtra(row.id, { status: 'uploading', progress: 0, error: '' });
    try {
      await uploadItemFile(publicId.value, row.role, file, percent => patchExtra(row.id, { progress: percent }));
      patchExtra(row.id, { status: 'done', progress: 100, error: '' });
    } catch (err) {
      patchExtra(row.id, {
        status: 'error',
        error: err instanceof Error ? err.message : '上传失败'
      });
    }
  }
  const stillFailed =
    slots.value.some(slot => slot.status === 'error') || extraFiles.value.some(row => row.status === 'error');
  stage.value = stillFailed ? 'idle' : 'done';
  busy.value = false;
}

function resetForm(): void {
  title.value = '';
  summary.value = '';
  collectionId.value = null;
  tags.value = [];
  metaText.value = '';
  lastAutoMetaSnapshot = '';
  slotFiles.clear();
  slotMultiFiles.clear();
  slotContents.value = {};
  applyTemplateDefaults(framework.value, true);
  rebuildSlots();
  rebuildCustomEditor();
  extraFileBlobs.clear();
  extraFiles.value = [];
  bumpFiles();
  publicId.value = null;
  stage.value = 'idle';
  error.value = '';
}

function openItem(): void {
  if (!publicId.value) return;
  void router.push({ name: 'item', params: { publicId: publicId.value } });
}

const ctx: CreateViewContext = {
  mode,
  setMode,
  dirName,
  dirCover,
  dirDescription,
  dirSelectedIds,
  dirBusy,
  dirError,
  dirDone,
  createDirectory,
  collectionOptions,
  collectionError,
  templatesLoading,
  frameworkTemplates,
  selectedTemplateCode,
  framework,
  slots,
  slotContents,
  patchSlotContent,
  slotBlockLabel,
  slotUiLabel,
  slotPickerLabel,
  slotEditorClass: (slot: SlotState) => slotEditorClassBase(slot, framework.value.editorUi?.layout),
  slotIsMultiple,
  slotTextareaRows,
  slotTextareaPlaceholder,
  customEditorSrc,
  customEditorError,
  selectFramework,
  pickSlotFile,
  clearSlotFile,
  slotFileRows,
  removeSlotFileAt,
  addableFiles,
  addExistingFileToSlot,
  fileRevision,
  missingSlots,
  goTemplates,
  blockUsable,
  blockGroups,
  specbarMetrics,
  updateSpecbarMetric,
  promptText,
  updatePromptText,
  metaFields,
  metaFieldValues,
  updateMetaField,
  extraFiles,
  extraRoles,
  addExtraFile,
  removeExtraFile,
  title,
  summary,
  kind,
  collectionId,
  tags,
  visibility,
  metaText,
  busy,
  error,
  phase,
  publicId,
  overallPercent,
  canSubmit,
  warnings,
  addTag,
  removeTag,
  copyKindPrompt,
  kindPromptCopied,
  kindPromptText,
  fillMetaTemplate,
  retryFailed,
  submit,
  resetForm,
  openItem
};

async function loadCollections(): Promise<void> {
  try {
    collections.value = await fetchCollections();
  } catch (err) {
    collectionError.value = '集合没读到，暂时只能传成「未归类」';
    log.warn('集合树加载失败（下拉为空，不影响上传）', err);
  }
}

async function loadTemplates(presetCode?: string): Promise<void> {
  templatesLoading.value = true;
  try {
    await templateStore.load();
  } finally {
    templatesLoading.value = false;
  }

  const list = frameworkTemplates.value;
  const target = (presetCode && list.find(t => t.code === presetCode)) || list[0];
  if (target) {
    selectedTemplateCode.value = target.code;
    applyTemplateDefaults(target, true);
    rebuildSlots();
    rebuildCustomEditor();
  }
}

onMounted(async () => {
  const raw = Array.isArray(route.query.collection) ? route.query.collection[0] : route.query.collection;
  const preset = Number(raw);
  if (Number.isInteger(preset) && preset > 0) collectionId.value = preset;

  const modeRaw = Array.isArray(route.query.mode) ? route.query.mode[0] : route.query.mode;
  if (modeRaw === 'directory') mode.value = 'directory';

  const tplRaw = Array.isArray(route.query.template) ? route.query.template[0] : route.query.template;
  applyTemplateDefaults(framework.value, true);
  rebuildSlots();
  rebuildCustomEditor();
  window.addEventListener('message', onCustomEditorMessage);

  await Promise.all([
    taxonomy.load(),
    loadCollections(),
    loadTemplates(typeof tplRaw === 'string' ? tplRaw : undefined),
    // 积木库：决定哪些积木编辑区可见；失败降级放行，不阻塞新建
    fetchBlocks(true)
      .then(res => {
        blockList.value = res.blocks ?? [];
        blockLibReady.value = true;
      })
      .catch(err => {
        log.warn('积木库加载失败，新建页按全部积木可见降级', err);
      })
  ]);
});

onBeforeUnmount(() => {
  window.removeEventListener('message', onCustomEditorMessage);
});
</script>

<template>
  <ThemeView page="new" :device="device" :ctx="ctx" scope="inherit" />
</template>

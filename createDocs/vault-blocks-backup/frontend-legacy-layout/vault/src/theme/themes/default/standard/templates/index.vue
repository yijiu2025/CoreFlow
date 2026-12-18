<script setup lang="ts">
/**
 * 模板管理 · 版式（桌面 + 窄屏自适应）
 *
 * 复用珍珠玻璃全套视觉变量：顶部说明卡 + 筛选操作条 + 模板卡片网格 + 可视化/单文件 JSON 双模弹窗。
 * 所有数据与请求均来自 `ctx`，本文件只管 UI 渲染与表单交互辅助。
 *
 * @author yijiu2025
 * @since 2026-12-11
 */
import { computed, ref, defineAsyncComponent } from 'vue';
import BlockIcon from '@/components/BlockIcon.vue';
import { getBlockComponent } from '@/blocks';
import TemplateCard from './TemplateCard.vue';
import { useDialogChrome, onMaskClick, onMaskPointerDown } from '@/utils/useTemplateDialogs';
import BlockLibrary from './BlockLibrary.vue';
import type { TemplatesViewContext } from '@/theme/views/templates';
import type {
  VaultBlock,
  VaultFieldSchema,
  VaultTemplate,
  VaultTemplateBlock,
  VaultTemplateMetaField,
  VaultTemplateSlot
} from '@/api/types';
import {
  templateBlockDesc,
  templateBlockIcon,
  templateBlockName,
  coverFlowStyleOf,
  COVER_FLOW_STYLES
} from '@/utils/template-blocks';
import { createLogger } from 'wb-logkit';
import {
  sourceBadge,
  uiLabel,
  hasHtmlRule,
  toggleHtmlRule,
  parseJsonObject,
  blockSourceBadge
} from '@/utils/template-display-utils';

const log = createLogger('vault:theme-themes-default-standard-templates-index-vue');

const props = defineProps<{ ctx: TemplatesViewContext }>();

const {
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
  markdownBlock,
  customBlock,
  roleGroups,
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
} = props.ctx;

const importInput = ref<HTMLInputElement | null>(null);
const allowOverwrite = ref(true);

/* ── 工作台视图切换：模板 / 积木（同页 Tab，不再上下堆两块） ────────── */
type WorkbenchTab = 'templates' | 'blocks';
const workbenchTab = ref<WorkbenchTab>('templates');

/** 顶部统计：模板数、积木数、绑定关系数 */
const statTemplates = computed(() => total.value || templates.value.length);
const statBlocks = computed(() => allBlocks.value.length);
const statBindings = computed(() =>
  templates.value.reduce((sum, tpl) => sum + (tpl.blocks?.length ?? 0), 0)
);

/** 积木启用率：分母取全库（含停用），不随「显示已停用」筛选变化 */
const blockEnabledCount = computed(() => allBlocks.value.filter(b => b.enabled !== false).length);
/** 积木来源构成（积木视图页头数据）：内置 / 自定义 */
const builtinBlockCount = computed(() => allBlocks.value.filter(b => b.source === 'builtin').length);
const customBlockCount = computed(() => allBlocks.value.filter(b => b.source === 'custom').length);

/** 工具条「显示已停用」（积木视图）：显式写回 Ref，避免 v-model 在解构引用上歧义 */
function onToggleDisabledBlocks(event: Event): void {
  showDisabledBlocks.value = (event.target as HTMLInputElement).checked;
}

/** 工具条刷新：按当前视图刷新对应数据，并驱动图标旋转 */
const blocksRefreshing = ref(false);
const activeRefreshing = computed(() =>
  workbenchTab.value === 'templates' ? loading.value : blocksRefreshing.value
);
async function refreshActive(): Promise<void> {
  if (workbenchTab.value === 'templates') {
    await reload();
    return;
  }
  blocksRefreshing.value = true;
  try {
    await reloadBlocks();
  } finally {
    blocksRefreshing.value = false;
  }
}

function triggerImport(): void {
  importInput.value?.click();
}

async function onImportFile(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  const text = await file.text();
  await importFromJsonText(text, allowOverwrite.value);
}

/* ── 可视化编辑辅助 ──────────────────────────────────────────────────── */
const defaultsTagsText = computed({
  get: () => (editorDraft.value.defaults?.tags ?? []).join(', '),
  set: (val: string) => {
    const tags = val
      .split(/[,，]/)
      .map(s => s.trim())
      .filter(Boolean);
    editorDraft.value.defaults = { ...(editorDraft.value.defaults ?? {}), tags };
  }
});

const defaultsMetaText = computed({
  get: () => JSON.stringify(editorDraft.value.defaults?.meta ?? {}, null, 2),
  set: (val: string) => {
    try {
      const parsed = val.trim() ? (JSON.parse(val) as Record<string, unknown>) : {};
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        editorDraft.value.defaults = { ...(editorDraft.value.defaults ?? {}), meta: parsed };
      }
    } catch (err) {
      log.warn('默认 meta JSON 解析失败（录入中），保留输入态', { err });
      // 保留输入过程态，切换到 JSON tab 或保存时统一提示
    }
  }
});

/* ── 模板编辑：固定封面之外的积木编排（可增删、拖拽排序） ──────────── */
/** 当前草稿的积木编排；新建/编辑/详情三端都按这里的开关与顺序驱动 */
const editorBlocks = computed(() => editorDraft.value.blocks ?? []);

/** 积木库（全部已装/内置积木）按编码索引，供编排行显示真实名字与说明 */
const blockByCode = computed(() => {
  const map = new Map<string, VaultBlock>();
  for (const block of blocks.value) map.set(block.code, block);
  return map;
});

/** 从积木库里挑一块加进编排（已有的不重复加） */
function addTemplateBlock(code: string): void {
  const clean = String(code || '').trim();
  if (!clean) return;
  if (editorBlocks.value.some(item => item.code === clean)) return;
  const target = allBlocks.value.find(block => block.code === clean);
  // 候选列表已禁用不可用项；这里再做一次防御，避免停用/已卸载积木被写入编排
  if (!target || target.enabled === false) return;
  if (target.source === 'builtin' && target.installed === false) return;
  const next = { code: clean, enabled: true, order: editorBlocks.value.length + 1 } as unknown as VaultTemplateBlock;
  const list = [...editorBlocks.value, next];
  editorDraft.value.blocks = list.map((item, i) => ({ ...item, order: i + 1 }));
}

/** 移除一块积木（只影响本模板的编排，不动积木库） */
function removeTemplateBlock(idx: number): void {
  const list = [...editorBlocks.value];
  if (idx < 0 || idx >= list.length) return;
  list.splice(idx, 1);
  editorDraft.value.blocks = list.map((item, i) => ({ ...item, order: i + 1 }));
}

/* ── 每块积木行内不再展示槽位：槽位 schema 归积木开发时决定（Manifest editor.fields）。
 *    模板作者只装积木、排顺序；保存时后端按积木 schema 自动生成 slots[]。 */

/** 封面流样式（概况积木 config.flow）：与详情页 / 模板预览同一闭集（COVER_FLOW_STYLES） */
const COVER_FLOW_OPTIONS: Array<{ value: string; label: string }> = COVER_FLOW_STYLES.map(value => ({
  value,
  label:
    value === 'coverflow'
      ? '封面流（居中压邻座）'
      : value === 'grid'
        ? '网格平铺'
        : value === 'row'
          ? '横向滑动'
          : '层叠轮播'
}));

function overviewBlockEntry(): {
  code: string;
  enabled: boolean;
  order: number;
  config?: Record<string, unknown>;
} | null {
  return editorBlocks.value.find(item => item.code === 'layout-overview') ?? null;
}

const coverFlowStyle = computed(() => coverFlowStyleOf(overviewBlockEntry()?.config));

function setCoverFlowStyle(value: string): void {
  const idx = editorBlocks.value.findIndex(item => item.code === 'layout-overview');
  if (idx < 0) return;
  const list = [...editorBlocks.value];
  const target = list[idx];
  list[idx] = { ...target, config: { ...(target.config ?? {}), flow: value } };
  editorDraft.value.blocks = list;
}

const blockDragFrom = ref<number | null>(null);
const blockDragOver = ref<number | null>(null);

/** 编排行显示名：积木库里的自定义积木用它自己的名字，布局六块走共享元数据 */
function rowBlockName(code: string): string {
  return blockByCode.value.get(code)?.name ?? templateBlockName(code);
}
function rowBlockDesc(code: string): string {
  return blockByCode.value.get(code)?.description ?? templateBlockDesc(code);
}
function rowBlockIcon(code: string): string {
  return templateBlockIcon(code);
}

/**
 * 积木候选：取全库 `allBlocks`，把停用 / 已卸载 / 已加入都列出来并明确标注，
 * 只有可用状态能选（其余 `disabled`，按钮也禁用），避免保存时才被后端拒绝。
 * 这里不再受「显示已停用」筛选影响 —— 候选列表始终给出完整状态，但禁止选择不可用项。
 */
const addableBlocks = computed(() => {
  const used = new Set(editorBlocks.value.map(item => String(item.code || item.blockCode || '')));
  return (allBlocks.value ?? []).map(block => {
    const uninstalled = block.source === 'builtin' && block.installed === false;
    const disabled = block.enabled === false;
    const state = uninstalled ? 'uninstalled' : disabled ? 'disabled' : used.has(block.code) ? 'used' : 'available';
    return { ...block, used: used.has(block.code), state };
  });
});

const blockAddPick = ref('');
const pickedAddable = computed(() => addableBlocks.value.find(block => block.code === blockAddPick.value) ?? null);

/* ── 积木设置弹窗：板块级开关从这里进，不占模板编辑正文 ────────────── */
const blockSettingsOpen = ref(false);
const blockSettingsCode = ref('');
const settingsBlockName = computed(() => rowBlockName(blockSettingsCode.value));
const settingsFlow = computed(() => blockSettingsCode.value === 'layout-overview');

function openBlockSettings(code: string): void {
  blockSettingsCode.value = code;
  blockSettingsOpen.value = true;
}
function closeBlockSettings(): void {
  blockSettingsOpen.value = false;
}

function confirmAddBlock(): void {
  addTemplateBlock(blockAddPick.value);
  blockAddPick.value = '';
}

function moveTemplateBlock(idx: number, dir: number): void {
  const list = [...editorBlocks.value];
  const to = idx + dir;
  if (to < 0 || to >= list.length) return;
  [list[idx], list[to]] = [list[to], list[idx]];
  editorDraft.value.blocks = list.map((item, i) => ({ ...item, order: i + 1 }));
}

function onBlockDragStart(idx: number, event: DragEvent): void {
  blockDragFrom.value = idx;
  event.dataTransfer?.setData('text/plain', String(idx));
  if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
}

function onBlockDragOver(idx: number, event: DragEvent): void {
  event.preventDefault();
  blockDragOver.value = idx;
}

function onBlockDrop(idx: number): void {
  const from = blockDragFrom.value;
  if (from === null || from === idx) {
    blockDragFrom.value = null;
    blockDragOver.value = null;
    return;
  }
  const list = [...editorBlocks.value];
  const [moved] = list.splice(from, 1);
  list.splice(idx, 0, moved);
  editorDraft.value.blocks = list.map((item, i) => ({ ...item, order: i + 1 }));
  blockDragFrom.value = null;
  blockDragOver.value = null;
}

function onBlockDragEnd(): void {
  blockDragFrom.value = null;
  blockDragOver.value = null;
}

/* ── 模板编辑：固定封面 + 积木编排（含行内槽位配置） ────────────────── */

/** 封面槽（固定必需，不可删除 / 不参与排序） */
const coverSlot = computed(() => editorDraft.value.slots.find(s => s.key === 'cover') ?? null);

/**
 * 内置模板历史数据只有 role（如 preview / source），没有 block 字段。
 * 积木下拉的 option value 用的是 block.code（如 image-preview），
 * 不反查就会选中一个不存在的 option → 下拉显示空白。
 */
const ROLE_TO_BLOCK: Record<string, string> = {
  cover: 'image-preview',
  preview: 'image-preview',
  source: 'code-snippet',
  video: 'video',
  audio: 'audio',
  model: 'model3d',
  doc: 'document',
  meta: 'document',
  attachment: 'any-file'
};

/* 添加槽位：不再暴露给模板作者 —— 保存时按积木 Manifest 的 editor.fields 自动派生 */

/** 展示控件中文名（积木的选项与已存槽位都用它） */

function findBlock(value: string) {
  if (value === 'markdown') return markdownBlock;
  if (value === '__custom__') return customBlock;
  if (value === 'meta') {
    return {
      value: 'meta',
      label: '专属字段提示',
      hint: '引导在下方专属字段里填写',
      accept: '',
      ui: 'document',
      group: 'doc'
    };
  }
  for (const group of roleGroups) {
    const block = group.blocks.find(b => b.value === value);
    if (block) return block;
  }
  return null;
}

function blockById(code: string): VaultBlock | undefined {
  return blocks.value.find(b => b.code === code);
}

/** 在模板编辑弹窗里预览某块已编排积木的渲染效果（复用积木库的真实组件预览） */
function previewTemplateBlock(code: string): void {
  const block = blockById(code);
  if (block) openBlockPreview(block, 'display');
}

/** 当前槽位选的是哪块积木（优先 block 字段，兼容旧 role 数据） */
function slotBlockValue(slot: VaultTemplateSlot): string {
  if (slot.block && blockById(slot.block)) return slot.block;
  if (slot.type === 'markdown') return 'markdown';
  // 旧模板只有 role：反查到内置积木编码，下拉才能对上 option.value
  const mapped = ROLE_TO_BLOCK[slot.role];
  if (mapped && blockById(mapped)) return mapped;
  if (blockById(slot.role)) return slot.role;
  return findBlock(slot.role) ? slot.role : '__custom__';
}

/** 槽位卡只读展示：当前用的是哪块积木（配置请到「积木库」编辑） */
function slotBlockLabel(slot: VaultTemplateSlot): string {
  const value = slotBlockValue(slot);
  if (value === 'markdown') return markdownBlock.label;
  if (value === '__custom__') return slot.role || '自定义';
  return blockById(value)?.name ?? findBlock(value)?.label ?? value;
}

/**
 * 纯展示积木（如 file-block）没有任何数据契约：组件只读取条目文件列表并渲染，
 * role 由上传方写入、不由本积木定义。所以它不显示契约配置区。
 * 只有带结构化字段的积木（fieldSchema 非空）才展示自己的契约配置。
 */
const blockHasContract = computed(() => {
  const d = blockDraft.value;
  return Array.isArray(d?.fieldSchema) && d.fieldSchema.length > 0;
});

/** 弹窗副标题：纯展示积木无契约可配，据实说明 */
const blockEditorHint = computed(() =>
  blockHasContract.value
    ? 'UI 由前端组件包提供，这里配置该积木的数据契约'
    : 'UI 与展示逻辑均由前端组件包提供，纯展示积木无需数据契约'
);

/* ── 展示页预览：用真实 Vue 组件渲染整页（有组件的积木所见即所得） ── */

/** 展示页假文件（与积木预览同款 shape，含时间） */
const tplPreviewSampleFiles = [
  { role: 'cover', name: '封面主视觉.png', mime: 'image/png', size: 838860, updatedAt: '2026-12-15T10:24:00' },
  { role: 'turnaround-left', name: '角色左视图.png', mime: 'image/png', size: 524288, updatedAt: '2026-12-15T09:18:00' },
  { role: 'turnaround-right', name: '角色右视图.png', mime: 'image/png', size: 512000, updatedAt: '2026-12-14T16:42:00' },
  { role: 'doc', name: '版式设计说明.pdf', mime: 'application/pdf', size: 2457600, updatedAt: '2026-12-14T14:05:00' },
  { role: 'source', name: '源文件.zip', mime: 'application/zip', size: 12582912, updatedAt: '2026-12-13T11:30:00' },
  { role: '', name: '配色变量.json', mime: 'application/json', size: 3072, updatedAt: '2026-12-12T18:56:00' }
].map((f, i) => ({ ...f, index: i, url: '' }));

interface TplPreviewSection {
  code: string;
  name: string;
  component: ReturnType<typeof defineAsyncComponent> | null;
}

/** 展示页积木列表：按草稿编排顺序，有 Vue 组件的挂真实组件 */
const tplPreviewSections = computed<TplPreviewSection[]>(() => {
  const list = editorDraft.value.blocks ?? [];
  const byCode = new Map((allBlocks.value ?? []).map(b => [b.code, b]));
  return list
    .filter(b => b.enabled !== false && b.code !== 'layout-overview')
    .map(b => {
      const loader = getBlockComponent(b.code);
      return {
        code: b.code,
        name: byCode.get(b.code)?.name || b.name || b.code,
        component: loader ? defineAsyncComponent(loader as () => Promise<never>) : null
      };
    });
});

/** 字段契约文本 ↔ blockDraft.fieldSchema（字段型积木用） */
const blockFieldSchemaText = computed({
  get: () => JSON.stringify(blockDraft.value.fieldSchema ?? [], null, 2),
  set: val => {
    try {
      const parsed = JSON.parse(val) as unknown;
      if (Array.isArray(parsed)) blockDraft.value.fieldSchema = parsed as VaultFieldSchema[];
    } catch (err) {
      log.warn('字段契约 JSON 解析失败（录入中），保留输入态', { err });
    }
  }
});

/** 样例值文本 ↔ blockDraft.sampleValues（字段型积木用） */
const blockSampleValuesText = computed({
  get: () => JSON.stringify(blockDraft.value.sampleValues ?? {}, null, 2),
  set: val => {
    const parsed = parseJsonObject(val, blockDraft.value.sampleValues ?? {});
    blockDraft.value.sampleValues = parsed;
  }
});

useDialogChrome({
  blockEditorOpen,
  editorOpen,
  blockPreviewOpen,
  tplPreviewOpen,
  blockSettingsOpen,
  closeBlockEditor,
  closeEditor,
  closeBlockPreview,
  closeTemplatePreview,
  closeBlockSettings
});
</script>

<template>
  <div class="tw" data-mauth-view="default">
    <!-- 页头：标题 / 说明 / 概览计数 + 主操作 -->
    <header class="tw-head">
      <div class="tw-head__copy">
        <p class="tw-eyebrow">CONTENT WORKBENCH</p>
        <h1 class="tw-title">模板与积木</h1>
        <p class="tw-lead">模板决定一条内容用哪些积木，积木决定这条内容展示什么。二者分开维护、按 code 配对。</p>
        <p class="tw-meta">
          <span><b>{{ statTemplates }}</b> 个模板</span>
          <i aria-hidden="true"></i>
          <span><b>{{ statBlocks }}</b> 块积木</span>
          <i aria-hidden="true"></i>
          <span><b>{{ statBindings }}</b> 处绑定</span>
        </p>
      </div>
      <div v-if="workbenchTab === 'templates' && canManage" class="tw-head__actions">
        <label class="tw-cover" title="勾选后导入同编码模板时自动更新而不是报错，不会改动模板启用状态">
          <input v-model="allowOverwrite" type="checkbox" />
          <span>允许覆盖同名</span>
        </label>
        <button class="btn" type="button" @click="triggerImport">导入 .template.json</button>
        <button class="btn btn--primary" type="button" @click="openCreate">+ 新建模板</button>
        <input ref="importInput" class="tw-sr" tabindex="-1" type="file" accept=".json,.template.json" @change="onImportFile" />
      </div>
      <div
        v-else-if="workbenchTab === 'blocks'"
        class="tw-head__stats"
        role="status"
        :aria-label="`积木启用情况：共 ${statBlocks} 块，已启用 ${blockEnabledCount} 块；内置 ${builtinBlockCount} 块，自定义 ${customBlockCount} 块`"
      >
        <span class="tw-statpill" :class="{ 'tw-statpill--zero': blockEnabledCount === 0 && statBlocks > 0 }">
          <span class="tw-statpill__dot" aria-hidden="true"></span>
          <b>{{ blockEnabledCount }}</b><span class="tw-statpill__slash">/</span>{{ statBlocks }} 启用
        </span>
        <span class="tw-statpill tw-statpill--muted">
          内置 <b>{{ builtinBlockCount }}</b>
          <i aria-hidden="true"></i>
          自定义 <b>{{ customBlockCount }}</b>
        </span>
      </div>
    </header>

    <!-- 操作反馈：浮动 toast，不占文档流 -->
    <Transition name="tw-toast">
      <div v-if="notice || error" class="tw-toast" :class="{ 'tw-toast--error': !!error }" role="status" aria-live="polite">
        <span class="tw-toast__dot" aria-hidden="true"></span>
        <span class="tw-toast__text">{{ error || notice }}</span>
      </div>
    </Transition>

    <section class="tw-board" aria-label="模板与积木工作台">
      <!-- 工具条：视图切换（左） + 搜索 / 筛选 / 刷新（右） -->
      <div class="tw-bar">
        <div class="tw-seg" role="tablist" aria-label="工作台视图">
          <button
            id="tw-tab-templates"
            class="tw-seg__btn"
            :class="{ 'tw-seg__btn--on': workbenchTab === 'templates' }"
            role="tab"
            aria-controls="tpl-panel-templates"
            :aria-selected="workbenchTab === 'templates'"
            type="button"
            @click="workbenchTab = 'templates'"
          >
            <BlockIcon name="boxes" :size="15" />
            <span>模板</span>
            <span class="tw-seg__count">{{ statTemplates }}</span>
          </button>
          <button
            id="tw-tab-blocks"
            class="tw-seg__btn"
            :class="{ 'tw-seg__btn--on': workbenchTab === 'blocks' }"
            role="tab"
            aria-controls="tpl-panel-blocks"
            :aria-selected="workbenchTab === 'blocks'"
            type="button"
            @click="workbenchTab = 'blocks'"
          >
            <BlockIcon name="puzzle" :size="15" />
            <span>积木</span>
            <span class="tw-seg__count">{{ statBlocks }}</span>
          </button>
        </div>

        <div class="tw-tools">
          <label v-if="workbenchTab === 'templates'" class="tw-search">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="11" cy="11" r="7"></circle>
              <path d="m20 20-3.3-3.3"></path>
            </svg>
            <input
              v-model="keyword"
              type="search"
              placeholder="搜索模板名、编码或说明"
              aria-label="搜索模板名、编码或说明"
            />
          </label>

          <label
            v-if="workbenchTab === 'templates'"
            class="tw-toggle"
            title="勾选后一并显示已停用的模板，不会改动模板状态"
          >
            <input v-model="showDisabled" type="checkbox" />
            <span>显示已停用</span>
          </label>
          <label
            v-else
            class="tw-toggle"
            title="勾选后在列表中一并显示已停用的积木，不会改动积木状态"
          >
            <input :checked="showDisabledBlocks" type="checkbox" @change="onToggleDisabledBlocks" />
            <span>显示已停用</span>
          </label>

          <button
            class="tw-refresh"
            :class="{ 'tw-refresh--busy': activeRefreshing }"
            type="button"
            :disabled="activeRefreshing"
            aria-label="刷新当前视图数据"
            title="刷新"
            @click="refreshActive"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M21 12a9 9 0 1 1-2.64-6.36"></path>
              <path d="M21 4v4h-4"></path>
            </svg>
          </button>
        </div>
      </div>

      <!-- 模板视图 -->
      <div
        id="tpl-panel-templates"
        v-show="workbenchTab === 'templates'"
        class="tw-panel"
        role="tabpanel"
        aria-labelledby="tw-tab-templates"
      >
        <div v-if="loading && !templates.length" class="tw-state" role="status">
          <span class="tw-spinner" aria-hidden="true"></span>
          <p>正在读取模板清单…</p>
        </div>
        <div v-else-if="!templates.length" class="tw-state">
          <span class="tw-state__icon"><BlockIcon name="file-json" :size="24" /></span>
          <template v-if="keyword.trim() || showDisabled">
            <strong>没有匹配的模板</strong>
            <p>换个关键词试试，或清空搜索与「显示已停用」筛选。</p>
          </template>
          <template v-else>
            <strong>还没有模板</strong>
            <p>模板决定一条内容用哪些积木。先建一个模板，再把积木编排进去。</p>
          </template>
          <button v-if="canManage" class="btn btn--primary btn--sm" type="button" @click="openCreate">
            + 新建模板
          </button>
        </div>
        <div v-else class="tw-grid">
          <TemplateCard
            v-for="tpl in templates"
            :key="tpl.code"
            :tpl="tpl"
            :can-manage="canManage"
            :busy-code="busyCode"
            :row-block-name="rowBlockName"
            @use="useTemplate"
            @export="exportTemplate"
            @edit="openEdit"
            @duplicate="openDuplicate"
            @toggle="toggleEnabled"
            @remove="removeOrRevert"
          />
        </div>

        <nav v-if="totalPages > 1" class="tw-pager" aria-label="模板分页">
          <span class="tw-pager__info">共 {{ total }} 个模板 · 第 {{ page }} / {{ totalPages }} 页</span>
          <div class="tw-pager__nav">
            <button
              class="tw-page tw-page--step"
              type="button"
              :disabled="page <= 1 || loading"
              @click="gotoPage(page - 1)"
            >
              上一页
            </button>
            <button
              v-for="n in totalPages"
              :key="n"
              class="tw-page"
              :class="{ 'tw-page--on': n === page }"
              type="button"
              :aria-current="n === page ? 'page' : undefined"
              :disabled="loading"
              @click="gotoPage(n)"
            >
              {{ n }}
            </button>
            <button
              class="tw-page tw-page--step"
              type="button"
              :disabled="page >= totalPages || loading"
              @click="gotoPage(page + 1)"
            >
              下一页
            </button>
          </div>
        </nav>
      </div>

      <!-- 积木视图 -->
      <div
        id="tpl-panel-blocks"
        v-show="workbenchTab === 'blocks'"
        class="tw-panel"
        role="tabpanel"
        aria-labelledby="tw-tab-blocks"
      >
        <BlockLibrary
          :blocks="blocks"
          :all-blocks="allBlocks"
          :can-manage-blocks="canManageBlocks"
          :block-busy-code="blockBusyCode"
          @block-preview="openBlockPreview"
          @block-install="installBlock"
          @block-edit="openBlockEdit"
          @block-toggle="toggleBlockEnabled"
          @block-remove="removeBlock"
        />
      </div>
    </section>

    <!-- 模板编辑弹窗（Teleport 到 body，避免被卡片 overflow 裁剪） -->
    <Teleport to="body">
      <div v-if="editorOpen" class="tpl-mask" @pointerdown="onMaskPointerDown" @click="onMaskClick($event, closeEditor)">
        <section class="panel tpl-dialog" role="dialog" aria-modal="true" aria-label="编辑模板">
          <header class="tpl-dialog__head">
            <div>
              <h2>{{ editorMode === 'create' ? '新建模板' : `编辑模板 · ${editorDraft.code}` }}</h2>
              <p class="faint">支持可视化配置或直接编辑 `.template.json` 单文件源码</p>
            </div>
            <div class="tpl-dialog__head-actions">
              <div class="tpl-dialog__tabs">
                <button
                  type="button"
                  class="tpl-tab"
                  :class="{ 'tpl-tab--on': editorTab === 'visual' }"
                  @click="switchEditorTab('visual')"
                >
                  可视化表单
                </button>
                <button
                  type="button"
                  class="tpl-tab"
                  :class="{ 'tpl-tab--on': editorTab === 'json' }"
                  @click="switchEditorTab('json')"
                >
                  单文件 JSON
                </button>
              </div>
              <button
                type="button"
                class="btn btn--primary btn--sm"
                title="按当前草稿填入假数据，预览条目的展示页效果"
                @click="openTemplatePreview"
              >
                预览展示页
              </button>
            </div>
          </header>

          <div class="tpl-dialog__body">
            <p v-if="editorError" class="tpl-error">{{ editorError }}</p>

            <div v-if="editorTab === 'json'" class="tpl-json-wrap">
              <textarea v-model="editorJson" class="textarea tpl-json" spellcheck="false"></textarea>
            </div>

            <div v-else class="tpl-form">
              <!-- 固定头部：名字与介绍必填 -->
              <section class="tpl-fixed">
                <div class="tpl-fixed__label">
                  <strong>基础信息</strong>
                  <em>名字与介绍必填，固定在最上面</em>
                </div>
                <div class="tpl-form__grid">
                  <label class="field">
                    <span>模板编码（code，唯一英文短标识）</span>
                    <input v-model="editorDraft.code" class="input" placeholder="如 landing-page / shader-card" />
                    <em v-if="editorMode === 'edit'" class="tpl-code-tip"
                      >改编码 = 新建新编码模板并删除旧模板，已有内容不自动迁移</em
                    >
                  </label>
                  <label class="field">
                    <span>模板名称 <b class="tpl-req">*</b></span>
                    <input v-model="editorDraft.name" class="input" placeholder="如：落地页版式" />
                  </label>
                  <label class="field">
                    <span>排序权重（数字越小越靠前）</span>
                    <input v-model.number="editorDraft.sortOrder" class="input" type="number" />
                  </label>
                </div>
                <label class="field">
                  <span>一句话介绍 <b class="tpl-req">*</b></span>
                  <input v-model="editorDraft.description" class="input" placeholder="这个模板收录什么内容、给谁用" />
                </label>
              </section>

              <!-- ② 固定封面槽 -->
              <section v-if="coverSlot" class="tpl-fixed tpl-fixed--cover">
                <div class="tpl-fixed__label">
                  <strong>② 窗口封面（固定必需槽）</strong>
                  <em>入口卡片封面，不可删除、不参与排序</em>
                </div>
                <div class="tpl-slot-card__head">
                  <span class="tpl-slot-card__no">封</span>
                  <input v-model="coverSlot.key" class="input tpl-slot-card__key" disabled />
                  <input v-model="coverSlot.label" class="input tpl-slot-card__name" placeholder="显示名称" />
                  <label class="tpl-check">
                    <input type="checkbox" checked disabled />
                    <span>必填</span>
                  </label>
                </div>
                <div class="tpl-slot-card__body">
                  <span class="tpl-slot-chip" title="积木配置请到「积木库」编辑">
                    <b><BlockIcon name="puzzle" /> {{ slotBlockLabel(coverSlot) }}</b>
                    <code>{{ slotBlockValue(coverSlot) }}</code>
                  </span>
                </div>
                <input
                  v-model="coverSlot.hint"
                  class="input tpl-slot-card__hint"
                  placeholder="封面生成约束（尺寸 / 格式 / 自包含要求）"
                />
                <details class="tpl-slot-card__advanced">
                  <summary>高级覆盖：格式 / 控件 / HTML 联效</summary>
                  <div class="tpl-slot-card__meta">
                    格式 <code>{{ coverSlot.accept || '文本' }}</code>
                    <span class="tpl-slot-card__sep">·</span>
                    控件 <b>{{ uiLabel(coverSlot.ui) }}</b>
                    <template v-if="coverSlot.block">
                      <span class="tpl-slot-card__sep">·</span>
                      积木 <code>{{ coverSlot.block }}</code>
                    </template>
                  </div>
                  <label
                    v-if="coverSlot.type === 'file'"
                    class="tpl-check"
                    title="选到 HTML 文件时自动打开实时预览开关"
                  >
                    <input
                      :checked="hasHtmlRule(coverSlot)"
                      type="checkbox"
                      @change="toggleHtmlRule(coverSlot, ($event.target as HTMLInputElement).checked)"
                    />
                    <span>HTML 自动联效</span>
                  </label>
                </details>
              </section>

              <!-- 积木编排：固定封面之外的积木，可增删、拖拽排序 -->
              <section class="tpl-subsec tpl-blocks-edit">
                <div class="tpl-subsec__head">
                  <strong>积木编排 · 固定封面之外</strong>
                  <em
                    >开关决定收集 /
                    展示，顺序决定新建、编辑、详情的呈现次序；收什么数据由积木开发时决定，模板不配槽位</em
                  >
                </div>
                <div
                  v-for="(blk, idx) in editorBlocks"
                  :key="blk.code"
                  class="tpl-blockitem"
                  :class="{ 'tpl-blockitem--off': !blk.enabled }"
                >
                  <div
                    class="tpl-blockrow"
                    :class="{
                      'tpl-blockrow--dragging': blockDragFrom === idx,
                      'tpl-blockrow--over': blockDragOver === idx && blockDragFrom !== idx,
                      'tpl-blockrow--off': !blk.enabled
                    }"
                    draggable="true"
                    @dragstart="onBlockDragStart(idx, $event)"
                    @dragover="onBlockDragOver(idx, $event)"
                    @drop.prevent="onBlockDrop(idx)"
                    @dragend="onBlockDragEnd"
                  >
                    <span class="tpl-blockrow__drag" title="拖拽排序">⠿</span>
                    <span class="tpl-blockrow__no">{{ idx + 1 }}</span>
                    <label class="tpl-check tpl-blockrow__toggle">
                      <input v-model="blk.enabled" type="checkbox" />
                      <span><BlockIcon :name="rowBlockIcon(blk.code)" /> {{ rowBlockName(blk.code) }}</span>
                    </label>
                    <span class="tpl-blockrow__desc">{{ rowBlockDesc(blk.code) }}</span>
                    <!-- 概况积木：封面流样式只在它身上配 -->
                    <select
                      v-if="blk.code === 'layout-overview'"
                      class="input tpl-blockrow__flow"
                      :value="coverFlowStyle"
                      @change="setCoverFlowStyle(($event.target as HTMLSelectElement).value)"
                    >
                      <option v-for="opt in COVER_FLOW_OPTIONS" :key="opt.value" :value="opt.value">
                        {{ opt.label }}
                      </option>
                    </select>
                    <button
                      class="btn btn--ghost btn--sm tpl-blockrow__preview"
                      type="button"
                      title="预览这块积木渲染出来的样子"
                      @click="previewTemplateBlock(blk.code)"
                    >
                      <BlockIcon name="eye" /> 预览
                    </button>
                    <button
                      class="btn btn--ghost btn--sm tpl-blockrow__settings"
                      type="button"
                      title="设置这块积木"
                      @click="openBlockSettings(blk.code)"
                    >
                      <BlockIcon name="settings" /> 设置
                    </button>
                    <button
                      class="btn btn--ghost btn--sm"
                      type="button"
                      :disabled="idx === 0"
                      title="上移"
                      @click="moveTemplateBlock(idx, -1)"
                    >
                      ↑
                    </button>
                    <button
                      class="btn btn--ghost btn--sm"
                      type="button"
                      :disabled="idx === editorBlocks.length - 1"
                      title="下移"
                      @click="moveTemplateBlock(idx, 1)"
                    >
                      ↓
                    </button>
                    <button
                      class="btn btn--ghost btn--sm tpl-blockrow__remove"
                      type="button"
                      title="从本模板移除这块积木"
                      @click="removeTemplateBlock(idx)"
                    >
                      <BlockIcon name="x" />
                    </button>
                  </div>
                </div>
                <div class="tpl-blockrow-add">
                  <select v-model="blockAddPick" class="input">
                    <option value="" disabled>选一块积木加入编排…</option>
                    <option
                      v-for="block in addableBlocks"
                      :key="block.code"
                      :value="block.code"
                      :disabled="block.state !== 'available'"
                    >
                      {{ block.name }}（{{ block.code }}）
                      <template v-if="block.state === 'uninstalled'"> · 已卸载（需先在积木库安装）</template>
                      <template v-else-if="block.state === 'disabled'"> · 已停用（需先在积木库启用）</template>
                      <template v-else-if="block.state === 'used'"> · 已加入</template>
                    </option>
                  </select>
                  <button
                    class="btn btn--sm"
                    type="button"
                    :disabled="!pickedAddable || pickedAddable.state !== 'available'"
                    @click="confirmAddBlock"
                  >
                    + 添加积木
                  </button>
                </div>
                <p v-if="!editorBlocks.length" class="tpl-subsec__tip">还没有积木编排，从上方添加一块开始。</p>
              </section>

              <div class="tpl-subsec tpl-subsec--readonly">
                <div class="tpl-subsec__head"><strong>专属字段（由积木字段契约派生）</strong></div>
                <p class="tpl-subsec__tip">
                  模板的可填字段统一来自各积木的「字段契约」，不在这里单独添加。需要新增字段时，到「积木库」编辑对应积木的
                  <code>fieldSchema</code>，或给本模板编排包含该字段的积木（如 <code>layout-meta</code>）。
                </p>
              </div>

              <div class="tpl-form__grid">
                <label class="field">
                  <span>默认推荐标签（逗号分隔）</span>
                  <input v-model="defaultsTagsText" class="input" placeholder="如 3D, 卡片" />
                </label>
                <label class="field">
                  <span>默认 meta 骨架（JSON）</span>
                  <textarea v-model="defaultsMetaText" class="textarea tpl-mono" rows="4"></textarea>
                </label>
              </div>

              <div class="tpl-subsec">
                <div class="tpl-subsec__head"><strong>给其他 AI 的提示词（aiPrompt）</strong></div>
                <p class="tpl-subsec__tip">
                  别的 AI 通过 <code>GET /api/vault/v1/templates/{code}</code> 取到它，据此生成同款资源。
                </p>
                <textarea
                  v-model="editorDraft.aiPrompt"
                  class="textarea tpl-prompt"
                  rows="6"
                  placeholder="写清要生成什么、格式限制、字段含义、写入顺序…"
                ></textarea>
              </div>
            </div>
          </div>

          <footer class="tpl-dialog__foot">
            <button class="btn" type="button" :disabled="editorSaving" @click="closeEditor">取消</button>
            <button class="btn btn--primary" type="button" :disabled="editorSaving" @click="saveEditor">
              {{ editorSaving ? '保存中…' : '保存模板' }}
            </button>
          </footer>
        </section>
      </div>
    </Teleport>

    <!-- 积木设置弹窗：编排行 设置 进入；板块开关只在这里配，不占模板编辑正文 -->
    <Teleport to="body">
      <div
        v-if="blockSettingsOpen"
        class="tpl-mask tpl-mask--settings"
        @pointerdown="onMaskPointerDown"
        @click="onMaskClick($event, closeBlockSettings)"
      >
        <section class="panel tpl-dialog tpl-settingsdialog" role="dialog" aria-modal="true" aria-label="积木设置">
          <header class="tpl-dialog__head">
            <div>
              <h2>积木设置 · {{ settingsBlockName }}</h2>
              <p class="faint">{{ blockSettingsCode }} · 只影响当前模板</p>
            </div>
            <button class="btn btn--ghost btn--sm" type="button" title="关闭设置" @click="closeBlockSettings">
              <BlockIcon name="x" />
            </button>
          </header>
          <div class="tpl-dialog__body">
            <div v-if="settingsFlow" class="tpl-subsec">
              <div class="tpl-subsec__head"><strong>封面流样式</strong></div>
              <select
                class="input tpl-blockrow__flow"
                :value="coverFlowStyle"
                @change="setCoverFlowStyle(($event.target as HTMLSelectElement).value)"
              >
                <option v-for="opt in COVER_FLOW_OPTIONS" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
              </select>
            </div>
            <p v-else class="tpl-subsec__tip">这块积木没有额外设置；收什么数据、怎么显示由积木 Manifest 决定。</p>
          </div>
          <footer class="tpl-dialog__foot">
            <button class="btn btn--primary" type="button" @click="closeBlockSettings">完成</button>
          </footer>
        </section>
      </div>
    </Teleport>

    <!-- 积木编辑弹窗：积木可独立开发 / 安装 / 配置 -->
    <Teleport to="body">
      <div v-if="blockEditorOpen" class="tpl-mask" @pointerdown="onMaskPointerDown" @click="onMaskClick($event, closeBlockEditor)">
        <section class="panel tpl-dialog tpl-blockdialog" role="dialog" aria-modal="true" aria-label="编辑积木">
          <header class="tpl-dialog__head">
            <div>
              <h2>编辑积木 · {{ blockDraft.code }}</h2>
              <p class="faint">{{ blockEditorHint }}</p>
            </div>
            <label class="tpl-check">
              <input v-model="blockDraft.enabled" type="checkbox" />
              <span>启用</span>
            </label>
          </header>
          <div class="tpl-dialog__body">
            <p v-if="blockError" class="tpl-error">{{ blockError }}</p>
            <div class="tpl-form__grid">
              <label class="field">
                <span>积木编码（code，英文短标识）</span>
                <input
                  v-model="blockDraft.code"
                  class="input"
                  :disabled="blockEditorMode === 'edit'"
                  placeholder="如 image-carousel"
                />
              </label>
              <label class="field">
                <span>积木名字 <b class="tpl-req">*</b></span>
                <input v-model="blockDraft.name" class="input" placeholder="如：横向卡片流" />
              </label>
              <label class="field">
                <span>分组（选填，留空=默认）</span>
                <input v-model="blockDraft.groupId" class="input" placeholder="手输分组 id，如 visual / doc" />
                <em class="tpl-field-tip">只是给积木归类方便查找，留空即默认分组</em>
              </label>
              <label class="field">
                <span>排序权重</span>
                <input v-model.number="blockDraft.sortOrder" class="input" type="number" />
              </label>
            </div>
            <label class="field">
              <span>积木介绍 <b class="tpl-req">*</b></span>
              <textarea
                v-model="blockDraft.description"
                class="textarea"
                rows="2"
                placeholder="一句话说明这块积木收什么、怎么排版"
              ></textarea>
            </label>

            <!-- 数据契约：仅字段型积木（fieldSchema 非空）需要；纯展示积木无契约，整块不显示 -->
            <template v-if="blockHasContract">
              <section class="tpl-contract-sec">
                <div class="tpl-contract-sec__head">
                  <div>
                    <strong>字段契约</strong>
                    <em>定义这块积木收哪些结构化字段；type 支持 string/text/number/boolean/color/enum/array/object/json/markdown/file</em>
                  </div>
                </div>
                <textarea v-model="blockFieldSchemaText" class="textarea tpl-mono" rows="6" spellcheck="false" placeholder='[{"key":"title","type":"string","label":"标题","required":true}]'></textarea>
                <p class="tpl-subsec__tip">数组结构，逐项声明 key / type / label / required / hint 等；保存时服务端校验。</p>
              </section>

              <section class="tpl-contract-sec">
                <div class="tpl-contract-sec__head">
                  <div>
                    <strong>生成规范与样例</strong>
                    <em>specPrompt 告诉 AI 这块积木的语义；sampleValues 给 AI 参考格式</em>
                  </div>
                </div>
                <label class="field">
                  <span>生成规范（specPrompt）</span>
                  <textarea v-model="blockDraft.specPrompt" class="textarea" rows="4" placeholder="用自然语言描述这块积木适合展示什么内容、字段含义与排版意图…"></textarea>
                </label>
                <label class="field">
                  <span>参考样例（sampleValues JSON）</span>
                  <textarea v-model="blockSampleValuesText" class="textarea tpl-mono" rows="4" spellcheck="false"></textarea>
                </label>
              </section>
            </template>
          </div>
          <footer class="tpl-dialog__foot">
            <button class="btn" type="button" :disabled="blockSaving" @click="closeBlockEditor">取消</button>
            <button
              class="btn btn--ghost"
              type="button"
              title="用假数据预览当前草稿（显示效果 / 编辑控件）"
              @click="openBlockPreview(blockDraft, 'display')"
            >
              预览草稿
            </button>
            <button class="btn btn--primary" type="button" :disabled="blockSaving" @click="saveBlockEditor">
              {{ blockSaving ? '保存中…' : '保存积木' }}
            </button>
          </footer>
        </section>
      </div>
    </Teleport>

    <!-- 积木预览弹窗：假数据填入积木组件，只显示该组件；不写库 -->
    <Teleport to="body">
      <div v-if="blockPreviewOpen" class="tpl-mask" @pointerdown="onMaskPointerDown" @click="onMaskClick($event, closeBlockPreview)">
        <section class="panel tpl-dialog tpl-previewdialog" role="dialog" aria-modal="true" aria-label="积木预览">
          <header class="tpl-dialog__head">
            <div>
              <h2>积木预览 · {{ blockPreviewBlock?.name || '未命名' }}</h2>
              <p class="faint">{{ blockPreviewBlock?.code }} · 下面是这块积木在内容里真实渲染出来的样子</p>
            </div>
            <button class="btn btn--ghost btn--sm" type="button" title="关闭预览" @click="closeBlockPreview">
              <BlockIcon name="x" />
            </button>
          </header>
          <template v-if="blockPreviewHasVue">
            <div class="tpl-previewdialog__body tpl-previewdialog__body--vue">
              <component
                :is="blockPreviewComponent"
                v-if="blockPreviewComponent"
                :preview-files="blockPreviewFiles"
                :config="blockPreviewConfig"
                :preview-only="true"
              />
              <p v-else class="tpl-empty">组件加载失败。</p>
            </div>
          </template>
          <template v-else>
            <div class="tpl-previewdialog__tabs">
              <button
                class="btn btn--sm"
                :class="{ 'btn--primary': blockPreviewMode === 'display' }"
                type="button"
                @click="blockPreviewMode = 'display'"
              >
                显示效果
              </button>
              <button
                class="btn btn--sm"
                :class="{ 'btn--primary': blockPreviewMode === 'editor' }"
                type="button"
                @click="blockPreviewMode = 'editor'"
              >
                编辑控件
              </button>
              <span class="faint tpl-previewdialog__hint">
                {{ blockPreviewBlock?.code }} ·
                {{ blockPreviewMode === 'display' ? '内容显示预览' : '编辑/新增弹窗预览' }}
              </span>
            </div>
            <div class="tpl-previewdialog__body">
              <iframe
                v-if="blockPreviewSrc"
                :key="blockPreviewMode"
                class="tpl-previewdialog__frame"
                :srcdoc="blockPreviewSrc"
                sandbox="allow-scripts"
                :title="blockPreviewMode === 'display' ? '积木显示预览' : '积木编辑控件预览'"
              ></iframe>
              <p v-else class="tpl-empty">没有可预览的内容。</p>
              <details v-if="blockPreviewMode === 'editor'" class="tpl-previewdialog__data">
                <summary>查看填充的假数据（仅预览，不写库）</summary>
                <pre>{{ blockPreviewDataJson }}</pre>
              </details>
            </div>
          </template>
        </section>
      </div>
    </Teleport>

    <!-- 模板预览：草稿积木逐块填假数据渲染，不嵌入真实条目页 -->
    <Teleport to="body">
      <div v-if="tplPreviewOpen" class="tpl-mask" @pointerdown="onMaskPointerDown" @click="onMaskClick($event, closeTemplatePreview)">
        <section class="panel tpl-dialog tpl-tplpreview" role="dialog" aria-modal="true" aria-label="模板展示页预览">
          <header class="tpl-dialog__head">
            <div>
              <h2>展示页预览 · {{ editorDraft.name || editorDraft.code || '未命名模板' }}</h2>
              <p class="faint">草稿积木逐块填假数据渲染；不嵌真实条目，不写入数据库</p>
            </div>
            <button class="btn btn--ghost btn--sm" type="button" title="关闭预览" @click="closeTemplatePreview">
              <BlockIcon name="x" />
            </button>
          </header>
          <div class="tpl-tplpreview__body">
            <div class="tpl-tplpreview__page">
              <!-- 概况卡（假数据，对应 layout-overview） -->
              <section class="tpl-pv-hero">
                <div class="tpl-pv-hero__mark">▤</div>
                <div class="tpl-pv-hero__info">
                  <span class="tpl-pv-hero__eyebrow">LAYOUT OVERVIEW</span>
                  <h3>{{ editorDraft.name || editorDraft.code || '未命名模板' }}</h3>
                  <p>{{ editorDraft.description || '示例条目' }}</p>
                </div>
                <span class="tpl-pv-hero__pid">PUBLICID PREVIEW000</span>
              </section>

              <!-- 各积木：有 Vue 组件的渲染真实组件，其余显示占位 -->
              <section
                v-for="sec in tplPreviewSections"
                :key="sec.code"
                class="tpl-pv-sec"
              >
                <component
                  :is="sec.component"
                  v-if="sec.component"
                  :preview-files="tplPreviewSampleFiles"
                  :preview-only="true"
                />
                <template v-else>
                  <h4 class="tpl-pv-sec__title">{{ sec.name }} <code>{{ sec.code }}</code></h4>
                  <p class="tpl-pv-sec__empty">{{ sec.code }} 板块（预览示意）</p>
                </template>
              </section>

              <p class="tpl-pv-foot">模板预览 · 假数据 · 不写库</p>
            </div>
          </div>
        </section>
      </div>
    </Teleport>
  </div>
</template>

<style scoped src="./styles/index.css"></style>

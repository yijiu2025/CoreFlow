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
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import type { TemplatesViewContext } from '@/theme/views/templates';
import type {
  VaultBlock,
  VaultTemplate,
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

const props = defineProps<{ ctx: TemplatesViewContext }>();

const {
  templates,
  loading,
  error,
  canManage,
  showDisabled,
  keyword,
  markdownBlock,
  customBlock,
  roleGroups,
  fieldTypeOptions,
  detailSectionOptions,
  busyCode,
  notice,

  blocks,
  canManageBlocks,
  blockBusyCode,
  showDisabledBlocks,
  blockEditorOpen,
  blockEditorMode,
  blockDraft,
  blockSaving,
  blockError,
  reloadBlocks,
  openBlockCreate,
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
  tplPreviewSrc,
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

function sourceBadge(tpl: VaultTemplate): string {
  if (tpl.source === 'builtin') return tpl.overridden ? '内置·已覆写' : '内置文件';
  return '自定义';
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
    } catch {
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
  const list = [...editorBlocks.value, { code: clean, enabled: true, order: editorBlocks.value.length + 1 }];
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

function overviewBlockEntry(): { code: string; enabled: boolean; order: number; config?: Record<string, unknown> } | null {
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
 * 积木候选：直接取容器给的 `blocks`，不再二次过滤 `enabled`。
 *
 * 🔴 「显示已停用积木」是唯一的开关，归容器 `Templates.vue` 管：
 *    容器开着时把停用项一并传进来，主题这里再过滤一次 ⇒ 勾选了却看不到，
 *    表现为「能选的积木不全」。停用项在选项里标「已停用」，决定权交给用户。
 *    已加入的标记「已加入」并禁用 —— 用户能看到完整清单，不会以为布局六块不存在。
 */
const addableBlocks = computed(() => {
  const used = new Set(editorBlocks.value.map(item => item.code));
  return blocks.value.map(block => ({ ...block, used: used.has(block.code) }));
});

const blockAddPick = ref('');

/* ── 积木设置弹窗：板块级开关从这里进，不占模板编辑正文 ────────────── */
const blockSettingsOpen = ref(false);
const blockSettingsCode = ref('');
const settingsBlockName = computed(() => rowBlockName(blockSettingsCode.value));
const settingsDoc = computed(() => blockSettingsCode.value === 'markdown');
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
const UI_LABELS: Record<string, string> = {
  image: '图片',
  code: '源码',
  video: '视频',
  audio: '音频',
  model3d: '3D 模型',
  document: '文档',
  any: '任意文件',
  markdown: 'Markdown 文本'
};

function uiLabel(ui: string | undefined): string {
  return UI_LABELS[ui || 'image'] || ui || '图片';
}

function findBlock(value: string) {
  if (value === 'markdown') return markdownBlock;
  if (value === '__custom__') return customBlock;
  if (value === 'meta') {
    return { value: 'meta', label: '专属字段提示', hint: '引导在下方专属字段里填写', accept: '', ui: 'document', group: 'doc' };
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

function hasHtmlRule(slot: VaultTemplateSlot): boolean {
  return Boolean(slot.onPick?.some(r => r.whenExt.includes('html')));
}

function toggleHtmlRule(slot: VaultTemplateSlot, checked: boolean): void {
  if (!checked) {
    delete slot.onPick;
    return;
  }
  const metaPatch: Record<string, unknown> = slot.role === 'cover' ? { coverIsHtml: true } : { animatedCover: true };
  slot.onPick = [{ whenExt: ['html', 'htm'], setMeta: metaPatch }];
}

function addMetaField(): void {
  const fields = editorDraft.value.metaFields ?? [];
  editorDraft.value.metaFields = [
    ...fields,
    {
      key: `field_${fields.length + 1}`,
      label: '新字段',
      type: 'string',
      placeholder: '',
      hint: ''
    }
  ];
}

function removeMetaField(index: number): void {
  editorDraft.value.metaFields = (editorDraft.value.metaFields ?? []).filter((_, i) => i !== index);
}

function enumValuesText(field: VaultTemplateMetaField): string {
  return (field.values ?? []).join(', ');
}

function setEnumValues(field: VaultTemplateMetaField, raw: string): void {
  field.values = raw
    .split(/[,，]/)
    .map(s => s.trim())
    .filter(Boolean);
}

function hasDetailSection(key: string): boolean {
  return (editorDraft.value.detailSections ?? []).includes(key);
}

function toggleDetailSection(key: string): void {
  const cur = new Set(editorDraft.value.detailSections ?? []);
  if (cur.has(key)) cur.delete(key);
  else cur.add(key);
  editorDraft.value.detailSections = detailSectionOptions.map(o => o.value).filter(v => cur.has(v));
}

/* ── 积木编辑弹窗 ────────────────────────────────────────────────────── */
const UI_OPTIONS = [
  { value: 'image', label: '图片' },
  { value: 'code', label: '源码' },
  { value: 'video', label: '视频' },
  { value: 'audio', label: '音频' },
  { value: 'model3d', label: '3D 模型' },
  { value: 'document', label: '文档' },
  { value: 'any', label: '任意文件' },
  { value: 'markdown', label: 'Markdown 文本' },
  { value: 'spec', label: '规格图（读 meta）' }
];

const RENDERER_OPTIONS = [
  { value: 'gallery', label: '图集 / 封面流' },
  { value: 'iframe', label: 'HTML 沙箱运行' },
  { value: 'video', label: '视频播放器' },
  { value: 'audio', label: '音频播放器' },
  { value: 'model3d', label: '3D 模型预览' },
  { value: 'document', label: '文档列表' },
  { value: 'markdown', label: 'Markdown 原文' },
  { value: 'files', label: '文件清单' },
  { value: 'spec', label: '规格图（结构/比例/断点）' },
  { value: 'custom', label: '自定义代码片段' }
];

const GROUP_OPTIONS = [
  { value: 'visual', label: '视觉' },
  { value: 'code', label: '代码' },
  { value: 'media', label: '媒体' },
  { value: 'model3d', label: '3D' },
  { value: 'doc', label: '文档' },
  { value: 'other', label: '其他' }
];

function parseJsonObject(raw: string, fallback: Record<string, unknown>): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // 输入过程态：保留草稿，不打断编辑
  }
  return fallback;
}

const blockEditorText = computed({
  get: () => JSON.stringify(blockDraft.value.editor ?? {}, null, 2),
  set: val => {
    blockDraft.value.editor = parseJsonObject(val, blockDraft.value.editor ?? {});
  }
});

const blockDisplayText = computed({
  get: () => JSON.stringify(blockDraft.value.display ?? {}, null, 2),
  set: val => {
    blockDraft.value.display = parseJsonObject(val, blockDraft.value.display ?? {});
  }
});

/* ── 弹窗通用：Esc 关闭 + 锁滚动（immediate 必须有） ────────────────── */
let scrollLocks = 0;
let scrollBefore = '';

function lockScroll(): void {
  if (scrollLocks === 0) {
    scrollBefore = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  }
  scrollLocks += 1;
}

function unlockScroll(): void {
  scrollLocks = Math.max(0, scrollLocks - 1);
  if (scrollLocks === 0) document.body.style.overflow = scrollBefore;
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape') return;
  // 从最里层往外关：设置 → 模板预览 → 积木预览 → 积木编辑 → 模板编辑
  if (blockSettingsOpen.value) closeBlockSettings();
  else if (tplPreviewOpen.value) closeTemplatePreview();
  else if (blockPreviewOpen.value) closeBlockPreview();
  else if (blockEditorOpen.value) closeBlockEditor();
  else if (editorOpen.value) closeEditor();
}

/**
 * 🔴 必须监听「是否有任一弹窗打开」的聚合值，而不是监听数组里每个 ref。
 * 直接 watch 数组时，弹窗嵌套（编辑弹窗里点预览 / 编排行里点设置）会让
 * 聚合判断不变却重复 lockScroll() 累加，关闭时只解锁一次 ⇒ scrollLocks 残留
 * ⇒ body 永远 overflow:hidden，页面再也滚不动。聚合值只在 false↔true 翻转时触发。
 */
const anyDialogOpen = computed(
  () =>
    blockEditorOpen.value ||
    editorOpen.value ||
    blockPreviewOpen.value ||
    tplPreviewOpen.value ||
    blockSettingsOpen.value
);

watch(
  anyDialogOpen,
  (open) => {
    if (open) {
      lockScroll();
      document.addEventListener('keydown', onKeydown);
    } else {
      unlockScroll();
      document.removeEventListener('keydown', onKeydown);
    }
  },
  { immediate: true }
);

onBeforeUnmount(() => {
  if (scrollLocks > 0) unlockScroll();
  document.removeEventListener('keydown', onKeydown);
});

/** 遮罩点击：必须是函数（v-mask-close 同款约束），不能直接写表达式 */
function onMaskClick(event: MouseEvent, close: () => void): void {
  if (event.target === event.currentTarget) close();
}

function blockSourceBadge(block: VaultBlock): string {
  if (block.source === 'builtin') return block.installed ? '内置·已安装' : '内置';
  return '自定义';
}
</script>

<template>
  <div class="tpl-page" data-mauth-view="default">
    <section class="panel tpl-hero">
      <div class="tpl-hero__copy">
        <p class="tpl-hero__eyebrow">TEMPLATES · 声明式内容模板</p>
        <h1>模板管理</h1>
        <p class="tpl-hero__lead">
          一份模板描述「需要哪些文件槽位 + 自动联动规则 + 表单字段 + AI 提示词」，归属由名字、集合树链路与模板决定。
          放进一个 <code>.template.json</code> 文件或在此导入，新建内容页即刻可用。
        </p>
      </div>
      <div v-if="canManage" class="tpl-hero__actions">
        <label class="tpl-check" title="导入同编码模板时自动更新而不是报错">
          <input v-model="allowOverwrite" type="checkbox" />
          <span>允许覆盖同名</span>
        </label>
        <button class="btn" type="button" @click="triggerImport">导入 .template.json</button>
        <button class="btn btn--primary" type="button" @click="openCreate">+ 新建模板</button>
        <input ref="importInput" class="sr-only" type="file" accept=".json,.template.json" @change="onImportFile" />
      </div>
    </section>

    <section class="panel tpl-bar">
      <input
        v-model="keyword"
        class="input tpl-bar__search"
        type="search"
        placeholder="搜索模板名、编码或说明…"
      />
      <label class="tpl-check">
        <input v-model="showDisabled" type="checkbox" />
        <span>显示已停用</span>
      </label>
      <button class="btn btn--ghost btn--sm" type="button" :disabled="loading" @click="reload">刷新</button>
    </section>

    <p v-if="notice" class="tpl-notice">{{ notice }}</p>
    <p v-if="error" class="tpl-error">{{ error }}</p>

    <div v-if="loading && !templates.length" class="panel tpl-empty">正在读取模板清单…</div>
    <div v-else-if="!templates.length" class="panel tpl-empty">当前筛选条件下没有模板。</div>

    <div v-else class="tpl-grid">
      <article
        v-for="tpl in templates"
        :key="tpl.code"
        class="panel tpl-card"
        :class="{ 'tpl-card--off': !tpl.enabled }"
      >
        <header class="tpl-card__head">
          <div class="tpl-card__title">
            <strong>{{ tpl.name }}</strong>
            <code class="tpl-card__code">{{ tpl.code }}</code>
          </div>
          <div class="tpl-card__badges">
            <span class="tag" :class="{ 'tag--accent': tpl.source === 'custom' }">{{ sourceBadge(tpl) }}</span>
            <span v-if="!tpl.enabled" class="tag tag--off">已停用</span>
          </div>
        </header>

        <p class="tpl-card__desc">{{ tpl.description || '无说明' }}</p>

        <div class="tpl-card__slots">
          <span class="tpl-card__label">积木（{{ (tpl.blocks ?? []).length }}）</span>
          <div class="tpl-pills">
            <span v-for="blk in tpl.blocks" :key="blk.code" class="tpl-pill">
              {{ rowBlockName(blk.code) }}
              <code>{{ blk.code }}</code>
              <em v-if="!blk.enabled">停用</em>
            </span>
          </div>
        </div>

        <div v-if="(tpl.metaFields ?? []).length" class="tpl-card__slots">
          <span class="tpl-card__label">动态字段（{{ tpl.metaFields?.length }}）</span>
          <div class="tpl-pills">
            <span v-for="field in tpl.metaFields" :key="field.key" class="tpl-pill">
              {{ field.label }} <code>{{ field.key }}</code>
            </span>
          </div>
        </div>

        <footer class="tpl-card__foot">
          <button
            class="btn btn--primary btn--sm"
            type="button"
            :disabled="!tpl.enabled"
            @click="useTemplate(tpl.code)"
          >
            使用此模板新建
          </button>
          <button class="btn btn--ghost btn--sm" type="button" @click="exportTemplate(tpl)">导出文件</button>
          <template v-if="canManage">
            <button class="btn btn--sm" type="button" @click="openEdit(tpl)">编辑</button>
            <button class="btn btn--ghost btn--sm" type="button" @click="openDuplicate(tpl)">复制</button>
            <button
              class="btn btn--ghost btn--sm"
              type="button"
              :disabled="busyCode === tpl.code"
              @click="toggleEnabled(tpl)"
            >
              {{ tpl.enabled ? '停用' : '启用' }}
            </button>
            <button
              v-if="tpl.source === 'custom' || tpl.overridden"
              class="btn btn--ghost btn--sm tpl-danger"
              type="button"
              :disabled="busyCode === tpl.code"
              @click="removeOrRevert(tpl)"
            >
              {{ tpl.source === 'builtin' ? '还原内置' : '删除' }}
            </button>
          </template>
        </footer>
      </article>
    </div>

    <!-- 积木库：可独立安装 / 编辑 / 停用 / 还原 -->
    <section class="panel tpl-blocklib">
      <header class="tpl-blocklib__head">
        <div>
          <h2>积木库</h2>
          <p class="faint">
            积木是可独立开发的内容组件：名字 + 介绍 + 文件格式 + 编辑控件 + 显示渲染器 + 排版 + 代码片段。
            内置积木点「安装」落库后才能编辑；把积木加进上方「积木编排」即可——收什么数据、显示什么由积木 Manifest 的 editor.fields / display 决定，模板不再手配槽位。
          </p>
        </div>
        <div class="tpl-blocklib__actions">
          <label class="tpl-check">
            <input v-model="showDisabledBlocks" type="checkbox" />
            <span>显示已停用</span>
          </label>
          <button class="btn btn--ghost btn--sm" type="button" :disabled="!canManageBlocks" @click="reloadBlocks">刷新</button>
          <button class="btn btn--primary btn--sm" type="button" :disabled="!canManageBlocks" @click="openBlockCreate">
            + 新建积木
          </button>
        </div>
      </header>

      <div v-if="!blocks.length" class="tpl-blocklib__empty">积木清单为空。</div>
      <div v-else class="tpl-blocklib__grid">
        <article
          v-for="block in blocks"
          :key="block.code"
          class="tpl-blockcard"
          :class="{ 'tpl-blockcard--off': !block.enabled }"
        >
          <header class="tpl-blockcard__head">
            <div class="tpl-blockcard__title">
              <strong>{{ block.name }}</strong>
              <code>{{ block.code }}</code>
            </div>
            <span class="tag" :class="{ 'tag--accent': block.installed }">{{ blockSourceBadge(block) }}</span>
          </header>
          <p class="tpl-blockcard__desc">{{ block.description || '无介绍' }}</p>
          <div class="tpl-blockcard__meta">
            <span>控件 <b>{{ uiLabel(block.ui) }}</b></span>
            <span>渲染 <b>{{ RENDERER_OPTIONS.find(r => r.value === block.renderer)?.label || block.renderer }}</b></span>
          </div>
          <code class="tpl-blockcard__accept">{{ block.accept || '文本 / 无文件' }}</code>
          <footer class="tpl-blockcard__foot">
            <button
              class="btn btn--ghost btn--sm"
              type="button"
              title="用假数据预览这块积木的显示效果与编辑控件"
              @click="openBlockPreview(block, 'display')"
            >
              预览
            </button>
            <button
              v-if="block.source === 'builtin' && !block.installed"
              class="btn btn--primary btn--sm"
              type="button"
              :disabled="!canManageBlocks || blockBusyCode === block.code"
              @click="installBlock(block)"
            >
              安装
            </button>
            <button
              v-else
              class="btn btn--sm"
              type="button"
              :disabled="!canManageBlocks"
              @click="openBlockEdit(block)"
            >
              编辑
            </button>
            <button
              v-if="block.installed"
              class="btn btn--ghost btn--sm"
              type="button"
              :disabled="!canManageBlocks || blockBusyCode === block.code"
              @click="toggleBlockEnabled(block)"
            >
              {{ block.enabled ? '停用' : '启用' }}
            </button>
            <button
              v-if="block.installed"
              class="btn btn--ghost btn--sm tpl-danger"
              type="button"
              :disabled="!canManageBlocks || blockBusyCode === block.code"
              @click="removeBlock(block)"
            >
              {{ block.source === 'builtin' ? '还原' : '删除' }}
            </button>
          </footer>
        </article>
      </div>
    </section>

    <!-- 模板编辑弹窗（Teleport 到 body，避免被卡片 overflow 裁剪） -->
    <Teleport to="body">
      <div v-if="editorOpen" class="tpl-mask" @click="onMaskClick($event, closeEditor)">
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
            <!-- ① 固定头部：名字与介绍必填 -->
            <section class="tpl-fixed">
              <div class="tpl-fixed__label">
                <strong>① 基础信息</strong>
                <em>名字与介绍必填，固定在最上面</em>
              </div>
              <div class="tpl-form__grid">
                <label class="field">
                  <span>模板编码（code，唯一英文短标识）</span>
                  <input
                    v-model="editorDraft.code"
                    class="input"
                    placeholder="如 landing-page / shader-card"
                  />
                  <em v-if="editorMode === 'edit'" class="tpl-code-tip">改编码 = 新建新编码模板并删除旧模板，已有内容不自动迁移</em>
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
                  <b>🧩 {{ slotBlockLabel(coverSlot) }}</b>
                  <code>{{ slotBlockValue(coverSlot) }}</code>
                </span>
              </div>
              <input v-model="coverSlot.hint" class="input tpl-slot-card__hint" placeholder="封面生成约束（尺寸 / 格式 / 自包含要求）" />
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

            <!-- ③ 积木编排：固定封面之外的积木，可增删、拖拽排序 -->
            <section class="tpl-subsec tpl-blocks-edit">
              <div class="tpl-subsec__head">
                <strong>③ 积木编排 · 固定封面之外</strong>
                <em>开关决定收集 / 展示，顺序决定新建、编辑、详情的呈现次序；收什么数据由积木开发时决定，模板不配槽位</em>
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
                  <span>{{ rowBlockIcon(blk.code) }} {{ rowBlockName(blk.code) }}</span>
                </label>
                <span class="tpl-blockrow__desc">{{ rowBlockDesc(blk.code) }}</span>
                <!-- 概况积木：封面流样式只在它身上配 -->
                <select
                  v-if="blk.code === 'layout-overview'"
                  class="input tpl-blockrow__flow"
                  :value="coverFlowStyle"
                  @change="setCoverFlowStyle(($event.target as HTMLSelectElement).value)"
                >
                  <option v-for="opt in COVER_FLOW_OPTIONS" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
                </select>
                <button
                  class="btn btn--ghost btn--sm tpl-blockrow__settings"
                  type="button"
                  title="设置这块积木"
                  @click="openBlockSettings(blk.code)"
                >
                  ⚙ 设置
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
                  ✕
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
                    :disabled="block.used"
                  >
                    {{ block.name }}（{{ block.code }}）{{ block.used ? ' · 已加入' : '' }}{{ block.enabled === false ? ' · 已停用' : '' }}
                  </option>
                </select>
                <button
                  class="btn btn--sm"
                  type="button"
                  :disabled="!blockAddPick"
                  @click="confirmAddBlock"
                >
                  + 添加积木
                </button>
              </div>
              <p v-if="!editorBlocks.length" class="tpl-subsec__tip">还没有积木编排，从上方添加一块开始。</p>
            </section>

            <div class="tpl-subsec">
              <div class="tpl-subsec__head">
                <strong>动态表单字段（metaFields，可选）</strong>
                <button class="btn btn--sm" type="button" @click="addMetaField">+ 添加字段</button>
              </div>
              <div v-for="(field, idx) in editorDraft.metaFields ?? []" :key="idx" class="tpl-field-row">
                <input v-model="field.key" class="input" placeholder="meta 键名" />
                <input v-model="field.label" class="input" placeholder="显示名称" />
                <select v-model="field.type" class="input">
                  <option v-for="opt in fieldTypeOptions" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
                </select>
                <input
                  v-if="field.type === 'enum'"
                  :value="enumValuesText(field)"
                  class="input"
                  placeholder="枚举选项，逗号分隔"
                  @input="setEnumValues(field, ($event.target as HTMLInputElement).value)"
                />
                <input v-else v-model="field.placeholder" class="input" placeholder="占位提示" />
                <button class="btn btn--ghost btn--sm tpl-danger" type="button" @click="removeMetaField(idx)">删</button>
              </div>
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

    <!-- 积木设置弹窗：编排行 ⚙ 进入；板块开关只在这里配，不占模板编辑正文 -->
    <Teleport to="body">
      <div v-if="blockSettingsOpen" class="tpl-mask tpl-mask--settings" @click="onMaskClick($event, closeBlockSettings)">
        <section class="panel tpl-dialog tpl-settingsdialog" role="dialog" aria-modal="true" aria-label="积木设置">
          <header class="tpl-dialog__head">
            <div>
              <h2>积木设置 · {{ settingsBlockName }}</h2>
              <p class="faint">{{ blockSettingsCode }} · 只影响当前模板</p>
            </div>
            <button class="btn btn--ghost btn--sm" type="button" title="关闭设置" @click="closeBlockSettings">❌</button>
          </header>
          <div class="tpl-dialog__body">
            <div v-if="settingsDoc" class="tpl-subsec">
              <div class="tpl-subsec__head"><strong>Markdown 文档板块</strong></div>
              <p class="tpl-subsec__tip">
                勾选后条目详情页出现可编辑的 Markdown 文档区，内容存 <code>item.meta.docMd</code>；未勾选不渲染，也不影响入库。
              </p>
              <label class="tpl-check">
                <input
                  type="checkbox"
                  :checked="hasDetailSection('doc')"
                  @change="toggleDetailSection('doc')"
                />
                <span>启用 Markdown 文档（可编辑）</span>
              </label>
            </div>
            <div v-else-if="settingsFlow" class="tpl-subsec">
              <div class="tpl-subsec__head"><strong>封面流样式</strong></div>
              <select class="input tpl-blockrow__flow" :value="coverFlowStyle" @change="setCoverFlowStyle(($event.target as HTMLSelectElement).value)">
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
      <div v-if="blockEditorOpen" class="tpl-mask" @click="onMaskClick($event, closeBlockEditor)">
        <section class="panel tpl-dialog tpl-blockdialog" role="dialog" aria-modal="true" aria-label="编辑积木">
          <header class="tpl-dialog__head">
            <div>
              <h2>{{ blockEditorMode === 'create' ? '新建积木' : `编辑积木 · ${blockDraft.code}` }}</h2>
              <p class="faint">名字与介绍必填；积木可独立安装、编辑与复用</p>
            </div>
          </header>
          <div class="tpl-dialog__body">
            <p v-if="blockError" class="tpl-error">{{ blockError }}</p>
            <div class="tpl-form__grid">
              <label class="field">
                <span>积木编码（code，英文短标识）</span>
                <input v-model="blockDraft.code" class="input" :disabled="blockEditorMode === 'edit'" placeholder="如 image-carousel" />
              </label>
              <label class="field">
                <span>积木名字 <b class="tpl-req">*</b></span>
                <input v-model="blockDraft.name" class="input" placeholder="如：横向卡片流" />
              </label>
              <label class="field">
                <span>分组</span>
                <select v-model="blockDraft.groupId" class="input">
                  <option v-for="opt in GROUP_OPTIONS" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
                </select>
              </label>
              <label class="field">
                <span>排序权重</span>
                <input v-model.number="blockDraft.sortOrder" class="input" type="number" />
              </label>
            </div>
            <label class="field">
              <span>积木介绍 <b class="tpl-req">*</b></span>
              <textarea v-model="blockDraft.description" class="textarea" rows="2" placeholder="一句话说明这块积木收什么、怎么排版"></textarea>
            </label>
            <div class="tpl-form__grid">
              <label class="field">
                <span>文件格式 accept</span>
                <input v-model="blockDraft.accept" class="input" placeholder="image/* 或 .html,.css,.js" />
              </label>
              <label class="field">
                <span>编辑控件（ui）</span>
                <select v-model="blockDraft.ui" class="input">
                  <option v-for="opt in UI_OPTIONS" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
                </select>
              </label>
              <label class="field">
                <span>显示渲染器（renderer）</span>
                <select v-model="blockDraft.renderer" class="input">
                  <option v-for="opt in RENDERER_OPTIONS" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
                </select>
              </label>
              <label class="field">
                <span>启用</span>
                <label class="tpl-check"><input v-model="blockDraft.enabled" type="checkbox" /><span>启用这块积木</span></label>
              </label>
            </div>
            <div class="tpl-form__grid">
              <label class="field">
                <span>编辑配置（editor JSON）</span>
                <textarea v-model="blockEditorText" class="textarea tpl-mono" rows="5" spellcheck="false"></textarea>
              </label>
              <label class="field">
                <span>显示配置（display JSON）</span>
                <textarea v-model="blockDisplayText" class="textarea tpl-mono" rows="5" spellcheck="false"></textarea>
              </label>
            </div>
            <label class="field">
              <span>自定义显示代码片段（codeHtml，高级 · sandbox iframe 渲染）</span>
              <textarea v-model="blockDraft.codeHtml" class="textarea tpl-mono" rows="6" spellcheck="false"></textarea>
            </label>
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
      <div v-if="blockPreviewOpen" class="tpl-mask" @click="onMaskClick($event, closeBlockPreview)">
        <section class="panel tpl-dialog tpl-previewdialog" role="dialog" aria-modal="true" aria-label="积木预览">
          <header class="tpl-dialog__head">
            <div>
              <h2>积木预览 · {{ blockPreviewBlock?.name || '未命名' }}</h2>
              <p class="faint">用假数据填入积木组件渲染，不写入数据库</p>
            </div>
            <button class="btn btn--ghost btn--sm" type="button" title="关闭预览" @click="closeBlockPreview">❌</button>
          </header>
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
              {{ blockPreviewBlock?.code }} · {{ blockPreviewMode === 'display' ? '内容显示预览' : '编辑/新增弹窗预览' }}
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
        </section>
      </div>
    </Teleport>

    <!-- 模板预览：草稿积木逐块填假数据渲染，不嵌入真实条目页 -->
    <Teleport to="body">
      <div v-if="tplPreviewOpen" class="tpl-mask" @click="onMaskClick($event, closeTemplatePreview)">
        <section class="panel tpl-dialog tpl-tplpreview" role="dialog" aria-modal="true" aria-label="模板展示页预览">
          <header class="tpl-dialog__head">
            <div>
              <h2>展示页预览 · {{ editorDraft.name || editorDraft.code || '未命名模板' }}</h2>
              <p class="faint">草稿积木逐块填假数据渲染；不嵌真实条目，不写入数据库</p>
            </div>
            <button class="btn btn--ghost btn--sm" type="button" title="关闭预览" @click="closeTemplatePreview">❌</button>
          </header>
          <div class="tpl-tplpreview__body">
            <iframe
              v-if="tplPreviewSrc"
              class="tpl-tplpreview__frame"
              :srcdoc="tplPreviewSrc"
              sandbox="allow-scripts"
              title="模板预览（假数据）"
            ></iframe>
            <p v-else class="tpl-empty">没有可预览的内容。</p>
          </div>
        </section>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.tpl-page { display: flex; flex-direction: column; gap: 14px; }
.tpl-hero {
  display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between;
  gap: 14px; padding: 16px 18px;
}
.tpl-hero__eyebrow { margin: 0 0 4px; color: var(--mauth-text-faint); font-size: 10.5px; font-weight: 600; letter-spacing: 0.14em; }
.tpl-hero h1 { margin: 0 0 6px; font-size: clamp(20px, 1.6vw, 24px); line-height: 1.2; }
.tpl-hero__lead { margin: 0; max-width: 760px; color: var(--mauth-text-mid); font-size: 12.5px; line-height: 1.6; }
.tpl-hero__actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }

.tpl-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding: 10px 14px; }
.tpl-bar__search { flex: 1 1 220px; min-width: 180px; }
.tpl-bar__select { width: auto; min-width: 180px; }
.tpl-check { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; color: var(--mauth-text-mid); cursor: pointer; }

.tpl-notice { margin: 0; padding: 8px 12px; border-radius: var(--mauth-radius-sm, 9px); background: color-mix(in srgb, var(--mauth-primary) 10%, transparent); color: var(--mauth-primary); font-size: 12.5px; }
.tpl-error { margin: 0; padding: 8px 12px; border-radius: var(--mauth-radius-sm, 9px); background: color-mix(in srgb, var(--mauth-danger, #dc2626) 10%, transparent); color: var(--mauth-danger, #dc2626); font-size: 12.5px; }
.tpl-empty { padding: 36px 16px; text-align: center; color: var(--mauth-text-soft); font-size: 13px; }

.tpl-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(340px, 1fr)); gap: 12px; }
.tpl-card { display: flex; flex-direction: column; gap: 10px; padding: 15px 16px; }
.tpl-card--off { opacity: 0.65; }
.tpl-card__head { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; }
.tpl-card__title { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.tpl-card__title strong { font-size: 15px; font-weight: 650; }
.tpl-card__code { font-family: var(--font-mono); font-size: 11px; color: var(--mauth-text-faint); }
.tpl-card__badges { display: flex; flex-wrap: wrap; gap: 5px; justify-content: flex-end; }
.tag--accent { border-color: color-mix(in srgb, var(--mauth-primary) 35%, var(--mauth-border)); color: var(--mauth-primary); }
.tag--off { opacity: 0.7; }
.tpl-card__desc { margin: 0; font-size: 12.5px; color: var(--mauth-text-mid); line-height: 1.55; }
.tpl-card__slots { display: flex; flex-direction: column; gap: 5px; }
.tpl-card__label { font-size: 11px; font-weight: 600; color: var(--mauth-text-faint); }
.tpl-pills { display: flex; flex-wrap: wrap; gap: 5px; }
.tpl-pill {
  display: inline-flex; align-items: center; gap: 4px;
  padding: 2px 8px; border: 1px solid var(--mauth-border); border-radius: 999px;
  background: var(--mauth-surface-2); font-size: 11.5px; color: var(--mauth-text-mid);
}
.tpl-pill code { font-family: var(--font-mono); font-size: 10.5px; color: var(--mauth-primary); }
.tpl-pill em { font-style: normal; color: var(--mauth-danger, #dc2626); font-weight: 700; }
.tpl-card__foot { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: auto; padding-top: 8px; border-top: 1px solid var(--mauth-border); }
.tpl-danger { color: var(--mauth-danger, #dc2626); }

.tpl-mask {
  position: fixed; inset: 0; z-index: 4000;
  display: flex; align-items: center; justify-content: center; padding: 16px;
  background: color-mix(in srgb, #0b0f19 52%, transparent);
  backdrop-filter: blur(4px);
}
.tpl-dialog {
  width: min(920px, 100%); max-height: 90dvh;
  display: flex; flex-direction: column; overflow: hidden;
}
.tpl-dialog__head {
  display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px;
  padding: 14px 18px; border-bottom: 1px solid var(--mauth-border);
}
.tpl-dialog__head h2 { margin: 0 0 2px; font-size: 16px; }
.tpl-dialog__tabs { display: inline-flex; gap: 4px; padding: 3px; border-radius: 999px; background: var(--mauth-surface-2); border: 1px solid var(--mauth-border); }
.tpl-dialog__head-actions { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.tpl-tab { padding: 4px 12px; border: 0; border-radius: 999px; background: transparent; color: var(--mauth-text-mid); font-size: 12px; cursor: pointer; }
.tpl-tab--on { background: var(--mauth-primary); color: var(--mauth-primary-fg); font-weight: 600; }
.tpl-dialog__body { flex: 1 1 auto; overflow-y: auto; padding: 16px 18px; display: flex; flex-direction: column; gap: 14px; }
.tpl-dialog__foot { display: flex; justify-content: flex-end; gap: 8px; padding: 12px 18px; border-top: 1px solid var(--mauth-border); }

.tpl-form { display: flex; flex-direction: column; gap: 14px; }
.tpl-form__grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.field { display: flex; flex-direction: column; gap: 5px; font-size: 12px; color: var(--mauth-text-mid); }
.tpl-subsec { display: flex; flex-direction: column; gap: 8px; padding: 10px 12px; border: 1px solid var(--mauth-border); border-radius: var(--mauth-radius-sm, 10px); background: var(--mauth-surface-2); }
.tpl-subsec__head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.tpl-subsec__tip { margin: 0; color: var(--mauth-text-faint); font-size: 11.5px; line-height: 1.55; }
.tpl-slot-card { display: flex; flex-direction: column; gap: 6px; padding: 10px; border: 1px solid var(--mauth-border); border-radius: var(--mauth-radius-sm, 8px); background: var(--mauth-surface-1); }
.tpl-slot-card__head { display: flex; align-items: center; gap: 6px; }
.tpl-slot-card__no { flex: 0 0 22px; color: var(--mauth-text-faint); font-size: 11px; font-weight: 600; }
.tpl-slot-card__key { flex: 0 0 130px; font-family: var(--font-mono); font-size: 11.5px; }
.tpl-slot-card__name { flex: 1 1 120px; }
.tpl-slot-card__body { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.tpl-slot-chip { display: inline-flex; align-items: center; gap: 8px; max-width: 100%; padding: 5px 10px; border: 1px solid color-mix(in srgb, var(--mauth-primary) 30%, var(--mauth-border)); border-radius: 999px; background: color-mix(in srgb, var(--mauth-primary) 6%, var(--mauth-surface-1)); font-size: 11.5px; }
.tpl-slot-chip b { color: var(--mauth-text-mid); font-weight: 600; white-space: nowrap; }
.tpl-slot-chip code { color: var(--mauth-text-faint); font-family: var(--font-mono); font-size: 10.5px; }
.tpl-slot-card__block { flex: 0 0 220px; }
.tpl-slot-card__custom { flex: 0 0 130px; }
.tpl-slot-card__meta { color: var(--mauth-text-faint); font-size: 11px; }
.tpl-slot-card__meta code { color: var(--mauth-primary); font-size: 10.5px; }
.tpl-slot-card__meta b { color: var(--mauth-text-mid); font-weight: 600; }
.tpl-slot-card__sep { margin: 0 4px; }
.tpl-slot-card__hint { font-size: 11.5px; }
.tpl-slot-card__advanced { border-top: 1px dashed var(--mauth-border); margin-top: 5px; padding-top: 6px; }
.tpl-slot-card__advanced summary { cursor: pointer; font-size: 11px; color: var(--mauth-text-faint); list-style: none; user-select: none; }
.tpl-slot-card__advanced summary::-webkit-details-marker { display: none; }
.tpl-slot-card__advanced summary::before { content: '⚙ '; }
.tpl-slot-card__advanced[open] summary { color: var(--mauth-primary); margin-bottom: 6px; }
.tpl-slot-card__advanced > .tpl-check { margin-top: 6px; }
.tpl-field-row { display: grid; grid-template-columns: 120px 1fr 150px 1fr auto; gap: 6px; align-items: center; }
.tpl-sec-checks { display: flex; flex-wrap: wrap; gap: 8px; padding: 6px 0; }
.tpl-prompt { min-height: 150px; line-height: 1.6; }
.tpl-json { min-height: 420px; font-family: var(--font-mono); font-size: 12px; line-height: 1.55; }
.tpl-mono { font-family: var(--font-mono); font-size: 12px; }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }

/* 固定头部 / 固定封面 / 必填标记 */
.tpl-fixed { display: flex; flex-direction: column; gap: 8px; padding: 12px; border: 1px solid var(--mauth-border); border-radius: var(--mauth-radius-sm, 10px); background: var(--mauth-surface-2); }
.tpl-fixed__label { display: flex; align-items: baseline; gap: 8px; }
.tpl-fixed__label strong { font-size: 13px; }
.tpl-fixed__label em { font-size: 11px; font-style: normal; color: var(--mauth-text-faint); }
.tpl-fixed--cover { border-color: color-mix(in srgb, var(--mauth-primary) 30%, var(--mauth-border)); }
.tpl-req { color: var(--mauth-danger, #dc2626); font-weight: 700; }
.tpl-code-tip { display: block; margin-top: 3px; font-size: 10.5px; font-style: normal; color: var(--mauth-text-faint); }

/* 可拖拽槽位卡 */
.tpl-slot-card--drag { cursor: grab; }
.tpl-slot-card--drag:active { cursor: grabbing; }
.tpl-slot-card--dragging { opacity: 0.55; border-style: dashed; }
.tpl-slot-card--over { border-color: var(--mauth-primary); background: color-mix(in srgb, var(--mauth-primary) 8%, var(--mauth-surface-1)); }
.tpl-slot-card__drag { flex: 0 0 auto; color: var(--mauth-text-faint); font-size: 14px; user-select: none; }
.tpl-slot-card__config { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding: 4px 0; }
.tpl-slot-card__cfg { display: inline-flex; align-items: center; gap: 5px; font-size: 11px; color: var(--mauth-text-faint); }
.tpl-slot-card__cfg .input { width: auto; min-width: 120px; font-size: 11.5px; }

/* 模板积木编排（固定封面之外的 6 块） */
.tpl-blocks-edit { display: flex; flex-direction: column; gap: 6px; }
.tpl-blockrow {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 10px;
  border: 1px solid var(--mauth-border);
  border-radius: 8px;
  background: var(--mauth-surface-1);
  cursor: grab;
}
.tpl-blockrow:active { cursor: grabbing; }
.tpl-blockrow--dragging { opacity: 0.55; border-style: dashed; }
.tpl-blockrow--over {
  border-color: var(--mauth-primary);
  background: color-mix(in srgb, var(--mauth-primary) 8%, var(--mauth-surface-1));
}
.tpl-blockrow--off { opacity: 0.55; }
.tpl-blockrow__drag { flex: 0 0 auto; color: var(--mauth-text-faint); font-size: 14px; user-select: none; }
.tpl-blockrow__no { flex: 0 0 18px; font-size: 11px; color: var(--mauth-text-faint); }
.tpl-blockrow__toggle { flex: 0 0 auto; min-width: 152px; }
.tpl-blockrow__desc { flex: 1 1 auto; font-size: 11px; color: var(--mauth-text-faint); line-height: 1.4; }
.tpl-blockrow__flow { flex: 0 0 auto; width: 168px; font-size: 11.5px; padding: 3px 6px; }
.tpl-blockrow__remove { flex: 0 0 auto; color: var(--mauth-danger, #dc2626); }
.tpl-blockrow-add { display: flex; gap: 8px; align-items: center; margin-top: 4px; }
.tpl-blockrow-add .input { flex: 1 1 auto; }

/* 每块积木 + 行内槽位配置（原「④ 内容槽位」并入这里） */
.tpl-blockitem { display: flex; flex-direction: column; gap: 4px; }
.tpl-blockitem--off { opacity: 0.72; }

/* 积木库 */
.tpl-blocklib { display: flex; flex-direction: column; gap: 12px; padding: 16px 18px; }
.tpl-blocklib__head { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 12px; }
.tpl-blocklib__head h2 { margin: 0 0 4px; font-size: 16px; }
.tpl-blocklib__head p { margin: 0; max-width: 760px; font-size: 12px; line-height: 1.6; }
.tpl-blocklib__actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.tpl-blocklib__empty { padding: 24px 12px; text-align: center; color: var(--mauth-text-soft); font-size: 12.5px; }
.tpl-blocklib__grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 10px; }
.tpl-blockcard { display: flex; flex-direction: column; gap: 7px; padding: 12px; border: 1px solid var(--mauth-border); border-radius: var(--mauth-radius-sm, 10px); background: var(--mauth-surface-1); }
.tpl-blockcard--off { opacity: 0.6; }
.tpl-blockcard__head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
.tpl-blockcard__title { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.tpl-blockcard__title strong { font-size: 13.5px; }
.tpl-blockcard__title code { font-family: var(--font-mono); font-size: 10.5px; color: var(--mauth-text-faint); }
.tpl-blockcard__desc { margin: 0; font-size: 11.5px; color: var(--mauth-text-mid); line-height: 1.55; }
.tpl-blockcard__meta { display: flex; flex-wrap: wrap; gap: 10px; font-size: 11px; color: var(--mauth-text-faint); }
.tpl-blockcard__meta b { color: var(--mauth-text-mid); }
.tpl-blockcard__accept { font-family: var(--font-mono); font-size: 10px; color: var(--mauth-primary); word-break: break-all; }
.tpl-blockcard__foot { display: flex; flex-wrap: wrap; gap: 6px; margin-top: auto; padding-top: 8px; border-top: 1px solid var(--mauth-border); }

/* 弹窗遮罩 / 对话框（积木编辑、模板预览） */
.tpl-mask { font-size: 13px; }
.tpl-dialog { font-size: 13px; }
/* 积木设置从编辑弹窗里再开一层，必须压在它上面 */
.tpl-mask--settings { z-index: 4100; }
.tpl-settingsdialog { width: min(520px, 100%); max-height: 82dvh; display: flex; flex-direction: column; overflow: hidden; }
.tpl-blockdialog { width: min(880px, 100%); }
.tpl-tplpreview { width: min(980px, 100%); max-height: 90dvh; display: flex; flex-direction: column; overflow: hidden; }
.tpl-tplpreview__body { flex: 1 1 auto; min-height: 360px; overflow: auto; padding: 14px 18px; background: var(--mauth-surface-2); }
.tpl-tplpreview__frame { width: 100%; min-height: 520px; border: 1px solid var(--mauth-border); border-radius: var(--mauth-radius-sm, 10px); background: var(--mauth-surface-1); }
.tpl-previewdialog { width: min(880px, 100%); max-height: 88dvh; display: flex; flex-direction: column; overflow: hidden; }
.tpl-previewdialog__tabs { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 10px 18px; border-bottom: 1px solid var(--mauth-border); }
.tpl-previewdialog__hint { margin-left: auto; font-size: 11px; font-family: var(--font-mono); }
.tpl-previewdialog__body { flex: 1 1 auto; min-height: 260px; overflow: auto; padding: 14px 18px; background: var(--mauth-surface-2); }
.tpl-previewdialog__frame { width: 100%; min-height: 320px; border: 1px solid var(--mauth-border); border-radius: var(--mauth-radius-sm, 10px); background: var(--mauth-surface-1); }
.tpl-previewdialog__data { margin-top: 10px; font-size: 11px; color: var(--mauth-text-faint); }
.tpl-previewdialog__data summary { cursor: pointer; user-select: none; }
.tpl-previewdialog__data pre { margin: 8px 0 0; max-height: 180px; overflow: auto; padding: 10px; border-radius: var(--mauth-radius-sm, 9px); background: var(--mauth-surface-1); font: 11px/1.5 var(--font-mono); white-space: pre-wrap; word-break: break-all; }

@media (max-width: 820px) {
  .tpl-grid { grid-template-columns: minmax(0, 1fr); }
  .tpl-form__grid { grid-template-columns: minmax(0, 1fr); }
  .tpl-slot-card__head, .tpl-slot-card__body, .tpl-field-row { display: flex; flex-direction: column; align-items: stretch; }
  .tpl-slot-card__key, .tpl-slot-card__block, .tpl-slot-card__custom { flex: 1 1 auto; }
  .tpl-blocklib__grid { grid-template-columns: minmax(0, 1fr); }
}
</style>

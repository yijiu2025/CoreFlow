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
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { ThemeView } from 'skinsuite/vue';
import { buildBlockDisplayPreview, buildBlockEditorPreview, buildPreviewData } from '@/utils/block-preview';
import { buildTemplateDisplayPreview } from '@/utils/template-preview';
import {
  createBlock,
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
import type { VaultBlock, VaultTemplate } from '@/api/types';
import { MARKDOWN_BLOCK, ROLE_GROUPS, ROLE_META, ROLES, roleBlock, roleLabel } from '@/constants/vault';
import { useRenderDevice } from '@/views/device/useRenderDevice';
import { useSessionStore } from '@/stores/session';
import type { OptionItem, RoleBlockOption, RoleGroupOption, TemplatesViewContext } from '@/theme/views/templates';

const router = useRouter();
const device = useRenderDevice();
const session = useSessionStore();

const allTemplates = ref<VaultTemplate[]>([]);
const serverCanManage = ref(false);
const canManage = computed(() => serverCanManage.value || session.canManageTemplates);
const loading = ref(true);
const error = ref('');
const notice = ref('');
const busyCode = ref('');

const showDisabled = ref(false);
const keyword = ref('');

/* ── 积木库 ──────────────────────────────────────────────────────────── */
const allBlocks = ref<VaultBlock[]>([]);
const serverCanManageBlocks = ref(false);
const canManageBlocks = computed(() => serverCanManageBlocks.value || session.canManageTemplates);
const blockBusyCode = ref('');
const showDisabledBlocks = ref(false);

const blocks = computed(() => {
  return allBlocks.value.filter(block => showDisabledBlocks.value || block.enabled !== false);
});

/** 积木编辑器草稿：新建时给一套完整默认值 */
function emptyBlock(): VaultBlock {
  return {
    code: '',
    name: '',
    description: '',
    groupId: 'other',
    accept: '',
    ui: 'any',
    renderer: 'files',
    editor: {},
    display: {},
    codeHtml: '',
    source: 'custom',
    installed: true,
    dbId: null,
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

const FIELD_TYPE_OPTIONS: readonly OptionItem[] = [
  { value: 'string', label: '单行文本 (string)' },
  { value: 'number', label: '数值 (number)' },
  { value: 'boolean', label: '开关 (boolean)' },
  { value: 'color', label: '颜色 (color)' },
  { value: 'enum', label: '枚举下拉 (enum)' },
  { value: 'array', label: '文本列表 (array)' },
  { value: 'object', label: 'JSON 对象 (object)' }
];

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
const DEFAULT_TEMPLATE_BLOCKS: NonNullable<VaultTemplate['blocks']> = [
  { code: 'layout-overview', enabled: true, order: 1 },
  { code: 'layout-specbar', enabled: true, order: 2 },
  { code: 'layout-structure', enabled: true, order: 3 },
  { code: 'layout-prompt', enabled: true, order: 4 },
  { code: 'layout-files', enabled: true, order: 5 },
  { code: 'layout-meta', enabled: true, order: 6 }
];

function emptyTemplate(): VaultTemplate {
  return {
    code: '',
    name: '',
    description: '',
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
    metaFields: tpl.metaFields ?? [],
    detailSections: tpl.detailSections ?? DETAIL_SECTION_OPTIONS.map(o => o.value),
    aiPrompt: tpl.aiPrompt ?? '',
    editorUi: tpl.editorUi ?? null,
    displayUi: tpl.displayUi ?? null,
    blocks: tpl.blocks ?? DEFAULT_TEMPLATE_BLOCKS.map(item => ({ ...item }))
  };
}

const templates = computed(() => {
  const q = keyword.value.trim().toLowerCase();
  return allTemplates.value.filter(tpl => {
    if (!showDisabled.value && !tpl.enabled) return false;
    if (!q) return true;
    return (
      tpl.code.toLowerCase().includes(q) ||
      tpl.name.toLowerCase().includes(q) ||
      (tpl.description || '').toLowerCase().includes(q)
    );
  });
});

async function reload(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    const res = await fetchTemplates(true);
    allTemplates.value = res.templates;
    serverCanManage.value = res.canManage;
  } catch (err) {
    error.value = err instanceof Error ? err.message : '加载模板列表失败';
  } finally {
    loading.value = false;
  }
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

function openBlockCreate(): void {
  blockEditorMode.value = 'create';
  blockDraft.value = emptyBlock();
  blockError.value = '';
  blockEditorOpen.value = true;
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
  if (blockEditorMode.value === 'create' && !/^[a-z0-9][a-z0-9_-]{1,63}$/.test(draft.code.trim())) {
    blockError.value = '积木编码只能是小写字母/数字/短横线（2-64 位）';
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
      accept: draft.accept?.trim() ?? '',
      ui: draft.ui,
      renderer: draft.renderer,
      editor: draft.editor ?? {},
      display: draft.display ?? {},
      codeHtml: draft.codeHtml ?? '',
      enabled: draft.enabled,
      sortOrder: Number(draft.sortOrder) || 0
    };
    if (blockEditorMode.value === 'create') {
      await createBlock({ ...payload, code: draft.code.trim() });
      notice.value = `积木「${payload.name}」已创建`;
    } else {
      await updateBlock(draft.code, payload);
      notice.value = `积木「${payload.name}」已更新`;
    }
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
      ? `还原内置积木「${block.name}」为未安装状态？你改过的配置会丢失。`
      : `确定删除自定义积木「${block.name}」(${block.code})？已引用它的模板槽位不会自动删除。`;
  if (!window.confirm(tip)) return;
  blockBusyCode.value = block.code;
  error.value = '';
  try {
    const res = await deleteBlock(block.code);
    notice.value = res.action === 'uninstalled' ? `已还原内置积木「${block.name}」` : `已删除积木「${block.name}」`;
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
/** 打开时深拷贝草稿，避免预览期间的输入过程反复重建 iframe */
const tplPreviewDraft = ref<VaultTemplate | null>(null);

function openTemplatePreview(): void {
  // JSON 模式下先同步草稿，避免预览到上一次可视化编辑的旧内容
  if (editorTab.value === 'json' && !syncDraftFromJson()) return;
  const draft = JSON.parse(JSON.stringify(editorDraft.value)) as VaultTemplate;
  tplPreviewDraft.value = draft;
  tplPreviewOpen.value = true;
}

function closeTemplatePreview(): void {
  tplPreviewOpen.value = false;
}

const tplPreviewSrc = computed(() =>
  tplPreviewOpen.value && tplPreviewDraft.value
    ? buildTemplateDisplayPreview(tplPreviewDraft.value, allBlocks.value)
    : ''
);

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
    editorDraft.value = {
      ...emptyTemplate(),
      ...parsed,
      // JSON 模式里允许改编码；没写 code 时保留当前草稿值
      code: String(parsed.code || editorDraft.value.code || ''),
      slots: Array.isArray(parsed.slots) ? parsed.slots : [],
      metaFields: Array.isArray(parsed.metaFields) ? parsed.metaFields : [],
      defaults: parsed.defaults ?? { tags: [], visibility: 'private', meta: {} },
      detailSections: Array.isArray(parsed.detailSections)
        ? parsed.detailSections
        : DETAIL_SECTION_OPTIONS.map(o => o.value),
      blocks: Array.isArray(parsed.blocks) ? parsed.blocks : DEFAULT_TEMPLATE_BLOCKS.map(item => ({ ...item }))
    };
    sanitizeDraftBlocks();
    editorError.value = '';
    return true;
  } catch (err) {
    editorError.value = `JSON 格式有误：${err instanceof Error ? err.message : String(err)}`;
    return false;
  }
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
  editorDraft.value.blocks = list.filter(item => alive.has(item.code));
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
  editorDraft.value = JSON.parse(JSON.stringify(tpl)) as VaultTemplate;
  // 老模板没有 blocks：编辑时补出默认 6 积木，保存即升级到新编排
  if (!editorDraft.value.blocks?.length) {
    editorDraft.value.blocks = DEFAULT_TEMPLATE_BLOCKS.map(item => ({ ...item }));
  }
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
      metaFields: draft.metaFields ?? [],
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
    await reload();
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
    await reload();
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
    await reload();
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
    await reload();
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
  roleOptions: ROLE_OPTIONS,
  roleGroups: ROLE_GROUPS_OPTIONS,
  markdownBlock: MARKDOWN_BLOCK_OPTION,
  customBlock: CUSTOM_BLOCK_OPTION,
  fieldTypeOptions: FIELD_TYPE_OPTIONS,
  detailSectionOptions: DETAIL_SECTION_OPTIONS,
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
};

onMounted(() => {
  void reload();
  void reloadBlocks();
});
</script>

<template>
  <ThemeView page="templates" :device="device" :ctx="ctx" scope="inherit" />
</template>

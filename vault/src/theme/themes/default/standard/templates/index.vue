<script setup lang="ts">
/**
 * 模板管理 · 版式（装配页）
 *
 * 本文件只做装配：页头 / 工具条 / 模板列表 / 积木库 / 三个弹窗各自独立成组件
 * （`components/*.vue`），本文件持有「工作台视图切换」与「表格数据调用」的胶水，
 * 不含表单或列表 DOM。数据与请求全部来自 `ctx`。
 *
 * @author yijiu2025
 * @since 2026-12-11
 */
import { computed, ref } from 'vue';
import type { TemplatesViewContext } from '@/theme/views/templates';
import type { VaultBlock, VaultTemplate } from '@/api/types';
import { useDialogChrome } from '@/utils/useTemplateDialogs';
import TemplatesHeader from './components/TemplatesHeader.vue';
import TemplatesToolbar from './components/TemplatesToolbar.vue';
import TemplateListPanel from './components/TemplateListPanel.vue';
import TemplateEditorDialog from './components/TemplateEditorDialog.vue';
import BlockEditorDialog from './components/BlockEditorDialog.vue';
import BlockPreviewDialog from './components/BlockPreviewDialog.vue';
import TemplatePreviewDialog from './components/TemplatePreviewDialog.vue';
import BlockLibrary from './BlockLibrary.vue';

/* ── 1. Props & Context ──────────────────────────────────────────────── */

const props = defineProps<{ ctx: TemplatesViewContext }>();

const {
  templates,
  loading,
  error,
  canManage,
  showDisabled,
  keyword,
  page,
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
} = props.ctx;

/* ── 2. 工作台视图切换 ───────────────────────────────────────────────── */

type WorkbenchTab = 'templates' | 'blocks';
const workbenchTab = ref<WorkbenchTab>('templates');

/** 顶部统计：模板数、积木数、绑定关系数 */
const statTemplates = computed(() => total.value || templates.value.length);
const statBlocks = computed(() => allBlocks.value.length);
const statBindings = computed(() => templates.value.reduce((sum, tpl) => sum + (tpl.blocks?.length ?? 0), 0));

/** 积木启用率：分母取全库（含停用），不随「显示已停用」筛选变化 */
const blockEnabledCount = computed(() => allBlocks.value.filter(b => b.enabled !== false).length);
/** 积木来源构成（积木视图页头数据）：内置 / 自定义 */
const builtinBlockCount = computed(() => allBlocks.value.filter(b => b.source === 'builtin').length);
const customBlockCount = computed(() => allBlocks.value.filter(b => b.source === 'custom').length);

/**
 * 积木库（全部已装/内置积木）按编码索引，供模板卡片显示真实名字
 *
 * @param code 积木编码
 * @returns 积木名，未命中回退编码
 */
function rowBlockName(code: string): string {
  return (allBlocks.value ?? []).find(b => b.code === code)?.name || code;
}

/* ── 3. 工具条刷新 / 导入 ─────────────────────────────────────────────── */

/** 工具条刷新：按当前视图刷新对应数据，并驱动图标旋转 */
const blocksRefreshing = ref(false);
const activeRefreshing = computed(() => (workbenchTab.value === 'templates' ? loading.value : blocksRefreshing.value));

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

async function onImport(text: string, allowOverwrite: boolean): Promise<void> {
  await importFromJsonText(text, allowOverwrite);
}

/** JSON 源码编辑态文本：textarea 输入写回宿主 Ref */
function onUpdateJson(value: string): void {
  editorJson.value = value;
}

/** 模板编辑弹窗里点积木「预览」：交给宿主打开积木预览 */
function onPreviewBlock(block: VaultBlock): void {
  openBlockPreview(block);
}

/* ── 4. 弹窗通用行为（Esc + 滚动锁） ─────────────────────────────────── */

useDialogChrome({
  blockEditorOpen,
  editorOpen,
  blockPreviewOpen,
  tplPreviewOpen,
  closeBlockEditor,
  closeEditor,
  closeBlockPreview,
  closeTemplatePreview
});
</script>

<template>
  <div class="tw" data-mauth-view="default">
    <TemplatesHeader
      :workbench-tab="workbenchTab"
      :stat-templates="statTemplates"
      :stat-blocks="statBlocks"
      :stat-bindings="statBindings"
      :block-enabled-count="blockEnabledCount"
      :builtin-block-count="builtinBlockCount"
      :custom-block-count="customBlockCount"
      :can-manage="canManage"
      :notice="notice"
      :error="error"
      @create="openCreate"
      @import="onImport"
    />

    <section class="tw-board" aria-label="模板与积木工作台">
      <TemplatesToolbar
        :workbench-tab="workbenchTab"
        :stat-templates="statTemplates"
        :stat-blocks="statBlocks"
        :keyword="keyword"
        :show-disabled="showDisabled"
        :show-disabled-blocks="showDisabledBlocks"
        :refreshing="activeRefreshing"
        @update:workbench-tab="val => (workbenchTab = val)"
        @update:keyword="val => (keyword = val)"
        @update:show-disabled="val => (showDisabled = val)"
        @update:show-disabled-blocks="val => (showDisabledBlocks = val)"
        @refresh="refreshActive"
      />

      <!-- 模板视图 -->
      <TemplateListPanel
        v-show="workbenchTab === 'templates'"
        :templates="templates"
        :loading="loading"
        :can-manage="canManage"
        :show-disabled="showDisabled"
        :keyword="keyword"
        :page="page"
        :total="total"
        :total-pages="totalPages"
        :busy-code="busyCode"
        :row-block-name="rowBlockName"
        @create="openCreate"
        @goto-page="gotoPage"
        @use="useTemplate"
        @export="tpl => exportTemplate(tpl as VaultTemplate)"
        @edit="tpl => openEdit(tpl as VaultTemplate)"
        @duplicate="tpl => openDuplicate(tpl as VaultTemplate)"
        @toggle="tpl => toggleEnabled(tpl as VaultTemplate)"
        @remove="tpl => removeTemplate(tpl as VaultTemplate)"
      />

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

    <TemplateEditorDialog
      v-if="editorOpen"
      :mode="editorMode"
      :draft="editorDraft"
      :json="editorJson"
      :tab="editorTab"
      :saving="editorSaving"
      :error="editorError"
      :all-blocks="allBlocks"
      @close="closeEditor"
      @save="saveEditor"
      @switch-tab="switchEditorTab"
      @update:json="onUpdateJson"
      @preview="openTemplatePreview"
      @preview-block="onPreviewBlock"
    />

    <BlockEditorDialog
      v-if="blockEditorOpen"
      :mode="blockEditorMode"
      :draft="blockDraft"
      :saving="blockSaving"
      :error="blockError"
      @close="closeBlockEditor"
      @save="saveBlockEditor"
      @preview="openBlockPreview"
    />

    <BlockPreviewDialog v-if="blockPreviewOpen" :block="blockPreviewBlock" @close="closeBlockPreview" />

    <TemplatePreviewDialog
      v-if="tplPreviewOpen"
      :draft="editorDraft"
      :all-blocks="allBlocks"
      @close="closeTemplatePreview"
    />
  </div>
</template>

<style scoped src="./styles/base.css"></style>

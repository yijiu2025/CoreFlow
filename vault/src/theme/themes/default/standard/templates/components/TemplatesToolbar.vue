<script setup lang="ts">
/**
 * 模板管理 · 工具条（视图切换 + 搜索 / 显示已停用 / 刷新）
 *
 * 从 `standard/templates/index.vue` 拆出：模板视图与积木视图共用一条工具条，
 * 搜索与「显示已停用」按视图分别绑定；刷新按当前视图触发对应数据源。
 *
 * @author yijiu2025
 * @since 2026-12-17
 */
import BlockIcon from '@/components/BlockIcon.vue';

/* ── 1. Props & Emits ────────────────────────────────────────────────── */

defineProps<{
  workbenchTab: 'templates' | 'blocks';
  statTemplates: number;
  statBlocks: number;
  keyword: string;
  showDisabled: boolean;
  showDisabledBlocks: boolean;
  refreshing: boolean;
}>();

const emit = defineEmits<{
  (e: 'update:workbenchTab', value: 'templates' | 'blocks'): void;
  (e: 'update:keyword', value: string): void;
  (e: 'update:showDisabled', value: boolean): void;
  (e: 'update:showDisabledBlocks', value: boolean): void;
  /** 刷新当前视图数据 */
  (e: 'refresh'): void;
}>();

/** 包装 emit 以便模板里直接 v-model（解构 props 后不能直接赋值） */
function setKeyword(value: string): void {
  emit('update:keyword', value);
}
function setShowDisabled(value: boolean): void {
  emit('update:showDisabled', value);
}
function setShowDisabledBlocks(value: boolean): void {
  emit('update:showDisabledBlocks', value);
}
function setTab(value: 'templates' | 'blocks'): void {
  emit('update:workbenchTab', value);
}

/** 积木视图「显示已停用」：显式写回，避免 v-model 在解构引用上歧义 */
function onToggleDisabledBlocks(event: Event): void {
  setShowDisabledBlocks((event.target as HTMLInputElement).checked);
}
</script>

<template>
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
        @click="setTab('templates')"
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
        @click="setTab('blocks')"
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
          :value="keyword"
          type="search"
          placeholder="搜索模板名、编码或说明"
          aria-label="搜索模板名、编码或说明"
          @input="setKeyword(($event.target as HTMLInputElement).value)"
        />
      </label>

      <label v-if="workbenchTab === 'templates'" class="tw-toggle" title="勾选后一并显示已停用的模板，不会改动模板状态">
        <input
          :checked="showDisabled"
          type="checkbox"
          @change="setShowDisabled(($event.target as HTMLInputElement).checked)"
        />
        <span>显示已停用</span>
      </label>
      <label v-else class="tw-toggle" title="勾选后在列表中一并显示已停用的积木，不会改动积木状态">
        <input :checked="showDisabledBlocks" type="checkbox" @change="onToggleDisabledBlocks" />
        <span>显示已停用</span>
      </label>

      <button
        class="tw-refresh"
        :class="{ 'tw-refresh--busy': refreshing }"
        type="button"
        :disabled="refreshing"
        aria-label="刷新当前视图数据"
        title="刷新"
        @click="emit('refresh')"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M21 12a9 9 0 1 1-2.64-6.36"></path>
          <path d="M21 4v4h-4"></path>
        </svg>
      </button>
    </div>
  </div>
</template>

<style scoped src="../styles/toolbar.css"></style>

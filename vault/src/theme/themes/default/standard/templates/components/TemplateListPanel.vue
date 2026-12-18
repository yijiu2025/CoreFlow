<script setup lang="ts">
/**
 * 模板管理 · 模板列表面板（加载 / 空态 / 模板卡片网格 / 分页）
 *
 * 从 `standard/templates/index.vue` 拆出：只消费宿主上下文里的模板清单、
 * 分页与忙碌态，动作全部向上抛出。模板卡片由 `TemplateCard.vue` 渲染。
 *
 * @author yijiu2025
 * @since 2026-12-17
 */
import BlockIcon from '@/components/BlockIcon.vue';
import TemplateCard from '../TemplateCard.vue';
import type { VaultTemplate } from '@/api/types';

/* ── 1. Props & Emits ────────────────────────────────────────────────── */

const props = defineProps<{
  templates: VaultTemplate[];
  loading: boolean;
  canManage: boolean;
  showDisabled: boolean;
  keyword: string;
  page: number;
  total: number;
  totalPages: number;
  busyCode: string | null;
  rowBlockName: (code: string) => string;
}>();

const emit = defineEmits<{
  (e: 'create'): void;
  (e: 'goto-page', page: number): void;
  (e: 'use', code: string): void;
  (e: 'export', tpl: VaultTemplate): void;
  (e: 'edit', tpl: VaultTemplate): void;
  (e: 'duplicate', tpl: VaultTemplate): void;
  (e: 'toggle', tpl: VaultTemplate): void;
  (e: 'remove', tpl: VaultTemplate): void;
}>();

/** 是否处于「有关键词/显示已停用筛选」态（决定空态文案） */
const filtered = () => Boolean(props.keyword.trim() || props.showDisabled);
</script>

<template>
  <div id="tpl-panel-templates" class="tw-panel" role="tabpanel" aria-labelledby="tw-tab-templates">
    <div v-if="loading && !templates.length" class="tw-state" role="status">
      <span class="tw-spinner" aria-hidden="true"></span>
      <p>正在读取模板清单…</p>
    </div>
    <div v-else-if="!templates.length" class="tw-state">
      <span class="tw-state__icon"><BlockIcon name="file-json" :size="24" /></span>
      <template v-if="filtered()">
        <strong>没有匹配的模板</strong>
        <p>换个关键词试试，或清空搜索与「显示已停用」筛选。</p>
      </template>
      <template v-else>
        <strong>还没有模板</strong>
        <p>模板决定一条内容用哪些积木。先建一个模板，再把积木编排进去。</p>
      </template>
      <button v-if="canManage" class="btn btn--primary btn--sm" type="button" @click="emit('create')">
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
        @use="code => emit('use', code)"
        @export="tpl => emit('export', tpl)"
        @edit="tpl => emit('edit', tpl)"
        @duplicate="tpl => emit('duplicate', tpl)"
        @toggle="tpl => emit('toggle', tpl)"
        @remove="tpl => emit('remove', tpl)"
      />
    </div>

    <nav v-if="totalPages > 1" class="tw-pager" aria-label="模板分页">
      <span class="tw-pager__info">共 {{ total }} 个模板 · 第 {{ page }} / {{ totalPages }} 页</span>
      <div class="tw-pager__nav">
        <button
          class="tw-page tw-page--step"
          type="button"
          :disabled="page <= 1 || loading"
          @click="emit('goto-page', page - 1)"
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
          @click="emit('goto-page', n)"
        >
          {{ n }}
        </button>
        <button
          class="tw-page tw-page--step"
          type="button"
          :disabled="page >= totalPages || loading"
          @click="emit('goto-page', page + 1)"
        >
          下一页
        </button>
      </div>
    </nav>
  </div>
</template>

<style scoped src="../styles/results.css"></style>
<style scoped src="../styles/dialog-base.css"></style>

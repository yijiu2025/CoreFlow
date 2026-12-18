<script setup lang="ts">
/**
 * 新建入库 · 页头（模式切换 + 清空按钮）
 *
 * 模式切换是「新建内容 / 新建目录」两个互斥 tab（`role="tablist"`）；
 * 清空按钮文案随模式变化（目录模式清空目录表单，内容模式清空重来）。
 *
 * @author yijiu2025
 * @since 2026-12-17
 */
import type { CreateViewContext } from '@/theme/views/new';

const props = defineProps<{
  ctx: CreateViewContext;
  /** 当前模式（`content` | `directory`） */
  mode: 'content' | 'directory';
}>();

const emit = defineEmits<{
  /** 切换模式 */
  (e: 'set-mode', mode: 'content' | 'directory'): void;
  /** 清空当前模式的表单 */
  (e: 'reset'): void;
}>();

/** 按钮是否因业务忙而禁用 */
function resetDisabled(): boolean {
  return props.ctx.busy.value || props.ctx.dirBusy.value;
}
</script>

<template>
  <div class="page-head">
    <div>
      <h1>入库 / 新建</h1>
    </div>
    <div class="make__head-right">
      <div class="make__modes" role="tablist" aria-label="新建类型">
        <button
          class="make__mode"
          :class="{ 'make__mode--on': mode === 'content' }"
          type="button"
          role="tab"
          :aria-selected="mode === 'content'"
          @click="emit('set-mode', 'content')"
        >
          新建内容
        </button>
        <button
          class="make__mode"
          :class="{ 'make__mode--on': mode === 'directory' }"
          type="button"
          role="tab"
          :aria-selected="mode === 'directory'"
          @click="emit('set-mode', 'directory')"
        >
          新建目录
        </button>
      </div>
      <button class="btn btn--ghost btn--sm" type="button" :disabled="resetDisabled()" @click="emit('reset')">
        {{ mode === 'directory' ? '清空目录表单' : '清空重来' }}
      </button>
    </div>
  </div>
</template>

<style scoped src="../styles/header.css"></style>

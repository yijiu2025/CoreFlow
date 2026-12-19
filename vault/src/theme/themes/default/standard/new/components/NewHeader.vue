<script setup lang="ts">
/**
 * 新建入库 · 页头（清空按钮）
 *
 * 目录创建已并入存放路径区的「+ 新增」模态框（公用 CollectionCreateDialog），
 * 页头不再有「新建内容 / 新建目录」模式切换，只留清空按钮。
 *
 * @author yijiu2025
 * @since 2026-12-17
 */
import type { CreateViewContext } from '@/theme/views/new';

defineProps<{ ctx: CreateViewContext }>();

const emit = defineEmits<{
  /** 清空当前模式的表单 */
  (e: 'reset'): void;
}>();
</script>

<template>
  <div class="page-head">
    <div>
      <h1>入库 / 新建</h1>
    </div>
    <div class="make__head-right">
      <button class="btn btn--ghost" type="button" :disabled="ctx.busy.value" @click="emit('reset')">清空重来</button>
    </div>
  </div>
</template>

<style scoped src="../styles/header.css"></style>

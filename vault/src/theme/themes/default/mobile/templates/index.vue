<script setup lang="ts">
/**
 * 模板管理 · 手机端版式 —— 转发 standard 实现
 *
 * @author yijiu2025
 * @since 2026-12-11
 */
import Base from '../../standard/templates/index.vue';
import type { TemplatesViewContext } from '@/theme/views/templates';

defineProps<{ ctx: TemplatesViewContext }>();
</script>

<template>
  <div class="device-view-alias" data-mauth-view="default">
    <Base :ctx="ctx" />
  </div>
</template>

<style scoped>
.device-view-alias {
  display: contents;
}
</style>

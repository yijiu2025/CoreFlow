<script setup lang="ts">
/**
 * 集合管理 · **手机端**版式 —— 转发 standard 的那一份
 *
 * 窄屏下行内动作折到第二行、拇指区变大，都在 standard 版式的媒体查询里。
 *
 * @author yijiu2025
 * @since 2026-12-07
 */
import Base from '../../standard/collections/index.vue';
import type { CollectionsViewContext } from '@/theme/views/collections';

defineProps<{ ctx: CollectionsViewContext }>();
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

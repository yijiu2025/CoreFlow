<script setup lang="ts">
/**
 * 条目详情 · **手机端**版式 —— 转发 standard 的那一份
 *
 * 窄屏下的两列折叠、文件行改三行堆叠都在 standard 版式的媒体查询里（理由见
 * `mobile/library/index.vue` 的注释）。
 *
 * @author yijiu2025
 * @since 2026-12-07
 */
import Base from '../../standard/item/index.vue';
import type { ItemViewContext } from '@/theme/views/item';

defineProps<{ ctx: ItemViewContext }>();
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

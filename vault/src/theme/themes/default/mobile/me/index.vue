<script setup lang="ts">
/**
 * 个人中心 · **手机端**版式 —— 转发 standard 的那一份
 *
 * 单列堆叠、设备行折行、按钮进拇指区，都在 standard 版式的媒体查询里。
 *
 * @author yijiu2025
 * @since 2026-12-08
 */
import Base from '../../standard/me/index.vue';
import type { MeViewContext } from '@/theme/views/me';

defineProps<{ ctx: MeViewContext }>();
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

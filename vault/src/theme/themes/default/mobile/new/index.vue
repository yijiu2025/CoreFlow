<script setup lang="ts">
/**
 * 上传 / 新建 · **手机端**版式 —— 转发 standard 的那一份
 *
 * 窄屏下双列改单列、提交条贴底，都在 standard 版式的媒体查询里。
 *
 * @author yijiu2025
 * @since 2026-12-07
 */
import Base from '../../standard/new/index.vue';
import type { CreateViewContext } from '@/theme/views/new';

defineProps<{ ctx: CreateViewContext }>();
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

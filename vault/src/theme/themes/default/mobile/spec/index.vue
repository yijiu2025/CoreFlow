<script setup lang="ts">
/**
 * AI 入库规范 · **手机端**版式 —— 转发 standard 的那一份
 *
 * 表格在窄屏下横向滚动（`overflow-x: auto` 写在 standard 里），所以这里没有手机端
 * 独有的排版；转发只为了让 `<ThemeView page="spec" :device="'mobile'">` 有落点。
 *
 * @author yijiu2025
 * @since 2026-12-08
 */
import Base from '../../standard/spec/index.vue';
import type { SpecViewContext } from '@/theme/views/spec';

defineProps<{ ctx: SpecViewContext }>();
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

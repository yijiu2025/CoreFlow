<script setup lang="ts">
/**
 * 库浏览 · **手机端**版式 —— 转发 standard 的那一份
 *
 * 手机端与桌面端的差别只在"筛选栏变抽屉、网格变两列"，这些已经是 standard 版式里的
 * 媒体查询（断点 820 与 `useRenderDevice` 同值）。复制一份 DOM 只会多一个漂移点。
 *
 * 设备目录仍必须存在：`<ThemeView :device>` 按 `<包>/<设备>/<页>/index.vue` 查找，
 * 缺目录 = 该设备白屏（oauth21 的 mini 转发同法）。
 *
 * @author yijiu2025
 * @since 2026-12-07
 */
import Base from '../../standard/library/index.vue';
import type { LibraryViewContext } from '@/theme/views/library';

defineProps<{ ctx: LibraryViewContext }>();
</script>

<template>
  <!-- display: contents：本层只携带版式身份，不生成盒子、不影响布局 -->
  <div class="device-view-alias" data-mauth-view="default">
    <Base :ctx="ctx" />
  </div>
</template>

<style scoped>
.device-view-alias {
  display: contents;
}
</style>

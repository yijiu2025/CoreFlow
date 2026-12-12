<script setup lang="ts">
/**
 * 登录页 · **手机端**版式 —— 转发 standard 的那一份
 *
 * 窄屏下收成单列、隐藏卖点列表，这些已经是 standard 版式里的媒体查询
 * （断点 1080 / 820 与 `useRenderDevice` 同值）。复制一份 DOM 只会多一个漂移点。
 *
 * 设备目录仍必须存在：`<ThemeView :device>` 按 `<包>/<设备>/<页>/index.vue` 查找，
 * 缺目录 = 该设备白屏。
 *
 * @author yijiu2025
 * @since 2026-12-08
 */
import Base from '../../standard/login/index.vue';
import type { LoginViewContext } from '@/theme/views/login';

defineProps<{ ctx: LoginViewContext }>();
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

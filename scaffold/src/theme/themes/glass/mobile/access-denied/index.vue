<script setup lang="ts">
/**
 * glass · mobile · access-denied 版式（转发）
 *
 * 本包在这一页不复制业务 DOM —— 沿用 default 的实现，视觉由玻璃统一组件层接管。
 * 转发层只携带本包身份（data-mauth-view = glass），配色按 scope=inherit 继承 admin 壳。
 * 必须存在这个文件：版式 ≡ 包名，缺文件时 ThemeView 会回退内置包并把配色也带回退。
 *
 * @author yijiu2025
 * @since 2026-12-04
 */
import Base from '../../../default/mobile/access-denied/index.vue';
import type { AccessDeniedViewContext } from '@/theme/views/access-denied';

defineProps<{ ctx: AccessDeniedViewContext }>();
</script>

<template>
  <div class="device-view-alias" data-mauth-view="glass">
    <Base :ctx="ctx" />
  </div>
</template>

<style scoped>
.device-view-alias {
  display: contents;
}
</style>

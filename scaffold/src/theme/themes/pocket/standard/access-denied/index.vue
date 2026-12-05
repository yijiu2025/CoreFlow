<script setup lang="ts">
/**
 * pocket · standard · access-denied 版式（转发）
 *
 * pocket 是移动优先版式包，桌面端没有自己的视觉语言；沿用珍珠玻璃实现，
 * 但**必须存在这个文件**：版式 ≡ 包名，缺文件时 ThemeView 会回退到内置包，
 * 连带配色归属也跟着回退（「换了主题反而变蓝」就是这么来的）。
 *
 * props 契约与 default/standard 同源（theme/views/<page>），改契约时两侧同步。
 *
 * @author yijiu2025
 * @since 2026-12-03
 */
import Base from '../../../default/standard/access-denied/index.vue';
import type { AccessDeniedViewContext } from '@/theme/views/access-denied';

defineProps<{ ctx: AccessDeniedViewContext }>();
</script>

<template>
  <!-- display:contents：本层只为携带版式身份（data-mauth-view = 包名），不生成盒子 -->
  <div class="device-view-alias" data-mauth-view="pocket">
    <Base :ctx="ctx" />
  </div>
</template>

<style scoped>
.device-view-alias {
  display: contents;
}
</style>

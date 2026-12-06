<script setup lang="ts">
/**
 * pocket · mobile · 个人资料版式
 *
 * 这一页不再转发珍珠玻璃(default)的老 DOM —— 那样微信版进来仍是老界面。
 * 改为复用 glass 已上线的新版版式（通顶封面 + 居中大头像 + 行式字段卡）；
 * 配色仍走 pocket 自己的 --mauth-* 令牌，换主题不会串色。
 * **必须存在这个文件** —— 版式 ≡ 包名，缺文件时 `<ThemeView>` 会回退到内置包
 * 的版式，连带配色归属也跟着回退（「换了主题反而变蓝」就是这么来的）。
 *
 * @author yijiu2025
 * @since 2026-12-06
 */
import Base from '../../../glass/mobile/profile/index.vue';
import type { ProfileViewContext } from '@/theme/views/profile';

defineProps<{ ctx: ProfileViewContext }>();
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

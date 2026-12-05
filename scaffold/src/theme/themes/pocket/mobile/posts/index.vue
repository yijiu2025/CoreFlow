<script setup lang="ts">
/**
 * pocket · mobile · 岗位管理版式（转发）
 *
 * 这个包在岗位页上没有自己的视觉语言，沿用珍珠玻璃的实现；**必须存在这个文件** ——
 * 版式 ≡ 包名，某包在某设备上没有版式时 `<ThemeView>` 会回退到内置包的版式，
 * 连带配色归属也跟着回退（「换了主题反而变蓝」就是这么来的）。
 *
 * @author yijiu2025
 * @since 2026-11-15
 */
import Base from '../../../default/mobile/posts/index.vue';
import type { PostsViewContext } from '@/theme/views/posts';

defineProps<{ ctx: PostsViewContext }>();
</script>

<template>
  <!--
    display:contents：本层只为携带版式身份（data-mauth-view = 包名），不生成盒子。
    图谱视图（岗位阶梯）由 standard 版式按 device === 'mobile' 传 compact 给
    PostLadder：去掉桌面 minWidth 撑宽、阶梯卡改为底部读数卡，窄屏可用。
  -->
  <div class="device-view-alias" data-mauth-view="pocket" data-graph-view="pocket-mobile">
    <Base :ctx="ctx" />
  </div>
</template>

<style scoped>
.device-view-alias {
  display: contents;
}
</style>

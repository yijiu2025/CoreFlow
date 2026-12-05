<script setup lang="ts">
/**
 * pocket · mobile · 角色管理版式（转发）
 *
 * 这个包在这一页没有自己的视觉语言，沿用珍珠玻璃的实现；**必须存在这个文件** ——
 * 版式 ≡ 包名，某包在某设备上没有版式时 `<ThemeView>` 会回退到内置包的版式，
 * 连带配色归属也跟着回退（「换了主题反而变蓝」就是这么来的）。
 *
 * @author yijiu2025
 * @since 2026-11-15
 */
import Base from '../../../default/mobile/roles/index.vue';
import type { RolesViewContext } from '@/theme/views/roles';

defineProps<{ ctx: RolesViewContext }>();
</script>

<template>
  <!--
    display:contents：本层只为携带版式身份（data-mauth-view = 包名），不生成盒子。
    图谱视图（授权溯源）由 standard 版式按 device === 'mobile' 传 compact 给
    PermissionTrace：右侧满高卡改为底部横向卡、舞台限高，窄屏可用。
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

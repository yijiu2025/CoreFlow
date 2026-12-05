<script setup lang="ts">
/**
 * glass · mobile · 登录版式（转发）
 *
 * 登录页沿用 default 的版式（苹果玻璃风格本就源自珍珠玻璃），配色由本包的
 * `mobile/login/colors/*` 单独提供（登录页不走 scope=inherit，自成配色作用域）。
 * 本文件存在只为满足「包 × 设备 × 页面」目录口径，缺文件会回退内置包连带配色回退。
 *
 * @author yijiu2025
 * @since 2026-12-04
 */
import StandardLogin from '../../../default/mobile/login/index.vue';
import type { LoginViewProps } from '@/theme/views/login';

defineProps<LoginViewProps>();
</script>

<template>
  <StandardLogin :ctx="ctx" />
</template>

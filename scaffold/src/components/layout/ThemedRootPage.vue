<script setup lang="ts">
/**
 * 栏目根页代理（org / discover / me）—— 按当前主题包选用对应版式
 *
 * 这三页是「壳的骨架」，住在主题包里（不是业务 views）。新增 glass 包后，同一栏目
 * 在 pocket（微信 cell）与 glass（苹果玻璃）下各有一套 DOM；路由表只声明一次，
 * 由本代理按 `deviceViewOf('mobile')` 选组件 —— 换包即换三根页，无需路由分叉。
 *
 * 🔴 判据用 `deviceViewOf('mobile')`（URL 意图 > 落盘偏好），与路由守卫同一份；
 *    `packageId` 只在渲染后才由 <ThemeView> 写入，作兜底但不作首选。
 * 🔴 未知包一律回落 pocket（最保守：微信风格是既有默认，不会白屏）。
 *
 * @author yijiu2025
 * @since 2026-12-04
 */
import { computed, defineAsyncComponent, type Component } from 'vue';
import { useThemeStore } from '@/stores/theme';

const props = defineProps<{
  page: 'org' | 'discover' | 'me';
}>();

const themeStore = useThemeStore();

/** 各包的三根页（惰性加载，进哪个包只下哪一套） */
const registry: Record<string, Record<string, Component>> = {
  org: {
    pocket: defineAsyncComponent(() => import('@/theme/themes/pocket/mobile/admin/pages/org/index.vue')),
    glass: defineAsyncComponent(() => import('@/theme/themes/glass/mobile/admin/pages/org/index.vue'))
  },
  discover: {
    pocket: defineAsyncComponent(() => import('@/theme/themes/pocket/mobile/admin/pages/discover/index.vue')),
    glass: defineAsyncComponent(() => import('@/theme/themes/glass/mobile/admin/pages/discover/index.vue'))
  },
  me: {
    pocket: defineAsyncComponent(() => import('@/theme/themes/pocket/mobile/admin/pages/me/index.vue')),
    glass: defineAsyncComponent(() => import('@/theme/themes/glass/mobile/admin/pages/me/index.vue'))
  }
};

const active = computed<Component>(() => {
  const pkg = themeStore.deviceViewOf('mobile') || themeStore.packageId || 'pocket';
  return registry[props.page]?.[pkg] || registry[props.page]?.pocket;
});
</script>

<template>
  <component :is="active" />
</template>

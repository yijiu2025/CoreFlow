<script setup lang="ts">
/**
 * 应用根组件 —— **只负责路由舞台**
 *
 * @author yijiu2025
 * @since 2026-12-07
 */
import { ThemeRoot, ThemeDebugPanel } from 'skinsuite/vue';
import { useThemeStore } from '@/stores/theme';

/** <ThemeRoot> 的 props 类型（库未导出 ThemeStoreLike，从其 props 反推最稳妥） */
type ThemeRootProps = InstanceType<typeof ThemeRoot>['$props'];

/**
 * Pinia store → 库结构契约的类型适配
 */
const themeStore = useThemeStore() as unknown as ThemeRootProps['themeStore'];
</script>

<template>
  <ThemeRoot :theme-store="themeStore">
    <router-view v-slot="{ Component }">
      <Transition name="page" mode="out-in">
        <component :is="Component" />
      </Transition>
    </router-view>
    <!-- 调试面板：独立组件，任意位置挂载，?debug=theme 时才下载/显示 -->
    <ThemeDebugPanel />
  </ThemeRoot>
</template>

<style>
.page-enter-active {
  transition: opacity 0.18s ease-out;
}
.page-leave-active {
  transition: opacity 0.12s ease-in;
}
.page-enter-from,
.page-leave-to {
  opacity: 0;
}
</style>

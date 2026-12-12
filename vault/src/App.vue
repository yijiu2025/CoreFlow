<script setup lang="ts">
/**
 * 应用根组件 —— 只负责主题外壳 + 业务壳
 *
 * 主题的一切（token 注入、`.dark` 类、body 底色、调试面板）在 `ThemeRoot`；这里不出现
 * 任何主题判断，避免与状态机形成两套真相。
 *
 * @author yijiu2025
 * @since 2026-12-07
 */
import { ThemeRoot } from 'skinsuite/vue';
import AppShell from '@/components/layout/AppShell.vue';
import { useThemeStore } from '@/stores/theme';

/** <ThemeRoot> 的 props 类型（库未导出 ThemeStoreLike，从其 props 反推最稳妥） */
type ThemeRootProps = InstanceType<typeof ThemeRoot>['$props'];

/**
 * Pinia store → 库结构契约的类型适配
 *
 * `createThemeState` 返回 ref/computed，Pinia 包一层后对外自动解包成标量，运行时正是
 * 契约期望的形态；TS 推断出的 store 类型与库的只读标量声明不完全一致，这里只做类型桥接。
 */
const themeStore = useThemeStore() as unknown as ThemeRootProps['themeStore'];
</script>

<template>
  <ThemeRoot :theme-store="themeStore">
    <AppShell />
  </ThemeRoot>
</template>

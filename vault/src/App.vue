<script setup lang="ts">
/**
 * 应用根组件 —— **只负责路由舞台**
 *
 * 与主题有关的一切（暗色类、token 底色、调试面板）都在 `ThemeRoot` / `ThemeDebugPanel`；
 * 与壳有关的一切（桌面顶栏 / 手机 TabBar / 账号 / 导航）在路由父布局 `AppShell.vue`。
 * 这里只剩"把当前路由渲染出来并做过渡"——与 oauth21 同构。
 *
 * [!] 本层的 `<router-view>` 渲染的是 AppShell（登录页则是 Login.vue）；子页之间的
 *     切换由 AppShell 内的 `<router-view>` 负责。过渡覆盖「进/出应用」这一级切换。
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
 *
 * `createThemeState` 返回 ref/computed，Pinia 包一层后对外自动解包成标量，运行时正是
 * 契约期望的形态；TS 推断出的 store 类型与库的只读标量声明不完全一致，这里只做类型桥接。
 */
const themeStore = useThemeStore() as unknown as ThemeRootProps['themeStore'];
</script>

<template>
  <ThemeRoot :theme-store="themeStore">
    <!--
      路由级淡入淡出。
      [!] 不用 oauth21 那套 `.route-stage { position:absolute; inset:0 }`：那是给登录页那种
          固定视口高度设计的；vault 的库浏览/详情是**长页面**，absolute 会让它脱离文档流、
          内容超出视口后无法滚动。这里用 mode="out-in" + 纯 opacity，不碰布局。
      [!] 本层渲染的是 AppShell / Login，二者切换都是整页 location.replace（登录回跳、
          401 跳登录），基本不经过渡；淡入主要作用于首帧挂载，无害。
    -->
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

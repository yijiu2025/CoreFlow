<script setup lang="ts">
/**
 * 应用外壳（**父布局路由的宿主**）
 *
 * 只做四件事：
 *   ① 判设备（`useRenderDevice`）；
 *   ② 拉会话（登录页独立于本壳之外，自己拉）；
 *   ③ 把"数据从哪来、点了去哪"算成 ctx（契约见 `theme/views/shell.ts`）；
 *   ④ `<ThemeScope page="library">` 锚定配色，再用 `<ThemeView page="shell">` 交给主题包版式。
 *
 * 顶栏 / 导航 / 账号卡 / 明暗 / 退出的 DOM 与样式**不在这里** —— 它们是版式，住在
 * `theme/themes/<包>/<设备>/shell/index.vue`（与 scaffold 的 `admin` 壳同构）。
 * 桌面版式画顶栏，手机版式自己决定导航形态（tab / 抽屉 / 别的都行）；本文件一行布局
 * CSS 都没有，也不 import vue-router 的 RouterLink。
 *
 * 🔴 **不预设手机导航结构**：宿主只给通用数据（routeName / title / nav / 跳转回调），
 *    "手机有哪几档、什么算根页、谁高亮"全交给手机版式从 routeName 自己算 —— 重新设计
 *    手机导航只改版式文件，不再动本文件。
 *
 * === 为什么是父布局路由 ===
 * 路由表里 `/login` 独立在外，`/` 挂本组件作父布局，内容页是它的 children。
 * `<RouterView>` 通过 ctx.content 交给版式渲染：版式与本组件处在**同一嵌套深度**，
 * 两处各写一个 `<RouterView>` 会把当前页渲染两遍 —— 所以只由本组件造一次组件给版式。
 *
 * === 配色作用域为什么锚在 library ===
 * 藏宝阁的 token 只声明在 `library` 页下（壳页）。这里用 `<ThemeScope page="library">`
 * 锚定配色，shell 版式与所有内容页都用 `scope="inherit"` 沿用这套 token —— 给 shell
 * 单开 colors 会让全站 token 被清空（见 library.ts / ThemeView 的 scope 注释）。
 *
 * @author yijiu2025
 * @since 2026-12-07
 */
import { computed, defineComponent, h, markRaw, onMounted, reactive } from 'vue';
import { RouterView, useRoute, useRouter } from 'vue-router';
import { ThemeScope, ThemeView } from 'skinsuite/vue';
import type { Component } from 'vue';
import { useThemeStore } from '@/stores/theme';
import { useSessionStore } from '@/stores/session';
import { useRenderDevice } from '@/views/device/useRenderDevice';
import type { ShellViewContext } from '@/theme/views/shell';

const theme = useThemeStore();
const session = useSessionStore();
const route = useRoute();
const router = useRouter();
const device = useRenderDevice();

/**
 * 桌面顶栏的四个平级入口
 *
 * `spec` 是「AI 入库规范」：给"准备入库的人/AI"看的一页说明书，不是管理后台。
 * `me` 不在桌面顶栏里（入口在账号卡）—— 手机端导航是**另一套设计**，由手机版式
 * 自己声明，不在这里出现。
 */
const NAV = [
  { name: 'library', label: '库浏览', to: '/' },
  { name: 'collections', label: '集合树', to: '/collections' },
  { name: 'templates', label: '模板管理', to: '/templates' },
  { name: 'spec', label: 'AI 入库规范', to: '/spec' }
] as const;

/** 当前路由归属的导航项（详情页归到库浏览；上传页不属于任何视图，不点亮） */
const activeName = computed(() => (route.name === 'item' ? 'library' : String(route.name ?? '')));

/** 当前页标题（版式标题栏中间显示；路由 meta 缺则由版式回落） */
const title = computed(() => (route.meta.title as string | undefined) || '藏宝阁');

/** 明暗意图 → 分段控件的标签 */
const MODES = [
  { value: 'system', label: '跟随系统' },
  { value: 'light', label: '明' },
  { value: 'dark', label: '暗' }
] as const;

/** 库归属文案：正常是 `vault`；不是的话直接显原值，便于发现"拿错了 cookie" */
const ownerLabel = computed(() => (session.appId === 'vault' ? '藏宝阁' : session.appId));

/** 跳转导航（版式不 import vue-router，品牌/导航都走这里） */
function navigate(to: string): void {
  void router.push(to);
}

/**
 * 返回上一屏（通用回调；版式自己决定何时显示返回按钮）
 *
 * 有历史就退一格；深链进来没有历史时回填库浏览 —— 否则按了返回原地不动，
 * 用户会以为按钮坏了。
 */
function back(): void {
  if (window.history.state?.back) {
    router.back();
    return;
  }
  void router.replace({ name: 'library' });
}

/** 去上传页（主操作，版式自行决定放在哪） */
function goCreate(): void {
  void router.push({ name: 'new' });
}

/**
 * 去个人中心（tab=devices 时把设备卡提到第一块）
 */
function goMe(tab?: 'devices'): void {
  void router.push(tab ? { name: 'me', query: { tab } } : { name: 'me' });
}

/**
 * 退出登录（服务端销毁会话后再跳登录）
 *
 * [!] `await` 不能省：session.logout() 里先打 `/api/auth/v1/logout`（销毁 Redis 会话、
 *    清 `user_sessions` 逆索引、写 `SessionLog(LOGOUT)`），回来才清本地缓存。
 *    不等就跳页，请求还在飞，用户看到的"已退出"是假的。
 *    接口失败也照样跳登录页（logout() 内部已 reset()）。
 */
async function goLogout(): Promise<void> {
  await session.logout();
  await router.replace({ name: 'login' });
}

/** 切换明暗（包装一层把版式传来的 string 收窄到 ThemeMode） */
function setMode(mode: string): void {
  if (mode === 'system' || mode === 'light' || mode === 'dark') theme.setMode(mode);
}

/**
 * 路由内容组件
 *
 * 由宿主造这个组件而不是让版式自己写 `<RouterView>`：版式与 AppShell 处在**同一嵌套
 * 深度**（都挂在这一层路由记录下），两处各写一个会把当前页渲染两遍。做成组件当 ctx
 * 传下去，深度只算一次。
 */
const RouteContent = defineComponent({
  name: 'VaultRouteContent',
  setup: () => () => h(RouterView)
}) as unknown as Component;

/** 壳上下文（版式只读它；换账号 / 换路由 / 换明暗都会重算） */
const ctx = reactive<ShellViewContext>({
  get routeName() {
    return String(route.name ?? '');
  },
  get title() {
    return title.value;
  },
  nav: NAV,
  get activeName() {
    return activeName.value;
  },
  modes: MODES,
  get mode() {
    return String(theme.mode);
  },
  get displayName() {
    return session.displayName;
  },
  get accountName() {
    return session.accountName;
  },
  get avatar() {
    return session.avatar;
  },
  get initial() {
    return session.initial;
  },
  get email() {
    return session.email;
  },
  get memberLevelName() {
    return session.memberLevelName;
  },
  get otherRoleNames() {
    return session.otherRoleNames;
  },
  get ownerLabel() {
    return ownerLabel.value;
  },
  get loggingOut() {
    return session.loggingOut;
  },
  navigate,
  back,
  goCreate,
  goMe,
  goLogout,
  setMode,
  content: markRaw(RouteContent)
});

onMounted(() => {
  // 会话已由 bootstrap 探活注入 store，这里不再重复拉 /me。
  // 保留 load() 调用只为兼容"直接进入受保护页"的边界（守卫放行时 status 已 ready，命中缓存立即返回）。
  void session.load();
});
</script>

<template>
  <div class="shell-root">
    <!-- 配色作用域锚点：壳版式与内容页都沿用这套 token -->
    <ThemeScope page="library" :device="device">
      <ThemeView page="shell" :device="device" :ctx="ctx" scope="inherit" />
    </ThemeScope>
  </div>
</template>

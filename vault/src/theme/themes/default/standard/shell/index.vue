<script setup lang="ts">
/**
 * 应用外壳 · 版式（桌面端）
 *
 * 这一份 DOM/样式原先住在 `components/layout/AppShell.vue`，按主题分层规范
 * （机制 / 契约 / 版式 / 容器）迁到这里：壳的「长什么样」属于主题包，宿主只
 * 准备 ctx（导航项、账号结论、跳转回调），本文件一行路由/pinia 都不 import。
 *
 * 本文件只做装配与跨组件开关：顶栏 / 账号卡 / 个人信息浮层 / 设置弹窗各自
 * 独立成组件（`components/*.vue` 与 `components/dialogs/*.vue`），这里只管
 * 「浮层开合、点外部关闭、Esc、路由切换收起」这些跨组件的临时状态。
 *
 * 布局约定：
 *   · 顶栏 sticky + 毛玻璃；导航用文字+主色字+底部短横，整条顶栏只有一个实心块
 *     （「+ 新建入库」主操作）；
 *   · 内容区满宽、左右留白随视口收放，不设 max-width（藏宝阁主体是多列卡片）；
 *   · 账号浮层 absolute 挂在卡片下方 —— `.shell__bar` 及其祖先没有 overflow:hidden，
 *     sticky 不算裁剪，所以不需要 Teleport 到 body。
 *
 * @author yijiu2025
 * @since 2026-12-12
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { ShellViewProps } from '@/theme/views/shell';
import TopBar from './components/TopBar.vue';
import AccountCard from './components/AccountCard.vue';
import ProfilePopover from './components/ProfilePopover.vue';
import SettingsDialog from './components/dialogs/SettingsDialog.vue';

/* ── 1. Props & Context ──────────────────────────────────────────────── */

const props = defineProps<ShellViewProps>();

/** computed 包一层 ctx：脚本里用 `ctx.value`，template 自动解包（与拆分前一致） */
const ctx = computed(() => props.ctx);

/* ── 2. 浮层开关状态 ─────────────────────────────────────────────────── */

/** 个人信息浮层是否展开 */
const popOpen = ref(false);
/** 设置弹窗是否打开 */
const settingsOpen = ref(false);

/** 账号卡 + 浮层的外层容器（用于点外部关闭） */
const whoWrap = ref<HTMLElement | null>(null);

/**
 * 点浮层外部关闭（pointerdown：拖选文字时一碰外部就收，不等 mouseup）
 *
 * @param event 文档 pointerdown 事件
 * @returns 无
 */
function onDocPointerDown(event: PointerEvent): void {
  if (!popOpen.value) return;
  const el = whoWrap.value;
  if (el && event.target instanceof Node && el.contains(event.target)) return;
  popOpen.value = false;
}

/** Esc 也关浮层与设置弹窗 */
function onDocKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape') return;
  popOpen.value = false;
  settingsOpen.value = false;
}

/** 路由切换（activeName 变化）就收起浮层与弹窗，否则跳页后它还浮在新页面上 */
watch(
  () => ctx.value.activeName,
  () => {
    popOpen.value = false;
    settingsOpen.value = false;
  }
);

onMounted(() => {
  document.addEventListener('pointerdown', onDocPointerDown);
  document.addEventListener('keydown', onDocKeydown);
});
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocPointerDown);
  document.removeEventListener('keydown', onDocKeydown);
});

/* ── 3. 动作 ─────────────────────────────────────────────────────────── */

/**
 * 打开设置：收起浮层并渲染设置弹窗
 *
 * @returns 无
 */
function openSettings(): void {
  popOpen.value = false;
  settingsOpen.value = true;
}

/**
 * 去个人中心（收起浮层后交回宿主跳转）
 *
 * @param tab 'devices' 时把设备卡提到第一块
 * @returns 无
 */
function goMe(tab?: 'devices'): void {
  popOpen.value = false;
  ctx.value.goMe(tab);
}

/** 退出登录：收起浮层后交回宿主（服务端销毁会话再跳登录） */
async function goLogout(): Promise<void> {
  popOpen.value = false;
  await ctx.value.goLogout();
}
</script>

<template>
  <div class="shell">
    <TopBar :ctx="ctx">
      <template #account>
        <div ref="whoWrap" class="who-wrap">
          <AccountCard :ctx="ctx" :open="popOpen" @toggle="popOpen = !popOpen" />
          <ProfilePopover v-if="popOpen" :ctx="ctx" @settings="openSettings" @me="goMe" @logout="goLogout" />
        </div>
      </template>
    </TopBar>

    <main class="shell__main">
      <component :is="ctx.content" />
    </main>

    <!-- 设置弹窗：留在 .shell 内以继承 ThemeScope 配色，fixed 居中、盖过 sticky 顶栏 -->
    <SettingsDialog v-if="settingsOpen" :ctx="ctx" @close="settingsOpen = false" @logout="goLogout" />
  </div>
</template>

<style scoped src="./styles/base.css"></style>

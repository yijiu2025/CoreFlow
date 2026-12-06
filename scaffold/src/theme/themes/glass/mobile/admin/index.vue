<script setup lang="ts">
/**
 * 苹果玻璃 · 手机端 · 后台壳版式
 *
 * 与口袋版（微信风格）并存的第二套手机壳。两者共用同一份 `AdminViewContext`，
 * 差别只在视觉语言与本文件内的交互骨架；业务代码一行不改。
 *
 *   · 顶部：56px 吸顶玻璃导航（居中标题 + 返回 / 消息）
 *   · 底部：悬浮胶囊 TabBar（首页 / 组织 / 监控 / 我的），只在栏目根页出现
 *   · 手势：左缘右滑返回（二级页）
 *   · 舞台：固定彩色光斑，给所有玻璃卡提供可模糊的底
 *
 * 视觉规则全部收在 `./glass/glass.css`（统一组件层），本文件只管骨架与 ctx。
 *
 * @author yijiu2025
 * @since 2026-12-04
 */
import { computed, onBeforeUnmount, onMounted, watch } from 'vue';
import { useRoute } from 'vue-router';
import { useI18n } from 'vue-i18n';
import {
  ChevronLeft,
  Compass,
  Inbox,
  LayoutGrid,
  UserRound,
  Users
} from 'lucide-vue-next';
import type { AdminViewContext } from '@/theme/views/admin';

const { t } = useI18n();

const props = defineProps<{ ctx: AdminViewContext }>();

const route = useRoute();

/** 页面身份（路由 name，稳定标识） */
const pageKey = computed(() => {
  const name = route.name;
  if (typeof name === 'string' && name) return name;
  return route.path.replace(/^\/+/, '').replace(/\//g, '-') || 'root';
});

/** 通顶沉浸页：个人资料页照抖音参考图封面顶到状态栏；设备页自绘大标题+返回键 */
const immersive = computed(() => ['/settings/profile', '/settings/devices'].includes(route.path));

/** 给 body 打本包标记（Teleport 到 body 的浮层需要） */
onMounted(() => document.body.setAttribute('data-glass', '1'));
onBeforeUnmount(() => document.body.removeAttribute('data-glass'));

interface GlassTab {
  key: string;
  label: string;
  path: string;
  icon: typeof LayoutGrid;
}

/** 四档：工作台 / 组织 / 监控 / 我的 */
const TABS: GlassTab[] = [
  { key: 'home', label: t('工作台'), path: '/dashboard', icon: LayoutGrid },
  { key: 'org', label: t('组织'), path: '/org', icon: Users },
  { key: 'discover', label: t('监控'), path: '/discover', icon: Compass },
  { key: 'me', label: t('我的'), path: '/me', icon: UserRound }
];

/** 权限过滤：进不去的格子不出现（判据仍由宿主 ctx.can） */
const tabs = computed(() => TABS.filter(tab => props.ctx.can(tab.path)));
const isTabRoot = computed(() => TABS.some(tab => tab.path === route.path));
const activeKey = computed(() => TABS.find(tab => tab.path === route.path)?.key ?? '');

/* ── 左缘右滑返回 ─────────────────────────────────────────── */
let start: { x: number; y: number } | null = null;
const SWIPE_EDGE = 28;
const SWIPE_MIN = 64;

function onTouchStart(event: TouchEvent): void {
  if (isTabRoot.value) return;
  const touch = event.touches[0];
  if (!touch || touch.clientX > SWIPE_EDGE) return;
  start = { x: touch.clientX, y: touch.clientY };
}

function onTouchMove(event: TouchEvent): void {
  if (!start) return;
  const touch = event.touches[0];
  if (!touch) return;
  const dx = touch.clientX - start.x;
  const dy = Math.abs(touch.clientY - start.y);
  if (dx < 0) {
    start = null;
    return;
  }
  if (dx > SWIPE_MIN && dx > dy * 1.6) {
    start = null;
    props.ctx.back();
  }
}

function onTouchEnd(): void {
  start = null;
}

watch(
  () => route.path,
  () => {
    start = null;
  }
);
onBeforeUnmount(() => {
  start = null;
});
</script>

<template>
  <div
    class="gl-stage"
    :class="{ 'gl-stage--immersive': immersive }"
    :data-page="pageKey"
    @touchstart.passive="onTouchStart"
    @touchmove.passive="onTouchMove"
    @touchend.passive="onTouchEnd"
  >
    <!-- 顶栏：只留标题栏，背景由全局 --mauth-bg 透出，不单独铺色 -->
    <header class="gl-nav">
      <div class="gl-nav__side">
        <button
          v-if="!isTabRoot"
          class="gl-nav__btn"
          type="button"
          :aria-label="t('返回上一页')"
          @click="ctx.back()"
        >
          <ChevronLeft :size="20" />
        </button>
      </div>

      <h1 class="gl-nav__title">{{ ctx.title }}</h1>

      <div class="gl-nav__side gl-nav__side--right">
        <RouterLink
          v-if="ctx.messages"
          class="gl-nav__btn"
          :to="ctx.messages.path"
          :aria-label="ctx.messages.unread > 0 ? `${ctx.messages.name}（${ctx.messages.unread} 条未读）` : ctx.messages.name"
        >
          <Inbox :size="19" />
          <span v-if="ctx.messages.unread > 0" class="gl-nav__dot" aria-hidden="true"></span>
        </RouterLink>
      </div>
    </header>

    <div class="gl-body" :class="{ 'gl-body--plain': !isTabRoot }">
      <component :is="ctx.content" />
    </div>

    <nav v-if="isTabRoot" class="gl-tabbar" :aria-label="t('主导航')">
      <button
        v-for="tab in tabs"
        :key="tab.key"
        class="gl-tabbar__item"
        type="button"
        :class="{ 'is-on': activeKey === tab.key }"
        :aria-current="activeKey === tab.key ? 'page' : undefined"
        @click="ctx.nav(tab.path)"
      >
        <component :is="tab.icon" :size="22" :stroke-width="activeKey === tab.key ? 2.1 : 1.7" />
        <span>{{ tab.label }}</span>
      </button>
    </nav>
  </div>
</template>

<style src="./glass/glass.css"></style>
<style src="./glass/bridge.css"></style>

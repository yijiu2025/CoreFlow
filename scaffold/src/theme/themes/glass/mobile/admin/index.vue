<script setup lang="ts">
/**
 * 苹果玻璃 · 手机端 · 后台壳版式
 *
 * 与口袋版（微信风格）并存的第二套手机壳。两者共用同一份 `AdminViewContext`，
 * 差别只在视觉语言与本文件内的交互骨架；业务代码一行不改。
 *
 *   · 顶部：56px 吸顶玻璃导航（居中标题 + 返回 / 消息 / 更多）
 *   · 底部：悬浮胶囊 TabBar（首页 / 通讯录 / 发现 / 我），只在栏目根页出现
 *   · 手势：左缘右滑返回（二级页）
 *   · 舞台：固定彩色光斑，给所有玻璃卡提供可模糊的底
 *
 * 视觉规则全部收在 `./glass/glass.css`（统一组件层），本文件只管骨架与 ctx。
 *
 * @author yijiu2025
 * @since 2026-12-04
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { useI18n } from 'vue-i18n';
import {
  ChevronLeft,
  ChevronRight,
  Compass,
  Inbox,
  LayoutGrid,
  LogOut,
  Moon,
  MoreHorizontal,
  Settings,
  Sun,
  UserRound,
  Users,
  X
} from 'lucide-vue-next';
import type { AdminViewContext } from '@/theme/views/admin';
import { useRenderDevice } from '@/views/device/useRenderDevice';

const { t } = useI18n();

const props = defineProps<{ ctx: AdminViewContext }>();

const route = useRoute();
/** 复用宿主设备判定，避免在本包里再写一遍 821px 断点 */
const device = useRenderDevice();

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

/** 四档：工作台 / 通讯录 / 发现 / 我 */
const TABS: GlassTab[] = [
  { key: 'home', label: t('工作台'), path: '/dashboard', icon: LayoutGrid },
  { key: 'org', label: t('通讯录'), path: '/org', icon: Users },
  { key: 'discover', label: t('发现'), path: '/discover', icon: Compass },
  { key: 'me', label: t('我'), path: '/me', icon: UserRound }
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

/* ── 「⋯」底部面板 ───────────────────────────────────────── */
const sheetOpen = ref(false);
function closeSheet(): void {
  sheetOpen.value = false;
}
function runFromSheet(action: 'theme' | 'profile' | 'signout'): void {
  sheetOpen.value = false;
  if (action === 'theme') props.ctx.toggleTheme();
  else if (action === 'profile') props.ctx.nav('/settings/profile');
  else props.ctx.signOut();
}

watch(
  () => route.path,
  () => {
    start = null;
    sheetOpen.value = false;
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
        <button
          v-if="!isTabRoot"
          class="gl-nav__btn"
          type="button"
          :aria-label="t('更多')"
          @click="sheetOpen = true"
        >
          <MoreHorizontal :size="19" />
        </button>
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

    <Transition name="gl-sheet">
      <div v-if="sheetOpen" class="gl-mask" :class="{ 'is-desktop': device === 'standard' }" @click="closeSheet">
        <div class="gl-sheet" role="dialog" aria-modal="true" aria-labelledby="gl-sheet-title" @click.stop>
          <div class="gl-sheet__grip"></div>
          <header class="gl-sheet__head">
            <h2 id="gl-sheet-title" class="gl-sheet__title">{{ t('更多操作') }}</h2>
          </header>
          <div class="gl-sheet__body">
            <button class="gl-sheet__item" type="button" @click="runFromSheet('theme')">
              <Sun v-if="ctx.isDark" :size="18" />
              <Moon v-else :size="18" />
              <span>{{ t('外观') }}</span>
              <span class="gl-sheet__note">{{ ctx.isDark ? t('当前：深色') : t('当前：浅色') }}</span>
            </button>
            <button class="gl-sheet__item" type="button" @click="runFromSheet('profile')">
              <Settings :size="18" />
              <span>{{ t('个人设置') }}</span>
              <ChevronRight :size="16" class="gl-sheet__chev" />
            </button>
            <button class="gl-sheet__item gl-sheet__item--danger" type="button" @click="runFromSheet('signout')">
              <LogOut :size="18" />
              <span>{{ t('退出登录') }}</span>
            </button>
          </div>
          <footer class="gl-sheet__foot">
            <button class="gl-sheet__cancel" type="button" @click="closeSheet">
              <X :size="15" />
              {{ t('取消') }}
            </button>
          </footer>
        </div>
      </div>
    </Transition>
  </div>
</template>

<style src="./glass/glass.css"></style>
<style src="./glass/bridge.css"></style>

<style scoped>
.gl-mask {
  position: fixed;
  inset: 0;
  z-index: 2000;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  background: var(--mauth-overlay);
  -webkit-backdrop-filter: blur(4px);
  backdrop-filter: blur(4px);
}

.gl-sheet {
  width: 100%;
  padding: 10px 16px calc(20px + env(safe-area-inset-bottom, 0px));
  border: 0;
  border-top: 1px solid var(--mauth-border);
  border-radius: var(--gl-r-lg, 22px) var(--gl-r-lg, 22px) 0 0;
  background: var(--mauth-surface);
  box-shadow: var(--e3);
}

.gl-sheet__grip {
  width: 38px;
  height: 4px;
  margin: 2px auto 12px;
  border-radius: 999px;
  background: var(--mauth-border-strong);
}

.gl-sheet__head {
  display: none;
}

.gl-sheet__body {
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.gl-sheet__foot {
  padding-top: 2px;
}

.gl-sheet__title {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
}

.gl-sheet__item {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 12px;
  min-height: 50px;
  padding: 0 4px;
  border: 0;
  border-bottom: 1px solid var(--mauth-border);
  background: transparent;
  color: var(--mauth-text);
  font-size: 14.5px;
  text-align: left;
  cursor: pointer;
}

.gl-sheet__item--danger {
  margin-top: 10px;
  color: var(--mauth-danger);
}

.gl-sheet__note {
  margin-left: auto;
  color: var(--mauth-text-faint);
  font-size: 12px;
}

.gl-sheet__chev {
  margin-left: auto;
  color: var(--mauth-text-faint);
}

.gl-sheet__cancel {
  width: 100%;
  min-height: 46px;
  margin-top: 10px;
  border: 0;
  border-radius: 12px;
  background: var(--mauth-hover);
  color: var(--mauth-text-mid);
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
}

.gl-sheet-enter-active,
.gl-sheet-leave-active {
  transition: opacity 0.2s var(--ease);
}
.gl-sheet-enter-active .gl-sheet,
.gl-sheet-leave-active .gl-sheet {
  transition: transform 0.26s var(--ease);
}
.gl-sheet-enter-from,
.gl-sheet-leave-to {
  opacity: 0;
}
.gl-sheet-enter-from .gl-sheet,
.gl-sheet-leave-to .gl-sheet {
  transform: translateY(100%);
}

/* 桌面禁抽屉：更多操作改 560 居中弹窗，标题不滚、内容自滚、取消常驻 */
.gl-mask.is-desktop {
  align-items: center;
  justify-content: center;
  padding: 20px;
}
.gl-mask.is-desktop .gl-sheet {
  width: min(var(--modal-w-sm), 100%);
  height: auto;
  max-height: 86vh;
  overflow: hidden;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-lg);
}
.gl-mask.is-desktop .gl-sheet__head {
  display: block;
  flex: none;
  padding: 14px 16px;
  border-bottom: 1px solid var(--mauth-border);
}
.gl-mask.is-desktop .gl-sheet__body {
  flex: 1 1 auto;
  overflow-y: auto;
  min-height: 0;
  overscroll-behavior: contain;
  padding: 6px 16px;
}
.gl-mask.is-desktop .gl-sheet__foot {
  flex: none;
  padding: 12px 16px;
  border-top: 1px solid var(--mauth-border);
}
.gl-mask.is-desktop.gl-sheet-enter-from .gl-sheet,
.gl-mask.is-desktop.gl-sheet-leave-to .gl-sheet {
  transform: none;
}
</style>

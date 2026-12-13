<script setup lang="ts">
/**
 * 应用外壳 · 版式（桌面端）—— 顶栏 + 内容区
 *
 * 这一份 DOM/样式原先住在 `components/layout/AppShell.vue`，按主题分层规范
 * （机制 / 契约 / 版式 / 容器）迁到这里：壳的"长什么样"属于主题包，
 * 宿主只准备 ctx（导航项、账号结论、跳转回调），本文件一行路由/pinia 都不 import。
 *
 * 只做与"外观"有关的展示状态：头像裂图回落、浮层开合、点外部/Esc 关闭。
 * 这些数据不进 ctx —— 它们是这一屏的临时状态，不是业务结论。
 *
 * 布局约定：
 *   · 顶栏 sticky + 毛玻璃；导航用文字+主色字+底部短横，整条顶栏只有一个实心块
 *     （「+ 新建入库」主操作）；
 *   · 内容区满宽、左右留白随视口收放，不设 max-width（藏宝阁主体是多列卡片）；
 *   · 账号浮层 absolute 挂在卡片下方 —— `.shell__bar` 及其祖先没有 overflow:hidden，
 *     sticky 不算裁剪，所以不需要 Teleport 到 body（少一层挂载、少一处定位漂移）。
 *
 * @author yijiu2025
 * @since 2026-12-12
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { ShellViewProps } from '@/theme/views/shell';

const props = defineProps<ShellViewProps>();
const ctx = computed(() => props.ctx);

/** 个人信息浮层是否展开 */
const popOpen = ref(false);
/** 头像加载失败过（账号卡与浮层共用，避免一处裂图一处首字） */
const avatarBroken = ref(false);

/**
 * 头像地址一变就清掉"裂图"标记
 *
 * [!] 不清的话它就是一次性死开关：旧地址 404 过一次，之后换头像也继续显示首字 ——
 *    而"旧地址 404"最常见的场景恰恰就是换头像（上传会删旧图）。
 */
watch(
  () => ctx.value.avatar,
  () => {
    avatarBroken.value = false;
  }
);

const whoWrap = ref<HTMLElement | null>(null);

/** 点浮层外部关闭（pointerdown：拖选文字时一碰外部就收，不等 mouseup） */
function onDocPointerDown(event: PointerEvent): void {
  if (!popOpen.value) return;
  const el = whoWrap.value;
  if (el && event.target instanceof Node && el.contains(event.target)) return;
  popOpen.value = false;
}

/** Esc 关闭（键盘用户没有"点外部"这个动作） */
function onDocKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') popOpen.value = false;
}

/** 路由一切换就收起浮层（否则跳页后它还浮在新页面上） */
watch(
  () => ctx.value.activeName,
  () => {
    popOpen.value = false;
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

/** 去个人中心（收起浮层后交回宿主跳转） */
function goMe(tab?: 'devices'): void {
  popOpen.value = false;
  ctx.value.goMe(tab);
}

/** 退出登录（收起浮层后交回宿主，服务端销毁会话再跳登录） */
async function goLogout(): Promise<void> {
  await ctx.value.goLogout();
  popOpen.value = false;
}
</script>

<template>
  <div class="shell">
    <header class="shell__bar">
      <button class="brand" type="button" @click="ctx.navigate('/')">
        <!-- 品牌图标：与 public/favicon.svg 同源的百宝箱，改图标时两处同步 -->
        <span class="brand__mark" aria-hidden="true">
          <svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg">
            <rect width="64" height="64" rx="14" fill="#4f46e5" />
            <path d="M13 28h38v20a4 4 0 0 1-4 4H17a4 4 0 0 1-4-4V28z" fill="#e0e7ff" />
            <path d="M13 28v-5a19 19 0 0 1 38 0v5H13z" fill="#c7d2fe" />
            <path d="M13 27h38" stroke="#312e81" stroke-width="4" stroke-linecap="round" />
            <path d="M25 28v24M39 28v24" stroke="#818cf8" stroke-width="5" />
            <rect x="28" y="30" width="8" height="12" rx="2" fill="#fbbf24" stroke="#312e81" stroke-width="2" />
            <circle cx="32" cy="35" r="1.8" fill="#312e81" />
          </svg>
        </span>
        <span class="brand__text">
          <strong>藏宝阁</strong>
          <small>AI 读得懂的资源库</small>
        </span>
      </button>

      <!-- 四个平级入口：靠字色区分当前项，实心块只留给下面的主操作 -->
      <nav class="nav" aria-label="主导航">
        <button
          v-for="item in ctx.nav"
          :key="item.name"
          class="nav__link"
          :class="{ 'nav__link--on': ctx.activeName === item.name }"
          type="button"
          @click="ctx.navigate(item.to)"
        >
          {{ item.label }}
        </button>
      </nav>

      <div class="shell__side">
        <!-- 顶栏唯一的主操作 -->
        <button class="cta" type="button" @click="ctx.goCreate">
          <span class="cta__plus" aria-hidden="true">+</span>
          新建入库
        </button>

        <!-- 账号卡 → 个人信息浮层 -->
        <div ref="whoWrap" class="who-wrap">
          <button
            class="who"
            :class="{ 'who--on': popOpen }"
            type="button"
            :title="`${ctx.displayName} · ${ctx.ownerLabel}`"
            aria-haspopup="dialog"
            :aria-expanded="popOpen"
            @click="popOpen = !popOpen"
          >
            <span class="who__avatar" aria-hidden="true">
              <img v-if="ctx.avatar && !avatarBroken" :src="ctx.avatar" alt="" @error="avatarBroken = true" />
              <template v-else>{{ ctx.initial }}</template>
            </span>
            <span class="who__text">
              <span class="who__row">
                <strong class="who__level">{{ ctx.memberLevelName || '未分级' }}</strong>
              </span>
            </span>
          </button>

          <div v-if="popOpen" class="profile-pop" role="dialog" aria-label="个人信息">
            <div class="profile-pop__head">
              <span class="profile-pop__avatar">
                <img v-if="ctx.avatar && !avatarBroken" :src="ctx.avatar" alt="" @error="avatarBroken = true" />
                <template v-else>{{ ctx.initial }}</template>
              </span>
              <div class="profile-pop__id">
                <strong class="profile-pop__name">{{ ctx.displayName }}</strong>
                <span v-if="ctx.accountName && ctx.accountName !== ctx.displayName" class="profile-pop__account"
                  >@{{ ctx.accountName }}</span
                >
              </div>
            </div>

            <!-- 没等级就不渲染徽章，不摆「暂无等级」这种空状态 -->
            <div v-if="ctx.memberLevelName" class="profile-pop__badges">
              <span class="profile-pop__level">{{ ctx.memberLevelName }}</span>
            </div>
            <p v-if="ctx.otherRoleNames.length" class="profile-pop__roles">
              {{ ctx.otherRoleNames.join(' · ') }}
            </p>

            <dl class="profile-pop__meta">
              <div v-if="ctx.email">
                <dt>邮箱</dt>
                <dd>{{ ctx.email }}</dd>
              </div>
              <div>
                <dt>库归属</dt>
                <dd>{{ ctx.ownerLabel }}</dd>
              </div>
            </dl>

            <div class="profile-pop__links">
              <button class="profile-pop__link" type="button" @click="goMe()">
                <span>个人中心</span>
                <span class="profile-pop__chev" aria-hidden="true">›</span>
              </button>
              <button class="profile-pop__link" type="button" @click="goMe('devices')">
                <span>登录设备</span>
                <span class="profile-pop__chev" aria-hidden="true">›</span>
              </button>
            </div>

            <!-- 明暗切换：属于「我的偏好」，不属于「我在哪一页」 -->
            <div class="profile-pop__mode">
              <span class="profile-pop__mode-label">外观</span>
              <div class="seg" role="group" aria-label="明暗模式">
                <button
                  v-for="item in ctx.modes"
                  :key="item.value"
                  class="seg__item"
                  :class="{ 'seg__item--on': ctx.mode === item.value }"
                  type="button"
                  @click="ctx.setMode(item.value)"
                >
                  {{ item.label }}
                </button>
              </div>
            </div>

            <!-- 离开动作：单独一行、单独分隔线，hover 才上 danger 底色 -->
            <button class="profile-pop__out" type="button" :disabled="ctx.loggingOut" @click="goLogout">
              {{ ctx.loggingOut ? '正在退出…' : '退出登录' }}
            </button>
          </div>
        </div>
      </div>
    </header>

    <main class="shell__main">
      <component :is="ctx.content" />
    </main>
  </div>
</template>

<style scoped>
.shell {
  position: relative;
  display: flex;
  flex-direction: column;
  min-height: 100vh;
  background: var(--mauth-bg);
  color: var(--mauth-text);
}

/*
 * 环境光：两团极淡的主色/次色，给满宽页面一点纵深。
 * fixed + pointer-events:none：不参与布局、不挡点击；强度压得很低（12% / 8%）。
 */
.shell::before {
  content: '';
  position: fixed;
  inset: 0;
  z-index: 0;
  pointer-events: none;
  background:
    radial-gradient(60% 44% at 8% -6%, color-mix(in srgb, var(--mauth-primary) 12%, transparent), transparent 70%),
    radial-gradient(
      52% 40% at 96% 4%,
      color-mix(in srgb, var(--mauth-primary-2, var(--mauth-primary)) 8%, transparent),
      transparent 72%
    );
}

.shell > * {
  position: relative;
  z-index: 1;
}

.shell__bar {
  position: sticky;
  top: 0;
  z-index: 20;
  display: flex;
  align-items: center;
  gap: 22px;
  height: 62px;
  padding: 0 max(16px, env(safe-area-inset-right)) 0 max(16px, env(safe-area-inset-left));
  background: color-mix(in srgb, var(--mauth-surface) 86%, transparent);
  border-bottom: 1px solid var(--mauth-border);
  backdrop-filter: blur(14px) saturate(140%);
}

.brand {
  display: flex;
  align-items: center;
  gap: 10px;
  color: inherit;
  font: inherit;
  border: 0;
  background: transparent;
  cursor: pointer;
  text-align: left;
  padding: 0;
  flex: 0 0 auto;
}

.brand__mark {
  display: block;
  flex: 0 0 auto;
  width: 34px;
  height: 34px;
  border-radius: 11px;
  overflow: hidden;
  box-shadow: 0 8px 18px -9px color-mix(in srgb, var(--mauth-primary) 76%, transparent);
}

.brand__mark svg {
  display: block;
  width: 100%;
  height: 100%;
}

.brand__text {
  display: flex;
  flex-direction: column;
  line-height: 1.2;
}

.brand__text strong {
  font-size: 15px;
  letter-spacing: 0.04em;
}

.brand__text small {
  color: var(--mauth-text-faint);
  font-size: 11px;
}

/* 导航：纯文字，选中项只换字色 + 底部短横（实心块只留主操作） */
.nav {
  display: flex;
  align-items: center;
  gap: 4px;
  flex: 0 1 auto;
  min-width: 0;
  overflow-x: auto;
  scrollbar-width: none;
}

.nav::-webkit-scrollbar {
  display: none;
}

.nav__link {
  position: relative;
  padding: 8px 12px;
  border: 0;
  border-radius: 9px;
  background: transparent;
  color: var(--mauth-text-mid);
  font: inherit;
  font-size: 13.5px;
  white-space: nowrap;
  cursor: pointer;
  transition:
    color 0.15s,
    background-color 0.15s;
}

.nav__link:hover {
  color: var(--mauth-text);
  background: color-mix(in srgb, var(--mauth-text) 5%, transparent);
}

.nav__link--on {
  color: var(--mauth-primary);
  font-weight: 600;
}

/* 选中项脚下一道短横：字色之外再加非颜色信号（色盲用户也能定位） */
.nav__link--on::after {
  content: '';
  position: absolute;
  left: 12px;
  right: 12px;
  bottom: 2px;
  height: 2px;
  border-radius: 2px;
  background: var(--mauth-primary);
}

.shell__side {
  display: flex;
  align-items: center;
  gap: 10px;
  flex: 0 0 auto;
  margin-left: auto;
}

/* 主操作：全条顶栏唯一的实心块 */
.cta {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 36px;
  padding: 0 16px;
  border: 0;
  border-radius: 999px;
  background: var(--mauth-primary);
  color: var(--mauth-primary-fg);
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  box-shadow: 0 8px 18px -10px color-mix(in srgb, var(--mauth-primary) 90%, transparent);
  transition:
    transform 0.15s,
    box-shadow 0.15s,
    filter 0.15s;
}

.cta:hover {
  transform: translateY(-1px);
  filter: brightness(1.05);
  box-shadow: 0 12px 22px -10px color-mix(in srgb, var(--mauth-primary) 90%, transparent);
}

.cta:active {
  transform: translateY(0);
}

.cta__plus {
  font-size: 15px;
  line-height: 1;
  font-weight: 400;
  opacity: 0.9;
}

/* ── 账号卡 ─────────────────────────────────────────────── */

.who-wrap {
  position: relative;
  flex: 0 0 auto;
}

.who {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 4px 12px 4px 4px;
  border-radius: 12px;
  border: 1px solid var(--mauth-border);
  background: var(--mauth-surface);
  color: var(--mauth-text-mid);
  font: inherit;
  cursor: pointer;
  transition:
    border-color 0.15s,
    box-shadow 0.15s;
}

.who:hover,
.who--on {
  border-color: color-mix(in srgb, var(--mauth-primary) 34%, var(--mauth-border));
  box-shadow: 0 6px 16px -12px color-mix(in srgb, var(--mauth-primary) 80%, transparent);
}

.who:focus-visible {
  outline: 2px solid var(--mauth-primary);
  outline-offset: 2px;
}

/* 圆角方块而不是圆形：设计稿里它是「等级卡」的一部分 */
.who__avatar {
  display: grid;
  place-items: center;
  flex: 0 0 auto;
  width: 30px;
  height: 30px;
  border-radius: 9px;
  overflow: hidden;
  background: linear-gradient(150deg, var(--mauth-primary), var(--mauth-primary-2, var(--mauth-primary)));
  color: var(--mauth-primary-fg);
  font-size: 13px;
  font-weight: 700;
}

.who__text {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
  text-align: left;
}

.who__row {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
}

.who__level {
  color: var(--mauth-text);
  font-size: 12.5px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* ── 个人信息浮层 ─────────────────────────────────────────────────────── */

.profile-pop {
  position: absolute;
  top: calc(100% + 10px);
  right: 0;
  z-index: 3000;
  display: flex;
  flex-direction: column;
  gap: 10px;
  width: 300px;
  max-width: calc(100vw - 32px);
  padding: 14px;
  border-radius: var(--mauth-radius);
  border: 1px solid var(--mauth-border);
  background: var(--mauth-surface);
  box-shadow: 0 18px 40px -12px var(--mauth-shadow-color);
}

.profile-pop__head {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.profile-pop__avatar {
  display: grid;
  place-items: center;
  flex: 0 0 auto;
  width: 44px;
  height: 44px;
  border-radius: 13px;
  overflow: hidden;
  background: linear-gradient(150deg, var(--mauth-primary), var(--mauth-primary-2, var(--mauth-primary)));
  color: var(--mauth-primary-fg);
  font-size: 18px;
  font-weight: 700;
}

.who__avatar img,
.profile-pop__avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.profile-pop__id {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.profile-pop__name {
  color: var(--mauth-text);
  font-size: 14px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.profile-pop__account {
  color: var(--mauth-text-faint);
  font-size: 12px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.profile-pop__badges {
  display: flex;
  align-items: center;
  gap: 6px;
  align-self: flex-start;
}

/* 会员等级徽章：主色淡底 + 主色字 */
.profile-pop__level {
  padding: 3px 10px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--mauth-primary) 14%, transparent);
  color: var(--mauth-primary);
  font-size: 12px;
  font-weight: 600;
}

.profile-pop__roles {
  margin: -4px 0 0;
  color: var(--mauth-text-faint);
  font-size: 11.5px;
}

.profile-pop__meta {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 0;
  padding-top: 10px;
  border-top: 1px solid var(--mauth-border);
  font-size: 12px;
}

.profile-pop__meta > div {
  display: flex;
  gap: 8px;
  justify-content: space-between;
  min-width: 0;
}

.profile-pop__meta dt {
  flex: 0 0 auto;
  color: var(--mauth-text-faint);
}

.profile-pop__meta dd {
  margin: 0;
  color: var(--mauth-text-mid);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* ── 浮层里的入口列表 ─────────────────────────────────────────────────── */

.profile-pop__links {
  display: flex;
  flex-direction: column;
  padding-top: 6px;
  border-top: 1px solid var(--mauth-border);
}

/* 整行可点（浮层窄，行高才够手指点） */
.profile-pop__link {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  width: 100%;
  padding: 8px 6px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--mauth-text-mid);
  font: inherit;
  font-size: 12.5px;
  text-align: left;
  cursor: pointer;
  transition:
    background 0.15s,
    color 0.15s;
}

.profile-pop__link:hover {
  background: color-mix(in srgb, var(--mauth-primary) 8%, transparent);
  color: var(--mauth-text);
}

.profile-pop__link:focus-visible {
  outline: 2px solid var(--mauth-primary);
  outline-offset: -2px;
}

.profile-pop__chev {
  color: var(--mauth-text-faint);
  font-size: 14px;
  line-height: 1;
}

/* ── 浮层里的外观分段控件 ─────────────────────────────────────────────── */

.profile-pop__mode {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding-top: 10px;
  border-top: 1px solid var(--mauth-border);
}

.profile-pop__mode-label {
  color: var(--mauth-text-faint);
  font-size: 12px;
}

/* 退出登录：独立分隔线，hover 才上 danger 底色 */
.profile-pop__out {
  margin-top: 2px;
  padding: 9px 12px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-sm, 10px);
  background: transparent;
  color: var(--mauth-text-mid);
  font: inherit;
  font-size: 12.5px;
  text-align: center;
  cursor: pointer;
  transition:
    color 0.15s,
    border-color 0.15s,
    background-color 0.15s;
}

.profile-pop__out:hover:not(:disabled) {
  color: var(--mauth-danger);
  border-color: color-mix(in srgb, var(--mauth-danger) 40%, var(--mauth-border));
  background: color-mix(in srgb, var(--mauth-danger) 8%, transparent);
}

.profile-pop__out:disabled {
  cursor: progress;
  color: var(--mauth-text-faint);
}

.seg {
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border-radius: 999px;
  background: var(--mauth-surface-3);
  border: 1px solid var(--mauth-border);
}

.seg__item {
  padding: 3px 9px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--mauth-text-mid);
  font: inherit;
  font-size: 11.5px;
  cursor: pointer;
  white-space: nowrap;
  transition:
    background-color 0.15s,
    color 0.15s;
}

.seg__item:hover {
  color: var(--mauth-text);
}

.seg__item--on {
  background: var(--mauth-primary);
  color: var(--mauth-primary-fg);
  font-weight: 600;
}

/* 满宽内容区：左右留白随视口收放，不设 max-width */
.shell__main {
  flex: 1 1 auto;
  width: 100%;
  padding: 18px clamp(16px, 2.2vw, 40px) calc(26px + env(safe-area-inset-bottom));
}

@media (max-width: 1080px) {
  .brand__text small {
    display: none;
  }
}

@media (max-width: 820px) {
  .shell__bar {
    height: auto;
    flex-wrap: wrap;
    gap: 8px 10px;
    padding-top: 8px;
    padding-bottom: 8px;
  }

  .nav {
    order: 3;
    flex-basis: 100%;
    justify-content: flex-start;
    overflow-x: auto;
    scrollbar-width: none;
  }

  .nav__link {
    padding: 6px 9px;
    font-size: 12.5px;
    white-space: nowrap;
  }

  .nav__link--on::after {
    left: 9px;
    right: 9px;
  }

  /* 窄屏只留「+」，文案让给导航 */
  .cta {
    height: 32px;
    padding: 0 11px;
    font-size: 0;
    gap: 0;
  }

  .cta__plus {
    font-size: 17px;
  }

  .who__text {
    display: none;
  }

  .who {
    padding: 4px;
    border-radius: 10px;
  }

  .shell__main {
    padding-top: 12px;
  }
}
</style>

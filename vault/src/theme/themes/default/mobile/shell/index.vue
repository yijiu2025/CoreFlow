<script setup lang="ts">
/**
 * 应用外壳 · **手机端**版式 —— 标题栏 + 内容 + 底部 TabBar
 *
 * 手机端不要顶栏：那套"品牌 + 导航 + 账号卡 + 主操作"是桌面版的产物，塞进窄屏只会
 * 挤成两行。这里换成移动端的标准骨架（同 scaffold 的 pocket/admin 壳）：
 *
 *   · 顶部 44px 居中标题栏：tab 根页左侧放品牌字标，二级页放「‹ 返回」；
 *   · 内容区 `<component :is="ctx.content" />` 铺满，底部留出 TabBar 高度；
 *   · 底部四档 TabBar（库浏览 / 集合树 / 模板管理 / 我的），**只在 tab 根页出现** ——
 *     详情页 / 新建页是二级页，靠左上角返回退回来，和微信的层级一致。
 *
 * 🔴 **导航形态完全自包含**：有哪些 tab、什么算根页、谁高亮，全在本文件用
 *    `ctx.routeName` 自己算 —— 宿主公共契约里没有 `isTabRoot` / `TAB_NAMES`。
 *    手机导航要重新设计时只改这里，不用碰 AppShell。
 *
 * 本文件只回答"长什么样"，一行路由/pinia 都不 import：页面身份来自 `ctx.routeName`，
 * 跳转换 `ctx.navigate()`，返回换 `ctx.back()`，标题读 `ctx.title`（宿主算好的结论）。
 * 四条 TabBar 路径是这一套设计的骨架，不是菜单数据 —— 它固定写在版式里。
 *
 * [!] z-index：TabBar=25，内容页自己的浮层若高于它（如模板管理 4000）需自行声明。
 *
 * @author yijiu2025
 * @since 2026-12-12
 */
import { computed } from 'vue';
import type { ShellViewProps } from '@/theme/views/shell';

const props = defineProps<ShellViewProps>();
const ctx = props.ctx;

/** 底部四档（顺序即展示顺序，key = 路由 name，path = 固定目标） */
interface Tab {
  key: string;
  label: string;
  path: string;
  /** 未选中的图标路径（24×24 viewBox，stroke=currentColor） */
  icon: string;
  /** 可选：进入该 tab 所需权限码（/permissions 码表，仅作入口显隐；真判定在后端） */
  permission?: string;
  /** 可选：多个权限码任一命中即可见（OR）；与 permission 同时声明时任一命中即通过 */
  permissions?: readonly string[];
}

const TABS: Tab[] = [
  {
    key: 'library',
    label: '库浏览',
    path: '/',
    icon: 'M3 5.5A1.5 1.5 0 0 1 4.5 4h5A1.5 1.5 0 0 1 11 5.5v5A1.5 1.5 0 0 1 9.5 12h-5A1.5 1.5 0 0 1 3 10.5v-5Zm10 0A1.5 1.5 0 0 1 14.5 4h5A1.5 1.5 0 0 1 21 5.5v5a1.5 1.5 0 0 1-1.5 1.5h-5A1.5 1.5 0 0 1 13 10.5v-5ZM3 18.5A1.5 1.5 0 0 1 4.5 17h5a1.5 1.5 0 0 1 1.5 1.5v0A1.5 1.5 0 0 1 9.5 20h-5A1.5 1.5 0 0 1 3 18.5Zm10 0a1.5 1.5 0 0 1 1.5-1.5h5a1.5 1.5 0 0 1 1.5 1.5v0a1.5 1.5 0 0 1-1.5 1.5h-5a1.5 1.5 0 0 1-1.5-1.5Z'
  },
  {
    key: 'collections',
    label: '集合树',
    path: '/collections',
    icon: 'M4 5h6l2 3h8a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z',
    permissions: ['vault:collection:write', 'vault:item:write']
  },
  {
    key: 'templates',
    label: '模板管理',
    path: '/templates',
    icon: 'M5 4h11a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Zm3 4h7M8 12h7M8 16h4',
    permissions: ['vault:template:write', 'vault:item:write']
  },
  {
    key: 'me',
    label: '我的',
    path: '/me',
    icon: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm0 1.5c-3.9 0-7 2.3-7 5.2V20h14v-1.3c0-2.9-3.1-5.2-7-5.2Z'
  }
];

/** 单个 tab 是否可见：无权限要求恒可见；声明的码任一命中即可 */
function tabVisible(tab: Tab): boolean {
  if (tab.permission && !ctx.hasPermission(tab.permission)) return false;
  if (tab.permissions && !ctx.hasAnyPermission(tab.permissions)) return false;
  return true;
}

/** 可见 tab：按 /permissions 码表过滤（无权限要求恒可见） */
const visibleTabs = computed(() => TABS.filter(tabVisible));

/** 是否站在某个可见 tab 根页上（本版式自己算，不依赖宿主预设） */
const isTabRoot = computed(() => visibleTabs.value.some(tab => tab.key === ctx.routeName));

/** 当前 tab 根页的 key（二级页为空 —— 没有 TabBar 也就没有高亮项） */
const activeTab = computed(() => visibleTabs.value.find(tab => tab.key === ctx.routeName)?.key ?? '');
</script>

<template>
  <div class="m-shell" :data-page="ctx.routeName">
    <!-- 顶部标题栏：三栏网格保证标题永远居中 -->
    <header class="m-nav">
      <div class="m-nav__side">
        <button v-if="!isTabRoot" class="m-nav__back" type="button" aria-label="返回上一页" @click="ctx.back()">
          <svg
            viewBox="0 0 24 24"
            width="22"
            height="22"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="m15 18-6-6 6-6" />
          </svg>
          <span>返回</span>
        </button>
        <button v-else class="m-nav__brand" type="button" @click="ctx.navigate('/')">
          <!-- 品牌图标：与 public/favicon.svg 同源的百宝箱，改图标时两处同步 -->
          <span class="m-nav__mark" aria-hidden="true">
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
          <strong>藏宝阁</strong>
        </button>
      </div>

      <h1 class="m-nav__title">{{ ctx.title }}</h1>

      <div class="m-nav__side m-nav__side--right">
        <button
          v-if="ctx.hasPermission('vault:item:write')"
          class="m-nav__add"
          type="button"
          aria-label="新建入库"
          @click="ctx.goCreate()"
        >
          <svg
            viewBox="0 0 24 24"
            width="21"
            height="21"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M12 5v14M5 12h14" />
          </svg>
        </button>
      </div>
    </header>

    <!-- 内容区：tab 根页给底部 TabBar 留位，二级页只留安全区 -->
    <main class="m-body" :class="{ 'm-body--tabs': isTabRoot }">
      <component :is="ctx.content" />
    </main>

    <!-- 底部四档：只在 tab 根页出现（二级页靠左上角返回） -->
    <nav v-if="isTabRoot" class="m-tab" aria-label="主导航">
      <button
        v-for="tab in visibleTabs"
        :key="tab.key"
        class="m-tab__item"
        :class="{ 'is-on': activeTab === tab.key }"
        type="button"
        :aria-current="activeTab === tab.key ? 'page' : undefined"
        @click="ctx.navigate(tab.path)"
      >
        <svg
          viewBox="0 0 24 24"
          width="23"
          height="23"
          fill="none"
          stroke="currentColor"
          :stroke-width="activeTab === tab.key ? 2.1 : 1.7"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path :d="tab.icon" />
        </svg>
        <span class="m-tab__label">
          {{ tab.label }}
          <!-- 「我的」档位星：与桌面账号卡同一档位色，窄屏也能看出等级 -->
          <svg
            v-if="tab.key === 'me' && ctx.memberLevelName"
            class="m-tab__rank"
            :data-lv="ctx.memberLevelLv"
            :data-tone="ctx.memberBadgeTone"
            viewBox="0 0 24 24"
            width="10"
            height="10"
            aria-hidden="true"
          >
            <path
              d="m12 2 2.9 6.3 6.9.8-5.1 4.7 1.4 6.8L12 17.2 5.9 20.6l1.4-6.8L2.2 9.1l6.9-.8L12 2z"
              fill="currentColor"
            />
          </svg>
        </span>
      </button>
    </nav>
  </div>
</template>

<style scoped>
.m-shell {
  display: flex;
  flex-direction: column;
  min-height: 100vh;
  /* 顶栏外框实高：.m-nav 是 content-box，height(44+安全区) + padding-top(安全区) + 1px 下边框
     = 45 + 2×安全区。作为变量上报给吸顶子页算 top，免得它们按 44px 硬编码而在刘海机上被压住 */
  --shell-bar-h: calc(45px + 2 * env(safe-area-inset-top));
  background: var(--mauth-bg);
  color: var(--mauth-text);
  -webkit-text-size-adjust: 100%;
}

.m-nav {
  position: sticky;
  top: 0;
  z-index: 20;
  display: grid;
  grid-template-columns: 72px minmax(0, 1fr) 44px;
  align-items: center;
  height: calc(44px + env(safe-area-inset-top));
  padding-top: env(safe-area-inset-top);
  box-sizing: content-box;
  background: color-mix(in srgb, var(--mauth-bg) 94%, transparent);
  backdrop-filter: blur(12px);
  border-bottom: 1px solid var(--mauth-border);
}

.m-nav__side {
  display: flex;
  align-items: center;
  min-width: 0;
}

.m-nav__side--right {
  justify-content: flex-end;
  padding-right: 6px;
}

/* 返回键：图标 + 文字，热区撑满 44px 高 */
.m-nav__back {
  display: inline-flex;
  align-items: center;
  gap: 1px;
  height: 44px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--mauth-text);
  font-size: 14px;
  white-space: nowrap;
  cursor: pointer;
}

.m-nav__back:active {
  opacity: 0.55;
}

/* tab 根页左侧品牌：小字标，不占两行 */
.m-nav__brand {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 44px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--mauth-text);
  font-size: 13px;
  cursor: pointer;
}

.m-nav__mark {
  display: block;
  flex: 0 0 auto;
  width: 26px;
  height: 26px;
}

.m-nav__mark svg {
  display: block;
  width: 100%;
  height: 100%;
}

.m-nav__title {
  margin: 0;
  overflow: hidden;
  color: var(--mauth-text);
  font-size: 16px;
  font-weight: 600;
  text-align: center;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.m-nav__add {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  border: 0;
  border-radius: 12px;
  background: color-mix(in srgb, var(--mauth-primary) 12%, transparent);
  color: var(--mauth-primary);
  cursor: pointer;
}

.m-nav__add:active {
  opacity: 0.55;
}

.m-body {
  flex: 1 1 auto;
  min-width: 0;
  padding: 8px 12px calc(20px + env(safe-area-inset-bottom));
}

.m-body--tabs {
  padding-bottom: calc(68px + env(safe-area-inset-bottom));
}

.m-tab {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 25;
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: minmax(0, 1fr);
  padding-bottom: env(safe-area-inset-bottom);
  background: color-mix(in srgb, var(--mauth-surface) 96%, transparent);
  backdrop-filter: blur(16px);
  border-top: 1px solid var(--mauth-border);
}

.m-tab__item {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  height: 52px;
  border: 0;
  background: transparent;
  color: var(--mauth-text-soft, var(--mauth-text-faint));
  font-size: 10px;
  letter-spacing: 0.01em;
  cursor: pointer;
  transition: color 0.14s;
}

.m-tab__item.is-on {
  color: var(--mauth-primary);
}

.m-tab__label {
  display: inline-flex;
  align-items: center;
  gap: 3px;
}

/* 档位星：配色由后端 memberLevel.tone 驱动，与桌面账号卡同口径（vault 自有语义，非 IAM 职级） */
.m-tab__rank {
  color: var(--mauth-text-faint);
}
.m-tab__rank[data-tone='warn'] {
  color: var(--mauth-warn);
}
.m-tab__rank[data-tone='creator'] {
  color: var(--mauth-primary);
}
.m-tab__rank[data-tone='secondary'] {
  color: var(--mauth-primary-2, var(--mauth-primary));
}

.m-tab__item:active {
  background: color-mix(in srgb, var(--mauth-primary) 8%, transparent);
}
</style>

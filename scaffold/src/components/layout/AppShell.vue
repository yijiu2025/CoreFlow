<script setup lang="ts">
/**
 * 应用外壳（**宿主**）
 *
 * 只做四件事：判设备 → 把菜单树过滤成导航数据 → 准备壳上下文 → 交给主题包的版式。
 * 长什么样已经不在这里决定了：珍珠玻璃与口袋版是两套版式，住在各自的主题包里
 * （`themes/<包>/<设备>/admin/index.vue`），本文件一行 `if (包名 === …)` 都没有。
 *
 * 依赖单例：
 *   · 设备判定 → `useRenderDevice()`（≤820px 或 `?device=mobile`）
 *   · 壳版式 → `<ThemeView page="admin">`（URL `?th=` > 包声明 > 当前包）
 *   · 上下文契约 → `theme/views/admin.ts` 的 `AdminViewContext`
 *
 * @author yijiu2025
 * @since 2026-11-09
 */
import { KeepAlive, computed, defineComponent, h, onBeforeUnmount, onMounted } from 'vue';
import { RouterView, useRoute, useRouter } from 'vue-router';
import { ThemeView } from 'skinsuite/vue';
import { useRenderDevice } from '@/views/device/useRenderDevice';
import { useAuthStore } from '@/stores/auth';
import { useNavGroups } from '@/composables/useNavGroups';
import { useResponsiveTables } from '@/composables/useResponsiveTables';
import { useThemeStore } from '@/stores/theme';
import { useMessagesStore } from '@/stores/messages';
import NoticePopupModal from '@/components/notice/NoticePopupModal.vue';
import { useLocale } from '@/composables/useLocale';
import type { VNode } from 'vue';
import type { MenuNode } from '@/api/types';
import type { AdminNavGroup, AdminViewContext } from '@/theme/views/admin';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const themeStore = useThemeStore();

/**
 * 设备判定（宿主职责）：`?device=mobile|std` 优先，否则按视口宽度。
 * 主题库只接收设备名、不做判定 —— 这里的结果决定 **token 作用域**与**版式目录**。
 *
 * 布局断点用同一个 820px 阈值写在 CSS 媒体查询里（`layout.css` 的侧栏抽屉、
 * `components.css` 的表格卡片化与弹窗抽屉）：CSS 读不到 JS 状态，两处必须同步改，
 * 阈值常量见 `views/device/useRenderDevice.ts` 的 `MOBILE_MAX_WIDTH`。
 */
const device = useRenderDevice();

/** 顶栏标题取当前路由 meta（菜单名可能因权限裁剪而缺失）；缺省落 i18n 的应用名 */
const { t } = useLocale();
const pageTitle = computed(() => (route.meta?.title as string) || t('shell.title'));

/**
 * 是否是"进新页面看详情"的栈页（`meta.stack`）
 *
 * 手机端从列表点进详情，左上角该出现的是「返回」而不是「打开导航」：
 * 这一层是"从上一屏压进来的"，用户的心智是退回去，不是换大栏目。
 */
const isStackPage = computed(() => route.meta?.stack === true);

/**
 * 返回上一屏
 *
 * 直接深链进来（历史里没有上一屏）时 `router.back()` 会把人留在原地或退出站点，
 * 那种情况按"这条详情属于哪个列表"回落 —— 不同版式的 tab 不同，但列表归属一致。
 */
function goBack(): void {
  /*
   * 🔴 先认路由声明的固定出口（`meta.backTo` / `meta.backToMobile`），这类页面一律**不碰 history**。
   *
   * 页里嵌了同源 iframe 时，iframe 的每次导航都会进**联合会话历史**：
   * `history.go(-1)` 会先在这些 iframe 条目里往回走，外层页面一动不动 ——
   * 用户看到的就是「点返回一直在返回上一步，永远出不去」。这不是 path 回落写错，
   * 是 history 本身在这类页面上不可信，所以只给这类页面声明出口、直接 go 过去。
   * 用 `replace` 不用 `push`：这一格已经被消费掉了，没必要再留在历史里退第二次。
   *
   * 🔴 `backToMobile` ——「返回」在两种设备上是**两件不同的事**：
   *   · 手机端：父级与子级是**两屏**，子级返回该回父级（这是真的翻页）；
   *   · 桌面端：父级与子级共用**同一屏**（左栏常驻 + 右栏切换），
   *     子级返回父级在视觉上只是"撤销一次选中"，用户会认为返回键没反应。
   * `system-app-apis` 就是这个形状：桌面点模块只换右栏，所以整页的返回该直接离开。
   * 因此 mobile 优先取 `backToMobile`，其余设备取 `backTo`。
   */
  const backTo =
    (device.value === 'mobile' ? (route.meta?.backToMobile as string | undefined) : undefined) ||
    (route.meta?.backTo as string | undefined);
  if (backTo) {
    /*
     * 带上 `appId`：声明出口的都是 `/system/app/:appId/...` 这一族，缺参数会让
     * `router.replace` 直接导航失败（控制台报 missing required param）。
     * 不声明 appId 的路由（`system-app` 等）不塞空值，否则 URL 上会挂一串 undefined。
     */
    const params = route.params.appId ? { appId: route.params.appId } : {};
    void router.replace({ name: backTo, params });
    return;
  }
  if (window.history.state?.back) {
    router.back();
    return;
  }
  const path = route.path;
  /*
   * 🔴 判据必须是「详情 → 列表 → 栏目根」三级，不能让任何一层的回落落到自己身上。
   *   早先写 `path.startsWith('/system/user') ? 'system-user' : ...`，在
   *   `/system/user`（列表页自身）上算出来还是 `'system-user'` —— 深链进来时
   *   `history.state.back` 为空，点返回就 `router.push` 到当前路由，Vue Router
   *   判定重复导航直接吞掉，表现就是「返回键完全没反应」（实测用户反馈）。
   *   详情（`/system/user/1`）才回落列表；列表回落所属 tab 根页。
   */
  const fallback = path.startsWith('/system/user/')
    ? 'system-user' // 用户详情 → 用户列表
    : path.startsWith('/system/')
      ? 'org' // system 列表 → 通讯录
      : path.startsWith('/monitor/')
        ? 'discover' // monitor → 发现
        : 'dashboard';
  router.push({ name: fallback });
}

/*
 * 导航分组（侧栏用）：与命令面板共用同一份计算，见 `composables/useNavGroups.ts`。
 * 分组规则（去下架 / 去未注册 / 去无权限 / 空目录消失）只在那里写一次。
 */
const { groups, can, prefetch } = useNavGroups();

/**
 * 站内信入口的路径
 *
 * 「消息中心」从侧栏移到顶栏（图标 + 未读圆点）。这里只做**搬运**，不重新定义入口：
 * 名称 / 图标 / 路径仍取自菜单树里的那一行，角色没被授予这条菜单时整条不存在 ——
 * 顶栏也就没有图标（与"取消勾选就看不到入口"的授权语义保持一致）。
 */
const MESSAGES_PATH = '/settings/messages';

/** 侧栏分组：剔除站内信那一条；剔空的分组整组消失 */
const shellGroups = computed<AdminNavGroup[]>(() =>
  groups.value
    .map(group => ({ ...group, items: group.items.filter(item => item.path !== MESSAGES_PATH) }))
    .filter(group => group.items.length > 0)
);

/** 站内信入口（菜单里没有 → null） */
const messagesNode = computed(() => {
  for (const group of groups.value) {
    const hit = group.items.find(item => item.path === MESSAGES_PATH);
    if (hit) return hit;
  }
  return null;
});

/**
 * 未读数
 *
 * 拉取与轮询都在 store 里（`stores/messages.ts`）：顶栏是版式，版式不发请求。
 */
const messagesStore = useMessagesStore();

/**
 * 需要缓存（切走再回来保留现场）的页面组件名
 *
 * 判据是「列表 / 看板类、状态多、重建贵、且不持有一次性会话」：
 * 这些页切走再回来，筛选条件、分页页码、滚动位置、展开的树都该还在。
 *
 * 🔴 白名单按**组件名**匹配（`<KeepAlive include>` 用组件名，不是路由名）：
 *    匹配的是 SFC 文件名推出的 `__name`，所以这里写的都是文件名。
 *    改文件名会让它静默地不再被缓存（不报错），改名前记得同步这张表。
 *
 * 🔴 刻意排除的几类，加进来就会出事：
 *    · `ThemedRootPage`（org / discover / me 三条路由**共用这一个组件**）——
 *      按组件类型缓存会串页：打开"组织"再打开"监控"显示的是同一个实例；
 *    · `Messages` —— 有轮询与会话态（见 stores/messages.ts），缓住会一直挂在那儿；
 *    · 所有 `meta.stack` 的详情页 —— 要求每次进来都是最新数据。
 *
 * 监控 / 设置类页面也纳入缓存：它们切换频率高、重建时要重新发好几个请求，
 * 而 `useActivatedRefresh` 已保证带不同 query 进入时会刷新，不缓存也不会漏数据。
 * `FirewallWall` 有 5s 定时轮询，刻意排除。
 */
const KEEP_ALIVE_PAGES = [
  'Dashboard',
  'Users',
  'Roles',
  'Menus',
  'Apps',
  'Depts',
  'Posts',
  'OperLog',
  'LoginLog',
  'NoticeConfig',
  /* 监控 / 设置 / 应用子页：避免切回时重下 chunk + 重新拉取 */
  'Firewall',
  'FirewallSettingsView',
  'About',
  'DataManagement',
  'Devices',
  'Help',
  'MyLogs',
  'Privacy',
  'Profile',
  'Theme',
  'AppApiModule',
  'AppApis',
  'AppDetail',
  'AppDevGuide',
  'AppKeys',
  'NoticeApprovals',
  'NoticePrefs'
];

/**
 * 页面内容（内部一个 `<RouterView />`）
 *
 * 为什么由宿主造这个组件而不是让版式自己写 `<router-view>`：版式与 AppShell 处在
 * **同一嵌套深度**（都挂在这一层路由记录下），两处各写一个会把当前页渲染两遍 ——
 * 一遍在版式里、一遍在壳里。做成组件当 ctx 传下去，深度只算一次。
 *
 * 🔴 `KeepAlive` 必须**无条件**包在这里，不能写成「本页需要缓存时才包」：
 *    KeepAlive 与被缓存页面之间一旦插进一个非缓存的 vnode 类型，KeepAlive 会被
 *    卸载，它攒下的缓存全丢 —— 表现为"从列表进详情再返回，列表状态没了"。
 *    用 `include` 控制谁被缓存，KeepAlive 自身常驻。
 *
 * `max` 要比白名单条数大：KeepAlive 是 LRU，`max` 小于条目数会互相挤掉，
 * 表现为"切了三个页面后最早那个又重建了"。
 */
const RouteContent = defineComponent({
  name: 'AdminRouteContent',
  setup: () => () =>
    h(RouterView, null, {
      default: ({ Component }: { Component: VNode | null }) =>
        Component
          ? h(KeepAlive, { include: KEEP_ALIVE_PAGES, max: 40 }, { default: () => Component })
          : null
    })
});

/** 壳上下文（版式只读它；换包 / 换设备 / 换路由都会重算） */
const ctx = computed<AdminViewContext>(() => ({
  title: pageTitle.value,
  groups: shellGroups.value,
  activePath: route.path,
  stack: isStackPage.value,
  isDark: themeStore.isDark,
  user: auth.me
    ? {
        name: auth.me.profile?.nickname || auth.me.username,
        avatar: auth.me.profile?.avatar || ''
      }
    : null,
  messages: messagesNode.value
    ? {
        name: messagesNode.value.name,
        path: messagesNode.value.path,
        icon: messagesNode.value.icon,
        unread: messagesStore.unread
      }
    : null,
  content: RouteContent,
  nav: path => {
    if (route.path !== path) router.push(path);
  },
  prefetch,
  can,
  back: goBack,
  toggleTheme: () => themeStore.toggleTheme(),
  signOut: () => {
    void signOut();
  }
}));

/** 退出登录 */
async function signOut(): Promise<void> {
  await auth.logout();
  /* 换个账号进来不该带着上一个人的未读角标 */
  messagesStore.reset();
  router.replace('/login');
}

/**
 * 窄屏表格卡片化
 *
 * 装在宿主而不是版式里：两套版式（珍珠 / 口袋版）都需要，且它只依赖 DOM、与外观无关。
 * 负责把 `<thead>` 的列名抄到单元格 `data-label` 上，由 CSS 在 ≤820px 时渲染成卡片。
 */
let uninstallTables: (() => void) | null = null;
onMounted(() => {
  uninstallTables = useResponsiveTables();
  /* 顶栏未读角标：进来先查一次，之后按 store 的节奏轮询 */
  void messagesStore.refresh();
  messagesStore.start();
});
onBeforeUnmount(() => {
  uninstallTables?.();
  messagesStore.stop();
});
</script>

<template>
  <!--
    ThemeView：按「包 × 设备」挑壳版式。默认包是同步 eager 的（首帧零请求），
    wechat 这类外部包是惰性 chunk，加载完成前先显示默认壳 —— 不会白屏。
  -->
  <ThemeView page="admin" :device="device" :ctx="ctx" />

  <!--
    强制弹窗通知：挂在壳的最外层（Teleport 到 body），遮罩压过所有业务弹窗。
    队列空时它什么也不渲染，无任何开销。
  -->
  <NoticePopupModal />

  <!--
    语言切换已移入手机端「我」页的设置分组（安卓 App 标准：语言属于设置，
    不做全局悬浮按钮）。桌面端如需切换，走个人设置页；不再有全局浮层。
  -->
</template>

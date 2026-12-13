/**
 * 路由表
 *
 * 结构（**父布局路由**）：
 * ```
 * /login                          登录页（独立，不套壳）
 * /  ── AppShell（父布局：桌面顶栏 / 手机 TabBar）
 *      ├─ ''            库浏览（默认页）
 *      ├─ item/:publicId 条目详情
 *      ├─ new           上传 / 新建
 *      ├─ collections   集合管理
 *      ├─ templates     模板管理
 *      ├─ spec          AI 入库规范
 *      └─ me            个人中心
 * /:pathMatch(.*)*  →  重定向到 /
 * ```
 *
 * [!] 全局前置守卫只做一件事：**阻止未登录访问受保护页面**。它不判 cookie
 *     （前端读不到 HttpOnly 的 `sid_vault`），只读 session store 的状态 —— 而
 *     那个状态由启动探活 `session.boot()`（一次 `/me`）确认，与后端事实一致。
 *     这样首访不会再吃一次 401：探活失败即 anonymous，守卫直接送去登录页；
 *     只有运行中会话过期才由 http 拦截器兜底跳转。
 *
 * [!] 登录页自身必须放行（`to.path.endsWith('/login')`），否则会跳登录页时
 *     又被守卫拦回登录页 —— 死循环。
 *
 * [!] AppShell 是父布局组件，通过 `<router-view>` 渲染子路由。父布局组件里的
 *     `useRoute()` 拿到的是**当前完整路由**（含子路由的 name/meta），所以
 *     `activeName` / `meta.bare` 判定与原来一致。
 *
 * history base 由 `utils/base.ts` 推导（与 401 跳转共用同一份实现，避免"路由在
 * `/vault/` 下、跳转却指向 `/login`"这种静默错位）。
 *
 * @author yijiu2025
 * @since 2026-12-07
 */
import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router';
import { historyBase } from '@/utils/base';
import { useSessionStore } from '@/stores/session';

const routes: RouteRecordRaw[] = [
  {
    /*
     * 登录页必须排在 `/` 之前声明（可读性），且**独立于 AppShell 之外**：
     * 登录是全屏承台（背景柔光 + 居中卡片），套一层导航会把 100dvh 的版面切碎；
     * 同时未登录时点导航只会再撞一次 401。
     */
    path: '/login',
    name: 'login',
    component: () => import('@/views/auth/Login.vue'),
    meta: { title: '登录', bare: true }
  },
  {
    /*
     * 父布局：AppShell 提供壳（桌面顶栏 / 手机 TabBar），子路由是各内容页。
     *
     * 子路由用 `path: ''` 作为默认页（= `/`），而不是给父路由挂 name + component ——
     * 后者会让 `route.name` 变成父路由名，导航高亮与页面 title 都对不上。
     */
    path: '/',
    component: () => import('@/components/layout/AppShell.vue'),
    children: [
      {
        path: '',
        name: 'library',
        component: () => import('@/views/library/Library.vue'),
        meta: { title: '库浏览' }
      },
      {
        path: 'item/:publicId',
        name: 'item',
        component: () => import('@/views/item/ItemDetail.vue'),
        meta: { title: '条目详情' }
      },
      {
        path: 'new',
        name: 'new',
        component: () => import('@/views/create/ItemCreate.vue'),
        meta: { title: '上传 / 新建' }
      },
      {
        path: 'collections',
        name: 'collections',
        component: () => import('@/views/collections/Collections.vue'),
        meta: { title: '集合管理' }
      },
      {
        path: 'templates',
        name: 'templates',
        component: () => import('@/views/templates/Templates.vue'),
        meta: { title: '模板管理' }
      },
      {
        // 纯展示页：品类清单来自服务端 taxonomy，模板清单来自 /templates
        path: 'spec',
        name: 'spec',
        component: () => import('@/views/spec/Spec.vue'),
        meta: { title: 'AI 入库规范' }
      },
      {
        /*
         * 个人中心：账号资料 + 登录设备 + 退出登录。
         * 不是"库"的一部分（不进主视图导航），入口在账号卡/「我的」Tab 里。
         */
        path: 'me',
        name: 'me',
        component: () => import('@/views/me/Me.vue'),
        meta: { title: '个人中心' }
      }
    ]
  },
  {
    // 未知路径回到库浏览：藏宝阁没有独立 404 页，多一条路由只会多一个空白终态
    path: '/:pathMatch(.*)*',
    redirect: '/'
  }
];

const router = createRouter({
  history: createWebHistory(historyBase()),
  routes,
  scrollBehavior: () => ({ top: 0 })
});

/**
 * 会话守卫
 *
 * [!] 这里 `await session.boot()` 不是重复探活：bootstrap 里已经调用过一次，
 *     boot 内部对 ready 短路、对并发请求去重（inflight）。但首次导航可能在
 *     boot 完成前触发（status 还是 unknown），此时等它完成再判定，避免把
 *     「还没探活」误判成「未登录」。
 *
 * [!] 只拦 `meta.requiresAuth !== false` 且非登录页的路由。登录页放行，
 *     公开页（将来若有）可用 `meta.requiresAuth: false` 显式标记。
 */
router.beforeEach(async to => {
  if (to.path.endsWith('/login')) return true;
  if (to.meta.requiresAuth === false) return true;

  const session = useSessionStore();
  if (session.status === 'unknown') await session.boot();

  if (session.status === 'ready') return true;

  // anonymous / authenticating（登录中直接放过去，由登录页自己收口）
  if (session.status === 'authenticating') return true;

  return {
    path: '/login',
    query: to.fullPath === '/' ? {} : { redirect: to.fullPath }
  };
});

router.afterEach(to => {
  const title = (to.meta.title as string | undefined) || '';
  document.title = title ? `${title} · 藏宝阁` : '藏宝阁';
});

export default router;

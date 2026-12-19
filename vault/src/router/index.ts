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
 *      └─ me            个人中心
 * /:pathMatch(.*)*  →  重定向到 /
 * ```
 *
 * [!] 全局前置守卫只做一件事：**阻止确认未登录的访问进入受保护页面**。它不判 cookie
 *     （前端读不到 HttpOnly 的 `sid_vault`），只读 session store 的状态 —— 而
 *     那个状态由启动探活 `session.boot()`（一次 `/me`）确认，与后端事实一致。
 *     探活 401 即 anonymous，守卫直接送去登录页；后端/网络不可达是 unreachable，
 *     **不跳登录页**（留在原页报错可重试）；运行中会话过期才由 http 拦截器兜底跳转。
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
        // 只读会员不该进上传页；真判定仍在后端 service 层，这里是引导
        meta: { title: '上传 / 新建', permission: 'vault:item:write' }
      },
      {
        path: 'collections',
        name: 'collections',
        component: () => import('@/views/collections/Collections.vue'),
        // 管理员/超管（collection:write）或创作者（item:write）可进；真判定在后端
        meta: { title: '集合管理', permissions: ['vault:collection:write', 'vault:item:write'] }
      },
      {
        path: 'templates',
        name: 'templates',
        component: () => import('@/views/templates/Templates.vue'),
        // 管理员/超管（template:write）或创作者（item:write）可进；真判定在后端
        meta: { title: '模板管理', permissions: ['vault:template:write', 'vault:item:write'] }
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
 * [!] 只有**确认无会话**（`anonymous`：探活 401 或显式登出）才送登录页；
 *     `unreachable` 是后端/网络暂不可达，登录态未知，不能当未登录 ——
 *     放行到原页面，由页面展示错误并允许重试（否则后端一掉线就被踢去登录页）。
 *
 * [!] 只拦 `meta.requiresAuth !== false` 且非登录页的路由。登录页放行，
 *     公开页（将来若有）可用 `meta.requiresAuth: false` 显式标记。
 */
router.beforeEach(async to => {
  if (to.path.endsWith('/login')) return true;
  if (to.meta.requiresAuth === false) return true;

  const session = useSessionStore();
  if (session.status === 'unknown') await session.boot();

  // 登录中直接放过去，由登录页自己收口
  if (session.status === 'authenticating') return true;

  // 确认未登录 → 登录页（带上原地址，登录后回跳）
  if (session.status === 'anonymous') {
    return {
      path: '/login',
      query: to.fullPath === '/' ? {} : { redirect: to.fullPath }
    };
  }

  // 后端/网络暂不可达（unreachable）：登录态未知，留在页面由业务错误态兜底
  if (session.status !== 'ready') return true;

  /*
   * 权限闸门（仅引导，非安全边界）：meta.permission（单码）或 meta.permissions（多码
   * 任一命中）声明进入该页所需的权限，用 /permissions 下发的码表匹配；只读账号被挡在
   * 写页面之外。真判定始终在 service 层，硬闯路由也写不进数据。
   *
   * [!] 权限快照拿不到（permissions === null，如后端不可达时 loadPermissions 失败）
   *     时不拦：没拿到快照不等于没权限，页面自己会用只读/错误态处理。
   */
  const required = to.meta.permission as string | undefined;
  const requiredAny = Array.isArray(to.meta.permissions) ? (to.meta.permissions as string[]) : undefined;
  if (session.permissions) {
    const deniedSingle = Boolean(required) && !session.hasPermission(required as string);
    const deniedAny = Boolean(requiredAny?.length) && !session.hasAnyPermission(requiredAny as string[]);
    if (deniedSingle || deniedAny) return { name: 'library' };
  }

  return true;
});

router.afterEach(to => {
  const title = (to.meta.title as string | undefined) || '';
  document.title = title ? `${title} · 藏宝阁` : '藏宝阁';
});

export default router;

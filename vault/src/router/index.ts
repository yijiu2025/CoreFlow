/**
 * 路由表
 *
 * 六条路由（登录 / 库浏览 / 条目详情 / 上传新建 / 集合管理 / 入库规范），静态声明，没有按后端
 * 菜单动态 addRoute —— 菜单与页面文件是两套事实，动态注册一旦指向不存在的页面，
 * 报错时机在运行期且难归因。
 *
 * [!] 不做「全局」路由守卫判登录：登录态由本应用自己的 cookie（`sid_vault`）承担，
 *    **401 只有一个入口**（`api/http.ts` 的响应拦截器）。守卫再看一眼 cookie 就是
 *    第二套真相 —— 前端读不到 HttpOnly cookie，判出来的结论必然与后端不一致。
 *
 *    唯一的例外是登录页本身：它 `meta.bare` 为真，外壳不画导航，也不发起任何
 *    需要会话的请求，因此不会与 401 收口互相触发。
 *
 * history base 由 `utils/base.ts` 推导（与 401 跳转共用同一份实现，避免"路由在
 * `/vault/` 下、跳转却指向 `/login`"这种静默错位）。
 *
 * @author yijiu2025
 * @since 2026-12-07
 */
import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router';
import { historyBase } from '@/utils/base';

const routes: RouteRecordRaw[] = [
  {
    /*
     * 登录页必须排在 `/` 之前声明（可读性），但它与 `/` 不冲突。
     *
     * `meta.bare`：外壳不画顶栏与导航。理由不是"好看"，而是登录页是全屏承台
     * （背景柔光 + 居中卡片），套一层导航会把 100dvh 的版面切碎；同时未登录时
     * 点导航只会再撞一次 401。
     */
    path: '/login',
    name: 'login',
    component: () => import('@/views/auth/Login.vue'),
    meta: { title: '登录', bare: true }
  },
  {
    path: '/',
    name: 'library',
    component: () => import('@/views/library/Library.vue'),
    meta: { title: '库浏览' }
  },
  {
    path: '/item/:publicId',
    name: 'item',
    component: () => import('@/views/item/ItemDetail.vue'),
    meta: { title: '条目详情' }
  },
  {
    path: '/new',
    name: 'new',
    component: () => import('@/views/create/ItemCreate.vue'),
    meta: { title: '上传 / 新建' }
  },
  {
    path: '/collections',
    name: 'collections',
    component: () => import('@/views/collections/Collections.vue'),
    meta: { title: '集合管理' }
  },
  {
    path: '/templates',
    name: 'templates',
    component: () => import('@/views/templates/Templates.vue'),
    meta: { title: '模板管理' }
  },
  {
    // 纯展示页：不发任何请求（数据来自前端闭集 KIND_META），所以没有 bare、没有守卫
    path: '/spec',
    name: 'spec',
    component: () => import('@/views/spec/Spec.vue'),
    meta: { title: 'AI 入库规范' }
  },
  {
    /*
     * 个人中心：账号资料 + 登录设备 + 退出登录。
     *
     * 它不是"库"的一部分（不进主视图导航），入口在右上角账号卡的浮层里 ——
     * 这是身份相关操作该在的位置，混进「库浏览 / 集合树 / 入库规范」会让人
     * 以为它也是浏览视图。
     */
    path: '/me',
    name: 'me',
    component: () => import('@/views/me/Me.vue'),
    meta: { title: '个人中心' }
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

router.afterEach(to => {
  const title = (to.meta.title as string | undefined) || '';
  document.title = title ? `${title} · 藏宝阁` : '藏宝阁';
});

export default router;

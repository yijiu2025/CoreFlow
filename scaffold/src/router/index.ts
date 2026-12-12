/**
 * 路由表与守卫
 *
 * 路由是**静态声明**的（路径固定、页面固定），侧栏由 `/session/routes` 下发的
 * 菜单树渲染 —— 菜单只决定「看得见什么」，`meta.permission` 决定「进不进得去」，
 * 接口放行仍由后端 PBAC 判定。
 *
 * 🔴 不做「按后端菜单动态 addRoute」：菜单与页面文件是两套事实，动态注册一旦
 *    出现菜单指向不存在的页面，报错时机在运行期且难归因（白屏 / 404 二选一）。
 *
 * @author yijiu2025
 * @since 2026-11-09
 */
import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router';
import { setUnauthorizedHandler } from '@/api/http';
import { useAuthStore } from '@/stores/auth';
import { useThemeStore } from '@/stores/theme';
import { resolveAuthedLoginTarget } from '@/utils/redirect';

/** 公开路由（不需要登录） */
const PUBLIC_PATHS = ['/login', '/access-denied'];

const routes: RouteRecordRaw[] = [
  {
    path: '/login',
    name: 'login',
    component: () => import('@/views/auth/Login.vue'),
    meta: { plain: true, title: '登录' }
  },
  {
    path: '/',
    component: () => import('@/components/layout/AppShell.vue'),
    redirect: '/dashboard',
    children: [
      {
        path: 'dashboard',
        name: 'dashboard',
        component: () => import('@/views/dashboard/Dashboard.vue'),
        meta: { title: '工作台', permission: 'admin:dashboard:read' }
      },
      {
        /*
         * 通讯录 / 发现 / 我 —— 手机端外壳的三个栏目根页
         *
         * 它们**住在主题包里**（`theme/themes/<包>/mobile/admin/pages/`），不在 `views/`：
         * 这一屏是版式骨架的一部分，与"业务页面不知道自己长什么样"是相反的两类东西。
         * 路由仍然在这里静态声明 —— 页面文件可以跟着主题走，路由表不行（见文件头）。
         *
         * 🔴 多个手机包各有自己的三根页（pocket=微信 cell / glass=苹果玻璃）。路由只
         *    声明一次，指向 `<ThemedRootPage>` 代理，由它按当前包选版式 —— 换包即换三根页，
         *    不用给每个包复制一份路由。
         *
         * `meta.themePkg` 现在是**归属包数组**：当前生效的包不在其中时，这三条路径在本
         * 主题下不存在（守卫送回工作台）。判据写在 meta 上而不是页面里，页面才零主题判断。
         *
         * 它们**不在菜单表里**，桌面侧栏不会出现；深链进来照样能开，页面内部按权限码
         * 过滤入口。不给 `meta.permission`：能否进入由入口决定，而非整页 /no-access。
         */
        path: 'org',
        name: 'org',
        component: () => import('@/components/layout/ThemedRootPage.vue'),
        props: { page: 'org' },
        meta: { title: '组织', themePkg: ['pocket', 'glass'] }
      },
      {
        path: 'discover',
        name: 'discover',
        component: () => import('@/components/layout/ThemedRootPage.vue'),
        props: { page: 'discover' },
        meta: { title: '监控', themePkg: ['pocket', 'glass'] }
      },
      {
        path: 'me',
        name: 'me',
        component: () => import('@/components/layout/ThemedRootPage.vue'),
        props: { page: 'me' },
        meta: { title: '我的', themePkg: ['pocket', 'glass'] }
      },
      {
        path: 'system/user',
        name: 'system-user',
        component: () => import('@/views/system/Users.vue'),
        meta: { title: '用户管理', permission: 'admin:user:read' }
      },
      {
        /*
         * 用户详情（手机端的"进新页面看完整信息"）
         *
         * 桌面上详情是抽屉（`UserProfileDrawer`），手机上抽屉只会盖住半屏、
         * 而且退不回"刚才那一屏" —— 换成真路由：能深链、能按返回键、能进历史栈。
         * `meta.stack: true` 让外壳把左上角的汉堡换成返回箭头（见 AppShell）。
         *
         * 与列表用同一个权限码：能看列表就能看这条详情，接口仍由后端 PBAC 判定。
         */
        path: 'system/user/:id(\\d+)',
        name: 'system-user-detail',
        component: () => import('@/views/system/UserDetail.vue'),
        meta: { title: '用户详情', permission: 'admin:user:read', stack: true }
      },
      {
        path: 'system/role',
        name: 'system-role',
        component: () => import('@/views/system/Roles.vue'),
        meta: { title: '角色管理', permission: 'admin:role:read' }
      },
      {
        path: 'system/menu',
        name: 'system-menu',
        component: () => import('@/views/system/Menus.vue'),
        meta: { title: '菜单管理', permission: 'admin:menu:read' }
      },
      {
        path: 'system/app',
        name: 'system-app',
        component: () => import('@/views/system/Apps.vue'),
        meta: { title: '应用管理', permission: 'admin:app:read' }
      },
      {
        /*
         * 应用签名密钥（验签密钥的生命周期管理）
         *
         * 🔴 与 `system/app/:appId/apis` 不冲突：那条是 3 段、这条是 2 段，
         *    且 vue-router 静态段优先于动态段，`keys` 不会被当成 appId。
         *
         * 权限码用读权限：**看**公钥与状态是排障必需的（对不上指纹时总得能查），
         * 而生成 / 轮换 / 撤销都在页内走 `admin:app:lifecycle` + 二次验证。
         */
        path: 'system/app/keys',
        name: 'system-app-keys',
        component: () => import('@/views/system/AppKeys.vue'),
        meta: { title: '应用签名密钥', permission: 'admin:app:read', stack: true }
      },
      {
        /*
         * 应用开发指南（打包教程 / 开发要求 / 工具包下载）
         *
         * 独立成页而不是弹窗：内容有代码块与表格，还要能对着做。
         * 弹窗里放长篇文档，滚到一半被 Esc 关掉是最容易被投诉的体验。
         */
        path: 'system/app/dev-guide',
        name: 'system-app-dev-guide',
        component: () => import('@/views/system/AppDevGuide.vue'),
        meta: { title: '应用开发指南', permission: 'admin:app:read', stack: true }
      },
      {
        /*
         * 应用详情（二级页）
         *
         * 原先是 `AppDetailDialog`（680px 弹窗）。那个宽度装不下八段内容 —— 4 个统计量、
         * 基本信息、接口规模、应用入口、登录准入、域名 / 安装时间、4 条源码挂载点、
         * 停用 / 卸载 —— 只能让 body 再滚一层，手机上「滚不动」的老毛病当场复现。
         *
         * 真路由之后能深链、能按返回键（`meta.stack` ⇒ 外壳把汉堡换成返回箭头），
         * 桌面端还能把「信息类」与「证据 / 危险操作」并成两栏。
         *
         * 🔴 与 `system/app` 同为 2 段：静态段优先级高于动态段，`keys` / `dev-guide`
         *    不会被当成 appId；这条也刻意排在两条静态路由**之后**，读起来不会有歧义。
         */
        path: 'system/app/:appId',
        name: 'system-app-detail',
        component: () => import('@/views/system/AppDetail.vue'),
        meta: { title: '应用详情', permission: 'admin:app:read', stack: true }
      },
      {
        /*
         * 应用接口开关（整页，不是抽屉）—— 两级页面
         *
         * 一级页 = 模块列表（父路由，`AppApis.vue`）：桌面左栏常驻、手机整屏。
         * 二级页 = 模块下的接口列表（子路由，`AppApiModule.vue`）：桌面渲染在右栏、
         * 手机渲染成整屏二级页，靠外壳的返回箭头回一级（`meta.stack`）。
         *
         * 🔴 为什么必须是嵌套路由而不是一个组件里切 state：
         *    一级页要**常驻** —— 点模块时不能重拉一次树、不能闪 loading、不能丢筛选状态。
         *    父页 `useAppApis()` 建一次数据并 `provide`，子页 `inject` 取同一份树。
         * 🔴 子路由不能指向 `AppApis.vue`（自我嵌套）；必须带 `:systemKey`，
         *    因为 `group.key` 只在系统内唯一（见 `groupKeyOf`）。
         *
         * 权限码与列表页相同：能看应用就能看它的接口开关，接口本身仍由后端 PBAC 判定。
         */
        path: 'system/app/:appId/apis',
        name: 'system-app-apis',
        component: () => import('@/views/system/AppApis.vue'),
        /*
         * `backTo`：这一页的返回**不许走 history**，固定回应用详情。
         *
         * 为什么不能用 history：桌面端父级（本路由）与子级（`:systemKey/:groupKey`）
         * 共用同一屏 —— 左栏模块树常驻，点模块只换右栏。于是从子级 `back()` 到父级
         * 在视觉上只是"撤销一次选中"，用户看到的现象就是**「返回在返回上一步，没离开这页」**
         * （实测反馈）。整页的返回应该是"离开接口开关"，回到它挂在的那个应用。
         *
         * 手机端例外见子路由的 `backToMobile`。
         */
        meta: { title: '接口开关', permission: 'admin:app:read', stack: true, backTo: 'system-app-detail' },
        children: [
          {
            /* 模块接口（三级）：桌面渲染在右栏，手机渲染成整屏二级页 */
            path: ':systemKey/:groupKey',
            name: 'system-app-apis-module',
            component: () => import('@/views/system/AppApiModule.vue'),
            /*
             * 🔴 同一页在两种设备上的「返回」是两件事，所以拆成两个键：
             *   · 手机：父级（模块列表）是整屏第一页、子级（接口列表）是整屏第二页，
             *     子级返回**该回父级** —— 这是真的翻页，用 `backToMobile`。
             *   · 桌面：两者同屏，回父级等于没反应（见父路由注释），所以走 `backTo`
             *     直接离开整页回应用详情。
             * 判据在 `AppShell` 的 `goBack()`：mobile 优先 `backToMobile`，其余取 `backTo`。
             */
            meta: {
              title: '模块接口',
              permission: 'admin:app:read',
              stack: true,
              backTo: 'system-app-detail',
              backToMobile: 'system-app-apis'
            }
          }
        ]
      },
      {
        /*
         * 应用自带的管理控制台（容器页）
         *
         * 🔴 这是**一条**静态路由，不随应用数量增长 —— 应用的控制台产物挂在自己的
         *    `web.console.prefix` 上，这里只负责换签 + 嵌 iframe / 跳转。
         *    也不做动态 addRoute（见文件头 L8-10 的约定）。
         *
         * 分区走**路径**不走查询串：控制台内部是前端路由，`/console/orders` 这种形式
         * 才能被它自己的 router 命中（`?section=orders` 只会被当成当前页的查询参数）。
         *
         * 权限码与列表页相同：能看应用就能尝试进它的控制台；真正的准入在换签端点
         * （`POST .../console/session`）按应用 `access` 再判一次，前端只是展示层。
         *
         * 🔴 `:section(.*)*` 是**可重复通配**，不是 `:section?`：控制台分区由应用声明
         *    （`web.console.sections[].path`），可能是 `policy/rules` 这种两段路径，
         *    单段参数装不下。可重复参数在 `route.params.section` 上给的是**数组**，
         *    拼接由 `AppConsole.vue` 的 `sectionPath` 负责。零段（不带分区）同样命中。
         */
        path: 'system/app/:appId/console/:section(.*)*',
        name: 'system-app-console',
        component: () => import('@/views/system/AppConsole.vue'),
        /*
         * `backTo`：这一页的返回**不许走 history**（`AppShell` 的 `goBack` 会优先认它）。
         *
         * 页面里嵌了同源 iframe，而 iframe 的每一次导航都会进**联合会话历史**
         * （joint session history）—— 控制台自己的页内链接、`src` 重设、SPA 深链
         * 全都在里面留条目。于是 `history.go(-1)` 先在这些 iframe 条目里往回走，
         * 外层页面纹丝不动，表现就是「点返回一直在返回上一步，永远退不出去」。
         * 因此这里直接声明固定出口，由外壳 `replace` 到应用管理列表。
         */
        meta: { title: '应用控制台', permission: 'admin:app:read', stack: true, backTo: 'system-app' }
      },
      {
        /*
         * 通知配置：渠道 / 模板 / 事件订阅 / 发送记录。
         *
         * 权限码用 `notice:config:read`（通知中心自己的命名空间），而不是 admin:* ——
         * 通知运维是独立职责，应该能单独授给某个人，而不是必须给整个后台管理权。
         */
        path: 'system/notice',
        name: 'system-notice',
        component: () => import('@/views/system/NoticeConfig.vue'),
        meta: {
          title: '通知中心',
          anyPermission: ['notice:config:read', 'notice:config:update', 'notice:template:read', 'notice:template:write', 'notice:send', 'notice:approve']
        }
      },
      {
        path: 'system/notice-approvals',
        name: 'system-notice-approvals',
        component: () => import('@/views/system/NoticeApprovals.vue'),
        meta: {
          title: '通知审批',
          anyPermission: ['notice:approve', 'notice:send', 'notice:config:read', 'notice:template:read', 'notice:template:write']
        }
      },
      {
        path: 'system/dept',
        name: 'system-dept',
        component: () => import('@/views/system/Depts.vue'),
        meta: { title: '部门管理', permission: 'admin:dept:read' }
      },
      {
        path: 'system/post',
        name: 'system-post',
        component: () => import('@/views/system/Posts.vue'),
        meta: { title: '岗位管理', permission: 'admin:post:read' }
      },
      {
        path: 'monitor/oper-log',
        name: 'monitor-oper-log',
        component: () => import('@/views/monitor/OperLog.vue'),
        meta: { title: '操作日志', permission: 'admin:log:read' }
      },
      {
        path: 'monitor/login-log',
        name: 'monitor-login-log',
        component: () => import('@/views/monitor/LoginLog.vue'),
        meta: { title: '登录日志', permission: 'admin:log:read' }
      },
      {
        path: 'monitor/firewall',
        name: 'monitor-firewall',
        component: () => import('@/views/monitor/Firewall.vue'),
        meta: { title: '防火墙监控', permission: 'admin:firewall:read' }
      },
      {
        /*
         * 安全策略按功能区拆成独立页面（`/monitor/firewall/settings/blacklist` 等）。
         * 不给写权限：能看监控的人就能看配置，改配置的按钮由页面按 admin:firewall:write 自己控制。
         * `stack: true` 让手机端显示返回箭头。页内保留两个返回入口：主「返回」按钮按 URL 的
         * `back` 参数直接回到监控/遥测大盘，另一个「功能区首页」按钮用于继续挑配置区。
         */
        path: 'monitor/firewall/settings/:section?',
        name: 'firewall-settings',
        component: () => import('@/views/monitor/FirewallSettingsView.vue'),
        meta: { title: '防火墙安全策略', permission: 'admin:firewall:read', stack: true }
      },
      {
        // 1:1 复刻旧独立前端的全屏安全大屏：组件内部 fixed 覆盖视口，仅从遥测大盘入口打开。
        // 🔴 独立权限码 admin:firewall:wall：不能因为能看普通监控就自动能开大屏。
        path: 'monitor/firewall-wall',
        name: 'monitor-firewall-wall',
        component: () => import('@/views/monitor/FirewallWall.vue'),
        meta: { title: '防火墙安全大屏', permission: 'admin:firewall:wall' }
      },
      {
        // 个人设置：只改自己的界面偏好，不挂权限码 —— 任何登录用户都该能改自己的主题色
        path: 'settings/profile',
        name: 'settings-profile',
        component: () => import('@/views/settings/Profile.vue'),
        meta: { title: '个人资料' }
      },
      {
        // 登录设备管理：独立页，照参考图大标题 + 行式列表；不挂权限码（只看自己的设备）
        path: 'settings/devices',
        name: 'settings-devices',
        component: () => import('@/views/settings/Devices.vue'),
        meta: { title: '登录设备管理' }
      },
      {
        // 外观与主题：三档配置（背景 / 颜色 / 版式）。不挂权限码 —— 人人可改自己的外观
        path: 'settings/theme',
        name: 'settings-theme',
        component: () => import('@/views/settings/Theme.vue'),
        meta: { title: '外观与主题' }
      },
      {
        path: 'no-access',
        name: 'no-access',
        component: () => import('@/views/error/NoAccess.vue'),
        meta: { title: '无访问权限' }
      },
      {
        /*
         * 个人中心：访问令牌与第三方账号绑定。
         *
         * 不挂权限码 —— 每个登录用户都该能管自己的令牌，接口侧也只按
         * `request.state.user.userId` 过滤。挂成 `user:self:*` 会与"个人接口
         * 不需要授权"的设计打架。
         */
        path: 'settings/center',
        name: 'settings-center',
        component: () => import('@/views/user/Center.vue'),
        meta: { title: '账号与安全' }
      },
      {
        /*
         * 消息中心：站内信。与「通知偏好」互补 —— 那个决定"收不收"，这里存放"收到的东西"。
         * 同样不挂权限码，接口只认会话里的 userId。
         */
        path: 'settings/messages',
        name: 'settings-messages',
        component: () => import('@/views/settings/Messages.vue'),
        meta: { title: '消息中心' }
      },
      {
        /*
         * 我的操作日志：只显示本人记录（后端把用户范围钉在会话里的 userId 上）。
         * 与「日志系统 → 操作日志」不是同一页：那条要 `admin:log:read` 且能看全站。
         */
        path: 'settings/logs',
        name: 'settings-logs',
        component: () => import('@/views/settings/MyLogs.vue'),
        meta: { title: '我的操作日志' }
      },
      {
        /*
         * 通知偏好：事件 × 渠道的开关与免打扰时段。
         *
         * 与「通知配置」是两条链路：那条是管理员配渠道与模板（notice:config:*），
         * 这条是每个人配自己收什么（只需登录）。不挂权限码，接口也只认
         * `request.state.user.userId`。
         */
        path: 'settings/notice',
        name: 'settings-notice',
        component: () => import('@/views/user/NoticePrefs.vue'),
        meta: { title: '通知偏好' }
      },
      {
        /*
         * 个人设置的补充四页：数据管理 / 隐私设置 / 帮助与反馈 / 关于。
         *
         * 全部只操作本机浏览器数据或展示静态信息，不挂权限码、不调管理接口 ——
         * 任何登录用户都能看自己的界面偏好与运行环境（与 settings/theme 同一口径）。
         */
        path: 'settings/data',
        name: 'settings-data',
        component: () => import('@/views/settings/DataManagement.vue'),
        meta: { title: '数据管理' }
      },
      {
        path: 'settings/privacy',
        name: 'settings-privacy',
        component: () => import('@/views/settings/Privacy.vue'),
        meta: { title: '隐私设置' }
      },
      {
        path: 'settings/help',
        name: 'settings-help',
        component: () => import('@/views/settings/Help.vue'),
        meta: { title: '帮助与反馈' }
      },
      {
        path: 'settings/about',
        name: 'settings-about',
        component: () => import('@/views/settings/About.vue'),
        meta: { title: '关于后台管理' }
      }
    ]
  },
  {
    // 「已认证但无后台权限」独立成页（不在 AppShell 内）：此时 `/session/me` 已被
    // 403 拒绝，没有用户信息与菜单，壳子渲染出来只是一副空架子
    path: '/access-denied',
    name: 'access-denied',
    component: () => import('@/views/error/AccessDenied.vue'),
    meta: { plain: true, title: '无访问权限' }
  },
  {
    path: '/:pathMatch(.*)*',
    name: 'not-found',
    component: () => import('@/views/error/NotFound.vue'),
    meta: { plain: true, title: '页面不存在' }
  }
];

const router = createRouter({
  history: createWebHistory(),
  routes,
  scrollBehavior: () => ({ top: 0 })
});

// 401 统一收口：清状态并跳登录（带 redirect，登录后回跳）
setUnauthorizedHandler(() => {
  const auth = useAuthStore();
  auth.reset();
  const current = router.currentRoute.value;
  if (!PUBLIC_PATHS.includes(current.path)) {
    router.replace({ path: '/login', query: { redirect: current.fullPath } });
  }
});

router.beforeEach(async to => {
  /*
   * 🔴 已登录用户手动访问登录页 → 自动回跳，不让二次登录。
   *
   * 为什么必须真实问后端（`auth.load()`）：只看 `sid` Cookie 存在会把**已过期**的
   * 会话当成有效，跳到目标页后 401 又把自己踢回 `/login` → 登录页死循环。
   * `load()` 内部已按 401 / 428 / 403 / 5xx 分好类，这里只认「确实拿到了 me」。
   *
   * 挑战态 / 无权限 / 服务不可达时 `load()` 返回 false 并置好标记，此时保留登录页，
   * 让页面自己呈现状态（整页跳挑战页由 http 拦截器负责，守卫不抢）。
   *
   * `?redirect=`：沿用登录成功后的回跳目标（见 views/auth/Login.vue）。必须过白名单，
   * 且排除自指（`?redirect=/login` 会跳回自己 → 无限循环）。
   */
  if (to.path === '/login') {
    const auth = useAuthStore();
    const ok = await auth.load();
    if (ok && auth.isAuthenticated) {
      return { path: resolveAuthedLoginTarget(to.query.redirect), replace: true };
    }
    return true;
  }

  if (PUBLIC_PATHS.includes(to.path)) return true;

  const auth = useAuthStore();
  const ok = await auth.load();
  if (!ok) {
    // 🔴 被人机验证拦下 ≠ 未登录：会话仍然有效，只是这次请求被边界防护挡住。
    //    此时整页跳转已由 http 拦截器发出（→ challenge.html），守卫必须**中止导航**
    //    而不是跳登录页 —— 否则用户会在验证前就被"登出"，验证完还得重新登录。
    if (auth.challengeBlocked) return false;
    // 已停止跳转（验证反复不生效）：放行让页面渲染，由页面把提示显示出来，
    // 否则初始加载会被中止成一张白屏，用户连"该刷新"都看不到
    if (auth.challengeCapped) return true;
    // 身份有效但没后台权限：送独立说明页，**不要**回登录页 —— 再登一次结果相同，
    // 用户只会以为是自己密码错了（见 views/error/AccessDenied.vue 文件头）
    if (auth.denied) return { path: '/access-denied' };
    /*
     * 🔴 服务暂时不可达（断网 / 后端重启 / 5xx）：**放行**，不要回登录页。
     *
     * 这里拿不到"sid 是否还有效"的答案 —— 恰恰因为问不到后端。但 `sid` 是 Cookie，
     * 不因这次请求失败而消失；把人送去登录页等于要求他重登一次，而后端一恢复
     * 直接访问同一路径又能进（用户实测：`/` 跳登录、`/dashboard` 正常）。
     *
     * 真未登录不会漏：页面自己的请求会拿到 401，由 http 拦截器的
     * `unauthorizedHandler` 统一送回登录页。放行只是"先别替用户做决定"。
     */
    if (auth.unavailable) {
      /*
       * 不阻塞导航，但**后台再试一次**：后端通常几秒内就恢复，
       * 成功之后 `me` / `menus` 是响应式的，顶栏与侧栏会自己补上 ——
       * 用户不用再手动刷新一次才能看到自己的名字和菜单。
       * 失败也无害（只是重新置一次标记）。
       */
      void auth.load(true);
      return true;
    }
    return { path: '/login', query: { redirect: to.fullPath } };
  }

  /*
   * 主题私有页面（`meta.themePkg`）：当前生效的版式不是它的归属包时，这条路径在本
   * 主题下**不存在** —— 送回工作台。
   *
   * 为什么要有这一条：通讯录 / 发现 / 我住在口袋版主题包里，用的是它的导航结构与
   * cell 语言。如果在珍珠玻璃下还能打开，用户会看到"一个不属于这个主题的页面"，
   * 而且它没有任何入口能到达（菜单表里没有），只能靠手输地址或旧收藏撞进来。
   *
   * 🔴 判据必须走 `themeStore.deviceViewOf()`，不能用 `themeStore.packageId`：后者由
   *    `activeView` 解析而来，而 `activeView` 是 `<ThemeView>` **渲染时**才写进去的。
   *    守卫跑在渲染之前，读到的是上一个页面的值 —— `?th=pocket` 深链会被误判成
   *    default，把用户弹回工作台（踩过一次）。
   *
   *    `deviceViewOf()` 的优先级是「URL 显式意图 > **落盘的包** > 空」，
   *    所以不带参数的深链（用户上次选过口袋版）也能判对。
   *
   * 🔴 跳转要带上 `query`：不带的话 `?th=wechat&device=mobile` 会一起丢掉 ——
   *    用户看到的是"跳回工作台并且主题变了"。
   */
  const themePkg = to.meta?.themePkg as string | string[] | undefined;
  const themeStore = useThemeStore();
  if (themePkg) {
    /*
     * 🔴 深链/整页刷新时先用 `to.query` 直接判包，再回落到 store。
     *
     * 为什么不能只信 `deviceViewOf()`：守卫跑在 AppShell 渲染之前，此时 store 的
     * `activeDevice` 还是初始值（`standard`），`deviceViewOf()` 会去读
     * `mauth:view:standard` 而非本次 URL 指定的 mobile 包 —— 实测带
     * `?device=mobile&th=glass` 深链 `/me` 被误判成别的包弹回工作台（SPA 内点 TabBar
     * 则正常，因为那时 activeDevice 已是 mobile）。`readUrlViewIntent` 的顺序是
     * 「设备专属键 > 通用键」，这里保持同口径只取**当前设备**要用的那个包。
     */
    const q = to.query;
    const single = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);
    const urlPkg =
      (to.query.device === 'mobile' ? single(q.th_mobile) : null) ??
      single(q.th) ??
      themeStore.deviceViewOf();
    // 兼容旧的单包字符串与新的多包数组：当前包不在归属列表内 → 本主题下该页不存在
    const owners = Array.isArray(themePkg) ? themePkg : [themePkg];
    if (!owners.includes(urlPkg || '')) {
      return { path: '/dashboard', query: to.query };
    }
  }

  const permission = to.meta?.permission as string | undefined;
  const anyPermissions = to.meta?.anyPermission as string[] | undefined;
  const hasPageAccess = anyPermissions?.length
    ? anyPermissions.some(code => auth.hasPermission(code))
    : !permission || auth.hasPermission(permission);
  if (!hasPageAccess) {
    /*
     * 带上页面名：权限被撤销后，用户刷新旧链接/点收藏都会落到这里。
     * 只说"没有权限"会让人以为是系统坏了 —— 点明是哪个页面才知道该找谁开。
     */
    return { path: '/no-access', query: { page: String(to.meta?.title || to.path) } };
  }
  return true;
});

router.afterEach(to => {
  const title = (to.meta?.title as string) || '';
  document.title = title ? `${title} · 管理后台` : '管理后台';
});

export default router;

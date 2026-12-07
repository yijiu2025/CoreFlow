/**
 * 防火墙应用配置（app/firewall）
 *
 * 为什么重新有这个目录（2026-12-02）：
 *   2026-11-02 重构时 app/firewall 被删除，防护核心下沉 framework 并无条件启动；
 *   `05-firewall.js` 的注释至今仍标着它的位置，`auto-responder.js` 也留着
 *   `registerEmailAlertSender` 的注入点等人接。结果：邮件告警是死功能、
 *   审计 DAO 寄居在 admin、命令行没有防火墙入口。本 app 把这些**应用层能力**归位：
 *     · 告警接入通知系统发信通道（framework/support/notice）
 *     · 防火墙专属审计 DAO
 *     · CLI 运维命令
 *   防护引擎本身仍在 framework/ingress/firewall，本 app 不重复装配管道
 *   （重复装配会导致限流/统计 ×2，历史踩过）。
 *
 * 🔴 2026-12-07：本 app **没有独立管理后台**，也不再挂任何前端产物。
 *   防火墙的管理面由管理后台承载，三处各就各位：
 *     · 页面 —— `scaffold/src/views/monitor/` 下的 `Firewall.vue` /
 *       `FirewallSettingsView.vue` / `FirewallWall.vue`，路由 `/admin/monitor/firewall*`，
 *       由 `scaffold/src/router/index.ts` 的 `meta.permission` 守着；
 *     · 接口 —— `src/api/admin/v1/firewall.js`，挂在 `/api/admin/v1/firewall/*`；
 *     · 权限码 —— `admin` 域的 `admin:firewall:*`。
 *   本文件只负责「应用记录」这件事：内置标记、权限命名空间、告警注册。
 *   `/api/firewall` 只剩人机挑战一条路由（登录前用），与后台无关。
 *
 * @author yijiu2025
 * @since 2026-12-02
 * @since 2026-12-07 删除 `web.console` 与 `access`，管理面归并到 admin
 */
const firewallConfig = {
  app_id: 'firewall',

  /**
   * 权限命名空间映射：本应用的身份是 `firewall`，但权限码全住在 `admin` 域
   *
   * 防火墙的权限码是 `admin:firewall:*`（注册在 `ADMIN_PERMISSIONS.FIREWALL`，
   * 见 `permission/index.js` 文件头），角色、菜单、授权记录也都存在 `admin` 命名空间下。
   * `app-registry.js` 的 `resolvePermissionAppId` 统一读本字段，把 appId 翻成命名空间。
   *
   * 🔴 不写本字段的后果不是报错，而是**静默归零**：
   *    · 应用管理页的「角色 / 菜单 / 权限码」三个计数按
   *      `resolvePermissionAppId(appId)` 取键（`app-overview.service.js:81,492`），
   *      没有映射就按 `firewall` 取，取到 0 —— 页面上防火墙一栏显示「0 个权限码」，
   *      而实际有一整套 `admin:firewall:*`；
   *    · 任何以 `firewall` 为 appId 的 `getPermissions()` 都会落到
   *      `app_id IN ('firewall','GLOBAL')` 查角色（`permission-loader.js:131`），同样查空。
   *
   * 🔴 不要反过来把码迁到 `firewall:*` 域：那是破坏性迁移，存量授权
   *    （`iam_role` 策略里的 `admin:firewall:*`）会全部失效。
   */
  permission_app_id: 'admin',

  name: '防火墙',
  /** 平台内置：防护与审计属于基础设施，不允许在应用管理里停用或卸载 */
  builtin: true,
  description: '防火墙应用层：告警通知、操作审计与运维命令；防护核心由 framework 启动',

  /**
   * 启动期注册应用侧插件（loader 10-apps 调用，此时 DB / 模型已就绪）。
   * 动态 import 是为了让 config.js 保持纯元数据，避免 loader 读配置时就拉起投递依赖。
   */
  init: async function registerFirewallApp() {
    const { registerFirewallAlertSenders } = await import('./index.js');
    registerFirewallAlertSenders();
  },

  /**
   * 管理类应用：显式不自动授予任何默认角色。
   * 防火墙权限沿用 admin 域的 `admin:firewall:*`（见 permission/index.js），
   * 不能因为装了这个 app 就给每个授权者开能关闭防护的高危权限。
   */
  default_role: null

  /*
   * 🔴 这里**故意**既没有 `web` 段，也没有 `access` 段（2026-12-07 删除）。
   *
   * 这两段原本是为一套「应用自带控制台」准备的：`web.console` 声明 iframe 挂载点，
   * `access` 声明谁能换签进那个挂载点。本应用现已确认没有独立管理后台
   * （页面、接口、权限码都在 admin 侧，见文件头），于是：
   *
   *   · `web.console` 没有可服务的东西。之前挂的 `webapps/firewall/console/`
   *     是 9.6KB 的手写验证载体（源自 `scripts/fixtures/firewall/`），
   *     文件头自己写着「没有任何构建步骤」「只把三条容易坏掉的链路实时显示出来」——
   *     它不是后台，用户点「进入控制台」进来的是一个探针页面。
   *     载体已随本次改动删除，`scripts/fixtures/` 目前为空。
   *
   *   · `access` 没有任何执行点。`checkAppAccess` 只在两种情况下被调用：
   *     有前端挂载点（`web-apps.js:339`）或有以该 appId 建立的会话
   *     （`session-api.service.js:107,266`）。这两条路对 firewall 都已不存在
   *     —— 删掉 `src/api/firewall/system.json` 的 `app_id` 之后，
   *     `/api/firewall/*` 解析为「共享系统」（`requestAppId === null`），
   *     不再换签、不再建 `sid_firewall`。
   *
   * 留一段不生效的准入声明比不留更糟：读配置的人会以为这里有一道闸，
   * 于是不再去确认真正的闸在哪。真正管住防火墙的是 admin 侧三样东西：
   * 路由 `meta.permission`、菜单种子的 `permission` 字段、
   * 以及 `/api/admin/v1/firewall/*` 每条路由上的 `admin:firewall:*` 码。
   *
   * 框架能力本身没删：`web.console` / `access` / 换签端点都还在，供形态 B 的外部
   * 应用使用（见 `docs/standards/app-console-integration.md`）。
   */
};

export default firewallConfig;

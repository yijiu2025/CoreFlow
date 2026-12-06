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
 * @author yijiu2025
 * @since 2026-12-02
 */
const firewallConfig = {
  app_id: 'firewall',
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
  default_role: null,

  /**
   * 前端产物挂载：**只挂控制台，没有用户端前端**。
   *
   * 防火墙没有面向终端用户的页面（防护核心在 framework 无条件启动），所以这里
   * 只声明 `web.console`：平台「应用管理 → 防火墙 → 进入控制台」会用同源 iframe
   * 嵌入 `webapps/firewall/console/`。
   *
   * 🔴 不写 `web.enabled` / `web.prefix`：`listWebMounts` 的两个开关是独立的
   *    （主挂载点看 `web.enabled`，控制台看 `web.console.enabled`）。为了挂个控制台
   *    去编一个空的 `/firewall` 主挂载点，只会凭空造一个 404 的入口。
   *
   * 🔴 `console.prefix` 必须与任何主挂载点不同，且初始化时归一（`normalizePrefix`）。
   * 🔴 控制台默认 `requireAuth=true`：没有 `sid_firewall` 的请求拿到 403，
   *    页面壳不对未登录者开放。
   */
  web: {
    console: {
      enabled: true,
      mode: 'embed',
      prefix: '/firewall-console',
      dir: 'firewall/console',
      label: '防火墙控制台',
      sections: [{ id: 'overview', label: '防护概览', path: '/overview' }]
    }
  }
};

export default firewallConfig;

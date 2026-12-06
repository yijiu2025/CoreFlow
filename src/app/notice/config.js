/**
 * 通知应用配置
 * 供 loader 扫描时读取
 *
 * @author yijiu2025
 * @since 2026-08-17
 */
const noticeConfig = {
  app_id: 'notice',
  name: '通知中心',
  /** 平台内置：所有业务应用共用（邮件 / 企业微信 / Webhook 下发），不面向外部授权 */
  builtin: true,
  description: '统一通知服务中心，负责邮件、钉钉、微信等多种通道的配置与下发',

  /**
   * 启动期注册通知域的自动投递（一个通配订阅，覆盖全部事件码）。
   *
   * 🔴 这里只挂一次通配订阅，不针对任何具体事件码 —— 事件定义与路由都在管理后台维护，
   *    后台增删事件不需要回来改代码。
   *
   * 用动态 import 是为了让 config.js 保持"纯元数据"：loader 读它时只拿配置，
   * 真正加载投递服务推迟到 init 执行（此时 DB 与模型已就绪）。
   */
  init: async function registerNoticeEventBus() {
    const { registerNoticeEventHandlers } = await import('./services/event-bus.service.js');
    registerNoticeEventHandlers();
  },

  /**
   * 默认角色：**显式不自动授予**
   *
   * 本应用只有一个 `notice_admin`(rank 60)，任何"默认角色"都等于把管理员发给
   * 每个授权者。写 `null`（而不是省略）是为了让启动期审计知道这是**有意为之**，
   * 不会每次都提示"未声明默认角色，将回落为最低职级"。
   *
   * 🔴 不要把这行删成"没写"：没写 = 走兜底，兜底会因为 rank > 20 而跳过授予，
   *    同时每次启动刷一条 error，看起来像故障。
   */
  default_role: null
};

export default noticeConfig;

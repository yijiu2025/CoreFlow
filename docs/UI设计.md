# UI 设计 · CoreFlow 管理后台与业务界面

> 状态：✅ 已落地（规范入口）
> 本仓 UI 代码主要是 `scaffold/` 管理后台；`oauth21/`、`vault/` 为独立嵌套仓，各自以对应前端仓规范为准。
> 详细规则以 [界面设计规范](./standards/ui-design-standard.md) 与 [界面文案密度](./standards/ui-copy-density.md) 为准，本页只做项目级索引与验收清单。

## 页面清单

| 区域               | 页面 / 形态                                                                                                        | 代码入口                               | 设计规范                                                                        |
| ------------------ | ------------------------------------------------------------------------------------------------------------------ | -------------------------------------- | ------------------------------------------------------------------------------- |
| 管理后台 scaffold  | 登录 / 应用管理 / 用户 / 权限 / 守卫 / 防火墙 / 通知 / 密钥 / 监控 / 设置                                            | `scaffold/src/views/`                  | 静默控制台 quiet（[theme-quiet.md](./standards/theme-quiet.md)）                |
| 应用自带管理页     | 应用在 `config.js` 声明 `web.console`，构建到 `webapps/<app>/console/`；应用管理自动发现入口并换签 `sid_<appId>`    | 应用仓 + `src/api/admin/v1/apps.js`    | [app-console-integration.md](./standards/app-console-integration.md) §10         |
| 藏宝阁 / oauth21 前端 | 独立嵌套仓，本仓只提供 API 与 HTTP 线协议                                                                         | 独立仓 `vault/`、`oauth21/`            | 各自前端仓；线协议见 [auth-integration.md](./standards/auth-integration.md)      |

## 设计原则（硬约束）

- 布局自释、信息层级清晰；**单一主色、无渐变**（按界面设计规范）。
- 图标使用 Lucide 线性图标，**不用 emoji 充当 UI 图标**。
- 四档字号与 **8px 间距网格**；不叠卡片，阴影只给浮层 / 弹层。
- 不编造数据；空态、加载、错误、无权限态必须真实呈现。
- 文案密度：界面不写解释性小字、接口路径、结构旁白、空态教程（见 [ui-copy-density.md](./standards/ui-copy-density.md)）。
- 管理后台 `scaffold/` 是锁死框架：**禁止**往 scaffold 加业务页面 / 路由、往 `sys_menu` 加菜单迁移、往 `ADMIN_PERMISSIONS` 加应用权限码、往 `src/api/admin/v1/` 写业务接口；应用管理页走 `web.console`（见 [app-console-integration.md](./standards/app-console-integration.md) §10）。
- 应用控制台使用独立 cookie `sid_<appId>`；进入控制台的换签只通过 `POST /api/admin/v1/apps/:appId/console/session` 显式触发，应用保持独立登录。

## 组件状态清单

每个按钮 / 输入框 / 卡片 / 弹窗按实际适用覆盖：默认、hover、focus、active、disabled、loading、空态、错误态、无权限态。

## 验收清单

- [ ] 视觉与令牌符合 [ui-design-standard.md](./standards/ui-design-standard.md) 八条。
- [ ] 文案通过 [ui-copy-density.md](./standards/ui-copy-density.md) 自检。
- [ ] 管理后台页面符合 [theme-quiet.md](./standards/theme-quiet.md)。
- [ ] 业务应用管理页没有侵入 scaffold，走 `web.console` 自动发现与换签。
- [ ] 关键流程在桌面与移动端真实浏览器走通（含空态 / 异常 / 无权限）。

# 规范（standards）

本目录以**后端**规范为主。2026-10-31 起，多数前端工程已迁出
（`oauth21` / `posecraft` / `admin` / `poseadmin` / `firewall` / `phonecopy` 各自独立维护），
原先前端与主题类规范已整体移入
[archive/legacy-frontend/](../archive/legacy-frontend/)。
**`scaffold/`（管理后台前端）是留在本仓的例外**，它的主题规范收录在下方「前端（scaffold）」一节。

## 规范文档

| 文档 | 内容 |
| --- | --- |
| [git-release-rules.md](./git-release-rules.md) | **Git 提交 / 版本号 / 分支 / 发版统一规则**（`npm run` 脚本、tag 与 Release 的判定依据） |
| [ui-copy-density.md](./ui-copy-density.md) | **界面文案密度**：界面上不写解释性小字（接口路径、结构旁白、空态教程）；判据、必删三类、可留四类、提交前自检清单 |
| [ui-design-standard.md](./ui-design-standard.md) | **界面设计规范（八条）**：布局自释 / 单一主色无渐变 / Lucide 线性图标零 emoji / 四档字号与 8px 间距 / 不叠卡片且阴影只给浮层 / 不编造数据 / Linear 参照 / 代码注释精简只写为什么；含令牌取值与自检清单 |
| [auth-integration.md](./auth-integration.md) | 认证集成：`/oauth2.1` 作用域、CSRF 与签名契约、接口清单、限频阈值（前后端共同遵守的线协议） |
| [app-console-integration.md](./app-console-integration.md) | **业务应用自带管理后台如何接进现有后台**：三种接入形态、`web.console` 字段、`sid_<appId>` 会话换签、跨域白名单、分期落地；**§10 应用自带管理页落地规范**（应用管理自动加载、不进 admin 菜单/路由/权限域，藏宝阁内容审核控制台为范例） |
| [frontend-four-packages.md](./frontend-four-packages.md) | **前端应用四件套接入规范**：skinsuite / wb-logkit / stable-deviceid / challenge-client 四个共享包新应用必须全接；双形态源码直供接入法（config/aliases.ts 单一来源）、各包装配要点、接入清单、发布规则 |

## 前端（scaffold）

| 文档 | 内容 |
| --- | --- |
| [theme-quiet.md](./theme-quiet.md) | 管理后台的视觉风格「**静默控制台（`quiet`）**」：命名、R1–R8 视觉规则、`--mauth-*` 令牌取值、落地文件与验收清单 |

## 最佳实践（best-practices）

跨项目通用的**后端**手段沉淀，逐文件清单见 [best-practices/README.md](./best-practices/README.md)：

| 文档 | 内容 |
| --- | --- |
| [security.md](./best-practices/security.md) | 密码哈希（scrypt）、防重放、CSRF、限频、失败锁定、Cookie、安全响应头、代理信任 |
| [performance.md](./best-practices/performance.md) | 缓存（含权限缓存键的正确形态）、连接池、优雅关闭、慢请求告警 |
| [testing.md](./best-practices/testing.md) | 测试铁律（毒丸判据）、目录结构、分层优先级、覆盖率口径、Redis 套件写法 |

## 已迁出的前端规范

原 `frontend-*` / `theme-*` / `coding-standard` / `browser-baseline` / `pwa-guide` 共 13 篇，
现位于 [archive/legacy-frontend/](../archive/legacy-frontend/) 且已标注「路径失效」。
需要前端规范请到对应前端仓：

- `oauth21` → <https://github.com/yijiu2025/oauth-web>
- 其余前端（`posecraft` / `admin` / `poseadmin` / `firewall` / `phonecopy`）各自维护

总入口（全部文档的地图）在 [../README.md](../README.md)。

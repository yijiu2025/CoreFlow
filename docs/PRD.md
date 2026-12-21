# PRD · CoreFlow 后端框架与配套管理系统

> 状态：✅ 已落地（2026-12-22 梳理）
> 产品需求与验收总纲；详细实现规范以 [AGENTS.md](../AGENTS.md) 与 [文档地图](./README.md) 为准。

## 背景与目标

CoreFlow 是 Fastify v5 + Sequelize v6 的可自托管后端框架，把每个项目都要重写的认证、授权、限流、拦截、审计收拢成框架能力；同一套底座承载本仓业务应用（`vault` 藏宝阁后端等）与配套管理后台。

- **给谁用**：需要自托管后端的团队 / 内部业务开发者 / 通过 HTTP 线协议接入的任意前端。
- **解决什么问题**：避免重复实现认证、PBAC 权限、防火墙、OAuth 2.1 与文件存储；统一安全边界与部署形态。
- **一句话目标**：克隆即可运行，模块可插拔，安全默认 fail-closed，文档与实现同步。

## 第一版范围（当前基线 ✅）

| 领域         | 已交付能力                                                                     | 入口                                                                    |
| ------------ | ------------------------------------------------------------------------------ | ----------------------------------------------------------------------- |
| 认证         | Session Cookie / JWT Bearer、RSA 登录、HMAC Cookie、nonce 防重放、双令牌续期   | `src/framework/security/auth/`                                          |
| 权限         | PBAC（deny 优先、通配符、角色权重）+ System → Group → API 三级守卫              | `src/api/guard.js`、`src/framework/security/pbac/`                      |
| 防火墙       | 五层管道：连接追踪 → 封禁 → 挑战 → Bot 检测 → 地理围栏 / 端点限频              | `src/framework/ingress/firewall/`、`src/app/firewall/`                  |
| OAuth 2.1    | 授权码 + PKCE、客户端凭证、设备码、OIDC 发现、刷新令牌轮换与盗用检测            | `src/app/oauth21/`、`src/api/oauth21/v1/`                               |
| 应用与后台   | 应用清单 / 权限注册、应用包导入验签、`scaffold/` 管理后台、应用自带 `web.console` | `src/app/`、`scaffold/`、`src/api/admin/v1/`                            |
| 藏宝阁 vault | 模板与积木内容库、文件存储、公开 / 匿名分享、审核、导出、AI 提示词              | `src/app/vault/`、`src/api/vault/v1/`、`src/api/vault-share/v1/`        |
| 基础设施     | Umzug 迁移、Redis 可选但语义明确、Docker、CI/CD、VitePress 文档站               | `migrations/`、`src/framework/persistence/`、`.github/`、`docs/`        |

## 明确不做（非目标）

- 不托管独立业务前端：`posecraft` / `admin` / `poseadmin` / `firewall` / `phonecopy` 各自维护；`oauth21/`、`vault/` 为独立嵌套仓，源码不入本仓索引，仅通过 HTTP 线协议交互。
- 不做多租户计费或商业 SaaS 运营面板。
- 暂不自动生成 OpenAPI（见 [路线图](./roadmap/index.md) P2）。
- 不在业务代码里内联复制 `packages/` 共享包实现。

## 功能验收条件

- [ ] `npm test` 与 `npm run test:coverage` 全绿（覆盖率不低于 `jest.config.js` 棘轮）。
- [ ] `npm run verify:all` 通过（文档链接 / 守卫 / 锁 / 队列等静态与契约关卡）。
- [ ] `npm run migrate` 后 `npm run dev` 可启动；`/v1/health/live` 返回 200，依赖不可用时 `/v1/health/ready` 返回 503。
- [ ] 认证 / 权限 / 防火墙 / OAuth 2.1 / vault 关键链路有真实测试（非手写常量自证）。
- [ ] 新增接口走 `registerSecureRoute()`，带 schema 与登录 / 权限判据；新增模型走迁移与命名空间注册。
- [ ] 新增文档登记 [docs/README.md](./README.md)，`npm run verify:docs` 通过。

## 非功能要求

- **运行时**：Node ≥ 24、MySQL ≥ 8；Redis 可选（多实例必须）。
- **安全**：配置凭据只从环境变量或密钥服务读取，源码 / 示例 / 测试不写可用凭据字面量；服务端请求 URL 仅允许 http / https，发请求前校验 host 并拒绝 localhost、环回、私有和保留地址；生产 CORS 与代理信任 fail-closed。
- **兼容与风格**：ESM（`"type": "module"`）；全仓 LF（Windows 专用 `.cmd` / `.bat` 除外）；`src/` 内导出收拢到文件末尾。
- **可靠性**：所有异步外部操作有超时；定时器 / 防抖有 `onClose` 优雅关闭路径；所有 `continue` / `return` 跳过路径留日志。
- **文档**：简体中文；与代码同一变更同步更新；相对链接必须真实存在。

## 相关文档

- 文档地图：[README.md](./README.md)
- 模块影响范围：[模块地图.md](./模块地图.md)
- 界面规范：[UI设计.md](./UI设计.md)
- 阶段目标：[里程碑.md](./里程碑.md)
- 踩坑记录：[错误台账.md](./错误台账.md)

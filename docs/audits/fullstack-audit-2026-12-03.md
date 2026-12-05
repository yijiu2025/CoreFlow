# 全前后端系统审查报告（2026-12-03）

> 目标：权限 / 安全性 / 缺失功能 / 代码结构 / 代码质量 / 设置有效性 / 日志与审计 / Redis·DB 写入卫生 / 写入删除对称性 / 内存泄漏。
> 原则：只报**真实存在**的问题，不报猜测；每个结论都有可复现的判据。

## 一、审查范围与方法

| 层 | 覆盖面 |
| --- | --- |
| 后端 | 254 条 `registerSecureRoute`、58 个 group、94 个权限码、8 份 `src/config/*.js`、8 个 app 模块 |
| 前端 | `scaffold/src` + `oauth21/src`，194 处 API 调用点 |
| 方法 | 4 个只读枚举/扫描脚本 + 真实请求集成测试 + 全量 Jest + 精确 XSS 探针 |

**基线**：263 suites / 2793 tests 全绿（EXIT=0），与上一轮一致，无回归。

## 二、结论摘要

| 级别 | 数量 | 内容 |
| --- | --- | --- |
| P0 / P1 | **0** | 无越权、无注入、无可绕过的认证链 |
| P2 | **0** | 本轮未新增 |
| P3 | **4（已全部修复）** | 死配置组、审计缺变更前后值、未接入的死代码、Jest 临时目录排除（验证中发现） |

## 三、逐项结果

### 1. 前后端 API 契约 —— 无断链

- 后端 254 路由，前端 194 调用，**192 条精确匹配**。
- **0 条**「前端调用但后端不存在」，**0 条** method 不一致。
- 2 条未匹配逐一核实为假阳性：
  - `GET /user/v1/check-nickname`：源码注释明确「前端零调用预留」，未接线属预期。
  - `GET /oauth2.1/csrf`：框架级路由（测试直接 inject），非 `registerSecureRoute` 注册。
- 63 条后端路由当前前端未直接消费，逐类核对均合理：OAuth/OIDC 标准端点（`/token`、`/revoke`、JWKS、discovery）、健康探针、邮件追踪像素、导出下载、以及由 CLI/外部客户端消费的接口。

### 2. 设置有效性 —— 防火墙全绿，静态层发现死配置

- 防火墙 65 项回归（62 defense 字段 + panel 键）**全部通过**：PATCH 合法值后读取器立即拿到；39 个业务源码文件静态扫描确认每个字段有真实消费点。
- 8 份静态配置共 47 个声明键：4 个初扫可疑项经核实均有效（`retirementGraceSeconds` 默认值在 keys/config.js；`expectedHostname/expectedAction` 走解构赋值；`maxSessionsPerApp` 在 `config/constants.js` 被读取）。
- **真实问题 3 个键**（详见第四节 P3-1）。
- 审计完整性：`PATCH /firewall/settings` 记录了 `changedKeys / userId / ip / userAgent / appId`，面板键改动也进审计（上一轮已修）。

### 3. Redis / DB 写入卫生 —— 在用路径干净

- 在用一次性凭证全部具备 TTL + 消费后删除：
  - reset token：1800s TTL，消费后 `delete`；
  - OAuth authorization code：`redis.del`；
  - device code：两个 store 同步删除；
  - QR ticket：`QR_TTL` 每次写入都带，消费后 `delete`；
  - 滑块：`getDel` 原子消费。
- 降级 / 长生命周期 Map 均有边界：
  - `resilient-store.memoryFallback`：容量上限 + 过期清理 + 拒绝新 key；
  - `telemetry/store.js`：records / ipStats / pathStats / regionStats 四类 cap + `pruneToTop()`；
  - `button-grant`：60s / 15s TTL + 失效入口；
  - `alertCooldown`：上限且只对新增 key 淘汰；
  - `rate-limiter`：`MAX_LIMITERS` 复用。
- 清理任务齐备：session 90 天、audit 365 天（batchSize 分批）、deactivation 7 天。
- 死代码里存在无 TTL 的 `set()` 覆盖（QR `scan()` / 滑块 `verify()` 失败重试），但这两个 service 从未被业务调用，**不会产生实际垃圾数据**。

### 4. 权限 / 安全 —— 0 P0/P1

- 权限系统上一轮已完成全链路审查（94 码 / 253 路由 / 0 未定义 / 0 未解析声明），10 项真实请求级联绕过测试通过，P2/P3 已闭环。
- XSS：后端白名单清洗 + 精确判据探针，真实漏洞 **0**（初版探针的 `onload` 命中是已被转义的文本）。
- SQL 注入：动态 SQL 集中在 `log.dao.js`，`buildLoginFilter()` 返回 `{whereSql, replacements}`，所有用户输入走参数化。
- 命令注入：业务代码无 `exec`/`spawn` 调用（仅 Redis pipeline 的 `.exec()` 与测试）。
- 开放重定向：唯一 `reply.redirect()` 的 `returnUrl` 来自服务端配置，`provider` 仅作编码后的查询值。
- SSRF：防火墙告警 Webhook 与通知 Webhook 双通道都有 URL 校验 + 专项测试；`allowPrivateWebhook` 默认 false。
- 日志敏感信息：未见明文记录密码/token/密钥。

### 5. 代码结构 / 质量

- conventions 测试（utils 门面、app 隔离、framework/app 边界、import 解析、dialog 挂载等）全绿。
- 构建期告警 `未知配置段 "https"` 来自 `app-config.test.js` 故意构造的样例，非真实配置问题。

## 四、真实问题清单（P3）

### P3-1 静态配置存在 2 个「声明但从不消费」的键

- `src/config/verify_config.js` 的 `qrcode.pollInterval`：前端 `oauth21/src/composables/useQrLogin.ts:76` 硬编码 `setInterval(..., 2000)`，后端下发的任何值都不生效。
- `src/config/verify_config.js` 的 `device.fingerprintFields`：全仓仅默认值定义，无任何读取点。
- 根因：`framework/security/verify/{qrcode,slider}` 两个 service 是**未接入的死代码**（仅 README 引用），实际扫码走 `app/oauth21/services/qr.service.js`（该实现干净、有 TTL）。`qrcode.ttl`、`slider.tolerance` 同属这组死配置。
- 影响：运维改这些键「以为生效了」但完全没有效果，属于配置陷阱。
- 建议：要么删除死代码与对应配置键，要么把 framework 实现接回业务并让前端读取下发值（二选一，不要保留半接线状态）。

### P3-2 设置变更审计不记录变更前后值

- `PATCH /firewall/settings` 的 `details` 只有 `changedKeys` 与 `misplaced`，没有旧值/新值。
- 影响：能知道「谁改了 showTrajectory」，但无法从审计判断改成什么、是否误改。
- 建议：对非敏感键补 `before/after`；对白名单/密钥类字段只记哈希或长度，避免敏感值入日志。
- ✅ **已修复**：`PATCH /firewall/settings` 审计 details 新增 `changes`，逐键记 `before/after`；`email / recipients / webhookUrl` 记 `[REDACTED]`，长字符串截断 200 字符。新增集成测试断言普通值留痕且凭据不进审计表。判 defense/panel 归属用 `PANEL_DEFAULTS` 显式判断（不能靠 `before` 是否有键——新增字段会误判）。

### P3-3 framework verify 的 QR / 滑块 service 是死代码

- 无业务 import；其中的无 TTL `set()` 覆盖若将来被误接回 Redis，会清掉 TTL 造成永久 key。
- 建议：随 P3-1 一并清理或接线。
- ✅ **已修复**：随 P3-1 一并删除，并清理 `pow/service.js` 注释与 `app.test.js` 里指向不存在路由的 fixture URL。

### P3-4（验证中发现）Jest 未排除 `.tmp/` 临时目录

- `jest.config.js` 只排除了历史约定的 `.tmp-probe/`，实际使用的 `.tmp/` 被漏掉。`.tmp/` 里两份工作区副本被 `**/src/__tests__/**` 全量收集 → jest-haste-map 模块重名 + 内存暴涨 → 全量 Jest 以 SIGABRT 崩溃（表象像代码坏了）。
- ✅ **已修复**：`testPathIgnorePatterns` / `modulePathIgnorePatterns` 同时排除 `/\.tmp/`；重跑全量 263 suites / 2799 tests 全绿，日志 `.tmp/` 命中 0。

## 五、还需要检查什么（本轮静态审查覆盖不到）

1. **运行时 Redis/DB 实证**：`SCAN` 全库统计无 TTL key、MySQL `SHOW PROCESSLIST` 与慢查询日志，验证静态结论在真实流量下成立。
2. **依赖安全**：`npm audit` 与过期依赖、传递依赖供应链风险（本轮未做）。
3. **长稳/泄漏**：WebSocket 连接与句柄泄漏、heap snapshot 前后对比（压测只覆盖了三处上限串联）。
4. **文件上传**：路径穿越、大小限制、MIME 伪造、病毒扫描缺失（`storage/<app>` 私有文件）。
5. **身份链路实测**：OAuth `state` 重放窗口、PKCE 绑定、authorization code 重放的端到端验证。
6. **多实例竞态**：配置热更新与 guard 同步在高并发下的竞态压测（已有测试，未做压力验证）。
7. **通知投递死信**：Webhook/邮件失败重试、退信与死信队列是否有边界与清理。
8. **前端产物**：构建后死代码、懒加载路由的权限声明与后端消费一致性。
9. **备份恢复**：`data/` 卷丢失后各配置兜底行为（静态已确认有默认值，未做真实恢复演练）。
10. **PII 擦除完整性**：注销后 `username_snapshot/email_snapshot` 的保留期限与合规边界。

## 六、验证记录

| 项目 | 结果 |
| --- | --- |
| 全量 Jest | 263 passed / 4 skipped，2799 tests passed，EXIT=0（含本轮新增审计测试；`.tmp` 副本已排除） |
| API 契约枚举 | 254 后端 / 194 前端 / 192 匹配 / 0 断链 |
| 设置有效性 | 65/65 passed |
| 前端 typecheck | 通过（8 步门禁 + 表格/弹窗/样式守卫） |
| git diff --check | 通过 |

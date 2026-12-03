# 权限系统全链路审查报告（2026-12-03）

## 审查范围

- **权限码**：94 个定义码（admin / user / oauth21 / notice / guard 五个命名空间）
- **API 路由**：253 条（`registerSecureRoute` 枚举）+ 54 个组级元数据 + 1 条裸路由 + 0 条 WS
- **核心文件**：`src/api/guard.js`（级联守卫）/ `guard-config.js`（DB 覆盖与放宽签名）/ `access-scope.service.js`（授予范围与职级压制）/ `app-switch-policy.service.js`（二次验证策略）
- **审查维度**：有效性 · 安全性 · 可绕过性 · 逐权限全链路 · 逐 API 全链路 · 权限合理性

---

## 一、结论摘要

| 审查项 | 结论 | 证据 |
|---|---|---|
| 权限码定义完整性 | ✅ 通过 | 94 个定义码，0 个未定义引用，0 个未解析声明 |
| 守卫级联（系统→组→API） | ✅ 通过 | 每级 `reply.sent` 早退；新增真实请求集成测试 10 项全绿 |
| deny 优先 / 通配 / any / all | ✅ 通过 | 防火墙集成测试 + 本次级联测试覆盖 |
| 写接口挂 read 权限 | ✅ 误报，均有纵深校验 | 详见第三节 |
| high_risk 无 freshPermission/safe | ⚠️ 纵深防御建议（非漏洞） | 详见第四节 |
| 死权限码 | ℹ️ 分类处置 | 31 个，绝大多数为通配/菜单/历史遗留，详见第五节 |
| 无 API 级权限的公开路由 | ✅ 均为有意公开 | 详见第六节 |

**总体判定：未发现可利用的越权或绕过漏洞。** 权限系统具备多级纵深（会话指纹 → 级联守卫 → 动态授权范围 → 二次验证 → 审计），设计完整度高于常见后台系统。以下为分级观察项与加固建议。

---

## 二、逐权限全链路

对 94 个权限码逐一核对：定义（`permission/index.js`）→ 元数据（`actionMetaRegistry`）→ 默认角色（`roles.js`）→ 菜单/按钮 → guard `requirePermission` → API handler → 前端消费。

- **41 个权限码**被 41 条路由直接声明消费。
- **22 个权限码**仅由菜单/按钮/默认角色消费（如 `admin:user:*`、`oauth:client:read`），属预期设计。
- **31 个权限码**无直接消费点，分类见第五节。
- **0 个**未定义引用（路由不会因拼错权限码而对所有人 403）。
- **0 个**跨域权限引用（路由应用域与权限码域错配）。

---

## 三、写接口挂 read 权限——逐条证伪

静态扫描发现 6 条写方法挂 read 类权限。逐一深入核对后，**全部为误报**，均存在更强的动态闸门：

| 路由 | 声明权限 | 实际纵深闸门 |
|---|---|---|
| `PUT /apps/switch-policy` | `admin:app:read` | `setApiSwitchPolicy()` 内 `isSuperAdmin(actor)` 硬校验（service 层，非前端） |
| `POST /apps/:appId/apis/toggle` | `admin:app:read` | handler 内 `assertCanManageApp(user, appId)`（按 `admin:app:<id>:manage` 动态判定）+ step-up 票据 + 限频 |
| `PATCH /apps/:appId/apis` | 同上 | 同上 |
| `POST /apps/:appId/apis/stepup/challenge` | 同上 | 同上（发码有独立限频组） |
| `POST /apps/:appId/apis/stepup/verify` | 同上 | 同上 |
| `POST /audiences/:id/resolve` | `notice:config:read` | **纯读操作**：仅 `list()` + `resolveRecipients()`，无 DB 写/发信副作用；用 POST 是 REST 语义瑕疵，非越权 |

**结论**：`APP.READ` 是页面入口闸，真正的授权在 service/handler 的动态判据里。这是"静态声明 + 动态判定"的组合模式，不构成越权。

---

## 四、high_risk 路由与 freshPermission / safe——纵深防御建议

`freshPermission`（第 4 层权限回源）与 `safe`（二级认证时间窗）均为**默认关闭、按需开启**的纵深机制，代码注释明确"只给不可逆/高影响操作开"。审查发现约 25 条 high_risk 权限路由未声明二者。

**但需澄清**：这些路由中的**真正不可逆操作**已通过**另一套二次验证机制**（step-up challenge）保护：

| 操作 | 保护机制 |
|---|---|
| `POST /users/:id/deletion`（删除账号） | body 必带 `stepUp`，service 内 `consumeChallenge()` 核验 |
| `POST /users/:id/deactivation`（注销应用账号） | 同上 |
| `POST /users/:id/temp-password`（临时密码） | 同上 |
| `POST /oper-logs/purge` / `/login-logs/purge`（清除日志） | challenge + purge 两段式 |
| `POST /roles/assign`（角色授权） | `freshPermission: true` ✅ |

**判定**：
- step-up 防的是"会话被劫持后仍可操作"（要二次凭据）；
- `freshPermission` 防的是"权限已被撤销但会话副本陈旧"（回源读当前真值）。
- 两者保护面不同。当前对"撤销后旧会话仍可操作"的防御依赖**权限指纹（perm-cache.js 的三表 updatedAt）**，正常路径有效；仅在一些边缘场景（绕过 ORM 直改表且补写时间戳、指纹计算降级）存在理论窗口。

**建议（P2，非阻断）**：对"权限一旦撤销必须立即失效"的少数路由（如 `roles/assign` 已开；可评估 `users/:id/temp-password`、`oper-logs/purge`）补 `freshPermission: true`。不建议无差别全开——client_token（M2M）无用户主键会被 403，且每次多 3 表查询。

---

## 五、死权限码分类处置（31 个）

| 分类 | 数量 | 例子 | 处置建议 |
|---|---|---|---|
| 历史遗留（已被更精确码替代） | 1 | `admin:user:delete`（被 `admin:user:purge` 取代） | 保留但注释标注 deprecated，避免误授 |
| 通配码（仅角色/授予侧消费，不直接挂路由） | 12 | `admin:policy:*`、`admin:system:*`、`oauth:*` | 正常，通配靠 `isWildcardMatch` 覆盖具体码 |
| 菜单/按钮专用 | 2 | `notice:self:read`、`notice:self:update` | 正常，个人偏好接口靠登录态 + `userId` 数据隔离 |
| OAuth 预留（客户端/令牌/ scopes 管理尚未开放 API） | 11 | `oauth:client:create/update/delete`、`oauth:token:*` | 预留，勿删；开放对应 API 时直接复用 |
| 守卫配置预留 | 3 | `guard:config:read/write/sync` | 当前守卫配置由超管代码级声明管理，未开放 API；预留 |
| 其他 write/high_risk 预留 | 2 | `admin:config:create/update/delete` 等 | 预留 |

**结论**：31 个"死码"中 0 个是错误残留，均为通配/菜单/预留/历史标注。**不建议批量删除**——删除会破坏通配符覆盖关系与未来扩展点。仅建议给 `admin:user:delete` 加 deprecated 注释。

---

## 六、无 API 级权限的路由（公开接口）

扫描出 40+ 条无 API 级 `requirePermission` 路由，逐类确认为有意公开，且均有替代保护：

| 类别 | 路由示例 | 替代保护 |
|---|---|---|
| 认证入口 | `/oauth21/*/login`、`/token`、`/authorize`、`/register` | OAuth 协议本身（client_secret / PKCE / code） |
| 会话凭证转换 | `/auth/v1/bind-token`、`/bind-session` | `isAllowedOrigin` 来源白名单 + 独立限频组 |
| 一次性凭证 | `/auth/v1/h5-token`、`/auth/v1/refresh-session` | 匿名不签发（`issued:false`）+ 限频 |
| 人机验证 | `/verify/*`、`/firewall/v1/challenge/*` | 验证码/挑战答案校验 |
| 邮件追踪 | `/notice/v1/track/open|click` | 像素/链接本身设计上公开 |
| 健康探针 | `/system/v1/health/*` | 只暴露存活状态 |
| 身份回调 | `/user/v1/identities/:provider/callback` | OAuth state + provider 签名 |

**结论**：公开面均为协议必需或运维必需，无敏感数据/副作用裸奔。

---

## 七、绕过专项验证（真实请求，非静态断言）

新增 `src/__tests__/api/permission-cascade-integration.test.js`，驱动真实 Fastify → 三级级联 guard → handler，10 项全绿：

1. ✅ 未登录 → 401（组级 requireLogin 生效）
2. ✅ 已登录无组级角色 → 403，API 级权限**不能抵消**组级角色
3. ✅ 组级角色 + API 级权限都满足 → 200
4. ✅ 组级角色满足但 API 级权限缺失 → 403
5. ✅ `{all}` 只满足一个 → 403（不能蒙混）
6. ✅ `{all}` 两个都满足 → 200
7. ✅ `{any}` 任一满足 → 200
8. ✅ deny 压过 allows（跨级）
9. ✅ 通配在级联下仍生效
10. ✅ 公开路由匿名可访问

结合既有 `permission-403-integration.test.js`（防火墙读/写/any/deny/通配）、`guard-fresh-permission.test.js`（回源 fail-closed、凭证类型收窄）、`permission-system.test.js`（deny 优先、AND/OR、rank 压制），**绕过路径已被真实请求覆盖**。

---

## 八、权限合理性观察

1. **读写粒度**：管理后台权限码按"资源:动作"三段式，粒度合理；`admin:user:export` 单独从 read 拆出（数据外带），设计正确。
2. **high_risk 标注**：删除/授权/临时密码/清除日志/策略调整均标为 high_risk，与实际影响匹配。
3. **菜单权限与 API 权限一致性**：`notice:self:*` 明确只用于菜单/按钮授权，不参与接口拦截（文件头有声明），个人数据靠 `userId` 隔离——合理。
4. **授予上限**：`assertCanGrantCodes` 约束非超管只能授予自己持有的码（含通配覆盖），防止"建低阶角色写 `admin:*` 再自授"的提权链——合理。
5. **超管保护**：`assertCanManageUser` 阻止非超管改超管、职级压制、数据范围（行级）过滤——合理。

---

## 九、待办与建议 —— 已于 2026-12-03 全部修复（commit 见下）

| 项 | 原建议 | 修复动作 |
|---|---|---|
| **P2** | 对少数"撤销即失效"的高影响路由补 `freshPermission` | 已为 `POST /users/:id/temp-password`（交出账号钥匙）、`POST /oper-logs/purge`、`POST /login-logs/purge`（毁灭审计证据）补 `freshPermission: true`。**未全开**——避免 M2M client_token 无用户主键被 403，且避免每次请求多 3 表查询。 |
| **P3** | `admin:user:delete` 加 deprecated 注释 | 已在权限定义处加 `@deprecated` JSDoc，说明已被 `admin:user:purge` 取代、勿再新授。 |
| **P3** | `POST /audiences/:id/resolve` 改 GET | 后端改 `method: 'GET'`，前端 `notice-governance.ts` 由 `post(url,{})` 改 `get(url)`。纯读、无副作用，GET 可安全缓存/重试。 |

以上三项均补了契约回归断言（`perm-cache-contract.test.js`），防止回退。

**无剩余 P0/P1/P2/P3 未修复项。**

---

## 十、验证状态

- ✅ 新增级联集成测试：10/10 通过。
- ✅ 审查闭环契约测试（3 条 freshPermission + resolve GET + deprecated 注释）：4/4 通过。
- ✅ 全量 Jest 回归：**263 suites / 2793 tests 通过**（4 suites / 20 tests 跳过），退出码 0。
  - 退出时 `Jest did not exit one second...` + Redis CLI 重连告警为既有异步连接清理问题，非本轮引入。
- ✅ 前端 `npm run typecheck`（8 步门禁）exit 0。
- ✅ `git diff --check`：通过，无行尾/空白错误。

# 防火墙模块全面审查报告

日期：2026-12-02
范围：`src/framework/ingress/firewall/**`、`src/app/firewall/**`、`src/api/admin/v1/firewall.js`、`src/api/firewall/v1/challenge.js`、`scaffold/src/**/firewall*`
方法：源码逐行追踪 + 配置字段执行点扫描（62 个字段）+ Jest 实测 + 前后端契约交叉核对

---

## 一、测试基线

- 防火墙相关套件：**28 suites / 333 tests 全绿**（Node 24，规避本机 ESM 假红）
- 前端 `npm run typecheck` 8 关全绿；`vite build` 成功
- 结论：现有测试**不能**发现下面 P0/P1 问题——它们测的是"配置能写进去"，没测"写了之后真的生效"

---

## 二、确认存在的问题

### P0-1 手动白名单完全不生效（真 bug，影响防护正确性）

**证据**：

- `manualWhitelistIps` 在整个 `src/` 只有 4 处出现，全在配置层：
  - `config/schema.js:74`（定义）
  - `config/defaults.js:104`（默认值）
  - `config/manual-lists.js:23`（名单键映射）
  - `config/firewall_config.js:22`（注释）
- 防护核心的白名单检查在 `block-manager.js:355-366`：
  ```js
  const { devWhitelisted, fpWhitelisted, ipWhitelisted, ... } = await readAccessState({...});
  if (devWhitelisted || fpWhitelisted || ipWhitelisted) return;
  ```
  `readAccessState` 的数据来源是 **Redis hash**，从不读 `manualWhitelistIps`。
- 对照组：`manualBlacklistIps` 在 `block-manager.js:379` 有真实执行点，用户黑名单在 `isUserManuallyBlocked` 有执行点。

**后果**：面板"移入白名单"→写入配置→前端显示成功→但被封禁时**照样被拦**。用户以为加了白名单，实际没有。

**修复建议**：在 `checkGlobalBlock` 中增加对 `manualWhitelistIps` 的内存数组匹配（与手动黑名单对称），优先级应高于 Redis 封禁判定。不要用"配置变更时同步到 Redis"的方案——多实例部署下各实例配置不同步。

---

### P1-1 CLI `unblock` 解封不记审计

- 位置：`src/app/firewall/cli/index.js:91-118`
- 解封后直接 `printSuccess`，没有调用 `auditListChange()`。
- 对照：后台 API `/firewall/list` 的 remove 会记 `FIREWALL_LIST_CHANGE`（`firewall.js:377-384`）。
- 后果：命令行解封在"操作日志"里查不到，高危操作无留痕。

### P1-2 CLI `clear` 清空遥测不记审计

- 位置：`src/app/firewall/cli/index.js:221-236`
- `clearAll()` 后没有审计。
- 对照：后台 API `/firewall/clear` 记 `FIREWALL_TELEMETRY_CLEAR`（`firewall.js:532-539`）。
- 后果：两个入口行为不一致，CLI 清空无法追溯。

### P1-3 前端"保存后立即生效，无需重启"的提示不准确

- 位置：`FirewallSettings.vue:487`（确认框文案）、`:628`（页面副标题）
- 实际：`enableRateLimit` / `enableEndpointRateLimit` 在 `first-ratelimit.js:119-134` 的**插件注册期**读取，改动必须重启服务才生效（这是 `@fastify/rate-limit` 的 `onRoute` 机制决定的，见 `05-firewall.js` 注释）。
- 其余阈值（`rateLimitRequests` / `rateLimitWindow` / `fallbackMaxKeys`）在 `first-ratelimit.js:166-184` 有动态 getter，确实实时生效。
- 后果：用户改了限流开关以为生效，实际没变，排障时会误判。

**修复建议**：保存确认框对限流开关单独提示"需重启"，或把这些开关改成请求期动态判定。

---

### P2-1 `regionStats` 缺少上限保护

- 位置：`telemetry/store.js:251` 只 `regionStats.set(...)`，无 prune。
- 对照：`ipStats` 有 `MAX_IP_STATS=2000`、`pathStats` 有 `MAX_PATH_STATS=500`，两者在 `:286-287` 都会 `pruneToTop`。
- 键格式 `${region}-${city}`，城市级键理论上可增长；虽增速慢，但属于明显的保护遗漏。

### P2-2 `limiterCache` 清空后旧 store 仍驻留（配置驱动泄漏）

- 位置：`rate-limiter.js:85-95`
- 注释自认："旧实例的 store 仍挂在实例集合里，直到 `app.close`"。
- 每次改阈值产生新 key，缓存满 32 后 `clear()`，但旧 store 实例不会释放。
- 后果：自动化脚本反复调阈值可累积 store 实例。

### P2-3 动态名单 remove 对不存在的键也报"已删除"

- 位置：`firewall.js:351-368`，`removed` 分支无条件 `applied.push(value)`。
- 对照：手动名单分支会检查 `result.applied.length`（`:325`）。
- 后果：审计日志虚报删除条数。

### P2-4 PATCH 接口缺 `additionalProperties: false`

- 位置：`firewall.js:441` — `body: { type:'object', properties: toSettingsJsonProperties() }`
- 业务层 `sanitizeSecuritySettings`（`schema.js:204-226`）会按 spec 清洗，**不是真漏洞**；但 schema 层不拦，属深度防御缺失。

### P2-5 Webhook 地址无校验，存在 SSRF 面

- `schema.js:172` 仅 `type:'string'`，`auto-responder.js:147` 直接 `fetch(alert.webhookUrl)`。
- 可填内网地址或云元数据地址（`169.254.169.254`）。
- 缓解因素：需要 `admin:firewall:write` 高危权限才能配置；有 5s 超时（`WEBHOOK_TIMEOUT_MS`）。
- 建议：限制 http(s) 协议 + 禁止私网/回环/链路本地地址，或在配置说明中标注风险。

---

## 三、核对通过的部分

| 维度 | 结论 |
|---|---|
| API 权限 | 13 个实际端点全部挂载 `requirePermission`；`adminFirewall` 只是 group metadata，非端点 |
| 大屏权限一致性 | 大屏只调 `summary/records/challenge/node`，均声明 `{any:[READ, WALL]}`；WALL 独立授权有效 |
| 挑战端点 | issue 10/min、verify 20/min 独立限频；无客户端指定绑定维度；`challengeSurface` 防死锁 |
| CSV 注入 | `csvCell`（`firewall.js:108-112`）以单引号中和 `=+-@` 公式注入，并转义引号 |
| Redis 写删配对 | Lua `SET+HSET` / `DEL+HDEL` 原子（`lua-scripts.js:74-100`）；过期 hash field 在 `readHashEntries` 中清理 |
| 内存兜底 | `redis-memory.js` 惰性过期 + `delete` 配对；`shared.js` 裸 setInterval 有 60s 兜底清扫 + unref + 5 万高水位告警 |
| 定时器 | telemetry、connection-tracker 都有 `onClose` 清理；webhook 的 AbortController 有 `clearTimeout` |
| 告警设置 | `readResponderConfig()` 每次告警动态读取（`auto-responder.js:122`）；`alertCooldown` 有 `ALERT_COOLDOWN_MAX` 上限清理 |
| 事件码 | 前后端 5 个 `FIREWALL_*` 事件码完全一致；CLI 名单写入有审计 |
| 配置清洗 | `updatePersistedSettings` 走 `normalizeSettingsPatch` + `sanitizeSecuritySettings`，非法值 400，非法值不落盘 |

---

## 四、建议进一步检查（本轮静态审查覆盖不到）

1. **多实例配置一致性**：`data/firewall_config.json` 是**每实例本地文件**。多副本部署时改配置只改一个实例，其余实例仍跑旧策略——这是架构级问题，需实测确认是否部署多实例。
2. **端到端真实链路**：现有测试多为单元/契约级，缺"真实 Redis + DB + Fastify：触发封禁 → 解封 → 加白名单 → 确认不再被拦"的 E2E。P0-1 正是因为这个缺口才漏掉。
3. **"设置 → 生效"回归断言**：对 62 个字段建立"改值 → 行为变化"的断言表，而不只是"值能存进去"。
4. **压力 / 内存增长测试**：大量不同 IP/地域/路径下观察 `regionStats`、`ipRequestTimestamps`、store 实例数的增长曲线。
5. **配置热更新竞态**：`PATCH` 写盘与请求期读配置的并发窗口；写盘失败时内存是否已被改（`persisted.js:182-195` 先写盘后赋值，看起来安全，但值得压测）。
6. **审计表保留策略**：`audit_logs` 只增不删，高频 `FIREWALL_LIST_CHANGE` 会不会撑表，是否需要归档。
7. **前端 XSS**：审计 `details`、挑战页模板渲染是否走 `v-html`；CSV 导出已防注入，页面渲染未验证。
8. **权限端到端 403 测试**：现有权限测试多为静态断言（权限码/类型），缺真实请求被拒的集成测试。
9. **配置回退**：`data/firewall_config.json` 损坏或丢失时，是否静默回落到较弱的默认策略（源码里有 warn，但需确认运维可见）。

---

## 五、建议修复顺序

1. **P0-1 手动白名单**（直接影响防护正确性，用户可感知）
2. **P1-1 / P1-2 CLI 审计**（高危操作留痕）
3. **P1-3 前端提示**（避免误导排障）
4. **P2-1 / P2-2 内存上限**（长期运行稳定性）
5. **P2-3 / P2-4 / P2-5**（数据准确性与深度防御）

---

## 六、修复状态（2026-12-02 当晚）

| 项 | 状态 | 实现要点 |
|---|---|---|
| P0-1 手动白名单不生效 | ✅ 已修 | `checkGlobalBlock` 在 Redis 封禁判定前读 `manualWhitelistIps` 短路放行，白名单优先级高于 Redis 封禁与手动黑名单；新增 `manual-whitelist-execution.test.js`（含对照组，防假绿） |
| P1 CLI 审计遗漏 | ✅ 已修 | `unblock` 记 `FIREWALL_LIST_CHANGE`、`clear` 记 `FIREWALL_TELEMETRY_CLEAR`；details 形状对齐后台 API |
| P1 前端提示不准确 | ✅ 已修 | 按本次变更字段动态判断：改到限流开关才提示"需重启"，其余仍提示即时生效；字段说明同步 |
| P2-1 regionStats 无上限 | ✅ 已修 | 新增 `MAX_REGION_STATS=500`，写入/增量/恢复三处都裁剪 |
| P2-2 limiterCache 旧 store 驻留 | ✅ 已修 | 改为按 `keyPrefix` 缓存单个 limiter，阈值走动态 getter（`max`/`timeWindow` 支持函数）；不再因改阈值新建 store，阈值改动即时生效 |
| P2-3 动态名单 remove 虚报 | ✅ 已修 | Lua `LUA_REMOVE_ENTRY` 返回真实 HDEL 命中数，内存路径返回 `Map.delete` 结果；API 按返回值填 `applied` |
| P2-4 PATCH schema 宽松 | ✅ 已修 | 加 `additionalProperties: false`，未知配置键 400 |
| P2-5 Webhook SSRF | ✅ 已修 | 限制 http(s)、拒绝 URL 内嵌凭据、字面量与域名解析结果都不得指向私网/环回/云元数据；新增 `alert.allowPrivateWebhook` 显式开关（默认 false） |
| 新功能：告警收件人多源绑定 | ✅ 已实现 | `alert.recipients` 支持 `email:` / `user:` / `role:` / `permission:` / `dept:` / `all`；解析在 framework 层（避免 app↔app import），只发当前正常账号，排除过期授权；上限 200 人 |

**额外发现并修复**：CLI `args()` 原用 `process.argv.slice(3)`，实际取到的是子命令名（`unblock`/`ban`…）而非参数值 —— 解封/拉黑把子命令名当 IP 写入。改为 `slice(4)`，补 `cli-audit.test.js`。

**验证基线**：54 suites / 475 tests 全绿（含防火墙、约定、CLI、SSRF、收件人解析）；前端 typecheck 8 关全绿；`vite build` 通过；`git diff --check` 通过；新增文件均为 LF。

**仍未处理（原第四节）**：多实例配置一致性、真实 E2E、62 字段"设置→生效"回归表、压力/内存增长、热更新竞态、审计表保留、前端 XSS、权限 403 集成测试。

---

## 七、真实端到端链路验证（2026-12-02 续）

- 新增 `src/__tests__/firewall/e2e-block-whitelist.test.js`：注册**真实** `firewallCorePlugin`
  （真实 onRequest 钩子 + pipeline + block-manager + 内存降级 Redis），用 Fastify `inject`
  发真实 HTTP 请求，只替换配置来源 —— 不是手写副本。
- 覆盖 6 段：未封禁放行（对照组）→ Redis BLOCKED 命中拦 429 → 解封放行 →
  **手动白名单命中 Redis 封禁仍放行（P0 端到端）** → 手动黑名单恒检查 403 →
  白名单优先于黑名单与 Redis 封禁 → 精确 IP 匹配不误放行。
- 🔴 真实语义钉住：Redis `BLOCKED` = **429**（临时封禁 + Retry-After），`SCANNER` = 403，
  手动黑名单分支 = 403。写测试时原以为都是 403，E2E 暴露了这个语义差异。
- 验证：55 suites / 481 tests 全绿；`git diff --check` 通过。

**仍未处理**：多实例配置一致性、62 字段"设置→生效"回归表、压力/内存增长、热更新竞态、
审计表保留、前端 XSS、权限 403 集成测试。

---

## 八、权限 403 真实请求集成测试（2026-12-02 续）

- 新增 `src/__tests__/firewall/permission-403-integration.test.js`：驱动**真实**链路
  `Fastify → onRequest 注入登录态 → registerSecureRoute 的三级级联 guard → 真实路由 handler`，
  用 `app.inject` 发真实请求，断言 HTTP 状态码。只替换三处外部依赖，且都不碰鉴权判据：
  guard-config DAO（不写 DB）、配置读取/持久化（内存，PATCH 不落盘）、`audit/audit-logger.js`
  （只计数不写审计表）。🔴 审计桩必须钉**具体文件**而非 `auth/index.js` 门面 —— 后者 141 个导出，
  async mock 工厂里 `requireActual` 会报 "require() cannot be used to load ES Module"。
- 9 个场景全过，覆盖真实拒绝行为而非静态声明：
  - 未登录访问读接口 → **401**（不是 403）；
  - 登录但无防火墙权限 → 读/写接口均 **403**，错误体点名具体权限码；
  - 仅 `READ` → 可读 settings、不可写；仅 `WALL` → 可读 any(READ/WALL) 的 node，
    不可读 settings、不可写；仅 `WRITE` → **可写但不可读**（读写权限互不隐含）；
  - `admin:firewall:*` / `admin:*` 可读写，`user:*` 不越域；
  - `deny` 压过 `allows`，也压过 `admin:*` 通配。
- 有效性自证：PATCH 200 场景断言审计计数 +1 且 type=`FIREWALL_SETTINGS_UPDATE`，
  证明 handler 真被执行而非"guard 放行后路由空转"；被拒场景精确断言 403，
  排除 404/400 造成的假绿。

### 本轮新发现（P3，日志误导）→ 已修复

- 问题：`src/api/guard.js` 的 `createGuard()`：1 级 / 2 级校验后都有 `if (reply.sent) return;`，
  但 **3 级（API 级）之后漏了这一句** —— API 级 403 后仍会执行末尾的
  `log.info('🛡️ [Guard] 安全校验通过')`。证据：本测试 16 个请求中 10 个被 401/403 拒绝，
  日志却打出 15 条"安全校验通过"（唯一没打的是组级 requireLogin 拦下的未登录请求，
  它在 2 级就 return 了）。请求确实被拒，**不影响安全判定**，但监控/排障会被这条日志误导。
- 修复：3 级 `await applyGuardLogic(api, request, reply)` 后补 `if (reply.sent) return;`，
  与 1/2 级写法一致。
- 回归：新增 `src/__tests__/guard-success-log.test.js`，**先红后绿**自证有效性 ——
  修复前被拒请求确实记了 1 条成功日志（断言失败），修复后 0 条；对照组（权限足够）
  始终记 1 条，排除"把成功日志全关掉"的假绿。修复后 403 集成测试的控制台成功日志
  从 15 条降到 6 条，恰好等于成功请求数。

**验证基线**：256 suites / 2687 tests 全绿（含新增 11 项）；`git diff --check` 通过；新增文件 LF。

**仍未处理**：多实例配置一致性、62 字段"设置→生效"回归表、压力/内存增长、热更新竞态、
审计表保留。

---

## 九、前端 XSS 与危险渲染检查（2026-12-03）

- 前端防火墙链路（4 个组件 + 5 份主题版式 + 监控/大屏/设置页）全面扫描：
  **无 `v-html` / `innerHTML` / `outerHTML` / `insertAdjacentHTML`**；
  `:style` 只用于数字计算出的宽度与位移（`rankWidth` / `nodePixel`），
  攻击者可控字段（IP / path / User-Agent / 地区）全部走 Vue 插值自动转义，安全。
  全仓 `v-html` 仅存在于通知模块且都经过白名单清洗，不在防火墙链路。
- 🔴 发现并修复 P2：告警邮件正文把 `details`（含攻击者可控 path / User-Agent）经
  `JSON.stringify` 直接拼进 HTML —— `JSON.stringify` 不转义 `<` / `>`，
  `<img src=x onerror=...>` 原样进入邮件，可注入追踪像素、伪造链接钓鱼。
  修复：`src/framework/ingress/firewall/engine/auto-responder.js` 新增 `escapeHtml()`
  （`& < > " '` 五字符转义），正文改为 `escapeHtml(message).replace(/\n/g,'<br>')`。
- 回归：`src/__tests__/firewall/alert-html-escape.test.js`，**先红后绿** ——
  修复前 `<img>` 原样进入正文（断言失败），修复后变成 `&lt;img` / `&quot;`；
  对照组保证正常内容与 `<br>` 换行不受影响。
- CSV 导出公式注入此前已由 `csvCell()` 防护；Webhook 走 JSON body 无 HTML 注入面，
  SSRF 已在 P2-5 修复。
- 验证：257 suites / 2690 tests 全绿；前端 typecheck 8 关全过（颜色对比度警告为既有非拦截项）；
  `git diff --check` 通过。

**仍未处理**：多实例配置一致性、62 字段"设置→生效"回归表、压力/内存增长、热更新竞态、
审计表保留。

---

## 十、压力与内存增长测试（三处上限串联，2026-12-03）

- 目标：把此前分散修复的三处内存上界串成一组**真身压力验证**，确认持续恶意流量下不无界增长：
  1. 告警冷却表 `alertCooldown`（`ALERT_COOLDOWN_MAX=5000`，`engine/auto-responder.js`）；
  2. 限流器缓存 `limiterCache`（`MAX_LIMITERS=32`，`engine/detectors/rate-limiter.js`）；
  3. 遥测三表（`MAX_RECORDS=500` / `MAX_IP_STATS=2000` / `MAX_PATH_STATS=500` /
     `MAX_REGION_STATS=500`，`telemetry/store.js`）。
- 🔴 发现并修复两个真实缺陷：
  - **冷却表误淘汰**：`rememberCooldown()` 原先无条件按 `size >= MAX` 淘汰最早记录，对**已存在**
    key 续期也会无端删掉无关的早期 IP，使其冷却提前失效。修复为
    `!alertCooldown.has(key) && size >= MAX` 才淘汰，并新增 `__test__cooldownState()` 测试钩子。
  - **限流器缓存泄漏**：缓存满时原实现 `clear()` 后新建实例 —— 旧 store 仍挂在 Fastify 全局实例
    集合，随后每个异常 `keyPrefix` 又新建 store，实际无限增长。修复为满时复用已有 limiter
    并打 warn（不再 `clear()+新建`）。
- 新增 `src/__tests__/firewall/memory-pressure.test.js`：
  - 6000 个不同目标后冷却表 ≤ 5000（先红后绿）；
  - 填满后对**已存在** key 重复告警，`oldest` 不被误淘汰（修复前红）；
    - 🔴 测试构造坑：必须从完整 cooldownKey（`ip|TYPE`）用 `lastIndexOf('|')` 拆出原始 ip/type
      再回传，否则拼出 `ip|TYPE|OTHER` 这个全新 key，反而真触发淘汰，测不到目标分支。
  - 100 个不同 `keyPrefix` 下 `createRateLimit` 调用次数 ≤ 32（修复前 100，修复后 32）。
- `src/__tests__/firewall/telemetry-bounds.test.js` 新增 10000 次持续事件压力用例，三表稳定在上限内。
- 验证：3 个定向 suite / 17 tests 全绿；全量 **258 suites / 2694 tests** 全绿（较上轮 +1 suite /
  +4 tests）；`git diff --check` 通过。
- 观察项（未改）：限流器缓存满时每个异常 keyPrefix 打一条 warn，100 个前缀约 68 条日志；
  不构成内存泄漏，但若生产出现大量异常前缀会形成日志噪音，后续可加节流。

**仍未处理**：多实例配置一致性、62 字段"设置→生效"回归表、热更新竞态、审计表保留。

---

## 十一、多实例配置一致性（2026-12-03）

- 🔴 真问题：`config/persisted.js` 的 `settings` 是**模块级单例**，面板 PATCH 只更新处理该请求的
  实例 + 它自己的 `data/firewall_config.json`。即便多副本共享 `app-data` 卷也不生效 ——
  与 `framework/config/runtime.js` 不同，防火墙配置**没有接入 mtime 热加载**，只在启动期
  读一次文件。结果：同一请求打到 A/B 得到**不同的防护行为**（安全语义错误，非可用性问题）。
- 修复（照搬 `src/api/guard-config.js` 的跨实例同步模式，存储改用 Redis，免 DB 迁移）：
  - 新增 `config/shared-state.js`：Redis key `firewall:config:state` 存完整配置，
    `startFirewallConfigSync()` 在 `initLoader`（内部已连 Redis）之后启动，**先立即拉一次**
    兜住实例离线期错过的变更，再按 `firewall.syncIntervalMs`（默认 30s）轮询；
    `app.js` 挂载启动/关闭钩子。
  - `persisted.js` 抽出 `persistLocally()`（本地写入与远端同步共用整文件读改写），
    新增 `applyRemoteState()` 供轮询回调（清洗 + 落盘 + 覆盖内存，**不回写 Redis**，
    避免实例间互相广播形成写放大）。
  - 🔴 版本号用**单调时间戳**而非 Redis INCR：INCR 与 SET 是两条命令，并发写时
    「先 INCR 的实例后 SET」会让版本倒退、其他实例从此不再同步；单调时间戳同源且
    不需要 `eval`（源码守卫要求 eval 只在 `util/redis.js` 名单访问层）。
  - 🔴 **本地版本必须先记再写 Redis**：Redis 失败时本地版本仍前进，轮询不会把 Redis 里的
    旧配置拉回来静默回退运维刚改的值 —— 比不同步更难排查。
  - 已在循环依赖/降级上守住：Redis 未就绪时 GET/SET 静默跳过，不影响配置写入与启动。
- 新增 `src/__tests__/firewall/config-cross-instance.test.js`（6 tests）：本地写入→共享状态、
  远端变更拉回内存+磁盘、同版本不重复应用、Redis 失败不回退、远端非法值不生效、
  版本号严格递增。用假 Redis 驱动真实模块，失败日志证明关键分支被真实触发。
- ⚠️ **语义变化（需运维知晓）**：Redis 成为防火墙配置的权威来源。直接手工改
  `data/firewall_config.json` 只影响本机启动，下次同步会被 Redis 里的面板配置覆盖；
  配置修改一律走管理后台。
- 验证：全量 **259 suites / 2700 tests** 全绿（+1 suite/+6 tests）；`git diff --check` 通过；
  新增文件 LF。

**仍未处理**：62 字段"设置→生效"回归表、热更新竞态、审计表保留策略。

---

## 十二、62 字段「设置 → 生效」回归表（2026-12-03）

- 背景：既有 `settings-validation.test.js` 只钉住 spec↔defaults 键集合与非法值清洗，
  不保证"配置存进去后真有人读"。历史上出现过 `enableUserRateLimit`（面板能写、
  后端从未读取）和 `showTrajectory`（后端存、前端用本地 ref）两类断链。
- 新增 `src/__tests__/firewall/settings-effectiveness.test.js`（65 tests）：
  - **动态**：对 `DEFENSE_SPEC` 每个字段（含 `geoRules` 6 个子字段、`alert` 6 个子字段）
    PATCH 一个合法且不同于默认的值，断言 `readSecuritySettings()` 立即拿到 —— 共 **62 字段**，
    与待办清单的数字吻合。
  - **静态**：扫描 39 个 framework/app 业务源码文件（排除 `config/`），断言每个字段都有
    真实消费点，防止将来新增字段只挂 spec 不接线。
  - 结果：全部 62 字段通过，**无死字段**；`PANEL_SPEC` 两个展示键单列状态。
- 面板层两个键的真实状态（不混入 defense 断言）：
  - `activeIpApi`：**兼容保留键，有意无消费方**（配置注释已明示），非缺陷；
  - `showTrajectory`：后端可存，但前端 `FirewallTelemetry.vue` / `FirewallWall.vue`
    用组件本地 `ref(true)` 且无 API 读取，改后端值不影响轨迹动画 —— 当时按遗留兼容字段记录；
    **该断链已在第十五节闭环（2026-12-03 用户要求一并修复）**。
- 顺手修正 `schema.js` 注释：原指向不存在的 `__tests__/firewall-config-schema.test.js`，
  实际是 `__tests__/firewall/settings-validation.test.js`，并补上本回归表的路径。
- 验证：全量 **260 suites / 2765 tests** 全绿（+1 suite/+65 tests）。

**仍未处理**：热更新竞态、审计表保留策略。

---

## 十三、热更新竞态（2026-12-03）

- 审查范围：配置落盘原子性、本地 PATCH 与跨实例轮询交错、共享状态写入的版本倒退。
- 🔴 真问题 1：**配置文件非原子写**。`persisted.js` 原用 `fs.writeFileSync(FIREWALL_FILE, …)`
  直接覆盖；进程若在写入中途退出会留下**半截 JSON**，下次启动读取失败回退默认策略，
  防火墙静默失效且无报错。修复：先写同目录 `<file>.tmp.<pid>` 再 `renameSync` 原子替换；
  pid 后缀避免共享卷上多实例互相踩踏。
- 🔴 真问题 2：**过期写入倒退版本**。从 `noteLocalWrite()` 到真正 Redis SET 之间，
  可能已应用更新的远端版本（或本实例又改了一次）；此时再 SET 会把共享状态退回旧版本，
  新加入的实例启动时会拿到旧配置。修复：`writeSharedState()` 在 SET 前校验
  `version === lastVersion`，过期则直接跳过。
- 已确认**不存在**的竞态：`updatePersistedSettings()` 与 `applyRemoteState()` 都是同步函数，
  文件写入与内存单例更新在同一个同步块内完成，JS 事件循环不会被轮询打断，
  所以"文件=A、内存=B"的交错不成立。
- 回归（先红后绿）：
  - `settings-persistence.test.js` 新增原子写用例：断言 writeFileSync 首参含 `.tmp.` 且
    renameSync 被调用 —— 修复前直接写目标文件必然红；
  - `config-cross-instance.test.js` 新增过期版本用例：断言 `writeSharedState(stale)` 返回
    false 且不写 Redis —— 修复前返回 true 必然红。
- 验证：全量 **260 suites / 2767 tests** 全绿（+2 tests）；`git diff --check` 通过。

**仍未处理**：审计表保留策略。

---

## 十四、审计表保留策略（2026-12-03）

- 现状：`audit_logs` 是所有安全事件（登录/权限变更/防火墙配置变更…）的唯一落点，
  此前**只有管理后台手动清除**，没有任何自动保留策略 —— 表随运行时间无限增长，
  最终拖慢所有带 `created_at` 排序的查询，且没有可回收窗口。
- 补齐：新增调度器任务 `src/framework/lifecycle/scheduler/tasks/audit-log-cleanup.js`，
  沿用调度器现成的**周期分布式锁**（一个周期内全集群只跑一次）：
  - 默认 `enabled: true, intervalHours: 24, retentionDays: 365, batchSize: 1000`，
    写在 `scheduler/index.js` 的 `DEFAULT_CONFIG`，运维可在 `data/scheduler_config.json` 调整或关闭；
  - **分批删除**避免几十万行单条 DELETE 长时间持锁阻塞在线审计写入；
  - SQL 用 `DELETE … WHERE id IN (SELECT id FROM (SELECT … LIMIT :batch) AS expired)`
    派生表包一层 —— MySQL 不允许 DELETE 子查询直接引用目标表；
  - `retentionDays: 0` 显式告警（将删除全部历史），参数非法直接抛错。
- 新增 `src/__tests__/framework/lifecycle/scheduler/audit-log-cleanup.test.js`（5 tests）：
  分批删除总数、派生表 SQL 与 cutoff、空表、非法参数、默认配置。
- 验证：全量 **261 suites / 2772 tests** 全绿（+1 suite/+5 tests）。
  备注：首轮全量出现过一次 `export-placement` 偶发 ENOENT（`block-manager.js` 被测试序列中
  其他用例临时改动），单独重跑与复跑全量均绿，属既有测试间文件干扰，非本次改动引入。

**至此，审查报告列出的全部待处理项（P0/P1/P2/P3 + 压力测试、多实例一致性、62 字段回归表、
热更新竞态、审计表保留）均已闭环。**

---

## 十五、showTrajectory 前后端断链修复（2026-12-03）

- 用户要求：`showTrajectory` 不再作为遗留项保留，一并修复并提交。
- 🔴 断链根因：后端 `PANEL_SPEC.showTrajectory` 能清洗、能 PATCH 落盘，但
  `GET /firewall/settings` 只允许 `FIREWALL.READ`，而全屏大屏只持 `FIREWALL.WALL` ——
  前端两页既拿不到后端值，也从未在切换时写回，只用组件本地 `ref(true)`。
- 修复：
  - 新增 `src/app/firewall/config/panel.js`：app 层持有面板默认值与读取门面
    （补齐 `defaults.js` / `validate.js` 里早已存在但指向该文件的注释）。
    🔴 类型匹配取值而非 `||`，否则用户显式保存的 `false` 会被默认值吞掉。
  - 新增 `GET /admin/v1/firewall/panel`，权限 `{ any: [READ, WALL] }`：大屏可读自己
    要渲染的面板开关，又不暴露完整 `defense` 与告警地址。写仍走 PATCH（要求 WRITE）。
  - PATCH 审计 `changedKeys` 从「只比 defense」改为「defense + 面板键」，轨迹开关
    的每次切换都能在 `FIREWALL_SETTINGS_UPDATE` 里查到。
  - 两个前端页面（遥测大盘 / 全屏大屏）onMounted 以服务端值为准；用户切换时
    仅在持 WRITE 时写回，无写权限则保留本地临时切换（按钮 title 明示），
    保存失败回滚到服务端值，不谎报成功。
- 回归：
  - 新增 `panel-config.test.js`（5 tests）：默认值键对齐 spec、缺省回落、`false` 保留、
    脏类型回落、读取器空值容错；
  - `permission-403-integration.test.js` 增 2 个真实请求用例：panel 接口 401/403/READ/WALL
    边界、PATCH 面板键进审计；
  - `settings-effectiveness.test.js` 同步移除「已知断链」描述；
  - `scaffold` 全量 typecheck + 8 项静态门禁 + `vite build` 均通过。
- 验证：定向 4 suites / 87 tests 全绿；前端构建通过。

**全部审查项（含 showTrajectory）至此闭环。**

# 应用自带管理后台的接入规范

> 适用范围：某个业务应用（`src/app/<appId>/`）将来要挂自己的管理后台时，如何接进现有后台体系。
> 本文只约束**接入形态与字段**，不约束各应用后台自己的 UI。
> 相关：`theme-replacement.md`（主题替换）、`auth-integration.md`（鉴权接入）。

## 0. 先立一条前提

**应用是代码声明的，不是数据库里的行。**

一个应用 = `src/app/<appId>/manifest.json` + `config.js` + `data/app-lifecycle/<appId>/state.json`。
`src/api/admin/v1/apps.js:20-24` 已经把这条写死了：「增删改都意味着加目录、改代码、重启，不是表单能表达的」。

因此本规范的一切设计都**不新建 apps 表**。一旦新建，就会和代码声明形成两套事实来源，每次发版都要同步两份，迟早不一致。

现有元数据里已经齐全的是「后端身份」（权限命名空间、接口前缀、默认角色、准入策略、OAuth 客户端）；
缺的只有一类东西：**前端入口**（在哪、怎么打开、什么图标、归哪个分组）。

### 0.1 先分清「管理面在哪」，这决定要不要 `web.console`

接一个应用的后台之前，先回答一个问题：**它的页面、接口、权限码，是不是已经在本仓的 admin 里？**

| 管理面所在 | 该怎么做 | 要不要 `web.console` |
|---|---|---|
| 已在本仓 admin（页面在 `scaffold/src/views/`、接口在 `src/api/admin/v1/`、权限码在 `admin` 域） | 就当 admin 的一个功能模块：加页面 + 加路由 + 加接口 | **不要**。声明了反而多一层入口 |
| 应用自带独立前端工程，同域部署 | 形态 B：`web.console` + `webapps/<appId>/console/` | 要 |
| 独立站点 / 独立后端 | 形态 C：同 B + 跨域白名单 | 要 |

判据只有一句：**同一个管理面不要有两个入口**。firewall 就是反例 —— 它的管理页一直在
`/admin/monitor/firewall*`，却另挂了一个 `/firewall-console/` 的 iframe 入口，
点进去是手写验证载体（载体已于 2026-12-07 删除，见 §9.9.5）。

---

## 1. 三种接入形态

| 形态 | 何时用 | 会话 | 改动面 |
|---|---|---|---|
| **A 同仓页面组** | 只有几个页面、纯 CRUD、与 admin 数据强相关 | 天然共享 | 在 `scaffold/src/views/` 加目录 + `router/index.ts` 加静态路由 |
| **B 同源前缀挂载** | 应用有自己的 Vite 工程，同域部署 | **需要换签** | 只改该应用 `config.js` 的 `web`，后端路由零改动 |
| **C 外部独立站点** | 独立域名 / 独立后端 | 换签 + per-app origin 白名单 | 白名单、CSP、跨域 |

**默认走 B。** A 只在页面极少时用（否则等于把该应用的迭代节奏绑进本仓发版）；
C 是最后手段，因为要额外维护白名单，且两处白名单必须人工同步（见 §4）。

### 为什么 B 的基础设施已经现成

`src/framework/ingress/http/web-apps.js:63-84,136-195` 会把 `webapps/<dir>` 挂到 `config.web.prefix`：

- 单参数通配路由 `/:prefix/*`，**长前缀优先**（`/admin` 与 `/admin/x` 共存时不打架）；
- 返回 HTML 时注入 `<base href="{prefix}/">`（`:120-126`），配合 Vite `base: './'`，深链刷新不会把 `./assets` 指错；
- 自带 SPA 回退（`:180-191`）。

现有两个挂载点就是样例：`admin/config.js:36-42` → `/admin`、`oauth21/config.js:44-50` → `/auth`。

> 新接一个应用后台：**只需在它自己的 `config.js` 里写 `web`，并把产物放进 `webapps/<dir>/`。后端一行不用改。**

---

## 2. 会话：这是整件事唯一真正的坑

### 2.1 同源也**不会**自动共享会话

`src/config/auth_config.js:39-42` 已开启 `session.cookieScopedByApp: true`，cookie 名是 `sid_<appId>`
（`framework/security/auth/context/cookie.js:91-98`，读取时先试 `sid_<app>` 再回落裸 `sid`）。

于是：

- `/admin` 存的是 `sid_admin`；
- 挂到 `/crm` 的后台读的是 `sid_crm`；
- 拿不到 → 未登录。而且 `session.appId` 对不上时 `src/api/guard.js:421-424` 直接返回 401 `SESSION_APP_MISMATCH`。

这不是缺陷，是当初为了「同 host 多前端联调互不顶掉会话」刻意打开的。**不要为了省事关掉它**——关掉以后多前端会互相顶掉会话。

### 2.2 两条路

| | 做法 | 代价 |
|---|---|---|
| **B1 信任委派** | 新增 per-app 白名单，允许某应用接受 `sid_admin` | 放弃会话隔离；审计 `session_logs.app_id` 会记成 admin |
| **B2 复用 `bind-session`** ✅ | 首屏用一次 300s 一次性 token 换本应用自己的 `sid_<appId>` | 首屏多一次请求；需要该应用有 `oauth_clients` 记录 |

**默认 B2**，B1 只作为个别应用的显式 opt-in。

B2 的完整链路（已在本仓跑通，**不新造协议**）：

1. 目标后台首屏 iframe 嵌 `/auth/mini-login?appName=<client_id>`（构造参考 `scaffold/src/composables/useSsoLogin.ts:79-111`）；
2. 子窗登录成功后只 postMessage 一个 **300s 一次性** `session_token`（`oauth21/src/composables/useLoginFlow.ts:93-103`），发消息前校验父 origin；
3. 宿主在自己域 `POST /api/auth/v1/bind-session`（`src/api/auth/v1/session.js:67-94`）；
4. `session-api.service.js:87-150` 的执行顺序是：`getDel` 原子消费一次性 token（`:94`，并发只有一个成功）→ **写 cookie 之前**先 `checkAppAccess`（`:104`，403 时不下发任何 cookie）→ `createSession` 写 `sid_<appId>`。

两个已存在的语义差别要利用好：**400 = client 没注册，403 = 没权限**。前端不要合并成一句「登录失败」。

> ⚠️ `appName` 就是 `client_id`。没在 `oauth_clients` 里注册的应用直接 400（`login.service.js:409-420`），
> 所以接 B2 之前必须确认该应用有 client 记录（`config.js` 的 `oauth_client` 块会在启动期由 `10-apps.js:128-160` 同步入库）。

---

## 3. 要补的字段

### 3.1 `config.js` 的 `web` 扩一个 `console` 块

```js
web: {
  enabled: true,
  prefix: '/crm',
  dir: 'crm',
  spa: true,
  injectBase: true,
  console: {                 // ← 新增，纯前端入口描述，不参与挂载
    label: 'CRM 管理后台',
    url: '/crm/',            // mode=prefix 时可省，默认取 `${prefix}/`
    mode: 'prefix',          // 'prefix' | 'external' | 'embed'
    openIn: 'self',          // 'self' | 'blank'
  }
}
```

设计要点：

- **`console` 只描述入口，不参与 `listWebMounts()`**（`web-apps.js:65-85` 只读 `enabled/prefix/dir/spa/injectBase`），所以加它不会改变挂载行为，零风险。
- `icon / group / order` 这类**运营想改、但改了不该重启**的东西，不写进 `config.js`，落 `state.json` 的 `overrides`（`app-lifecycle.js:79-97` 已有该字段，目前只有 `name/description`，扩成 `name/description/icon/group/order` 即可）。
  判据：**改了要不要重新构建 → 要就进代码，不要就进 `data/`。**

### 3.2 `/apps` 透出入口 + 可达性

`AppOverview`（`scaffold/src/api/system.ts:440-489`）加：

```ts
console?: {
  label: string;
  url: string;
  mode: 'prefix' | 'external' | 'embed';
  openIn: 'self' | 'blank';
  /** 生命周期联动：status != enabled 时置灰 */
  reachable: boolean;
  /** 不可达原因，直接给前端出文案，不要前端自己拼 */
  reason?: 'disabled' | 'uninstalled' | 'not-declared';
} | null;
```

`reachable` 必须由后端算。原因是**停用/卸载现在只改状态文件，不清理也不隐藏任何入口**
（`app-lifecycle.js:423-486`），前端拿不到「这个应用还能不能进」的判据。

---

## 4. 跨域（形态 C 才需要）

现状是**一份全局 env**：`CORS_ORIGINS`（`src/app.js:60`）同时驱动 CORS、helmet CSP 的
`frameAncestors/frameSrc/connectSrc`（`security-options.js:65-149`）、oauth21 的 iframe 放行头
（`src/api/oauth21/v1/auth/index.js:29-41`）和 `origin-guard`（`origin-guard.js:39-52`，生产未配置 = 全拒）。

而 oauth21 前端还有**第二份**：`VITE_ALLOWED_PARENT_ORIGINS`（`oauth21/.env:89`），只管 postMessage 父域。

> 🔴 **两份必须人工同步。** 只加后端那份的结果是：iframe 能加载、登录能成功，但 `postMessage` 被拒发 —— 表现为「卡在加载中」，且控制台没有任何报错。接形态 C 时这是第一个要排查的点。

建议（二期）：让 `CORS_ORIGINS` 从各应用的 `config.js` **派生**一份并集，env 只保留「额外来源」。
这样新增应用不用改 env、不用重启。

另外 CSP `frame-ancestors` 目前**只对 `/mini-login`、`/mini-register` 放开**，其它页面仍是 `SAMEORIGIN`。
要嵌某个应用自己的后台，必须单独放开该路径，**不要全局放开**。

---

## 5. 权限：不用新造模型

- 权限码 `domain:resource:action`，各应用用 `createPermissionRegistry('<appId>', ...)` 自己注册即可；
- `${appId}_admin` 在 `permission-loader.js:160-171` 硬编码展开（GLOBAL 超管自动获得各应用级超管）；
- 按应用限权靠动态码 `admin:app:<appId>:manage`（`app-overview.service.js:88-105`），清单按它过滤（`:257-262`）；
- 角色/菜单/权限全是**软关联**（`iam_role.app_id`、`sys_menu.app_id`、`iam_role_app`… 无外键）。

结论：**接入一个新后台不需要动权限模型**，只要该应用正常注册了自己的权限码与默认角色。

---

## 6. 分三期落地

### 一期：看得见、点得进（只动前端 + 一个配置字段）

1. `web.console` 字段（§3.1）+ `overrides` 扩 `icon/group/order`；
2. `AppOverview.console` + `reachable`（§3.2）；
3. `scaffold/src/views/system/Apps.vue` 卡片加「进入后台」按钮，`AppDetailDialog` 加一行。
   站内 `router.push`，外链 `window.open(url, '_blank', 'noopener,noreferrer')`
   （现成写法：`components/firewall/FirewallTelemetry.vue:179`）。

**不碰路由、不碰菜单、不碰主题、不碰桌面端。**

### 二期：进去不用再登

1. `bind-session` 静默换签（§2.2 B2），复用现有协议；
2. `CORS_ORIGINS` 支持从应用配置派生（§4）。

### 三期：进得了侧栏（**非必要不做**）

要让应用入口出现在左侧导航，需要：

- `sys_menu` 增 `external/embed` 类型（表里已有 `type/icon/sort/path`，见 `src/models/admin/SysMenu.js:18-45`，缺的是枚举值与语义）；
- 契约侧 `AdminNavItem`（`scaffold/src/theme/views/admin.ts:42-51`，现在只有 `id/name/path/icon`）增 `type` 与 `url`；
- `useNavGroups.ts:42-51` 放行非路由路径（现在会被 `router.resolve().name === 'not-found'` 直接隐藏）；
- 宿主 `go()` 与四个主题壳分流；
- `src/api/admin/v1/session.js:208-213` 的「只取 `app_id='admin'`」改成按应用聚合。

代价最大，且大多数场景「应用清单里点进去」已经够用。

> ⚠️ 若入口落在 `sys_menu`：应用卸载后该应用的菜单行会变成**孤儿行**——`app-registry.js:86-99` 的处理方式是「靠白名单过滤，不删库」。所以入口可达性必须与生命周期联动（§3.2 的 `reachable`），否则会出现「应用已卸载，入口还在」。

---

## 7. 三个不要

1. **不要新建 apps 表**——与「应用是代码声明」冲突（§0）。
2. **不要关掉 `cookieScopedByApp`** 来图省事——同 host 多前端会互相顶掉会话。
3. **不要全局放开 `frame-ancestors`**——只对白名单域名放开；`origin-guard` 在生产未配置时是 fail-closed 的，别破坏这个默认。

---

## 8. 应用控制台：**包化**，不是页面化

> 本节回答一个更具体的问题：应用管理里点开某个应用，要能进它**自己的**管理后台
> （功能控制 / 用户管理 / 数据管理 / 数据审核）。是「各应用前端做好、平台只导航」，
> 还是「把页面写好、安装时导入进管理后台」？
>
> 结论：**两者都要，但「导入」的粒度必须是整个应用包，不是单个 `.vue` 页面。**
> 平台其实已经实现了包导入（`src/app/admin/services/app-import.service.js`
> + `src/framework/security/app-import/verify.js`），缺的只是「控制台」这个概念。

### 8.1 为什么不能「安装时导入 .vue 页面」

| 障碍 | 说明 |
|---|---|
| **SFC 不能运行期编译** | `.vue` 必须先编译成 render 函数。带 runtime compiler 进产物 ≈ +30KB，且 `scoped` 的 `data-v-*` 无法在运行期注入 |
| **Vue 双实例** | 远程 chunk 里 `import { ref } from 'vue'` 会解析到第二份 Vue，跨实例的 ref 不触发渲染 —— 这是微前端最经典的坑 |
| **升级不原子** | 页面在平台仓里 ⇒ 应用每次改页面都要重发平台，正好违背「框架锁死」 |
| **样式无隔离** | `scoped` 是构建期加属性；运行期装载的组件与平台共用全局 token，主题包会互相污染 |

反证：平台自己的 `virtual:theme` 是**构建期** `import.meta.glob`
（`packages/theme-core/src/vue/registry/view-registry.ts:114-133`，键形
`./<包>/<设备>/<页面>/index.vue`），不是运行期装载 —— 这正是它能安全工作的原因。

### 8.2 一条判据（比「页面多少」可靠）

> **这个页面的改动，是否要和该应用的数据库 / 接口在同一个发版里完成？**

- 是 ⇒ **应用控制台**，进应用包，跟应用一起发版；
- 否（跨应用通用，改了谁都要跟着改）⇒ **平台**，写进 `scaffold/src/views/`。

按这条判据切，边界是清楚的：

| 进平台（锁死，永不随应用改） | 进应用包（各应用自己发版） |
|---|---|
| 登录 / 会话 / 主题壳 / 导航 | 该应用的功能开关 |
| 用户、角色、部门、岗位、菜单 | 该应用的业务数据管理 |
| 权限码注册与授权 | 该应用的业务数据审核 / 审批流 |
| 操作日志、登录日志、防火墙、通知中心 | 该应用特有的报表与配置 |
| **应用管理（本页）** | —— |

「用户管理」容易混淆：**平台级的用户/角色/授权是平台页**；某个应用内部的「会员/客户/成员」
属于该应用的业务数据，进应用包。两者权限码命名空间也不同（`admin:user:*` vs `crm:user:*`）。

### 8.3 包清单扩一个 `console` 段

`manifest.json` 现在是 `appId/name/builtin/version/apiSystems/dependsOn`（`app-manifest.js:85-95`），
导入包还可以带 `web`（`app-import/verify.js:71-92` 已校验并归一）。再加一段：

```json
{
  "appId": "crm",
  "name": "客户管理",
  "builtin": false,
  "version": "1.4.0",
  "apiSystems": ["Crm"],
  "dependsOn": ["user"],
  "web": { "enabled": true, "prefix": "/crm", "spa": true, "injectBase": true },
  "console": {
    "label": "CRM 控制台",
    "entry": "/crm/",
    "mode": "embed",
    "sections": [
      { "id": "features", "label": "功能控制", "icon": "switch",   "path": "/settings/features", "permission": "crm:feature:read" },
      { "id": "users",    "label": "用户管理", "icon": "users",    "path": "/members",           "permission": "crm:user:read" },
      { "id": "data",     "label": "数据管理", "icon": "database", "path": "/data",              "permission": "crm:data:read" },
      { "id": "audit",    "label": "数据审核", "icon": "check",    "path": "/audit",             "permission": "crm:audit:read" }
    ]
  }
}
```

契约只有三条：

1. `sections[].path` 必须**能通过 URL 直达**（`entry + path`，刷新不 404）。
   平台只负责拼 URL 与权限过滤，**从不 import 应用代码** —— 这是「框架锁死」的技术前提。
2. `sections[].permission` 用平台已注册的权限码（各应用 `createPermissionRegistry('<appId>', …)`），
   平台按 `auth.hasPermission` 过滤导航项；不认识的码一律当"没权限"，不报错。
3. 应用控制台要容忍「没有平台顶栏」的形态（`mode=redirect` 时整页就是它自己）。

> `console` **只描述入口，不参与挂载**：`listWebMounts()`（`web-apps.js:65-85`）只读
> `enabled/prefix/dir/spa/injectBase`，加这一段不改变任何挂载行为，零风险。

### 8.4 平台侧只需加三样

| 位置 | 改动 |
|---|---|
| `src/framework/config/app-manifest.js:85-95` | `normalizeManifest` 透传 `console`（当前是字段白名单，不认识的会被丢掉） |
| `src/app/admin/services/app-overview.service.js:150-200` | `assembleApp` 输出 `console` + `reachable`（与 `state.status` 联动） |
| `scaffold/src/views/system/Apps.vue` | 卡片加「进入控制台」，配一个容器页 |

容器页 `<AppConsoleHost>` 走**一条静态路由**：`/system/app/:appId/console/:section?`。
内部按 `console.mode` 分流：`embed` → 同源 iframe；`redirect` → `location.assign(entry + path)`。
**路由表永不增加** —— 与 `router/index.ts:8-10`「不做动态 addRoute」完全一致。

### 8.5 为什么 `embed` 优先于「新标签页跳走」

- 用户不会觉得"离开后台了"；
- 同源 ⇒ 不需要 postMessage 跨域，`bind-session`（§2.2 B2）后 cookie 直接生效；
- 深链可分享：`/system/app/crm/console/audit`；
- 高度自适应只需一条协议：子页 `postMessage({ type: 'console:height', value })`。

代价：iframe 内是第二个 SPA（双份 Vue / 双份样式），首屏多一次加载。
这笔账换的是**应用可以独立发版**，正是「框架锁死」的前提，值得付。

### 8.6 升级与卸载

- **升级** = 替换 `webapps/<appId>/` + `api/<System>/` + `app/<appId>/` + `manifest.json`，重启；
  `appVersion` 比对与 `pendingRestart` 已在 `app-lifecycle.js` 里，平台代码零改动；
- `dependsOn` 已有 ⇒ 升级顺序可拓扑排序；
- **卸载** 会清理 `webapps/<appId>`（`app-import.service.js:594-595`）；
- 🔴 控制台入口**不进 `sys_menu`** —— 否则卸载后留孤儿菜单行（`app-registry.js:86-99`
  的策略是「靠白名单过滤、不删库」），入口靠 `reachable` 与生命周期联动即可。

---

## 9. 落地实现：安装 / 卸载 / 升级 / 接口管理 / 控制台入口

### 9.1 现状盘点 —— 一半已经做完了

先把「已经有的」和「真的缺的」分开，避免重复造。

| 能力 | 现状 | 位置 |
|---|---|---|
| 安装 / 升级 | ✅ 已有。整目录替换 + 全链回滚 + Ed25519 验签 + CAS 版本 | `app-import.service.js:353-546` |
| 卸载（删源码） | ✅ 已有。rename 到临时目录，失败还原 | `app-import.service.js:561-639` |
| 卸载（只改状态） | ✅ 已有。代码声明应用走这条，不删文件 | `app-lifecycle.service.js:259-279` |
| 版本比较 | ✅ 已有。整数与 semver 可混比，预发布排正式版前 | `app-manifest.js:60-77, 168-193` |
| 接口管理 | ✅ 已有。接口树 / 开关 / 二次验证 / IP 与角色白名单 | `api/admin/v1/apps.js:443-707` |
| 待重启提示 | ✅ 已有。`pendingRestart` + `restartRequested` | `apps.js:234-239` |
| **控制台入口** | ❌ **缺** | — |
| **跨应用会话换签** | ❌ **缺** | — |
| **包内系统名/前缀冲突校验** | ❌ **缺**（安全缺口） | — |

结论：**这次要写的只有三样** —— `web.console` 配置段、换签端点、容器页。
其余全是补安全校验，不是新功能。

### 9.2 入口形态

`web.console.mode` 三选一，默认 `embed`：

| mode | 行为 | 适用 |
|---|---|---|
| `embed` | 同源 iframe 嵌入容器页 | 控制台产物随包分发、与应用同源 |
| `redirect` | 换签后 `location.assign(url)` | 控制台是独立站点 / 另一端口 |
| `none` | 不显示入口 | 无自带后台的应用 |

配置写在**应用的 `config.js`**（不是 `manifest.json`）：

```js
web: {
  enabled: true, prefix: '/crm', dir: 'crm', spa: true, injectBase: true,
  requireAuth: false,            // 主壳默认 false，见下方说明
  console: {
    enabled: true,
    mode: 'embed',
    prefix: '/crm-console',      // 必须独立于 web.prefix，理由见 9.5
    dir: 'crm/console',          // webapps/ 下的子目录
    requireAuth: true,           // 控制台默认 true，见下方说明
    label: '客户管理后台',
    sections: [                  // 只用于前端导航与深链，不参与鉴权
      { id: 'features', label: '功能开关', path: '/console/features' },
      { id: 'audit', label: '数据审核', path: '/console/audit' }
    ]
  }
}
```

🔴 **`requireAuth` 两个默认值相反，不是笔误**：

| 挂载点 | 默认 | 理由 |
|---|---|---|
| 主壳（`web.requireAuth`） | `false` | 主壳的未登录处理是「壳先起来 → SPA 调 API 拿到 401 → 自己跳登录」。把 HTML 拦成 403 会打断这条既有链路。`/auth` 更是**必须**未登录可访问，否则登录流程死锁。 |
| 控制台（`web.console.requireAuth`） | `true` | 控制台按定义就是「先有会话才能看」。不拦的话，任何人不用登录就能打开应用后台的页面壳（菜单、路由表、页面结构全公开；数据靠 API 401 兜，但结构不该白给）。 |

闸门**只拦 HTML 入口，不拦静态资源**（`.js` / `.css` / 图片 / 字体）。
理由：产物里只有代码没有数据，拦资源会让 `<link>` / `<script>` 一起 403，
页面上一片空白反而更难排查。

🔴 **判断会话不能用 `request.state.user`**。它由 auth 插件按 `resolveRequestApp()`
的**路径前缀**选 cookie，而 `/crm-console/...` 这种非 `/api/` 路径解析出的 appId 是
`null` → 只读裸 `sid` → 登录后写的是 `sid_<appId>`，**裸 sid 根本不存在**，
于是 `request.state.user` 恒为 null，用它判断会 100% 误杀。
必须在 handler 里按挂载点的 appId 显式取：
`getSession({ cookies: request.cookies || {}, reply, appId: mount.appId })`。

🔴 **为什么不放进 `manifest.json`**：`normalizeManifest`（`app-manifest.js:85-95`）与
`checkManifest`（`verify.js:90-98`）都是**字段白名单**，加字段要改两处并且要同步发版；
而 `config.js` 由 `web-apps.js:65-85` 直接读取，**零改动即可生效**。
代价是「控制台入口的存在性依赖 config.js 被加载」，而安装本来就要重启，不影响。

### 9.3 会话：换签，不是共享

这是整件事唯一真正的坑，先说结论：

> **同源 iframe 里，`sid_admin` 对 CRM 的接口是无效的。**
> `resolveRequestApp`（`app-registry.js:201`）按**路径前缀**判归属，`/api/crm/...` → `crm`；
> `getSession` 于是只找 `sid_crm`，候选名是 `['sid_crm', 'sid']`
> （`cookie.js:109-112`）——**回落项是裸 `sid`，不是 `sid_admin`**。
> 所以不换签，iframe 一进去就是 401。

正确做法：**容器页在渲染 iframe 之前，先让服务端给当前用户换一张 `sid_<appId>`。**

```
浏览器                      平台后端                      Redis / DB
  │  POST /apps/crm/console/session
  ├──────────────────────────>│
  │                           │ ① 源会话有 admin:app:crm:manage ?
  │                           │ ② checkAppAccess('crm', userId) ?
  │                           │ ③ loadUserPermissions('crm', userId)
  │                           │ ④ createSession({appId:'crm', ...})
  │<──────────────────────────┤    Set-Cookie: sid_crm=...; HttpOnly
  │  iframe src=/crm-console/ │
  │  → 自动带 sid_crm         │
```

四条**不可让步**的不变量：
1. **换签不扩权**。新会话的权限必须由 `loadUserPermissions(appId, userId)`
   重新加载（`permission-loader.js:128-146` 只查 `app_id IN (appId,'GLOBAL')` 的角色）。
   🔴 **禁止把源会话的 `permissions` 数组直接复制过去** —— 那等于用 admin 的权限开一张
   CRM 的票，是整条链上唯一的越权口子。
2. **准入先于发券**。`checkAppAccess(appId, userId)` 必须在 `createSession` **之前**
   （`session-api.service.js:99-118` 就是这么做的），拒绝时不写任何 cookie。
3. **只写 Cookie，不回 token**。响应体里不能有凭据字符串 —— 一旦有，前端就会
   `localStorage.setItem`，XSS 直接拿到。`HttpOnly` 是这条链唯一的保护。
4. **审计 + 限频 + 防 CSRF**。换签是「凭证 → 会话」转换端点，安全级别与 `bind-session`
   相同：`isAllowedOrigin(request)` 来源校验（`session.js:78`）、独立 rateLimit 桶、
   `logAuditEvent` 记录 `fromAppId / toAppId / userId / ip`。

### 9.3.1 前置条件：**需要会话隔离**的应用，`system.json` 才写 `app_id`

这条只对形态 B/C 成立，且要先分清两个**正交**的问题：

| 问题 | 字段 | 消费点与用途 |
|---|---|---|
| 这个 `/api/<sys>` **属于哪个应用** | `src/app/<appId>/manifest.json` 的 `apiSystems` | `08-api.js:81` 用 `resolveSystemOwner` 判启停（`isAppActive`）、应用管理页展示、导入包校验 |
| 这个前缀**要不要按应用隔离会话** | `src/api/<sys>/system.json` 的 `app_id` | `08-api.js:97` 的 `registerApiBinding` → `resolveAppByPath` → 读 `sid_<appId>` + guard 0.3 级会话归属校验 |

归属**已经**由 manifest 决定：`app-manifest.js:144` 的 `resolveSystemOwner` 是
「`system.json` 显式声明优先，否则回落 `manifest.apiSystems`」。`app_id` 只决定「要不要换签」。

所以两种写法都合法：

```json
// ① 需要隔离：有自己的后台，要 sid_<appId>
{ "name": "crm", "prefix": "/api/crm", "app_id": "crm" }

// ② 不需要隔离：共享系统，带现有会话即可访问
{ "name": "notice", "prefix": "/api/notice" }
```

🔴 **不写 `app_id` 不等于「这个系统没人管」**。它照样归属到 manifest 声明的应用，
只是不参与会话隔离 —— `/api/notice` / `/api/user` / `/api/oauth2.1` / `/api/files` 都是这一类。
`08-api.js` 里 `:81` 与 `:97` 用两套判断是**刻意的**，不是笔误。

🔴 **不要为了「风格统一」给所有系统都补 `app_id`**。补上即刻生效为「必须带
`sid_<appId>`」，而 guard 的 0.3 级会话归属校验（`guard.js:466` 的
`isSessionAppMismatch`）会把「带 `sid_admin` 访问 `/api/oauth2.1`」判成
`SESSION_APP_MISMATCH` → **401**，登录链路当场断。firewall 之前就是因为写了
`app_id: 'firewall'` 而被卷进换签，2026-12-07 已删掉。

🔴 **`owner_app_id` 不是「旧别名」，它管的是另一件事：接口清单里的分组。**

- `08-api.js` 的 `resolveSystemOwner` 读 `app_id || owner_app_id`，两者在这里等价，只决定**启停**；
- `guard-config.js:622` 只读 `owner_app_id || app_id`，**完全不看 manifest**，它决定
  「这个系统的接口算在哪个应用的『N 接口』里」（`listAppSystems` → `countAppApis`）。

所以共享系统**必须写 `owner_app_id`**（`/api/notice`、`/api/user`、`/api/oauth2.1`、
`/api/firewall` 都写了）：不写 ⇒ `system.appId === null` ⇒ 接口数恒为 0、
在「接口开关」里永远不可见。写它不会引入会话隔离 —— `:97` 的 `registerApiBinding`
只读 `app_id`。

九个系统的归属一览（2026-12-07 补全，此前 `Auth` / `Files` / `Verify` / `system`
四个两个字段都没写，17 条接口在应用管理页不可见、在任何一个「接口开关」面板里
也进不去 —— `listAppSystems(appId)` 只按 `appId` 过滤，`null` 谁也匹配不上）：

| 系统 | `prefix` | 归属 | 条数 |
|---|---|---|---|
| `Admin` | `/api/admin` | `app_id: admin` | 138 |
| `Auth` | `/api/auth` | `owner_app_id: admin` | 9 |
| `Files` | `/api/files` | `owner_app_id: admin` | 1 |
| `Verify` | `/api/verify` | `owner_app_id: admin` | 4 |
| `system` | *(根)* | `owner_app_id: admin` | 3 |
| `Notice` | `/api/notice` | `owner_app_id: notice` | 69 |
| `User` | `/api/user` | `owner_app_id: user` | 27 |
| `OAuth2.1` | `/api/oauth2.1` | `owner_app_id: oauth21` | 23 |
| `firewall` | `/api/firewall` | `owner_app_id: firewall` | 2 |

判据：**有自己应用的写那个应用，纯平台基础设施归 `admin`**。会话、私有文件、
验证码、健康检查这四样没有对应应用（没有 `app/auth` 这类目录），它们的运维面
就是后台本身。`admin` 是 `builtin`，不会被停用，所以挂上去不影响 `08-api.js:41`
的 `isAppActive` —— 注意 `isAppActive(null)` 是恒 `true`（无主 = 永远加载），
归属一旦写了就以该应用的生命周期状态为准。

🔴 但这四个系统**同时变得可以被关掉了**（之前无主、在切换面板里根本不出现）。
`Auth` / `Verify` 关掉 = 全站无法登录，`system` 关掉 = `/health` 探针全红、
容器被重启。真要让它们不可关，加 `"critical": true`（机制见
`app-api.service.js:165`，`system.critical` 会让整棵树都变保护性；样例
`api/oauth2.1/system.json`）。目前没加，与 `/api/admin` 保持同一口径。

### 9.4 权限：三道闸，各管一件事
| 闸 | 管什么 | 判据 | 位置 |
|---|---|---|---|
| ① 入口可见 | 列表上有没有「进入控制台」按钮 | `canManageApp(actor, appId)` = `admin:app:<appId>:manage`（含 `admin:app:*` 通配与 deny 优先） | 复用 `app-overview.service.js:99-105` |
| ② 换签准入 | 能不能拿到 `sid_<appId>` | ① + `checkAppAccess` + 应用有 `console.enabled` | 新端点 |
| ③ 数据 | 进去之后能看什么 | 应用自己的 PBAC（`crm:*`） | 已有 |

🔴 **三道闸不能用同一个码**。① 是「能不能进这个应用的后台」，③ 是「进去之后能改什么」。
把 ① 也挂到 `crm:*` 上，会让「CRM 数据审核员」顺带获得整个后台的入口。

🔴 **`reachable` 必须服务端算**，不能前端拿 `console.enabled` 自己判断 ——
前端只能决定「按钮灰不灰」，不能决定「能不能发券」。

### 9.5 安全：iframe 的六条 + 包信任边界的四个补丁

**iframe 侧：**

1. `sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-downloads"`
   —— 必须给 `allow-same-origin`，否则 iframe 变成 opaque origin，**cookie 不发**，
   控制台直接 401。这条与「sandbox 是安全边界」是矛盾的，必须说清楚：
   **这里的 sandbox 不是用来防应用的**（应用本来就通过 `config.js` 拿到代码执行权，
   见 9.5 末尾），它防的是**误跳转父窗口**。
2. `referrerpolicy="no-referrer"` —— 不把平台 URL（含 appId）泄给应用。
3. 反框架策略**不要**在 `web-apps.js` 里逐响应加头。全局 helmet 已经设好
   `frameAncestors = hasOrigins ? ["'self'", ...origins] : ["'none'"]`
   （`security-options.js:79`，且 `frameguard:false` 就是为避免两套策略打架）。
   🔴 按响应再写一个 `frame-ancestors 'self'` 会**覆盖**它、丢掉受信域白名单 ——
   而 `/auth` 这个挂载点本身就是被其它域 iframe 嵌入的 SSO 登录页，一改就打断现有跨域登录。
   控制台的同源嵌入在 `'self'` 之内，天然被放行。
4. 高度协议只接受同源消息：`postMessage` 回调里校验 `event.origin === location.origin`
   与 `event.source === iframe.contentWindow`，**双校验**（retroweb 的 `/mini-login` 同款）。
5. `console.prefix` **必须与 `web.prefix` 不同**，且启动期做冲突检测：
   `listWebMounts` 现在只按长度排序、`find` 取第一个命中（`web-apps.js:83-84, 143, 151`），
   两个应用声明同一个 prefix 时**静默抢占**。改为「重复 prefix → 后者跳过 + `process.emitWarning`」。
6. 控制台入口**不进 `sys_menu`**（卸载后留孤儿行，见 8.6）。

**包信任边界（这是真正的安全缺口，与本功能无关但必须一起补）：**

现有校验已经很完整（zip-slip / 压缩炸弹 / 文件归属 / 摘要 / Ed25519），
缺口全在「声明与实际不符」这一类：

1. 🔴 **`apiSystems` 不校验是否被内置系统占用**。`verify.js:150-153` 只查
   「∈ manifest.apiSystems」，`buildGroups` 直接 `path.join(apiRoot, system)`
   （`app-import.service.js:271-282`）。于是 `apiSystems:["Auth"]` 在 Windows 上
   等同覆盖 `src/api/auth`。**必须加保留名单**（`admin / auth / guard / files / verify`
   等平台系统名一律拒绝）。
2. 🔴 **`web.prefix` 无冲突检测**。声明 `/admin` 就能抢平台前端挂载点。安装时校验
   「不与任何已注册 `web.prefix` / `console.prefix` 重复」。
3. 🔴 **包内 `system.json` 的 `app_id` / `prefix` 与 manifest 不校验**。
   `08-api.js:78-81` 直接信任 `system.json` 自述，于是包可以声明
   `app_id:'admin'` 让 `SESSION_APP_MISMATCH`（`guard.js:466-481`）失效，
   或 `prefix:'/api/admin'` 把路由挂进别人命名空间（只有完全相同的 method+url 会被
   `DUPLICATE_ROUTE` 拦下）。**安装时读包内每个 `api/<System>/system.json`，
   要求 `app_id === manifest.appId` 且 `prefix` 落在自己的系统名下**。
4. 🔴 **卸载不检查依赖者**。导入通道 `uninstallImportedApp` 没有
   `assertCanDeactivate` 那套依赖检查（`app-lifecycle.service.js:138-143` 有）。
   补一条：有 `dependsOn` 指向它的应用处于 enabled ⇒ 409。

⚠️ 最后一句必须写在文档里，否则前面这些校验会被误当成安全保证：
**导入通道的真实信任边界是「持有平台签名私钥 = 任意代码执行权」**
（`config.js` 下次启动被 `await import()`，`init` / `rootPlugins` 照常注册，
`10-apps.js:96-104, 165-174`）。文件白名单只防误操作，不防恶意发布者。

### 9.6 落地清单

**后端（5 处）**

| # | 文件 | 改动 |
|---|---|---|
| 1 | `src/framework/ingress/http/web-apps.js` | `listWebMounts` 追加 `web.console` 挂载；重复 prefix 告警跳过；HTML 入口按 `requireAuth` 加会话闸门（**反框架头一律不加**，见 9.5 第 3 条） |
| 2 | `src/app/admin/services/app-overview.service.js` | `assembleApp` 增 `console` 字段：`{ available, declared, mode, label, prefix, url, sections, reachable, reason }`；**`prefix` 只认 `listWebMounts()`**（不自己拼），`reachable = canManageApp && available && prefix` |
| 3 | `src/api/admin/v1/apps.js` | 新增 `GET /apps/:appId/console`（读，`admin:app:read`）与 `POST /apps/:appId/console/session`（写，`canManageApp` + 换签） |
| 4 | `src/framework/security/auth/session/session-api.service.js` | 新增 `grantAppSession({ appId, actor, request, reply })`：准入 → 重新加载权限 → `createSession` → 审计 |
| 5 | `src/framework/security/app-import/verify.js` + `app-import.service.js` | 补 9.5 的四个校验（保留系统名 / prefix 冲突 / system.json 一致性 / 卸载依赖检查） |

**前端（3 处）**

| # | 文件 | 改动 |
|---|---|---|
| 1 | `scaffold/src/router/index.ts` | 加一条静态路由 `system/app/:appId/console/:section?` → `AppConsole.vue`，`meta: { permission: 'admin:app:read', stack: true }` |
| 2 | `scaffold/src/views/system/AppConsole.vue` | 新建。先 `POST .../console/session`，成功后按 `mode` 渲染 iframe 或跳转；失败给明确文案 |
| 3 | `scaffold/src/views/system/Apps.vue` | 卡片加「进入控制台」，按 `console.reachable` 显示 / 置灰 |

**路由表只增加一条**，且不随应用数量增长 —— 这是 8.4 的承诺。

### 9.7 明确不做

- ❌ 不做运行期装载应用 `.vue`（8.1 四条硬障碍）。
- ❌ 不做 `sys_menu` 动态注册控制台入口（孤儿行）。
- ❌ 不做「共享会话」（`cookieScopedByApp` 保持 `true`）。
- ❌ 不把源会话权限复制给新会话（换签不扩权）。
- ❌ 不做跨域 iframe 的 `SameSite=None` 放宽 —— 需要时走 `mode: 'redirect'`。

### 9.8 本次顺带修掉 / 记录的既有缺陷

**已修：会话续期把分名 cookie 写成了裸 `sid`**

`session.js` 登录时写 `sidCookieName(appId)`（L354），但两处**续期**写的是裸 `COOKIE_SID`：
Redis 命中续期（原 L490）与 DB 恢复重建（原 L633）。

后果：用户第一个已认证请求之后，浏览器同时持有 `sid_admin` 与 `sid`（path 都是 `/`）。
而 `sidCookieCandidates` 的回落项正是裸 `sid` —— 这份会话对**所有**应用可见，
`cookieScopedByApp` 的隔离当场失效。表现有两种：
B 应用的请求命中裸 sid → 被判 `SESSION_APP_MISMATCH`（fail-closed，但用户莫名 401）；
`requestAppId=null` 的共享系统（`/api/auth`、`/api/user`、`/api/files`）直接用裸 sid 认身份。

两处都改成 `sidCookieName(session.appId)` / `sidCookieName(sessionData.appId)`。
这条不修，多应用包化之后隔离就是纸面上的。

**已记录（本次不改，但必须知道）**

- 业务 API（`/api/admin`、`/api/<sys>`）**零 CSRF 校验**，唯一防线是 `SameSite=Lax`
  （`csrf.middleware.js` 只覆盖 `/api/oauth2.1`）。同源 iframe 不受影响；
  一旦改成跨域（`SameSite=None`），这条防线立刻消失，必须给业务 API 补 double-submit。
- `webapps/<appId>/` 的静态资源（`.js` / `.css` / 字体）**仍然零鉴权**。这是刻意的：
  产物里只有代码没有数据。HTML 入口已按 `requireAuth` 加闸（见 9.9），资源层不加。

---

## 9.9 第二轮补丁：三处断链 + 一处解耦 + 一个载体

第一轮落地之后复查，发现三处「代码写对了但链路不通 / 语义不对」的问题（9.9.1 ~ 9.9.3）。
它们都不是新功能，是**已经写下的东西没对齐**。

9.9.4 是让整条链在「平台型应用」上真的能挂起来的前提；9.9.5 是把这条链**真正跑过一遍**
的参考实现与验证载体。

### 9.9.1 `reachable` 与挂载表脱节（前端亮着、点进去 404）

`buildConsoleEntry` 原来自己拼前缀：`cfg.prefix.trim()`。而真正挂载用的
`listWebMounts()` 走的是 `normalizePrefix()`，两者不一致时产生两个断链：

| 场景 | 现象 |
|---|---|
| `config.js` 写 `prefix: 'crm-console'`（漏前导斜杠） | `url` = `crm-console/`，是**相对 URL**。iframe 相对当前页 `/system/app/x/console/` 解析成 `/system/app/x/console/crm-console/` → 404 |
| 两个应用声明同一个 console prefix | `listWebMounts` 的 `ownerByPrefix` 丢弃后者（只 `emitWarning`），但被丢弃者仍算 `reachable: true` → 按钮亮着、点进去 404，用户分不清是没权限还是没部署 |

**修法**：`prefix` 与 `dir` **只认挂载表**——
`mounts.find(m => m.console === true && m.appId === appId)`。挂载表里没有 ⇒ `prefix=''` ⇒
`reachable=false`。另外新增 `reason` 字段让"为什么不可用"可诊断：

| `reason` | 含义 |
|---|---|
| `''` | 可用（`reachable` 仍可能为 false，那是**没权限**，不是部署问题） |
| `'not-declared'` | 没声明 `web.console.enabled` |
| `'missing-entry'` | 声明了但 `webapps/<dir>/index.html` 不存在 |
| `'no-mount'` | 入口文件在，但挂载表里没有（前缀为空 / 与主挂载点同前缀 / 被别的应用抢占） |

🔴 这条是「**两个真相源**」的典型症状。凡是「配置里能算出来、运行时也有权威来源」的东西，
一律以运行时为准，配置只作声明。

### 9.9.2 封禁账号的错误码没翻译

`createSession` 首步 `checkDisable(userId, BAN_SERVICE_LOGIN)`（`session.js:128`）在账号被封禁时
抛 `banError('ACCOUNT_BANNED', '账号已被封禁: login', details)`（`ban.js:236-242`）。

**它带 `statusCode: 403`，所以不会变成 500** —— 全局错误处理器（`error-handler.js:28`）
认 `error.statusCode`。但原样冒上去有两个问题：

1. 文案把内部服务维度名（`login` / `access`）直接回显给用户；
2. `data` 恒为 `null`（不是 `ApiException`），`details` 里的 `level` / `expireAt` / `remaining`
   全丢，前端没法提示「还有 X 分钟解封」。

**修法**：`grantAppSession` 的 catch 里把 `ACCOUNT_BANNED` 翻成结构化 403：
`data: { reason:'ACCOUNT_BANNED', appId, level, banReason, expireAt, remaining }`。
封禁原因用 `banReason` 而不是 `reason` —— `reason` 在本模块已被占用为拒绝原因枚举
（`APP_ACCESS_DENIED` / `CONSOLE_DENIED`）。

⚠️ 同类路径 `bindSessionToCookie`（跨域 `bind-session`）**已一并翻译**（同文件、同口径，
文案改为「账号已被封禁，无法登录该应用」）。两条链路都会走到 `createSession` 的
`checkDisable`，只修一条等于留个后门。

### 9.9.3 静态壳零鉴权

`registerWebApps` 原来对 HTML 入口没有任何会话判定，任何人不用登录就能打开应用后台的页面壳。

**修法**：挂载点增加 `requireAuth`，**两个默认值相反**（理由见 9.2 表格）：
主壳 `web.requireAuth === true`（默认 false），控制台 `console.requireAuth !== false`（默认 true）。

三个实现细节，每个都踩过一次：

1. **只拦 HTML，不拦资源**。拦资源会让 `<link>` / `<script>` 一起 403，页面全白，更难查。
2. **不能用 `request.state.user`**。它由 auth 插件按路径前缀选 cookie，`/crm-console/...`
   解析出的 appId 是 `null` → 只读裸 `sid` → 登录写的是 `sid_<appId>`，裸 sid 不存在
   ⇒ `request.state.user` 恒为 null，用它判断 100% 误杀。必须
   `getSession({ cookies, reply, appId: mount.appId })` 显式按挂载点取。
3. **拦截页是极简 HTML，不是 JSON，也不带"去登录"链接**。JSON 在浏览器导航下是一坨花括号；
   链接会把 iframe 导去登录页，外层容器就失去控制——跳转由 `AppConsole.vue` 负责。

---

### 9.9.4 主挂载点与控制台解耦（平台型应用挂不上控制台）

原 `listWebMounts` 首行是 `if (!web || web.enabled !== true) continue;` —— 一个应用只要没开
用户端前端，控制台就一起挂不上。但 **firewall / notice / guard 这类平台型应用本来就只有后台、
没有面向终端用户的页面**，要求它们为了挂控制台再声明一个空的 `web.prefix`，等于凭空造一个
404 的挂载点。

**修法**：两个独立开关，互不依赖 ——

| 挂载点 | 判据 |
|---|---|
| 主挂载点 | `web.enabled === true`（且 `web.prefix` 归一后非空） |
| 控制台挂载点 | `web.console.enabled === true`（且 `console.prefix` 归一后非空、且 ≠ 主前缀） |

firewall 的 `config.js` 就是最小样本：**只有 `web.console`，没有 `web.enabled` / `web.prefix`**。

### 9.9.5 参考实现的存废：firewall 载体已删除

`reason` 的四个值、闸门的两个默认值、换签链路，光看文档无法判断是否真的通 ——
所以当初把 firewall 做成**最小可跑的参考实现**（`web.console` + `system.json` 的
`app_id: 'firewall'` + 手写载体）。

**2026-12-07 该参考实现已整体删除**。不是它坏了，而是它一直在误导：

- 防火墙的管理面本来就在 admin 侧，三样俱全 —— 页面
  `scaffold/src/views/monitor/{Firewall,FirewallSettingsView,FirewallWall}.vue`
  （路由 `/admin/monitor/firewall*`）、接口 `src/api/admin/v1/firewall.js`
  （`/api/admin/v1/firewall/*`）、权限码 `admin:firewall:*`。无需另开挂载点。
- `webapps/firewall/console/` 里那 9.6KB 是**验证载体**，不是后台。文件头写着
  「手写产物：没有任何构建步骤」「本文件同时是一个验证载体：不发任何业务数据，
  只把三条容易坏掉的链路实时显示出来」。于是「应用管理 → 防火墙 → 进入控制台」
  点进去看到的是一个自检页 —— 这是缺陷，不是样例。
- `access` 随之失去执行点：`checkAppAccess` 只在「有前端挂载点」（`web-apps.js:339`）
  或「有以该 appId 建立的会话」（`session-api.service.js:107,266`）时被调用，
  两条路对 firewall 都不存在了。留一段不生效的准入声明比不留更糟 ——
  读配置的人会以为这里有一道闸，于是不再确认真正的闸在哪。

因此确立判据（写在 §0.1）：**管理面已经在本仓 admin 里 ⇒ 不声明 `web.console`**。
`web.console` 只服务形态 B/C。

载体机制本身仍然有效，只是目前 `scripts/fixtures/` 为空。以下几个坑与 firewall 无关，
将来接形态 B 时照样会踩：

- `scripts/fixtures/<appId>/` → `webapps/<appId>/console/`，由 `npm run sync:fixtures`
  回填。因为 `scripts/build-web.mjs` 开头是 `rmSync(webapps/, {recursive:true})`，
  **放在产物目录里的手写文件每次构建都会被删掉**；不回填的症状不是报错，
  而是入口 `reason='missing-entry'`，看起来像部署漏了。
- 约定：**fixtures 目录名 = appId**（不是前缀名），与 `web.console.dir` 对齐。
- 载体源码里**不允许出现字面量 base 标签（包括注释里）**：一旦有，「注入是否生效」
  这个检查就变成自证（注入失败也照样有 base）。判据是 `grep -c '<base href'` 响应 = 1。
- 控制台目录缺失时返回 **404**，且**必须由 `web-apps.js` 自己发**（`missingHtml()`），
  不能 `reply.callNotFound()`。后者会把请求交回平台 notFound 处理器，最终发出**平台 SPA**，
  控制台 iframe 里就是平台自己的 404 页，连「返回工作台」按钮都是平台的，
  用户完全无法判断「控制台没部署」。见 §9.10.4。

历史的实测结论保留在 §9.10.5，因为那证明的是**机制**，不是 firewall 这个应用。

---

## 9.10 控制台重做：减层契约 / 应用自带操作 / 二级导航 / 三处修正

### 9.10.1 套娃的三层，以及"谁画什么"的契约

用户截图里的"套娃"不是一个 iframe 嵌套 bug，而是**平台从未规定控制台里谁画什么**，
于是应用把自己整个后台又画了一遍（内层侧栏菜单与外层完全一致：工作台 / 用户管理 /
系统管理 / 日志与审计 / 个人设置）。实测三层：

| 层 | 位置 | 处置 |
|---|---|---|
| ① 外壳顶栏 | `meta.title='应用控制台'` + `stack:true` 的返回键（`theme/.../admin/index.vue:127`、`:150`） | **保留**，唯一权威 |
| ② 容器页头部 | `AppConsole.vue` 原 `header`：「← 返回 ｜ 标题 ｜ 重试」 | **删除** |
| ③ 应用自带后台壳 | iframe 内的 logo / 侧栏 / 顶栏 / 用户菜单 | **契约禁止 + 运行时兜底** |

第 ② 层删掉之后，容器页只剩**一条**控制条：应用名 + 二级导航 + 刷新。这三样都是外壳
没有的东西（外壳标题是静态的「应用控制台」，不带应用名）。

**契约表（新增应用评审时按这张表看）**：

| 元素 | 平台份内 | 应用份内 |
|---|---|---|
| 页面骨架（侧栏 / 顶栏 / 面包屑 / 返回） | ✅ 全部由平台给 | ❌ 禁止自绘 |
| 一级 + 二级导航 | ✅ 平台读 `sections` 渲染 | ❌ 只声明，不自绘 |
| 品牌三件套（logo / 产品名 / 版权页脚） | ✅ 平台给 | ❌ 禁止出现 |
| 用户菜单 / 退出登录 / 主题切换 | ✅ 平台给 | ❌ 禁止出现 |
| 业务页面内容、业务级子导航（页内 tab） | ❌ 只给 iframe 容器 | ✅ 负责 |
| 主题 token | ✅ 提供 CSS 变量 | ✅ 只消费，不覆盖平台级选择器 |

**运行时兜底**（契约之外的一层保险）：应用在 `window.top !== window.self` 时若仍有
残留的全局导航，应自行隐藏。平台不强制、也无法强制（同源 iframe 里平台能操作 DOM，
但那是把应用当子组件管，比套娃更糟）。

### 9.10.2 应用自带操作：`web.console.actions`

应用卡片上现在可以有**应用自己声明的**操作按钮：

```js
web: {
  console: {
    enabled: true,
    prefix: '/crm-console',
    label: 'CRM 控制台',
    actions: [
      {
        id: 'rules',                      // 唯一标识，兼作前端 key；重复 id 只留第一个
        label: '规则管理',
        icon: 'shield',                   // 白名单图标名，不接受任意 SVG
        to: '/rules',                     // 控制台内深链（**不含前缀**）
        permission: 'crm:rule:read',        // 谁能看到；服务端过滤
        placement: 'card'                 // card=卡片操作区 / overflow=收进「···」
      }
    ]
  }
}
```

五条铁律，每条都对应一种真实故障：

1. **只允许「跳转」，不允许「直接执行」**。只有 `to`（控制台内深链）与 `url`（`http(s)` 外链）
   两种去处；`javascript:` / 空去处 / 两者都没有的条目**直接丢弃**。允许"直接执行"意味着
   卡片上出现一个写数据的按钮，而它绕过了应用页面里的二次确认、字段校验与审批链。
2. **权限在服务端过滤，前端不做任何判断**。没权限的动作**不在数组里**（不是 `disabled: true`），
   与 `reachable` 沿用同一条"**不显示，不置灰**"口径（`Apps.vue` 里那段"本文件里唯一的例外"）。
3. **`permission` 是完整权限码**，含命名空间。防火墙的码住在 `admin` 域（`admin:firewall:read`），
   写 `firewall:rule:read` 会**永远命中不了**，表现为"配了但按钮不出现"。
4. **卡片位最多 2 个**，超出的按声明顺序降级为 `placement:'overflow'`（`MAX_CARD_ACTIONS`）。
   卡片宽约 220px（桌面 `auto-fill: 220px`、手机 2 列），第 3 个按钮就挤成两行。
5. **`icon` 走白名单**（`CONSOLE_ACTION_ICONS`，16 个具名图标）。名字不在表里 → 下发空串，
   前端回落默认图标。允许任意 SVG 字符串等于给每个装控制台的应用开一个跨应用 XSS 口子。

前端（`Apps.vue`）只做两件事：按 `placement` 分到「卡片操作区」与「⋯ 卡内展开」，
以及把 `to` 拆成 `section` 路由参数。**「⋯」是卡内展开而不是浮层菜单** —— 浮层要靠绝对
定位，而本页外层 `.panel` 是 `overflow: hidden`，浮层会被裁掉（弹窗裁切那个老坑）。

### 9.10.3 二级导航：`sections` 从清单变成树

`sections` 原来是扁平一层 `{id,label,path}`，等于"能进控制台"就"能看所有二级页"。现在：

```js
sections: [
  { id: 'overview', label: '防护概览', path: '/overview', permission: 'admin:firewall:read' },
  {
    id: 'policy',
    label: '防护策略',                     // 不写 path ⇒ 纯分组标题（不可点）
    children: [
      { id: 'rules', label: '规则管理', path: '/rules', permission: 'admin:firewall:read' },
      { id: 'whitelist', label: '白名单', path: '/whitelist', permission: 'admin:firewall:write' }
    ]
  }
]
```

服务端 `normalizeSections()` 的四条保留规则（顺序即优先级）：

1. `permission` 为空，或操作者覆盖该码 ⇒ 节点自身可见；
2. 自身不可见但**有子项可见** ⇒ 降级为纯分组标题（`path: ''`，不可点）—— 避免"分组没了、
   子页面也就找不到了"；
3. 自身不可见且子项全不可见 ⇒ 整组消失；
4. **分组塌陷**：声明里有子项、过滤后一个不剩、自己又没写 `path` ⇒ 整组丢掉。
   ⚠️ 这条容易漏：不特判的话，节点会退回"按 id 兜一个 `path`"的叶子分支，表现为
   一个没有子项权限的账号看到「防护策略」这个**可点按钮**，点进去是应用里根本不存在的 `/policy`。

`children` 最多两层（`MAX_SECTION_DEPTH = 2`），更深的层级静默截断。控制台本身嵌在平台
页壳里，第三级只能在 220px 宽的侧栏里做缩进。

**渲染与深链**：

- 导航由**平台渲染**（`AppConsole.vue` 的 `navTree`），横向胶囊条，窄屏换行 + 横向滚动。
- 分区走**路径**不走查询串：`/console/policy/rules`。
- 路由因此从 `:section?` 改成 **`:section(.*)*`（可重复通配）** —— 单段参数装不下
  `policy/rules`，会静默丢掉后半段，表现为"点了子项却停在父页"。
  可重复参数在 `route.params.section` 上是**数组**，拼接由 `sectionPath` 负责。
- 切分区**只改 iframe 的 src，不重新换签**：cookie 是应用级的，与分区无关；刷新同理，
  再调一次换签端点只会白占一个并发会话名额（409 就是它）。

### 9.10.4 三处修正

**(a) `reachable` 用错了权限码**

`buildConsoleEntry` 原来把 `canManageApp`（= `admin:app:<appId>:manage`）当入口判据。
那是**改应用配置 / 启停**的权，不是"能不能看这个应用的控制台"。结果：能改配置的人才能进
控制台，只想看防火墙日志的人进不去。

现在改用**应用自己的准入策略**（`canEnterApp`），与换签闸门 `checkAppAccess` 同一份
`config.js` 的 `access`、同一套匹配规则（`matchesAccessPolicy`：双向通配 + deny 优先 +
`selfService`）。三级判据：

1. 应用没声明 `access` ⇒ 不设限（与 `checkAppAccess` 的早退分支一致）。
   这类应用任何已登录账号都能换签，所以按钮本来就该亮 —— **亮与不亮都必须反映真实可换签结果**，
   而不是"看起来更安全"。
2. 声明了 ⇒ 按 `anyPermission` / `anyRole` / `selfService` 判。
3. 地板：至少要有本页自己的 `admin:app:read`。

⚠️ **权限命名空间的坑（配 `access` 之前必读）**：`checkAppAccess` 读的是
`getPermissions(userId, resolvePermissionAppId(appId))`，即**应用自己命名空间**下的权限集。
防火墙的权限码住在 `admin` 域（`admin:firewall:*`，由 admin 域角色授予），而 firewall
没有 `permission_app_id` ⇒ 给 firewall 写 `access.anyPermission: ['admin:firewall:read']`
会**把所有人挡在外面**（firewall 命名空间下一条权限都没有）。
给 `permission_app_id: 'admin'` 也不行：`namespaceOnlyAppIds()` 会把被引用的 `admin`
当成"只作为命名空间存在"而**从应用清单里隐藏**。
所以：**要给平台型应用加准入，得先把权限码迁到它自己的命名空间**。在迁完之前，
防火墙控制台的准入靠「能进应用管理页」+ 「控制台内每个接口自己的权限码」两道，
页面壳本身不额外设卡。这条是已知缺口，不要用"看起来很对"的 `access` 去补。

**(b) 页壳闸门只判"有会话"，不判权限**

`web-apps.js` 原来 `getSession()` 拿到会话就放行，隐含假设是"会话还在 = 还有权限"。
但权限被收回（角色调整、准入策略变严）**不会立刻吊销已发出的会话** —— 页壳会继续开到
会话 TTL 到期，最长 30 分钟。

现在两个 HTML 分支（命中真实文件 / SPA 回退）统一走 `gateHtml()`：会话 + `checkAppAccess`
（与换签同一口径），被拒时发 `deniedHtml(verdict.message)` —— 文案来自应用的
`access.denyMessage`，让"没登录"与"登录了但没这个应用的准入"这两件事对用户可区分
（前者要重新登录，后者要找管理员要权限）。

未声明 `access` 的应用在 `checkAppAccess` 里是**早退放行**，不走 Redis / DB，所以这一步
对绝大多数挂载点是零成本。判定失败按拒绝处理（`checkAppAccess` 内部已 fail-closed）。

**(c) 平台 404 被塞进 iframe**

挂载点匹配到、但没有文件也没有 SPA 入口时，原来 `reply.callNotFound()` 会把请求交回
平台的 notFound 处理器，最终发出**平台 SPA** ⇒ 控制台 iframe 里显示的是平台的 404 组件
（那个"返回工作台"按钮也是平台的），用户无从判断"控制台没部署"。

现在由 `missingHtml(mount)` 自己发 404：控制台挂载点说"控制台未部署"并给出
`webapps/<dir>/index.html` 的具体路径，主挂载点说"页面不存在"。

### 9.10.5 本轮实测

> ⚠️ 本节是 **2026-12-06** 在 firewall 参考载体上的实测记录（前缀当时叫 `/firewall-console/`）。
> 载体已于 2026-12-07 删除，所以下表证明的是「机制曾经跑通」，**不表示当前仓库里有可访问的控制台**。
> 现存的 `web.console` 实现供形态 B/C 使用，判据见 §0.1。

| 检查 | 结果 |
|---|---|
| `node --check` 三个后端文件 | 通过 |
| `vue-tsc -b`（前端类型闸门） | 退出码 0，零输出 |
| 一次性冒烟（35 条断言，纯函数 + `buildConsoleEntry`） | **35/35 通过** |
| 无 cookie `GET /firewall-console/` | **403**，页面标题「无法访问」 |
| 无 cookie `GET /firewall-console/probe.json` | **200**（不拦资源，设计如此） |
| 对照 `GET /admin/` | **200**（主壳行为未变） |
| dev server（5175）`GET /firewall-console/` | 补代理前 **200 + 平台 `index.html`**；补后 **403**（说明请求已落到后端） |
| dev server `GET /firewall-console/probe.json` | **200 `application/json`**（代理穿透到真实产物，见 §9.10.6） |
| dev server `GET /firewall-console`（无尾斜杠） | **302**（后端补斜杠） |

冒烟覆盖的边界（都是上文的真实故障点）：`access` 未声明/声明、通配命中、显式 deny 压过通配、
地板码缺失、分组塌陷、超两层截断、分组无权但子项有权降级为标题、重复 id、`javascript:` 外链、
非法 icon、卡片位降级、`reachable=false` 时不下发 sections/actions、已卸载 → `not-declared`、
无挂载 → `no-mount`。

---

### 9.10.6 dev 环境必须代理控制台前缀（否则 iframe 里是平台自己的 404）

**症状**：应用管理页点「进入控制台」，外层控制条（应用名 + 二级导航 + 刷新）是对的，**iframe 里却是
平台自己的 404 版式**（「页面不存在」+「返回工作台」）。点那个「返回工作台」，平台就被嵌进了控制台
iframe —— 正是 §9.10.1 要消灭的套娃。极易误判成「后端没挂上」或「没给权限」，因为看到的是一张
长得完全正常的平台页面。

**根因**：控制台地址是**站内绝对路径**（形如 `/<应用>-console/`），既不是 `/api/*` 也不在 `/admin/` 下。
`scaffold/vite.config.ts` 原来只代理 `/api` 与 `/admin/u`，于是 dev server 按 SPA fallback 以 **200**
把平台自己的 `index.html` 发回来 —— iframe 里跑的其实是平台 SPA，路由匹配不到该前缀就渲染 404。
**漏代理不会 404**：这一条与 `/admin/u` 头像裂图是同一类坑，只是这次错的是整个文档。

**修复**（`vite.config.ts` 的 `server.proxy`）：

- `^/[A-Za-z0-9_-]+-console/` 与 `^/[A-Za-z0-9_-]+-console$` 两条正则键覆盖约定前缀
  （`/<应用>-console`），**新增应用不必改配置**；
- 不按约定命名的用 `VITE_CONSOLE_PREFIXES=/a-console,/b-admin` 追加；
- 两个键都要：带尾斜杠的是 iframe 实际用的形式，不带的是手敲地址（后端 302 补斜杠后才进代理）。

**为什么只影响 dev**：生产由 `web-apps.js` 的 `/:prefix/*` 直接发产物（HTML 过闸门、静态资源不拦），
根本不经过 Vite。

**第二层防线**（`AppConsole.vue`）：`load` 之后核对 `contentWindow.location.pathname` 是否落在
`console.url` 的前缀下，不在就把 iframe 整个撤掉并给出诊断文案。
分工是：服务端 `missingHtml` 管「挂载点存在但没产物」，这里管「产物在，但当前服务没把它发出来」。
🔴 顺序上必须**先核对再撤遮罩**，否则会留一帧「平台 404 完整可见且可点」的窗口。

---

### 9.10.7 返回键不许走 history（iframe 会污染联合会话历史）

**症状**：点外壳左上角「←」，页面逐个分区往回退，或者干脆没反应，永远退不出控制台。

**根因**：页面里嵌了同源 iframe，而 iframe 的**每一次导航**都会进**联合会话历史**
（joint session history）—— 控制台自己的页内链接、`src` 重设、SPA 深链全都留条目。
于是 `history.go(-1)`（`router.back()` 就是它）先在这些 iframe 条目里往回走，
外层页面纹丝不动。再叠加 `goNav` 用 `router.push`：每个二级导航 tab 也占一格历史，
返回键于是逐个 tab 往回退。

**修复**：

- 路由 `system-app-console` 声明 `meta.backTo: 'system-app'`；
- `AppShell.vue` 的 `goBack()` **先认 `meta.backTo`**，命中就 `router.replace({ name })`
  直接 go 列表，完全不碰 history；
- `AppConsole.vue` 的 `goNav()` 改 `router.replace` —— 二级导航是**页内 tab**，
  不是"又进了一个新页面"，历史里这一页始终只占一格；
- 空态 / 失败态上的「返回应用列表」也固定 `replace` 到列表，不依赖历史。

**副作用与边界**：浏览器**自己的**返回键仍然会走 iframe 条目（这是联合会话历史的固有行为，
只能靠 iframe 内部用 `location.replace` 收敛，本轮没做）。平台内所有"返回"都走 `ctx.back()`，
所以只要路由声明了 `backTo`，主题壳（含 pocket / glass 手机版）一致生效。

---

## 10. 应用自带管理页落地规范（2026-12-21 · 藏宝阁内容审核控制台）

> 本节把前面几节的原则收成「以后新增应用管理页直接照做」的操作规范。
> 反例：藏宝阁审核页曾被误加进 `scaffold/src/views/system/VaultReview.vue` +
> admin 静态路由 + `sys_menu` 迁移 + `admin:vault:*` 权限码 + `/api/admin/v1/vault-review`。
> 这违反「管理后台是框架」的定位（业务页改动要跟应用一起发版），**已整体撤回**。
> 正确形态是本节描述的 `web.console` 形态 B：应用管理页自动发现入口，不碰 admin 代码、菜单与权限域。

### 10.1 判据：这些事一律不做

| 禁止 | 原因 |
| --- | --- |
| 在 `scaffold/src/views/` 新增业务应用页面 | 管理后台是锁死的框架；业务页迭代会被平台发版绑死 |
| 在 `scaffold/src/router/index.ts` 为某应用加静态路由 | 路由表只保留一条通用容器 `/system/app/:appId/console/:section(.*)*` |
| 往 `sys_menu` / `sys_role_menu` 迁移里插应用页面或按钮 | 卸载后留孤儿菜单行；入口由 `web.console` + `reachable` 自动发现 |
| 往 `ADMIN_PERMISSIONS` 加 `admin:<app>:*` 权限码 | 业务权限属于应用自己的命名空间（`<app>:*`） |
| 在 `src/api/admin/v1/` 下写业务应用接口 | 接口属于 `src/api/<app>/v1/`，用应用自己的 `system.json` / 权限码 / `sid_<app>` |
| 在前端控制台里自绘侧栏 / logo / 用户菜单 / 退出 / 主题切换 | 平台 `AppConsole.vue` 已提供外壳与二级导航，重复画就是套娃 |

### 10.2 正确接入清单（以 vault 为例）

**① 应用 `config.js` 声明 `web.console`（唯一入口声明）**

```js
web: {
  enabled: true,
  prefix: '/vault',
  dir: 'vault',
  spa: true,
  injectBase: true,
  console: {
    enabled: true,
    mode: 'embed',
    prefix: '/vault-console',     // 必须独立于 web.prefix
    dir: 'vault/console',         // webapps/vault/console/
    requireAuth: true,
    label: '藏宝阁管理',
    sections: [{ id: 'review', label: '内容审核', path: '/review' }]
  }
}
```

- **不写进 `manifest.json`**：`normalizeManifest` / 导入校验是字段白名单，`config.js` 由
  `web-apps.js` 直接读取，零改动生效；
- `sections[].permission` 由平台按**当前 admin 会话**权限过滤；跨命名空间的应用码
  （如 `vault:item:review`）只有持 `*` 的超管能匹配，普通后台账号会看不到该导航项。
  若希望控制台可进入者都看到导航，**省略 permission**，在控制台页与接口层各自鉴权；
- 应用管理页会自动出现「藏宝阁管理」入口（`AppDetail.vue` 按 `console.reachable` 渲染），
  Apps 卡片也可通过 `web.console.actions` 挂直接深链。

**② 控制台独立构建产物**

- 独立 Vite 配置 `vault/vite.console.config.ts`：`root=console/`、`base='./'`、
  `outDir=dist/console`（`emptyOutDir: true`），别名不依赖主应用 src；
- `vault/package.json` 的 `build` 串联主应用与控制台两次 `vite build`；
- `scripts/build-web.mjs` 无需特判：整目录 `dist/` 复制到 `webapps/vault/` 后自然包含 `console/`；
- 应用打包（`scripts/vault-pack.mjs`）的 `web` 组按 `webapps/vault/` 整目录收集，
  `web/vault/console/*` 符合 `WEB_ALLOWED_EXT`，随包分发，无需改白名单；
- 开发环境：`scaffold/vite.config.ts` 已有 `^/[A-Za-z0-9_-]+-console/` 代理兜住
  `/vault-console/`；新增应用按 `/<app>-console` 命名即可自动命中。

**③ 接口与权限放在应用自己命名空间**

- 接口：`src/api/vault/v1/review.js` → `/api/vault/v1/review/*`；
- 权限码：`src/app/vault/permission/index.js` 的 `VAULT_PERMISSIONS.ITEM.REVIEW`
  （`vault:item:review`），写入 `vault_admin` 角色的 policy（10-apps 启动期自动同步 DB）；
- 控制台页面先调 `/api/vault/v1/permissions` 判断 `vault:item:review`，无权限给明确提示；
  所有接口路由 `requirePermission: VAULT_PERMISSIONS.ITEM.REVIEW`；
- 会话：AppConsole 先 `POST /api/admin/v1/apps/vault/console/session` 换签 `sid_vault`，
  再加载同源 iframe，控制台请求 `/api/vault/...` 自动带 `sid_vault`；**不要复用或改写 admin 会话**。

**④ 控制台前端契约（`vault/console/`）**

- 只渲染业务内容（审核列表 / 详情 / 操作），不画平台外壳；页面最小是工作台本体；
- iframe 是独立文档，CSS 变量不继承：挂载时从同源父页 `getComputedStyle` 同步
  `--mauth-*` 令牌，并用 `MutationObserver` 监听父页主题变化（Theme 切换即时同步）；
  同时在本页提供兜底浅色令牌；
- iframe `sandbox` 不含 `allow-modals`：**禁用 `window.confirm/alert`**，确认交互用页内确认条；
- 不调用主应用的 `api/http.ts`（其 401 会整页跳 `/vault/login`，把登录页嵌进后台）；
  用控制台自己的 `fetch` 客户端，`credentials: 'include'` + `x-device-id`（`getStableDeviceId()`）；
  401 只提示「请返回应用管理重新进入控制台」；
- 长工作台默认 **视口高度 100vh + 列表/详情各自内部滚动**，不要上报不断增长的
  `console:height`（会把 iframe 撑到 4000px 上限并让外层后台整页滚动）；
  只有短表单类页面才按平台协议 `postMessage({ type: 'console:height', value })` 自适应；
- 所有跳藏宝阁主应用的链接用 `target="_blank" rel="noopener"` 或同源 `window.open(..., 'noopener')`。

### 10.3 上线前验收清单

- [ ] 管理后台侧栏没有多出该应用的菜单项；`sys_menu` 无该应用审核入口行；
- [ ] `ADMIN_PERMISSIONS` 无 `admin:<app>:*` 新增；`src/api/admin/v1/` 无该应用业务接口；
- [ ] 应用管理 → 该应用详情自动出现控制台入口（`console.available && console.reachable`）；
- [ ] 点击入口进入 `/system/app/<appId>/console/...`，iframe src 为 `/<app>-console/`；
- [ ] 控制台内接口走 `sid_<app>`；仅持 `sid_admin` 访问 `/api/<app>/...` 返回 401；
- [ ] 无 `<app>:*:review` 权限的账号进入控制台显示无权限提示，接口 403；
- [ ] 停用 / 卸载应用后入口不可达（`reachable=false` / `reason` 给出原因）；
- [ ] `npm run build:web` 产出 `webapps/<app>/console/index.html` + assets；
- [ ] `vault-pack` 产出的 zip 含 `web/vault/console/...` 且能通过导入校验。

---

## 附：容易看错的字段语义

- `app_id` vs `owner_app_id`（`src/api/guard-config.js:607-618`）：
  `app_id` = **会话归属**，参与 `SESSION_APP_MISMATCH` 判定；
  `owner_app_id` = **管理归属**，共享系统（auth / files / verify）也写 ——
  不写则 `system.appId === null`，接口数恒 0（见 §9.3）。
  给新应用加接口时写错这一个字段，症状是「接口能调但会话被判成跨应用」。
- `session.appId` = OAuth `client_id` = app_id（`token-issuer.service.js:92` 写进 JWT `aud`）。
  **系统里没有「切换应用」这个概念**，只有「多账号切换」（`session.js:686-702`）。
- 应用管理页 `scaffold/src/views/system/Apps.vue` **不走 `<ThemeView>`**（文件头 `L17-20` 明确），
  所以改它不影响任何主题；主题包里没有 `apps` 页面域。

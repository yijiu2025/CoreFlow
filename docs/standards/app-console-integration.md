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

## 附：容易看错的字段语义

- `app_id` vs `owner_app_id`（`src/api/guard-config.js:607-618`）：
  `app_id` = **会话归属**，参与 `SESSION_APP_MISMATCH` 判定；
  `owner_app_id` = **管理归属**，共享系统（auth / files / verify）也写。
  给新应用加接口时写错这一个字段，症状是「接口能调但会话被判成跨应用」。
- `session.appId` = OAuth `client_id` = app_id（`token-issuer.service.js:92` 写进 JWT `aud`）。
  **系统里没有「切换应用」这个概念**，只有「多账号切换」（`session.js:686-702`）。
- 应用管理页 `scaffold/src/views/system/Apps.vue` **不走 `<ThemeView>`**（文件头 `L17-20` 明确），
  所以改它不影响任何主题；主题包里没有 `apps` 页面域。

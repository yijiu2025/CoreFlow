# 藏宝阁（vault）架构

> 需求见 `requirements.md`。本文是实现契约 —— 字段名、接口、判据以此为准。
>
> 形态：**可导入的独立应用包**。源码在仓库常规位置开发，`scripts/vault-pack.mjs`
> 收成 zip + 签名，走「应用管理 → 导入应用」落地。

## 0. 两个先决结论（读代码得出，不是选择）

### 0.1 `system.json` 写 `app_id: 'vault'`，前端换签拿**专属 `sid_vault`**

`08-api.js:97` 只在 `system.json` 声明 `app_id` 时登记 `registerApiBinding(prefix, appId)`；
登记之后 `resolveRequestApp()` 才认得出「这个请求属于谁」。它同时决定两件事：

1. **读哪个 sid cookie**（`auth/plugin.js:76-90` → `getSession({ appId })`）。
   `cookieScopedByApp: true`（`src/config/auth_config.js:41`）时登录只写 `sid_<appId>`，
   候选名是 `['sid_<appId>', 'sid']`。
2. **会话归属校验**（`guard.js:474` 的 `isSessionAppMismatch`，两边不等即 401）。

**核心结论：每个应用用自己的 cookie，不与后台共用。** 所以 vault 写 `app_id: 'vault'`，
浏览器里拿到的应当是 `sid_vault`，而不是 `sid_admin`。

```
不写 app_id     → requestAppId=null → 只读裸 `sid` → 登录写的是 `sid_admin` → 401
app_id='vault'  → requestAppId='vault'
                    ├─ 有 sid_vault（换签拿到的） → credentialAppId='vault' → 通过
                    └─ 只有 sid_admin             → credentialAppId='admin' → 401 SESSION_APP_MISMATCH
app_id='admin'  → requestAppId='admin' → 与 sid_admin 相等 → 通过
                  但 vault 与后台共用会话，一个 cookie 通行所有应用 ✗
```

**早先这里写的是「不写 app_id」**，理由是「共享系统不参与归属校验」——
该结论在 `cookieScopedByApp` 打开之后失效了：不登记绑定就只能读裸 `sid`，
而新登录不再写裸 `sid`。当时能用只是因为浏览器里还留着一份迁移期的旧 `sid`，
换新用户 / 清 cookie 后立刻 401。

#### `sid_vault` 从哪来 —— 换签端点

新增 `src/api/admin/v1/apps.js` 的 `adminAppWebSession`：

```
POST /api/admin/v1/apps/vault/web/session     requireLogin，只要登录即可，不要 admin 权限

  → 查 listWebMounts() 找 console !== true 且 appId === 'vault' 的挂载点
      没有 → 404 { reason: 'NO_WEB_ENTRY' }
  → grantAppSession({ appId: 'vault', actor: request.state.user, request, reply })
      · 同应用短路：actor.appId === 'vault' 时直接复用
        （否则 createSession 的 kickByDeviceType 会把自己顶下线）
      · checkAppAccess('vault', userId)：config.js 不声明 access ⇒ 任何登录用户都通过
      · createSession({ appId: 'vault', rememberMe: false, reply }) ⇒ Set-Cookie: sid_vault
  → 返回 { appId: 'vault', prefix: '/vault', url: '/vault/' }
```

⚠️ 该端点**不能**声明 `requirePermission`，也**不能**用 `getAppDetail()` 判应用是否存在：
调用者是普通用户而不是管理员，用管理码收口会让「非管理员进自己的应用」被判 404。

前端在 `vault/src/api/http.ts` 的响应拦截器里做**一次性**自愈：

- 收到 401 且该请求还没试过换签 → 调一次换签端点 → 成功则原请求重放一次
- ⚠️ **只换一次**（`_scopeTried` 标记）。`createSession` 会按设备类型踢掉旧会话，
  连续换两次等于「自己把自己顶下线」，表现为刷新一下就掉线
- 换签也失败 → `redirectToLogin()`

**收益**：后台会话与 vault 会话物理隔离 —— vault 拿到 `sid_vault` 也读不到 `/api/admin/*`
（那里只看 `sid_admin`），后台登出/改密也不连带踢掉 vault。
**代价**：每会话多一次换签请求（有内存标记，不是每请求）。

`owner_app_id: 'vault'` 仍然要写：它只服务应用管理的「N 接口」统计
（`guard-config.js:622` 的分组键，`owner_app_id` 优先），与上面的会话判定互不影响。

#### API Token 走 `guard.js` 例外，不需要换签

个人 Token 的 `appId` 被 `app/user/services/api-token-auth.js:33` **硬钉在 `admin`**
（令牌在控制台创建，没有 `aud`），与 `requestAppId='vault'` 天然不等。
`guard.js:468` 已按 `tokenType === 'api_token'` 放行：

- Token 的 `appId` 是**权限命名空间**（决定 `loadUserPermissions` 过滤哪个域的权限码），不是受众
- cookie 是**环境凭证**（浏览器自动带，有串用风险，必须校验归属）；
  `Authorization: Bearer` 是**显式凭证**（调用方自己声明用哪个令牌，不存在串用）
- JWT **不走**这个例外 —— 它的 `appId` 来自 `aud`，是真受众，必须校验

所以 AI 用个人 Token 可以直接读写 vault。

### 0.2 不做 `vault_tokens` 表

`registerApiTokenAuthenticator` 是**单槽注册**（`bearer-auth.js:35`），
且已被 `app/user/init.js:29` 占用。vault 再注册一次会把个人 Token 通道整体顶掉。
**第二条 Bearer 通道在框架层就不存在**，所以「只读库令牌」改由
`visibility: 'public'` 表达 —— 语义是**跨用户可读（仍需登录）**，不是匿名可读（见 §5）。

## 1. 权限判据：owner 归属 + 管理面权限码（两层）

`loadUserPermissions(userId, appId)` 严格按 `iam_role.app_id IN (appId,'GLOBAL')` 过滤
（`permission-loader.js:131`）。个人 Token 的命名空间是 `admin`（`api-token-auth.js#TOKEN_PERMISSION_APP`），
取不到 `vault:*` —— 但这是**数据面不挂权限码**的理由，不是"不建权限码"的理由。

### 两层判据

| 面 | 判据 | 原因 |
|---|---|---|
| 数据面（条目/文件/搜索 = AI 与 Token 主通道） | **owner 归属**：`item.owner_id === request.state.user.userId`（或 owner_id=0 且 `visibility='public'`） | PBAC 判不了"这条是不是你的"；且 Token 取不到 `vault:*`，挂码会让 AI 通道整体 403 |
| 管理面（模板/积木写操作、应用配置） | **权限码**：路由挂 `requirePermission: VAULT_PERMISSIONS.TEMPLATE.WRITE` 等 | 管理员操作本就不该走 Token 通道，Token 403 是期望行为 |

权限码按 notice 范式建在 `permission/index.js`（`createPermissionRegistry('vault', ...)`），
loader 自动加载、import 期自动注册，`GET /admin/iam/v1/actions/dictionary` 可取全量字典。
`permission/roles.js` 三档会员按档挂码：`vault_member`/`vault_vip` 挂 item 读写删 + template 读，
`vault_admin` 再加 template 写 / collection 写 / admin config。

不声明 `access` 闸门：每个登录用户都有自己的库，互不可见。

## 2. 数据模型（3 张表）

模型目录 `src/models/vault/`，模型名全局唯一：`VaultItem` / `VaultFile` / `VaultCollection`。
全部 `underscored: true`、`timestamps: true`。

### 2.1 `vault_items`

| 列 | 类型 | 说明 |
| --- | --- | --- |
| id | BIGINT UNSIGNED PK | 自增 |
| public_id | STRING(16) unique | 对外标识，**12 位 base64url**（`randomBytes(9).toString('base64url')`，撞了重试）。不暴露数量；不要写成 ULID —— 长度对不上，文档示例照抄会 404 |
| owner_id | BIGINT UNSIGNED | 归属用户 `user.id` |
| kind | STRING(24) | **闭集**，见 §3.1 |
| title | STRING(200) | |
| summary | TEXT | 一句话介绍，**AI 主要靠它判断要不要用** |
| collection_id | BIGINT UNSIGNED null | 所属集合 |
| tags | JSON | `string[]` |
| meta | JSON | kind 专属字段（vars/tokens/turnaround/episodes…） |
| visibility | STRING(16) | `private` / `public`，默认 private |
| status | STRING(16) | `draft` / `ready` / `archived`，默认 draft |
| fileCount | INTEGER | 冗余计数 |
| totalBytes | BIGINT | 冗余，用于配额 |
| searchText | TEXT | `title+summary+tags+meta` 扁平化，供 LIKE |

索引：`unique(public_id)`、`(owner_id, kind)`、`(owner_id, collection_id)`、`(owner_id, updatedAt)`。

### 2.2 `vault_files`

| 列 | 类型 | 说明 |
| --- | --- | --- |
| id | BIGINT UNSIGNED PK | |
| itemId | BIGINT UNSIGNED | |
| role | STRING(32) | **闭集**，见 §3.2 |
| name | STRING(255) | 原文件名 |
| mime | STRING(128) | **服务端嗅探结果**，不信客户端 Content-Type |
| size | BIGINT | |
| sha256 | STRING(64) | 内容寻址 |
| storagePath | STRING(512) | 相对仓库根 |
| width / height | INTEGER null | 图片/视频才有 |

**唯一索引 `(item_id, role)`** —— 一个 role 至多一个文件。这条是 AI 取文件的稳定性前提：
它永远不用问「该取哪一张」。

### 2.3 `vault_collections`

| 列 | 类型 | 说明 |
| --- | --- | --- |
| id | BIGINT UNSIGNED PK | |
| ownerId | BIGINT UNSIGNED | |
| parentId | BIGINT UNSIGNED null | 树 |
| name | STRING(100) | 同级唯一（service 层校验） |
| description | STRING(500) | |
| depth | TINYINT | 0/1/2，**最多三层** |
| sortOrder | INTEGER | |
| itemCount | INTEGER | 冗余 |

## 3. 两套闭集

### 3.1 kind（9 个，代码常量，不可运行期扩展）

`layout` `component` `theme` `image` `model3d` `drama` `prompt` `spec` `dataset`

必需 role 表见 `requirements.md` §2.1。**新增 kind 必须发版** —— 它决定校验规则与前端渲染分支。

> **`kind` 是校验规则选择器，不是分类法。** 「主题 / 页面 / 版式 / 组件」这四条轴、
> 以及它们之间的包含与引用关系，不靠新增 kind 表达 —— 见 `design-assets.md`
> （关系表 `vault_item_links` + 结构化规格 `items.spec_key / spec`）。

### 3.2 role（22 个）

`cover` `preview` `thumb` `source` `bundle` `model` `texture`
`turnaround-front` `turnaround-back` `turnaround-left` `turnaround-right` `turnaround-top` `turnaround-bottom`
`script` `storyboard` `video` `audio` `subtitle` `doc` `data` `original` `attachment`

常量与校验放 `src/app/vault/utils/kind.js`（唯一来源）。

## 4. 存储

```
storage/vault/u/<ownerId>/<publicId>/<role>-<sha256 前 8 位>.<ext>
```

- 单文件 ≤ 100MB；MIME 白名单按 role 分组（`utils/mime.js`）
- **服务端嗅探魔数**，不信客户端 `Content-Type`
- 删除条目时整目录清理（先删行后删盘，删盘失败只记 warn）

> **不做 `public/` 静态副本。** 曾经设计过「public 条目额外在 `public/vault/` 落一份
> 只读副本供匿名读取」，实测**发不出来**：`web-apps.js` 的 `/:prefix/*` 把 `/vault/*`
> 整段占给 SPA 了，根静态 `/*` 优先级更低，副本文件永远 404。而且副本是第二份真相
> —— 删条目要清两处、改文件要同步两处。**public 只是可见性标记，文件一律走 API 流。**

## 5. 接口（`/api/vault/v1`，**全部** `requireLogin: true`）

> **刻意不做匿名读取。** `system.json` 的 `requireLogin: true` 会先于路由级闸门执行
> （`guard.js` 三级校验：系统 → 模块 → API），所以「系统级放行 + 路由级拦」做不到 ——
> 想开匿名只能把系统级改成 `false`，再给 14 个端点逐个补 `requireLogin: true`，
> 漏一个就是裸奔。收益（让不持令牌的调用方读 public 条目）远小于风险。
> 外部 AI 持个人 Token 即可读，public 的语义是**跨用户可读**，不是**无需认证**。

### 读平面

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/taxonomy` | **AI 的第一步**：kind/role 闭集 + 必需 role + vars 契约 |
| GET | `/catalog` | 分类树 + 各 kind 计数 —— 回答「库里有什么」 |
| GET | `/manifest` | 整库索引（每条的 publicId/kind/title/summary/tags/roles），AI 一次拉全量 |
| GET | `/search` | `q` `kind` `collection` `tags` `visibility` `page` `pageSize` |
| GET | `/items/:publicId` | 详情（含 files 列表） |
| GET | `/items/:publicId/files/:role` | 流式下发（需登录，public 条目跨用户可读） |
| GET | `/ingest-guide` | 入库规范原文（`docs/ingest-guide.js` 导出的字符串） |

### 写平面

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/items` | 建元数据，返回 `publicId` |
| PATCH | `/items/:publicId` | 改元数据（kind 不可改） |
| POST | `/items/:publicId/files` | multipart，`role` 必填；同 role 覆盖 |
| DELETE | `/items/:publicId/files/:role` | |
| POST | `/items/:publicId/publish` | `visibility: public`（**只改列，不落副本**）+ 状态置 ready |
| DELETE | `/items/:publicId` | 软删 + 清盘 |
| GET/POST/PATCH/DELETE | `/collections[/:id]` | 建树、改名、挪动、删（有子或有序条目时拒删） |

### 写入为什么是两阶段

先 `POST /items` 落元数据拿 `publicId`，再逐个传文件。文件可能大、可能断；
元数据先落库就能立刻校验 kind 与 role 是否匹配，传失败可续传。

## 6. 前端

独立 Vite 项目 `vault/`，端口 **5178** `strictPort`。

- 主题：`skinsuite`，参照 `oauth21/src/theme/` 结构
- 日志：`wb-logkit`
- 设备识别：`stable-deviceid`
- 登录：**直接用现有 `sid_admin` 会话**（§0.1）。401 时跳 `/auth/?redirect=<当前地址>`，
  不做 iframe 换签
- 开发：`/api` 代理到后端；生产：`web/vault/` 挂到 `/vault/`

## 7. 打包

`scripts/vault-pack.mjs`：

1. 按 `zip.js` 的同一套白名单收集文件（`app/` `models/` `migrations/` 只收 `.js/.json`，
   `web/` 放宽），**跳过 `.md` / `__tests__` 并打印跳过清单**
2. 生成 `manifest.json`（`builtin: false`、`version` 取自 `bundle.config.mjs`）
3. `createZip()` 出包 → 调 `app-bundle-sign.mjs` 签名
4. 输出到 `dist-bundles/vault-<version>.zip` + `sig.json`

容量硬限（`zip.js:21`）：**500 文件 / 解压后 50MB / 单文件 10MB**。
前端产物必须 minify 且手动分块，任何单个 asset 不得超 10MB。

## 8. 落地顺序

1. 模型 + 迁移
2. `utils/kind.js` `utils/mime.js` 常量与校验
3. service + dao
4. 路由
5. 前端
6. 打包签名
7. 入库规范 `docs/ingest-guide.js`

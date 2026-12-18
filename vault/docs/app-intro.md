# 藏宝阁（vault）· 应用说明

> 这份文档是**自包含**的：不引用任何仓库路径、不假设读者看过别的文档。
> 用途：把整段丢给任意一个 AI，让它知道「藏宝阁是什么、里面怎么组织、怎么读写」。
>
> 面向**入库**的规范另有一份（`GET /api/vault/v1/ingest-guide` 返回的原文），
> 那份讲「怎么把一堆杂乱素材整理成条目」，本文讲「这个应用整体是什么」。

---

## 1. 一句话定位

**不是网盘，是「AI 读得懂」的运营素材库。**

把散落各处的设计稿、组件片段、配色皮肤、生成图、3D 模型、提示词、规范文档收进一个库，
每条都带统一元数据；**别的 AI 拿一个 API 就能知道「库里有什么、每样是什么、该怎么用」**。

库是**服务商运营**的：分类树全局唯一一棵，内容按会员等级分层可读，创作者是授权用户。
写入方主要是 AI：把素材连同入库规范丢给任意 AI，它按格式整理后调 API 上传。

### 三条设计判据（判断一个改动该不该做的依据）

1. **AI 优先**：每个能力先问「AI 怎么发现它、怎么读懂它」，其次才是人怎么点。
2. **元数据比文件重要**：一条资源存对了 `模板 / collection / tags / summary`，价值是裸文件的十倍；
   存错了，文件再多也搜不到。
3. **规范必须可复制**：入库规范是自包含文档，能整段粘给任意 AI 让它照着干。

---

## 2. 分类：三轴，各管一件事

单靠标签会烂（同义词爆炸），单靠目录太死（一个资源只能进一个格子）。所以拆成三轴：

| 轴 | 性质 | 作用 | 谁维护 |
| --- | --- | --- | --- |
| 模板 `template` | **DB 行**（一行模板 = 一个类别） | 决定「这是什么、长什么样、要填哪些积木」 | 管理员（页面/接口维护） |
| `collection` 集合 | **树**（可无限下钻） | 决定「我按什么主题归类」 | 管理员（页面里建） |
| `tags` 标签 | **开放** | 决定「模糊检索」 | AI / 创作者随手打 |

**没有 `kind`（品类闭集）概念了**：类别完全由条目绑定的**模板**承载。
模板声明绑定哪些**积木**、每个积木要填什么字段（`field_schema`）、接受哪些文件槽位（`file_slots`）。

### 2.1 模板与积木

- **模板** = 类别：`code` / `category`（类别文字）/ `name` / 绑定积木位（顺序、启用、config）。
- **积木** = 内容组件的数据契约：字段 `field_schema`（无固定类型闭集，按字段声明校验）+ 文件槽位
  `file_slots`（`role` / `label` / `mimes` / `multiple` / `required`）。
- **UI 归前端**：积木的显示组件由前端组件目录提供（按 `code` 索引），**不落库、不经 API 下发**。
- 文件 **role 不再有固定闭集**：可用 role 由模板绑定积木的 `file_slots` 声明，
  `GET /api/vault/v1/taxonomy` 现算下发（`roles[]`，含 `key` / `label` / `allowedMime`）。

### 2.2 文件角色（role）

role 从 `file_slots.role` 来，常见有 `cover` / `preview` / `doc` / `source` / `attachment` 等，
但**以当前模板积木的声明为准**，不要手抄。

🔴 **同一 role 可以有多张文件**：按上传顺序排列，第一张是主图；取第 N 张用 `?i=N-1`（0 基）。

---

## 3. 数据模型（核心表）

### `vault_items`（条目 = 一条资源）

| 列 | 说明 |
| --- | --- |
| `public_id` | **对外唯一标识，12 位 base64url**。所有接口都用它寻址 |
| `template_id` | 绑定的模板（**类别唯一来源**） |
| `creator_id` | 创作者 user.id（审计/署名；写入判据按它复核） |
| `owner_id` | 资产归属：平台超管 id（全库统一，不参与读判定） |
| `title` | 标题 |
| `summary` | 一句话介绍 —— **AI 主要靠它判断要不要用，写好它比传大图重要** |
| `collection_id` | 所属集合，可空（= 未归类） |
| `tags` | `string[]`，开放 |
| `visibility` | `public`（默认）/ `vip_only` / `admin_only` 三档 |
| `fileCount` / `totalBytes` | 冗余计数，列表页直接用 |
| `search_text` | 检索用扁平文本（title + summary + tags + 积木文本字段） |

**没有 `kind` / `meta` / `slot_contents` / `status` 列**：
- 积木结构化数据在 `vault_block_values`（见下）；
- 归档语义并入 `deleted_at`（软删）。

### `vault_block_values`（条目 × 积木位 的数据）

`item_id` / `template_block_id` / `other`（按 `field_schema` 校验的 JSON）/ `files`（文件引用数组）。
`files` 只存引用（role/index/name/mime/size），**不存路径、不存 URL**（URL 由服务端生成）。

### `vault_templates` / `vault_template_blocks` / `vault_blocks`

模板表存 `code/category/name/description/tags/version/visibility/ai_prompt/enabled/sort_order`；
`vault_template_blocks` 绑定「模板 → 积木」；`vault_blocks` 是积木数据契约表。

### `vault_files`（一个条目的若干文件）

`item_id` / `role` / `name` / `mime` / `size` / `sha256` / `storage_path` / `width` / `height`。
`mime` 是**服务端嗅探魔数**的结果，不信客户端 `Content-Type`。
**一个 role 可有多行**，按 `id` 升序即展示顺序。

### `vault_collections`（集合 = 树）

`parent_id` / `name`（同级唯一）/ `description` / `cover` / `doc_md` / `depth` / `sort_order` / `item_count`。
层级不设业务上限（`depth` 由服务层从父节点推导，安全上限 32 层防成环）；
有子集合或有条目时拒删。

---

## 4. 接口（前缀 `/api/vault/v1`）

🔴 **全部端点都要求登录，没有匿名读取。**

### 读平面

| 方法 | 路径 | 用途 |
| --- | --- | --- |
| GET | `/templates` | **AI 选类别的第一步**：模板列表（含绑定积木的 field_schema / file_slots） |
| GET | `/blocks` | 积木列表（数据契约） |
| GET | `/taxonomy` | role 契约（由积木 file_slots 聚合）+ 写入流程 + limits |
| GET | `/catalog` | 库概览：统计、模板计数、集合树（读预聚合快照） |
| GET | `/manifest` | 整库轻量索引（每条的 publicId/templateId/title/summary/tags/roles），一次拉全量 |
| GET | `/search` | `q` `templateId` `collection` `tags` `visibility` `sort` `mine` `page` `pageSize` |
| GET | `/items/:publicId` | 条目详情（含 files 列表与 blocks 列表） |
| GET | `/items/:publicId/files/:role` | 流式下发文件（`?i=` 取同 role 的第 N 张） |
| GET | `/ingest-guide` | 入库规范原文（Markdown） |
| GET | `/me` | 当前账号（uid / username / email / avatar / displayName / appId） |
| GET | `/permissions` | 当前会话角色与权限码快照（`roles[]` / `permissions[]` / `entitlement`） |
| GET | `/avatar` | 当前头像（vault 覆盖值优先） |

#### `/search` 的两个易错点

**① `collection` 可以一次给多个 id**（逗号分隔，最多 200 个）：

```
GET /search?collection=1,2,3          # 父集合 1 及其子集合 2、3 下的条目
GET /search?collection=none           # 只要「未归类」的条目
GET /search?collection=7              # 只要 7 这一层（不含它的子集合）
```

集合是树，条目的 `collection_id` **精确指向它所在的那一层**。所以「看某个父分类下的全部内容」必须把整棵子树的 id 都传进来 —— 只传父 id 会漏掉子集合里的每一条。`GET /catalog` 的 `collections` 就是这棵树，先取它再展开。

**② 分页总数在 `pagination` 里，不在 `data` 里**：

```jsonc
{ "code": 200, "message": "获取成功",
  "data": [ /* 行数组 */ ],
  "pagination": { "total": 37, "page": 1, "pageSize": 24, "totalPages": 2 } }
```

`data` 恒为**行数组**（不是 `{items:[...]}`）。只读 `data` 会拿到数据却永远算不出总数。

### 写平面

| 方法 | 路径 | 用途 |
| --- | --- | --- |
| POST | `/items` | **一次提交**：`templateCode` + `title` + `blocks:[{blockCode, other, files}]` |
| PATCH | `/items/:publicId` | 改元数据 + 积木位局部更新 |
| POST | `/items/:publicId/files` | multipart 上传，`role` 必填；**同 role 追加** |
| DELETE | `/items/:publicId/files/:role` | 删单个文件（`?i=` 指定第 N 张） |
| POST | `/items/:publicId/publish` | 置 `visibility: public`（跨用户可读） |
| DELETE | `/items/:publicId` | 软删 + 清盘 |
| GET/POST/PATCH/DELETE | `/collections[/:id]` | 集合树（写操作需 `vault:collection:write`） |
| GET/POST/PATCH/DELETE | `/templates[/:code]` | 模板管理（需 `vault_admin`） |
| GET/POST/PATCH/DELETE | `/blocks[/:code]` | 积木管理（需 `vault_admin`） |

### 为什么写入是一次提交

`POST /items` 把条目 + 各积木位在**同一个 DB 事务**里落库：任一积木的 `other` 校验失败
→ 整单回滚（不会出现「模板存了积木没存」）。
文件走独立的 `/files` 接口上传，再把引用放进积木位的 `files`。

---

## 5. AI 应该怎么用这个库

### 读（我要找素材）

```
1. GET /templates        → 看有哪些模板（每个模板 = 一个类别）
2. GET /catalog          → 看库里有什么：模板计数、集合树长什么样
3. GET /search?q=...     → 带条件检索
   GET /manifest         → 或者一次拉全量索引，自己在本地筛
4. GET /items/:id        → 命中后读详情，看 summary、blocks 与 files 清单
5. GET /items/:id/files/:role  → 按 role 取文件
```

### 写（我要入库）

```
1. GET /templates + GET /taxonomy   → 选模板、读 role 契约与字段契约
2. 按模板绑定的积木填 blocks（other 严格按 field_schema）
3. POST /items  {templateCode, title, summary, collectionId, tags, blocks} → 拿 publicId
4. POST /items/:id/files?role=xxx  逐个上传文件（或把文件引用写进 blocks[].files）
5. 需要跨用户可见时 POST /items/:id/publish
```

**`summary` 写不好等于没入库** —— 它是别的 AI 决定「要不要打开这条」的唯一依据。
写法：一句话说清「是什么 + 什么风格/技术栈 + 适合用来做什么」。

---

## 6. 认证与权限

### 两种凭据，别混

| 凭据 | 谁用 | 说明 |
| --- | --- | --- |
| `sid_vault` Cookie | 浏览器里的前端 | 登录后由 SSO 换签写入，只在 `/vault/*` 与 `/api/vault/*` 有效 |
| 个人 API Token（`Authorization: Bearer`） | 外部 AI / 脚本 | 在管理后台创建；**不需要换签**，直接可读写 |

- 每个应用**用自己的 cookie**（`sid_vault` ≠ `sid_admin`），会话物理隔离。
- 个人 Token 的 `appId` 被钉在 `admin`，那是**权限命名空间**，不是受众 ——
  框架层对 `api_token` 有专门例外，不会因此判 401。

### 权限判据分两层

- 🔴 **数据面读**：按 `visibility` + IAM 会员角色分层（`public` 所有登录用户可读、
  `vip_only` 需 `vault_vip`、`admin_only` 需 `vault_admin`）。不按 owner 过滤。
- 🔴 **数据面写**：需持有 `vault:item:write` 权限码（或管理员）；且创作者只能改**自己创建**的条目。
  数据面路由不挂权限码 —— 挂了会让 AI Token 通道整体 403，判据在 service 层 `canWrite`。
- 🔴 **数据面删**：需持有 `vault:item:delete` 权限码（或管理员）且是创建者本人；判据在 service 层 `canDelete`（`loadDeletable`）。
- 🔴 **管理面**（模板/积木/集合/配置写）：`vault:template:write` / `vault:collection:write` /
  `vault:admin:config` 权限码，路由 + service 双重复核。

### `GET /me` 的形状

```jsonc
{ "uid": 1, "username": "管理员", "email": "…", "avatar": "",
  "displayName": "藏宝阁昵称（可空）", "appId": "vault" }
```

- `GET /me` **只答「这是谁」**：不下发角色、会员等级或权限码。
- 「能做什么」由 `GET /permissions` 单独下发：
  `{ roles: [...], permissions: [...], entitlement: { ... } }`（扁平具体码表，前端按码匹配）。
- **会员等级是藏宝阁自己的角色**（`roles.app_id = 'vault'`），由
  `src/app/vault/permission/roles.js` 声明，三档：
  `vault_member` 普通会员(10) / `vault_vip` 高级会员(50) / `vault_admin` 藏宝阁管理员(80)。
- 普通会员 / 高级会员默认**只读**（持 `vault:item:read` / `vault:template:read`）；
  写码由管理员对「创作者」单独授权；`vault_admin` 持有全部权限码。
- 🔴 **不要用平台全局角色（`app_id='GLOBAL'`，如 `user_normal` / `*_vip`）当会员等级。**

---

## 7. 存储

```
storage/vault/u/<ownerId>/<publicId>/<role>-<sha256 前 8 位>.<ext>
```

- 单文件 ≤ 100MB；MIME 白名单由该 role 的积木槽位 `mimes` 声明，服务端嗅探魔数
- 删条目时整目录清理
- **不做 `public/` 静态副本**：public 只是可见性标记，文件一律走 API 流

---

## 8. 前端形态

- 独立 Vite 项目，端口 **5178**，产物挂到 `/vault/`，与后端同源
- 登录：oauth21 SSO 换签（`sid_vault`），不复用后台会话
- 主题：`skinsuite`（珍珠玻璃风格），多主题 / 多设备版式，业务只在容器里
- 页面：库浏览 `/` / 条目详情 `/item/:publicId` / 上传新建 `/new` / 集合管理 `/collections` /
  模板管理 `/templates` / 我的 `/me`
- 库浏览页的分类导航分两层：**左栏只列一级集合**，选中后由结果区顶部的
  **tab 条**承接它的子集合（点「全部」回到该层本身）

---

## 9. 明确不做的事（别建议）

| 不做 | 原因 |
| --- | --- |
| 匿名读取 | 系统级 `requireLogin` 先于路由闸门执行，想开匿名得改系统级再给每个端点补闸，漏一个就是裸奔 |
| `public/` 静态副本 | SPA 通配路由把 `/vault/*` 整段占了，副本永远 404；且它是第二份真相 |
| `vault_tokens` 表 | 框架的 Bearer 认证器是**单槽注册**，再注册会顶掉个人 Token 通道 |
| 固定 kind 闭集 / 固定 role 闭集 | 类别由模板承载；role 由积木 `file_slots` 声明 |
| 一个 role 只能存一个文件 | 同 role 可多张，第一张是主图 |

---

## 10. 最容易踩的五个坑

1. **`publicId` 是 12 位 base64url**，不是 ULID。照抄别处文档的 ULID 示例会 404。
2. **没有 `kind`**。类别由 `templateCode` 决定 —— 换类别就是换模板，不是改字段。
3. **`public` 不等于免登录**。没带凭据照样 401。
4. **积木 `other` 严格按 `field_schema`**：未知键 / 类型错 / 必填缺失当场 400 并整单回滚。
5. **role 用 `/taxonomy` 现取**，不要手抄本文档 —— role 由积木 `file_slots` 定义，会随积木变化。

---

## 11. 一分钟速览

> 藏宝阁是一个**服务商运营、AI 优先**的素材库。
> 每条资源 = 选一个模板（类别）+ 一个 `collection`（树）+ 若干 `tags`（开放）+ 若干积木数据。
> 文件按 `role` 挂（role 由积木声明，同 role 可多张，首张为主图）。
> 所有接口都要登录，浏览器用 `sid_vault`，外部 AI 用个人 Bearer Token。
> AI 的用法：`/templates` 选类别 → `/taxonomy` 读 role 契约 → `/catalog` 或 `/manifest` 摸底 →
> `/search` 检索 → `/items/:id` 读详情 → `/files/:role` 取文件。
> 入库：一次 `POST /items` 带 `templateCode` + `blocks`，再按 role 传文件。

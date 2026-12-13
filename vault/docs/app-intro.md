# 藏宝阁（vault）· 应用说明

> 这份文档是**自包含**的：不引用任何仓库路径、不假设读者看过别的文档。
> 用途：把整段丢给任意一个 AI，让它知道「藏宝阁是什么、里面怎么组织、怎么读写」。
>
> 面向**入库**的规范另有一份（`GET /api/vault/v1/ingest-guide` 返回的原文），
> 那份讲「怎么把一堆杂乱素材整理成条目」，本文讲「这个应用整体是什么」。

---

## 1. 一句话定位

**不是网盘，是「AI 读得懂」的个人资源库。**

把散落各处的设计稿、组件片段、配色皮肤、生成图、3D 模型、提示词、规范文档收进一个库，
每条都带统一元数据；**别的 AI 拿一个 API 就能知道「库里有什么、每样是什么、该怎么用」**。

目标用户只有一个人（库主自己），但**写入方是 AI**：你把杂乱素材连同入库规范丢给任意一个 AI，
它按格式整理后调 API 上传。之后你再让 AI 干活，它先查库，库里有就直接用 ——
省掉「每次都要重新贴一遍参考」这件事。

### 三条设计判据（判断一个改动该不该做的依据）

1. **AI 优先**：每个能力先问「AI 怎么发现它、怎么读懂它」，其次才是人怎么点。
2. **元数据比文件重要**：一张图存对了 `kind / summary / tags / role`，价值是裸文件的十倍；
   存错了，文件再多也搜不到。
3. **规范必须可复制**：入库规范是自包含文档，能整段粘给任意 AI 让它照着干。

---

## 2. 分类：三轴，各管一件事

单靠标签会烂（同义词爆炸），单靠目录太死（一个资源只能进一个格子）。所以拆成三轴：

| 轴 | 性质 | 作用 | 谁维护 |
| --- | --- | --- | --- |
| `kind` 品类 | **闭集**，代码常量 | 决定「这是什么、AI 该怎么用」 | 开发者（改代码，要发版） |
| `collection` 集合 | **可建树**，最多三层 | 决定「我按什么主题归类」 | 库主（页面里建） |
| `tags` 标签 | **开放** | 决定「模糊检索」 | AI / 库主随手打 |

**为什么 kind 必须闭集**：AI 要生成检索条件，必须有稳定枚举可挑。开放品类会让它瞎猜，
最后写进库的 kind 五花八门，等于没分类。

### 2.1 kind 闭集（9 个）

| kind | 中文 | 典型内容 |
| --- | --- | --- |
| `layout` | 整页布局 | 落地页 / 后台页 / 详情页的完整版式 |
| `component` | 组件片段 | 卡片、表格、导航、动效块 |
| `theme` | 配色皮肤 | 色板、暗色方案、渐变集 |
| `image` | 图片素材 | 生成图、参考图、纹理、背景 |
| `model3d` | 3D 资源 | glb/obj/fbx + 贴图 + 六视图 |
| `drama` | 短剧任务 | 剧本、分镜、角色设定、生成参数 |
| `prompt` | 提示词模板 | 可复用的 prompt + 变量位 |
| `spec` | 规范文档 | 设计规范、代码规范、风格指南 |
| `dataset` | 数据集 | 语料、标注、结构化样本 |

**新增 kind 必须发版** —— 它决定校验规则（哪些 role 必填）与前端渲染分支，运行期乱加会渲染不出来。
不同 kind 的「必需 role」不同，具体表由 `GET /api/vault/v1/taxonomy` 现算下发，**不要手抄**。

### 2.2 file role 闭集（22 个）

| 分组 | role |
| --- | --- |
| 视觉 | `cover` `preview` `thumb` |
| 代码 | `source` `bundle` |
| 3D | `model` `texture` `turnaround-front` `turnaround-back` `turnaround-left` `turnaround-right` `turnaround-top` `turnaround-bottom` |
| 短剧 | `script` `storyboard` `video` `audio` `subtitle` |
| 文档 | `doc` `data` |
| 其他 | `original` `attachment` |

🔴 **唯一索引 `(item_id, role)`：一个 role 至多一个文件。**
这是 AI 取文件的稳定性前提 —— 它永远不用问「该取哪一张」。同一 role 再传就是覆盖。

---

## 3. 数据模型（3 张表）

### `vault_items`（条目 = 一条资源）

| 列 | 说明 |
| --- | --- |
| `public_id` | **对外唯一标识，12 位 base64url**（不是 ULID、不是 UUID）。所有接口都用它寻址 |
| `owner_id` | 归属用户主键（内部用，不对外） |
| `kind` | 闭集，**创建后不可改** |
| `title` | 标题 |
| `summary` | 一句话介绍 —— **AI 主要靠它判断要不要用，写好它比传大图重要** |
| `collection_id` | 所属集合，可空（= 未归类） |
| `tags` | `string[]`，开放 |
| `meta` | kind 专属字段的 JSON 袋（如 `vars` / `tokens` / `turnaround` / `episodes`） |
| `visibility` | `private`（默认）/ `public` |
| `status` | `draft`（默认）/ `ready` / `archived` |
| `fileCount` / `totalBytes` | 冗余计数，列表页直接用，不必再数 |

### `vault_files`（一个条目的若干文件）

`role` / `name` / `mime` / `size` / `sha256` / `storage_path` / `width` / `height`。
`mime` 是**服务端嗅探魔数**的结果，不信客户端 `Content-Type`。

### `vault_collections`（集合 = 树）

`parent_id` / `name`（同级唯一）/ `description` / `depth`（0/1/2，**最多三层**）/ `sort_order` / `item_count`。
有子集合或有条目时拒删。

---

## 4. 接口（前缀 `/api/vault/v1`）

🔴 **全部端点都要求登录，没有匿名读取。** `visibility: 'public'` 的语义是
**跨用户可读（仍需认证）**，不是**无需认证**。

### 读平面

| 方法 | 路径 | 用途 |
| --- | --- | --- |
| GET | `/taxonomy` | **AI 的第一步**：kind / role 闭集 + 各 kind 的必需 role + vars 契约 |
| GET | `/catalog` | 分类树 + 各 kind 计数 —— 回答「库里有什么」 |
| GET | `/manifest` | 整库轻量索引（每条的 publicId/kind/title/summary/tags/roles），一次拉全量 |
| GET | `/search` | `q` `kind` `collection` `tags` `visibility` `status` `page` `pageSize` |
| GET | `/items/:publicId` | 条目详情（含 files 列表） |
| GET | `/items/:publicId/files/:role` | 流式下发文件 |
| GET | `/ingest-guide` | 入库规范原文（Markdown） |
| GET | `/me` | 当前账号（顶栏展示用；含会员等级） |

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
| POST | `/items` | 建元数据，返回 `publicId` |
| PATCH | `/items/:publicId` | 改元数据（`kind` 不可改） |
| POST | `/items/:publicId/files` | multipart 上传，`role` 必填；同 role 覆盖 |
| DELETE | `/items/:publicId/files/:role` | 删单个文件 |
| POST | `/items/:publicId/publish` | 置 `visibility: public` + `status: ready` |
| DELETE | `/items/:publicId` | 软删（`status: archived`）+ 清盘 |
| GET/POST/PATCH/DELETE | `/collections[/:id]` | 建树、改名、挪动、删 |

### 为什么写入是两阶段

先 `POST /items` 落元数据拿 `publicId`，再逐个传文件。
文件可能大、可能断；元数据先落库就能**立刻校验 kind 与 role 是否匹配**，传失败可续传。

---

## 5. AI 应该怎么用这个库

### 读（我要找素材）

```
1. GET /taxonomy        → 拿到闭集，知道自己能问什么（别猜 kind 名）
2. GET /catalog         → 看库里有什么：各 kind 多少条、集合树长什么样
3. GET /search?q=...    → 带条件检索（q 走 title+summary+tags+meta 的全文）
   GET /manifest        → 或者一次拉全量索引，自己在本地筛
4. GET /items/:id       → 命中后读详情，看 summary 与 files 清单
5. GET /items/:id/files/:role  → 按 role 取文件（role 唯一，不用挑）
```

### 写（我要入库）

```
1. GET /taxonomy + GET /ingest-guide   → 读规范和闭集
2. 判定 kind（这是什么）→ 查该 kind 的必需 role
3. POST /items  {kind, title, summary, collectionId, tags, meta}  → 拿 publicId
4. POST /items/:id/files?role=xxx  逐个上传（补齐必需 role）
5. 需要跨用户可见时 POST /items/:id/publish
```

**`summary` 写不好等于没入库** —— 它是别的 AI 决定「要不要打开这条」的唯一依据。
写法：一句话说清「是什么 + 什么风格/技术栈 + 适合用来做什么」。

---

## 6. 认证：两种凭据，别混

| 凭据 | 谁用 | 说明 |
| --- | --- | --- |
| `sid_vault` Cookie | 浏览器里的前端 | 登录后由 SSO 写入，只在 `/vault/*` 与 `/api/vault/*` 有效 |
| 个人 API Token（`Authorization: Bearer`） | 外部 AI / 脚本 | 在管理后台创建；**不需要换签**，直接可读写 |

- 每个应用**用自己的 cookie**（`sid_vault` ≠ `sid_admin`），会话物理隔离。
  用 vault 的 cookie 读不到 `/api/admin/*`，反之亦然。
- 个人 Token 的 `appId` 被钉在 `admin`，那是**权限命名空间**，不是受众 ——
  框架层对 `api_token` 有专门例外，不会因此判 401。
- 权限判据分两层（数据面 owner / 管理面权限码），互不替代：
  - 🔴 **数据面**（条目/文件/搜索，AI 与 Token 主通道）判据只有一条：`item.owner_id === 当前用户`。个人 Token 的 `appId` 钉在 `admin`（权限命名空间），取不到 `vault:*`，所以**数据面路由不挂权限码**——挂了会让 AI 通道整体 403。
  - 🔴 **管理面**（模板/积木写操作）按 notice 范式用 `permission/index.js` 声明 `vault:*` 权限码，自动注册到 `GET /admin/iam/v1/actions/dictionary`。Token 取不到而 403 是期望行为。

### `GET /me` 的形状

```jsonc
{ "id": 1, "uid": 1, "username": "管理员", "email": "…", "avatar": "",
  "appId": "vault",
  "appRoles": [ { "code": "vault_admin", "name": "藏宝阁管理员", "rankLevel": 80 } ],
  "memberLevel": { "code": "vault_admin", "name": "藏宝阁管理员", "rankLevel": 80 } }
```

- **会员等级是藏宝阁自己的角色**（`roles.app_id = 'vault'`），由
  `src/app/vault/permission/roles.js` 声明，三档：
  `vault_member` 普通会员(10) / `vault_vip` 高级会员(50) / `vault_admin` 藏宝阁管理员(80)。
  新用户获得本应用授权时自动授予 `vault_member`（`config.js` 的 `default_role`）。
- 🔴 **不要用平台全局角色（`app_id='GLOBAL'`，如 `user_normal` / `*_vip`）当会员等级。**
  那是跨所有应用共享的平台身份，拿它当某个应用的等级等于把「这个库的会员」错说成
  「这个平台的会员」——发放口径、有效期、归属全都不一样，还会让 A 应用的等级在 B 应用里显示。
- 它也不是 `users` 表的一列。`users.rank_level` 是「人员职级」（能管多高的人），与会员等级无关。
- `appRoles` 按 `rank_level` 倒序，`memberLevel` 恒等于第一个（没有任何本应用角色时为 `null`）。
- 角色的 `policy.Statement` 是**空数组**：会员等级只给身份标签，不授予任何权限码。
  藏宝阁本来就没有 `vault:*` 权限码，判据只有 `item.owner_id === 当前用户`。
- 🔴 这两个字段**只用于展示**。判据永远走「归属」，别拿会员等级去放行任何读写。

---

## 7. 存储

```
storage/vault/u/<ownerId>/<publicId>/<role>-<sha256 前 8 位>.<ext>
```

- 单文件 ≤ 100MB；MIME 白名单按 role 分组，服务端嗅探魔数
- 删条目时整目录清理
- **不做 `public/` 静态副本**：public 只是可见性标记，文件一律走 API 流

---

## 8. 前端形态

- 独立 Vite 项目，产物挂到 `/vault/`，与后端同源
- 登录：iframe 嵌统一认证服务 `oauth21` 的 `/mini-login?appName=vault`，
  拿到票据后 `POST /api/auth/v1/bind-session` 换出 `sid_vault`
- 主题：`skinsuite`（珍珠玻璃风格），多主题 / 多设备版式，业务只在容器里
- 页面：库浏览 / 条目详情 / 上传新建 / 集合管理 / 登录
- 库浏览页的分类导航分两层：**左栏只列一级集合**，选中后由结果区顶部的
  **tab 条**承接它的子集合（点「全部」回到该层本身）。所以改集合层级不用改侧栏，
  tab 条是 `pathTo()` 按「根 → 当前选中」逐级展开算出来的

---

## 9. 明确不做的事（别建议）

| 不做 | 原因 |
| --- | --- |
| 匿名读取 | 系统级 `requireLogin` 先于路由闸门执行，想开匿名得改系统级再给每个端点补闸，漏一个就是裸奔 |
| `public/` 静态副本 | SPA 通配路由把 `/vault/*` 整段占了，副本永远 404；且它是第二份真相 |
| `vault_tokens` 表 | 框架的 Bearer 认证器是**单槽注册**，再注册会顶掉个人 Token 通道 |
| 运行期新增 kind | kind 决定校验规则与前端渲染分支 |
| 一个 role 存多个文件 | 破坏「AI 永远不用挑文件」的稳定性承诺 |

---

## 10. 最容易踩的五个坑

1. **`publicId` 是 12 位 base64url**，不是 ULID。照抄别处文档的 ULID 示例会 404。
2. **`kind` 建了不能改**。改品类 = 删了重建。
3. **`public` 不等于免登录**。没带凭据照样 401。
4. **同 role 再传是覆盖，不是追加**。想存两个版本用两个 role，或开新条目。
5. **`taxonomy` 的必需 role 表要现取**，不要手抄本文档 —— 闭集随发版变化。

---

## 11. 一分钟速览

> 藏宝阁是一个**单用户、AI 优先**的个人资源库。
> 每条资源 = 一个 `kind`（9 选 1，闭集）+ 一个 `collection`（树，最多三层）+ 若干 `tags`（开放）。
> 文件按 `role` 挂（22 个闭集，一个 role 一个文件）。
> 所有接口都要登录，浏览器用 `sid_vault`，外部 AI 用个人 Bearer Token。
> AI 的用法：`/taxonomy` 摸清闭集 → `/catalog` 或 `/manifest` 摸底 → `/search` 检索 →
> `/items/:id` 读详情 → `/files/:role` 取文件。
> 入库：先建元数据拿 `publicId`，再按 role 传文件。

# 藏宝阁（vault）需求文档

> 📐 需求确认阶段的产物。**字段名与接口以 `architecture.md` 为准**，本文只定「要什么」。
>
> ⚠️ 本文 §4.1 / §4.2 里的列名是设计初稿（`slug` / `description` / `tech` / `vars` / `source`、
> `filename` / `bytes` / `storage_key`），**实现时没有采用**：最终列名见 `architecture.md` §2
> （条目表无 `slug`，长文放 `meta`；文件表是 `name` / `size` / `storage_path`）。
> 读本文时以「语义」为准，别照抄列名。
>
> 定位一句话：**不是网盘，是「AI 读得懂」的个人资源库**。
> 存进去的东西，别的 AI 拿到一个 API 就能知道「有什么、是什么、怎么用」。

## 1. 产品定位

- **一句话**：把散落各处的设计资源、代码模板、AI 生成素材收进一个库，用统一元数据描述，
  让其他 AI 通过 API 检索、读取、写入。
- **目标用户**：只有你自己（个人库），但**写入方是 AI**（你把杂乱素材 + 本规范丢给任意 AI，
  它按格式整理后调 API 上传）。
- **核心价值**：省掉「每次让 AI 干活都要重新贴一遍参考」这件事。AI 先查库，库里有就直接用。

### 三条设计判据

1. **AI 优先**：每个能力先问「AI 怎么发现它、怎么读懂它」，其次才是人怎么点。
2. **元数据比文件重要**：一张图存对了 `kind / summary / tags / role`，价值是裸文件的十倍；
   存错了，文件再多也搜不到。
3. **规范必须可复制**：入库规范是一份**自包含**文档（不引用仓库路径、不依赖上下文），
   能整段粘给任意 AI 让它照着干。

## 2. 分类体系（核心）

用户明确要求「主要是做好分类」。单靠标签会烂（同义词爆炸），单靠目录太死（一个资源只能进一个格子）。
采用**三轴**：

| 轴 | 性质 | 作用 | 谁维护 |
| --- | --- | --- | --- |
| `kind` 品类 | **闭集**，代码声明 | 决定「这是什么、AI 该怎么用」 | 开发者（改代码） |
| `collection` 集合 | 可建树 | 决定「我按什么主题归类」 | 用户（页面里建） |
| `tags` 标签 | 开放 | 决定「模糊检索」 | AI / 用户随手打 |

**为什么 kind 必须是闭集**：AI 要生成检索条件，必须有稳定枚举可挑；开放品类会让它瞎猜，
最后写进库的 kind 五花八门，等于没分类。

### 2.1 kind 枚举（初版 9 个）

| kind | 中文 | 典型内容 | 必需文件 role | 专属字段 |
| --- | --- | --- | --- | --- |
| `layout` | 整页布局 | 落地页 / 后台页 / 详情页的完整版式 | `preview` + `source` | `tech[]` `vars` |
| `component` | 组件片段 | 卡片、表格、导航、动效块 | `preview` + `source` | `tech[]` `vars` |
| `theme` | 配色皮肤 | 色板、暗色方案、渐变集 | `preview` | `tokens` |
| `image` | 图片素材 | 生成图、参考图、纹理、背景 | `original` | `width` `height` `style[]` |
| `model3d` | 3D 资源 | glb/obj/fbx + 贴图 + 六视图 | `model` | `turnaround{}` `polygons` |
| `drama` | 短剧任务 | 剧本、分镜、角色设定、生成参数 | `script` 或 `storyboard` | `episodes[]` `status` |
| `prompt` | 提示词模板 | 可复用的 prompt + 变量位 | —（纯文本） | `vars` `model` |
| `spec` | 规范文档 | 设计规范、代码规范、风格指南 | `doc` | `appliesTo[]` |
| `dataset` | 数据集 | 语料、标注、结构化样本 | `data` | `rows` `schema` |

> kind 是**代码里的常量表**，不是数据库里的可编辑字典 —— 新增品类要发版。
> 理由：kind 决定校验规则（哪些 role 必填）与前端渲染分支，运行期乱加会渲染不出来。

### 2.2 file role 枚举（闭集）

| 分组 | role | 说明 |
| --- | --- | --- |
| 视觉 | `cover` | 封面（列表卡片用，1:1 或 4:3） |
| | `preview` | 效果图 / 截图（详情页大图） |
| | `thumb` | 缩略图（可自动生成，缺省用 cover） |
| 代码 | `source` | 源码（单文件或 zip） |
| | `bundle` | 构建产物（可直接跑的 demo） |
| 3D | `model` | 主模型文件（glb 优先） |
| | `texture` | 贴图 |
| | `turnaround-front` / `-back` / `-left` / `-right` / `-top` / `-bottom` | 六视图（三视图是其子集） |
| 短剧 | `script` | 剧本 |
| | `storyboard` | 分镜图 |
| | `video` / `audio` / `subtitle` | 成片与音轨 |
| 文档 | `doc` | 规范正文（md/pdf） |
| | `data` | 结构化数据（json/csv） |
| 其他 | `original` | 原始文件（图片的未压缩版） |
| | `attachment` | 附件 |

一个 item 同一 role 默认只允许一个文件（`turnaround-*` 各算一个 role）；
需要多张预览时用 `preview-1`、`preview-2`？—— **不做**，多图请放进 `description` 引用或建子资源。
保持「role → 至多一个文件」让 AI 取文件时永远不用问「取哪一张」。

### 2.3 vars —— 模板参数声明

用户说「到时候会由 AI 生成特定的模板」，所以模板必须自带**参数契约**，AI 读了知道怎么填。

```json
{
  "title":   { "type": "string", "label": "主标题", "default": "产品名", "maxLength": 40 },
  "accent":  { "type": "color",  "label": "主色",   "default": "#2563eb" },
  "density": { "type": "enum",   "label": "密度",   "values": ["compact", "comfortable"], "default": "comfortable" },
  "items":   { "type": "array",  "label": "卡片列表", "item": "object",
               "fields": { "icon": "string", "title": "string", "desc": "string" } }
}
```

`type` 只允许 `string | number | boolean | color | enum | array | object`。
存 JSON 列，API 原样返回，前端只做「表单渲染」不做「语义解释」。

## 3. 页面规划

| 路由 | 页面 | 用途 |
| --- | --- | --- |
| `/` | 首页 | 品类宫格（带计数）+ 最近更新 + 库统计 |
| `/k/:kind` | 品类列表 | 卡片流；筛选：tags / tech / collection / 可见性 |
| `/item/:publicId` | 资源详情 | 预览大图、代码查看、3D 查看器、文件清单与下载 |
| `/collections` | 集合树 | 建/改/移动集合，集合内资源计数 |
| `/upload` | 手动上传 | 拖拽文件 + 元数据表单（kind 驱动字段） |
| `/me` | 我的 | 主题设置、令牌管理入口（跳 admin 的账号与安全） |

设备：`standard`（桌面）+ `mobile`（手机）两套版式，走主题框架。

## 4. 数据模型

### 4.1 `vault_items`

| 字段 | 类型 | 约束 | 说明 |
| --- | --- | --- | --- |
| `id` | BIGINT | PK | 自增，仅内部用 |
| `public_id` | CHAR(26) | unique | ULID，对外唯一标识（不暴露自增 id） |
| `kind` | VARCHAR(32) | NOT NULL, index | 闭集，见 §2.1 |
| `slug` | VARCHAR(120) | 同 kind 内唯一 | 人类可读 URL 段 |
| `title` | VARCHAR(200) | NOT NULL | |
| `summary` | VARCHAR(300) | NOT NULL | **一句话说清「这是什么」**，AI 检索主要靠它 |
| `description` | TEXT | | Markdown 长文（用法、注意事项） |
| `tech` | JSON | | `["vue3","tailwind"]`，代码类资源用 |
| `tags` | JSON | | 开放标签 `["赛博朋克","暗色"]` |
| `vars` | JSON | | 参数声明，见 §2.3 |
| `meta` | JSON | | kind 专属扩展（`tokens` / `turnaround` / `episodes` / `polygons`…） |
| `source` | JSON | | `{ type, url, author, license }` |
| `visibility` | ENUM | 默认 `private` | `private` / `public`（public = 跨用户可读，**仍需登录**，不生成静态副本） |
| `status` | ENUM | 默认 `draft` | `draft` / `published` / `archived` |
| `collection_id` | BIGINT | NULL | |
| `owner_id` | BIGINT | NOT NULL | |
| `created_at` / `updated_at` | DATETIME | | |

### 4.2 `vault_files`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | BIGINT PK | |
| `public_id` | CHAR(26) unique | |
| `item_id` | BIGINT | index |
| `role` | VARCHAR(32) | 闭集，见 §2.2 |
| `filename` | VARCHAR(200) | 原始文件名（展示用） |
| `mime` | VARCHAR(120) | 服务端嗅探，不信客户端 |
| `bytes` | BIGINT | |
| `sha256` | CHAR(64) | 去重 + 完整性校验 |
| `width` / `height` | INT NULL | 图片 / 视频 |
| `duration_ms` | INT NULL | 视频 / 音频 |
| `storage_key` | VARCHAR(500) | 相对 `storage/vault/` 的路径 |
| `created_at` | DATETIME | |

### 4.3 `vault_collections`

`id` / `public_id` / `parent_id` / `name` / `slug` / `description` / `sort` / `owner_id` / `created_at`
—— 树形，最多 3 层（超过就是在用目录代替标签）。

### 4.4 短剧任务

**确认结论：只存记录，不做状态机。** 短剧走 `vault_items` + `kind='drama'` + `meta`，
剧本 / 分镜 / 角色设定 / 生成参数 / 成片全部用 file role 表达：

```json
{
  "episodes": [
    { "no": 1, "title": "第一话", "shots": 24, "durationMs": 95000 }
  ],
  "characters": [
    { "name": "主角", "ref": "<另一个 image 资源的 publicId>" }
  ],
  "genParams": { "model": "...", "seed": 12345, "style": "anime" }
}
```

不建 `vault_drama_tasks` 表。理由：任务执行在外部 AI 那边，平台只需要「存得住、搜得到、
拿得走」；一旦引入状态机就要处理回调鉴权、超时、重试、幂等，成本远高于收益。

### 4.5 `vault_tokens`（只读库令牌）

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | BIGINT PK | |
| `public_id` | CHAR(26) unique | |
| `token_hash` | CHAR(64) unique | sha256，**不存明文** |
| `token_prefix` | VARCHAR(12) | 明文前 8 位，供页面识别「这是哪个令牌」 |
| `name` | VARCHAR(100) | 备注（给谁用） |
| `scopes` | JSON | `["read"]`（初版只有 read / write 两种） |
| `expires_at` | DATETIME NULL | null = 不过期 |
| `last_used_at` | DATETIME NULL | |
| `revoked_at` | DATETIME NULL | |
| `owner_id` | BIGINT | 签发者 |
| `created_at` | DATETIME | |

**与个人 API Token 的分工**：

| | 个人 API Token（已有） | 只读库令牌（新增） |
| --- | --- | --- |
| 存在哪 | `user_api_tokens` | `vault_tokens` |
| 权限 | 同账号全权 | 只能读，且只能读 `visibility=public` 或自己名下的 |
| 用途 | 自己的 AI 干活（读+写） | 把库分享给别人的 AI 查资料 |
| 吊销 | 账号与安全页 | 藏宝阁「我的」页 |

只读令牌**不能写、不能删、不能改可见性**，即使库里有 public 资源也只能读。
这样「分享出去」这件事才有边界。

## 4.6 文件存储与上传（≤100MB）

- 落盘：`storage/vault/u/<ownerId>/<itemPublicId>/<role>-<sha256 前 8 位>.<ext>`
  用 sha256 前 8 位进文件名，同一资源重复上传同一文件不会堆积。
- 单文件上限 **100MB**（`@fastify/multipart` 的 `limits.fileSize`），
  超限返回 413 并提示「请压缩后再传，3D 模型优先 glb」。
- 允许的 MIME 白名单按 role 分组（见 §2.2）：`model` 只收 glb/gltf/obj/fbx/zip，
  `image` 类只收 png/jpeg/webp/svg/gif，`video` 只收 mp4/webm。
  **服务端嗅探魔数，不信客户端 Content-Type**（沿用 notice 图片服务的做法）。
- ~~`visibility=public` 的资源额外落一份到 `public/vault/<itemPublicId>/`，静态直出~~
  **已否决**：`web-apps.js` 的 `/:prefix/*` 把 `/vault/*` 整段占给 SPA，根静态 `/*`
  优先级更低 ⇒ 副本永远 404；且副本是第二份真相（删条目要清两处）。现在 `public`
  只是**跨用户可读**标记，文件一律走 API 流，不落副本。
- `visibility=private`（默认）只有 owner 能读；`public` 则任意登录用户可读。
  **未登录一律 401**（含 public）—— 系统级 `requireLogin` 先于路由级执行，开匿名做不到。

## 5. API 接口

统一前缀 `/api/vault`，分「读平面」与「写平面」。**读平面是 AI 的主入口**。

### 5.1 读平面

| 方法 | 路径 | 用途 |
| --- | --- | --- |
| GET | `/v1/taxonomy` | **权威枚举**：kind / role / tech 白名单 / 标签 top N。AI 冷启动先读这个 |
| GET | `/v1/catalog` | 「库里都存了什么」：按 kind 分组计数 + 最近更新 + 集合树 |
| GET | `/v1/search` | `q` / `kind` / `tags` / `tech` / `collection` / `visibility` / `status` / `sort` / `limit` / `cursor` |
| GET | `/v1/items/:publicId` | 详情：全量元数据 + files 列表（含每条的下载 URL） |
| GET | `/v1/items/:publicId/files/:role` | 取文件流（鉴权；public 资源给 302 到静态地址） |
| GET | `/v1/manifest` | 全库轻量清单（id/kind/title/summary/tags/roles），给 AI 一次性摸底 |

### 5.2 写平面

| 方法 | 路径 | 用途 |
| --- | --- | --- |
| POST | `/v1/items` | 建资源（只传元数据）→ 返回 `publicId` |
| PATCH | `/v1/items/:publicId` | 改元数据 |
| POST | `/v1/items/:publicId/files` | multipart 上传单个文件（`role` + `file`） |
| DELETE | `/v1/items/:publicId/files/:filePublicId` | 删文件 |
| POST | `/v1/items/:publicId/publish` | draft → published |
| POST | `/v1/import` | **zip 一次导入**：`manifest.json` + `files/`，批量建资源 |
| DELETE | `/v1/items/:publicId` | 删资源（连带文件） |

### 5.3 为什么写是两阶段

先 `POST /items` 拿 `publicId`，再逐个 `POST .../files`。
理由：文件可能很大、可能传一半断掉；元数据先落库就能校验（kind 与 role 是否匹配），
失败可续传，不用整个重来。`/import` 是给「一次上传一堆」准备的糖，内部同样走两步。

## 6. 数据来源

- 全部自建（本地 MySQL + 本地磁盘 `storage/vault/`），无外部 API。
- 图片可自动生成缩略图（现有 notice 图片服务有同类实现可参考）。

## 7. 权限设计

| 权限码 | 含义 |
| --- | --- |
| `vault:item:read` | 读资源（列表 / 详情 / 下载） |
| `vault:item:write` | 建 / 改 / 上传 |
| `vault:item:delete` | 删 |
| `vault:collection:manage` | 管集合 |
| `vault:admin` | 管理全部（含别人的资源） |

- 人类：oauth21 SSO → `bind-session` → cookie `sid_vault`。
- AI：`Authorization: Bearer <API Token>`，走现有 `UserApiToken` 通道，权限同该用户。

## 8. 技术约束（来自本仓规范）

| 项 | 取值 |
| --- | --- |
| 后端 | Fastify + Sequelize，`src/app/vault/` + `src/api/vault/`（`system.json` prefix `/api/vault`） |
| 前端 | 独立项目 `vault/`，Vite 8 + Vue 3.5 + TS 6，端口 **5178**，`strictPort` |
| 登录 | oauth21 iframe `/mini-login` + `bind-session`，`vault.localhost:5178` 与 `oauth.localhost:5174` 同属 `.localhost` 族 |
| 主题 | skinsuite：`包 × 设备 × 页面 × 配色`，参照 `oauth21/src/theme/` |
| 设备识别 | `stable-deviceid`（强制接入，`initDeviceSync` + `setupDeviceSync`） |
| 日志 | `wb-logkit`（后端结构化日志） |
| 架构文件 | `vault/guide/*.kx`（需求确认后创建，`kx-validate` 必须过） |

## 9. 交付物

1. 后端：`src/app/vault/`（model / dao / service / permission）+ `src/api/vault/`（路由）+ 迁移
2. 前端：`vault/`（独立项目，含主题包、SSO 登录、5 个页面）
3. **入库规范 `INGEST.md`**：自包含、可整段复制给任意 AI 的「怎么整理 + 怎么上传」说明书
4. `vault/guide/*.kx`：架构文件
5. 文档：`src/app/vault/docs/`（数据模型 / API / 运维）

## 10. 待确认（见本轮提问）

- 前端形态：独立前端 or 后台子页
- AI 写入鉴权：个人 Token or 专用库令牌
- 短剧：只存记录 or 要状态机
- 单文件上限与上传方式

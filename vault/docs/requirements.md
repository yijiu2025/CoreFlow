# 藏宝阁（vault）需求文档

> 📐 需求确认阶段的产物。**字段名与接口以 `architecture.md` / `api-contract.md` 为准**，本文只定「要什么」。
>
> ⚠️ 本文 §4 的数据模型是**重构后的形态**（模板即类别 + 积木 + 块值表）。
> 初版的 `kind` / `meta` / `status` / `slug` / `vars` 等列**已废弃删除**，
> 实际字段以 `src/models/vault/*.js` 与 `api-contract.md` 为准。
>
> 定位一句话：**不是网盘，是「AI 读得懂」的运营素材库**。
> 存进去的东西，别的 AI 拿到一个 API 就能知道「有什么、是什么、怎么用」。

## 1. 产品定位

- **一句话**：把散落各处的设计资源、代码模板、AI 生成素材收进一个库，用统一元数据描述，
  让其他 AI 通过 API 检索、读取、写入。
- **形态**：服务商运营库（全库归平台，分类树全局唯一，内容按会员等级分层可读）。
- **写入方是 AI**：把杂乱素材 + 入库规范丢给任意 AI，它按格式整理后调 API 上传。
- **核心价值**：省掉「每次让 AI 干活都要重新贴一遍参考」这件事。AI 先查库，库里有就直接用。

### 三条设计判据

1. **AI 优先**：每个能力先问「AI 怎么发现它、怎么读懂它」，其次才是人怎么点。
2. **元数据比文件重要**：一条资源存对了 `模板 / collection / tags / summary`，价值是裸文件的十倍；
   存错了，文件再多也搜不到。
3. **规范必须可复制**：入库规范是一份**自包含**文档（不引用仓库路径、不依赖上下文），
   能整段粘给任意 AI 让它照着干。

## 2. 分类体系（核心）

用户明确要求「主要是做好分类」。单靠标签会烂（同义词爆炸），单靠目录太死（一个资源只能进一个格子）。
采用**三轴**：

| 轴 | 性质 | 作用 | 谁维护 |
| --- | --- | --- | --- |
| 模板（类别） | DB 行，一行一个类别 | 决定「这是什么、长什么样、要填哪些积木」 | 管理员（`/templates` 接口/页面） |
| `collection` 集合 | 可建树 | 决定「我按什么主题归类」 | 管理员（页面里建） |
| `tags` 标签 | 开放 | 决定「模糊检索」 | AI / 创作者随手打 |

**为什么没有 kind 闭集**：类别需要持续增长，写死在代码里意味着每加一个品类都要发版；
改为 DB 模板后，新增品类 = 管理员建一条模板（含绑定的积木与字段契约），AI 从 `/templates` 现读。

### 2.1 模板与积木（类别由模板承载）

- **模板**：`code`（技术代码，唯一）/ `category`（类别文字）/ `name` / `tags` / `version` /
  `visibility`（新建条目默认值）/ `ai_prompt` / `blocks[]`（绑定的积木位与顺序）。
- **积木**：`code` / `name` / `field_schema`（字段契约）/ `file_slots`（文件槽位与 role 声明）/
  `spec_prompt` / `sample_values` / `version` / `protocol`。
- **UI 归前端**：积木的显示组件由前端组件目录提供（按 `code` 索引），不落库、不经 API 下发。
- 不同模板绑定的积木不同 ⇒ 要填的字段、可用的 role 也不同，全部从模板契约现读。

### 2.2 文件 role（由积木声明，非固定闭集）

role 来自积木的 `file_slots[].role`（同时声明 `label` / `mimes` 白名单 / `multiple` / `required`）。
`GET /api/vault/v1/taxonomy` 聚合下发当前可用的 `roles[]`（`key` / `label` / `group` / `allowedMime`）。

- **同一个 role 可以有多张文件**：按上传顺序排列，第一张是主图；取第 N 张用 `?i=N-1`（0 基）。
  （旧版「一个 role 至多一个文件」已废弃。）

### 2.3 字段声明（积木 `field_schema`）

积木的 `other` 字段按 `field_schema` 声明校验：
`{ key, type, label?, hint?, required?, itemType?, values?, searchable? }`，
`type` 支持 `string / text / number / boolean / color / enum / array / object / json / markdown / file`。
未知键、类型不符、必填缺失 → 400，整单回滚。API 原样返回 schema，前端按 type 渲染表单。

## 3. 页面规划

| 路由 | 页面 | 用途 |
| --- | --- | --- |
| `/` | 库浏览 | 集合树导航 + 条目卡片流 + 检索/筛选 + 库概览 |
| `/item/:publicId` | 条目详情 | 积木渲染、文件列表与下载、编辑/删除 |
| `/new` | 上传 / 新建 | 选模板 → 按积木字段填表 → 提交（需 `vault:item:write`） |
| `/collections` | 集合管理 | 建/改/移动集合，集合内条目计数 |
| `/templates` | 模板管理 | 模板 CRUD、可视化编排积木、JSON 导入导出 |
| `/me` | 个人中心 | 账号、头像、主题、设备管理 |

设备：`standard`（桌面）+ `mobile`（手机）两套版式，走主题框架。

## 4. 数据模型

### 4.1 `vault_items`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | BIGINT | PK，自增，仅内部用 |
| `public_id` | VARCHAR(16) | unique，**12 位 base64url**，对外唯一标识 |
| `template_id` | BIGINT | 绑定的模板（类别唯一来源） |
| `creator_id` | BIGINT NULL | 创作者（写入判据按它复核） |
| `owner_id` | BIGINT | 资产归属（平台超管 id） |
| `title` | VARCHAR(200) | 标题 |
| `summary` | TEXT | **一句话说清「这是什么」**，AI 检索主要靠它 |
| `tags` | JSON | 开放标签 `["赛博朋克","暗色"]` |
| `collection_id` | BIGINT NULL | 所属集合 |
| `visibility` | ENUM | `public`（默认）/ `vip_only` / `admin_only` |
| `file_count` / `total_bytes` / `access_count` | 冗余计数 |
| `search_text` | TEXT | `title+summary+tags` + 积木文本字段扁平化，供 LIKE |
| `deleted_at` | DATETIME | 软删（归档语义并入这里，不再有 `status`） |

已删除：`kind` / `meta` / `slot_contents` / `status` / `slug` / `vars`。

### 4.2 `vault_files`

| 字段 | 说明 |
| --- | --- |
| `id` / `item_id` | 条目下的一个文件 |
| `role` | 文件角色（由积木 `file_slots.role` 声明） |
| `name` / `mime` / `size` / `sha256` | 名称、服务端嗅探的 MIME、大小、内容哈希 |
| `storage_path` | 相对仓库根的存储路径 |
| `width` / `height` | 图片/视频才有 |

索引 `(item_id, role, id)` 非唯一：同 role 可多张，按 `id` 升序即展示顺序。

### 4.3 `vault_collections`

`id` / `parent_id` / `name`（同级唯一）/ `description` / `cover` / `doc_md` / `depth` /
`sort_order` / `item_count` —— 树形，`depth` 由服务层推导（安全上限 32 层防成环）。

### 4.4 模板与积木表

- `vault_templates`：模板（= 类别）定义
- `vault_template_blocks`：模板 ↔ 积木绑定（顺序 / 启用 / config）
- `vault_blocks`：积木数据契约（`field_schema` / `file_slots` / `spec_prompt` / `sample_values`）
- `vault_block_values`：`item_id` / `template_block_id` / `other` / `files`

## 5. 文件存储与上传（≤100MB）

- 落盘：`storage/vault/u/<ownerId>/<publicId>/<role>-<sha256 前 8 位>.<ext>`
- 单文件上限 **100MB**，超限 413。
- 允许的 MIME 白名单取该 role 的 `file_slots.mimes`，**服务端嗅探魔数，不信客户端 Content-Type**。
- **不做 `public/` 静态副本**：`public` 只是**跨用户可读**标记，文件一律走 API 流。
- 读取按 `visibility` + 会员角色分层：`public` 所有登录用户可读、`vip_only` 需 `vault_vip`、
  `admin_only` 需 `vault_admin`。**未登录一律 401**（含 public）。

## 6. API 接口

统一前缀 `/api/vault/v1`。**全部端点 `requireLogin: true`**。

### 6.1 读平面

| 方法 | 路径 | 用途 |
| --- | --- | --- |
| GET | `/templates` | 模板列表（类别清单 + 绑定积木契约） |
| GET | `/blocks` | 积木列表（数据契约） |
| GET | `/taxonomy` | role 契约（积木 `file_slots` 聚合）+ 写入流程 + limits |
| GET | `/catalog` | 库概览（统计 / 模板计数 / 集合树） |
| GET | `/search` | `q` `templateId` `collection` `tags` `visibility` `sort` `mine` `page` `pageSize` |
| GET | `/manifest` | 整库轻量索引（publicId/templateId/title/summary/tags/roles） |
| GET | `/items/:publicId` | 详情（含 files 与 blocks） |
| GET | `/items/:publicId/files/:role` | 取文件流（`?i=` 指定第 N 张） |
| GET | `/ingest-guide` | 入库规范原文 |

### 6.2 写平面

| 方法 | 路径 | 用途 |
| --- | --- | --- |
| POST | `/items` | **一次提交**：`templateCode` + `title` + `blocks[]`（单事务） |
| PATCH | `/items/:publicId` | 改元数据 + 积木位局部更新 |
| POST | `/items/:publicId/files` | multipart 上传（`role` 必填，同 role 追加） |
| DELETE | `/items/:publicId/files/:role` | 删单个文件（`?i=`） |
| POST | `/items/:publicId/publish` | 置 `visibility: public` |
| DELETE | `/items/:publicId` | 软删 + 清盘 |

### 6.3 为什么写入是一次提交

`POST /items` 把条目 + 各积木位放在**同一个 DB 事务**里：任一积木校验失败整单回滚。
文件走独立的 `/files` 接口，上传后把引用放进 `blocks[].files`。
（旧版「先建元数据拿 publicId，再逐个传文件」的两阶段写入已废弃。）

## 7. 权限设计

| 权限码 | 含义 |
| --- | --- |
| `vault:item:read` | 读条目（列表 / 详情 / 下载） |
| `vault:item:write` | 建 / 改 / 上传条目（创作者） |
| `vault:item:delete` | 删条目 |
| `vault:template:read` | 读模板与积木定义 |
| `vault:template:write` | 管模板与积木定义 |
| `vault:collection:write` | 管集合目录 |
| `vault:admin:config` | 管藏宝阁配置 |

- 会员档位：`vault_member` / `vault_vip` 默认**只读**；写码由管理员对「创作者」单独授权；
  `vault_admin` 持有全部权限码。
- 数据面写：`canWrite` 复核 `vault:item:write` 且 `creator_id === viewerId`（管理员放行）。
- 数据面删：`canDelete` 复核 `vault:item:delete` 且 `creator_id === viewerId`（管理员放行）；条目详情的 `permissions` 只下发归属判据 `{ owned }`，按钮显隐由前端按权限码 + `owned` 组合。
- 人类：oauth21 SSO → 换签 `sid_vault`；AI：`Authorization: Bearer <API Token>`。

## 8. 技术约束（来自本仓规范）

| 项 | 取值 |
| --- | --- |
| 后端 | Fastify + Sequelize，`src/app/vault/` + `src/api/vault/`（`system.json` prefix `/api/vault`） |
| 前端 | 独立项目 `vault/`，Vue 3 + TS + Vite，端口 **5178**，`strictPort` |
| 登录 | oauth21 换签拿 `sid_vault`（与后台 `sid_admin` 物理隔离） |
| 主题 | skinsuite：`包 × 设备 × 页面 × 配色` |
| 设备识别 | `stable-deviceid`（强制接入） |
| 日志 | `wb-logkit`（后端结构化日志） |

## 9. 交付物

1. 后端：`src/app/vault/`（model / dao / service / permission）+ `src/api/vault/`（路由）+ 迁移
2. 前端：`vault/`（独立项目，含主题包、SSO 登录、业务页面）
3. **入库规范**：自包含、可整段复制给任意 AI 的说明书（`/api/vault/v1/ingest-guide`）
4. 文档：`vault/docs/`（api-contract / architecture / app-intro / requirements）

## 10. 附注（历史确认项）

以下问题在需求阶段已确认，实现以本文与 `architecture.md` 为准：

- 前端形态：独立前端（非后台子页）
- AI 写入鉴权：个人 API Token（不走专用库令牌）
- 存储：本地磁盘 + 本地 MySQL，不落公开静态副本
- 单文件上限：100MB

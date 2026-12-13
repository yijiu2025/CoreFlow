# 藏宝阁（vault）后端 API 契约

> 版本：`v2`（去 kind / 模板即类别 / 积木 DB 驱动）
> 更新时间：2026-12-13
> 权威来源：`src/api/vault/v1/*.js`（路由 schema）+ `src/app/vault/services/*.js`（业务判据）
> 设计文档：`createDocs/vault-template-block-db-design.md`

这份文档是**后端对外契约的唯一人读版本**：写前端、重新开发积木、AI 入库都以此为准。
契约有变化时，先改这里，再改路由 schema 与服务实现，三者保持同源。

---

## 0. 本轮变更摘要（2026-12-13）

| 变更 | 说明 |
|---|---|
| 内置积木清空 | `seed/blocks.seed.json` 的 `blocks` 已清空；旧 15 个积木备份于 `createDocs/vault-blocks-backup/`，待逐个重新开发后写回种子或通过 `POST /blocks` 创建 |
| 积木定义 DB 驱动 | 积木唯一来源是 `vault_blocks` 表；UI / renderer 归前端注册表，不进 DB / API |
| 去 kind | 没有 `kind` 概念；类别由模板承载（`template_id` / `templateCode`） |
| 条目写入改契约 | `POST /items` 收 `templateCode` + `blocks:[{blockCode, other, files}]`，积木校验失败整单回滚 |

---

## 1. 通用约定

### 1.1 基址与认证

| 项 | 值 |
|---|---|
| 路由前缀 | `/api/vault/v1` |
| 系统配置 | `src/api/vault/system.json`：`requireLogin: true` |
| 认证 | 全部端点**要求登录**。浏览器会话 cookie `sid_vault`；AI / 脚本用 Bearer Token |
| 匿名访问 | **不支持**（含 `visibility=public` 的条目）——public 只表示跨登录用户可读 |

未登录一律 `401`；系统级守卫优先于路由级，`public` 文件也不开放匿名读。

### 1.2 响应信封

所有 JSON 端点统一信封（`src/framework/lifecycle/loader/registry/00-globals.js`）：

```jsonc
// 普通成功
{ "code": 200, "message": "获取成功", "data": { /* 端点负载 */ }, "timestamp": 1734086400000, "requestId": "..." }

// 分页成功（GET /search）
{
  "code": 200, "message": "获取成功", "data": [ /* 条目数组 */ ],
  "pagination": { "total": 123, "page": 1, "pageSize": 20, "totalPages": 7 },
  "timestamp": 1734086400000, "requestId": "..."
}
```

业务数据一律在 `data` 里；前端读数据必须拆 `data`，不要把信封当条目。

### 1.3 错误码与错误前缀

HTTP 状态码与 `code` 一致；`message` 携带便于调用方决策的前缀（`item-validation.js#mapServiceError`）：

| 前缀 / 情况 | HTTP | 含义 |
|---|---|---|
| `FORBIDDEN:` | 403 | 权限不足（非本人 / 会员等级不足 / 无用户身份） |
| `NOT_FOUND:` | 404 | 资源不存在 |
| `CONFLICT:` | 409 | 编码重复 / 有引用不能删 |
| `FILE_TOO_LARGE:`、multipart 超限 | 413 | 单文件 > 100MB |
| `INVALID_PARAM:` | 400 | 参数错误（含积木 `other` 校验失败） |
| `INVALID_ROLE:` | 400 | 文件 role 非法 |
| `INVALID_MIME:` / `MIME_NOT_ALLOWED:` | 400 | 文件类型不在 role 白名单 |
| `INVALID_KIND:` | 400 | 历史前缀（kind 已删，仅兼容保留） |
| 未识别异常 | 500 | 服务内部错误 |

### 1.4 权限三层（§11 服务商运营库）

| 面 | 端点 | 权限落点 |
|---|---|---|
| 读（条目 / 文件 / 搜索 / 索引 / 目录） | 所有 GET | 路由不挂码；service 按 `visibility` + IAM 会员角色分层（`canRead`） |
| 数据面写（条目 / 文件） | `POST/PATCH/DELETE /items`、`/files` | 路由不挂码；service 的 `canWrite` 按 `vault:item:write` + `creator_id` 复核本人（保证 AI/Token 通道可写） |
| 管理面写（模板 / 积木 / 集合 / 配置） | 对应 POST/PATCH/DELETE | 路由挂 `requirePermission`，service 再复核 |

权限码（`permission/index.js`）：`vault:item:read|write|delete`、`vault:template:read|write`、`vault:collection:write`、`vault:admin:config`。

可见性两档枚举**不要混用**：
- 条目：`public` / `vip_only` / `admin_only`
- 模板：`private` / `unlisted` / `public`

### 1.5 数据类型契约：积木数据（重新开发积木的核心）

积木定义存 `vault_blocks`，四段数据职责正交（**一个事实只存一处**）：

| 字段 | 职责 | 消费方 |
|---|---|---|
| `fieldSchema` | `other` 结构的**唯一真相源**（字段 / 类型 / 必填 / 上限 / 是否入索引） | 校验器 + 前端表单 |
| `fileSlots` | 文件槽位声明 `[{slot, accept, multiple, required}]` | 文件校验 + 前端上传控件 |
| `specPrompt` | 生成规范·语义段：**只写要什么数据、怎么获取、怎么用** | AI（生成规范语义段） |
| `sampleValues` | 一份填好的 `other` 样例（预填 / few-shot） | 用户预填 + AI 参考 |

🔴 红线：`specPrompt` 禁止写字段清单、禁止内嵌 JSON 示例、禁止列枚举值——分别归 `fieldSchema` 和 `sampleValues`。
生成规范**不落库**，运行时由 `utils/generation-spec.js#buildGenerationSpec()` 拼装三段。

#### fieldSchema 字段声明

```jsonc
{
  "key": "ratios",          // 必填，≤64 字，other 的键
  "type": "json",           // 必填，见类型闭集
  "label": "比例表",         // 展示名，≤80
  "hint": "元素 / size / note 数组", // 提示，≤300
  "required": false,        // 建条目时必填
  "maxLength": 8000,        // string/text/color 长度上限（硬上限 8000）
  "maxItems": 200,          // array 项数上限（硬上限 200）
  "values": ["a", "b"],     // enum 的候选值
  "itemType": "string",     // array 元素类型
  "searchable": true        // 是否进全文索引；省略时 string/text 默认进
}
```

**类型闭集**（`FIELD_TYPES`，10 种）：
`string` / `text` / `number` / `boolean` / `color` / `enum` / `array` / `object` / `json` / `file`

- `type=file` 的数据走 `files` 槽位，**不进 `other`**（误传明确 400）。
- `searchable !== false` 且 `type ∈ {string, text}` 的字段值进 `search_text`（全文索引），上限 20000 字。

#### other 校验规则（`utils/field-schema.js#validateOther`，写条目时强制执行）

1. **白名单**：`other` 的键必须都在 `fieldSchema` 声明的 key 内，未知键 → 400。
2. **原型污染防护**：拒绝 `__proto__` / `constructor` / `prototype`（含嵌套）。
3. **类型**：按 `type` 严格校验；`enum` 必须命中 `values`。
4. **上限**：字符串 ≤ 8000、数组 ≤ 200 项、嵌套深度 ≤ 3、顶层键 ≤ 200（声明值超过硬上限按硬上限收紧）。
5. **必填**：`required` 字段缺失或空值（`undefined`/`null`/`''`）拒绝；更新时不允许清空必填。
6. **整单回滚**：条目 + N 条积木数据在**同一 DB 事务**写入，任一积木校验失败整单回滚。

#### 填空骨架与样例

- `getBlockFillTemplate(fieldSchema, sampleValues)`：从 schema 派生空值骨架，叠加 `sampleValues` 预填；**不落库**，schema 变则骨架自动变。
- `sampleValues` 写入时和用户输入走**同一** `validateOther` 路径，无“样例免校验”。

---

## 2. 端点清单

### 2.1 积木定义 `/blocks`（积木定义 = vault_admin 管理面）

| 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|
| GET | `/blocks` | 登录 | 积木列表；`?includeDisabled=1` 含停用项 |
| GET | `/blocks/:code` | 登录 | 单积木详情 |
| POST | `/blocks` | `vault:template:write` | 新建自定义积木 |
| POST | `/blocks/:code/install` | `vault:template:write` | 恢复软删的内置积木（兼容旧 API） |
| PATCH | `/blocks/:code` | `vault:template:write` | 更新积木 |
| DELETE | `/blocks/:code` | `vault:template:write` | 软删积木 |

`code` 格式：`^[a-z0-9][a-z0-9_-]{1,63}$`（2–64 位，小写字母/数字/_/-，字母或数字开头）。

**写入体**（POST/PATCH，路由 `BLOCK_BODY_PROPS`，`additionalProperties: false`）：

```jsonc
{
  "code": "layout-prompt",           // POST 必填
  "name": "提示词积木",               // POST 必填，1–80
  "description": "...",              // ≤500
  "groupId": "layout",               // ^[a-z0-9_-]{1,32}$，缺省 other
  "fieldSchema": [ /* 见 §1.5 */ ],  // 数组，≤100 项
  "fileSlots": [                     // 数组，≤50 项
    { "slot": "files", "accept": "image/*", "multiple": true, "required": false }
  ],
  "specPrompt": "需要什么数据、如何获取、如何使用；不写字段清单与 JSON 示例", // ≤16000
  "sampleValues": { "prompt": "..." }, // 对象或 null
  "version": 1,                      // 整数 ≥1，结构变更递增
  "protocol": 1,                     // 整数 ≥1，沙箱通信协议
  "enabled": true,                   // 布尔
  "sortOrder": 100                   // 整数
}
```

🔴 `ui` / `renderer` / `editor` / `display` / `codeHtml` / `accept` **不是**积木契约字段，写入时静默忽略——它们属于前端注册表（`vault/src/blocks/registry.ts`，按 `code` 索引 Editor/Renderer/display/codeHtml）。重新开发一个积木 = 后端写一条 DB 定义 + 前端注册一条 UI 映射。

**返回**：`data: { block }` / 列表 `data: { blocks, canManage }`。积木视图含 `dbId`（= `id` 兼容字段），无 `installed`。

### 2.2 模板定义 `/templates`（模板即类别）

| 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|
| GET | `/templates` | 登录 | 列表；`?includeDisabled=1` 含停用项 |
| GET | `/templates/:code` | 登录 | 详情（含绑定积木契约） |
| POST | `/templates` | `vault:template:write` | 新建模板 |
| POST | `/templates/import` | `vault:template:write` | 导入单个模板 JSON |
| PATCH | `/templates/:code` | `vault:template:write` | 更新 / 启停 |
| DELETE | `/templates/:code` | `vault:template:write` | 软删模板 |

**写入体**（POST 必填 `code`/`category`/`name`，`additionalProperties: false`）：

```jsonc
{
  "code": "web-clone",        // 2–64 位小写字母/数字/_/-
  "category": "网页复刻",     // 必填，类别文字说明（≤64），与 code 并存
  "name": "网页复刻模板",      // ≤80
  "description": "...",       // ≤500
  "tags": ["网页"],           // ≤20 个，每个 ≤40
  "version": "1.0",           // 字符串 ≤32
  "visibility": "public",     // private | unlisted | public
  "aiPrompt": "...",          // ≤16000，模板级生成规范语义段
  "blocks": [                 // 绑定积木位，≤24
    { "blockCode": "layout-prompt", "sortOrder": 1, "enabled": true, "config": {} }
  ],
  "enabled": true,
  "sortOrder": 100
}
```

`blockCode` 必须是已启用的积木（`loadBlocksByCode()` 白名单）；重复 code 拒绝。模板详情的 `blocks[]` 会回填 `name` / `fieldSchema` / `fileSlots` / `specPrompt`。

**返回**：`data: { templates, canManage }` / `{ template }`；导入返回 `{ template, action: 'created'|'updated' }`；删除返回 `{ action, code }`。

### 2.3 条目 `/items`（数据面，creator 写 / 登录用户按可见性读）

| 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|
| POST | `/items` | 登录 + 创作者写权 | 建条目；必填 `templateCode` + `title` |
| GET | `/items/:publicId` | 登录 + 可见性 | 详情（含 `files` + `blocks`） |
| PATCH | `/items/:publicId` | 本人 / 管理员 | 改元数据 + 积木位局部更新 |
| POST | `/items/:publicId/publish` | 本人 / 管理员 | 置 `public`（跨用户可读，不落文件副本） |
| DELETE | `/items/:publicId` | 本人 / 管理员 | 软删条目及积木数据 |

`publicId`：`^[A-Za-z0-9_-]+$`，6–32 位（当前生成 12 位）。

**写入体**（POST，必填 `templateCode`/`title`，`additionalProperties: false`）：

```jsonc
{
  "templateCode": "web-clone",       // 必填，类别唯一来源；模板不存在/停用 → 400
  "title": "某官网首页复刻",          // 必填，≤200
  "summary": "深色顶栏 + 三栏卡片",   // ≤4000
  "collectionId": 12,                // 整数或 null，集合树叶子节点
  "tags": ["官网", "深色"],          // ≤30 个，每个 ≤40
  "visibility": "public",            // public | vip_only | admin_only
  "blocks": [                        // ≤200
    {
      "blockCode": "layout-prompt",
      "other": { "prompt": "复刻某官网首页" },  // 按该积木 fieldSchema 校验
      "files": [                               // 仅存引用，url 由服务端生成
        { "slot": "preview", "role": "preview", "index": 0, "name": "a.png", "mime": "image/png", "size": 1024, "sha256": "<64位hex>" }
      ]
    }
  ]
}
```

`PATCH` 用同一 body 结构但不设必填；传 `blocks:[{blockCode, other?, files?}]` 局部更新某个积木位。

**返回**：
- `POST` → `data: { publicId, item }`
- `GET` → `data: { item: { ..., blocks }, files, blocks, collection }`（`item.blocks` 与顶层 `blocks` 同源）
- `PATCH` → `data: { item }`；`publish`/`DELETE` → `data: <结果对象>`

🔴 已删除的旧字段（出现即视为过时契约）：`kind` / `meta` / `meta.blocks` / `slotContents` / `missingRequiredRoles` / `status`。

### 2.4 文件 `/items/:publicId/files`（数据面）

| 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|
| POST | `/items/:publicId/files?role=preview` | 本人 / 管理员 | multipart 上传，字段 `file` + `role` |
| GET | `/items/:publicId/files/:role?i=0&inline=1&v=` | 登录 + 可见性 | 流式下发 |
| DELETE | `/items/:publicId/files/:role?i=0` | 本人 / 管理员 | 删单个文件 |

- 同 `role` 可传多张，按上传顺序，第一张为主图；`i` 从 0 起。
- `role` 闭集来自 `utils/mime.js#ROLES`（22 个：cover/preview/thumb/source/bundle/model/texture/turnaround-*/script/storyboard/video/audio/subtitle/doc/data/original/attachment），也接受自定义标签（中英文/数字/短横线，≤32 字）。
- MIME 由服务端按**文件内容魔数**嗅探，不信客户端 `Content-Type`；单文件 ≤ 100MB。
- `?inline=1` 仅对 `text/html` 切 inline（前端 sandbox iframe 预览）；否则 HTML 按附件下载。
- 上传返回 `data: { file }`（视图含 role/name/mime/size/url 等）；文件 URL 一律服务端生成。

### 2.5 检索与概览（读）

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/catalog?recentLimit=8` | 库概览：`templates`（每个模板的 id/code/category/name/count）、`totals`、`recent`、`tags`、`collections`（集合树） |
| GET | `/search?...` | 分页检索；见下表参数 |
| GET | `/manifest` | 整库轻量索引（≤2000 条，`truncated` 提示改用 `/search`） |
| GET | `/taxonomy` | 权威枚举：`roles` / `varsContract` / `writeFlow` / `limits` / `templatesEndpoint` / `blocksEndpoint`（`version: 'v2'`，**无 kinds**） |
| GET | `/ingest-guide?format=json\|text` | 自包含入库规范 Markdown（给 AI 整段复制） |

`/search` 参数：`q`（≤200）、`templateId`（模板 id，逗号分隔多选）、`collection`（单个 id / `none` / 逗号分隔多个，≤4096）、`tags`（逗号分隔或数组，≤20）、`visibility`、`mine=1`、`sort=featured|recent`、`page`、`pageSize`（≤100）。
`/search` 走 `reply.result.paginated`，分页数据在信封的 `pagination` 字段（见 §1.2）。

### 2.6 集合树 `/collections`（管理面写）

| 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|
| GET | `/collections` | 登录 | 整棵树（含每节点条目计数） |
| POST | `/collections` | `vault:collection:write` | 建节点 |
| PATCH | `/collections/:id` | `vault:collection:write` | 改名 / 说明 / 排序 / 挪动 |
| DELETE | `/collections/:id` | `vault:collection:write` | 删（有子节点或条目 → 409） |

写入体：`name`（≤100）、`parentId`、`description`（≤500）、`cover`、`coverHtml`/`docMd`（≤400000）、`sortOrder`。`depth` 由 service 按父节点推导，**不接受前端直传**。集合树全局唯一（服务商运营库），条目挂叶子节点，路由用 `/?collection=<叶子id>`。

### 2.7 账号与设备

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/me` | 当前账号：`id`/`uid`/`username`/`email`/`avatar`/`appId`/`appRoles`/`memberLevel`/`canManageTemplates`（展示用，**不得**据此做权限判断） |
| GET | `/devices` | 当前账号会话设备列表（框架 `session_tokens` 能力，无独立设备表） |
| POST | `/devices/kick` | 下线指定设备 |
| POST | `/devices/kick-others` | 下线其它所有设备 |

---

## 3. 重新开发一个积木的标准流程

1. **后端定义**：`POST /blocks` 写入 `{code, name, groupId, fieldSchema, fileSlots, specPrompt, sampleValues, version, protocol, sortOrder}`；或把定义加回 `seed/blocks.seed.json` 由启动种子同步（新 code 插入、被管理员改过的行不覆盖）。
2. **校验规则**：`fieldSchema` 是唯一真相源——照 §1.5 写字段声明，`other` 会按同一规则校验。三字段正交：`specPrompt` 只写语义、`fieldSchema` 定结构、`sampleValues` 给样例。
3. **前端 UI**：在 `vault/src/blocks/registry.ts` 按 `code` 注册 Editor / Renderer / display / codeHtml（前端本轮冻结，后续单独开发）。DB / API 不收 UI 字段。
4. **挂进模板**：`POST/PATCH /templates` 的 `blocks[]` 用 `blockCode` 引用它；模板详情会回填该积木的 `fieldSchema`/`fileSlots`/`specPrompt`。
5. **写条目验证**：`POST /items` 带该模板 `code` + 该积木的 `other`/`files`，确认校验通过、整单落库。

## 4. 数据来源与一致性

| 数据 | 唯一来源 | 备注 |
|---|---|---|
| 积木定义 | `vault_blocks` 表（种子仅启动时同步） | UI 不进 DB |
| 模板定义 | `vault_templates` + `vault_template_blocks` | 无内置模板 |
| 条目 + 积木数据 | `vault_items` + `vault_block_values` | 同事务写入，唯一键 `(item_id, template_block_id)` |
| 文件 | `vault_files` + 物理存储 | `block_values.files` 只存引用，URL 服务端生成 |
| role 闭集 / MIME 白名单 | `utils/mime.js#ROLES/ROLE_MIME` | taxonomy 与上传校验同源，不复制枚举 |
| 可见性 / 权限 | `access.service.js` + IAM 角色 | service 层判据，路由挂码仅限管理面 |

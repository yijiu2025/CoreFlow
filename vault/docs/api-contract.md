# 藏宝阁（vault）后端 API 契约

> 版本：`v2`（去 kind / 模板即类别 / 积木 DB 驱动）
> 更新时间：2026-12-13
> 权威来源：`src/api/vault/v1/*.js`（路由 schema）+ `src/app/vault/services/*.js`（业务判据）
> 设计文档：`createDocs/vault-template-block-db-design.md`

这份文档是**后端对外契约的唯一人读版本**：写前端、重新开发积木、AI 入库都以此为准。
契约有变化时，先改这里，再改路由 schema 与服务实现，三者保持同源。

---

## 0. 本轮变更摘要（2026-12-13）

| 变更             | 说明                                                                                                                                                                  |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 内置积木清空     | `seed/blocks.seed.json` 的 `blocks` 目前仅保留 `file-block`；旧 15 个积木备份于 `createDocs/vault-blocks-backup/`，待逐个重新开发后写回种子或通过 `POST /blocks` 创建 |
| 积木定义 DB 驱动 | 积木唯一来源是 `vault_blocks` 表；UI / renderer 归前端注册表，不进 DB / API                                                                                           |
| 去 kind          | 没有 `kind` 概念；类别由模板承载（`template_id` / `templateCode`）                                                                                                    |
| 条目写入改契约   | `POST /items` 收 `templateCode` + `blocks:[{blockCode, other, files}]`，积木校验失败整单回滚                                                                          |

---

## 1. 通用约定

### 1.1 基址与认证

| 项       | 值                                                                            |
| -------- | ----------------------------------------------------------------------------- |
| 路由前缀 | `/api/vault/v1`                                                               |
| 系统配置 | `src/api/vault/system.json`：`requireLogin: true`                             |
| 认证     | 全部端点**要求登录**。浏览器会话 cookie `sid_vault`；AI / 脚本用 Bearer Token |
| 匿名访问 | **不支持**（含 `visibility=public` 的条目）——public 只表示跨登录用户可读      |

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

| 前缀 / 情况                           | HTTP | 含义                                           |
| ------------------------------------- | ---- | ---------------------------------------------- |
| `FORBIDDEN:`                          | 403  | 权限不足（非本人 / 会员等级不足 / 无用户身份） |
| `NOT_FOUND:`                          | 404  | 资源不存在                                     |
| `CONFLICT:`                           | 409  | 编码重复 / 有引用不能删                        |
| `FILE_TOO_LARGE:`、multipart 超限     | 413  | 单文件 > 100MB                                 |
| `INVALID_PARAM:`                      | 400  | 参数错误（含积木 `other` 校验失败）            |
| `INVALID_ROLE:`                       | 400  | 文件 role 非法                                 |
| `INVALID_MIME:` / `MIME_NOT_ALLOWED:` | 400  | 文件类型不在 role 白名单                       |
| 未识别异常                            | 500  | 服务内部错误                                   |

### 1.4 权限三层（§11 服务商运营库）

| 面                                     | 端点                               | 权限落点                                                                                                                       |
| -------------------------------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| 读（条目 / 文件 / 搜索 / 索引 / 目录） | 所有 GET                           | 路由不挂码；service 按 `visibility` + IAM 会员角色分层（`canRead`）                                                            |
| 数据面写（条目 / 文件，含上传）        | `POST/PATCH /items`、`POST /files` | 路由不挂码；service 的 `canWrite` 按 `vault:item:write` + `creator_id` 复核本人（保证 AI/Token 通道可写）                      |
| 数据面删（条目 / 文件）                | `DELETE /items`、`DELETE /files`   | 路由不挂码；service 的 `canDelete` 按 `vault:item:delete` + `creator_id` 复核本人（管理员放行；无 creator 的资产仅管理员可删） |
| 管理面写（模板 / 积木 / 集合 / 配置）  | 对应 POST/PATCH/DELETE             | 路由挂 `requirePermission`，service 再复核                                                                                     |

权限码（`permission/index.js`）：`vault:item:read|write|delete`、`vault:template:read|write`、`vault:collection:write`、`vault:admin:config`。

- 写与删**分码判定**：`vault:item:write` 只管编辑 / 上传（`item.service#loadOwned`），`vault:item:delete` 只管删除条目 / 文件（`item.service#loadDeletable`）；两者都叠加「创建者本人，或管理员」的归属复核。
- 对象归属随详情下发为最小判据 `permissions.owned`（`access.service#loadAccess`）；前端按 `owned && hasPermission('vault:item:write' | 'vault:item:delete')` 组合按钮显隐，真判定始终在 service。

可见性枚举全库统一三档：`public`（全员可读）/ `vip_only`（高级会员及以上）/ `admin_only`（仅管理员）。

- 条目：`visibility` 即发布可见性，读取按该档判定
- 模板：`visibility` 作为新建条目时的默认建议值，不参与读权限判定

#### 权限与会员快照端点

| 端点                  | 返回                                                   | 用途                                                                                |
| --------------------- | ------------------------------------------------------ | ----------------------------------------------------------------------------------- |
| `GET /v1/me`          | `{ uid, username, email, avatar, displayName, appId }` | 纯账号身份（顶栏"这是谁的库"）；不下发 id / 角色 / 等级；`displayName` 为应用内昵称 |
| `GET /v1/permissions` | `{ roles, permissions, entitlement }`                  | 权限显隐 + 会员权益；与 `/me` 解耦，独立拉取                                        |

`permissions` 是**有效权限集**：后端逐码跑过 `hasCode`（denies 优先 + 通配展开 + 管理员放行）后下发的**具体码**，前端只做判等，不再解释通配。

`entitlement` 是会员权益快照，由角色推导、配置驱动（`data/vault_entitlements.json` 可热改，缺省有内置默认）：

```json
{
  "tier": "vip | public | admin",
  "maxItems": 200,
  "maxVisibility": "vip_only",
  "memberLevel": { "lv": 2, "name": "高级会员", "tone": "secondary" },
  "memberExpiresAt": "2027-01-13T00:00:00.000Z"
}
```

- `maxItems`：该档可创建条目数上限，`0` = 不限（**默认全档不限**，运营按需开启）；校验在 `createItem`。
- `maxVisibility`：该档可发布的最高可见性（public < vip_only < admin_only）。**已接线**：`canPublishVisibility`（`entitlements.service.js`）在 `createItem` / `updateItem` 改可见性时校验，普通会员仅能发 public、vip 至多 vip_only、管理员不限；读取判定仍另由 `canRead` 按角色收口。
- `memberLevel`：**藏宝阁自有的会员等级**（`entitlements.service.js#MEMBER_LEVELS`），前端直接渲染，不再本地按 roles 判：
  - `lv`：自有序号 `1 普通 / 2 高级 / 3 管理员`，UI 显示 `Lv.N`。
  - `name`：等级名（`普通会员` / `高级会员` / `藏宝阁管理员`）。
  - `tone`：徽章配色语义 `neutral / secondary / warn`（创作者另用 `creator`）。
- `memberExpiresAt`：会员到期时间（ISO），真相源 IAM `user_role.expire_at`（框架已支持到期自动失效）；`null` = 永久/未知。前端据此显示「剩 N 天」。给会员加期限的方式是授权 vault 角色时带 `expire_at`，无需改 vault 代码。

🔴 **会员等级 ≠ 管理后台 IAM 的 `rank_level`（0-99 人员/角色职级）**：两者归属、数值、语义全不同。vault 用自有 `lv`（1/2/3），前端模板属性用 `data-lv` + `data-tone`，不出现 rank 魔法数字。创作者是附加身份（持 `vault:item:write`），不占等级档位，与等级正交叠加。

### 1.5 设置弹窗 · 账号二级面板

右上角账号浮层「设置」打开的弹窗，左侧分类 + 右侧功能清单；「个人中心 / 登录设备」在弹窗内以二级面板展示（带返回箭头），不跳整页：

- **个人资料**：全部走 **vault 自己的名字空间**，不碰共享 `/api/user/*`（那是「人」的头像，会影响同一账号下的其它应用）：
  - 头像：`POST /api/vault/v1/avatar`（multipart 字段 `file`，≤2MB，JPG/PNG/WebP）写到 `vault_user_profiles.avatar_override`，文件落私有根 `storage/vault/u/<userId>/avatar-*`；`GET /api/vault/v1/avatar` 鉴权下发流（`<img src>` 带 sid_vault 读取）。换头像后前端 URL 带版本戳强制刷新。
  - 昵称：`PUT /api/vault/v1/profile`（body `{ displayName }`）写 `vault_user_profiles.display_name`，与登录名 `username` 解耦。
  - 账号 ID / 邮箱：来自 `/v1/me`（uid/email），只读。保存后前端 `session.load(true)` 同步顶栏称呼。
  - 未设过 vault 头像时 `/v1/me` 回落共享 `User.avatar`（兼容老用户）；设过则返回 `/api/vault/v1/avatar`。
- **登录设备**：读 `GET /api/vault/v1/devices`（框架 `session_tokens`，按 app_id 过滤），支持 `POST /devices/kick`（下线一台）、`/devices/kick-others`（下线其余）。只显示打码 `maskedId`，完整设备码不下发。

🔴 分层：这两块的数据与动作经 `ShellViewContext.account`（`theme/views/shell.ts`）由宿主 AppShell 下发，主题版式只读字段、只调回调，不 import 业务 API。

🔴 权益/权限**下发 ≠ 授权**：前端只据显隐与渲染，真判定始终在 service 层用会话码复核。

### 1.5 数据类型契约：积木数据（重新开发积木的核心）

积木定义存 `vault_blocks`，四段数据职责正交（**一个事实只存一处**）：

| 字段           | 职责                                                                                                                                            | 消费方                                      |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| `fieldSchema`  | `other` 结构的**唯一真相源**（字段 / 类型 / 必填 / 上限 / 是否入索引）                                                                          | 校验器 + 前端表单                           |
| `fileSlots`    | 文件槽位声明 `[{slot, role, label, mimes, accept, multiple, required, allowCustomRoles}]`，**role 与其 MIME 白名单由积木定义**（DB 唯一真相源） | 上传 role 校验 + MIME 白名单 + 前端上传控件 |
| `specPrompt`   | 生成规范·语义段：**只写要什么数据、怎么获取、怎么用**                                                                                           | AI（生成规范语义段）                        |
| `sampleValues` | 一份填好的样例（预填 / few-shot）；保留键 `files` 为预览用示例文件清单 `[{role, name, mime, size, updatedAt, url?}]`                            | 用户预填 + AI 参考 + 预览渲染               |

🔴 红线：`specPrompt` 禁止写字段清单、禁止内嵌 JSON 示例、禁止列枚举值——分别归 `fieldSchema` 和 `sampleValues`。
生成规范**不落库**，运行时由 `utils/generation-spec.js#buildGenerationSpec()` 拼装三段。

#### fieldSchema 字段声明

```jsonc
{
  "key": "ratios", // 必填，≤64 字，other 的键
  "type": "json", // 必填，见类型闭集
  "label": "比例表", // 展示名，≤80
  "hint": "元素 / size / note 数组", // 提示，≤300
  "required": false, // 建条目时必填
  "maxLength": 8000, // string/text/color 长度上限（硬上限 8000）
  "maxItems": 200, // array 项数上限（硬上限 200）
  "values": ["a", "b"], // enum 的候选值
  "itemType": "string", // array 元素类型
  "searchable": true // 是否进全文索引；省略时 string/text 默认进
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

- `getBlockFillTemplate(fieldSchema, sampleValues)`：从 schema 派生空值骨架，叠加 `sampleValues` 预填；**不落库**，schema 变则骨架自动变（`sampleValues.files` 是预览保留键，不进骨架）。
- `sampleValues` 写入时和用户输入走**同一** `validateOther` 路径，无“样例免校验”。
- 预览：模板展示页预览与积木预览都用 `sampleValues.files`（或按 `fileSlots` 契约派生）构造与详情页同构的假条目 `ItemViewContext`，驱动真实展示组件渲染 —— 组件内不做「预览态」特判。预览上下文支持两种视角：默认「创作者视角」（`permissions.owned=true`、持 `vault:item:read/write/delete` 权限码、`previewMode=false`，操作按钮按真实逻辑渲染但动作均为空操作），可切「访客视角」（`owned=false`、无权限码、`previewMode=true`，操作入口隐藏）；两个预览弹窗标题栏都提供该切换。

---

## 2. 端点清单

### 2.1 积木定义 `/blocks`（积木定义 = vault_admin 管理面）

| 方法   | 路径                    | 权限                   | 说明                                    |
| ------ | ----------------------- | ---------------------- | --------------------------------------- |
| GET    | `/blocks`               | 登录                   | 积木列表；`?includeDisabled=1` 含停用项 |
| GET    | `/blocks/:code`         | 登录                   | 单积木详情                              |
| POST   | `/blocks`               | `vault:template:write` | 新建自定义积木                          |
| POST   | `/blocks/:code/install` | `vault:template:write` | 恢复软删的内置积木（兼容旧 API）        |
| PATCH  | `/blocks/:code`         | `vault:template:write` | 更新积木                                |
| DELETE | `/blocks/:code`         | `vault:template:write` | 软删积木                                |

`code` 格式：`^[a-z0-9][a-z0-9_-]{1,63}$`（2–64 位，小写字母/数字/_/-，字母或数字开头）。

**写入体**（POST/PATCH，路由 `BLOCK_BODY_PROPS`，`additionalProperties: false`）：

```jsonc
{
  "code": "layout-prompt", // POST 必填
  "name": "提示词积木", // POST 必填，1–80
  "description": "...", // ≤500
  "groupId": "layout", // ^[a-z0-9_-]{1,32}$，缺省 other
  "fieldSchema": [/* 见 §1.5 */], // 数组，≤100 项
  "fileSlots": [
    // 数组，≤50 项；role 由积木定义，是文件角色与 URL 寻址键
    {
      "slot": "cover", // 槽位名（积木内部标识）
      "role": "cover", // 必填，^[中英文0-9_-]{1,32}$，同积木内不可重复；即 vault_files.role
      "label": "封面", // 中文展示名，可省（默认 = role）；taxonomy 聚合用
      "mimes": ["image/", "text/html"], // 服务端嗅探后接受的前缀白名单；含 "*" 放行任意类型
      "accept": "image/*,.html", // 仅前端 <input accept> 展示，不参与安全判定
      "multiple": false,
      "required": false
    }
  ],
  "specPrompt": "需要什么数据、如何获取、如何使用；不写字段清单与 JSON 示例", // ≤16000
  "sampleValues": { "prompt": "..." }, // 对象或 null
  "version": 1, // 整数 ≥1，结构变更递增
  "protocol": 1, // 整数 ≥1，沙箱通信协议
  "enabled": true, // 布尔
  "sortOrder": 100 // 整数
}
```

🔴 积木**顶层**的 `ui` / `renderer` / `editor` / `display` 等旧 UI 字段**不是**契约字段，写入时静默忽略——UI 由前端积木组件目录 `vault/src/blocks/<code>/` 提供（`import.meta.glob` 自动发现，按 `code` 索引）。注意 `fileSlots[].accept` 是槽位内的前端展示字段（保留），真正的安全判定用 `fileSlots[].mimes`。重新开发一个积木 = 后端写一条 DB 定义（含 role/mimes）+ 前端 `src/blocks/<code>/` 提供 manifest 与 Vue 组件。

**返回**：`data: { block }` / 列表 `data: { blocks, canManage }`。积木视图含 `dbId`（= `id` 兼容字段）与 `installed`（由 `deleted_at == null` 推导：内置积木被卸载后行仍在，`installed=false`，前端据此判定「未安装」）。

### 2.2 模板定义 `/templates`（模板即类别）

| 方法   | 路径                | 权限                   | 说明                                                                                                            |
| ------ | ------------------- | ---------------------- | --------------------------------------------------------------------------------------------------------------- |
| GET    | `/templates`        | 登录                   | 列表（分页 + 增量）；`?includeDisabled=1` 含停用项，`?rev=<指纹>` 带版本，`?page=&pageSize=&keyword=` 分页/搜索 |
| GET    | `/templates/:code`  | 登录                   | 详情（含绑定积木契约）                                                                                          |
| POST   | `/templates`        | `vault:template:write` | 新建模板                                                                                                        |
| POST   | `/templates/import` | `vault:template:write` | 导入单个模板 JSON                                                                                               |
| PATCH  | `/templates/:code`  | `vault:template:write` | 更新 / 启停                                                                                                     |
| DELETE | `/templates/:code`  | `vault:template:write` | 软删模板                                                                                                        |

**写入体**（POST 必填 `code`/`category`/`name`，`additionalProperties: false`）：

```jsonc
{
  "code": "web-clone", // 2–64 位小写字母/数字/_/-
  "category": "网页复刻", // 必填，类别文字说明（≤64），与 code 并存
  "name": "网页复刻模板", // ≤80
  "description": "...", // ≤500
  "tags": ["网页"], // ≤20 个，每个 ≤40
  "version": "1.0", // 字符串 ≤32
  "visibility": "public", // public | vip_only | admin_only（新建条目默认值）
  "aiPrompt": "...", // ≤16000，模板级生成规范语义段
  "blocks": [
    // 绑定积木位，≤24
    { "blockCode": "layout-prompt", "sortOrder": 1, "enabled": true, "config": {} }
  ],
  "enabled": true,
  "sortOrder": 100
}
```

`blockCode` 必须是已启用的积木（`loadBlocksByCode()` 白名单）；重复 code 拒绝。模板详情的 `blocks[]` 会回填 `name` / `fieldSchema` / `fileSlots` / `specPrompt`。

**返回**：`data: { rev, unchanged, templates, canManage }` / `{ template }`；导入返回 `{ template, action: 'created'|'updated' }`；删除返回 `{ action, code }`。

**增量更新（GET `/templates`）**：服务端的 `rev` 是对「构造后的完整模板视图」（模板行 + 绑定积木 + 回填的 fieldSchema/fileSlots/specPrompt）计算的稳定 sha256 指纹（前 16 位），键顺序归一化，任何一项变化都会变。客户端首次不带 `rev`，之后带上次的 `rev`：

- 版本一致 → `unchanged: true`、`templates: []`，前端沿用本地缓存（不覆写、省传输）；
- 版本不一致 / 未带 `rev` → `unchanged: false`、返回全量 `templates` + 新 `rev`。

`includeDisabled` 不同视图各自维护 `rev`（管理页含停用项 / 创建页仅启用项，互不串味）。写操作后前端调用 `reload(true)` 清掉 `rev` 强制回全量。`canManage` 取决于当前会话角色，始终下发、与版本无关。

**分页**：`?page=`（默认 1）、`?pageSize=`（默认 20，最大 200）、`?keyword=`（搜索词下推，保证搜索结果的分页总数准确）。响应 `data.pagination = { total, page, pageSize, totalPages }`，`data.templates` 为**当前页**数据。

分页与增量的兼容规则：**只有 `page === 1` 才判 `unchanged`**——客户端用第 1 页响应建立缓存；翻到第 2/3 页时若仍带 `rev`，服务端不能回 `unchanged`（否则那页永远拿不到数据），而是实打实返回该页数据。搜索词 / 启停过滤变化会让 `rev` 重算，自然失效旧缓存。

### 2.3 条目 `/items`（数据面，creator 写 / 登录用户按可见性读）

| 方法   | 路径                       | 权限              | 说明                                    |
| ------ | -------------------------- | ----------------- | --------------------------------------- |
| POST   | `/items`                   | 登录 + 创作者写权 | 建条目；必填 `templateCode` + `title`   |
| GET    | `/items/:publicId`         | 登录 + 可见性     | 详情（含 `files` + `blocks`）           |
| PATCH  | `/items/:publicId`         | 本人 / 管理员     | 改元数据 + 积木位局部更新               |
| POST   | `/items/:publicId/publish` | 本人 / 管理员     | 置 `public`（跨用户可读，不落文件副本） |
| DELETE | `/items/:publicId`         | 本人 / 管理员     | 软删条目及积木数据                      |

`publicId`：`^[A-Za-z0-9_-]+$`，6–32 位（当前生成 12 位）。

**写入体**（POST，必填 `templateCode`/`title`，`additionalProperties: false`）：

```jsonc
{
  "templateCode": "web-clone", // 必填，类别唯一来源；模板不存在/停用 → 400
  "title": "某官网首页复刻", // 必填，≤200
  "summary": "深色顶栏 + 三栏卡片", // ≤4000
  "collectionId": 12, // 整数或 null，集合树叶子节点
  "tags": ["官网", "深色"], // ≤30 个，每个 ≤40
  "visibility": "public", // public | vip_only | admin_only
  "coverPosition": "50% 50%", // 可选：封面显示位置（CSS object-position 风格 "X% Y%"，0–100 取整；空/非法 = 居中；仅图片型封面生效）
  "blocks": [
    // ≤200
    {
      "blockCode": "layout-prompt",
      "other": { "prompt": "复刻某官网首页" }, // 按该积木 fieldSchema 校验
      "files": [
        // 仅存引用，url 由服务端生成
        {
          "slot": "preview",
          "role": "preview",
          "index": 0,
          "name": "a.png",
          "mime": "image/png",
          "size": 1024,
          "sha256": "<64位hex>"
        }
      ]
    }
  ]
}
```

`PATCH` 用同一 body 结构但不设必填；传 `blocks:[{blockCode, other?, files?}]` 局部更新某个积木位。

**返回**（四个端点统一为完整条目详情，内容全收在 `item` 内，顶层不再重复 `files` / `blocks`）：

```jsonc
{
  "item": {
    "publicId": "V1Pnjk_Djvdb",
    "templateId": 5,
    "title": "...",
    "summary": "...",
    "collectionId": null,
    "tags": [],
    "visibility": "public",
    "creatorId": 1,
    "fileCount": 0,
    "totalBytes": 0,
    "accessCount": 47,
    "createdAt": "...",
    "updatedAt": "...",
    "coverPosition": "50% 50%", // 封面显示位置（归一化后的 "X% Y%"；空/非法回落居中）
    "files": [], // 条目级文件视图（vault_files）
    "blocks": [
      // 积木位数据；每项 files 是槽位引用（block_values.files）
      { "code": "file-block", "name": "文件积木", "other": {}, "files": [] }
    ],
    "collection": null, // 所属集合摘要 { id, name, depth } | null
    "permissions": { "owned": true }
  }
}
```

- `POST` / `GET` / `PATCH` / `publish` → `data: { item }`（同构）；`DELETE` → `data: { publicId, deletedAt, removedFiles }`
- 两个同名的 `files` 不同源：`item.files` 是条目级文件资源；`item.blocks[].files` 是积木槽位对文件的引用（`slot/role/index/name/mime/size/url`）
- `permissions` 只下发**最小对象归属判据** `{ owned }`（管理员或当前会话是创建者本人）；「能不能编辑 / 删除」由权限码快照 `GET /permissions` 与 `owned` 在前端组合显隐，真判定在 service（`canWrite` / `canDelete`），不再下发 `isCreator/isAdmin/canEdit/canDelete`

🔴 已删除的旧字段（出现即视为过时契约）：`kind` / `meta` / `meta.blocks` / `slotContents` / `missingRequiredRoles` / `status`。

### 2.4 文件 `/items/:publicId/files`（数据面）

| 方法   | 路径                                           | 权限                                 | 说明                                 |
| ------ | ---------------------------------------------- | ------------------------------------ | ------------------------------------ |
| POST   | `/items/:publicId/files?role=preview`          | 本人 / 管理员（`vault:item:write`）  | multipart 上传，字段 `file` + `role` |
| GET    | `/items/:publicId/files/:role?i=0&inline=1&v=` | 登录 + 可见性                        | 流式下发                             |
| DELETE | `/items/:publicId/files/:role?i=0`             | 本人 / 管理员（`vault:item:delete`） | 删单个文件                           |

- 同 `role` 可传多张，按上传顺序，第一张为主图；`i` 从 0 起。
- **`role` 由积木定义**（`vault_blocks.file_slots.role`，DB 唯一真相源），不再有 `mime.js` 预设闭集；槽位声明 `allowCustomRoles: true` 时也接受命名合法的自定义 role（如「左视图」），否则 `role` 必须命中该条目模板绑定的某个积木 `fileSlots.role`，否则 `INVALID_ROLE`。当前可用 role 见 `GET /taxonomy` 的 `roles[]`。
- MIME 白名单同样来自该 role 槽位的 `fileSlots.mimes`：服务端按**文件内容魔数**嗅探后按前缀匹配判定，不信客户端 `Content-Type`；含 `*` 放行任意类型；单文件 ≤ 100MB。
- 上传权限走 `canWrite`（`vault:item:write` + 归属），删除权限走 `canDelete`（`vault:item:delete` + 归属），管理员均放行。
- `?inline=1` 仅对 `text/html` 切 inline（前端 sandbox iframe 预览）；否则 HTML 按附件下载。
- 上传返回 `data: { file }`（视图含 role/name/mime/size/url 等）；文件 URL 一律服务端生成。

### 2.5 检索与概览（读）

| 方法 | 路径                              | 说明                                                                                                                                                                                                                                                                                                                                                                      |
| ---- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET  | `/catalog`                        | 库概览（**读预聚合快照，O(1)，不扫 items 全表**）：`totals`（统计条）、`templates`（启用模板名录 `{id, code, category, name}`，不含条目计数）、`collections`（集合树，每节点带 `itemCount` 子树合计 + `access7d` 近 7 天热度）、`featured`（精选 `{collections, items}`）。按会话角色选 public/vip/admin 档。`recent` / `tags`（标签云）已移除：前端无标签云/品类胶囊展示 |
| POST | `/access`                         | 轻量访问上报：body `{type:'item'\|'collection', targetId}`。只写内存缓冲、立即返回；由 scheduler 定时批量刷盘。**前端打开集合格子时调用**（条目详情走既有 service 链路，勿重复上报）                                                                                                                                                                                      |
| GET  | `/search?...`                     | 分页检索；见下表参数                                                                                                                                                                                                                                                                                                                                                      |
| GET  | `/manifest`                       | 整库轻量索引（≤2000 条，`truncated` 提示改用 `/search`）                                                                                                                                                                                                                                                                                                                  |
| GET  | `/taxonomy`                       | 权威枚举：`roleContract` / `roles`（由积木 file_slots 聚合）/ `varsContract` / `writeFlow` / `limits` / `templatesEndpoint` / `blocksEndpoint`（`version: 'v2'`，**无 kinds、无固定 role 闭集**）                                                                                                                                                                         |
| GET  | `/ingest-guide?format=json\|text` | 自包含入库规范 Markdown（给 AI 整段复制）。正文唯一来源 `vault/docs/ingest-guide.js`（路由动态 import；`?format=text` 直接下发纯文本）                                                                                                                                                                                                                                    |

`/search` 参数：`q`（≤200）、`templateId`（模板 id，逗号分隔多选）、`collection`（单个 id / `none` / 逗号分隔多个，≤4096）、`tags`（逗号分隔或数组，≤20）、`visibility`、`mine=1`、`sort=featured|recent`、`page`、`pageSize`（≤100）。
`/search` 走 `reply.result.paginated`，分页数据在信封的 `pagination` 字段（见 §1.2）。

`/search` 的 `data[]` 是**列表摘要**，只含卡片渲染字段：`publicId / templateId / title / summary / collectionId / tags / visibility / fileCount / updatedAt / mine / cover`。

- `cover`：服务端算好的列表卡片封面 `{ role, type, url, position } | null`，按 `cover > preview > thumb` 选第一个有文件的 role，并用该 role 第 0 张（id 最小）判定形态；`position` 为该条目的 `coverPosition`（归一化 `"X% Y%"`，默认 `"50% 50%"`，图片型封面用 `object-position` 消费）：
  - `type='html'`（自包含 HTML）→ 前端 iframe inline 跑动效，`url=null`；
  - 外链图片 URL（`text/uri-list` / `.url`；历史被包成 HTML 的 URL 也还原为此形态，`type='url'`）→ `url` 为原始 http(s) 地址，前端直接 `<img src>`；
  - 普通图片（`type='image'`）→ `url` 为同源文件地址 `/api/vault/v1/items/{publicId}/files/{role}`。
    无可用封面时为 `null`。
- `creatorId / accessCount / totalBytes / createdAt` 不随摘要下发，属详情口径（`GET /items/:publicId`）。
- `/manifest` 仍下发 `roles[]`（文件角色去重列表，AI 据此拼 `/files/{role}`），与摘要的 `cover` 分工不同。

**库概览快照（上亿条目性能契约）**：`/catalog` 的所有计数/热度/精选来自单行 `vault_catalog_snapshot`，
由 scheduler 任务 `catalog-snapshot`（`data/scheduler_config.json` 配置，默认每小时）重算：
先刷访问缓冲，再 SQL 聚合 items 出统计/品类/集合子树计数，并从 `vault_access_daily`
按近 7 天算热度。请求期只读这一行 + 小集合树，与条目总量无关。**部署必做**：在
`data/scheduler_config.json` 的 `tasks` 下启用 `catalog-snapshot`（`{"enabled":true,"intervalHours":1}`），
否则快照不更新、热度恒 0。可见性按 public/vip/admin 三档存储，请求按角色选档。

**精选过滤规则**：只推公开内容；空目录（子树 0 条目）不推；「无直属条目且只有一个子目录」的
纯中转目录不推；其余按近 7 天访问量降序取 TopN（目录 8、内容 12）。

### 2.6 集合树 `/collections`（管理面写）

| 方法   | 路径                       | 权限                     | 说明                       |
| ------ | -------------------------- | ------------------------ | -------------------------- |
| GET    | `/collections`             | 登录                     | 整棵树（含每节点条目计数） |
| POST   | `/collections`             | `vault:collection:write` | 建节点                     |
| PATCH  | `/collections/:id`         | `vault:collection:write` | 改名 / 说明 / 排序 / 挪动  |
| DELETE | `/collections/:id`         | `vault:collection:write` | 删（有子节点或条目 → 409） |
| POST   | `/collections/:id/cover`   | `vault:collection:write` | multipart 上传封面图片（≤2MB，覆盖旧文件） |
| GET    | `/collections/:id/cover`   | 登录                     | 流式下发上传的封面图片（`cover_type=image` 才有） |

写入体：`name`（≤100）、`parentId`、`description`（≤500）、`cover`（≤400000）、`coverType`（`''|image|url|html`，显式类型与 cover 成对落库）、`coverPosition`（可选，≤16，CSS object-position 风格 `"X% Y%"`，归一化 0–100 取整；空/非法 = 居中，仅图片型封面生效）、`docMd`（≤400000）、`sortOrder`。`cover` 是封面唯一真相源，三种形态：http(s) URL（`<img>` 渲染）、自包含 HTML 片段（以 `<` 开头，sandbox iframe 渲染）、上传图片的内部引用（`vaultfile:` 前缀，只在 DB 与 service 内部流转）。集合树节点（`GET /collections`）与单集合视图均回传 `coverPosition`（默认 `"50% 50%"`）。旧 `coverHtml` 字段与数据库列已彻底删除（迁移 20261215000001），不接受该入参。`depth` 由 service 按父节点推导，**不接受前端直传**。集合树全局唯一（服务商运营库），条目挂叶子节点，路由用 `/?collection=<叶子id>`。

**封面图片文件链路**（上传真图片，区别于 URL/HTML 文本）：`POST /collections/:id/cover`（multipart `file`，服务端魔数嗅探只收 `image/*`，≤2MB）落盘到 `storage/vault/u/<ownerId>/collection-<id>/cover-<sha8>.<ext>`，写 `cover_type='image'`，cover 列存 `vaultfile:` 内部引用。**防堆积**：替换时旧上传文件必删（换成 URL/HTML/清空同样清理）；删集合时整个 `collection-<id>` 目录一并清理。树视图下发时内部引用翻译成 `GET /collections/:id/cover?v=<updatedAt>`（行更新时间做版本戳，换封面后 URL 自变逼浏览器重取），前端永远见不到 `vaultfile:` 前缀。

### 2.7 账号与设备

| 方法 | 路径                   | 说明                                                                                                 |
| ---- | ---------------------- | ---------------------------------------------------------------------------------------------------- |
| GET  | `/me`                  | 当前账号：`uid`/`username`/`email`/`avatar`/`displayName`/`appId`（纯账号，不下发 id / 角色 / 等级） |
| POST | `/avatar`              | 上传应用内头像（multipart `file`），写 `vault_user_profiles.avatar_override`                         |
| GET  | `/avatar`              | 鉴权下发当前头像文件流（vault 自有头像；未设过则回落共享账号头像）                                   |
| PUT  | `/profile`             | 更新应用内昵称 `{ displayName }`，写 `vault_user_profiles.display_name`                              |
| GET  | `/devices`             | 当前账号会话设备列表（框架 `session_tokens` 能力，无独立设备表）                                     |
| POST | `/devices/kick`        | 下线指定设备                                                                                         |
| POST | `/devices/kick-others` | 下线其它所有设备                                                                                     |

---

## 3. 重新开发一个积木的标准流程

1. **后端定义**：`POST /blocks` 写入 `{code, name, groupId, fieldSchema, fileSlots, specPrompt, sampleValues, version, protocol, sortOrder}`；或把定义加回 `seed/blocks.seed.json` 由启动种子同步（新 code 插入、被管理员改过的行不覆盖）。
2. **校验规则**：`fieldSchema` 是唯一真相源——照 §1.5 写字段声明，`other` 会按同一规则校验。三字段正交：`specPrompt` 只写语义、`fieldSchema` 定结构、`sampleValues` 给样例。
3. **前端 UI**：在 `vault/src/blocks/<code>/` 放 `manifest.json`（code/name/UI 元数据）+ `index.vue`（Vue 组件）；`src/blocks/index.ts` 自动发现，无需手写注册表。DB / API 不收 UI 字段。
4. **挂进模板**：`POST/PATCH /templates` 的 `blocks[]` 用 `blockCode` 引用它；模板详情会回填该积木的 `fieldSchema`/`fileSlots`/`specPrompt`。
5. **写条目验证**：`POST /items` 带该模板 `code` + 该积木的 `other`/`files`，确认校验通过、整单落库。

## 4. 数据来源与一致性

| 数据                    | 唯一来源                                          | 备注                                                                           |
| ----------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------ |
| 积木定义                | `vault_blocks` 表（种子仅启动时同步）             | UI 不进 DB                                                                     |
| 模板定义                | `vault_templates` + `vault_template_blocks`       | 无内置模板                                                                     |
| 条目 + 积木数据         | `vault_items` + `vault_block_values`              | 同事务写入，唯一键 `(item_id, template_block_id)`                              |
| 文件                    | `vault_files` + 物理存储                          | `block_values.files` 只存引用，URL 服务端生成                                  |
| role 定义 / MIME 白名单 | `vault_blocks.file_slots`（role + label + mimes） | DB 唯一真相源；taxonomy 聚合、上传校验同源；`utils/mime.js` 只做嗅探与前缀匹配 |
| 可见性 / 权限           | `access.service.js` + IAM 角色                    | service 层判据，路由挂码仅限管理面                                             |

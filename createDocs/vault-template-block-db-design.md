# Vault 模板 / 积木数据库重构设计

> 状态：设计定稿，待实现。决策日期：2026-12-13
> 决策：积木定义**全部数据库驱动** + 默认配置种子 + 启动自动同步；**旧数据废弃**，不写兼容迁移，重新开发。
> 关联任务：移除 kind 概念，模板即类别。

---

## 0. 核心概念分层（先分清"配方"和"内容"）

这是整个设计的地基。搞混这一层，表建出来会在多条内容复用同一模板时串数据。

| 层 | 回答的问题 | 存哪张表 | 谁写 |
|---|---|---|---|
| 积木定义层 | 提示词积木"有哪些字段、什么类型、允许什么文件" | `vault_blocks` | 开发者（种子）/ `vault_admin` |
| 模板定义层 | 这个模板"绑定哪几个积木、什么顺序" | `vault_templates` + `vault_template_blocks` | `vault_admin` |
| 内容实例层 | 某条内容的"提示词具体写了什么" | `vault_items` + `vault_block_values` | 普通用户 |

**关键推论**：`vault_block_values` 必须同时关联 `item_id` 和 `template_block_id`（模板里的积木位），不能只关联"积木 + 模板"。否则用户 A 和用户 B 用同一个模板建的两条内容会指向同一个数据行。

---

## 1. 表结构

### 1.1 `vault_blocks` — 积木定义表

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| `id` | BIGINT UNSIGNED | PK, AI | 主键 |
| `code` | VARCHAR(64) | NOT NULL, UNIQUE | 积木编码，小写字母/数字/短横线，2-64 位 |
| `name` | VARCHAR(80) | NOT NULL | 显示名 |
| `description` | VARCHAR(500) | | 说明 |
| `group_id` | VARCHAR(32) | | 分组 id |
| `field_schema` | JSON | NOT NULL | **`other` 的字段契约**（类型/必填/长度/枚举/数组上限）。由旧 `editor.fields` 演化；**下发给前端自动生成表单** |
| `sample_values` | JSON | | **格式参考**：一份符合 `field_schema` 的示例值（可选）。既作用户填空的预填样例，也作给 AI 的"参考格式"。写入时按同一 §2.3 校验，见 §2.4 / §2.5 |
| `file_slots` | JSON | NOT NULL | **允许的文件槽位声明**：`[{slot, role, label, mimes, accept, multiple, required}]`。`role` 是文件角色/URL 寻址键，`mimes` 是该角色的 MIME 白名单——**role 的定义权在此（DB 唯一真相源）**，不设 `mime.js` 预设闭集。不含真实文件 |
| `spec_prompt` | TEXT | | **生成规范·语义段**（原 `prompt.md`）：只写"要什么数据、怎么获取、怎么用"，**禁止内嵌字段清单或 JSON 示例**（那是 schema/sample 的职责）。供 `buildGenerationSpec()` 运行时拼装，见 §2.5 |
| `version` | INT | DEFAULT 1 | **schema 版本**；字段变更时递增 |
| `protocol` | INT | DEFAULT 1 | 沙箱通信协议版本 |
| `enabled` | BOOLEAN | DEFAULT true | 是否启用 |
| `sort_order` | INT | DEFAULT 100 | 排序 |
| `source` | VARCHAR(16) | | `builtin` / `custom`（积木保留：种子同步与 `installed` 推导口径） |
| `seed_hash` | VARCHAR(64) | | **种子内容哈希**：启动时用它判断该积木是否被管理员改过（见 §3） |
| `created_by` / `updated_by` / `deleted_by` | BIGINT UNSIGNED | | 审计人 |
| `created_at` / `updated_at` / `deleted_at` | DATETIME | | 创建/修改/软删时间 |

索引：`uk(code)`，`idx(enabled, sort_order)`，`idx(deleted_at)`。

> 🔴 **本表不含任何前端内容**：不存 `ui` / `renderer` / `display` / `code_html` / `display_html`。这些是展示层职责，打包在**前端积木注册表**（代码，见 §1.6），靠 `code` 与本表对应。理由：DB 里的 `code_html` / `display_html` 是"数据被篡改 → sandbox 执行任意内容"的攻击面，挪进前端代码后走正常构建与 code review。

### 1.2 `vault_templates` — 模板定义表

**删除**：`kind`、`slots`、`meta_fields`、`detail_sections`、`blocks`（全部下沉到关联表与积木契约）。
**类别来源**：独立的 `category` 列（文字说明，取代 kind）；`code` 是模板的唯一技术代码，两者分工不同，不可互相替代。

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| `id` | BIGINT UNSIGNED | PK, AI | |
| `code` | VARCHAR(64) | NOT NULL, UNIQUE | 模板**技术代码**（唯一、稳定、供程序/接口引用），不是类别 |
| `category` | VARCHAR(64) | NOT NULL | **类别文字说明**（取代 kind，如"网页复刻/提示词/数据集"）；与 code 分工不同，必须独立列 |
| `name` | VARCHAR(80) | NOT NULL | |
| `description` | VARCHAR(500) | | |
| `tags` | JSON | | 标签数组 `string[]`（≤20），模板自身的标签；新建条目时可继承 |
| `version` | VARCHAR(32) | DEFAULT '1.0' | 模板版本号 |
| `visibility` | ENUM('public','vip_only','admin_only') | DEFAULT 'public' | 三档可见性（同条目口径）；新建条目时可继承此默认值 |
| `ai_prompt` | TEXT | | **模板级语义提示词**：只写"这个模板整体要生成什么、各积木的顺序与协作关系"。**不再内嵌各积木的生成规范**——那些由各积木的 `buildGenerationSpec()` 运行时按 `vault_template_blocks.sort_order` 顺序拼接，见 §2.5 |
| `enabled` | BOOLEAN | DEFAULT true | |
| `sort_order` | INT | DEFAULT 100 | |
| `created_by` / `updated_by` / `deleted_by` | BIGINT UNSIGNED | | 创建/修改/删除人 user.id（🔴 作者身份由 `created_by` 表达，**不再单独存 `author` 文本**，避免双写漂移；显示名走关联 User 取） |
| `created_at` / `updated_at` / `deleted_at` | DATETIME | | 创建/修改/软删时间（模型 `timestamps:true` + `underscored:true` 自动生成并显式声明） |

索引：`uk(code)`，`idx(enabled, sort_order)`，`idx(deleted_at)`。

> 🔴 **模板表同样不存 UI**：`editor_ui` / `display_ui` 已删除。展示层归**前端积木注册表**（§1.6），模板级的布局/比例差异走 `vault_template_blocks.config`（§1.3），与积木表"前端内容不进 DB"同一原则，从源头消除 DB 内容被篡改影响渲染的攻击面。

**身份/发布字段直接作为模板列**（`tags` / `version` / `visibility`，作者身份由 `created_by` 表达），不再包在 `defaults` JSON 里。新建条目时后端读这几列作为 `items` 的初始值（用户可改）。这几列不做积木结构化数据、不放 `cover.url`（cover 由文件积木投影，写过会双写漂移），也不进查询热路径。

---

### 1.3 `vault_template_blocks` — 模板绑定积木位（新增关联表）

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| `id` | BIGINT UNSIGNED | PK, AI | |
| `template_id` | BIGINT UNSIGNED | FK → templates.id | |
| `block_id` | BIGINT UNSIGNED | FK → blocks.id | |
| `sort_order` | INT | | 该积木在本模板里的显示顺序 |
| `enabled` | BOOLEAN | DEFAULT true | **停用而非删除**（有数据的积木位不能删，见 §4） |
| `config` | JSON | | 模板级覆盖（覆盖积木 display 的 ratio/layout 等，不改 field_schema） |
| `created_by` / `updated_by` / `deleted_by` | BIGINT UNSIGNED | | |
| `created_at` / `updated_at` / `deleted_at` | DATETIME | | |

索引：`uk(template_id, block_id)`，`idx(template_id, sort_order)`。

### 1.4 `vault_items` — 内容条目

**删除**：`kind`、`meta`、`slot_contents`、`status`（archived 语义统一并入 `deleted_at`）。类别来自 `template_id`。
**新增冗余**：`search_text` 仍需可被积木数据搜索 → 写 `block_values` 时把其中**可搜索文本字段**扁平化后**同步更新 `items.search_text`**（避免跨表 LIKE）。采用**白名单**（非全量）：只收 `field_schema` 里 `searchable !== false` 且 `type ∈ {string, text}` 的字段值；JSON/对象/数字/布尔/文件 URL 一律不进，避免结构噪声与索引膨胀。详见下方 `flattenSearchText()`。

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` / `public_id`(UK) / `owner_id` | | 沿用 |
| `template_id` | BIGINT UNSIGNED, FK | 选用的模板（类别唯一来源） |
| `title` / `summary` / `tags` / `collection_id` / `visibility` | | 沿用（删除 `status`） |
| `search_text` | TEXT | 扁平化文本，**仅含白名单文本字段**（见下方函数） |
| `file_count` / `total_bytes` / `access_count` | | 沿用（冗余统计） |
| `created_by` / `updated_by` / `deleted_by` | | |
| `created_at` / `updated_at` / `deleted_at` | | 统一用 `deleted_at`（取代原 `status=archived`，见 §4.6） |

索引：`uk(public_id)`，`idx(owner_id, template_id)`，`idx(owner_id, updated_at)`，`idx(deleted_at)`。

**`flattenSearchText()`（服务端纯函数，可单测）**——写/改 `block_values` 时调用，重算整条 item 的 `search_text` 并与 `block_values` 同事务更新：

```js
function flattenSearchText(blockValues, blocksById) {
  const chunks = [];
  for (const bv of blockValues) {
    const schema = blocksById.get(bv.blockId)?.field_schema ?? [];
    for (const f of schema) {
      if (f.searchable === false) continue;
      if (f.type !== 'string' && f.type !== 'text') continue; // 白名单：仅文本
      const v = bv.other?.[f.key];
      if (typeof v === 'string' && v.trim()) chunks.push(v.trim());
    }
  }
  return chunks.join('\n').slice(0, 20000); // 上限，防超大文本撑爆索引
}
```

🔴 **为何白名单而非全量**：全量会把 JSON 结构、字段名、数字/布尔、文件 URL 都塞进全文索引——噪声大（code-snippet / JSON 积木动辄几千字）、膨胀快、命中失真。白名单只收真正可能被搜的文本正文，索引小且命中准。新增积木若需搜某文本字段，确保该字段在 `field_schema` 里 `type` 为 `string`/`text`（默认进），特殊不搜的显式 `searchable:false`。

### 1.5 `vault_block_values` — 积木实例数据表（用户设想的"数据表"）

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| `id` | BIGINT UNSIGNED | PK, AI | |
| `item_id` | BIGINT UNSIGNED | FK → items.id | **属于哪条内容** |
| `template_block_id` | BIGINT UNSIGNED | FK → template_blocks.id | 对应模板里的哪个积木位（隐含模板+积木） |
| `other` | JSON | NOT NULL | 结构化字段数据，**按 `blocks.field_schema` 校验** |
| `files` | JSON | NOT NULL | 文件槽位引用 `[{slot, role, index, name, mime, size, url}]`；**url 由服务端生成**，物理文件仍在 `vault_files` |
| `enabled` | BOOLEAN | DEFAULT true | |
| `created_by` / `updated_by` / `deleted_by` | BIGINT UNSIGNED | | |
| `created_at` / `updated_at` / `deleted_at` | DATETIME | | |

索引：`uk(item_id, template_block_id)`，`idx(item_id)`，`idx(deleted_at)`。

> **为什么 `files` 存引用而不是物理文件**：项目已有 `vault_files` 提供 role 多文件、sha256 去重、鉴权下发、URL 生成、审计一整套机制。积木表里直接存 `{name,url,type}` 会绕过鉴权（URL 直接暴露）、丢掉去重、引入路径穿越风险。`files` 只记"该积木位引用了哪些 role + 槽位"，URL 由服务端按 `(item_id, role, index)` 生成。

### 1.6 前端积木注册表（不是表，是前端代码）

积木的**展示层**不进 DB，打包在前端代码里，按 `code` 与 `vault_blocks` 对应：

| 注册项 | 说明 |
|---|---|
| `code` | 与 `vault_blocks.code` 对应 |
| `Editor` 组件 | 专属编辑 UI；缺省 → 按 `field_schema` 自动生成的通用表单 |
| `Renderer` 组件 | 专属显示 UI；缺省 → 通用字段/JSON 展示 |
| `display` 默认值 | 布局 / ratio / theme 等默认展示参数 |
| `codeHtml` / `displayHtml` | sandbox 片段（如需），写在前端代码里，**永不进 DB** |

🔴 **降级约定（防静默失败）**：前端按 `code` 查注册表——查到用专属组件，查不到用**通用兜底组件**（按 `field_schema` 生成表单 + 通用展示），dev 环境告警"积木 X 无前端组件"。DB 新增积木不会白屏。

🔴 **"安装"语义变更**：前端组件随包发布、天然可用，无"安装"动作。后端积木定义启动时种子同步（§3），管理员只做"编辑契约 / 启用停用"。管理界面须提示"该积木无前端组件，将用通用渲染"。

🔴 **展示配置落点**：`blocks.ui` / `blocks.display` 从 DB 移除；默认值在前端注册表组件里，实例级差异由 `vault_template_blocks.config` 覆盖（前端组件读 config）。

> **安全收益**：DB 不再存 `code_html` / `display_html`，消除"DB 内容被篡改 → sandbox 执行任意 HTML/JS"的攻击面；前端代码走正常构建与 code review。`spec_prompt`（纯文本、只写语义、参与 §2.5 运行时生成规范拼装、不参与渲染）按数据属性**保留在 DB**，可在管理界面编辑。

### 1.7 绑定关系、查询路径与索引（是否会慢）

**绑定是主动声明，不是被动反查**：模板通过 `vault_template_blocks` 明确写入"本模板绑定哪些积木 + 各自 sort_order"。新建条目时，后端读该模板的绑定列表 → 逐块生成空的 `block_values` → 前端按 `sort_order` 渲染编辑表单。积木不会"自己冒出来"，前端也不会去扫所有积木。

**查询路径全是点查 / 索引查，不会慢**：

| 场景 | SQL 路径 | 用的索引 | 复杂度 |
|---|---|---|---|
| 查某模板绑定了哪些积木 | `template_blocks WHERE template_id=?` | `uk(template_id, block_id)` / `idx(template_id, sort_order)` | O(命中行数)，个位数 |
| 查某条内容的积木数据 | `block_values WHERE item_id=?` | `uk(item_id, template_block_id)` 前缀 | O(命中行数) |
| 查单个积木定义 | `blocks WHERE code=?` | `uk(code)` | O(1) |
| 模板列表 / 积木列表 | 全表（启用+排序）分页 | `idx(enabled, sort_order)` | 只走启用行 |

🔴 **这些索引在建表迁移里一次性建好**（§1.1–§1.5 已逐表列出），无需事后补。**没有跨表 JOIN 大表**、没有 LIKE 全扫——积木定义和模板定义在创建条目时点查一次即可，内容详情按 `item_id` 走唯一索引前缀。唯一可能膨胀的是 `search_text`（§1.4），已扁平化到 `items` 单表，避免跨表 LIKE。

**一共 5 张核心表**：

| # | 表 | 作用 | 数量级 |
|---|---|---|---|
| 1 | `vault_blocks` | 积木定义（契约） | 十几个 |
| 2 | `vault_templates` | 模板定义 | 几十个 |
| 3 | `vault_template_blocks` | 模板↔积木绑定位 | 模板数 × 每模板积木数（几十~几百） |
| 4 | `vault_items` | 内容条目 | 用户内容量（最大） |
| 5 | `vault_block_values` | 每条目每积木的数据 | 条目数 × 积木数（最大） |

另有既有的 `vault_files`（文件物理/鉴权）不在本次新建范围内，继续复用。

### 1.8 完整示例（一个积木 + 一个模板 + 一条数据）

以"复刻提示词"场景为例，展示三张表各一行如何串起来（文件字段省略，聚焦数据契约）。

**(1) 积木 `vault_blocks`**：

```json
{
  "code": "layout-prompt",
  "name": "提示词积木",
  "description": "复刻目标产物的生成提示词",
  "group_id": "layout",
  "field_schema": [
    { "key": "prompt", "type": "text", "label": "复刻提示词", "required": true, "maxLength": 8000 },
    { "key": "tech", "type": "array", "label": "技术栈", "itemType": "string", "values": ["vue3", "react", "node"], "maxItems": 20 }
  ],
  "sample_values": { "prompt": "请按以下结构复刻：\n1. 顶部导航 ...", "tech": ["vue3"] },
  "spec_prompt": "需要用户提供用于复刻目标产物的提示词，说明期望的视觉与交互；tech 用于标注实现技术栈。",
  "file_slots": [{ "slot": "reference", "accept": "image/*", "multiple": true, "required": false }]
}
```

**(2) 模板 `vault_templates`**（绑定两个积木，顺序 prompt → structure）：

```json
{
  "code": "web-clone",
  "name": "网页复刻模板",
  "category": "layout",
  "description": "按提示词 + 结构规格复刻一个网页",
  "visibility": "public",
  "tags": ["网页复刻"],
  "created_by": 7,
  "version": "1.0",
  "ai_prompt": "这是一个网页复刻任务：先按提示词积木明确目标，再按结构积木拆解规格。",
  "enabled": true,
  "sort_order": 100
}
```

**(3) 模板绑定 `vault_template_blocks`**（两行，决定"显示哪些积木、什么顺序"）：

```json
[
  { "template_id": 1, "block_id": 1, "sort_order": 10, "enabled": true, "config": {} },
  { "template_id": 1, "block_id": 2, "sort_order": 20, "enabled": true, "config": { "ratio": "1:1" } }
]
```

**(4) 内容 `vault_items` + 数据 `vault_block_values`**（一条内容，两块数据）：

```json
{
  "item": { "public_id": "IT-8f3a...", "template_id": 1, "title": "某官网首页复刻", "visibility": "public", "tags": ["网页复刻"] },
  "block_values": [
    {
      "item_id": 100,
      "template_block_id": 1,
      "other": { "prompt": "复刻某官网首页：深色顶栏 + 三栏卡片 ...", "tech": ["vue3"] },
      "files": [{ "slot": "reference", "role": "image", "index": 0, "name": "ref.png", "mime": "image/png", "size": 204800, "url": "<服务端生成>" }]
    },
    {
      "item_id": 100,
      "template_block_id": 2,
      "other": { "layout": "grid", "ratios": { "header": "1:8", "cards": "3:4" } },
      "files": []
    }
  ]
}
```

串起来的链路：`vault_items(template_id=1)` → `vault_template_blocks(template_id=1)` 得到两块绑定 → 每块的 `block_id` 去 `vault_blocks` 取 `field_schema`/前端注册表的组件 → 该块的 `block_values(template_block_id=…, item_id=100)` 取 `other` 填进表单。

### 1.9 层级路径（前端开发>组件>动效>卡片滑动）与路由绑定

用户希望条目挂在多级路径下、路径对应前端路由、且查询快。**结论：复用既有 `vault_collections` 集合树，不新建分类表、不用 `vault_items.category` 存路径。**

**为什么用集合树而不是 category / template**：`category` 是模板的**文字类别说明**（扁平、给展示用），`template_id` 决定**内容结构**——二者都不该承载"前端开发>组件>动效>卡片滑动"这种**组织路径**。集合树（`vault_collections.parent_id`）本就是干这个的，且项目已有完整交互（`?collection=<id>` 下钻 + 面包屑 `collectionPath()` + `subtreeIds()` 展开子树）。

**层级深度**：现有集合树**最多三层**（depth 0/1/2）。用户例子是四层，两种解法：
- **首选**：改 service 层上限为 4 层（`depth 0..3`），DB 无 ENUM 约束、只改校验常量，**零迁移**；
- 若坚持三层：把"前端开发>组件"合并为一层（如"前端组件"），路径变三层。

**绑定方式（三层对齐）**：

| 层 | 载体 | 说明 |
|---|---|---|
| 路径结构 | `vault_collections`（parent_id 树） | 一个节点 = 路径的一段（前端开发 / 组件 / 动效 / 卡片滑动） |
| 条目归属 | `vault_items.collection_id` | 只挂**叶子节点**（卡片滑动），不挂中间节点——避免一条内容在多个层级重复出现 |
| 路由 | `/?collection=<叶子id>` | **不改路由表**：library 页读 query 下钻，面包屑由 `collectionPath(id)` 现算 |

🔴 **不给每段路径建独立路由**（`/frontend/component/motion/card-slide` 这种）：会让"路径改名/挪动"直接导致 URL 失效，且路由表要跟着数据动。用 `?collection=<稳定 id>` 挂叶子节点，改名不影响链接。

**查询性能（点查 + 索引，无递归）**：

| 场景 | 做法 | 索引 |
|---|---|---|
| 点"卡片滑动"看条目 | `items WHERE collection_id = 叶子id` | `idx_vault_items_owner_collection(owner_id, collection_id)` ✅ 本次已补 |
| 点"动效"看整棵子树 | 前端 `subtreeIds(node)` 展开 id 串 → `collection_id IN (...)` | 同上；id 串上限 200 |
| 面包屑 | `collectionPath(id)` 一次读表按 parent_id 回溯 | `idx_vault_collections_owner_parent_sort` ✅ 既有 |
| 分类树+计数 | `GET /catalog` 一次返回（前端本地下钻） | 同上 |

🔴 **关键取舍**：条目**只挂叶子**，所以"点中间节点看子树"用 `IN (子树id)` 而非给每条 item 冗余存整条路径（path 字符串）。后者查询快但改名要全表更新、且易漂移——`subtreeIds` 在前端本地算，成本可忽略（树节点几十个）。

**存储示例**（路径四层 → 只挂叶子）：

```json
{
  "collections": [
    { "id": 1, "parent_id": null, "name": "前端开发", "depth": 0 },
    { "id": 2, "parent_id": 1, "name": "组件", "depth": 1 },
    { "id": 3, "parent_id": 2, "name": "动效", "depth": 2 },
    { "id": 4, "parent_id": 3, "name": "卡片滑动", "depth": 3 }
  ],
  "item": { "public_id": "IT-8f3a...", "collection_id": 4, "title": "卡片滑动模板" }
}
```

- 点"卡片滑动"：`GET /items?collection=4` → `idx_vault_items_owner_collection` 点查。
- 点"动效"：前端 `subtreeIds(node3) = [3,4]` → `GET /items?collection=3,4` → 同一索引 `IN` 查。
- 面包屑：`collectionPath(4) = 前端开发 / 组件 / 动效 / 卡片滑动`，由 `collectionPath()` 现算。

**按需的进一步优化（当前不需要，备注备查）**：若子树查询成为瓶颈，可给 `vault_collections` 加 `path` 物化列（`/1/2/3/4/`）+ `idx(path)` 前缀查代替 `IN`；但这是"改名要级联更新子树 path"的取舍，当前规模（几十节点）不值得。

---

## 2. `field_schema` 契约（积木约束输入格式的核心）

由旧 `manifest.json → editor.fields` 演化，作为 `other` 的唯一校验依据。

### 2.1 类型闭集

`string` / `text`(textarea) / `number` / `boolean` / `color` / `enum` / `array` / `object` / `json` / `file`

### 2.2 字段声明格式

```json
{
  "key": "ratios",
  "type": "json",
  "label": "比例表",
  "required": false,
  "hint": "元素 / size / note 数组",
  "maxLength": 8000,
  "values": ["a", "b"],
  "itemType": "string",
  "fields": { "...": "..." },
  "multiple": false,
  "searchable": true
}
```

`searchable` 省略时按类型自动判断：`string` / `text` 默认进全文索引，其余类型默认不进；显式 `false` 可关掉（例如短枚举、ID 类字段不希望被搜到）。见 §1.4 的 `search_text` 扁平化。

### 2.3 校验规则（服务端纯函数，必须有单测）

1. **白名单**：`other` 的键必须都在 `field_schema` 声明的 key 里，未知键拒绝。
2. **原型污染**：显式拒绝 `__proto__` / `constructor` / `prototype` 作为键（含嵌套）。
3. **类型**：按 `type` 严格校验；`enum` 必须命中 `values`。
4. **上限**：字符串 ≤ 8000 字；数组 ≤ 200 项；嵌套深度 ≤ 3；`other` 顶层键数 ≤ 200。
5. **必填**：`required` 字段缺失或空值拒绝。
6. **version**：`field_schema` 每次结构变更递增 version；只允许"加字段/放宽"，删字段或改类型必须走迁移（见 §4）。

### 2.4 用户填空模板（填空骨架 / 内容模板）

用户要"建一个模板 JSON、填这个模板来写积木数据"。落到本设计里，**不建新表、不建独立文件类型**，而是两种已有能力的组合：

**(A) 填空骨架：从 `field_schema` 自动派生，不存**

`getBlockFillTemplate(code)`：读积木的 `field_schema`，为每个字段生成带空值占位的 JSON——前端据此渲染编辑表单，用户填完即 `block_values.other`。这是"表单即模板"，骨架本身**不落库**（schema 变了骨架自动跟着变，零漂移）。

```js
getBlockFillTemplate({ field_schema }) // → { prompt: "", tech: [], ratios: [] }
```

**(B) 内容模板：预填了值的骨架，可选，落在 `field_schema` 旁**

如果用户想保存"标准写法"复用（例：提示词积木的常见提示词），存一份预填值即可，**复用 `vault_blocks` 的一个 JSON 列 `sample_values`**（不建新表）。前端在填空骨架上叠加 `sample_values` 作为默认值，用户基于它改。

```json
{
  "field_schema": [ ... ],
  "sample_values": { "prompt": "请按以下结构复刻：\n1. ...", "tech": ["vue3"] }
}
```

🔴 **关键约束**：`sample_values` 只是 `other` 的**一份预填值**，写入时和用户输入走**完全相同的 §2.3 校验路径**（同一 function、同一 schema）。绝不允许"模板内容免校验"——否则一份坏模板会让所有基于它创建的条目都写失败或写进脏数据。

🔴 **不是"模板表"**：这里的"模板"是积木级的数据样例，与 `vault_templates`（内容结构模板：绑定哪些积木）是两个正交概念。前者填 `other` 的值，后者决定有哪些积木位。命名上区分：积木的叫 `sample_values`，内容结构模板叫 `vault_templates`。

### 2.5 生成规范：三字段正交 + 运行时拼装

用户指出的重复：`prompt` 里既写"要什么数据"，又写"什么格式"，还内嵌一份 JSON 示例；而 `sample_values` 是格式、`field_schema` 是结构——同一件事说了三遍。定稿原则：**一个事实只存一处**。

| 字段 | 职责 | 回答的问题 | 消费方 |
|---|---|---|---|
| `spec_prompt` | 语义 | 要什么数据、怎么获取、怎么用 | AI（生成规范的语义段） |
| `field_schema` | 结构 | 有哪些字段、什么类型、必填/上限 | 校验器 + 前端表单（**唯一真相源**） |
| `sample_values` | 参考格式 | 一份填好的样子长什么样 | AI（few-shot）+ 用户预填 |

🔴 **红线**：`spec_prompt` 禁止写字段清单、禁止内嵌 JSON 示例、禁止列举枚举值——这些分别归 `field_schema` 和 `sample_values`。这样"改意图只动 prompt、改结构只动 schema、改样例只动 sample"，互不牵连、不会漂移。

**生成规范不落库**，运行时拼装：

```js
// src/app/vault/utils/generation-spec.js（纯函数，可单测）
function describeSchema(field_schema) {
  // field_schema → 紧凑字段清单："prompt:string(required,<=8000), tech:array<string>(<=20), ..."
}

function buildGenerationSpec(block) {
  const parts = [block.spec_prompt?.trim()].filter(Boolean);
  if (block.field_schema?.length) parts.push('输出字段：' + describeSchema(block.field_schema));
  if (block.sample_values != null) parts.push('参考格式：' + JSON.stringify(block.sample_values));
  return parts.join('\n\n');
}
```

**模板级拼装**（按 `vault_template_blocks.sort_order` 顺序）：

```js
function buildTemplateGenerationSpec(template, blocksById, templateBlocks) {
  return [
    template.ai_prompt?.trim(),
    ...templateBlocks
      .slice()
      .sort((a, b) => a.sort_order - b.sort_order)
      .map(tb => buildGenerationSpec(blocksById.get(tb.block_id)))
  ].filter(Boolean).join('\n\n');
}
```

收益：

- 三处重复消除，任一事实只改一处。
- 积木 schema 升级后，所有引用它的模板**自动**拿到新规范，不必逐个改模板文本。
- 同一积木被多个模板复用时规范天然一致。
- `getBlockFillTemplate()`（§2.4）也只读 `field_schema` + `sample_values`——空骨架来自 schema、预填来自 sample，与生成规范共用同一真相源。

---

## 3. 默认配置与启动自动同步

### 3.1 默认配置

- 文件：`src/app/vault/seed/blocks.seed.json`
- 内容：当前仅保留 `file-block` 一个积木；旧 15 个积木（`any-file` / `audio` / `card-flow` / `code-snippet` / `document` / `image-preview` / `layout-files` / `layout-meta` / `layout-overview` / `layout-prompt` / `layout-specbar` / `layout-structure` / `markdown` / `model3d` / `video`）备份于 `createDocs/vault-blocks-backup/`，待逐个重新开发后写回种子。**种子只取数据契约部分**（`code/name/description/group_id/field_schema/file_slots/sample_values/version/sort_order/spec_prompt`），**`display.html` / `codeHtml` / `ui` / `display` / `renderer` 不进种子**（它们是前端组件目录 `vault/src/blocks/<code>/` 的职责）。
- **模板没有种子**：`vault_templates` 完全由 DB / 管理接口维护（一行模板 = 一个类别）；模板表已删 `source` / `seed_hash` 列。

### 3.2 同步服务

`src/app/vault/services/seed-sync.js`，纯函数 + 宿主职责分离：
- `computeSeedHash(seedEntry)`：对种子内容做稳定 JSON 序列化后 sha256。
- `syncSeeds({ blocks, templates })`：在单个 DB 事务内按 code upsert。

### 3.3 同步策略（幂等 + 不覆盖管理员改动）

> 同步只针对**积木**（`vault_blocks`，`source='builtin'` + `seed_hash`）；模板表已删 `source`/`seed_hash`，没有任何种子同步或内置模板。

| 情形 | 动作 |
|---|---|
| DB 无此 code | 插入种子行，`seed_hash` = 本次哈希 |
| DB 有此 code 且 `seed_hash` 与种子一致（未被改过） | 用种子覆盖更新（跟随版本升级） |
| DB 有此 code 且 `seed_hash` 不一致（管理员改过） | **保留 DB 值**，只更新 `seed_hash` 为新种子哈希？→ 不更新，留待管理员手动合并 |
| 种子里已删除、DB 中仍存在且 `source='builtin'`（仅积木） | 软删（`deleted_at`）；若被 `template_blocks` 引用则只标记不删 |

### 3.4 启动时序（关键）

加载器顺序：`06-models → 07-keys → 08-api → 10-apps`。
种子同步必须放在 **models 之后、api 之前**，新增 loader `06b-seed`：此时模型已注册、DAO 可用，API 收到的第一个请求一定能查到积木。

- 文件：`src/framework/lifecycle/loader/registry/06b-vault-seed.js`
- **DB_SYNC=true 之后**执行（表已存在）；生产环境同样执行（幂等）。
- 同步失败：记 error 但**不阻断启动**（功能降级为"积木列表为空"，可运维介入）；或按项目惯例 fail-fast——建议 warn + 继续，避免种子格式问题导致整个服务起不来。

### 3.5 前端改造

- 删除前端对 manifest / `builtinTemplates` 的所有读取。
- 积木列表、模板列表一律走 `GET /api/vault/v1/blocks`、`GET /api/vault/v1/templates`（后端只读 DB）。
- 移除 `installed` / `dbId` / `overridden` / `fileName` 等"内置叠加"概念字段。

---

## 4. 事务与关联性（用户重点关注）

1. **建条目**：`items` + N 条 `block_values` 在**同一个 DB 事务**里；任一积木的 `other` 校验失败 → 整单回滚。这是"积木没存进去，模板也撤销"的正确落点（模板本身不改，撤销的是本次条目写入）。
2. **文件是非事务资源**：DB 事务提交后再落盘；落盘失败 → 补偿删除已写 DB 行 + 已落文件。沿用现有 `remove()` 的"先删行→再软删→最后删盘"顺序。
3. **模板改积木绑定**：已被 `block_values` 引用的积木位**禁止删除**，只能 `enabled=false`（老条目读得到，新条目不再填）。
4. **schema 变更**：`version` 递增；破坏性变更（删字段/改类型）必须写迁移脚本转换已有 `block_values.other`，否则老数据打不开。
5. **删条目**：软删 `items` + 对应 `block_values`，最后删物理文件。
6. **软删除统一（§4.6）**：所有表用 `deleted_at`，所有查询默认过滤 `deleted_at IS NULL`。**`vault_items.status` 列删除**——原 `status=archived`（归档）语义统一并入 `deleted_at`：归档即设 `deleted_at`，不再保留 status 列；恢复即清空 `deleted_at`。其它表本无 status，一律只有 `deleted_at`。

---

## 5. 安全性

1. **前端展示内容不进 DB**：`code_html` / `display_html` / UI 组件作为前端代码打包，走构建与 code review（§1.6）；DB 里根本没有这些字段，从源头消除"数据篡改 → sandbox 执行任意内容"的攻击面。若前端仍用 sandbox iframe 渲染代码段，iframe 严格 CSP 的红线不变。
2. **`field_schema` 白名单校验 + 原型污染防护**（§2.3）。
3. **文件 URL 一律服务端生成**：`block_values.files` 只接 role/slot，不接路径；防目录穿越与 SSRF。
4. **MIME 服务端嗅探**：不信任客户端 `Content-Type`（沿用现有上传链路）；`file_slots.accept` 在服务端校验。
5. **权限三层分明**：积木定义 / 模板定义 = `vault_admin`；条目及 `block_values` = owner 本人（或 public 只读，沿用现有读判据）。
6. **payload 上限**：`other` 顶层键数/字符串长度/数组长度/深度均设限（§2.3）。
7. **HTML/Markdown 渲染转义**：防存储型 XSS；sandbox iframe 用 `srcdoc` + 严格 CSP。
8. **审计**：所有写操作记 `created_by` / `updated_by` / `deleted_by`。

---

## 6. API 契约变更

| 接口 | 变更 |
|---|---|
| `GET /taxonomy` | 删 `kinds` 与 `axes.kind`；保留 `roles` / `varsContract` / `writeFlow` / `limits`；`builtinTemplates` 改为从 DB 模板列表取 |
| `GET /templates` | 只读 DB；返回 `blocks`（来自 `vault_template_blocks`）；无 `source`/`overridden`/`fileName` |
| `GET /blocks` | 只读 DB；移除 `installed`/`dbId`/内置叠加概念 |
| `POST /items` | `templateCode`/`template_id` **必填**；去掉 `kind`；新增 `blocks:[{blockCode, other, files}]` |
| `GET /items/:id` | 返回 `blocks:[{code, name, other, files}]`；去掉 `meta.blocks` 双读、`missingRequiredRoles`（role 必需项改由模板 `file_slots.required` 表达） |
| `PATCH /items/:id` | 局部更新某个积木位：`blocks:[{blockCode, other?, files?}]` |
| `search` / `manifest` / `catalog` | 过滤/分组字段从 `kind` 改为 `template_id`；`catalog.kindCounts` → `templateCounts` |

---

## 7. 废弃策略（旧数据不迁移）

- 不写 `meta.blocks` → `block_values` 的数据迁移脚本。
- 旧 `vault_items.kind` / `meta` / `slot_contents` 列在新版代码中**不再读写**；是否物理删列由后续迁移决定（设计上倾向删除）。
- 旧 `blocks/<code>/manifest.json` / `prompt.md` 只作为**一次性数据契约种子来源**，生成 `blocks.seed.json` 后不再被运行时读取。`display.html` / `codeHtml` / `ui` / `display` / `renderer` 一次性迁移为**前端积木注册表代码**，不再是运行时数据。
- 旧前端 `meta-blocks.ts` 的双读逻辑整体删除，改为从 `item.blocks[]` 读。

---

## 8. 开发任务拆分（建议顺序）

1. **迁移**：建 5 张表 + 索引（1 个迁移文件）。
2. **模型**：`VaultBlock` 改造、`VaultTemplate` 改造、`VaultTemplateBlock`、`VaultBlockValue` 新增、`VaultItem` 改造。
3. **种子**：生成 `blocks.seed.json`（15 个积木） + `seed-sync.js` + loader `06b-vault-seed.js`。
4. **DAO**：`template-block.dao.js`、`block-value.dao.js`；改造 `block.dao` / `template.dao` 去掉 builtin 叠加。
5. **校验与规范**：纯函数模块 `field-schema.js`（`validateOther` + `getBlockFillTemplate`）、`generation-spec.js`（`describeSchema` + `buildGenerationSpec` + `buildTemplateGenerationSpec`）+ 单测（真实加载被测代码，禁手写常量自测）；三者均以 `field_schema` 为唯一真相源，`sample_values` 复用 `validateOther` 同路径校验。
6. **Service**：`block.service` / `template.service` / `item.service` 按新表改造；建条目事务。
7. **API**：按 §6 改契约与 schema。
8. **前端**：`api/types.ts` 类型、`stores/`、`views/create`、`views/item`、`views/library`、各主题版式；**新建前端积木注册表**（各积木 Editor/Renderer/display 默认值/codeHtml，按 code 索引，含通用兜底组件）。
9. **验收**：后端 Jest（Node 24 + `--experimental-vm-modules`）+ `vue-tsc -b` + `vite build`；产物同步到 `webapps/vault/`。

---

## 9. 原待确认项（均已定稿）

| 项 | 结论 | 落点 |
|---|---|---|
| `category` 是否独立列 | **需要独立列**。`code` 是模板技术代码（唯一、稳定、供程序引用），`category` 是类别文字说明（取代 kind），两者分工不同、不可互相替代；`category` 设为 NOT NULL | §1.2 |
| `search_text` 扁平化策略 | **白名单**（非全量）。只收 `field_schema` 中 `searchable !== false` 且 `type ∈ {string, text}` 的字段值，用 `flattenSearchText()` 纯函数产出，上限 20000 字；JSON/数字/布尔/文件 URL 不进 | §1.4 + §2.2 |
| 软删统一 | **统一用 `deleted_at`**，删除 `vault_items.status` 列，`archived` 语义并入 `deleted_at`（设=归档，清空=恢复） | §1.4 + §4.6 |

---

## 10. vault 用户档案与权限系统重设计

> 用户要求：重设计 vault 用户关联表，存"用户关于此 app 的内容"（统计数据 / 偏好设置 / 会员信息 / 资料展示），并完善权限系统，学习其他 app 建权限角色表。

### 10.1 现状与关键判断

| 现状 | 说明 |
|---|---|
| 无 vault 自己的用户资料表 | 昵称/邮箱/头像走**共享 `User` 表**（多应用共享），vault 只读写 username/avatar/email，禁碰 bio/city/gender/age（那是 pose_craft 的资料） |
| `vault_devices` 是唯一用户关联表范式 | 按 owner_id 收口、只镜像本应用会话（见 §10.1 引述） |
| 角色**已在 IAM 体系** | `iam_role.app_id='vault'` 三档（vault_member=10 / vault_vip=50 / vault_admin=80，`permission/roles.js` 声明）；授权走 `iam_user_role`；`config.js` 的 `default_role:'vault_member'` 自动授予新用户 |
| 权限判据散落 | owner 归属 + `roles.includes('vault_admin')` 散在各 service（item.service.js 多处），无统一收口 |
| 权限码体系缺失 | vault 只有 `permission/roles.js`（三档会员身份、空 policy），**没有 `permission/index.js`**。管理类路由（模板/积木）没有权限码可挂，只能靠 service 里的 `roles.includes('vault_admin')` 字符串硬判 |

🔴 **核心判断（已修正）**：**不重复造 IAM 角色定义表**。`iam_role` + `iam_user_role` 已经是"其他 app 的权限角色表"范式，vault 的会员等级就在里面。但**权限码必须按 notice 的方式建**——`permission/index.js` 用 `createPermissionRegistry('vault', ...)` 声明，import 期自动注册，管理端 `/admin/iam/v1/actions/dictionary` 直接可取。此前"不建权限码、命名空间钉在 admin"的结论是错的，详见 §10.3。

🔴 **权限自动注册链路（源码实证）**：

| 环节 | 位置 | 行为 |
|---|---|---|
| ① 自动加载 | `framework/lifecycle/loader/registry/10-apps.js` | `existsSync(permission/index.js)` ⇒ `await import()`，与 `roles.js` 分别检查 |
| ② 自动注册 | `framework/security/pbac/index.js#createPermissionRegistry` | import 期 `definePermissionMeta({domain,name,actions})` 压入 `actionMetaRegistry` |
| ③ 获取端口 | `api/admin/iam/v1/iam.js#listPermissionDictionary` | `GET /admin/iam/v1/actions/dictionary` 返回全量 `actionMetaRegistry` |
| ④ 上报端口 | `api/admin/oauth21/v1/oauth21.js#syncPermissions` | `POST /admin/oauth21/v1/permissions/sync`（`PermissionDao.syncAppPermissions`） |
| ⑤ 路由判定 | `api/guard.js#requirePermission` | `allowRoles` / `requirePermission` 走 PBAC，notice 全仓 30+ 处 |

**vault 无权限域冲突**：全仓已注册域为 `admin`/`guard`/`notice`/`oauth21`/`user`，`vault:*` 权限码与 `domain:'vault'` 均未被占用。

### 10.2 `vault_user_profiles` — 用户应用内档案表（新增，一用户一行）

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| `id` | BIGINT UNSIGNED | PK, AI | |
| `user_id` | BIGINT UNSIGNED | NOT NULL, UNIQUE | 归属用户 `User.id`（数字主键，非 uid） |
| `display_name` | VARCHAR(80) | | vault 内展示昵称（与共享 User.username 隔离，不改共享表） |
| `bio` | VARCHAR(500) | | vault 内个人简介（不碰共享 User.bio） |
| `avatar_override` | VARCHAR(500) | | vault 内头像覆盖；空 = 用共享 User.avatar |
| `preferences` | JSON | NOT NULL | **偏好设置**：`{defaultTemplateCode, pageSize, theme, layout, ...}` |
| `stats` | JSON | NOT NULL | **统计数据**：`{itemCount, fileCount, totalBytes, collectionCount, accessCount}`（冗余，异步重算） |
| `member_tier` | VARCHAR(32) | DEFAULT 'vault_member' | **会员信息**：当前档位 code（镜像 `iam_role`，便于单表展示；真相仍在 IAM） |
| `member_expires_at` | DATETIME | | 会员到期时间；null = 永久 |
| `quota` | JSON | | **配额上限**：`{maxItems, maxBytes, maxFiles}`；null 字段 = 不限 |
| `role_override` | VARCHAR(32) | | 应用内细粒度角色（editor / reviewer 等），叠加在 IAM 会员档之上；null = 无 |
| `created_at` / `updated_at` / `deleted_at` | DATETIME | | 统一时间戳（同其它表，显式声明） |

索引：`uk(user_id)`，`idx(deleted_at)`。

🔴 **四类内容的落点**：偏好 → `preferences` JSON；统计 → `stats` JSON；会员 → `member_tier` + `member_expires_at` + `quota`；资料展示 → `display_name`/`bio`/`avatar_override`。全部**与共享 User 表隔离**——vault 只读共享 User 的 username/avatar/email 做兜底，自己的展示内容写本表。

🔴 **成员档位真相源是 IAM**：`member_tier` 只是**展示镜像**，由"授予/回收角色"时同步写；权限判定**不得**直接读 `member_tier` 做鉴权（会与 IAM 漂移），必须走 §10.3 的统一服务读 IAM 实时结果。

### 10.3 权限系统（按 notice 范式自动注册 + 判据收口）

权限系统分两面：**权限码（能做什么操作）** 走 notice 范式自动注册；**判据（这条数据归谁）** 收口到统一服务。两者正交，缺一不可。

#### 10.3.1 `permission/index.js` — 声明权限码（新增）

仿 `src/app/notice/permission/index.js`：

```js
// src/app/vault/permission/index.js（新增）
import { createPermissionRegistry } from '../../../framework/security/pbac/index.js';

const VAULT_PERMISSIONS = createPermissionRegistry('vault', '藏宝阁', {
  ITEM: {
    READ:   { code: 'vault:item:read',   label: '查看条目', type: 'read' },
    WRITE:  { code: 'vault:item:write',  label: '管理条目', type: 'write' },
    DELETE: { code: 'vault:item:delete', label: '删除条目', type: 'write' }
  },
  TEMPLATE: {
    READ:  { code: 'vault:template:read',  label: '查看模板/积木定义', type: 'read' },
    WRITE: { code: 'vault:template:write', label: '管理模板/积木定义', type: 'write' }
  },
  COLLECTION: {
    WRITE: { code: 'vault:collection:write', label: '管理集合目录', type: 'write' }
  },
  ADMIN: {
    CONFIG: { code: 'vault:admin:config', label: '管理藏宝阁配置', type: 'write' }
  }
});

export { VAULT_PERMISSIONS };
export default VAULT_PERMISSIONS;
```

- loader 会自动 import，`createPermissionRegistry` 在 import 期自动注册 ⇒ `/admin/iam/v1/actions/dictionary` 直接可见。
- 权限码分组按**资源类型**，不按会员等级；会员等级只决定"谁持有哪个权限码"（在 `roles.js` 的 policy 里引用）。

#### 10.3.2 `permission/roles.js` — 给角色挂权限码（改造）

现有三档的 `policy.Statement` 全是空数组。改为按档位授予：

| 角色 | rank | 权限 |
|---|---|---|
| `vault_member` | 10 | `ITEM:READ/WRITE/DELETE`（管自己的）+ `TEMPLATE:READ`（读定义） |
| `vault_vip` | 50 | member 全部（VIP 是身份更高一档，权限当前不额外扩张，预留） |
| `vault_admin` | 80 | 全部权限码（含 `TEMPLATE:WRITE` / `COLLECTION:WRITE` / `ADMIN:CONFIG`） |

🔴 **owner 数据面仍不靠权限码**：`vault_member` 拿到 `ITEM:WRITE` 只表示"有权管理条目这个功能"，**具体能不能改某条数据仍由 §10.3.4 的 owner 判据决定**。权限码管"能不能进这个门"，owner 判据管"门里哪条数据是你的"——两层都要过。

#### 10.3.3 路由挂权限码 vs 不挂（关键红线）

个人 API Token 的命名空间确实钉在 `admin`（`api-token-auth.js:33` `TOKEN_PERMISSION_APP='admin'`，`scopedCredential:true` 不继承 GLOBAL 通配）。但这**不是"不能建权限码"的理由**，而是"哪些路由该挂"的依据：

| 路由面 | 举例 | 是否挂 `vault:*` 权限码 | 原因 |
|---|---|---|---|
| 数据面（AI/Token 主通道） | `items` / `files` / `search` / `catalog` / `taxonomy` | ❌ 不挂 | Token 取不到 `vault:*`，挂了会让 AI 通道整体 403；数据归属靠 owner 判据 |
| 管理面 | `templates` 写操作 / `blocks` 写操作 / `admin config` | ✅ 挂 | 管理员操作本就不该用 Token 通道；Token 403 是**期望行为** |
| 读定义面 | `templates` 读 / `taxonomy` / `manifest` | ❌ 不挂 | 所有登录用户可读，挂了反而挡住普通用户 |

路由声明示例（管理面）：

```js
registerSecureRoute(fastify, {
  name: 'vaultCreateTemplate',
  method: 'POST',
  url: '/v1/templates',
  requirePermission: VAULT_PERMISSIONS.TEMPLATE.WRITE
  // ...
});
```

#### 10.3.4 统一判据服务（owner/资源级判据收口）

管理面权限码之外，数据面仍需"这条数据归谁"的判据。收敛到一个服务：

```
src/app/vault/services/access.service.js（纯函数 + 宿主职责分离）
  loadAccess({ viewerId, ownerId, viewerRoles, resource }) → {
    isOwner,        // viewerId === ownerId
    isAdmin,        // viewerRoles 含 vault_admin（IAM 实时）
    canEdit,        // isOwner || isAdmin || 资源级授权
    canDelete       // isOwner || isAdmin
  }
```

- **判据数据源**：`viewerId`/`ownerId` 来自会话与资源行；`viewerRoles` 来自 IAM（会话角色，实时）——**不读 `member_tier` 镜像列做鉴权**。
- `role_override`（editor/reviewer）作为应用内细粒度补充：仅当"非管理员可编辑他人内容"时启用，默认 null。
- 现有 `item.service.js:166-171` 的四布尔计算改为调用本服务；`file.service.js` 的 `loadOwned()` 同样收口。
- 🔴 **红线**：前端不得据此做任何权限判断（沿用 `me.js` 头注）；四布尔只在详情接口下发。

**两层判据组合**：管理面路由先过权限码（§10.3.3），再在 service 里过 owner 判据（本节）；数据面只过 owner 判据。

### 10.4 稀疏自举与统计更新

- **profile 稀疏创建**：用户首次访问 `/me` 时若 `vault_user_profiles` 无行则 upsert 一行（只置默认值），与 `vault_devices` 的设备自举同构。不改共享 User。
- **stats 异步重算**：条目/文件增删后由 service 触发 `recalcStats(userId)`（同事务外、可失败重试），避免写路径每次 count(*)。展示层读 `stats` JSON 即可。
- **member_tier 同步**：`default_role` 授权或管理员改角色时，同步更新 `member_tier` 镜像列；定时对账脚本以 IAM 为准纠偏（可选）。

### 10.5 迁移与模型

- 迁移：`migrations/vault/20261213000003-create-vault-user-profiles.js`（新建表 + 索引，幂等）。
- 模型：`src/models/vault/VaultUserProfile.js`（JSON get/set 归一，`timestamps:true` + `underscored:true`，显式时间字段）。
- 不改 IAM 的 `iam_role` / `iam_user_role`（角色真相源保留在框架层）。

### 10.6 权限相关源码改动清单

| 文件 | 动作 | 说明 |
|---|---|---|
| `src/app/vault/permission/index.js` | **新增** | `createPermissionRegistry('vault', '藏宝阁', {...})`，定义 §10.3.1 权限码 |
| `src/app/vault/permission/roles.js` | 改造 | 三档 `policy.Statement` 从空数组改为按档授予 §10.3.2 权限码 |
| `src/api/vault/v1/templates.js` 等管理面路由 | 改造 | 写操作挂 `requirePermission: VAULT_PERMISSIONS.TEMPLATE.WRITE`；数据面路由**不挂** |
| `src/app/vault/config.js` | 改头注 | 删除"不建 permission/index.js / 命名空间钉在 admin"的错误结论（见下） |

🔴 **`config.js` 头注勘误**：原文"个人 API Token 的权限命名空间被钉在 `admin`，`loadUserPermissions` 永远取不到 `vault:*`，声明权限码等于让 AI 的 Token 通道整体 403" —— 前半句是事实（`api-token-auth.js:33`），但推论错误。正确表述：Token 通道取不到 `vault:*` 属实，因此**数据面不挂权限码**（靠 owner 判据），但**管理面本就不该走 Token 通道**，挂 `vault:*` 让 Token 403 是期望行为。权限码按 notice 范式建、自动注册、管理端可取。

---

## 11. 归属模型重构：服务商运营库（覆盖 §1/§10 的「个人库」假设）

> 用户指出 `VaultCollection.ownerId` 注释「每个用户一棵独立的树」不合理：分类树应属服务商，用户只有观看权。经确认，产品定位整体翻转如下，本节为**最高优先级的新契约**，与 §1/§10 冲突处以本节为准。

### 11.1 新归属模型（用户拍板）

| 维度 | 决策 |
|---|---|
| 库的性质 | **服务商统一运营的库**，不是「每人一棵私有库」 |
| 分类树 | **全局唯一一棵**，归属服务商；普通用户只读，管理员/授权创作者可维护 |
| 条目归属 | **双列**：`owner_id` = 服务商（资产主人，固定值），`creator_id` = 创作者（审计/署名） |
| 创作者 | 用个人账号登录，持权限码经 API 写入；可与观看者是同一人 |
| 普通用户 | 只读浏览检索，按会员等级分层可见内容 |
| 会员等级真相源 | **IAM 角色实时读**（`vault_member`/`vault_vip`/`vault_admin`），不读 `profile.member_tier` 镜像 |

### 11.2 内容可见性：`visibility` 扩展为三档枚举

复用现有 `visibility` 列，不再新增 `min_tier`：

| 值 | 可见范围 |
|---|---|
| `public`（默认） | 所有登录用户可读 |
| `vip_only` | 仅 `vault_vip` / `vault_admin` 可读 |
| `admin_only` | 仅 `vault_admin` 可读 |

🔴 判据读会话里的 **IAM 实时角色**（`request.state.user.roles`），等级序 `member < vip < admin`。写权限与可见性无关：写入只认权限码 + 创作者身份。

### 11.3 权限码调整（`permission/index.js` + `roles.js`）

`vault_member` 不再持有 `vault:item:write/delete`——观看者只有读权限：

| 角色 | 权限码 |
|---|---|
| `vault_member` | `vault:item:read`、`vault:template:read`（只读） |
| `vault_vip` | member 全部 + `vault:item:read:vip`（可选：VIP 内容解锁标记，靠 §11.2 可见性判定，此码非必需） |
| `vault_admin` | 全部：`item:read/write/delete`、`template:read/write`、`collection:write`、`admin:config` |
| **创作者** | 不是新角色，是 `vault_member`/`vault_vip` 中被**额外授予** `vault:item:write` 的用户（走 IAM 细粒度授权 / `role_override`） |

🔴 创作者判定 = 持有 `vault:item:write` 码；服务商 = 持 `vault_admin`。为何不新建 `vault_creator` 角色：创作者是"能力"而非"等级"，用权限码表达比用等级更灵活（同一人可既是观看者又是创作者）。

### 11.4 判据服务改造（`access.service.js`）

`loadAccess()` 语义从「owner 归属」改为「服务商库 + 权限码 + 可见性」：

```
loadAccess({ viewerRoles, creatorId, itemVisibility }) → {
  canRead,   // viewer 等级 >= visibility 要求（IAM 实时）
  canWrite,  // 持 vault:item:write（创作者）或 vault_admin
  canDelete  // 持 vault:item:delete 或 vault_admin
}
```

- 删除 `isOwner`/owner 归属判据——库里所有内容的 `owner_id` 都是服务商。
- `item.service.js#loadOwned` → 改名 `loadWritable`，判据从 `owner_id === userId` 改为权限码。
- `resolveCollectionId` 删除「不能挂到别人集合下」校验（全库只有一棵树）。
- `collection.service.js#loadOwned` → 改为校验 `vault:collection:write` 权限码，去掉 ownerId 断言。

### 11.5 数据库改动

| 表 | 改动 |
|---|---|
| `vault_collections` | `owner_id` 语义改为服务商固定值（建议 `0` 或专用 service account id）；唯一索引从 `(owner_id, ...)` 改为全局；去掉DAO/service 的 ownerId 过滤 |
| `vault_items` | 新增 `creator_id`（BIGINT，创建者 user.id，可空=服务商直建）；`owner_id` 固定服务商；`visibility` 枚举扩为 `public/vip_only/admin_only`；索引 `idx(owner_id, ...)` 改为 `idx(visibility, ...)` 与 `idx(creator_id)` |
| `vault_files` | 存储路径从 `storage/vault/u/<ownerId>/...` 改为 `storage/vault/items/<publicId>/...`（不再按用户分目录） |
| `vault_user_profiles` | 不变（仍存观看者的偏好/统计/资料；`member_tier` 仍为展示镜像） |

### 11.6 API 与读路径改动

- 所有列表/详情/搜索接口：去掉 `requireUserId` 强制归属过滤，改为按 §11.2 可见性过滤（`visibility` + IAM 等级）。
- 写接口：去掉 ownerId 参数，改从会话取 `creatorId`；判据改为权限码。
- 集合树 `GET /collections`：返回全局唯一一棵树，不再按 userId 过滤。
- `/me`：仍返回观看者自身信息 + 会员等级徽章（等级来自 IAM）。

### 11.7 影响面清单（需改的文件）

| 层 | 文件 | 改动 | 状态 |
|---|---|---|---|
| Model | `VaultCollection.js` | 注释改平台归属；索引去 owner | ✅ |
| Model | `VaultItem.js` | 加 `creatorId`、`visibility` 三档、索引调整 | ✅ |
| Migration | `20261213000004-service-owner-model.js` | 加 creator_id、改 visibility 枚举、改索引、清旧数据 | ✅ |
| Service | `access.service.js` | 新判据：可见性 + 权限码 + 动态超管 id | ✅ |
| Service | `item.service.js` | `loadOwned` 改权限码+creator 复核、`resolveCollectionId` 去归属、可见性过滤、去 status 列 | ✅（kind/meta/slotContents 已全部删除） |
| Service | `collection.service.js` | 写操作加 `vault:collection:write` 复核、owner 写平台超管、去 status 引用 | ✅ |
| Service | `file.service.js` | `removeFile` 判据改 viewerId+permissions | ✅（去 `item.kind` / 路径改 items 目录另案） |
| Permission | `permission/index.js` / `roles.js` | 权限码自动注册；member/vip 只读、admin 全量、创作者靠授权 | ✅ |
| DAO | `item.dao.js` / `collection.dao.js` | 去 ownerId 过滤，聚合按 deleted_at 排除软删 | ✅ |
| API | `items.js`/`collections.js`/`files.js`/`search.js`/`catalog.js`/`manifest.js` | 读路径传 roles/visibility；写路径传 permissions；管理面挂 requirePermission | ✅ |
| 测试 | `vault-collection-cover.test.js` | 写用例补管理员上下文 | ✅ |
| 文档 | `architecture.md` / `app-intro.md` / `requirements.md` | 全量改写归属与可见性章节 | ✅ |

### 11.8 待确认的遗留点

- `owner_id` 服务商固定值取 `0` 还是专用 service account user.id？—— **已定**：运行时取 GLOBAL `superadmin` 角色下最小 user.id（`access.service.js#getPlatformOwnerId`，带缓存，失败回落创建者）
- 创作者能否编辑**他人**创建的条目？—— **已定**：否，仅本人或 admin（`canWrite` 按 `creator_id` 复核）
- 旧数据如何处置？—— **已定**：旧数据废弃，迁移 `20261213000004` 直接清空内容层子表

### 11.9 Service/DAO/API 收尾补充决策（本轮落地）

1. **双层权限闸**：管理面写操作（模板/积木/集合）在路由挂 `requirePermission`，service 再复核一次；数据面写操作（条目/文件）路由不挂码（保 AI/Token 通道），只在 service 用 `canWrite`（权限码 + creator_id）复核。
2. **读路径必须传 roles**：`search`/`catalog`/`manifest` 的 service 签名是 `{viewerId, roles}`，API 层若仍传旧 `ownerId` 会导致 `roles=[]`，使 vip_only/admin_only 内容对所有人都不可见——本轮已修为 `viewerId` + `roles`。
3. **详情权限标记**：`getByPublicId` 的 `canEdit` 需要 `permissions` 才能正确识别创作者，API 层已补传。
4. **软删统一 deleted_at**：`status` 列已删除，`collection.service#remove` 与 `item.dao#countGroupByCollection` 原 `status!='archived'` 过滤改为 `deleted_at IS NULL`，否则引用已删列会 500。
5. **验证结果**：语法检查 19 文件全过；Jest 9 套 87 测试全绿；权限字典自动注册确认（domain=vault，7 枚码）；三档角色 policy 确认（member/vip 只读、admin 全量）；13 项可见性/写入判据断言通过；§11 迁移 mock up/down 调用序列通过。

⏳ **未纳入本轮（独立任务）**：
- 删除 `kind` 概念（`items.js`/`catalog.js`/`taxonomy.js` 及 service 中的 kind/meta/slotContents 已全部删除）。
- 存储路径 `storage/vault/u/<ownerId>/...` → `storage/vault/items/<publicId>/...`（改路径会令已有 `storage_path` 失效，需配合数据迁移）。
- ~~`architecture.md` / `app-intro.md` 全量改写~~ ✅ 已完成（按新契约重写，旧个人库/kind/meta 描述已清除）。

---

## 12. role 定义权迁移到积木（去 `mime.js` 预设闭集）

### 12.1 问题与决策

旧架构里文件 role 的定义散在两处：`utils/mime.js` 的 `ROLES`（22 个预设）+ `ROLE_MIME`（role→MIME 白名单），
`taxonomy.service.js` 另有 `ROLE_META`（中文名/分组）。这违背"DB 是唯一真相源"，且新增 role 要发版改代码。

**决策（2026-12-13）**：role 完全由积木定义，落在其 `file_slots` JSON 里；删除 `mime.js` 的全部 role 闭集常量。
`vault_files.role` 保留——它是文件寻址键（URL `/items/:id/files/:role` 与磁盘 `<role>-<sha>.ext` 都依赖它），
只是取值来源从"预设闭集/自定义标签"改为"积木声明"。

### 12.2 新契约

积木 `file_slots[]` 元素：

| 字段 | 必填 | 说明 |
|---|---|---|
| `slot` | 是 | 积木内部槽位名（≤40） |
| `role` | 是 | 文件角色 / URL 寻址键，`^[中英文0-9_-]{1,32}$`，同积木内不可重复 |
| `label` | 否 | 中文展示名，缺省 = role；`taxonomy.roles[].label` 取此值 |
| `mimes` | 是 | 服务端嗅探后接受的 MIME 前缀数组（`image/` / `application/pdf` / `*`）；缺省时回退取 `accept` 拆分 |
| `accept` | 否 | 仅前端 `<input accept>` 展示，**不参与安全判定** |
| `multiple` / `required` | 否 | 槽位交互约束 |

### 12.3 校验链路（改后）

1. **上传**（`POST /items/:id/files?role=X`）：`file.service.upload` → `item.service.resolveRoleRule(item, X)`
   按 `item.templateId → template_blocks → blocks.file_slots` 找到匹配 role 的槽位，取其 `mimes`；
   role 未被任何绑定积木声明 → `INVALID_ROLE`（不再有"自定义标签放行"后门）。
2. **MIME 判定**：`storage.service.save({ role, mimes, buffer })` → `assertMimeForRole(role, sniffed, mimes)`
   纯前缀匹配（相等 / startsWith / `*`），`mime.js` 不再知道任何 role 闭集。
3. **blocks[].files[] 写入**：`normalizeBlockFiles(raw, publicId, fileSlots)` 按当前积木的 `file_slots.role` 白名单校验引用，
   防跨积木乱引用；URL 仍服务端按 `(publicId, role, index)` 生成。
4. **taxonomy**：`buildTaxonomy()` 改为 async，`collectRoles()` 从启用积木 `file_slots` 聚合出
   `roles[] = {key, label, group, allowedMime}`，与上传校验同源；新增 `roleContract` 说明段。

### 12.4 改动清单

| 层 | 文件 | 改动 |
|---|---|---|
| Model/Migration | `VaultBlock.js` / 迁移注释 | `file_slots` 是 JSON 列，无需改表结构，仅更新注释契约 |
| Util | `utils/mime.js` | 删 `ROLES`/`ROLE_MIME`/`isRole`/`isCustomRole`/`isAcceptableRole`/`MIME_GROUPS`；`assertMimeForRole(role, mime, mimes)` 改收白名单参数；保留 sniff/ext |
| Service | `block.service.js` | `normalizeFileSlots` 加 `role`（必填+去重）/`label`/`mimes`（前缀白名单校验） |
| Service | `storage.service.js` | `save()` 收 `mimes` 并传给 `assertMimeForRole` |
| Service | `item.service.js` | 新增 `resolveRoleRule(item, role)`；`normalizeBlockFiles` 加 fileSlots 白名单校验 |
| Service | `file.service.js` | 去 `isAcceptableRole`，上传改走 `resolveRoleRule` |
| Service | `taxonomy.service.js` | 去 ROLE_META 硬编码，roles 从积木聚合，`buildTaxonomy` 改 async |
| API | `files.js` / `taxonomy.js` | 去 role 闭集校验；taxonomy handler await |
| 文档 | `api-contract.md` / `ingest-guide.js` | role 契约改写为"由积木定义" |

### 12.5 前端未纳入本轮（边界）

前端 `vault/src/constants/vault.ts` 仍有一套硬编码 `ROLES`/`ROLE_META`（展示用），
`useItemFileActions.ts` / `useItemPrompts.ts` 引用它。按"前端先不动"边界本轮未改，
但它与"role 由积木定义"冲突（新增 role 前端看不到）。**待前端解禁时**：改为从 `/taxonomy.roles[]` 动态读取，
删除本地 ROLES/ROLE_META 硬编码。

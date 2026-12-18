# 文件积木（file-block）全量盘点 · 安装链路设计说明

> 生成时间：2026-12-15
> 范围：`file-block` 组件包、后端积木/种子同步、模板与条目数据链路、运行期数据、死代码排查、新积木安装方案。

---

## 1. 结论摘要

- **file-block 是纯展示积木**：没有字段契约（`fieldSchema: []`）、没有文件角色声明（`fileSlots: []`）、不读配置、不请求接口；只把 `ctx.item.value.files` 列出来并下载/删除。
- **数据契约唯一来源是前端组件包** `vault/src/blocks/<code>/manifest.json`；`blocks.seed.json` 由 `npm run blocks:sync` 从所有 manifest 生成；后端启动时 `seed-sync` 把种子同步进 `vault_blocks` 表 —— 这就是「内置积木的自动安装」。
- 本轮修复了 3 个语义问题：
  1. 种子同步判据错误（原来把「种子升级」误判为「管理员改过」）→ 改为 **DB 当前行内容哈希 ≠ `seed_hash`** 才算管理员改过。
  2. 卸载/重新安装语义（原来 `installBuiltin` 对已存在行直接返回，不恢复软删）→ 现在会清 `deletedAt/deletedBy` 并重新启用；`listBlocks` 默认隐藏已卸载的内置积木，`includeDisabled` 可带回 `installed:false`。
  3. 前端「未安装/还原」旧概念清理 → 统一为「安装 / 卸载」，并在积木库底部加入「接入新积木」四步指南。
- 新增新积木安装链路：`npm run blocks:new -- <code>`（生成组件包 + 同步种子）、`npm run blocks:sync`、`npm run blocks:check`（CI 漂移检查）。
- 验证：`vault/src/blocks` 种子一致（1 块）；相关 3 个测试套件 9 个用例全部通过；`vault` 前端 `vite build` 通过。

---

## 2. 相关文件清单

### 2.1 前端积木包与注册表（vault/）

| 文件 | 行数 | 作用 |
| --- | ---: | --- |
| `vault/src/blocks/file-block/manifest.json` | 29 | 清单：名称/分组/版本/UI 元数据 + `dataContract` + 组件路径 |
| `vault/src/blocks/file-block/index.vue` | 556 | 文件积木 Vue 展示组件（列文件、下载、按权限删除） |
| `vault/src/blocks/file-block/README.md` | 35 | 积木说明、数据流、安装/卸载、接入详情页 |
| `vault/src/blocks/index.ts` | 117 | 构建期 `import.meta.glob` 自动发现所有 manifest 与 `index.vue`；导出 `getBlockUi` / `getBlockComponent` |
| `vault/src/blocks/README.md` | 41 | 积木目录规范 + 新积木安装 5 步 + 运行时管理 |

### 2.2 后端（src/）

| 文件 | 作用 |
| --- | --- |
| `src/app/vault/seed/blocks.seed.json` | 内置积木种子（由脚本生成，不要手改） |
| `src/app/vault/services/block-catalog.js` | 积木类型/分组等静态目录元数据 |
| `src/app/vault/services/block.service.js` | 积木 CRUD：`listBlocks / getBlock / getBuiltinBlocks / createBlock / updateBlock / installBuiltin / deleteBlock` |
| `src/app/vault/services/seed-sync.js` | 启动期种子同步：`computeSeedHash / computeRowHash / planSync / syncSeeds` |
| `src/app/vault/config.js` | `init` 中调用 `syncSeeds`，完成启动自动安装 |
| `src/app/vault/services/template.service.js` | 模板校验/保存 `vault_template_blocks`，校验积木是否存在且启用 |
| `src/app/vault/services/item.service.js` | 条目详情组装 `blocks`；`resolveRoleRule` 按模板绑定积木的 `fileSlots.role` 解析文件上传角色 |
| `src/app/vault/services/file.service.js` | 文件上传/删除/列表；上传时 `assertMimeForRole` 用 `fileSlots.mimes` 校验 MIME |
| `src/api/vault/v1/blocks.js` | 积木 API：列表/详情/新建/更新/安装/软删 |
| `src/api/vault/v1/files.js` | 文件上传/删除 API |
| `src/api/vault/v1/items.js` | 条目创建/详情 API（含 blocks 数据） |
| `src/api/vault/v1/manifest.js` | 模板/积木渲染清单相关输出 |

### 2.3 前端调用链（vault/src/）

| 文件 | 作用 |
| --- | --- |
| `vault/src/api/types.ts` | `VaultBlockRecord`（含 `installed?` / `deletedAt?`）等类型 |
| `vault/src/api/vault.ts` | `fetchBlocks / fetchBlock / createBlock / updateBlock / installBuiltinBlock / deleteBlock` |
| `vault/src/utils/template-view.ts` | `toBlockView`：`installed = record.installed ?? record.deletedAt == null` |
| `vault/src/utils/block-preview.ts` | 积木预览数据构造（`previewOnly` / `previewFiles`） |
| `vault/src/utils/block-display.ts` | 积木展示元数据 |
| `vault/src/utils/block-protocol.ts` | 积木沙箱通信协议校验（已移除未定义 `log.warn`） |
| `vault/src/utils/template-blocks.ts` | 模板积木位工具 |
| `vault/src/utils/meta-blocks.ts` | 元数据积木工具 |
| `vault/src/views/templates/Templates.vue` | 模板管理页：模板编辑、积木编排、积木预览弹窗、安装/卸载 |
| `vault/src/theme/themes/default/standard/templates/index.vue` | 模板主题页：`blockPreviewHasVue` 时渲染真实组件预览 |
| `vault/src/theme/themes/default/standard/templates/BlockLibrary.vue` | 积木库页：积木卡片、统计、停用/卸载/安装、底部「接入新积木」指南 |
| `vault/src/views/item/ItemDetail.vue` | 条目详情：`extraBlocks` → `getBlockComponent(code)` 动态加载 |
| `vault/src/theme/themes/default/standard/item/index.vue` | 详情页主题：`vueBlockComponent` 懒加载渲染额外积木 |
| `vault/src/components/BlockIcon.vue` | 积木图标 |

### 2.4 设计文档 / 备份 / 迁移 / 测试 / 脚本

| 文件 | 作用 |
| --- | --- |
| `createDocs/vault-template-block-db-design.md` | DB 驱动设计文档（积木/模板/条目/文件数据模型） |
| `createDocs/vault-blocks-backup/` | 旧积木 JSON 备份（`blocks.seed.backup.json` + `legacy-block-json/*.block.json` 15 个） |
| `vault/docs/api-contract.md` | 前端 API 契约文档 |
| `migrations/vault/20261211000005-vault-blocks.js` | 建 `vault_blocks` |
| `migrations/vault/20261211000007-block-version.js` | 积木 version 字段 |
| `migrations/vault/20261212000001-template-blocks.js` | 建 `vault_template_blocks` |
| `migrations/vault/20261213000002-vault-template-block-db-refactor.js` | DB 驱动重构迁移 |
| `migrations/vault/20261213000005-vault-blocks-db-finalize.js` | 积木表定稿迁移 |
| `scripts/vault-block.mjs` | 积木 CLI：`sync [--check]` / `new <code>` |
| `scripts/lib/vault-block/index.js` | 纯函数：`isValidBlockCode / buildSeed / serializeSeed` |
| `scripts/lib/vault-block/index.test.js` | 脚手架纯函数单测 |
| `src/__tests__/app/vault-spec-block.test.js` | 积木契约/卸载/重新安装/列表过滤单测 |
| `src/__tests__/app/vault-seed-sync.test.js` | 种子同步 `planSync` 判据单测 |
| `package.json` | 新增 `blocks:sync` / `blocks:check` / `blocks:new` 脚本 |

### 2.5 运行期数据

- 数据库快照：`tmp/vault-db-snapshot.json`（2026-12-15T14:37:42Z 导出，库 `product` @ `192.168.31.19`）
- 运行期 JSON：`data/admin_config.json`、`data/firewall_config.json`(+`.bak`)、`data/scheduler_config.json`、`data/traffic_stats.json`（流量统计，与 file-block 无关）
- 私有文件目录：`storage/vault/u/1/…`（头像/预览图，与 file-block 数据无关）

---

## 3. 关键文件预览

### 3.1 `vault/src/blocks/file-block/manifest.json`（全文）

```json
{
  "code": "file-block",
  "name": "文件积木",
  "description": "展示当前条目下的全部文件，提供下载；有写权限者（创作者本人/管理员/超管）可删除，普通用户只能下载。文件名/路径/类型/大小由服务端上传时写入，无需配置。",
  "groupId": "other",
  "version": 2,
  "protocol": 1,
  "sortOrder": 50,
  "enabled": true,
  "ui": "files",
  "renderer": "files",
  "accept": "",
  "editor": { "multiple": true, "source": "files", "fields": [] },
  "display": { "renderer": "files", "source": "files" },
  "component": "./index.vue",
  "dataContract": {
    "fieldSchema": [],
    "fileSlots": [],
    "specPrompt": "",
    "sampleValues": {}
  }
}
```

### 3.2 `src/app/vault/seed/blocks.seed.json`（全文）

```json
{
  "version": 1,
  "generatedBy": "scripts/vault-block.mjs",
  "note": "内置积木数据契约种子（由 vault/src/blocks/*/manifest.json 生成；不要手改，改 manifest 后跑 npm run blocks:sync）。每个积木对应前端 vault/src/blocks/<code>/ 下的组件包；file-block 是纯展示积木（只列出条目文件并下载），无字段契约、无文件角色声明。",
  "blocks": [
    {
      "code": "file-block",
      "name": "文件积木",
      "description": "展示当前条目下的全部文件，提供下载；有写权限者（创作者本人/管理员/超管）可删除，普通用户只能下载。文件名/路径/类型/大小由服务端上传时写入，无需配置。",
      "groupId": "other",
      "fieldSchema": [],
      "fileSlots": [],
      "specPrompt": "",
      "sampleValues": {},
      "version": 2,
      "protocol": 1,
      "sortOrder": 50,
      "enabled": true,
      "source": "builtin"
    }
  ]
}
```

### 3.3 `vault/src/blocks/file-block/index.vue`（要点）

- 数据来源：`ctx.item.value.files`（服务端实时查 `vault_files`，本积木不重复存文件）。
- 下载：直接用服务端生成的 `file.url`（同源带 Cookie）。
- 删除：`ctx.removeFile(\`${role}#${index}\`)`，显隐判据 `ctx.canDelete && !ctx.previewMode`；本积木只渲染、不判身份。
- 修复：`const index = Number.isFinite(Number(f.index)) ? Number(f.index) : i;`（原 `Number(f.index) ?? i` 无效）。
- 样式全部走 `--mauth-*` 主题令牌（已修复不存在的 `--mauth-surface-1` 等变量）。

### 3.4 `src/app/vault/services/seed-sync.js`（核心判据）

```js
function planSync({ seed = [], existing = [], referencedCodes = new Set() }) {
  const byCode = new Map(existing.map(row => [String(row.code), row]));
  const seedCodes = new Set(seed.map(e => String(e.code)));
  ...
  for (const entry of seed) {
    const code = String(entry.code);
    const hash = computeSeedHash(entry);
    const row = byCode.get(code);
    if (!row) { inserts.push({ ...entry, seedHash: hash }); continue; }
    const rowHash = computeRowHash(row);
    if (row.seedHash && rowHash !== String(row.seedHash)) {
      // 管理员改过：保留 DB 值
      skips.push({ code, reason: 'modified_by_admin', dbHash: rowHash, seedHash: hash });
      continue;
    }
    // 未被改过：跟随种子升级覆盖更新
    updates.push({ code, patch: { ...entry, seedHash: hash, deletedAt: null } });
  }
  // 种子里已删除、DB 仍有 builtin 行 → 软删
  for (const row of existing) { ... softDeletes.push({ code, patch: { deletedAt: new Date(now), enabled: false }, referenced }) }
  return { inserts, updates, skips, softDeletes };
}
```

要点：
- `seed_hash` 存的是**上次同步落库的种子哈希**。
- 「管理员改过」= `computeRowHash(row) !== row.seed_hash`（拿 DB 当前行重算契约哈希对比）。
- `rowContract` 统一把 snake_case/camelCase、字符串 JSON 列归一后再哈希，避免 raw 查询形状差异。

### 3.5 `src/app/vault/services/block.service.js`（接口）

- `listBlocks({ includeDisabled })`：
  - 自定义积木软删 → 彻底隐藏；
  - 内置积木软删 → 仅 `includeDisabled` 时返回（`installed: false`）；
  - 默认只返回 `!deleted && enabled !== false`。
- `toView(row)`：`installed = row.deletedAt == null`；`enabled = installed ? row.enabled !== false : false`。
- `installBuiltin({ actorId, roles, code })`：管理员权限校验；已存在则 `updateByCode(key, { deletedAt: null, deletedBy: null, enabled: true, updatedBy: actorId })`；不存在则从种子补建。
- `deleteBlock`：软删并写 `deletedBy`、`enabled: false`。
- 已删除未使用常量 `BLOCK_UIS` / `BLOCK_RENDERERS`。

### 3.6 `scripts/vault-block.mjs`（新积木安装 CLI）

```bash
node scripts/vault-block.mjs sync [--check]   # 由 manifest 生成 blocks.seed.json / 校验一致性
node scripts/vault-block.mjs new <code> [--name "名称"] [--group other]  # 生成组件包并同步种子
```

`new` 会生成 `manifest.json`、`index.vue`、`README.md` 三个文件并自动同步种子。`sync` 按 code 排序、固定 2 空格缩进与末尾换行，保证可重复 diff。

### 3.7 新增 npm 脚本

```json
"blocks:sync": "node scripts/vault-block.mjs sync",
"blocks:check": "node scripts/vault-block.mjs sync --check",
"blocks:new": "node scripts/vault-block.mjs new"
```

---

## 4. 数据库当前数据（`tmp/vault-db-snapshot.json`）

### 4.1 `vault_blocks`（1 行）

| 字段 | 值 |
| --- | --- |
| id | 1 |
| code | file-block |
| name | 文件积木 |
| description | 展示当前条目下的全部文件，提供下载；有写权限者（创作者本人/管理员/超管）可删除，普通用户只能下载。… |
| group_id | other |
| field_schema | `[]` |
| sample_values | `{}` |
| file_slots | `[]` |
| spec_prompt | （空） |
| version / protocol | 2 / 1 |
| enabled | 1 |
| sort_order | 50 |
| source | builtin |
| seed_hash | `ba90fa10f7f5b0430b3f3aa0a47f0c453c7a15275c62f83a2e9f24f73aa01bfd` |
| created_by / updated_by / deleted_by | null / 1 / null |
| deleted_at | null |
| created_at / updated_at | 2026-12-14T07:18:39Z / 2026-12-15T06:36:51Z |

### 4.2 `vault_templates`（1 行）

| id | code | name | category | version | visibility | enabled | sort_order | source |
| ---: | --- | --- | --- | --- | --- | ---: | ---: | --- |
| 5 | test | test | test | 1.0 | private | 1 | 100 | null |

### 4.3 `vault_template_blocks`（1 行）

| id | template_id | block_id | sort_order | enabled | config |
| ---: | ---: | ---: | ---: | ---: | --- |
| 4 | 5 | 1 | 1 | 1 | `{}` |

### 4.4 `vault_items`（2 行）

| id | public_id | template_id | title | summary | tags | file_count | total_bytes | access_count |
| ---: | --- | ---: | --- | --- | --- | ---: | ---: | ---: |
| 8 | V1Pnjk_Djvdb | 5 | test | — | `["test"]` | 0 | 0 | 11 |
| 9 | yenpKY0yrKCB | 5 | test | bbbbbb | `[]` | 0 | 0 | 1 |

### 4.5 `vault_block_values`（2 行）

| id | item_id | template_block_id | other | files | enabled |
| ---: | ---: | ---: | --- | --- | ---: |
| 4 | 8 | 4 | `{}` | `[]` | 1 |
| 5 | 9 | 4 | `{}` | `[]` | 1 |

### 4.6 `vault_files`（0 行）

当前库里没有任何条目文件，所以 `file_count` 全为 0。

---

## 5. 端到端流程

### 5.1 安装（新积木 / 内置积木）

```
manifest.json (+ dataContract)
   │  npm run blocks:sync
   ▼
src/app/vault/seed/blocks.seed.json
   │  后端启动 config.js#init → syncSeeds() → planSync()
   ▼
vault_blocks 表（source=builtin，seed_hash=种子哈希）
   │  vault/src/blocks/index.ts 构建期 import.meta.glob 扫 manifest + index.vue
   ▼
前端积木库可见 → 模板编辑「积木编排」可加入 → 条目表单可填写 → 详情页渲染组件
```

### 5.2 运行时数据链路

```
vault_templates (id=5)
  └─ vault_template_blocks (template_id=5, block_id=1[file-block], sort_order=1)
       └─ vault_block_values (item_id=8, template_block_id=4, other={}, files=[])
            └─ vault_items (id=8, public_id=V1Pnjk_Djvdb, template_id=5)
                 └─ vault_files (item_id=8, role, mime, sha256, storage_path, …)
```

- 模板校验（`template.service.js`）：只接受 `vault_blocks` 中存在且启用的积木 code。
- 上传文件（`storage.service.js#save` → `assertMimeForRole`）：根据模板绑定积木的 `fileSlots.role` 匹配角色，用 `fileSlots.mimes` 校验 MIME。
  - **file-block 的 `fileSlots` 为空**：所以当前库里只用 file-block 的模板不能直接上传文件（`resolveRoleRule` 会抛 `INVALID_ROLE`）；如需上传，应给某积木（或新的上传积木）声明 `fileSlots`（如 `{ slot: "attachments", role: "attachment", label: "附件", mimes: ["application/pdf"], accept: ".pdf", multiple: true }`）。
- 详情渲染（`ItemDetail.vue`）：`extraBlocks` 取非内置布局六块、且积木启用的绑定；`hasVueComponent` → `getBlockComponent('file-block')` 懒加载 `index.vue`，注入 `ctx`（`ctx.item.value.files`、`ctx.canDelete`、`ctx.previewMode`、`ctx.removeFile`）。
- 模板/积木预览：`previewOnly` + `previewFiles` 走同一组件，保证所见即所得。

### 5.3 安装 / 卸载 / 重新安装语义

- 卸载：`DELETE /api/vault/v1/blocks/file-block` → 软删（`deleted_at` + `deleted_by` + `enabled=false`）。
- 重新安装：`POST /api/vault/v1/blocks/file-block/install`（或积木库「显示已停用」后点安装）→ 清 `deletedAt/deletedBy`、`enabled=true`、写 `updatedBy`。
- 种子同步也会恢复被软删的内置积木（若 DB 未被管理员改过契约：`rowHash === seed_hash` 时 `updates` 带 `deletedAt: null`；已软删且未被改过也会被更新恢复）。
- 管理员在积木库「编辑」过契约后：`rowHash !== seed_hash` → 启动同步 `skip`，保留管理员版本。

---

## 6. 结构图

### 6.1 系统结构

```mermaid
flowchart LR
  subgraph FE["前端 vault/src"]
    M["blocks/file-block/manifest.json"] --> IDX["blocks/index.ts<br/>import.meta.glob 自动发现"]
    V["blocks/file-block/index.vue"] --> IDX
    IDX --> LIB["积木库 BlockLibrary.vue"]
    IDX --> TPL["模板管理 Templates.vue<br/>积木编排 / 预览"]
    IDX --> DET["ItemDetail.vue<br/>extraBlocks 动态渲染"]
  end

  subgraph BE["后端 src/app/vault"]
    SEED["seed/blocks.seed.json"] --> SYNC["seed-sync.js<br/>planSync / syncSeeds"]
    SYNC --> BLK["block.service.js"]
    BLK --> API["api/vault/v1/blocks.js"]
    TPL --> TAPI["template.service.js"]
    TAPI --> TBL[(vault_template_blocks)]
    DET --> IAPI["item.service.js"]
    IAPI --> ITEM[(vault_items)]
    IAPI --> VAL[(vault_block_values)]
    IAPI --> FILE[(vault_files)]
  end

  subgraph DB["MySQL vault_*"]
    BLK --> BLOCKS[(vault_blocks)]
    TBL --> TPLT[(vault_templates)]
  end

  MAN["blocks:new / blocks:sync CLI"] --> M
  MAN --> SEED
  API --- TPL
```

### 6.2 ER 关系

```mermaid
erDiagram
  vault_templates ||--o{ vault_template_blocks : "1:N"
  vault_blocks ||--o{ vault_template_blocks : "1:N (block_id)"
  vault_templates ||--o{ vault_items : "1:N"
  vault_items ||--o{ vault_block_values : "1:N"
  vault_template_blocks ||--o{ vault_block_values : "1:N (template_block_id)"
  vault_items ||--o{ vault_files : "1:N"
  vault_blocks {
    int id PK
    string code UK
    json field_schema
    json file_slots
    json sample_values
    string seed_hash
    datetime deleted_at
  }
  vault_template_blocks {
    int id PK
    int template_id FK
    int block_id FK
    int sort_order
    boolean enabled
    json config
  }
  vault_block_values {
    int id PK
    int item_id FK
    int template_block_id FK
    json other
    json files
  }
  vault_files {
    int id PK
    int item_id FK
    string role
    string mime
    string sha256
    string storage_path
  }
```

### 6.3 新积木安装流程

```mermaid
flowchart TD
  A["npm run blocks:new -- my-block"] --> B["vault/src/blocks/my-block/<br/>manifest.json + index.vue + README.md"]
  B --> C["自动 blocks:sync → blocks.seed.json"]
  C --> D["npm run blocks:check 一致性校验"]
  D --> E["构建前端 + 重启后端"]
  E --> F["seed-sync: planSync 写入/更新 vault_blocks"]
  F --> G["积木库出现 my-block（内置 / 已安装）"]
  G --> H["模板编辑 → 积木编排 → 加入 my-block"]
  H --> I["新条目可填写字段/上传文件 → 详情页渲染组件"]
  G --> J["卸载: DELETE /blocks/:code → 软删"]
  J --> K["重新安装: POST /blocks/:code/install 或种子同步恢复"]
```

---

## 7. 死代码 / 无效代码排查结果

| 位置 | 处理 | 说明 |
| --- | --- | --- |
| `src/app/vault/services/block.service.js` | 删除 | `BLOCK_UIS` / `BLOCK_RENDERERS` 常量及导出无人使用（UI 元数据已归前端注册表） |
| `vault/src/blocks/index.ts` | 删除 | 死函数 `getBlockManifest`、`installableManifests`、`registerBlockUi`、`registeredUiCodes`（无调用方） |
| `vault/src/utils/block-protocol.ts` | 修复 | 移除未定义的 `log.warn`；`--mauth-surface-1` 改为 `--mauth-surface` |
| `vault/src/blocks/file-block/index.vue` | 修复 | `Number(f.index) ?? i` 无效写法改为 `Number.isFinite` 回退 |
| `scripts/gen-vault-block-seed.mjs` | 删除 | 指向已删除的 `src/app/vault/blocks`，属废弃迁移工具 |
| `vault/src/blocks/registry.ts` | 之前已删除 | 由 `src/blocks/index.ts` 自动发现取代 |
| `vault/src/blocks/file-block/manifest.json` | 补齐 | 补 `version/protocol/sortOrder/enabled`，与种子一致 |

> `vault/src/blocks` 中 `FALLBACK` 仍保留：`getBlockUi` 契约要求对未登记 code 返回兜底值，属有意保留。

---

## 8. 新积木安装：设计与开发

### 8.1 原则

1. **单一来源**：`manifest.json` 是内置积木契约与 UI 元数据的唯一来源；种子文件只由脚本生成。
2. **构建期自动注册**：前端 `import.meta.glob` 扫目录即可，不需要手工改注册表。
3. **启动期自动安装**：后端启动 `syncSeeds` 幂等写入 `vault_blocks`。
4. **不覆盖管理员修改**：`seed_hash` 记录上次落库哈希；DB 内容变化则跳过。
5. **可卸载可恢复**：软删 + `/install` 端点 + 种子同步三路都能恢复。

### 8.2 使用步骤

```bash
# 1) 生成组件包（仓库根目录）
npm run blocks:new -- my-block --name "我的积木" --group other

# 2) 编辑契约与组件
#    vault/src/blocks/my-block/manifest.json  → dataContract.fieldSchema / fileSlots / specPrompt / sampleValues
#    vault/src/blocks/my-block/index.vue      → 使用 ctx 渲染

# 3) 同步种子并校验
npm run blocks:sync
npm run blocks:check

# 4) 构建前端 + 重启后端，进积木库确认；再到模板编辑里加入该积木
```

### 8.3 验证记录

- `node scripts/vault-block.mjs sync --check` → `✅ 种子与 manifest 一致（1 块积木）`
- `node --check src/app/vault/services/seed-sync.js` → 通过
- Jest：`vault-spec-block.test.js`、`vault-seed-sync.test.js`、`scripts/lib/vault-block/index.test.js` → 3 suites / 9 tests 全通过
- `vault`：`npx vite build` → 通过（3.39s）
- 实测 `blocks:new demo-block`：生成 3 个文件、种子变 2 块；随后删除 demo-block 并重新 `sync` 恢复 1 块。

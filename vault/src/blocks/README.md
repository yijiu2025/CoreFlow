# 前端积木组件包（`vault/src/blocks`）

每个积木 = 一个自包含子目录 `vault/src/blocks/<code>/`：

```
<code>/
  manifest.json   # 清单：名称/分组 + dataContract 数据契约
  index.vue       # Vue 展示组件（props.ctx 读取条目上下文，--mauth-* 主题令牌）
  edit.vue        # 可选：新建页编辑 / 上传组件（props.ctx 为 CreateViewContext，props.group 为当前积木分组）
  README.md       # 积木说明与单独安装/使用说明
```

`manifest.json` 只需业务字段（`code/name/description/groupId/version/protocol/sortOrder/enabled/dataContract`）；
`index.vue` / `edit.vue` 按目录自动发现；manifest 无需写 `ui` / `renderer` / `editor` / `display` 等旧 UI 兜底字段，注册表只用 `blocks/index.ts` 的 `FALLBACK` 兜底元数据。

> 完整开发指南见 [`vault/新积木开发指南.md`](../../../新积木开发指南.md)。

`index.ts` 在构建期用 `import.meta.glob` 自动发现所有 `manifest.json`、`index.vue` 与 `edit.vue`，无需手工注册。

## 新积木怎么安装

1. **生成组件包**（仓库根目录）：
   ```bash
   npm run blocks:new -- my-block --name "我的积木"
   npm run blocks:new -- my-gallery --preset gallery   # 预设带 fieldSchema/fileSlots 示例
   npm run blocks:new -- --list-presets                # blank / gallery / document / structured
   ```
   会在 `vault/src/blocks/my-block/` 生成 `manifest.json`、`index.vue`、`README.md`，并自动同步种子。
2. **补契约与界面**：
   - 在 `manifest.json` 的 `dataContract` 里填写 `fieldSchema`（结构化字段）、`fileSlots`（文件上传槽位，含 `role` 与 `mimes` 白名单）、`specPrompt`、`sampleValues`；
   - 在 `index.vue` 里用 `ctx` 渲染条目内容（不请求接口、不判身份；权限按钮用 `ctx.item.value?.permissions?.owned && ctx.hasPermission('vault:item:write' | 'vault:item:delete')` 组合显隐）；
   - 需要新建页 / 详情编辑填写或上传的积木，补一个 `edit.vue`：由 `BlockEditors.vue` 按模板绑定积木顺序加载，接收 `{ ctx: BlockEditContext, group: BlockGroup }`，槽位动作走 `ctx.setSlotRole` / `ctx.roleError` / `ctx.pickFiles` / `ctx.removeFile`（参考 `blocks/file-block/edit.vue`）。
3. **同步种子**（一般不需要手动跑）：
   ```bash
   npm run build:web          # 会自动先执行 blocks:sync
   npm run blocks:sync        # 仅改 manifest、不构建时单独同步
   npm run blocks:check       # CI/提交前校验 manifest 与种子一致
   ```
4. **构建并安装**：运行 `npm run build:web`（或 `vault/` 内 `npm run build`），重启后端。后端启动时 `seed-sync` 会把 `blocks.seed.json` 写入/更新 `vault_blocks` 表（`source=builtin`），即完成安装。
5. **加入模板**：到「模板管理 → 模板 → 编辑」，在「积木编排」里加入该积木并保存；新条目即可填写与展示。

## 运行时管理（积木库）

- 停用 / 启用：`PATCH /api/vault/v1/blocks/:code`（`enabled`）；停用后模板编排与详情页不再渲染该积木。
- 卸载内置积木：`DELETE /api/vault/v1/blocks/:code` —— 软删（`deleted_at` + `enabled=false`），可在积木库勾选「显示已停用」后点「安装」恢复；重启后端种子同步也会恢复（未被管理员改过契约时）。
- 修改数据契约：在积木库点「编辑」写库；管理员改过的内置积木（`seed_hash` 不一致）不会被启动种子同步覆盖。

## 边界

- UI/渲染逻辑是前端代码，随包构建发布，**不进数据库、不支持运行时上传组件**；`vault_blocks` 只存数据契约。
- `vault/src/blocks/<code>/manifest.json` 是内置积木的单一来源；`blocks.seed.json` 由脚本生成，不要手改。

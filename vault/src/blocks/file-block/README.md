# 文件积木（file-block）

展示当前条目下的全部文件，提供下载；有删除权限者（持 `vault:item:delete` 且为创建者本人 / 管理员）可删除，普通用户只能下载。
新建入库与详情编辑时，本积木的 `edit.vue` 提供自己的上传界面（先填 role → 选择 / 拖放文件 → 自动识别信息），文件按 `fileSlots` 的 `role` 上传（`allowCustomRoles: true` 允许自填如「左视图」）。

## 目录结构

```
file-block/
  manifest.json   # 清单：名称/分组/版本 + 数据契约（attachment 文件槽位 + 示例文件 JSON）
  index.vue       # Vue 展示组件（详情页 / 预览共用，不感知预览）
  edit.vue        # Vue 编辑组件（新建页 / 详情编辑的上传界面）
  README.md       # 本文件
```

## 数据流

- 文件清单来自条目详情 `ctx.item.value.files`（服务端实时查 `vault_files`），本积木不重复存文件。
- 下载用服务端生成的 `file.url`（同源带 Cookie）。
- 删除调 `ctx.removeFile(role#index)`，服务端按 `canDelete`（`vault:item:delete` + 创建者本人，管理员放行）判权。
- 删除按钮显隐 = `ctx.item.value?.permissions?.owned && ctx.hasPermission('vault:item:delete') && !ctx.previewMode.value`，前端只渲染、不判身份。
- **展示组件只读且不感知预览**：不读配置、不按 role 过滤、不请求接口。文件名 / 类型 / 大小 / URL 全部由服务端生成；role 由上传方写入，本积木只用它拼删除标识，并映射为表格里的角色列。

## 数据契约

`dataContract.fileSlots` 声明了一个附件槽位：`{ slot: "files", role: "attachment", label: "文件", mimes: ["*"], accept: "*/*", multiple: true, required: false, allowCustomRoles: true }`。`fieldSchema` 为空：本积木没有结构化字段，文件就是它的全部内容。`mimes: ["*"]` 表示服务端嗅探出的任意 MIME 都接受（单文件上限 100MB）。

`dataContract.sampleValues.files` 是供预览渲染的示例文件 JSON（`role / name / mime / size / updatedAt`），图片缺 `url` 时由预览层自动补内联 SVG；模板展示页预览与积木预览都用它构造与详情页同构的 `ItemViewContext` 喂给 `index.vue` 真实渲染，组件本身没有任何「预览模式」分支或示例文案。

## 安装 / 卸载

- 种子来源：`manifest.json` 的 `dataContract` + 名称/分组/版本，经 `npm run blocks:sync` 生成 `src/app/vault/seed/blocks.seed.json`；后端启动时 `seed-sync` 自动同步进 `vault_blocks`（`source=builtin`）。
- 卸载：`DELETE /api/vault/v1/blocks/file-block`（`vault_admin`）软删并停用；在积木库勾选「显示已停用」后点「安装」或 `POST /api/vault/v1/blocks/file-block/install` 可恢复。
- 前端自动发现：`src/blocks/index.ts` 用 `import.meta.glob('./*/manifest.json')` 扫描本目录，`getBlockComponent('file-block')` 返回 `index.vue` 的异步加载器，`getBlockEditComponent('file-block')` 返回 `edit.vue` 的异步加载器。

## 接入详情页

详情页 `ItemDetail.vue` 按模板绑定的积木位渲染：内置布局六块走专用渲染器，其余走 `extraBlocks`。
文件积木作为 Vue 组件，通过 `getBlockComponent(code)` 动态加载并嵌入，只传入 `ctx`（`ItemViewContext`）；无配置参数。
详情编辑弹窗与新建页 `NewBlockEditorsPanel.vue` 通过 `getBlockEditComponent('file-block')` 加载 `edit.vue`，传入 `{ ctx: BlockEditContext, group: BlockGroup }` 渲染上传界面（新建页与详情编辑弹窗都先暂存，提交 / 保存时统一上传）。

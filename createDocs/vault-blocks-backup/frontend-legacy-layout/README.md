# 前端旧布局 / 旧槽位代码备份

> 备份时间：2026-12-15
> 备份原因：清理「固定六块 layout-*」旧布局积木与「Markdown 独立槽位」假设，前端相关实现全部清掉后按新积木架构重新开发。
> 本目录**不参与运行时加载、不参与打包**，仅供人工查阅与重新开发时对照。

## 目录组织

按仓库相对路径原样保存（`vault/src/...`、`src/...`），可直接与清理后的源码对照 diff。

## 文件清单与清理原因

### 旧布局积木（固定六块 `layout-overview` / `layout-specbar` / `layout-structure` / `layout-prompt` / `layout-files` / `layout-meta`）

| 文件 | 旧职责 |
|---|---|
| `vault/src/utils/template-blocks.ts` | `TEMPLATE_BLOCK_ORDER`、`TEMPLATE_BLOCK_META`、`COVER_FLOW_STYLES`、`iconSvg`、`blockAlive` |
| `vault/src/utils/template-view.ts` | `BLOCK_ROLE` 旧块角色映射、Markdown 槽位派生、`detailSections`/`editorUi` 旧逻辑 |
| `vault/src/utils/meta-blocks.ts` | `BLOCK_META_FIELDS`（四块 layout-* 的 `other` 读写） |
| `vault/src/utils/block-display.ts` | 六块 `layout-*` 的 HTML 渲染与 `BLOCK_DISPLAY_CSS` |
| `vault/src/utils/block-preview.ts` | `mockLayoutMeta` 假数据、旧 `ui === 'spec'/'markdown'` 预览分支 |
| `vault/src/utils/item-spec.ts` | 从 `layout-structure.other` 派生规格结构数据 |
| `vault/src/utils/item-create-slot.ts` | 槽位标签、`markdown` 文本域参数、`slot.role === 'meta'` 特判 |
| `vault/src/utils/useItemDisplay.ts` | `SPEC_META_KEYS` / `layout-structure` 结构化字段 |
| `vault/src/utils/useItemGallery.ts` | `previewHint` 读 `layout-overview.interactions` |
| `vault/src/utils/useItemPrompts.ts` | `promptText` 读 `layout-prompt.prompt`；`uploadPromptText` 硬编码旧块说明 |
| `vault/src/utils/useItemEditSlots.ts` | `mdSlotSections` / `slotText` / `editSlots` 旧槽位编辑 |
| `vault/src/theme/themes/default/standard/item/useSpecView.ts` | 读 `layout-specbar.specbar` + `ItemSpec*` 布局计算 |
| `vault/src/theme/themes/default/standard/item/useCoverFlow.ts` | 封面流样式（`layout-overview.config.flow`） |
| `vault/src/theme/themes/default/standard/item/useJsonPanel.ts` | JSON 面板（属旧详情区块） |
| `vault/src/theme/themes/default/standard/item/index.vue` | `blockOn('layout-*')` / `blockOrder('layout-*')` 全部详情区块 |
| `vault/src/theme/themes/default/standard/item/ItemEditDialog.vue` | 旧槽位编辑、复刻提示词 textarea、附件区 |
| `vault/src/theme/themes/default/standard/new/index.vue` | 固定三块（规格速览 / 复刻提示词 / 其他文件）区块 |
| `vault/src/theme/themes/default/standard/templates/index.vue` | 六块编排、封面流设置、旧槽位下拉、模板预览静态概况卡 |
| `vault/src/theme/themes/default/standard/templates/BlockLibrary.vue` | 积木库（保留，仅核对无演示积木） |
| `vault/src/theme/themes/default/standard/templates/TemplateCard.vue` | 模板卡片（保留） |
| `vault/src/views/item/ItemDetail.vue` | `blockOn/blockOrder/extraBlocks` 旧特判、prompt/markdown 写回 |
| `vault/src/views/create/ItemCreate.vue` | `slots/slotContents/blockGroups/specbarMetrics/promptText` 旧创建流 |
| `vault/src/views/templates/Templates.vue` | `DEFAULT_TEMPLATE_BLOCKS`、`slots/metaFields/detailSections` 旧草稿 |
| `vault/src/utils/template-display-utils.ts` | 旧 `RENDERER_OPTIONS`/`UI_OPTIONS`/`hasHtmlRule` |
| `vault/src/theme/views/item.ts` / `new.ts` / `templates.ts` | 旧页面 ctx 契约（`ItemSpec*`、`SpecbarMetric`、旧预览 ctx 等） |
| `vault/src/constants/vault.ts` | `MARKDOWN_BLOCK`、`RoleUi` 中 `markdown`/`spec` |
| `vault/src/stores/templates.ts` | `emptyTemplate` 中旧 `slots/metaFields/detailSections/defaults` |
| `vault/src/api/types.ts` | `TemplateBlockCode` 旧六块、`VaultTemplateSlot` 旧字段 |
| `src/app/vault/services/slot-derive.js` + `src/__tests__/app/vault-slot-derive.test.js` | 后端旧槽位派生（含 markdown/text 派生），生产代码无调用方 |

## 已确立的新方向（清理依据）

1. **Markdown 是积木，不是槽位**：`VaultBlock` 以 `code` 独立注册；模板编排只绑定 `blocks`（`vault_template_blocks`），不再从 `fieldSchema` 派生 `type: 'markdown'` 槽位。
2. **不保留任何旧布局积木**：六块 `layout-*` 停止在模板/详情/创建/预览里的特判，全部重新开发。
3. **字段契约直出**：`deriveMetaFields` 不再排除 `markdown`/`text` 字段，文本字段统一走普通动态表单；`deriveSlots` 只按 `fileSlots` 生成文件槽。

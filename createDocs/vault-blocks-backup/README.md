# 藏宝阁旧积木定义备份

> 备份时间：2026-12-13
> 备份原因：积木定义全部 DB 化 + kind 概念删除后，旧积木从当前开发内容中清除，待逐个重新开发。
> 本目录**不参与运行时加载、不参与打包**，仅供人工查阅与重新开发时对照。

## 目录内容

| 文件 | 来源 | 说明 |
|---|---|---|
| `blocks.seed.backup.json` | `src/app/vault/seed/blocks.seed.json`（清空前） | 15 个积木的**新数据契约**版本：`fieldSchema` / `fileSlots` / `specPrompt` / `sampleValues` / `version` / `protocol`。这是 DB 化后启动种子同步用的格式。 |
| `legacy-block-json/*.block.json` | git `HEAD:src/app/vault/blocks/*.block.json`（15 个） | 旧积木定义原件：含 `ui` / `renderer` / `editor` / `display` / `codeHtml` / `accept` 等前端展示与交互声明。 |

## 15 个积木清单

`any-file` / `audio` / `card-flow` / `code-snippet` / `document` / `image-preview` /
`layout-files` / `layout-meta` / `layout-overview` / `layout-prompt` / `layout-specbar` /
`layout-structure` / `markdown` / `model3d` / `video`

## 重新开发须知

1. **数据契约进 DB**：积木定义的唯一来源是 `vault_blocks` 表。新积木通过
   `POST /api/vault/v1/blocks` 创建，或写回 `src/app/vault/seed/blocks.seed.json`
   由启动种子同步入库。字段结构见备份的 `blocks.seed.backup.json`。
2. **UI / 渲染归前端注册表**：旧 `ui` / `renderer` / `codeHtml` / `display`
   不再进 DB，改在前端 `vault/src/blocks/registry.ts` 按 `code` 注册 Editor / Renderer。
   （前端本轮冻结，未改动；这份备份是重新开发时的字段对照来源。）
3. **API 契约**：见 `src/app/vault/docs/api-contract.md`，其中「积木数据契约」一节
   写全了 `fieldSchema` / `fileSlots` / `specPrompt` / `sampleValues` 的结构与校验规则。

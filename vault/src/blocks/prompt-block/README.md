# 积木 `prompt-block`

## 目录结构

```
prompt-block/
  manifest.json   # 清单：名称/分组 + 数据契约（dataContract）
  index.vue       # Vue 展示组件（按目录自动发现，无需在 manifest 写路径）
  README.md       # 本文件
```

## 当前预设：`blank`（空白）

生成的初始 `dataContract`：

```json
{
  "fieldSchema": [],
  "fileSlots": [],
  "specPrompt": "",
  "sampleValues": {}
}
```

按实际业务修改 `dataContract` 即可（字段 type 闭集与 fileSlots 约束见 `vault/新积木开发指南.md`）。

## 接入 / 安装步骤

1. 在 `index.vue` 中实现展示界面，只用 `ctx` 提供的数据与 `--mauth-*` 主题令牌。
2. 构建前端并重启后端：`npm run build:web` 会自动同步种子到 `src/app/vault/seed/blocks.seed.json`，启动时种子同步自动安装进 `vault_blocks`。
3. 打开「模板管理 → 模板 → 编辑」，在「积木编排」里加入 `prompt-block`，保存后新条目即可填写与展示。

## 说明

- 前端 `vault/src/blocks/index.ts` 会自动发现 `src/blocks/*/manifest.json` 与 `index.vue`，无需手工注册。
- 积木的增删改只改本目录与种子，不改数据库表结构；内置积木在「积木库」可停用/卸载/重新安装。

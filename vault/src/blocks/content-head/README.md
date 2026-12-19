# 内容头积木（content-head）

展示条目头部基础信息：**名称（title）+ 可见性徽章 / publicId 胶囊 / 简介（summary）/ 标签（tags）/ 更新时间（updatedAt）**。
数据全部来自条目本身，由新建页「基础信息」与详情页「编辑资料」弹窗维护；本积木只负责只读展示，不额外配置字段、不上传文件。

## 目录结构

```
content-head/
  manifest.json   # 清单：名称/分组/版本 + 空数据契约（fieldSchema=[]、fileSlots=[]）+ 预览样例
  index.vue       # Vue 展示组件（详情页 / 预览共用，不感知预览）
  README.md       # 本文件
```

## 展示规则

- 名称：`ctx.item.value.title`，空值兜底「未命名条目」。
- 可见性徽章：`ctx.item.value.visibility` 经 `visibilityMeta()` 取「公开 / 仅高级会员 / 仅管理员」文案与色调；非法值或缺省时不渲染。
- publicId：`ctx.item.value.publicId`，轻量胶囊 `ID · 等宽值 + 复制键`；点击复制纯前端 `copyText`，按钮 1.6s 后复原，底部居中弹出 `已复制 {publicId}` Toast（约 1.8s 消失）。
- 简介：`ctx.item.value.summary`，空值不渲染；行宽上限 68ch，默认两行截断，仅在内容超出两行时显示「展开全部 / 收起」按钮（`scrollHeight` 实测，窗口尺寸变化时重测）。
- 标签：`ctx.item.value.tags`（数组，兼容分隔文本），自动去空、去重、保持顺序；前 3 个直接展示（首个略重），超出收进 `+N` 虚线键，展开后显示「收起」；无标签时整块隐藏。
- 更新时间：`ctx.item.value.updatedAt` 格式化为 `YYYY-MM-DD`，显示「更新于 {日期}」；无有效时间时不渲染。
- 无任何操作按钮与权限判断，也不读取 `config`；样式只使用 `--mauth-*` 主题令牌，浅色 / 深色自适应。
- 外框（白底 / 边框 / 圆角 / 阴影）由宿主 `.panel` 提供（详情页 `section.panel.extrablock`、预览弹窗 `section.panel.tpl-previewdialog__card`），组件本身不带外框，避免叠卡。
- 复制 Toast 通过 `Teleport to="body"` 挂载（`fixed` 底部居中、`z-index: 3200`、不拦截点击），避免被弹窗 `transform` 或 `overflow` 裁剪。
- 不需要 `edit.vue`：相关字段都在条目基础表单（新建页元数据 / 详情「编辑资料」）里填写，新建页积木编辑区不会为本积木生成空卡片。

## 数据契约与预览

`dataContract.fieldSchema`、`fileSlots` 均为空数组（本积木不收集字段、不接收文件），`specPrompt` 为空串。

`dataContract.sampleValues.item` 是**预览保留键**（与 `files` 同类，不进入 `other`、也不会被写入生成规范参考格式）：

```json
{
  "item": {
    "title": "示例条目名称",
    "summary": "这是一句示例简介，用来预览内容头在详情页里的排版效果。",
    "publicId": "DEMO000001",
    "tags": ["示例标签", "视觉设计", "角色设定"]
  }
}
```

- 积木库 / 模板管理里的「积木预览」：`buildBlockPreviewContext()` 用 `sampleValues.item` 填充假条目的标题、简介、publicId、标签，可见性固定 `public`、更新时间固定为预览常量，再喂给真实 `index.vue` 渲染；
- 模板展示页预览：`buildTemplatePreviewContext()` 用模板本身的名称、简介、标签与草稿可见性构造假条目（与模板预览整页一致）。

## 安装 / 卸载

- 种子来源：`manifest.json` 经 `npm run blocks:sync` 生成 `src/app/vault/seed/blocks.seed.json`；后端启动 `seed-sync` 自动写入 `vault_blocks`（`source=builtin`）。
- 卸载：`DELETE /api/vault/v1/blocks/content-head`（`vault_admin`）软删并停用；积木库勾选「显示已停用」后点「安装」或在启动种子同步恢复。
- 前端自动发现：`src/blocks/index.ts` 的 `import.meta.glob('./*/manifest.json')` 与 `'./*/index.vue'` 自动注册，无需改注册表。

## 接入模板

到「模板管理 → 模板 → 编辑」的「积木编排」里加入 `content-head`（一般放最前，sortOrder 10），保存后新条目与现有条目详情页都会在正文顶部渲染内容头。

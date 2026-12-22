/**
 * LiquidGlass-Vue 详细介绍数据（更新 vault 条目 -Z0RqWpLgFLu）
 */
const SOURCE_URL = 'https://www.douyin.com/jingxuan?modal_id=7717634661367206906';
const REPO_URL = 'https://github.com/TuDouPn/LiquidGlass-Vue';
const SITE_URL = 'https://www.shenduzhiyou.com';
const PLAYGROUND_URL = 'https://www.shenduzhiyou.com/playground';
const NPM_URL = 'https://www.npmjs.com/package/@thegw/liquidglass-vue';

const SUMMARY =
  'LiquidGlass-Vue 是基于 Vue 3 的液态玻璃组件库：WebGL2 实时折射背景、色散与边缘高光，内置 26 个组件 + 扫幕页面过渡，支持动态背景（live）、Glass Playground 调参、键盘 / ARIA 与 reduced-motion；WebGL2 不可用时自动降级为 CSS 毛玻璃。npm 安装 @thegw/liquidglass-vue，支持 PC 与移动端。';

const TAGS = ['github', 'UI 设计', 'Vue', 'Vue 3', '组件库', '液态玻璃', 'WebGL2', '开源'];

const COMPONENT_GROUPS = [
  {
    title: '动作与操作',
    en: 'Actions / Operations',
    items: [
      ['GlassButton', '玻璃按钮', '主操作按钮，按压有玻璃形变与反馈'],
      ['GlassActionButton', '动作按钮', '带图标 / 强调态的操作按钮'],
      ['GlassButtonGroup', '按钮组', '一组关联操作（如 −10 / +10）'],
      ['GlassTabBar', '底部导航栏', 'mode=both/icon/text；滚动可收起为图标，支持自定义展开/收起'],
      ['GlassTabs', '分段切换', '日 / 周 / 月等平级分段切换'],
      ['GlassSlideToConfirm', '滑动确认', '拖动滑块完成确认，防误触'],
      ['GlassSwipeList', '滑动操作列表', '滑动删除 / 操作；exitAnimation 支持 particles / slide / scale / fold / liquid'],
      ['GlassDropdownMenu', '下拉菜单', '触发式下拉菜单'],
      ['GlassMenu', '操作菜单', '上下文操作菜单']
    ]
  },
  {
    title: '展示',
    en: 'Display',
    items: [
      ['GlassCard', '玻璃卡片', '液态玻璃容器，承载任意内容'],
      ['GlassCarousel', '玻璃轮播', '玻璃质感轮播展示'],
      ['GlassBadge', '状态徽标', '数字 / 状态点徽标'],
      ['GlassPopover', '气泡浮层', '锚点气泡浮层'],
      ['GlassAccordion', '手风琴', '折叠 / 展开内容分组']
    ]
  },
  {
    title: '表单',
    en: 'Forms',
    items: [
      ['GlassInput', '输入框', '玻璃质感文本输入'],
      ['GlassSearch', '搜索框', '搜索输入与清空'],
      ['GlassSelect', '选择器', '下拉选择'],
      ['GlassSlider', '范围滑杆', '连续值调节（如音量）'],
      ['GlassSwitch', '玻璃开关', '布尔开关'],
      ['GlassCheckbox', '玻璃复选框', '多选'],
      ['GlassRadioGroup / GlassRadio', '玻璃单选框', 'v-model 单选，支持 options 或插槽；name 提交选中值'],
      ['GlassDateReel', '日期滚轮', '滚动选择日期']
    ]
  },
  {
    title: '反馈',
    en: 'Feedback',
    items: [
      ['GlassThinkingOrbs', '思考球', 'AI 思考 / 加载状态动画'],
      ['GlassSheet', '底部抽屉', 'v-model 开合、snap 比例、snap-points、showClose、dismissible、tint、live'],
      ['GlassDialog', '对话框', '模态对话框'],
      ['GlassToaster + toast()', '轻提示', '全局 Toast 提示']
    ]
  },
  {
    title: '页面过渡与实验能力',
    en: 'Transitions & Experimental',
    items: [
      ['sweepPage() / sweepFrom()', '扫幕过渡', '基于 View Transition API；不支持时 sweepPage() 返回 false，由调用方走普通更新'],
      ['getGlassEngine / GlassEngine / GlassView', '自定义玻璃动画', '实验性 API；SSR / 无 WebGL2 时 getGlassEngine() 返回 null，需保留静态降级并在 view.lost() 恢复']
    ]
  }
];

const DOCS = [
  {
    title: '详细介绍：LiquidGlass-Vue 液态玻璃组件库',
    content: `# LiquidGlass-Vue：Vue 3 液态玻璃组件库

> 项目仓库：${REPO_URL}
> 官网 / 文档：${SITE_URL}
> 在线实验室：${PLAYGROUND_URL}
> npm：\`@thegw/liquidglass-vue\`
> 来源视频：${SOURCE_URL}（@GW Nexus · 2026-12-10）
> 许可：MIT（保留上游版权与许可，见 LICENSE.upstream）

## 一句话介绍

LiquidGlass-Vue 是面向 Vue 3 的开源液态玻璃 UI 组件库：玻璃表面能**实时折射背景颜色与图案**，带边缘高光与轻微色散；内置 **26 个组件 + 扫幕页面过渡**，支持 PC 与移动端；WebGL2 不可用时自动降级为 CSS 毛玻璃，组件依然可操作。

## 核心特性

- **实时 WebGL2 折射**：玻璃不只是模糊，而是实时折射背景；带色散与边缘高光。
- **26 个组件 + 页面过渡**：从按钮、卡片、表单控件到抽屉、对话框、Toast、底部导航、滑动列表，以及扫幕过渡。
- **共享 WebGL2 上下文**：页面上的玻璃组件共享渲染器，只在画面需要更新时绘制，降低重复开销。
- **CSS 降级**：浏览器不支持 WebGL2 时，组件以 CSS 毛玻璃样式显示，依然可以操作。
- **动态背景 live**：支持滚动色带 / 动态背景；静态背景使用默认参数。
- **Glass Playground**：在线调节折射、色散、磨砂参数；本地图片只在浏览器内处理。
- **可访问性**：Vue 版 UI SDK 提供键盘操作、焦点管理和 ARIA 语义；尊重 prefers-reduced-motion（如 GlassSwipeList 会直接移除项）。
- **实验性自定义玻璃 API**：\`getGlassEngine\` / \`GlassEngine\` / \`GlassView\` 与组件共享渲染引擎；SSR / 无 WebGL2 时返回 null，需保留静态降级。

## 安装与引入

要求 Vue 3.5（本地开发 Node.js 22.12+）。

\`\`\`bash
npm install @thegw/liquidglass-vue
\`\`\`

在应用入口导入一次样式：

\`\`\`ts
import '@thegw/liquidglass-vue/style.css'
\`\`\`

基础用法：

\`\`\`vue
<script setup lang="ts">
import { ref } from 'vue'
import { GlassButton, GlassCard } from '@thegw/liquidglass-vue'

const count = ref(0)
</script>

<template>
  <div class="scene">
    <GlassCard class="card">
      <p aria-live="polite">已点击 {{ count }} 次</p>
      <GlassButton @click="count++">点一下</GlassButton>
    </GlassCard>
  </div>
</template>
\`\`\`

> 把 GlassCard / GlassButton 放在彩色渐变或动态背景上，折射和按压反馈才明显。

## 组件一览（26 个 + 扫幕过渡）

${COMPONENT_GROUPS.map(g => `### ${g.title}（${g.en}）\n\n${g.items.map(([en, zh, d]) => `- **${zh}**（\`${en}\`）：${d}`).join('\n')}`).join('\n\n')}

## 关键组件用法要点

- **GlassTabBar（底部导航栏）**：\`mode="both"\`（默认图标+文字）/ \`"icon"\` / \`"text"\`；向下滚动可收起为图标；支持 \`:mode="{ expanded: 'both', collapsed: 'text' }"\` 自定义；每项需要 \`label\`。
- **GlassSheet（底部抽屉）**：\`v-model\` 控制开合、\`v-model:snap\` 当前比例、\`snap-points\`（如 \`[0.3, 0.6, 0.9]\`）、\`showClose\`（默认 true）、\`dismissible\`、\`tint\`、\`live\`。
- **GlassSwipeList（滑动操作列表）**：\`exitAnimation\` 可选 \`particles\`（默认）/ \`slide\` / \`scale\` / \`fold\` / \`liquid\`；每项需要稳定 \`id\`。
- **GlassRadioGroup / GlassRadio**：\`v-model\` 绑定选中值（\`null\` 可清空）；\`options\` 或默认插槽；设置 \`name\` 时表单只提交选中值。
- **扫幕过渡**：\`sweepPage()\` / \`sweepFrom()\` 基于 View Transition API；\`sweepPage()\` 在不支持时返回 \`false\`，调用方继续执行普通更新逻辑。
- **GlassEngine / GlassView**：\`getGlassEngine()\` 在 SSR 或无 WebGL2 时返回 \`null\`；准备静态降级，并在 \`view.lost()\` 恢复。

## 浏览器支持与注意

- 背景折射依赖 **WebGL2**；不支持时 GlassCard 等自动降级为 CSS 毛玻璃。
- 扫幕过渡依赖 **View Transition API**；不支持时走普通更新。
- SSR：\`getGlassEngine()\` 返回 null，不要在服务端直接创建引擎。
- 动态效果较多，务必提供 \`prefers-reduced-motion\` 降级；低端设备可用 CSS 降级。
- 许可 MIT；上游为 Bilal Abdullah Gürşen 的 Liquid Glass UI（保留上游版权与许可）。
- 视频 / 官网介绍基于 2026-12 信息；组件 API 以仓库 README 与官网文档为准。`
  },
  {
    title: '组件速查与接入提示词',
    content: `# LiquidGlass-Vue 接入速查

## 1. 选组件

- 按钮 / 操作：GlassButton、GlassActionButton、GlassButtonGroup、GlassSlideToConfirm
- 导航 / 分段：GlassTabBar、GlassTabs
- 列表操作：GlassSwipeList（particles / slide / scale / fold / liquid）
- 展示：GlassCard、GlassCarousel、GlassBadge、GlassPopover、GlassAccordion
- 表单：GlassInput、GlassSearch、GlassSelect、GlassSlider、GlassSwitch、GlassCheckbox、GlassRadioGroup、GlassDateReel
- 反馈：GlassThinkingOrbs、GlassSheet、GlassDialog、GlassToaster / toast()
- 过渡：sweepPage() / sweepFrom()
- 自定义渲染：getGlassEngine / GlassEngine / GlassView

## 2. 接入顺序

1. 确认 Vue 3.5 项目；\`npm install @thegw/liquidglass-vue\`；
2. 入口只导入一次 \`@thegw/liquidglass-vue/style.css\`；
3. 把组件放到有颜色 / 图案 / 动态背景的场景上；
4. 用 \`live\` 支持动态背景，静态场景用默认参数；
5. 检查 WebGL2 不可用时的 CSS 降级；
6. 检查键盘 / 焦点 / ARIA 与 prefers-reduced-motion；
7. 需要自定义玻璃动画时再使用 GlassEngine，并处理 SSR null 与 view.lost()。

## 3. 常见坑

- 背景是纯色 / 纯白时，液态玻璃几乎看不出折射 → 先用彩色渐变或图片背景验证；
- 页面有很多玻璃组件时共享 WebGL2 上下文，不要每个组件单独创建引擎；
- 扫幕过渡不是所有浏览器支持，\`sweepPage()\` 返回 false 时不要阻塞页面更新；
- 不要忽略 reduced-motion；SwipeList 等动画需要降级；
- 本地图片只在浏览器内处理（Playground），不要把用户图片上传到第三方。`
  }
];

const PROMPTS = [
  {
    title: '在 Vue 3 项目中接入 LiquidGlass-Vue',
    prompt:
      '我有一个 Vue 3.5 项目，想接入 @thegw/liquidglass-vue。请给出最小接入方案：1) 安装命令与入口样式导入；2) 用 GlassCard + GlassButton + GlassTabs 做一个带彩色动态背景的示例；3) 说明 GlassTabBar 的 mode 与 GlassSheet 的 snap / snap-points / dismissible 用法；4) 列出 WebGL2 不可用、View Transition API 不支持、SSR 与 prefers-reduced-motion 的降级检查。不要编造未提供的 API。',
    hint: '适合新项目接入或 PoC'
  },
  {
    title: '做一个液态玻璃交互面板',
    prompt:
      '请基于 LiquidGlass-Vue 的组件风格，帮我设计一个液态玻璃交互面板：{场景描述}。要求：使用玻璃卡片 + 玻璃按钮 + 分段切换 + 开关 + 滑杆 + 底部抽屉；背景用流动彩色渐变体现折射；按钮有按压反馈；抽屉支持 snap-points 与点击外部关闭；提供 reduced-motion 降级与键盘焦点样式。先输出组件清单和状态设计，再给出代码。',
    hint: '把组件库能力落到具体界面'
  },
  {
    title: '排查液态玻璃效果不明显',
    prompt:
      '我用 LiquidGlass-Vue 做了页面，但玻璃折射效果不明显 / 像普通半透明卡片。请按以下方向逐项排查：1) 背景是否为纯色或对比太弱；2) WebGL2 是否可用、是否触发了 CSS 降级；3) 是否给动态背景传了 live；4) 是否多个组件重复创建引擎；5) 是否被父级 overflow / transform / filter 影响；6) 低端设备性能与 reduced-motion 降级。给出可执行的修复步骤。',
    hint: '对应浏览器支持与降级要点'
  }
];

const LINKS = [
  {
    title: '原视频：LiquidGlass-Vue：Vue3 液态玻璃 UI 库（@GW Nexus）',
    url: SOURCE_URL,
    description: '2026-12-10 · 本条目来源视频',
    tag: '来源视频'
  },
  {
    title: 'GitHub — TuDouPn/LiquidGlass-Vue',
    url: REPO_URL,
    description: 'LiquidGlass-Vue 开源仓库（MIT；含 README / 组件源码 / 文档站）',
    tag: 'GitHub 仓库'
  },
  {
    title: '官网 — LiquidGlass-Vue 文档与组件演示',
    url: SITE_URL,
    description: '中文 / 英文文档、组件演示、快速开始',
    tag: '官网'
  },
  {
    title: 'Glass Playground — 在线调节折射 / 色散 / 磨砂',
    url: PLAYGROUND_URL,
    description: '在线实验室；本地图片只在浏览器内处理',
    tag: '在线工具'
  },
  {
    title: 'npm — @thegw/liquidglass-vue',
    url: NPM_URL,
    description: 'npm 安装包：npm install @thegw/liquidglass-vue',
    tag: 'npm'
  }
];

export { SUMMARY, TAGS, COMPONENT_GROUPS, DOCS, PROMPTS, LINKS };

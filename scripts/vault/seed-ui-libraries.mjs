/**
 * 一次性内容种子：派大鑫《免费ui组件库》视频整理（6 个宝藏 UI 组件库）
 *
 * 落库内容（幂等，可重复执行）：
 *   1. 模板 `ui-library-guide`「UI 组件库推荐」（10 个积木，含 file-block 以支持 cover role）；
 *   2. 集合「前端开发 / UI 组件库」；
 *   3. 完整条目「Vibecoding 界面美化：6 个宝藏 UI 组件库推荐」，visibility=admin_only（进入审核）；
 *   4. 媒体槽位上传 HTML 交互速览页（media-html）+ 自包含 HTML 封面（role=cover）。
 *
 * 来源视频：https://www.douyin.com/jingxuan?modal_id=7704266431650993763
 * 用法：node --env-file=.env scripts/vault/seed-ui-libraries.mjs
 */
import 'dotenv/config';
import crypto from 'node:crypto';
import { loadAllModels } from '../../src/framework/persistence/db/models.js';
import { getModel } from '../../src/framework/persistence/db/index.js';
import { logStdout } from '../../src/framework/support/log/index.js';
import templateService from '../../src/app/vault/services/template.service.js';
import collectionService from '../../src/app/vault/services/collection.service.js';
import itemService from '../../src/app/vault/services/item.service.js';
import fileService from '../../src/app/vault/services/file.service.js';
import itemDao from '../../src/app/vault/dao/item.dao.js';
import fileDao from '../../src/app/vault/dao/file.dao.js';

const TEMPLATE_CODE = 'ui-library-guide';
const TEMPLATE_BLOCKS = [
  'content-head',
  'media-block',
  'file-block',
  'workflow-block',
  'principles-block',
  'steps-block',
  'prompt-block',
  'checklist-block',
  'markdown-block',
  'links-block'
];

const ITEM_TITLE = 'Vibecoding 界面美化：6 个宝藏 UI 组件库推荐';
const ITEM_SUMMARY =
  '基于派大鑫《免费ui组件库》视频（01:31）整理：BoardUI、Bencho、HeroUI Pro、beUI Pro、Libraries.dev、Watermelon UI。按苹果系、交互细腻、精致成熟、设计感、未来感与多设计方向给出选型建议，附官网链接、HTML 交互速览与可直接复制的 Vibecoding 提示词。';
const ITEM_TAGS = ['UI 组件库', 'Vibecoding', 'React', '设计系统', '前端资源', '网页设计'];
const SOURCE_URL = 'https://www.douyin.com/jingxuan?modal_id=7704266431650993763';

const TEMPLATE_AI_PROMPT = `用于生成「UI 组件库推荐」类条目。要求：
1) 先按风格 / 适用场景整理组件库清单（名称、风格关键词、最适合的页面类型、官网），不要编造未核实的网址、价格或功能；
2) workflow-block 写「选型 → 试用 → 约束 → 生成 → 验收」流程，principles-block 写选型原则（正例 / 反例），steps-block 写落地步骤；
3) prompt-block 提供可直接复制的选型、风格约束、参考拆解与动效提示词，checklist-block 提供交付前 UI 检查项；
4) markdown-block 存完整视频笔记与速查表，links-block 列出官网与原视频来源。`;

const COLLECTION_DOC = `# UI 组件库

收集适合 Vibecoding / 前端项目的 UI 组件库、设计系统与参考资源，按风格与使用场景整理，方便快速选型和交给 AI 参考。

## 当前条目

- **Vibecoding 界面美化：6 个宝藏 UI 组件库推荐**：BoardUI / Bencho / HeroUI Pro / beUI Pro / Libraries.dev / Watermelon UI（来源：派大鑫《免费ui组件库》）。

## 怎么用

1. 先按产品风格在条目里选定 1 个主库 + 1 个补充库；
2. 把官网参考交给 AI 拆解成 tokens（色彩 / 字体 / 圆角 / 阴影 / 间距）；
3. 用提示词约束生成，再用验收清单检查组件状态与动效。`;

/* ── 积木内容 ─────────────────────────────────────────────────────────── */

const workflowOther = {
  title: 'Vibecoding 选组件库的 5 步流程',
  subtitle: '先定风格，再看交互与覆盖度，最后才把参考交给 AI',
  stages: [
    {
      no: '01',
      name: '先定风格',
      tool: '视频章节 + 产品定位',
      description:
        '先确定产品要传递的气质：干净克制的苹果系、交互细腻、精致成熟、强设计感、未来 AI 感，还是还没想好、想多逛几种方向。',
      output: '1 个主风格 + 1 个备选方向',
      hint: '风格先于组件数量；不要一开始就混搭多个库'
    },
    {
      no: '02',
      name: '看真实交互',
      tool: 'Bencho / HeroUI Pro 官网',
      description: '直接打开官网体验按钮、菜单、滑块、拖拽、加载态与主题切换；视频强调「能直接在网页上体验和调整」的细节最值得参考。',
      output: '交互质感与状态清单',
      hint: '只看静态截图会漏掉 hover / 按压 / 过渡 / 焦点管理'
    },
    {
      no: '03',
      name: '查组件与模板覆盖',
      tool: 'BoardUI / HeroUI Pro / beUI Pro / Watermelon UI',
      description:
        '按你要做的页面类型核对覆盖度：后台/数据看板看表格、图表与信息层级；落地页看 blocks / sections；AI 产品看对话与思考状态组件。',
      output: '主库 + 补充库',
      hint: '视频是个人推荐，授权、价格与可用组件以官网当前信息为准'
    },
    {
      no: '04',
      name: '把参考交给 AI',
      tool: 'Vibecoding + prompt-block',
      description:
        '把选定库的官网截图或页面结构交给 AI 拆成设计 tokens（色彩 / 字体 / 圆角 / 阴影 / 间距 / 动效），再用风格约束提示词生成页面。',
      output: '统一风格的 tokens 与页面代码',
      hint: '让 AI 参考风格与规则，不要照抄别人的品牌素材'
    },
    {
      no: '05',
      name: '验收与沉淀',
      tool: 'checklist-block + 自己的 prompt',
      description: '按交付前检查清单逐项检查组件状态、信息层级与动效；把可复用的 tokens、组件写法和提示词沉淀下来，下次直接复用。',
      output: '可复用的 UI 规范与提示词',
      hint: '每做完一个页面，把验证过的 tokens 固化，而不是每页重写'
    }
  ],
  note: '这 6 个库不是让你全装进项目，而是按风格找参考：先选 1 个主库对齐气质，再用 1 个补充库补足特定场景。'
};

const principlesOther = {
  title: '选型原则：按风格找参考，不要堆库',
  subtitle: '视频里 6 个组件库覆盖了 6 种不同气质，先明确要哪一种',
  principles: [
    {
      no: '01',
      title: '先风格，后组件',
      rule: '先确定产品要传递的气质，再挑对应风格的组件库；一个项目只保留一个主风格来源。',
      why: '风格不统一时，组件再多也像拼装；用户感知到的是整体的克制、精致或未来感。',
      example: '后台与数据看板优先参考 BoardUI 的干净克制苹果系：柔和配色、圆润卡片、清晰信息层级。',
      antiPattern: '同一页面混用三套不同圆角、阴影、配色的组件，看起来像从不同产品拼起来。'
    },
    {
      no: '02',
      title: '交互细节决定精致度',
      rule: '把按钮、菜单、滑块、拖拽、加载态这些小地方当成产品品质的一部分，先体验再选型。',
      why: '视频里 Bencho 的核心价值是可直接在网页上体验和调整的 micro-interactions：磁吸选择、滑动确认、卡片拖拽。',
      example: '先在官网试一遍按压、拖拽、滑动确认的反馈，再把对应状态写进自己的组件规范。',
      antiPattern: '只看静态截图选库，结果 hover、按压、过渡和加载状态全靠临时发挥。'
    },
    {
      no: '03',
      title: '设计系统比单个组件更重要',
      rule: '优先选有完整 tokens（字体 / 间距 / 圆角 / 颜色）与主题能力的库，让 AI 按同一套规则生成。',
      why: 'HeroUI Pro 这类库强调组件、模板与 AI 工具链，并支持从品牌生成设计系统、切换主题，能让后台与个人工具保持一致的精致成熟感。',
      example: '用品牌色、字体层级、圆角、阴影组成一份 tokens，再让 AI 生成页面时引用它。',
      antiPattern: '每个页面手写一套颜色和间距，改一个主色要全站搜索替换。'
    },
    {
      no: '04',
      title: '未来感留给 AI 状态',
      rule: '动态光球、声音光环、液态金属这类效果适合表达 AI 正在思考、聆听或生成，不要满屏滥用。',
      why: 'Libraries.dev 的组件本质是状态表达工具；在正确时刻出现才有科技感，泛滥会干扰阅读。',
      example: 'AI 等待回答时显示 thinking orb，语音输入时显示 voice ring，普通表格页保持克制。',
      antiPattern: '在后台列表、表单和正文页面堆满发光动效，导致信息难读、性能变差。'
    }
  ],
  note: '视频是作者个人观点与当时官网展示；实际选型还要核对项目技术栈、授权协议与团队维护成本。'
};

const stepsOther = {
  steps: [
    {
      title: '收集参考',
      description: '从六个官网里挑 1 个主库 + 1 个补充库，保存官网链接与关键页面截图；不要一开始就把多个库混在一起。',
      command: '',
      note: '官网链接见条目底部「相关链接」'
    },
    {
      title: '写风格约束',
      description: '把主色、中性色、字体层级、圆角、阴影、间距节奏与动效时长写成简短规范，参考 HeroUI Pro 的 tokens 思路。',
      command: '',
      note: '先写 tokens 再写页面，AI 输出会稳定很多'
    },
    {
      title: '给 AI 明确场景',
      description: '告诉 AI 页面类型（后台 / 看板 / 落地页 / AI 对话）、参考库风格、必须包含的组件状态，以及不要使用的元素。',
      command: '',
      note: '可复制「提示词」积木里的模板直接使用'
    },
    {
      title: '小步生成并对照',
      description: '先生成一个核心页面，对照官网参考检查字体、间距、圆角、色彩与交互状态；发现问题先改 tokens，不要逐页打补丁。',
      command: '',
      note: '每次只改一类问题，避免同时调整颜色和布局'
    },
    {
      title: '沉淀主题与模板',
      description: '把验证过的 tokens、组件状态与提示词整理成自己的主题或模板，下一次新项目直接复用。',
      command: '',
      note: '把「参考」变成「自己的设计系统」'
    }
  ]
};

const promptOther = {
  items: [
    {
      title: '组件库选型助手提示词',
      prompt:
        '我想做 {产品类型}，希望风格是 {干净克制的苹果系 / 交互细腻 / 精致成熟 / 强设计感 / 未来 AI 感 / 还没想好多看几种}。请从 BoardUI、Bencho、HeroUI Pro、beUI Pro、Libraries.dev、Watermelon UI 中推荐 1 个主库 + 1 个补充库，并说明：1) 推荐理由；2) 最适合的页面类型；3) 需要注意的限制（技术栈 / 授权 / 可用组件）。不要编造网址、价格或未核实的功能；不确定的信息请标注「需核实」。',
      hint: '先让 AI 帮你收敛到 1 个主风格，再动手写代码'
    },
    {
      title: 'Vibecoding 风格约束提示词',
      prompt:
        '你是资深 UI 工程师。请参考 {组件库名} 的风格，为 {页面类型} 生成界面代码。先输出设计 tokens：主色、中性色阶、字体层级、圆角、阴影、间距节奏、动效时长；再实现 1 个核心页面。要求：所有按钮、输入框、菜单包含 hover / focus / active / disabled / loading 状态；空态、错误态、加载态齐全；不使用未在 tokens 中声明的颜色和圆角；适配 prefers-reduced-motion。',
      hint: '把 tokens 写清楚，AI 才不会每个区块一个样'
    },
    {
      title: '官网参考拆解提示词',
      prompt:
        '请分析我提供的组件库官网截图 / 页面结构，提取：1) 主色与中性色阶；2) 字体与字号层级；3) 圆角、阴影、边框风格；4) 间距节奏；5) 按钮 / 卡片 / 表格 / 导航的典型样式；6) 可复用的 CSS 变量清单。只描述你实际看到的内容，不要猜测未展示的功能或价格。',
      hint: '截图 + 结构化拆解，比只说「做得好看」有效'
    },
    {
      title: 'AI 状态动效提示词',
      prompt:
        '参考 Libraries.dev 的 thinking orb / voice ring / liquid metal 思路，为我的 AI 对话界面设计 3 个状态动效：1) 正在思考；2) 正在聆听；3) 正在生成。请用 CSS / SVG 实现，提供 prefers-reduced-motion 降级，单次循环 1.2–2.4s，不依赖外部资源，颜色从页面 tokens 派生。',
      hint: '未来感动效只用于 AI 状态，不要堆满整页'
    }
  ]
};

const checklistOther = {
  title: 'Vibecoding 界面交付前检查清单',
  groups: [
    {
      title: '视觉一致性',
      items:
        '[x] 已选定 1 个主风格库作为参考\n[ ] 主色 / 中性色 / 圆角 / 阴影统一来自 tokens\n[ ] 字体层级与间距节奏一致\n[ ] 没有混用互相冲突的组件风格'
    },
    {
      title: '组件状态',
      items:
        '[ ] 按钮有 hover / focus / active / disabled / loading\n[ ] 菜单、下拉、弹窗有打开 / 关闭 / 焦点管理\n[ ] 空态、错误态、加载态齐全\n[ ] 表格 / 看板信息多时仍保持清晰层级'
    },
    {
      title: '交互与动效',
      items:
        '[ ] 拖拽 / 滑动 / 选择等关键交互有即时反馈\n[ ] AI 思考 / 聆听 / 生成状态有明确视觉提示\n[ ] 微交互时长克制（约 120–300ms）\n[ ] 已适配 prefers-reduced-motion'
    },
    {
      title: '交付与复用',
      items:
        '[ ] 已整理可复用的 tokens / 提示词\n[ ] 已对照官网或参考图检查细节\n[ ] 没有把多个库的样式无规则混在一起'
    }
  ]
};

const markdownDocs = [
  {
    title: '视频完整笔记（7 章 + 6 库速查）',
    content: `> 来源视频：派大鑫《免费ui组件库》· 01:31 · 发布于 2026-11-04
> 视频简介：想要 Vibecoding 出来的界面美观，那就不要错过这 6 个宝藏组件库：❶ BoardUI ❷ Bencho ❸ HeroUI Pro ❹ beUI Pro ❺ Libraries.dev ❻ Watermelon UI。从干净克制的苹果风，到精致的交互细节，再到未来感十足的 AI 界面，按你喜欢的风格找参考。

## 00:00 引言

- 主题：想要 Vibecoding 出来的界面美观，不要错过下面这几个组件库。
- 视频按「风格」而不是按「组件数量」来推荐：**先看你喜欢哪种气质，再去找对应参考**。
- 6 个库分别对应：苹果系、交互细腻、精致成熟、设计感、未来感、多种设计方向。

## 00:07 苹果系 · BoardUI

- 官网：<https://www.boardui.com>
- 适合：**后台和数据看板**，信息很多也能排得有条理。
- 风格关键词：干净克制的苹果系感觉、柔和配色、圆润卡片、清晰的信息层级，整体看着舒服。
- 画面中官网展示基于 React 19、Tailwind CSS v4、React Aria、TanStack Table 等现代 React 技术栈；也展示了多智能体界面 / 模板等现成页面。
- 适用场景：后台管理、数据看板、HR / 运营类信息密集型界面。

## 00:20 交互细腻 · Bencho

- 官网：<https://bencho.dev>
- 适合：**打磨按钮、菜单、滑块这些小地方**，让页面操作更流畅。
- 风格关键词：交互细腻、细节精致；官网提供可交互的 micro-interactions 组件库（Hover / Press / Drag / Slide / Swipe / Type / Select / Loading 等分类）。
- 视频特别展示：**磁吸选择、滑动确认、卡片拖拽**，而且都能直接在网页上体验和调整。
- 适用场景：想让常用控件的反馈更有质感，或需要快速试验交互手感。

## 00:36 精致成熟 · HeroUI Pro

- 官网：<https://heroui.pro>
- 适合：**产品后台、个人工具等需要频繁操作的界面**，可以参考它如何兼顾美观和清晰。
- 风格关键词：精致成熟的产品感；字体、间距、圆角和颜色搭配都比较讲究。
- 官网定位：Components, templates, and AI tooling for React and React Native（React / React Native 的组件、模板与 AI 工具链）。
- 视频展示的能力：品牌设计系统映射（输入网址从品牌生成设计系统）、AI interface builder、主题切换（Default / Brutalism / Glass / Move）、完整组件与图表展示。
- 适用场景：中后台、SaaS、个人工具、需要统一设计系统与主题切换的项目。

## 00:50 设计感 · beUI Pro

- 官网：<https://beui.dev/pro>
- 适合：**想要更有设计感、更抓眼球的高级感**，以及有品牌辨识度的产品。
- 风格关键词：渐变、光影、插画和不同形式的版式选择比较多；页面与区块模板丰富。
- 视频展示：组件 / 区块 / 页面模板（如 Agent Plan、Tool Approval、Diff Review、Kanban Board、Audit Trail、Finance Dashboard 等），适合做 Landing Page、营销页与有视觉记忆点的产品界面。
- 适用场景：品牌官网、落地页、需要强视觉表现的展示型页面。

## 01:03 未来感 · Libraries.dev

- 官网：<https://libraries.dev>
- 适合：**未来感 AI 科技感**的界面，特别适合用来表现 **AI 正在思考、聆听或生成的状态**。
- 风格关键词：动态光球（Thinking orbs）、声音光环（Voice ring / Voice direction）、液态金属（Liquid metal / Metal）。
- 官网定位：Libraries and models for next-gen UI（面向下一代 UI 的库与模型，可配合 agent 使用）。
- 适用场景：AI 对话产品、语音助手、Agent 状态反馈、需要表现「正在思考 / 聆听 / 生成」的界面。

## 01:16 多种设计方向 · Watermelon UI

- 官网：<https://ui.watermelon.sh>
- 适合：**想多看几种设计方向**、还没想好视觉方向时，先找一套喜欢的布局作为参考。
- 风格关键词：风格比较丰富，从简洁的工具界面到更有表现力的展示页面都有。
- 官网定位：免费开源的 React 组件、区块与 Dashboard（Free React Components, Blocks & Dashboards），支持 Add Custom Theme。
- 视频展示：Feature blocks、多种 Dashboard（Medesk / portfolio / Tallie / Web3 Dashboard 等）与组件预览。
- 适用场景：快速找布局灵感、做多方向方案对比、搭建后台或展示页面原型。

## 01:26–01:31 结尾

- 总结：这 6 个组件库覆盖了不同设计气质，按你喜欢的风格找参考即可。
- 使用建议：先选一个主库统一气质，再把参考拆成 tokens 交给 AI；不要把所有库堆在一个项目里。

## 六库速查表

| 组件库 | 风格关键词 | 最适合 | 官网 |
| --- | --- | --- | --- |
| BoardUI | 苹果系、干净克制、柔和配色、圆润卡片 | 后台、数据看板、信息密集型界面 | <https://www.boardui.com> |
| Bencho | 交互细腻、细节精致、微交互 | 按钮 / 菜单 / 滑块 / 拖拽等控件打磨 | <https://bencho.dev> |
| HeroUI Pro | 精致成熟、设计系统、主题切换 | 产品后台、个人工具、需要品牌映射与 AI 工具链 | <https://heroui.pro> |
| beUI Pro | 设计感、渐变光影、插画、多版式 | 品牌官网、落地页、展示型页面 | <https://beui.dev/pro> |
| Libraries.dev | 未来感、AI 科技感、光球 / 光环 / 液态金属 | AI 思考 / 聆听 / 生成状态 | <https://libraries.dev> |
| Watermelon UI | 多设计方向、免费开源、Dashboard 丰富 | 找布局灵感、多方向方案、后台原型 | <https://ui.watermelon.sh> |

> 注：以上信息按视频画面与官网当前展示整理；具体组件、授权与价格以各官网为准。`
  },
  {
    title: '选型速查与使用建议',
    content: `## 按场景快速选

- **后台 / 数据看板**：BoardUI —— 干净克制的苹果系，表格、图表、筛选很多也能排清楚。
- **打磨交互细节**：Bencho —— 先在官网试磁吸选择、滑动确认、卡片拖拽，再决定要不要用。
- **产品后台 / 个人工具**：HeroUI Pro —— 精致成熟，重视字体、间距、圆角与品牌主题映射。
- **品牌官网 / 强设计感**：beUI Pro —— 渐变、光影、插画与多种版式，适合有辨识度的展示页。
- **AI 产品状态**：Libraries.dev —— 动态光球、声音光环、液态金属，专门表达思考 / 聆听 / 生成。
- **还没想好风格**：Watermelon UI —— 免费开源，Dashboard 与区块多，先找一套喜欢的布局参考。

## 使用前要核对

1. **技术栈**：视频中多数展示为 React / Tailwind 生态（部分支持 React Native），选之前核对你的项目框架与版本。
2. **授权与价格**：视频是作者个人推荐，免费 / Pro / 开源范围以官网当前说明为准。
3. **不要堆库**：一个项目只保留 1 个主风格来源，补充库只用于特定场景。
4. **动效克制**：未来感组件只用在 AI 状态与关键反馈，并适配 prefers-reduced-motion。
5. **沉淀 tokens**：把颜色、字体、圆角、阴影、间距写成 CSS 变量或设计 tokens，AI 生成和人工验收都用同一套规则。`
  }
];

const linksOther = {
  links: [
    {
      title: 'BoardUI — 苹果系 React 设计系统',
      url: 'https://www.boardui.com',
      description: '干净克制的苹果系风格，适合后台与数据看板',
      tag: '苹果系'
    },
    {
      title: 'Bencho — Interactive UI Components',
      url: 'https://bencho.dev',
      description: '交互细腻的 UI 组件与 micro-interactions，可直接在线体验和调整',
      tag: '交互细腻'
    },
    {
      title: 'HeroUI Pro — Premium UI Components & Templates',
      url: 'https://heroui.pro',
      description: '精致成熟的 React / React Native 组件、模板与 AI 工具链',
      tag: '精致成熟'
    },
    {
      title: 'beUI Pro — Animated React & React Native Blocks and Templates',
      url: 'https://beui.dev/pro',
      description: '更有设计感的组件、区块与页面模板，适合品牌与落地页',
      tag: '设计感'
    },
    {
      title: 'Libraries.dev — Libraries and models for next-gen UI',
      url: 'https://libraries.dev',
      description: '动态光球、声音光环、液态金属等未来感 AI 界面组件',
      tag: '未来感'
    },
    {
      title: 'Watermelon UI — Free React Components, Blocks & Dashboards',
      url: 'https://ui.watermelon.sh',
      description: '免费开源的 React 组件、区块与 Dashboard，多设计方向参考',
      tag: '多方向'
    },
    {
      title: '原视频：免费ui组件库（派大鑫）',
      url: SOURCE_URL,
      description: '01:31 · 发布于 2026-11-04 · 本条目内容依据该视频整理',
      tag: '来源视频'
    }
  ]
};

const HTML_DEMO = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>6 个宝藏 UI 组件库 · 风格速览</title>
<style>
  *{box-sizing:border-box}
  html,body{margin:0;height:100%;background:#0b1020;color:#f8fafc;font-family:"PingFang SC","Microsoft YaHei",system-ui,sans-serif;overflow:hidden}
  .wrap{height:100%;display:flex;flex-direction:column;gap:10px;padding:14px 16px}
  .head{display:flex;align-items:baseline;justify-content:space-between;gap:10px;flex-wrap:wrap}
  h1{margin:0;font-size:clamp(16px,2.2vw,22px);letter-spacing:-.01em}
  .head span{font-size:11px;color:#94a3b8}
  .grid{flex:1;min-height:0;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));grid-template-rows:repeat(2,minmax(0,1fr));gap:9px}
  .card{position:relative;display:flex;flex-direction:column;gap:7px;padding:10px 11px;border:1px solid rgba(255,255,255,.12);border-radius:13px;background:rgba(255,255,255,.05);cursor:pointer;overflow:hidden;transition:border-color .2s,transform .2s,background .2s}
  .card:hover,.card.on{border-color:rgba(251,146,60,.65);background:rgba(255,255,255,.085);transform:translateY(-2px)}
  .card h2{margin:0;font-size:clamp(12px,1.5vw,15px)}
  .card .tag{font-size:10px;color:#fdba74;font-weight:700;letter-spacing:.06em}
  .card p{margin:0;font-size:clamp(9.5px,1.05vw,11px);line-height:1.5;color:#cbd5e1}
  .mock{flex:1;min-height:34px;border-radius:9px;position:relative;overflow:hidden;display:grid;place-items:center}
  .m-board{background:linear-gradient(145deg,#fff,#eef2f7);color:#0f172a}
  .m-board .ring{width:34px;height:34px;border-radius:50%;background:conic-gradient(#f472b6 0 35%,#84cc16 0 65%,#22d3ee 0 88%,#e2e8f0 0);-webkit-mask:radial-gradient(circle,transparent 45%,#000 47%);mask:radial-gradient(circle,transparent 45%,#000 47%)}
  .m-bencho{background:#f4f5f7}
  .m-bencho .pill{width:62%;height:13px;border-radius:999px;background:#111827;position:relative}
  .m-bencho .pill::after{content:"";position:absolute;right:2px;top:2px;width:9px;height:9px;border-radius:50%;background:#fff;animation:slide 2.2s ease-in-out infinite}
  .m-hero{background:linear-gradient(135deg,#ede9fe,#f5f3ff)}
  .m-hero .sw{display:flex;gap:4px}
  .m-hero .sw i{width:14px;height:14px;border-radius:4px;display:block}
  .m-beui{background:linear-gradient(135deg,#fb923c,#8b5cf6 70%,#22d3ee)}
  .m-beui .bar{width:70%;height:8px;border-radius:999px;background:rgba(255,255,255,.85)}
  .m-lib{background:#05070f}
  .m-lib .orb{width:30px;height:30px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#fff,#c084fc 35%,#6366f1 65%,transparent 72%);box-shadow:0 0 18px rgba(168,85,247,.8);animation:pulse 2.6s ease-in-out infinite}
  .m-lib .vr{position:absolute;width:34px;height:34px;border-radius:50%;border:2px solid transparent;border-top-color:#67e8f9;border-right-color:#c084fc;animation:spin 3s linear infinite}
  .m-wm{background:#f0fdf4}
  .m-wm .bars{display:flex;align-items:flex-end;gap:3px;height:26px}
  .m-wm .bars i{width:6px;border-radius:3px 3px 0 0;background:#22c55e;display:block;animation:grow 2.4s ease-in-out infinite alternate}
  .m-wm .bars i:nth-child(2){height:70%;animation-delay:.2s}.m-wm .bars i:nth-child(3){height:100%;animation-delay:.4s}.m-wm .bars i:nth-child(4){height:55%;animation-delay:.6s}
  @keyframes slide{0%,100%{transform:translateX(0)}50%{transform:translateX(-36px)}}
  @keyframes pulse{0%,100%{transform:scale(1);opacity:.9}50%{transform:scale(1.12);opacity:1}}
  @keyframes spin{to{transform:rotate(360deg)}}
  @keyframes grow{from{transform:scaleY(.6)}to{transform:scaleY(1)}}
  .detail{font-size:11px;color:#cbd5e1;line-height:1.5;padding:7px 10px;border-radius:9px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.1)}
  .detail b{color:#fdba74}
  @media (max-width:640px){.grid{grid-template-columns:repeat(2,minmax(0,1fr));grid-template-rows:repeat(3,minmax(0,1fr))}}
  @media (prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}}
</style>
</head>
<body>
<div class="wrap">
  <div class="head"><h1>6 个宝藏 UI 组件库</h1><span>按风格找参考 · 点卡片看速览</span></div>
  <div class="grid" id="grid"></div>
  <div class="detail" id="detail"></div>
</div>
<script>
  const libs = [
    { name: 'BoardUI', tag: '苹果系 · 后台 / 数据看板', mock: 'm-board', html: '<div class="ring"></div>', detail: '<b>BoardUI</b>：干净克制的苹果系，柔和配色、圆润卡片、清晰信息层级；信息很多也能排得有条理。适合后台与数据看板。' },
    { name: 'Bencho', tag: '交互细腻 · 微交互', mock: 'm-bencho', html: '<div class="pill"></div>', detail: '<b>Bencho</b>：交互细腻、细节精致；磁吸选择、滑动确认、卡片拖拽都能直接在网页上体验和调整，适合打磨按钮、菜单、滑块。' },
    { name: 'HeroUI Pro', tag: '精致成熟 · 产品后台 / 个人工具', mock: 'm-hero', html: '<div class="sw"><i style="background:#6d28d9"></i><i style="background:#a78bfa"></i><i style="background:#ddd6fe"></i><i style="background:#f97316"></i></div>', detail: '<b>HeroUI Pro</b>：精致成熟的产品感，字体、间距、圆角、颜色搭配讲究；支持品牌设计系统映射、主题切换与 AI 工具链。' },
    { name: 'beUI Pro', tag: '设计感 · 品牌 / 落地页', mock: 'm-beui', html: '<div class="bar"></div>', detail: '<b>beUI Pro</b>：更有设计感、更抓眼球的高级感；渐变、光影、插画与多种版式，适合有品牌辨识度的产品与展示页面。' },
    { name: 'Libraries.dev', tag: '未来感 · AI 状态', mock: 'm-lib', html: '<div class="vr"></div><div class="orb"></div>', detail: '<b>Libraries.dev</b>：动态光球、声音光环、液态金属；特别适合表现 AI 正在思考、聆听或生成的状态。' },
    { name: 'Watermelon UI', tag: '多设计方向 · 免费开源', mock: 'm-wm', html: '<div class="bars"><i style="height:45%"></i><i></i><i></i><i></i></div>', detail: '<b>Watermelon UI</b>：风格丰富，从简洁工具界面到更有表现力的展示页面都有；免费开源，适合没想好视觉方向时先找一套布局参考。' }
  ];
  const grid = document.getElementById('grid');
  const detail = document.getElementById('detail');
  let active = 0;
  function render() {
    grid.innerHTML = '';
    libs.forEach((lib, i) => {
      const card = document.createElement('div');
      card.className = 'card' + (i === active ? ' on' : '');
      const tag = document.createElement('span'); tag.className = 'tag'; tag.textContent = lib.tag;
      const h2 = document.createElement('h2'); h2.textContent = lib.name;
      const mock = document.createElement('div'); mock.className = 'mock ' + lib.mock; mock.innerHTML = lib.html;
      card.appendChild(tag); card.appendChild(h2); card.appendChild(mock);
      card.addEventListener('click', () => { active = i; render(); });
      grid.appendChild(card);
    });
    detail.innerHTML = libs[active].detail;
  }
  render();
</script>
</body>
</html>`;

const COVER_HTML = `<style>
html,body{margin:0;height:100%;overflow:hidden;background:#080d1c;font-family:"PingFang SC","Microsoft YaHei",system-ui,sans-serif}
.bg{position:fixed;inset:0;background:radial-gradient(circle at 18% 20%,rgba(99,102,241,.3),transparent 48%),radial-gradient(circle at 82% 78%,rgba(34,197,94,.22),transparent 46%),radial-gradient(circle at 55% 30%,rgba(249,115,22,.15),transparent 52%);animation:drift 11s ease-in-out infinite alternate}
.wrap{position:relative;width:100%;height:100%;display:grid;place-items:center;padding:5%}
.card{position:relative;width:min(90%,560px);height:min(80%,420px);border-radius:6%;border:1px solid rgba(255,255,255,.16);background:linear-gradient(155deg,rgba(255,255,255,.1),rgba(8,13,28,.82));box-shadow:inset 0 1px 0 rgba(255,255,255,.25),0 24px 60px rgba(0,0,0,.55);overflow:hidden;display:flex;flex-direction:column;justify-content:center;gap:2.8vmin;padding:6% 7%}
.card::before{content:"";position:absolute;inset:-30%;background:linear-gradient(118deg,rgba(255,255,255,.11),transparent 42%,rgba(34,197,94,.1) 78%,transparent);pointer-events:none}
.kicker{font-size:1.65vmin;letter-spacing:.16em;color:#86efac;font-weight:700}
h1{margin:0;font-size:5.9vmin;line-height:1.12;color:#fff;letter-spacing:-.02em}
h1 em{font-style:normal;background:linear-gradient(90deg,#86efac,#93c5fd 55%,#c4b5fd);-webkit-background-clip:text;background-clip:text;color:transparent}
.sub{margin:0;font-size:2.05vmin;line-height:1.5;color:#cbd5e1}
.tiles{display:grid;grid-template-columns:repeat(6,1fr);gap:1.3vmin;margin-top:.6vmin}
.tiles span{height:7.6vmin;border-radius:1.7vmin;border:1px solid rgba(255,255,255,.16);display:grid;place-items:center;font-size:1.35vmin;font-weight:700;color:#fff;letter-spacing:.02em;white-space:nowrap;overflow:hidden}
.t1{background:linear-gradient(145deg,#ffffff,#dbe4f0);color:#0f172a!important}
.t2{background:linear-gradient(145deg,#f4f5f7,#d8dce4);color:#111827!important}
.t3{background:linear-gradient(145deg,#6d28d9,#a78bfa)}
.t4{background:linear-gradient(145deg,#fb923c,#8b5cf6)}
.t5{background:linear-gradient(145deg,#0b1020,#4c1d95);box-shadow:inset 0 0 2vmin rgba(168,85,247,.6)}
.t6{background:linear-gradient(145deg,#dcfce7,#22c55e);color:#052e16!important}
.chips{display:flex;flex-wrap:wrap;gap:1.1vmin;margin-top:.4vmin}
.chips b{font-size:1.4vmin;font-weight:600;color:#bfdbfe;background:rgba(99,102,241,.14);border:1px solid rgba(99,102,241,.3);padding:.45vmin 1.05vmin;border-radius:999px}
@keyframes drift{from{transform:scale(1) translate3d(0,0,0)}to{transform:scale(1.07) translate3d(1.2%,-1.2%,0)}}
@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important}}
</style><div class="bg"></div><div class="wrap"><div class="card"><div class="kicker">VIBECODING · UI COMPONENT LIBRARIES</div><h1>6 个宝藏<br><em>UI 组件库</em></h1><p class="sub">按风格找参考 · 苹果系 / 交互 / 设计感 / 未来感 / 多方向</p><div class="tiles"><span class="t1">BoardUI</span><span class="t2">Bencho</span><span class="t3">HeroUI Pro</span><span class="t4">beUI Pro</span><span class="t5">Libraries</span><span class="t6">Watermelon</span></div><div class="chips"><b>后台看板</b><b>微交互</b><b>品牌设计</b><b>AI 状态</b><b>开源参考</b></div></div></div>`;

/* ── 执行 ─────────────────────────────────────────────────────────────── */

async function resolveActor() {
  const Role = getModel('Role');
  const UserRole = getModel('UserRole');
  const role = await Role.findOne({ where: { code: 'superadmin', app_id: 'GLOBAL' }, raw: true });
  if (role) {
    const hit = await UserRole.findOne({
      where: { role_id: role.id, delete_version: 0 },
      order: [['user_id', 'ASC']],
      raw: true
    });
    if (hit?.user_id) return Number(hit.user_id);
  }
  const User = getModel('User');
  const user = await User.findOne({ order: [['id', 'ASC']], raw: true, attributes: ['id'] });
  if (!user) throw new Error('没有可用用户，无法确定创建者');
  return Number(user.id);
}

async function ensureTemplate(actorId) {
  const ctx = { actorId, roles: ['superadmin'], permissions: {} };
  const existing = await templateService.getTemplate(TEMPLATE_CODE).catch(() => null);
  const blocks = TEMPLATE_BLOCKS.map((blockCode, index) => ({
    blockCode,
    sortOrder: (index + 1) * 10,
    enabled: true,
    config: {}
  }));
  const input = {
    code: TEMPLATE_CODE,
    category: '前端资源',
    name: 'UI 组件库推荐',
    description:
      'UI 组件库 / 设计系统推荐模板：风格选型流程、选型原则、落地步骤、Vibecoding 提示词、交付验收清单、完整笔记与官网链接。',
    tags: ['UI 组件库', 'Vibecoding', '设计系统', '前端资源'],
    version: '1.0',
    visibility: 'public',
    aiPrompt: TEMPLATE_AI_PROMPT,
    enabled: true,
    sortOrder: 40,
    blocks
  };
  if (existing) {
    const updated = await templateService.updateTemplate({ ...ctx, code: TEMPLATE_CODE, input });
    logStdout(`♻️  模板已更新：${TEMPLATE_CODE}（${updated.blocks.length} 块积木）`);
    return updated;
  }
  const created = await templateService.createTemplate({ ...ctx, input });
  logStdout(`✅ 模板已创建：${TEMPLATE_CODE}（${created.blocks.length} 块积木）`);
  return created;
}

async function ensureCollection(actorId) {
  const Collection = getModel('VaultCollection');
  const ctx = { ownerId: actorId, roles: ['superadmin'], permissions: {} };
  let parent = await Collection.findOne({ where: { parentId: null, name: '前端开发' }, raw: true });
  if (!parent) {
    const created = await collectionService.create({
      ...ctx,
      input: { name: '前端开发', description: '前端开发相关的组件、版式、主题与资源合集', sortOrder: 20 }
    });
    parent = { id: created.id };
    logStdout(`✅ 已创建父集合：前端开发（id=${created.id}）`);
  }
  let child = await Collection.findOne({ where: { parentId: Number(parent.id), name: 'UI 组件库' }, raw: true });
  if (!child) {
    const created = await collectionService.create({
      ...ctx,
      input: {
        name: 'UI 组件库',
        parentId: Number(parent.id),
        description: 'Vibecoding / 前端项目可用的 UI 组件库、设计系统与风格参考',
        docMd: COLLECTION_DOC,
        sortOrder: 20
      }
    });
    child = { id: created.id };
    logStdout(`✅ 已创建子集合：UI 组件库（id=${created.id}）`);
  } else {
    await collectionService.update({
      ...ctx,
      id: child.id,
      input: {
        description: 'Vibecoding / 前端项目可用的 UI 组件库、设计系统与风格参考',
        docMd: COLLECTION_DOC
      }
    });
    logStdout(`♻️  子集合已更新：UI 组件库（id=${child.id}）`);
  }
  return { parentId: Number(parent.id), collectionId: Number(child.id) };
}

function buildBlocks() {
  const map = {
    'content-head': {},
    'media-block': {},
    'file-block': {},
    'workflow-block': workflowOther,
    'principles-block': principlesOther,
    'steps-block': stepsOther,
    'prompt-block': promptOther,
    'checklist-block': checklistOther,
    'markdown-block': { documents: markdownDocs, toc: true },
    'links-block': linksOther
  };
  return TEMPLATE_BLOCKS.map(blockCode => ({ blockCode, other: map[blockCode] || {} }));
}

async function ensureItem(actorId, collectionId) {
  const ctx = { ownerId: actorId, roles: ['superadmin'], permissions: {} };
  const Item = getModel('VaultItem');
  const existing = await Item.findOne({ where: { title: ITEM_TITLE, deletedAt: null }, raw: true });
  if (existing) {
    const result = await itemService.updateItem({
      ...ctx,
      publicId: existing.publicId,
      input: {
        summary: ITEM_SUMMARY,
        tags: ITEM_TAGS,
        collectionId,
        visibility: 'admin_only',
        blocks: buildBlocks()
      }
    });
    logStdout(`♻️  条目已更新：${existing.publicId}`);
    return result.item;
  }
  const result = await itemService.createItem({
    ...ctx,
    input: {
      templateCode: TEMPLATE_CODE,
      title: ITEM_TITLE,
      summary: ITEM_SUMMARY,
      tags: ITEM_TAGS,
      collectionId,
      visibility: 'admin_only',
      blocks: buildBlocks()
    }
  });
  logStdout(`✅ 条目已创建：${result.item.publicId}`);
  return result.item;
}

async function ensureFile(actorId, publicId, { role, content, filename, coverType }) {
  const row = await itemDao.findByPublicId(publicId);
  if (!row) throw new Error(`条目行不存在：${publicId}`);
  const buffer = Buffer.from(content, 'utf8');
  const sha = crypto.createHash('sha256').update(buffer).digest('hex');
  const existing = (await fileDao.findByItemId(row.id)).filter(f => f.role === role);
  if (existing.some(f => f.sha256 === sha)) {
    logStdout(`♻️  ${role} 已是最新（index 0）`);
    return;
  }
  // cover 用替换语义：内容变化先删旧行，避免 index 0 仍指向旧封面
  if (role === 'cover') {
    let remaining = existing.length;
    while (remaining > 0) {
      await fileService.removeFile({
        viewerId: actorId,
        roles: ['superadmin'],
        permissions: {},
        publicId,
        role,
        index: 0
      });
      remaining -= 1;
    }
  }
  const view = await fileService.upload({
    item: row,
    role,
    buffer,
    filename,
    clientMime: 'text/html',
    coverType
  });
  logStdout(`✅ ${role} 已上传：index=${view.index} mime=${view.mime} name=${view.name}`);
}

async function main() {
  await loadAllModels();
  const actorId = await resolveActor();
  logStdout(`👤 使用创建者 user.id=${actorId}`);
  await ensureTemplate(actorId);
  const { collectionId } = await ensureCollection(actorId);
  const item = await ensureItem(actorId, collectionId);
  await ensureFile(actorId, item.publicId, {
    role: 'media-html',
    content: HTML_DEMO,
    filename: '6个UI组件库-风格速览.html'
  });
  await ensureFile(actorId, item.publicId, {
    role: 'cover',
    content: COVER_HTML,
    filename: 'cover-ui-libraries.html',
    coverType: 'html'
  });
  logStdout(`\n🎉 完成：${ITEM_TITLE}`);
  logStdout(`   publicId=${item.publicId}  visibility=${item.visibility || 'admin_only'}  reviewStatus=${item.reviewStatus || 'pending'}`);
  process.exit(0);
}

main().catch(err => {
  console.error('❌ 种子脚本失败：', err);
  process.exit(1);
});

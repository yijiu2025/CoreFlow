/**
 * 一次性内容种子：AI 开发小游戏，12 款游戏开发 Skill
 *
 * 来源：抖音图文 @AISolo大西瓜（2026-10-13）
 *   https://www.douyin.com/jingxuan?modal_id=7696132553283046682
 *
 * 落库内容（幂等，可重复执行）：
 *   1. 模板 `skill-catalog`「AI 编程技能清单」（13 个积木，含 skill-catalog 技能清单）；
 *   2. 集合「开源项目 / AI 编程技能」；
 *   3. 条目「AI 开发小游戏：12 款游戏开发 Skill 清单」，visibility=admin_only（进入审核）；
 *   4. 7 张原帖图卡（gallery-image）+ 自包含 HTML 交互速览（media-html）+ 拼贴图卡封面（role=cover）。
 *
 * 来源仓库与安装命令按 skills.sh 检索结果（2026-12-21）核对；第 11、12 项未检索到同名条目。
 * 用法：node --env-file=.env scripts/vault/seed-game-skills-12.mjs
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
import { SHOTS, SKILL_ITEMS, buildHtmlDemo, COVER_HTML } from './game-skills-demo.mjs';

const TEMPLATE_CODE = 'skill-catalog';
const TEMPLATE_BLOCKS = [
  'content-head',
  'media-block',
  'gallery-block',
  'file-block',
  'skill-catalog',
  'workflow-block',
  'principles-block',
  'compare-block',
  'steps-block',
  'prompt-block',
  'checklist-block',
  'faq-block',
  'markdown-block',
  'links-block'
];

const ITEM_TITLE = 'AI 开发小游戏：12 款游戏开发 Skill 清单';
const ITEM_SUMMARY =
  '整理 @AISolo大西瓜 图文《AI开发小游戏，12款游戏开发Skill》：从 AI 游戏生成、游戏引擎、多人联机，到 UI 设计、游戏设计理论、手感反馈、Three.js 游戏 UI、Web 小游戏、像素素材与程序化关卡。附每个 Skill 的简介、亮点、热度、来源仓库与可复制的安装命令。';
const ITEM_TAGS = ['AI 编程', '游戏开发', 'Skill', '小游戏开发', 'skills.sh', '游戏引擎'];
const SOURCE_URL = 'https://www.douyin.com/jingxuan?modal_id=7696132553283046682';

const TEMPLATE_AI_PROMPT = `用于生成「AI 编程技能清单 / Skill 榜单」类条目。要求：
1) 先用 skill-catalog 积木列出每个 Skill：no / name / category / description / highlights / heat / source / sourceUrl / install / note；来源仓库与安装命令必须核对（如 skills.sh 检索），查不到就留空并在 note 说明；
2) workflow-block 写「选方向 → 安装 → 原型 → 打磨 → 发布」流程，principles-block 写选型原则，compare-block 对比不同使用策略；
3) steps-block 写安装与使用步骤，prompt-block 给可直接复制的提示词，checklist-block 写验收清单，faq-block 回答常见问题；
4) markdown-block 存完整笔记与安装速查表，links-block 列原帖、skills.sh 与主要来源仓库；
5) 热度 / 排名等数字标明来自视频画面，安装命令以 skills.sh 当前结果为准。`;

const COLLECTION_DOC = `# AI 编程技能

收集面向 AI 编程代理（Claude Code / Codex / Cursor 等）的 Skill 清单与技能包：用「AI 技能清单」积木展示名称、方向、简介、亮点、来源仓库与安装命令，方便按需安装和组合。

## 当前条目

- **AI 开发小游戏：12 款游戏开发 Skill 清单**：游戏生成 / 引擎 / 联机 / UI / 设计理论 / 手感 / 像素素材 / 程序化关卡（来源：@AISolo大西瓜 图文）。

## 怎么用

1. 在「AI 技能清单」里按方向或关键词搜索；
2. 复制安装命令到终端（或打开来源仓库查看说明）；
3. 一个项目先装 1–3 个最相关的 Skill，做出原型后再按需补手感、UI 与关卡；
4. 安装前查看来源仓库与安全审计结果，不要盲目安装来源不明的 Skill。`;

/* ── 积木内容 ─────────────────────────────────────────────────────────── */

const catalogOther = {
  title: '12 个游戏开发 Skill',
  subtitle: '从玩法生成到联机、UI、手感、素材与关卡设计；点「复制命令」可直接安装',
  items: SKILL_ITEMS.map(item => ({ ...item, highlights: item.highlights.join(' / ') })),
  note: '热度数值取自视频图卡（2026-10-13）；来源仓库与安装命令按 skills.sh 检索结果（2026-12-21）核对。第 11、12 项暂未检索到同名条目，已标注可搜索的替代方向。'
};

const workflowOther = {
  title: '用 Skill 做小游戏：5 步',
  subtitle: '先定方向，按需装 1–3 个 Skill，把原型跑通再打磨体验',
  stages: [
    {
      no: '01',
      name: '先定游戏方向',
      tool: '玩法 / 平台 / 范围',
      description:
        '先想清楚要做哪类小游戏：快速 demo 原型、多人联机、Web 小游戏、3D 展示、像素复古风，还是 Roguelike 关卡；不同方向对应不同 Skill 组合。',
      output: '一句话玩法 + 目标平台',
      hint: '先决定「玩什么」，再决定「用什么 Skill」'
    },
    {
      no: '02',
      name: '按需安装 Skill',
      tool: 'skills.sh / npx skills',
      description:
        '从「AI 技能清单」复制安装命令（如 higgsfield-game-generation、game-developer、game-feel），一次先装 1–3 个最相关的 Skill，避免上下文被无关规则塞满。',
      output: 'AI 编程代理已加载对应 Skill',
      hint: '安装前看来源仓库与安全审计；不确定时先只装一个'
    },
    {
      no: '03',
      name: '做出可玩原型',
      tool: 'AI 编程代理 + Skill',
      description:
        '让代理先实现最小可玩循环：开始界面、核心操作、目标与失败条件、得分 / 进度；要求输出可直接在浏览器运行的单文件原型或小项目。',
      output: '能玩的最小原型',
      hint: '先验证玩法是否有趣，不要一开始就堆美术'
    },
    {
      no: '04',
      name: '打磨 UI 与手感',
      tool: 'game-ui-design / game-feel / game-ui-ux',
      description:
        '原型好玩后再补：HUD 与菜单层级、按钮反馈、命中停顿、震动与粒子、音效、新手引导；每次只改一类体验，方便对比效果。',
      output: '体验更完整的小游戏',
      hint: '震动 / 闪屏要提供减弱选项，别让特效挡住碰撞体'
    },
    {
      no: '05',
      name: '测试与发布',
      tool: '浏览器 / 手机 / 清单',
      description: '检查桌面与手机浏览器适配、资源加载与帧率、触屏操作、失败重试与音效开关；按验收清单过一遍后再发布。',
      output: '可分享的小游戏链接',
      hint: '把「怎么玩」写在首屏，第一局 30 秒内让玩家明白目标'
    }
  ],
  note: '游戏开发 Skill 是加速器不是替代品：玩法是否有意思、手感是否舒服，仍然要靠你自己试玩判断。'
};

const principlesOther = {
  title: '选游戏开发 Skill 的 5 条原则',
  subtitle: '按需安装、先玩法后画面、来源可信、明确约束、保持风格统一',
  principles: [
    {
      no: '01',
      title: '按需装 1–3 个，不要堆满',
      rule: '根据当前项目目标选 1–3 个最相关的 Skill；做出原型后，再按缺口补 UI、手感或关卡 Skill。',
      why: '一次装 12 个会让代理上下文被大量规则挤占，指令互相冲突，反而不知道该听谁的。',
      example: '先装 higgsfield-game-generation + game-developer 做原型，好玩后再加 game-feel。',
      antiPattern: '把榜单 12 个 Skill 全部装进一个项目，结果每一步都在纠结用哪套规则。'
    },
    {
      no: '02',
      title: '先玩法，后画面',
      rule: '先用最小原型验证核心循环和操作是否有趣，再投入 UI、像素素材、动效与音效。',
      why: '玩法不好玩时，再漂亮的界面也留不住玩家；先做原型能最快发现方向问题。',
      example: '用方块占位角色先跑通「移动 → 射击 → 得分 → 失败重开」，再替换成像素素材。',
      antiPattern: '一上来先画 30 张像素图，最后发现核心玩法不好玩。'
    },
    {
      no: '03',
      title: '安装前看来源与安全审计',
      rule: '只从可信来源安装 Skill，优先选有公开仓库、维护活跃、通过安全审计的条目；第 11、12 项查不到同名条目时先搜索替代并核对来源。',
      why: 'Skill 会影响 AI 代理的执行方式与命令，来源不明的 Skill 可能引入错误甚至风险。',
      example: '在 skills.sh 打开技能详情页确认来源仓库、安装量与审计结果后再复制命令。',
      antiPattern: '看到名字就装，连来源仓库和安装命令来自哪里都不看。'
    },
    {
      no: '04',
      title: '把约束说清楚',
      rule: '告诉 AI 引擎 / 平台、分辨率、输入方式（键鼠 / 触屏 / 手柄）、资源预算与单文件限制。',
      why: '「做个小游戏」太模糊，代理会按自己的默认假设选技术栈，容易做出跑不起来或不适合手机的东西。',
      example: '「用 HTML5 Canvas 做一个单文件竖屏小游戏，支持触屏拖动，首屏 2MB 内」。',
      antiPattern: '只说「帮我做个射击游戏」，结果用了需要构建工具和外部资源的方案。'
    },
    {
      no: '05',
      title: '风格统一，性能留余量',
      rule: '像素素材统一调色板与瓦片尺寸；粒子 / 震屏 / 音效可关闭；控制同屏对象数量与特效层级。',
      why: '素材风格混杂会显得廉价；特效堆太多会掉帧，低端手机和浏览器上体验崩坏。',
      example: '固定 16×16 像素单位与 16 色调色板；命中停顿与屏幕震动提供「减弱」开关。',
      antiPattern: '同一屏混用像素、扁平矢量、3D 渲染，还叠满全屏粒子。'
    }
  ],
  note: '榜单热度只是参考：26.1k 的 higgsfield-game-generation 不一定适合你的项目，按目标选择才是对的。'
};

const compareOther = {
  columns: [
    { title: '只靠通用模型', note: '不装任何 Skill' },
    { title: '按需装 1–3 个 Skill', note: '推荐做法' },
    { title: '把 12 个全装上', note: '不推荐' }
  ],
  rows: [
    {
      label: '玩法完整度',
      cell1: '看模型临场发挥，容易漏掉规则 / 状态机',
      cell2: '针对玩法、引擎、手感等方向补齐专业流程',
      cell3: '规则冲突，代理难以取舍'
    },
    {
      label: '实现速度',
      cell1: '原型快，但后面返工多',
      cell2: '原型 → 打磨 → 发布路径清晰',
      cell3: '上下文冗长，反而变慢'
    },
    {
      label: '上下文成本',
      cell1: '低',
      cell2: '可控，只加载当前需要的技能',
      cell3: '高，大量无关规则占用窗口'
    },
    {
      label: '可控性',
      cell1: '需要自己把约束写清',
      cell2: '技能给方法，你给目标与约束',
      cell3: '不同 Skill 的建议互相打架'
    }
  ],
  summary: '最划算的做法：先按方向装 1–3 个 Skill 做出可玩原型，再按实际缺口补手感、UI 或关卡技能。'
};

const stepsOther = {
  steps: [
    {
      title: '打开 skills.sh 搜索 Skill',
      description:
        '在 skills.sh 搜索 Skill 名称或方向关键词（如 game feel、multiplayer game），查看来源仓库、安装量与安全审计结果。',
      command: 'https://skills.sh',
      note: '本条目「AI 技能清单」已整理好 12 个 Skill 的来源与安装命令'
    },
    {
      title: '复制安装命令',
      description:
        '在页面「AI 技能清单」里点「复制命令」，或在技能详情页复制安装命令；统一格式为 npx skills add <仓库地址> --skill <技能名>。',
      command: 'npx skills add https://github.com/gamedev-skills/awesome-gamedev-agent-skills --skill game-feel',
      note: '第 11、12 项未检索到同名条目，可先搜索替代方向'
    },
    {
      title: '选择 AI 编程代理并安装',
      description: '在项目根目录运行安装命令，按提示选择要配置的代理（Claude Code / Codex / Cursor 等）并确认安装。',
      command: '',
      note: '安装前确认仓库可信；同一项目先装 1–3 个即可'
    },
    {
      title: '在代理里调用 Skill',
      description: '直接用自然语言描述目标，例如「用 game-feel 优化跳跃和命中的打击感」；代理会按 Skill 的流程工作。',
      command: '',
      note: '把引擎 / 平台 / 分辨率 / 输入方式 / 资源预算一起告诉代理'
    },
    {
      title: '试玩并迭代',
      description: '每轮只改一类问题：先玩法，再操作手感，再 UI 与素材；确认有效后再继续加 Skill 或加内容。',
      command: '',
      note: '用验收清单逐项检查，不达标就回到对应步骤'
    }
  ]
};

const promptOther = {
  items: [
    {
      title: '从零做一个可玩的小游戏原型',
      prompt:
        '请用 higgsfield-game-generation 与 game-developer 两个 Skill，帮我做一个单文件 HTML5 小游戏原型。目标玩法：{一句话玩法}；平台：{桌面浏览器 / 手机竖屏}；输入：{键鼠 / 触屏拖动 / 点击}；美术：先用 {几何色块 / 简单像素风} 占位。要求：1) 有开始界面、核心循环、得分与失败条件、失败后一键重开；2) 首屏 30 秒内让玩家明白怎么玩；3) 代码单文件可直接打开运行、无外部依赖；4) 给出后续可加的 3 个手感 / 内容优化点。',
      hint: '先做出能玩的最小版本，再决定加什么 Skill'
    },
    {
      title: '给现有小游戏加多人联机',
      prompt:
        '请用 multiplayer-game Skill 帮我给现有小游戏加联机：当前游戏是 {技术栈 / 引擎}，核心玩法是 {玩法描述}。要求：1) 先说明房间匹配、状态同步与断线重连方案；2) 明确同步频率、权威端与冲突处理；3) 先用最小可运行实现验证两个客户端能互相看到移动；4) 标出延迟高 / 丢包时的降级策略。不要引入不必要的重型后端。',
      hint: '联机先做最小同步，再考虑房间列表与排行榜'
    },
    {
      title: '调游戏手感与打击感',
      prompt:
        '请用 game-feel Skill 优化这个小游戏的手感：{说明当前操作，例如跳跃 / 射击 / 受击}。逐项给出并实现：1) 输入缓冲与土狼时间；2) 命中停顿、屏幕震动、粒子与闪白；3) 音效反馈；4) 缓动与挤压拉伸；5) 提供「减弱震动 / 闪屏」选项。特效不要遮挡碰撞体，确认输入与时序在命中停顿下仍然正常。先给改动清单，再输出修改后的单文件版本。',
      hint: '一次只调一类手感，改完立刻试玩对比'
    },
    {
      title: '生成像素素材与程序化关卡',
      prompt:
        '请用 pixel-art-game-assets 与 procedural-level-design 的思路，为我的像素小游戏生成一套风格统一的素材与关卡：1) 固定一个 16 色以内的调色板与统一像素单位；2) 输出角色、敌人、道具、地形瓦片各 2–4 个，保证风格一致；3) 用程序化生成规则生成可重玩的关卡 / 地图，并保证前几关难度平滑；4) 说明如何在代码里切换主题色或替换素材。输出可复用的素材代码（内联 SVG / Canvas 绘制）与生成参数。',
      hint: '把像素素材和关卡放在同一套规则里，风格才统一'
    }
  ]
};

const checklistOther = {
  title: '小游戏上线前验收清单',
  groups: [
    {
      title: '玩法与教学',
      items:
        '[ ] 首屏 30 秒内能明白怎么玩，有开始界面与简单说明\n[ ] 核心循环完整：操作 → 反馈 → 得分 / 进度 → 失败 / 胜利\n[ ] 失败后可一键重开，不需要刷新页面\n[ ] 难度曲线有起伏，第一局不会立刻劝退'
    },
    {
      title: '操作与手感',
      items:
        '[ ] 键鼠 / 触屏操作都能用，按钮点击区域足够大\n[ ] 跳跃 / 射击 / 受击有明确反馈（动画、音效、粒子或停顿）\n[ ] 命中停顿不导致输入丢失或计时器异常\n[ ] 提供静音 / 减弱震动 / 减弱闪屏选项'
    },
    {
      title: '性能与适配',
      items:
        '[ ] 桌面与手机浏览器都能运行，无横向滚动条\n[ ] 首屏资源加载快，低端设备帧率稳定\n[ ] 窗口缩放 / 竖屏横屏切换不破版\n[ ] 无外部不稳定依赖，断网也能打开核心玩法'
    },
    {
      title: '素材与发布',
      items:
        '[ ] 像素 / 美术素材调色板与尺寸风格统一\n[ ] 关卡生成有随机种子或可重玩机制，不出现死局\n[ ] 有标题、操作说明与分享文案\n[ ] 来源仓库与许可已确认，未使用未授权素材'
    }
  ]
};

const faqOther = {
  items: [
    {
      question: '这些 Skill 是什么？和直接让 AI 写代码有什么区别？',
      answer:
        'Skill 是给 AI 编程代理加载的专用能力包 / 工作流，比如 game-feel 会告诉你如何做命中停顿、屏幕震动与粒子反馈。和直接让 AI 写代码相比，它会把某个领域的流程、检查项与坑提前放进代理上下文，减少遗漏与返工。'
    },
    {
      question: '怎么安装这些 Skill？',
      answer:
        '在「AI 技能清单」里点「复制命令」，到项目根目录运行即可，例如 `npx skills add https://github.com/gamedev-skills/awesome-gamedev-agent-skills --skill game-feel`；也可以在 [skills.sh](https://skills.sh) 搜索技能详情页复制安装命令，按提示选择要配置的 AI 编程代理。'
    },
    {
      question: '榜单上的 26.1k、11.9k 是什么数值？',
      answer:
        '这些是视频图卡里展示的榜单热度（2026-10-13 画面）。skills.sh 当前安装量会随时间变化（例如 higgsfield-game-generation 现约 26.6K），热度只作为参考，不代表一定适合你的项目。'
    },
    {
      question: '为什么第 11、12 个 Skill 没有安装命令？',
      answer:
        '在 skills.sh 检索（2026-12-21）时没有找到与 `pixel-art-game-assets`、`procedural-level-design` 完全同名的条目，因此没有伪造来源与命令；条目里保留了视频描述，并建议搜索 pixel-art / procedural / roguelike 相关替代技能。'
    },
    {
      question: '可以一次装多个 Skill 吗？',
      answer:
        '可以，但建议一个项目先装 1–3 个最相关的，避免不同 Skill 的规则互相冲突。先做玩法原型，再按缺口补 UI、手感或关卡 Skill。'
    },
    {
      question: '安装 Skill 安全吗？',
      answer:
        '优先从 skills.sh 详情页确认来源仓库、安装量与安全审计结果，再复制安装命令；不要在来源不明的情况下安装。安装前也可以先打开 GitHub 仓库查看 README 与代码。'
    }
  ]
};

const markdownDocs = [
  {
    title: '完整笔记：12 款游戏开发 Skill 清单',
    content: `> 来源：抖音 @AISolo大西瓜 · 图文《AI开发小游戏，12款游戏开发Skill》· 2026-10-13
> 原帖：<${SOURCE_URL}>
> 来源说明：热度数值取自视频图卡；来源仓库与安装命令按 skills.sh 检索结果（2026-12-21）核对。

## 一句话总结

以前开发小游戏从玩法设计、游戏引擎到界面、关卡、联机，每一步都要花不少时间；现在用 AI 编程再配合合适的 Skill，开发小游戏可以轻松不少。图文整理了 12 个游戏开发相关 Skill，覆盖游戏生成、多人联机、UI 设计、打击感、地图生成等方向。

## 12 个 Skill 清单

| # | Skill | 方向 | 热度（图卡） | 简介 |
| --- | --- | --- | --- | --- |
| 01 | higgsfield-game-generation | AI 游戏生成 / 玩法逻辑 | 26.1k | 面向 AI 驱动小游戏生成的 prompt / 玩法工作流合集 |
| 02 | game-engine | 游戏引擎 / 架构思路 | 11.9k | 围绕游戏引擎基础、架构与开发流程的通用技能库 |
| 03 | multiplayer-game | 多人联机 / 实时游戏 | 7.1k | 聚焦多人联机与实时同步机制的开发技能 |
| 04 | game-developer | 通用游戏开发 | 4.5k | 通用游戏开发能力合集，适合快速上手各种小游戏类型 |
| 05 | game-ui-design | 游戏 UI 设计 | 2.5k | 针对游戏界面布局、视觉层级和交互反馈的设计技能 |
| 06 | game-design-theory | 游戏设计理论 | 1.8k | 聚焦玩法设计、数值循环和留存机制的理论基础 |
| 07 | game-feel | 手感 / 反馈 / 打击感 | 1.3k | 专注手感、反馈与打击感的体验优化技能 |
| 08 | game-ui-ux | 游戏 UI / UX | 1.3k | 更偏用户体验的游戏 UI/UX 能力集合 |
| 09 | threejs-game-ui-designer | Three.js 游戏 UI | 1.2k | 把 Three.js 场景与游戏 UI 融合的前端技能 |
| 10 | develop-web-game | Web 小游戏开发 | 1.0k | 面向 Web 端小游戏开发与发布的实用技能 |
| 11 | pixel-art-game-assets | 像素美术 / 游戏素材 | 0.9k | 像素风小游戏常用角色、道具与场景素材设计技能 |
| 12 | procedural-level-design | 程序化关卡 / 地图生成 | 0.8k | 面向程序化关卡与地图生成的玩法构建技能 |

## 逐项拆解

### 01 higgsfield-game-generation
- 项目简介：面向 AI 驱动小游戏生成的 prompt / 玩法工作流合集
- 项目亮点：快速产出玩法原型 / 补全规则与交互 / 适合 demo 验证
- 来源：https://github.com/higgsfield-ai/skills
- 安装：\`npx skills add https://github.com/higgsfield-ai/skills --skill higgsfield-game-generation\`

### 02 game-engine
- 项目简介：围绕游戏引擎基础、架构与开发流程的通用技能库
- 项目亮点：理解渲染与场景系统 / 组件化思路 / 适合搭建项目骨架
- 来源：https://github.com/github/awesome-copilot
- 安装：\`npx skills add https://github.com/github/awesome-copilot --skill game-engine\`

### 03 multiplayer-game
- 项目简介：聚焦多人联机与实时同步机制的开发技能
- 项目亮点：房间匹配 / 状态同步 / 延迟与断线处理
- 来源：https://github.com/rivet-dev/skills
- 安装：\`npx skills add https://github.com/rivet-dev/skills --skill multiplayer-game\`

### 04 game-developer
- 项目简介：通用游戏开发能力合集，适合快速上手各种小游戏类型
- 项目亮点：主循环 / 角色控制 / 资源管理
- 来源：https://github.com/jeffallan/claude-skills
- 安装：\`npx skills add https://github.com/jeffallan/claude-skills --skill game-developer\`

### 05 game-ui-design
- 项目简介：针对游戏界面布局、视觉层级和交互反馈的设计技能
- 项目亮点：HUD/菜单设计 / 信息层级清晰 / 更像成熟产品
- 来源：https://github.com/omer-metin/skills-for-antigravity
- 安装：\`npx skills add https://github.com/omer-metin/skills-for-antigravity --skill game-ui-design\`

### 06 game-design-theory
- 项目简介：聚焦玩法设计、数值循环和留存机制的理论基础
- 项目亮点：核心循环拆解 / 关卡节奏 / 成长与奖励机制
- 来源：https://github.com/pluginagentmarketplace/custom-plugin-game-developer
- 安装：\`npx skills add https://github.com/pluginagentmarketplace/custom-plugin-game-developer --skill game-design-theory\`

### 07 game-feel
- 项目简介：专注手感、反馈与打击感的体验优化技能
- 项目亮点：震动 / 动效 / 音效反馈 / 命中停顿与粒子表现
- 来源：https://github.com/gamedev-skills/awesome-gamedev-agent-skills
- 安装：\`npx skills add https://github.com/gamedev-skills/awesome-gamedev-agent-skills --skill game-feel\`

### 08 game-ui-ux
- 项目简介：更偏用户体验的游戏 UI/UX 能力集合
- 项目亮点：新手引导 / 路径优化 / 减少误触与迷路
- 来源：https://github.com/gamedev-skills/awesome-gamedev-agent-skills
- 安装：\`npx skills add https://github.com/gamedev-skills/awesome-gamedev-agent-skills --skill game-ui-ux\`

### 09 threejs-game-ui-designer
- 项目简介：把 Three.js 场景与游戏 UI 融合的前端技能
- 项目亮点：3D 场景叠加 UI / 轻量网页小游戏 / 适合展示型项目
- 来源：https://github.com/majidmanzarpour/threejs-game-skills
- 安装：\`npx skills add https://github.com/majidmanzarpour/threejs-game-skills --skill threejs-game-ui-designer\`

### 10 develop-web-game
- 项目简介：面向 Web 端小游戏开发与发布的实用技能
- 项目亮点：浏览器适配 / 资源优化 / 上线门槛低
- 来源：https://github.com/openai/skills
- 安装：\`npx skills add https://github.com/openai/skills --skill develop-web-game\`

### 11 pixel-art-game-assets
- 项目简介：像素风小游戏常用角色、道具与场景素材设计技能
- 项目亮点：风格统一 / 适合复古小游戏 / 素材复用率高
- 来源说明：skills.sh 暂未检索到同名条目，可搜索 pixel-art 相关技能替代。

### 12 procedural-level-design
- 项目简介：面向程序化关卡与地图生成的玩法构建技能
- 项目亮点：提升可重玩性 / 自动生成地图 / 节省关卡制作时间
- 来源说明：skills.sh 暂未检索到同名条目，可搜索 procedural / roguelike 关卡生成相关技能替代。

## 怎么组合

- **从零做可玩原型**：higgsfield-game-generation + game-developer + game-engine + game-feel
- **做能联机的小游戏**：develop-web-game + multiplayer-game + game-ui-ux
- **把界面做像成熟产品**：game-ui-design + game-ui-ux + threejs-game-ui-designer
- **让关卡更耐玩、素材统一**：game-design-theory + procedural-level-design + pixel-art-game-assets

## 来源核对说明

- 图卡来源：抖音 @AISolo大西瓜 图文（作者声明：内容由 AI 生成），2026-10-13；
- 安装命令格式：\`npx skills add https://github.com/<owner>/<repo> --skill <name>\`，来源与安装量按 [skills.sh](https://skills.sh) 检索结果（2026-12-21）核对；
- 第 11、12 项在 skills.sh 未检索到同名条目，未伪造来源与安装命令；
- 安装前请在 skills.sh 详情页查看来源仓库与安全审计结果。`
  },
  {
    title: '安装速查表与提示词',
    content: `## 安装命令速查

\`\`\`bash
# 01 AI 游戏生成 / 玩法逻辑
npx skills add https://github.com/higgsfield-ai/skills --skill higgsfield-game-generation

# 02 游戏引擎 / 架构思路
npx skills add https://github.com/github/awesome-copilot --skill game-engine

# 03 多人联机 / 实时游戏
npx skills add https://github.com/rivet-dev/skills --skill multiplayer-game

# 04 通用游戏开发
npx skills add https://github.com/jeffallan/claude-skills --skill game-developer

# 05 游戏 UI 设计
npx skills add https://github.com/omer-metin/skills-for-antigravity --skill game-ui-design

# 06 游戏设计理论
npx skills add https://github.com/pluginagentmarketplace/custom-plugin-game-developer --skill game-design-theory

# 07 手感 / 反馈 / 打击感
npx skills add https://github.com/gamedev-skills/awesome-gamedev-agent-skills --skill game-feel

# 08 游戏 UI / UX
npx skills add https://github.com/gamedev-skills/awesome-gamedev-agent-skills --skill game-ui-ux

# 09 Three.js 游戏 UI
npx skills add https://github.com/majidmanzarpour/threejs-game-skills --skill threejs-game-ui-designer

# 10 Web 小游戏开发
npx skills add https://github.com/openai/skills --skill develop-web-game
\`\`\`

## 推荐组合

| 目标 | 组合 |
| --- | --- |
| 从零做可玩原型 | higgsfield-game-generation + game-developer + game-engine + game-feel |
| 做能联机的小游戏 | develop-web-game + multiplayer-game + game-ui-ux |
| 界面做像成熟产品 | game-ui-design + game-ui-ux + threejs-game-ui-designer |
| 关卡耐玩 + 素材统一 | game-design-theory + procedural-level-design + pixel-art-game-assets |

## 使用建议

1. 一次先装 1–3 个 Skill，别把 12 个全装进一个项目；
2. 把引擎 / 平台 / 分辨率 / 输入方式 / 资源预算告诉代理；
3. 先做能玩的最小原型，再补 UI、手感与素材；
4. 每次只改一类体验，改完立刻试玩对比；
5. 震动 / 闪屏提供减弱选项，特效不要遮挡碰撞体；
6. 安装前查看来源仓库与安全审计结果。`
  }
];

const linksOther = {
  links: [
    {
      title: '原帖：AI开发小游戏，12款游戏开发Skill（@AISolo大西瓜）',
      url: SOURCE_URL,
      description: '2026-10-13 · 图文 · 本条目来源',
      tag: '来源'
    },
    {
      title: 'skills.sh — AI Agent Skills 目录',
      url: 'https://skills.sh',
      description: '搜索 Skill、查看来源仓库 / 安装量 / 安全审计，复制安装命令',
      tag: '技能目录'
    },
    {
      title: 'skills.sh CLI 文档',
      url: 'https://skills.sh/docs/cli',
      description: 'npx skills add 等 CLI 用法说明',
      tag: '文档'
    },
    {
      title: 'higgsfield-ai/skills',
      url: 'https://github.com/higgsfield-ai/skills',
      description: 'higgsfield-game-generation 来源仓库',
      tag: '来源仓库'
    },
    {
      title: 'gamedev-skills/awesome-gamedev-agent-skills',
      url: 'https://github.com/gamedev-skills/awesome-gamedev-agent-skills',
      description: 'game-feel / game-ui-ux 来源仓库',
      tag: '来源仓库'
    },
    {
      title: 'rivet-dev/skills',
      url: 'https://github.com/rivet-dev/skills',
      description: 'multiplayer-game 来源仓库',
      tag: '来源仓库'
    }
  ]
};

const blockMap = {
  'content-head': {},
  'media-block': {},
  'file-block': {},
  'skill-catalog': catalogOther,
  'workflow-block': workflowOther,
  'principles-block': principlesOther,
  'compare-block': compareOther,
  'steps-block': stepsOther,
  'prompt-block': promptOther,
  'checklist-block': checklistOther,
  'faq-block': faqOther,
  'markdown-block': { documents: markdownDocs, toc: true },
  'links-block': linksOther
};

/* ── 落库 ─────────────────────────────────────────────────────────────── */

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
    category: '开源项目',
    name: 'AI 编程技能清单',
    description:
      'AI 编程 Skill 清单模板：技能榜单（名称 / 方向 / 简介 / 亮点 / 热度 / 来源 / 安装命令）、使用流程、选型原则、方案对比、安装步骤、提示词、验收清单、FAQ、完整笔记与链接。',
    tags: ['AI 编程', 'Skill', '技能清单', '开源项目'],
    version: '1.0',
    visibility: 'public',
    aiPrompt: TEMPLATE_AI_PROMPT,
    enabled: true,
    sortOrder: 65,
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
  let parent = await Collection.findOne({ where: { parentId: null, name: '开源项目' }, raw: true });
  if (!parent) {
    const created = await collectionService.create({
      ...ctx,
      input: { name: '开源项目', description: '值得收藏的开源项目与工具合集', sortOrder: 30 }
    });
    parent = { id: created.id };
    logStdout(`✅ 已创建父集合：开源项目（id=${created.id}）`);
  }
  let child = await Collection.findOne({ where: { parentId: Number(parent.id), name: 'AI 编程技能' }, raw: true });
  if (!child) {
    const created = await collectionService.create({
      ...ctx,
      input: {
        name: 'AI 编程技能',
        parentId: Number(parent.id),
        description: '面向 AI 编程代理的 Skill 清单与技能包：名称、方向、简介、来源与安装命令',
        docMd: COLLECTION_DOC,
        sortOrder: 20
      }
    });
    child = { id: created.id };
    logStdout(`✅ 已创建子集合：AI 编程技能（id=${created.id}）`);
  } else {
    await collectionService.update({
      ...ctx,
      id: child.id,
      input: {
        description: '面向 AI 编程代理的 Skill 清单与技能包：名称、方向、简介、来源与安装命令',
        docMd: COLLECTION_DOC
      }
    });
    logStdout(`♻️  子集合已更新：AI 编程技能（id=${child.id}）`);
  }
  return { parentId: Number(parent.id), collectionId: Number(child.id) };
}

function buildBlocks() {
  return TEMPLATE_BLOCKS.map(blockCode => ({ blockCode, other: blockMap[blockCode] || {} }));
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
  if (role === 'cover' || role === 'media-html') {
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

async function ensureImages(actorId, publicId) {
  const row = await itemDao.findByPublicId(publicId);
  if (!row) throw new Error(`条目行不存在：${publicId}`);
  const existing = (await fileDao.findByItemId(row.id)).filter(f => f.role === 'gallery-image');
  const incoming = SHOTS.map(shot => ({
    shot,
    buffer: shot.buffer,
    sha: crypto.createHash('sha256').update(shot.buffer).digest('hex')
  }));
  const same =
    existing.length === incoming.length && incoming.every((item, i) => existing[i] && existing[i].sha256 === item.sha);
  if (same) {
    logStdout('♻️  gallery-image 截图已是最新');
    return;
  }
  let remaining = existing.length;
  while (remaining > 0) {
    await fileService.removeFile({
      viewerId: actorId,
      roles: ['superadmin'],
      permissions: {},
      publicId,
      role: 'gallery-image',
      index: 0
    });
    remaining -= 1;
  }
  for (const item of incoming) {
    const view = await fileService.upload({
      item: row,
      role: 'gallery-image',
      buffer: item.buffer,
      filename: item.shot.uploadName,
      clientMime: 'image/jpeg'
    });
    logStdout(`✅ 截图已上传：${item.shot.name} → ${view.name}（index=${view.index}）`);
  }
}

async function main() {
  await loadAllModels();
  const actorId = await resolveActor();
  logStdout(`👤 使用创建者 user.id=${actorId}`);
  await ensureTemplate(actorId);
  const { collectionId } = await ensureCollection(actorId);
  const item = await ensureItem(actorId, collectionId);
  await ensureImages(actorId, item.publicId);
  await ensureFile(actorId, item.publicId, {
    role: 'media-html',
    content: buildHtmlDemo(),
    filename: '12款游戏开发Skill-交互速览.html'
  });
  await ensureFile(actorId, item.publicId, {
    role: 'cover',
    content: COVER_HTML,
    filename: 'cover-game-skills-12.html',
    coverType: 'html'
  });
  logStdout(`\n🎉 完成：${ITEM_TITLE}`);
  logStdout(
    `   publicId=${item.publicId}  visibility=${item.visibility || 'admin_only'}  reviewStatus=${item.reviewStatus || 'pending'}`
  );
  process.exit(0);
}

main().catch(err => {
  console.error('❌ 种子脚本失败：', err);
  process.exit(1);
});

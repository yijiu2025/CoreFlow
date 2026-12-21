/**
 * 一次性内容种子：抖音「小豹AI效率工坊」第 39 集《谷歌 GitHub 开源仅 48h 冲上榜一》整理
 *
 * 主题：GoogleChrome/modern-web-guidance —— 给 AI 编程代理注入现代 Web 平台知识的开源技能包。
 *
 * 落库内容（幂等，可重复执行）：
 *   1. 模板 `modern-web-guide`「现代 Web 开发指南」（13 个积木，含 file-block 以支持 cover role）；
 *   2. 集合「前端开发 / 现代 Web 开发」；
 *   3. 完整条目「Modern Web Guidance：给 AI 编程代理的现代 Web 指南」，visibility=admin_only（进入审核）；
 *   4. 媒体槽位上传 4 张真实页面截图（media-image）+ 自包含 HTML 交互速览页（media-html）+ HTML 封面（role=cover）。
 *
 * 来源视频：https://www.douyin.com/jingxuan?modal_id=7708688585750236451
 * 参考仓库：https://github.com/GoogleChrome/modern-web-guidance
 * 用法：node --env-file=.env scripts/vault/seed-modern-web-guidance.mjs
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
import { SCREENSHOTS, readShot, buildHtmlDemo } from './modern-web-guidance-demo.mjs';

const TEMPLATE_CODE = 'modern-web-guide';
const TEMPLATE_BLOCKS = [
  'content-head',
  'media-block',
  'file-block',
  'workflow-block',
  'principles-block',
  'compare-block',
  'scorecard-block',
  'steps-block',
  'prompt-block',
  'checklist-block',
  'faq-block',
  'markdown-block',
  'links-block'
];

const ITEM_TITLE = 'Modern Web Guidance：给 AI 编程代理的现代 Web 指南';
const ITEM_SUMMARY =
  '谷歌 Chrome 联合 Edge、Firefox、MDN 开源的 AI 编程技能包：把 284 项现代 Web 特性与 212 个真实开发用例注入 Claude Code、Codex、Copilot 等代理，避免 AI 写出停留在 2019 年的旧式前端代码。整理其原理、安装命令、评测数据与上手提示词。';
const ITEM_TAGS = ['Modern Web Guidance', 'AI 编程', '前端开发', '开源项目', 'Chrome', 'Vibe Coding'];
const SOURCE_URL = 'https://www.douyin.com/jingxuan?modal_id=7708688585750236451';

const TEMPLATE_AI_PROMPT = `用于生成「现代 Web 开发指南 / AI 编程工具」类条目。要求：
1) 先核实项目事实：官方仓库、维护方、协议、特性 / 用例数量、安装命令、支持的 AI 编程代理，不编造未核实的数据或命令；
2) workflow-block 写「安装 → 触发 → 检索 → 应用 → 回退 → 清理旧代码」流程，principles-block 写安全采用现代特性的原则（原生优先、轻量回退、Baseline、无障碍、显式配置）；
3) compare-block 对比不同工作方式，scorecard-block 给出可执行的代码评审打分卡，steps-block 写安装与试用手册；
4) prompt-block 提供可直接复制的提示词，checklist-block 提供安装与上线检查项，faq-block 回答常见疑问，markdown-block 存完整笔记与速查表，links-block 列官方来源与原视频。`;

const COLLECTION_DOC = `# 现代 Web 开发

收集现代 Web 平台特性、AI 编程技能包与前端工程规范，帮助团队和 AI 编程代理写出符合当前浏览器能力的代码。

## 当前条目

- **Modern Web Guidance：给 AI 编程代理的现代 Web 指南**：GoogleChrome 开源的 AI 技能包，覆盖 284 项现代 Web 特性与 212 个真实开发用例（来源：小豹AI效率工坊第 39 集）。

## 怎么用

1. 先看「项目速览」判断它是否适合你的技术栈与 AI 编程代理；
2. 按「上手步骤」安装，并用 prompt-block 里的提示词让代理先查指南再写代码；
3. 用「验收清单」与「AI 生成前端代码验收打分卡」做代码评审；
4. 用 legacy-scan 建立旧代码基线，再分批做现代化改造。`;

/* ── 积木内容 ─────────────────────────────────────────────────────────── */

const workflowOther = {
  title: '从安装到落地：Modern Web Guidance 工作流',
  subtitle: '让 AI 编程代理在写代码前先拿到当前浏览器平台的权威做法',
  stages: [
    {
      no: '01',
      name: '安装技能包',
      tool: 'npx / 代理插件市场',
      description:
        '在 Node.js 22+ 环境运行 `npx modern-web-guidance@latest install`，交互式向导会把技能装进当前使用的 AI 编程代理；也可以走 Claude Code、Codex、Copilot CLI 等专用安装入口。',
      output: '已安装的 modern-web-guidance 技能',
      hint: '需要 Node.js 22 及以上；升级用 `npx modern-web-guidance@latest update`'
    },
    {
      no: '02',
      name: '任务触发',
      tool: 'AI 编程代理',
      description:
        '当你提出前端 / Web 任务时，代理因为相关任务自动激活技能，并按技能说明调用 modern-web-guidance CLI 查询，而不是直接凭训练记忆写代码。',
      output: '一次明确的指南查询',
      hint: '技能会引导代理用 CLI 查指南，而不是背 API'
    },
    {
      no: '03',
      name: '本地语义检索',
      tool: 'modern-web-guidance search',
      description:
        '代理运行 `search "<query>"`，在本地用离线嵌入模型 + BM25 匹配最相关的指南，不调用搜索 API、不需要 API key。',
      output: '候选指南 ID 列表',
      hint: '查询直接描述目标，例如 "animate a dialog modal backdrop"，不必记住 API 名'
    },
    {
      no: '04',
      name: '检索指南详情',
      tool: 'modern-web-guidance retrieve',
      description: '代理用 `retrieve <guide-id>` 取回该指南的代码模式、平台陷阱与回退策略，直接进入上下文窗口。',
      output: '针对当前任务的现代 Web 指南',
      hint: '指南刻意做 token-efficient：评测会剪掉模型已经掌握的低价值内容'
    },
    {
      no: '05',
      name: '写代码与回退',
      tool: 'AI 编程代理 + 指南',
      description:
        '代理按指南优先使用原生平台 API、关注性能与无障碍，并按渐进增强策略处理旧浏览器：关键行为才写轻量回退。',
      output: '现代、轻量、可回退的实现',
      hint: '纯增强能力让旧浏览器直接忽略；关键行为才写 <50 LOC 回退或按条件加载 polyfill'
    },
    {
      no: '06',
      name: '旧代码扫描与更新',
      tool: 'legacy-scan / update',
      description:
        '用 `legacy-scan .` 扫描代码库中可现代化的旧模式，整理改造清单；定期运行 `update` 获取最新指南与浏览器兼容性数据。',
      output: '现代化改造清单 + 最新技能包',
      hint: '先跑基线扫描并人工确认清单，再按影响面分批改'
    }
  ],
  note: 'Modern Web Guidance 不替你做框架选型，它补的是「模型训练数据滞后」这一层：让代理在写代码前先拿到当前浏览器平台的权威做法。'
};

const principlesOther = {
  title: '用对 Modern Web Guidance 的 5 条原则',
  subtitle: '原生优先、轻量回退、Baseline 兼容、无障碍与显式配置',
  principles: [
    {
      no: '01',
      title: '先查指南再写代码',
      rule: '让代理在写前端代码前先用 search / retrieve 获取当前平台指南，而不是直接依赖模型记忆。',
      why: '训练数据里充斥过时写法，模型会为已经有原生方案的任务生成臃肿的 JS，或引入旧库。',
      example: '需要弹窗时先查 dialog / popover / anchor positioning 指南，再决定实现。',
      antiPattern: '凭记忆直接引一个 40KB 的弹窗 / 日期 / 动画库。'
    },
    {
      no: '02',
      title: '原生优先，轻量回退',
      rule: '优先使用浏览器原生 API 与平台能力；关键行为才写轻量、按场景定制的回退（通常 <50 LOC）或按条件加载 polyfill。',
      why: '原生 API 能被浏览器优化，通常自带无障碍支持；重型 polyfill 会抵消现代 API 的性能收益。',
      example: '渐进增强类能力（如 speculative preloading）让旧浏览器直接忽略；关键交互才补回退。',
      antiPattern: '为了兼容旧浏览器无脑打包一整套重型 polyfill。'
    },
    {
      no: '03',
      title: '兼容性看 Baseline，不猜',
      rule: '用 Baseline 实时兼容性数据判断能不能用；实验性 Origin Trial API 与 volatile 单引擎特性默认关闭。',
      why: '指南把实验性 / 不稳定特性放在 retrieve 门禁后，避免代理未经同意就把不稳定 API 写进生产代码。',
      example: '确实需要实验特性时，用 .mwgrc 显式打开 allowOriginTrials / allowVolatileFeatures。',
      antiPattern: '代理搜到新 API 就直接写进生产代码，不确认浏览器支持范围。'
    },
    {
      no: '04',
      title: '无障碍与性能是要求，不是补丁',
      rule: '把键盘可操作、读屏可理解、减少布局抖动与合理任务调度当作实现要求，而不是上线前再补。',
      why: '平台级 API 往往内置无障碍语义，指南专门整理了这些模式；漏掉会让代码「看起来能跑」但不可用。',
      example: '用原生 dialog 获得焦点管理，用 :user-invalid 做校验反馈，用 scheduler.yield 切分长任务。',
      antiPattern: '用 div 手搓弹窗，再补一堆 aria 与焦点陷阱；长任务直接堵死主线程。'
    },
    {
      no: '05',
      title: '团队配置显式化',
      rule: '把 .mwgrc 提交进仓库，团队共享实验特性开关与遥测策略；把 update 纳入日常维护。',
      why: '默认关闭实验特性、默认收集匿名遥测；配置写进仓库才能让每个成员和代理行为一致。',
      example: '在 .mwgrc 写下 "telemetry": false 并提交，本地与 CI 行为一致。',
      antiPattern: '每个人本地配置不同，代理在部分机器上突然取不到实验指南或行为不一致。'
    }
  ],
  note: '这些原则同样适用于人工代码评审：先问「有没有原生方案」，再看回退、无障碍与性能。'
};

const compareOther = {
  columns: [
    { title: '只靠模型记忆', note: '直接让 AI 写' },
    { title: '手动查 MDN / Can I use', note: '人查完再转述给 AI' },
    { title: 'Modern Web Guidance', note: '代理自动检索指南' }
  ],
  rows: [
    {
      label: '代码时效性',
      cell1: '停留在训练数据里的旧写法',
      cell2: '取决于你查到并转述的内容',
      cell3: '覆盖近几年至最前沿的 284 项 Web 特性，持续更新'
    },
    {
      label: '兼容性依据',
      cell1: '凭模型印象，容易误判',
      cell2: '手动查 Baseline / Can I use',
      cell3: '自动接入 Baseline 实时兼容性数据'
    },
    {
      label: '上下文成本',
      cell1: '低，但容易生成冗余代码',
      cell2: '高：需要人工摘录、转述',
      cell3: '低：本地语义检索，只取相关指南，token-efficient'
    },
    {
      label: '回退与无障碍',
      cell1: '不稳定，常靠堆库',
      cell2: '看你是否查到并写进提示',
      cell3: '指南内置渐进增强、轻量回退与无障碍注意事项'
    },
    {
      label: '最适合',
      cell1: '快速原型 / 非关键页面',
      cell2: '低频、单个疑难 API',
      cell3: '日常前端开发、旧项目现代化、团队统一规范'
    }
  ],
  summary:
    '如果只是偶尔写一个小页面，手动查文档也够用；只要让 AI 持续参与前端开发，装 Modern Web Guidance 的收益最稳定——README 评测里多个代理的任务通过率提升了 35–43 个百分点。'
};

const scorecardOther = {
  title: 'AI 生成前端代码验收打分卡',
  verdict: '≥ 8.5 分再合并；低于 7 分先回到指南补课',
  items: [
    {
      dimension: '现代平台 API',
      score: '8.5',
      fullScore: '10',
      weight: '25%',
      comment:
        '是否优先使用原生能力（dialog / popover / container queries / view transitions 等），而不是重复造轮子或引入重型依赖。'
    },
    {
      dimension: '兼容性与回退',
      score: '8.0',
      fullScore: '10',
      weight: '25%',
      comment: '是否基于 Baseline 判断支持度；关键行为有轻量回退，实验特性有显式开关。'
    },
    {
      dimension: '无障碍',
      score: '8.0',
      fullScore: '10',
      weight: '20%',
      comment: '键盘可操作、焦点管理、读屏语义与表单错误提示是否到位。'
    },
    {
      dimension: '性能与体积',
      score: '8.5',
      fullScore: '10',
      weight: '15%',
      comment: '是否减少不必要 JS / polyfill；图片、预加载、任务调度与渲染性能是否合理。'
    },
    {
      dimension: '可维护性',
      score: '8.0',
      fullScore: '10',
      weight: '15%',
      comment: '代码是否简洁、符合团队规范，并有必要的注释与回退说明。'
    }
  ],
  summary:
    '这不是官方评分表，而是把 Modern Web Guidance 的评审重点落到日常 code review 的自检卡；先用 legacy-scan 扫一遍再逐项打分。'
};

const stepsOther = {
  steps: [
    {
      title: '确认 Node.js 版本',
      description: 'Modern Web Guidance 的 CLI 需要 Node.js 22 或更高版本；先确认本机版本。',
      command: 'node -v',
      note: '低于 22 先升级 Node.js'
    },
    {
      title: '运行安装向导',
      description: '在项目根目录运行交互式安装向导，按提示选择你使用的 AI 编程代理与技能包。',
      command: 'npx modern-web-guidance@latest install',
      note: '需要自定义技能包时可加 --choose'
    },
    {
      title: '不安装先试用（可选）',
      description: '不想立刻安装时，直接用 npx 运行搜索、检索与旧代码扫描，验证效果后再决定。',
      command:
        'npx modern-web-guidance@latest search "animate a dialog modal backdrop"\nnpx modern-web-guidance@latest retrieve "animate-to-from-top-layer"\nnpx modern-web-guidance@latest legacy-scan .',
      note: 'search / retrieve / legacy-scan 都支持临时试用'
    },
    {
      title: '用代理专用入口安装（可选）',
      description:
        '除通用向导外，README 还给出 Claude Code、OpenAI Codex、GitHub Copilot CLI、Vercel Skills CLI、gh skill 等专用入口；按你的代理选一种即可。',
      command:
        '# Claude Code\n/plugin marketplace add GoogleChrome/modern-web-guidance\n/plugin install modern-web-guidance@googlechrome\n\n# OpenAI Codex\ncodex plugin marketplace add GoogleChrome/modern-web-guidance\ncodex plugin add modern-web-guidance@googlechrome\n\n# 其他代理\nnpx skills add GoogleChrome/modern-web-guidance\ngh skill install GoogleChrome/modern-web-guidance',
      note: '命令以官方仓库 README 当前说明为准'
    },
    {
      title: '确认技能已激活',
      description:
        '回到 AI 编程代理，提出一个前端任务，观察它是否调用 modern-web-guidance 的 search / retrieve；如果没有，检查安装时是否选对了代理。',
      command: '',
      note: 'Claude Code 若曾通过 claude-plugins-official 安装可能停在旧版，改用 googlechrome 市场'
    },
    {
      title: '配置 .mwgrc（可选）',
      description: '在项目根目录创建 .mwgrc，显式开关实验特性或关闭匿名遥测，并提交到仓库供团队共享。',
      command: '{\n  "telemetry": false,\n  "allowOriginTrials": false,\n  "allowVolatileFeatures": false\n}',
      note: '配置键含义见 README 的 Project Configuration；不确定时保持默认即可'
    },
    {
      title: '建立旧代码基线',
      description: '在现有项目根目录运行旧代码扫描，把可现代化的模式列成清单，再按影响面分批改造。',
      command: 'npx modern-web-guidance@latest legacy-scan .',
      note: '先看报告并人工确认，再动手改代码'
    },
    {
      title: '定期更新',
      description: '指南与浏览器兼容性数据会持续更新；用 update 命令升级到最新版本。',
      command: 'npx modern-web-guidance@latest update',
      note: '通过插件市场安装的可在市场里开启 AutoUpdate'
    }
  ]
};

const promptOther = {
  items: [
    {
      title: '写前端前先查指南',
      prompt:
        '在写任何前端代码前，先使用 modern-web-guidance 技能：运行 modern-web-guidance search "<当前任务描述>" 找到相关指南，再用 retrieve <guide-id> 取回全文。然后按指南实现，优先使用浏览器原生 API，并说明：1) 参考了哪些指南；2) 为什么选这些 API；3) 对旧浏览器的回退策略；4) 无障碍与性能注意事项。不要凭训练记忆直接引入重型依赖。',
      hint: '放在任务开头或系统提示里，让代理养成先查再写的习惯'
    },
    {
      title: '旧项目现代化改造清单',
      prompt:
        '请在这个项目根目录运行 modern-web-guidance legacy-scan . ，把扫描结果整理成一份现代化改造清单：按「收益 / 改动成本 / 风险」排序，每一项写明：旧写法、推荐替代的现代 Web 特性、对应的 guide id、需要检查的 Baseline 兼容性、建议的回退方案。先只给清单和分批计划，不要直接改代码。',
      hint: '先扫描出清单，人工确认后再逐批改造'
    },
    {
      title: '为一个功能找现代实现',
      prompt:
        '我要实现：{功能描述}。请用 modern-web-guidance 搜索并检索最相关的 2–3 篇指南，比较它们给出的实现方式，给出：1) 推荐方案（优先原生 HTML/CSS/JS）；2) 最小可用代码；3) 浏览器兼容性与渐进增强 / 回退；4) 无障碍要点；5) 不需要引入的旧库或 polyfill。',
      hint: '把 {功能描述} 换成具体需求，例如「可访问的模态框」「滚动驱动的进度条」'
    },
    {
      title: '评审 AI 生成的前端代码',
      prompt:
        '请用 modern-web-guidance 指南评审下面这段前端代码：先运行 search / retrieve 找出相关的现代 Web 指南，再逐项检查：1) 是否重复实现了已有原生能力；2) 兼容性与回退是否合理；3) 是否有无障碍问题；4) 是否有性能 / 体积浪费；5) 是否有实验性 API 未显式确认。按「必须改 / 建议改 / 可以保留」输出，并给出替换代码。代码：{粘贴代码}',
      hint: '配合「AI 生成前端代码验收打分卡」一起使用'
    }
  ]
};

const checklistOther = {
  title: 'Modern Web Guidance 安装与使用验收清单',
  groups: [
    {
      title: '安装与激活',
      items:
        '[ ] Node.js 版本 ≥ 22\n[ ] 已在项目根目录运行安装向导或代理专用安装命令\n[ ] 发起前端任务时能在代理里看到 search / retrieve 调用\n[ ] 已确认技能包选择正确（modern-web-guidance / chrome-extensions）'
    },
    {
      title: '团队与隐私',
      items:
        '[ ] 已决定是否在 .mwgrc 关闭遥测（telemetry: false）\n[ ] .mwgrc 已提交到仓库（如需要团队共享）\n[ ] 实验特性开关（Origin Trial / volatile）按需显式配置，不默认打开'
    },
    {
      title: '日常使用',
      items:
        '[ ] 写前端代码前先让代理查指南\n[ ] 关键行为有轻量回退，纯增强允许旧浏览器忽略\n[ ] 已用 legacy-scan 建立旧代码基线并制定分批计划\n[ ] 定期运行 update 保持指南最新'
    },
    {
      title: '上线前',
      items:
        '[ ] AI 生成代码已过验收打分卡（≥ 8.5 分）\n[ ] 已检查无障碍、性能与浏览器兼容性\n[ ] 没有未经确认的实验性 API 或多余重型依赖'
    }
  ]
};

const faqOther = {
  items: [
    {
      question: 'Modern Web Guidance 是框架或组件库吗？',
      answer:
        '不是。它是一组给 AI 编程代理使用的技能（skills）+ CLI：把现代 Web 平台知识、最佳实践和浏览器兼容性数据注入代理上下文。它不会改动项目的运行时依赖，也不会替代你的前端框架。'
    },
    {
      question: '和直接让 AI 写代码有什么区别？',
      answer:
        'LLM 训练数据里包含大量旧代码，代理会默认生成过时模式或引入重型 polyfill。Modern Web Guidance 让代理在写代码前先本地检索权威指南，再按指南实现。README 的评测显示，Claude Code、Codex CLI、Antigravity CLI 等代理的任务通过率从约 49%–57% 提升到 85%–98%（不同日期与模型有差异）。'
    },
    {
      question: '必须联网吗？会不会上传我的代码？',
      answer:
        'CLI 的语义搜索与指南读取在本地完成，缓存后可以用 `npx --offline` 离线运行，不需要搜索 API 或 API key。默认会在后台发送匿名遥测（安装次数、调用的代理名、取用的指南 ID、搜索词，不收集原始提示词）；可用 `--telemetry=false`、`.mwgrc` 的 `"telemetry": false` 或环境变量 `DISABLE_TELEMETRY=1` 关闭。'
    },
    {
      question: '为什么有些指南搜得到却 retrieve 不到？',
      answer:
        '指南覆盖了实验性 Origin Trial API 与 volatile 单引擎特性；它们默认可被 `search` 发现，但 `retrieve` 会被门禁拦住，避免代理未经同意采用不稳定 API。确实需要时在项目根目录的 `.mwgrc` 里设置 `allowOriginTrials: true` 或 `allowVolatileFeatures: true`。'
    },
    {
      question: '支持哪些 AI 编程代理？',
      answer:
        'README 给出的安装方式覆盖 Claude Code、OpenAI Codex、GitHub Copilot CLI、Vercel Skills CLI（npx skills）、GitHub CLI（gh skill）、Google Antigravity、Grok Build CLI、Kimi Code、Pi 等；通用方式是 `npx modern-web-guidance@latest install` 交互式向导。具体以仓库 README 当前列表为准。'
    },
    {
      question: '视频里说的 212 项特性与 README 的 284 项是什么关系？',
      answer:
        '视频是 2026-11-16 的资讯快报，当时提到的 212 项对应真实开发用例（guides）；仓库 README 当前列出的是 **284 项现代 Web 特性**（CSS & Layout 150、HTML & DOM 39、JavaScript & APIs 95）和 **212 个真实开发用例**。项目仍在快速更新，数字以仓库当前 README 为准。'
    }
  ]
};

const markdownDocs = [
  {
    title: '完整笔记：Modern Web Guidance 项目拆解',
    content: `> 来源视频：抖音「小豹AI效率工坊」第 39 集 · 00:24 · 发布于 2026-11-16
> 视频标题：谷歌 Github 开源仅 48h 冲上榜一！（关键词：modern-web-guidance）
> 官方仓库：<https://github.com/GoogleChrome/modern-web-guidance> · 数据截至 2026-12-21

## 01 一句话认识它

**Modern Web Guidance** 是 Google Chrome 团队（联合 Microsoft Edge、Mozilla Firefox、MDN 团队与社区）开源的一组技能（skills）+ CLI，把现代 Web 平台知识、最佳实践和浏览器兼容性数据直接注入你的 AI 编程代理，引导代理远离旧写法，转向现代 Web 平台能力。

- 形态：AI 编程代理技能包 + 本地 CLI（npm 包 \`modern-web-guidance\`）
- 内容：**284 项现代 Web 特性** + **212 个真实开发用例**
- 支持代理：Claude Code、OpenAI Codex、GitHub Copilot CLI、Vercel Skills CLI、gh skill、Antigravity、Grok、Kimi、Pi 等
- 开源协议：代码 Apache-2.0；\`guides/\` 文档内容 CC-BY 4.0
- 仓库数据（2026-12-21）：约 31.3k Star、1.4k Fork、221 Commits

## 02 它解决什么问题

README 的 Why 说得很直白：

- 编程代理经常默认更旧的模式，因为 LLM 训练数据里包含大量遗留代码；
- 结果就是为现在已经有原生、高性能平台方案的任务生成臃肿的 JavaScript；
- 即使模型知道某个 API 存在，也往往缺少生产可用所需的真实实现模式密度。

针对这三点，Modern Web Guidance 聚焦：

1. **Modern Browser APIs**：帮模型正确组织它经常误用的 API；
2. **Performance & Accessibility**：优先平台级 API，浏览器可优化且自带无障碍能力；
3. **Responsible Fallbacks**：引导模型使用合理、轻量的回退，而不是重型 polyfill 或旧库。

## 03 视频里讲了什么

- 2026-11-16 快报：谷歌在 GitHub 开源的项目上线 48 小时冲上全球趋势榜第一；
- 主题：AI 写前端总像停留在 2019 年，训练数据里充斥过时写法；
- 方案：给 Copilot、Claude 这类编程代理注入「212 项现代 Web 特性」（视频当时的口径）；
- 命令：一行 \`npx modern-web-guidance@latest install\`；
- 画面中的推文数据：通过率从 56% 提升到 88%（视频旁白口播略有差异；仓库当前 README 评测表已更新到 2026-12 的数据）。

> 说明：视频是「转载信息」快报，只做概念介绍；本条目的事实、命令与评测数据均以官方仓库 README 与 Chrome 官方文档为准。

## 04 覆盖范围

### 284 项现代 Web 特性

| 分类 | 数量 | 典型内容 |
| --- | --- | --- |
| CSS & Layout | 150 | container queries、subgrid、oklch、anchor positioning、view transitions、scroll-driven animations、\`:has()\`、\`text-wrap\` |
| HTML & DOM | 39 | dialog、popover、\`<details name>\`、hidden="until-found"、Sanitizer API、moveBefore() |
| JavaScript & APIs | 95 | Scheduler API、Speculation Rules、Temporal、built-in AI（Translator / Summarizer / LanguageModel）、fetchLater() |

### 212 个真实开发用例

覆盖 13 个类别：\`accessibility\`、\`built-in-ai\`、\`css\`、\`forms\`、\`html\`、\`js\`、\`performance\`、\`privacy\`、\`pwa\`、\`security\`、\`ui-atoms\`、\`ui-behaviors\`、\`ui-components\`。

示例指南：

- \`navigation-drawer\`：导航抽屉组件的现代实现
- \`animate-to-from-top-layer\`：顶层弹窗进入退出动画
- \`accessible-error-announcement\`：表单错误与读屏同步
- \`style-parent-with-has\`：用 \`:has()\` 按子元素状态改父级样式

## 05 安装与试用

通用安装（交互式向导，需要 **Node.js 22+**）：

\`\`\`shell
npx modern-web-guidance@latest install
\`\`\`

不安装先试用：

\`\`\`shell
# 搜索相关指南
npx modern-web-guidance@latest search "animate a dialog modal backdrop"

# 按 ID 取回指南
npx modern-web-guidance@latest retrieve "animate-to-from-top-layer"

# 扫描旧代码库中可现代化的模式
npx modern-web-guidance@latest legacy-scan .
\`\`\`

其他安装入口（见 README Alternative Installation Methods）：

| 代理 / 工具 | 命令 |
| --- | --- |
| Claude Code | \`/plugin marketplace add GoogleChrome/modern-web-guidance\` → \`/plugin install modern-web-guidance@googlechrome\` |
| OpenAI Codex | \`codex plugin marketplace add GoogleChrome/modern-web-guidance\` → \`codex plugin add modern-web-guidance@googlechrome\` |
| GitHub Copilot CLI | \`/plugin marketplace add GoogleChrome/modern-web-guidance\` → \`/plugin install modern-web-guidance@googlechrome\` |
| Vercel Skills CLI | \`npx skills add GoogleChrome/modern-web-guidance\` |
| GitHub CLI | \`gh skill install GoogleChrome/modern-web-guidance\` |
| Google Antigravity | \`agy plugin install https://github.com/GoogleChrome/modern-web-guidance\` |
| Grok Build CLI | \`grok plugin install https://github.com/GoogleChrome/modern-web-guidance --trust\` |
| Kimi Code | \`/plugins install https://github.com/GoogleChrome/modern-web-guidance\` |
| Pi | \`pi install git:github.com/GoogleChrome/modern-web-guidance\` |

更新：

\`\`\`shell
npx modern-web-guidance@latest update
\`\`\`

> Claude Code 注意：如果此前通过 \`claude-plugins-official\` 市场安装，可能停留在旧版本（v0.0.194）；先卸载旧插件，改用 \`GoogleChrome\` 的 \`googlechrome\` 市场，并开启 AutoUpdate。

## 06 它如何工作

1. **激活（Activation）**：代理因为相关任务激活 \`modern-web-guidance\` 技能；技能指示代理使用 CLI 查询 Web 平台问题。
2. **本地语义搜索（Local Semantic Search）**：代理运行 \`modern-web-guidance search "<query>"\`；CLI 用离线、零依赖的嵌入模型 + BM25 搜索引擎在本地匹配最佳指南，不调用搜索 API、不需要 API key。
3. **取回指南（Guide Fetch）**：代理运行 \`modern-web-guidance retrieve <guide-id>\`，把针对性的代码模式、平台陷阱与回退策略插入上下文窗口。

补充：CLI 用 \`npx\` 保持指南最新，但缓存后可以 \`npx --offline\` 完全离线运行；npm 包自包含、零依赖，降低延迟与供应链风险（包体积约 17MB）。

## 07 安全采用现代特性

- **渐进增强与细致回退**：区分纯增强能力（如 speculative preloading，旧浏览器直接忽略即可）与关键行为（如 dialog controls、network beacons，需要认真写的低开销回退）。
- **负责任回退**：优先轻量、按场景定制的回退（<50 LOC），或按条件加载 polyfill，而不是重型第三方 bundle。
- **Gotchas & Quirks**：记录平台隐藏限制，例如 \`fetchLater()\` 的 64KB 负载上限、macOS 滚动条行为。
- **Baseline-Aware**：接入 Baseline 实时兼容性数据，让代理根据当前浏览器支持动态调整。
- **Origin Trial 与 volatile 门禁**：覆盖实验性 Origin Trial API 或 volatile 特性（单引擎且最近 3 个月发布/仍不稳定的特性）的指南可以被 \`search\` 发现，但 \`retrieve\` 默认被门禁拦住。

\`.mwgrc\`（项目根目录或 \`~/.mwgrc\`，可提交到仓库共享）：

| 命令 / 键 | 作用 |
| --- | --- |
| \`npx modern-web-guidance@latest set-allow-origin-trials\` / \`"allowOriginTrials": true\` | 解锁实验性 Origin Trial API 指南 |
| \`npx modern-web-guidance@latest set-allow-volatile-features\` / \`"allowVolatileFeatures": true\` | 解锁 volatile 单引擎特性指南 |
| \`"telemetry": false\` | 关闭匿名遥测 |

## 08 评测数据

README 的 Eval Dashboard 用「有 / 无 Modern Web Guidance」的 A/B 任务对比真实浏览器里的任务通过率（摘录）：

| 日期 | 代理 + 模型 | 任务 / 检查项 | 无指南 → 有指南 | 提升 |
| --- | --- | --- | --- | --- |
| Dec 9 | antigravity_cli（gemini-4-argon） | 229 / 1908 | 57% → 97% | +40pp |
| Dec 9 | claude_code（opus-5-5） | 229 / 2025 | 55% → 92% | +37pp |
| Dec 6 | antigravity_cli（gemini-4-argon） | 229 / 1884 | 55% → 98% | +43pp |
| Dec 6 | claude_code（opus-5-5） | 229 / 2025 | 54% → 93% | +39pp |
| Nov 29 | antigravity_cli（gemini-4-argon） | 229 / 1939 | 56% → 95% | +39pp |
| Nov 29 | claude_code（opus-5-5） | 229 / 2010 | 52% → 88% | +36pp |
| Nov 20 | codex_cli（gpt-6.1-sol） | 229 / 1961 | 49% → 85% | +36pp |

> 完整分项与最新结果见官方 Eval Dashboard。视频快报里的 56% → 88% 对应 2026-11-16 左右的早期数据，属于同一评测体系。

## 09 适合谁 & 怎么落地

- **日常用 AI 写前端**：把「写代码前先搜索并 retrieve 指南」写进任务提示，减少旧写法与多余依赖。
- **旧项目现代化**：先跑 \`legacy-scan .\` 建立改造清单，再按收益 / 成本 / 风险分批替换。
- **团队统一规范**：把 \`.mwgrc\` 提交到仓库，统一实验特性开关与遥测策略；把验收打分卡并入 code review。
- **不适合的场景**：非 Web 项目、不能用 Node.js 22+ 的环境，或者只是偶尔写静态页、不需要代理协作的场合。

## 10 注意事项

1. **Node.js 22+**：CLI 依赖 Node.js 22 及以上；
2. **实验特性默认门禁**：不要让代理替你打开实验 API；确有必要再在 \`.mwgrc\` 显式开启；
3. **遥测**：默认收集匿名使用数据（不含原始提示词），可以用 \`.mwgrc\` / \`--telemetry=false\` / \`DISABLE_TELEMETRY=1\` 关闭；
4. **版本更新快**：特性与用例数量、支持的代理列表、评测数据都在变化，安装前以官方 README 为准；
5. **不要把它当成「不用思考」**：指南能补齐时效性，但产品取舍、无障碍验收与浏览器测试仍然要自己做。

## 来源

- GitHub 仓库：<https://github.com/GoogleChrome/modern-web-guidance>
- Chrome 官方文档：<https://developer.chrome.com/docs/modern-web-guidance>
- 评测看板：<https://googlechrome.github.io/modern-web-guidance-src/>
- 源码仓库：<https://github.com/GoogleChrome/modern-web-guidance-src>
- 原视频：<https://www.douyin.com/jingxuan?modal_id=7708688585750236451>`
  },
  {
    title: '速查手册：命令、配置与评测数据',
    content: `## 常用命令

\`\`\`shell
# 安装（交互式向导，Node.js 22+）
npx modern-web-guidance@latest install

# 自定义技能包
npx modern-web-guidance@latest install --choose

# 搜索指南
npx modern-web-guidance@latest search "animate a dialog modal backdrop"

# 按 ID 取回指南
npx modern-web-guidance@latest retrieve "animate-to-from-top-layer"

# 扫描旧代码
npx modern-web-guidance@latest legacy-scan .

# 更新
npx modern-web-guidance@latest update

# 离线运行（缓存后）
npx --offline modern-web-guidance@latest search "..."
\`\`\`

## 技能包

| 技能包 | 约 token | 覆盖 |
| --- | --- | --- |
| \`modern-web-guidance\` | ~205 tokens | 综合指南：现代浏览器 API、布局与性能 |
| \`chrome-extensions\` | ~175 tokens | Manifest V3、后台 worker、扩展 API、Chrome Web Store 发布 |

## 各代理安装速查

| 代理 / 工具 | 安装命令 |
| --- | --- |
| 通用 | \`npx modern-web-guidance@latest install\` |
| Claude Code | \`/plugin marketplace add GoogleChrome/modern-web-guidance\` + \`/plugin install modern-web-guidance@googlechrome\` |
| OpenAI Codex | \`codex plugin marketplace add GoogleChrome/modern-web-guidance\` + \`codex plugin add modern-web-guidance@googlechrome\` |
| GitHub Copilot CLI | \`/plugin marketplace add GoogleChrome/modern-web-guidance\` + \`/plugin install modern-web-guidance@googlechrome\` |
| Vercel Skills CLI | \`npx skills add GoogleChrome/modern-web-guidance\` |
| GitHub CLI | \`gh skill install GoogleChrome/modern-web-guidance\` |
| Google Antigravity | \`agy plugin install https://github.com/GoogleChrome/modern-web-guidance\` |
| Grok Build CLI | \`grok plugin install https://github.com/GoogleChrome/modern-web-guidance --trust\` |
| Kimi Code | \`/plugins install https://github.com/GoogleChrome/modern-web-guidance\` |
| Pi | \`pi install git:github.com/GoogleChrome/modern-web-guidance\` |

## .mwgrc 配置

| 键 | 效果 |
| --- | --- |
| \`"allowOriginTrials": true\` | 解锁实验性 Origin Trial API 指南 |
| \`"allowVolatileFeatures": true\` | 解锁 volatile 单引擎特性指南 |
| \`"telemetry": false\` | 关闭匿名遥测 |

也可用命令行：\`npx modern-web-guidance@latest set-allow-origin-trials\` / \`set-allow-volatile-features\`；环境变量 \`DISABLE_TELEMETRY=1\` 同样关闭遥测。

## 覆盖范围速查

- **284 项现代 Web 特性**：CSS & Layout 150 / HTML & DOM 39 / JavaScript & APIs 95
- **212 个真实开发用例**：accessibility、built-in-ai、css、forms、html、js、performance、privacy、pwa、security、ui-atoms、ui-behaviors、ui-components

## 评测快照（README · 2026-12）

| 日期 | 代理 + 模型 | 无指南 → 有指南 | 提升 |
| --- | --- | --- | --- |
| Dec 9 | antigravity_cli · gemini-4-argon | 57% → 97% | +40pp |
| Dec 9 | claude_code · opus-5-5 | 55% → 92% | +37pp |
| Dec 6 | antigravity_cli · gemini-4-argon | 55% → 98% | +43pp |
| Dec 6 | claude_code · opus-5-5 | 54% → 93% | +39pp |
| Nov 29 | antigravity_cli · gemini-4-argon | 56% → 95% | +39pp |
| Nov 29 | claude_code · opus-5-5 | 52% → 88% | +36pp |
| Nov 20 | codex_cli · gpt-6.1-sol | 49% → 85% | +36pp |

## 常见坑

1. Node.js 低于 22：CLI 无法运行；
2. Claude Code 旧市场（claude-plugins-official）停更：改用 \`googlechrome\` 市场；
3. 搜到实验特性却 \`retrieve\` 失败：默认门禁，按需在 \`.mwgrc\` 显式打开；
4. 遥测：默认开启匿名统计，可用配置或环境变量关闭；
5. 指南与数字更新快：以仓库 README / 官方文档当前版本为准。`
  }
];

const linksOther = {
  links: [
    {
      title: 'GitHub — GoogleChrome/modern-web-guidance',
      url: 'https://github.com/GoogleChrome/modern-web-guidance',
      description: '官方仓库：完整 README、特性清单、安装方式、评测结果与协议说明',
      tag: '官方仓库'
    },
    {
      title: 'Chrome for Developers — Modern Web Guidance',
      url: 'https://developer.chrome.com/docs/modern-web-guidance',
      description: 'Google Chrome 官方文档：开始使用、现代化改造工作流、浏览指南与问题排查',
      tag: '官方文档'
    },
    {
      title: 'Modern Web Guidance Evals',
      url: 'https://googlechrome.github.io/modern-web-guidance-src/',
      description: '官方评测看板：按代理 / 模型 / 指南查看有与无指南的通过率对比',
      tag: '评测数据'
    },
    {
      title: '源码仓库 — modern-web-guidance-src',
      url: 'https://github.com/GoogleChrome/modern-web-guidance-src',
      description: '指南源文件、评测框架与 issue 反馈入口',
      tag: '源码'
    },
    {
      title: 'npm — modern-web-guidance',
      url: 'https://www.npmjs.com/package/modern-web-guidance',
      description: 'npm 包页面：版本、安装命令与包信息',
      tag: 'npm'
    },
    {
      title: '原视频：谷歌 Github 开源仅 48h 冲上榜一（小豹AI效率工坊 第 39 集）',
      url: SOURCE_URL,
      description: '00:24 · 发布于 2026-11-16 · 本条目来源视频',
      tag: '来源视频'
    }
  ]
};

const HTML_DEMO = buildHtmlDemo();

const COVER_HTML = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><style>
html,body{margin:0;height:100%;overflow:hidden;background:#070c18;font-family:"PingFang SC","Microsoft YaHei",system-ui,sans-serif}
.bg{position:fixed;inset:0;background:radial-gradient(circle at 14% 18%,rgba(66,133,244,.38),transparent 46%),radial-gradient(circle at 84% 76%,rgba(52,168,83,.28),transparent 44%),radial-gradient(circle at 72% 20%,rgba(251,188,5,.18),transparent 42%),radial-gradient(circle at 22% 86%,rgba(234,67,53,.16),transparent 44%);animation:drift 11s ease-in-out infinite alternate}
.wrap{position:relative;width:100%;height:100%;display:grid;place-items:center;padding:5%}
.card{position:relative;width:min(92%,640px);height:min(84%,470px);border-radius:5.5%;border:1px solid rgba(255,255,255,.16);background:linear-gradient(155deg,rgba(255,255,255,.1),rgba(7,12,24,.86));box-shadow:inset 0 1px 0 rgba(255,255,255,.25),0 24px 60px rgba(0,0,0,.6);overflow:hidden;display:flex;flex-direction:column;justify-content:center;gap:2.4vmin;padding:5.6% 6.5%}
.card::before{content:"";position:absolute;inset:-30%;background:linear-gradient(118deg,rgba(255,255,255,.11),transparent 42%,rgba(66,133,244,.12) 72%,transparent);pointer-events:none}
.brand{display:flex;align-items:center;gap:1.4vmin}
.logo{width:5.2vmin;height:5.2vmin;border-radius:1.6vmin;background:conic-gradient(#ea4335 0 25%,#fbbc05 0 50%,#34a853 0 75%,#4285f4 0);box-shadow:0 0 0 .55vmin rgba(255,255,255,.08),0 0 3vmin rgba(66,133,244,.35);flex:none}
.kicker{font-size:1.55vmin;letter-spacing:.14em;color:#93c5fd;font-weight:700}
h1{margin:0;font-size:5.6vmin;line-height:1.1;color:#fff;letter-spacing:-.025em}
h1 em{font-style:normal;background:linear-gradient(90deg,#60a5fa,#34d399 55%,#fbbf24);-webkit-background-clip:text;background-clip:text;color:transparent}
.sub{margin:0;font-size:2vmin;line-height:1.55;color:#cbd5e1}
.cmd{display:flex;align-items:center;gap:1.2vmin;padding:1.4vmin 1.8vmin;border-radius:1.5vmin;border:1px solid rgba(96,165,250,.36);background:rgba(5,11,22,.72);font-family:ui-monospace,Consolas,monospace;font-size:1.75vmin;color:#bfdbfe;width:fit-content;max-width:100%}
.cmd b{color:#34d399;font-weight:700}
.tiles{display:grid;grid-template-columns:repeat(3,1fr);gap:1.2vmin;margin-top:.5vmin}
.tile{padding:1.25vmin 1.4vmin;border-radius:1.4vmin;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.05)}
.tile strong{display:block;font-size:2.5vmin;color:#fff;line-height:1.1;letter-spacing:-.01em}
.tile span{display:block;margin-top:.4vmin;font-size:1.25vmin;color:#9fb0c7;line-height:1.4}
@keyframes drift{from{transform:scale(1) translate3d(0,0,0)}to{transform:scale(1.07) translate3d(1.2%,-1.2%,0)}}
@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important}}
</style></head><body><div class="bg"></div><div class="wrap"><div class="card"><div class="brand"><span class="logo"></span><span class="kicker">GOOGLECHROME · OPEN SOURCE SKILL</span></div><h1>Modern Web<br><em>Guidance</em></h1><p class="sub">给 AI 编程代理注入 284 项现代 Web 特性与 212 个真实开发用例，让 Claude Code、Codex、Copilot 不再写出停留在 2019 年的前端代码。</p><div class="cmd"><b>$</b> npx modern-web-guidance@latest install</div><div class="tiles"><div class="tile"><strong>284</strong><span>现代 Web 特性</span></div><div class="tile"><strong>+35–43pp</strong><span>评测通过率提升</span></div><div class="tile"><strong>48h</strong><span>登顶 GitHub 趋势榜</span></div></div></div></div></body></html>`;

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
    name: '现代 Web 开发指南',
    description:
      'Modern Web Guidance / AI 编程代理现代 Web 规范类条目模板：项目概览、安装步骤、工作流程、原则、对比、评测、验收清单、提示词与完整笔记。',
    tags: ['Modern Web Guidance', 'AI 编程', '现代 Web', '前端资源'],
    version: '1.0',
    visibility: 'public',
    aiPrompt: TEMPLATE_AI_PROMPT,
    enabled: true,
    sortOrder: 50,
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
  let child = await Collection.findOne({ where: { parentId: Number(parent.id), name: '现代 Web 开发' }, raw: true });
  if (!child) {
    const created = await collectionService.create({
      ...ctx,
      input: {
        name: '现代 Web 开发',
        parentId: Number(parent.id),
        description: '现代 Web 平台特性、AI 编程技能包与前端工程规范',
        docMd: COLLECTION_DOC,
        sortOrder: 30
      }
    });
    child = { id: created.id };
    logStdout(`✅ 已创建子集合：现代 Web 开发（id=${created.id}）`);
  } else {
    await collectionService.update({
      ...ctx,
      id: child.id,
      input: {
        description: '现代 Web 平台特性、AI 编程技能包与前端工程规范',
        docMd: COLLECTION_DOC
      }
    });
    logStdout(`♻️  子集合已更新：现代 Web 开发（id=${child.id}）`);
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
    'compare-block': compareOther,
    'scorecard-block': scorecardOther,
    'steps-block': stepsOther,
    'prompt-block': promptOther,
    'checklist-block': checklistOther,
    'faq-block': faqOther,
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
  // cover / media-html 用替换语义：内容变化先删旧行，避免旧文件残留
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

/**
 * 确保媒体截图为最新集合（media-image）：sha 集合一致则跳过；否则清空旧图后按顺序上传
 * @param {number} actorId 操作者
 * @param {string} publicId 条目对外标识
 * @returns {Promise<void>}
 */
async function ensureImages(actorId, publicId) {
  const row = await itemDao.findByPublicId(publicId);
  if (!row) throw new Error(`条目行不存在：${publicId}`);
  const existing = (await fileDao.findByItemId(row.id)).filter(f => f.role === 'media-image');
  const incoming = SCREENSHOTS.map(shot => {
    const buffer = readShot(shot);
    return { shot, buffer, sha: crypto.createHash('sha256').update(buffer).digest('hex') };
  });
  const same =
    existing.length === incoming.length && incoming.every((item, i) => existing[i] && existing[i].sha256 === item.sha);
  if (same) {
    logStdout('♻️  media-image 截图已是最新');
    return;
  }
  let remaining = existing.length;
  while (remaining > 0) {
    await fileService.removeFile({
      viewerId: actorId,
      roles: ['superadmin'],
      permissions: {},
      publicId,
      role: 'media-image',
      index: 0
    });
    remaining -= 1;
  }
  for (const item of incoming) {
    const view = await fileService.upload({
      item: row,
      role: 'media-image',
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
    content: HTML_DEMO,
    filename: 'modern-web-guidance-速览.html'
  });
  await ensureFile(actorId, item.publicId, {
    role: 'cover',
    content: COVER_HTML,
    filename: 'cover-modern-web-guidance.html',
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

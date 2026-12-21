/**
 * 一次性内容种子：AI 项目规划 —— 开工前要准备什么
 *
 * 来源视频：抖音 @大华-AI新媒体《想要AI做项目做得好，地基打好少不了！》（2026-11-17）
 *   https://www.douyin.com/jingxuan?modal_id=7709068882648124682
 *
 * 落库内容（幂等，可重复执行）：
 *   1. 模板 `ai-project-plan`「AI 项目规划」（13 个积木，含 code-block 放 10 个文件模板）；
 *   2. 集合「AI 编程 / 项目规划」；
 *   3. 条目「AI 项目规划：开工前先打好地基（10 个文件 + 三步实施）」，visibility=admin_only（进入审核）；
 *   4. 5 张视频关键帧截图 + 自包含 HTML 交互速览（10 个文件 / 60→90 / 三步实施 / 截图）+ 封面。
 *
 * 用法：node --env-file=.env scripts/vault/seed-ai-project-plan.mjs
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
import { SOURCE_URL, SHOTS, PROJECT_FILES, buildHtmlDemo, COVER_HTML } from './ai-project-plan-demo.mjs';

const TEMPLATE_CODE = 'ai-project-plan';
const TEMPLATE_BLOCKS = [
  'content-head',
  'media-block',
  'gallery-block',
  'file-block',
  'workflow-block',
  'principles-block',
  'compare-block',
  'steps-block',
  'code-block',
  'prompt-block',
  'checklist-block',
  'faq-block',
  'markdown-block',
  'links-block'
];

const ITEM_TITLE = 'AI 项目规划：开工前先打好地基（10 个文件 + 三步实施）';
const ITEM_SUMMARY =
  '用 AI 做项目，第一版 60 分很快；要从 60 分稳稳优化到 90 分，靠的是开工前把地基打好：根目录 + docs/ 共 10 个文件（AGENTS.md、项目索引、项目记忆、README、.gitignore、PRD、UI设计、模块地图、里程碑、错误台账），再把项目实施拆成明确需求、写功能、审计 Bug 三步。';
const ITEM_TAGS = ['AI 编程', '项目规划', '项目架构', 'Vibe Coding', 'AGENTS.md', 'Codex'];

const TEMPLATE_AI_PROMPT = `用于生成「AI 项目规划 / 开工前准备」类条目。要求：
1) 先讲为什么：首版 60 分很快，但优化到 90 分需要目录、文档与规则做地基，否则越改越难用；
2) 写清开工目录：根目录 5 个文件（AGENTS.md / 项目索引 / 项目记忆 / README / .gitignore）与 docs/ 5 个文档（PRD / UI设计 / 模块地图 / 里程碑 / 错误台账）各自职责；
3) workflow-block 写端到端流程，principles-block 写地基原则，compare-block 对比有无地基，steps-block 写开工准备步骤；
4) code-block 给出可直接改写的 10 个文件模板；prompt-block 给可复制提示词；checklist-block 给开工前与交付检查项；
5) markdown-block 存完整笔记与速查表，links-block 标来源；不编造未在视频出现的文件名与数据。`;

const COLLECTION_DOC = `# 项目规划

收集用 AI 做项目前的规划方法、目录结构与协作规则：先打好地基，再让 AI 生成与迭代。

## 当前条目

- **AI 项目规划：开工前先打好地基（10 个文件 + 三步实施）**：根目录 5 个文件 + docs/ 5 个文档、60→90 分优化逻辑、明确需求 → 写功能 → 审计 Bug 三步实施（来源：@大华-AI新媒体）。

## 怎么用

1. 先看「常见写法对比」理解为什么不能直接让 AI 生成；
2. 按「10 个文件模板」建立项目地基（可直接复制改写）；
3. 按「三步实施」推进：先写需求与验收，再一处一处写功能并测试，最后整项目审计；
4. 把反复交代的规则与踩过的坑写进 AGENTS.md / 项目记忆.md / 错误台账.md。`;

/* ── 积木内容 ─────────────────────────────────────────────────────────── */

const workflowOther = {
  title: '从需求到 90 分：AI 项目 5 步',
  subtitle: '先搭地基与需求，再分步实现、每步测试，最后整项目审计',
  stages: [
    {
      no: '01',
      name: '写业务文档',
      tool: '人 + AI 分析',
      description:
        '自己先写业务文档，包含需求与改动点；再让 AI 帮你分析需求、从产品视角判断，最后写成具体可执行的文档。先讲清楚给谁用、做什么、做到什么算达标。',
      output: '需求 + 改动点 + 执行文档',
      hint: '自己先写，不要让 AI 凭空猜需求'
    },
    {
      no: '02',
      name: '搭好开工目录',
      tool: '项目初始化',
      description:
        '根目录建 AGENTS.md / 项目索引.md / 项目记忆.md / README.md / .gitignore，docs/ 建 PRD.md / UI设计.md / 模块地图.md / 里程碑.md / 错误台账.md；把规则与入口写清楚。',
      output: '10 个开工文件',
      hint: '地基先于生成：目录和规则是 AI 的地图'
    },
    {
      no: '03',
      name: '明确需求与验收',
      tool: 'docs/PRD.md',
      description:
        '在 PRD 里记录第一版的目标、功能与验收条件；把 UI 设计、模块地图、里程碑补齐，让 AI 知道去哪找、改一块会影响哪儿。',
      output: '可验收的 PRD 与模块地图',
      hint: '模块地图写清模块职责、代码入口与被谁依赖'
    },
    {
      no: '04',
      name: '写功能：写好一个测一个',
      tool: 'AI 编程代理',
      description:
        '按需求一处一处实现；每次只改一个模块，改前查模块地图确认关联功能，改后运行测试；反复交代的规则随手写进项目记忆.md。',
      output: '可运行的首版（60 分）',
      hint: '一次只改一个模块，当前功能与关联功能都要回归'
    },
    {
      no: '05',
      name: '审计 Bug：从头到尾跑一遍',
      tool: '真实浏览器 / 代码审查',
      description:
        '让 AI 把整个项目从头到尾跑一遍：真实浏览器测试 + 独立审查找问题，修完后全部回归；把新踩的坑写进错误台账.md，把新规则补进 AGENTS.md。',
      output: '优化到 90 分、可交付的项目',
      hint: '完成前必须收集验证证据（测试结果 / 浏览器截图 / 复现步骤）'
    }
  ],
  note: '视频用 60 分 → 90 分说明：首版生成很快，但如果没有地基，修改后当前功能和关联功能会一起出问题，越改越难用。'
};

const principlesOther = {
  title: 'AI 项目地基的 5 条原则',
  subtitle: '地基先于生成 · 索引与地图 · 需求写验收 · 规则落盘 · 一处一测',
  principles: [
    {
      no: '01',
      title: '地基先于生成',
      rule: '开工前先把目录结构、协作规则与文档骨架搭好，再让 AI 写代码；不要先让 AI 生成一坨再靠聊天记录维护。',
      why: '首版 60 分很快就能生成，但要从 60 分优化到 90 分，需要稳定的入口与规则；地基没打好，越改越难用。',
      example: '先建好 10 个开工文件，再让 AI 按 PRD 写第一个模块。',
      antiPattern: '直接说「帮我做个系统」，所有约定散落在聊天记录里。'
    },
    {
      no: '02',
      title: '项目索引是唯一入口',
      rule: '按任务类型列出「先读什么、再读什么、改哪个入口」，让 AI 只沿这条路径读取相关文件，不一次读完全部文件。',
      why: '项目变大后，一次读完所有文件既慢又容易抓不住重点；索引把任务直接映射到入口。',
      example: '改页面：先读 UI设计.md → 再读 模块地图.md → 改 src/pages/**。',
      antiPattern: '让 AI 每次从根目录把所有文件重新扫一遍。'
    },
    {
      no: '03',
      title: '模块地图写清影响范围',
      rule: '模块地图记录模块职责、代码入口、依赖与被谁依赖；改一块前先看谁依赖它，以及会影响哪些功能。',
      why: 'AI 修改时最容易「改好当前功能、改坏关联功能」；先查依赖再改，才能把回归范围控制住。',
      example: '改订单状态前先查模块地图：支付、通知、导出报表都依赖订单。',
      antiPattern: '不查依赖直接改模型字段，结果关联功能全部报错。'
    },
    {
      no: '04',
      title: '需求文档写清验收条件',
      rule: 'PRD 写清第一版的目标、功能与验收条件；先讲清楚给谁用、做什么、做到什么算达标。',
      why: '「做到什么样子算达标」不写清楚，AI 只能猜，最后做出来的功能很难验收。',
      example: '功能清单 + 每条功能的验收 checkbox + 明确非目标。',
      antiPattern: '只有一句「做一个好用的待办系统」。'
    },
    {
      no: '05',
      title: '规则与踩坑必须落盘',
      rule: '反复交代的事写进 AGENTS.md / 项目记忆.md，踩过的坑写进 docs/错误台账.md；每次修复都补齐规则与测试。',
      why: '聊天会被清空、上下文会丢失；只有写进文件，AI 下次开工才能看到并遵守。',
      example: '每次报错修复后，在错误台账记录现象、根因、修复与防复发措施。',
      antiPattern: '只在对话里说一遍「以后不要这样」，下次 AI 又犯同一个错。'
    }
  ],
  note: '一句话：让 AI 写代码之前，先把「去哪找、怎么协作、改哪会影响谁、做到什么算达标」写进文件。'
};

const compareOther = {
  columns: [
    { title: '常见做法', note: '直接让 AI 生成' },
    { title: '视频做法', note: '先搭地基再开工' }
  ],
  rows: [
    {
      label: '目录与规则',
      cell1: '没有文档与协作规则，约定散落在聊天记录里',
      cell2: '10 个开工文件：AGENTS.md、项目索引、项目记忆、README、.gitignore 与 docs/ 5 个文档'
    },
    {
      label: '需求与验收',
      cell1: '需求口头描述，做完才发现不是想要的',
      cell2: 'PRD 写清目标、功能与验收条件，先明确给谁用、做到什么算达标'
    },
    {
      label: '修改影响范围',
      cell1: '改一处不知道影响了谁，当前功能与关联功能一起炸',
      cell2: '先查模块地图的模块职责、代码入口与被谁依赖，再按索引找入口'
    },
    {
      label: '60 → 90 优化',
      cell1: '越改越难用，最后只能推倒重来',
      cell2: '一次改一个模块，改后当前功能与关联功能回归；新规则写进 AGENTS.md，踩坑写进错误台账'
    },
    {
      label: '交接与续做',
      cell1: '换个会话就得从头讲一遍背景',
      cell2: '项目索引 + 项目记忆 + 里程碑让 AI 知道从哪儿接着做'
    }
  ],
  summary: '直接让 AI 生成可以很快拿到 60 分首版；但要稳定优化到 90 分，必须先把目录、规则、需求与模块地图打好地基。'
};

const stepsOther = {
  steps: [
    {
      title: '创建根目录 5 个文件',
      description:
        '在项目根目录创建 AGENTS.md（开工说明）、项目索引.md（去哪儿找）、项目记忆.md（从哪儿接着做）、README.md（怎么跑起来）、.gitignore（哪些文件跳过）。',
      command: 'mkdir -p docs\n# 根目录创建：AGENTS.md / 项目索引.md / 项目记忆.md / README.md / .gitignore',
      note: '可以直接复制「代码片段」积木里的模板'
    },
    {
      title: '在 AGENTS.md 写清协作规则',
      description: '把开工前必读、协作规则、禁止事项写清楚：每次只改一个模块、改前查模块地图、完成前提供验证证据。',
      command: '',
      note: '反复交代的事情统一收进这里'
    },
    {
      title: '创建 docs/ 5 个文档',
      description:
        '在 docs/ 创建 PRD.md（需求文档）、UI设计.md（页面设计）、模块地图.md（改一块会影响哪儿）、里程碑.md（每一阶段做到哪儿）、错误台账.md（出过什么错怎么修的）。',
      command: 'mkdir -p docs\n# docs/ 创建：PRD.md / UI设计.md / 模块地图.md / 里程碑.md / 错误台账.md',
      note: '需求、设计和模块分工都在这里找'
    },
    {
      title: '写 PRD 与模块地图',
      description: 'PRD 写清第一版目标、功能与验收条件；模块地图写清每个模块的职责、代码入口、依赖与被谁依赖。',
      command: '',
      note: '先讲清楚给谁用、做什么、做到什么算达标'
    },
    {
      title: '登记里程碑与项目记忆',
      description: '里程碑列出每一阶段做到哪儿；项目记忆记录当前进度、已定规则与下一步，让新会话也能接着做。',
      command: '',
      note: '每次开新会话先读 项目索引.md → 项目记忆.md'
    },
    {
      title: '按三步实施推进',
      description:
        '明确需求（业务文档 / PRD）→ 写功能（一次一个模块，写好一个测一个）→ 审计 Bug（整项目从头到尾跑一遍并修好）。',
      command: '',
      note: '每一步都把新规则与新坑写回文档'
    }
  ]
};

const codeOther = {
  files: PROJECT_FILES.map(f => ({
    name: f.path,
    language: /gitignore/i.test(f.path) ? 'text' : 'markdown',
    code: f.template,
    note: `${f.role}：${f.desc}`
  }))
};

const promptOther = {
  items: [
    {
      title: '初始化项目地基（10 个文件）',
      prompt:
        '请帮我初始化这个项目的地基，在根目录创建 AGENTS.md、项目索引.md、项目记忆.md、README.md、.gitignore，在 docs/ 创建 PRD.md、UI设计.md、模块地图.md、里程碑.md、错误台账.md 共 10 个文件。项目是：{项目一句话描述}；技术栈：{技术栈}；目标用户：{给谁用}。每个文件先写清职责与骨架（不要编造不存在的模块），并告诉我接下来应该先填哪几个文件。',
      hint: '新项目开工第一步：先让 AI 生成目录与文件骨架'
    },
    {
      title: '写 AGENTS.md 协作规则',
      prompt:
        '请根据这个项目的实际情况，帮我完善 AGENTS.md：1) 项目一句话说明；2) 开工前必读哪些文件；3) 协作规则（每次只改一个模块、改前先查模块地图、改后跑当前功能与关联功能测试、完成前提供验证证据）；4) 把「{反复交代的事}」写进规则；5) 禁止事项（不改构建产物、不提交密钥、不凭空加功能）。语言简洁，规则可执行。',
      hint: '把反复交代给 AI 的话固化进 AGENTS.md'
    },
    {
      title: '把需求写成 PRD',
      prompt:
        '请把下面的需求整理成 docs/PRD.md：1) 背景与目标（给谁用、解决什么问题）；2) 第一版范围（做什么 / 明确不做什么）；3) 功能清单（功能 / 说明 / 优先级）；4) 每项功能的验收条件（可勾选）；5) 非功能要求（性能、权限、兼容性）。需求：{需求描述}。不要补充我没有提到的功能，不确定的地方标注「待确认」。',
      hint: '先写清做到什么算达标，再开始写代码'
    },
    {
      title: '生成 docs/模块地图.md',
      prompt:
        '请根据当前项目结构生成 docs/模块地图.md，表格包含：模块、职责、代码入口、依赖、被谁依赖。再补充「修改前检查」：本次修改落在哪个模块？哪些模块依赖它？需要同步更新哪些测试与文档？只描述实际存在的目录与文件，不存在的模块不要编造。',
      hint: '改代码前先看模块地图，确认影响范围'
    },
    {
      title: '按 PRD 写功能并测试',
      prompt:
        '请按 docs/PRD.md 实现下一个功能：先读 项目索引.md → docs/模块地图.md → docs/PRD.md 找到本次改动点与关联模块。要求：1) 每次只改一个模块；2) 改前列出可能影响的关联功能；3) 写好一个就测试一个，给出测试结果；4) 改完更新 项目记忆.md 与 里程碑.md；5) 遇到新问题写进 docs/错误台账.md。',
      hint: '写好一个测一个，不要一口气写完全部再调'
    },
    {
      title: '全项目审计 Bug',
      prompt:
        '请把整个项目从头到尾跑一遍，做一次完整审计：1) 按 PRD 的验收条件逐条检查；2) 真实浏览器走通关键流程（开始 → 核心操作 → 异常 / 空态 → 结束）；3) 检查当前功能与关联功能是否回归；4) 按「必须改 / 建议改 / 可保留」列出 Bug 与修复方案；5) 全部修好后再跑一遍测试，并把新踩的坑写进 docs/错误台账.md。先给审计清单，不要直接改代码。',
      hint: '第三步：让 AI 从头到尾跑一遍并全部修好'
    }
  ]
};

const checklistOther = {
  title: 'AI 项目开工与交付检查清单',
  groups: [
    {
      title: '开工前 · 地基',
      items:
        '[ ] 根目录已有 AGENTS.md / 项目索引.md / 项目记忆.md / README.md / .gitignore\n[ ] docs/ 已有 PRD.md / UI设计.md / 模块地图.md / 里程碑.md / 错误台账.md\n[ ] AGENTS.md 写清开工前必读、协作规则与禁止事项\n[ ] 项目索引.md 按任务列出先读 / 再读 / 代码入口\n[ ] 模块地图.md 写清模块职责、代码入口、依赖与被谁依赖'
    },
    {
      title: '每次修改前',
      items:
        '[ ] 能按 项目索引.md 找到本次任务入口，不一次读完全部文件\n[ ] 已查 模块地图.md，列出受影响的关联模块\n[ ] 需求或验收条件明确（PRD 里有对应条目）\n[ ] 本次只改一个模块，改动计划先说明'
    },
    {
      title: '每次修改后',
      items:
        '[ ] 写好一个就测试一个，提供测试结果 / 浏览器验证证据\n[ ] 当前功能与关联功能都回归通过\n[ ] 更新 项目记忆.md 进度与规则\n[ ] 新踩的坑写进 docs/错误台账.md'
    },
    {
      title: '60 → 90 分优化',
      items:
        '[ ] 按 PRD 验收条件逐条核对\n[ ] 真实浏览器从头到尾跑通完整流程\n[ ] 全部 Bug 修好后再回归一遍\n[ ] 里程碑.md 勾选完成项，准备下一阶段'
    }
  ]
};

const faqOther = {
  items: [
    {
      question: '这 10 个文件必须全部建吗？小项目也要吗？',
      answer:
        '视频建议开工前就把这套目录立起来：根目录 5 个（AGENTS.md / 项目索引 / 项目记忆 / README / .gitignore）+ docs/ 5 个（PRD / UI设计 / 模块地图 / 里程碑 / 错误台账）。小项目可以先简写每个文件，但目录和职责要在；否则从 60 分优化到 90 分时，AI 一样会找不到入口、改坏关联功能。'
    },
    {
      question: 'AGENTS.md、项目索引.md、模块地图.md 有什么区别？',
      answer:
        '- **AGENTS.md**：开工说明 —— AI 接任务前先知道的协作规则、必读顺序与禁止事项；\n- **项目索引.md**：去哪儿找 —— 按任务类型给出「先读 / 再读 / 代码入口」的路径；\n- **docs/模块地图.md**：改一块会影响哪儿 —— 模块职责、代码入口、依赖与被谁依赖。'
    },
    {
      question: '为什么首版 60 分很快，优化到 90 分却很难？',
      answer:
        '首版只要「需求 → 生成 → 可运行」；但优化要不断修改，每次修改都可能影响当前功能与关联功能。没有目录、模块地图与测试，AI 不知道改了会影响谁，就会越改越乱；有了地基，才能改一处、回归一处。'
    },
    {
      question: '项目记忆.md 和错误台账.md 分别记什么？',
      answer:
        '- **项目记忆.md**：反复交代的事情、已定规则、当前进度与下一步，让新会话也能接着做；\n- **docs/错误台账.md**：出过什么错、现象、根因、怎么修的、如何防复发，避免 AI 反复踩同一个坑。'
    },
    {
      question: '有了这些文档就可以不做测试吗？',
      answer:
        '不行。视频的三步实施第三步就是「审计 Bug」：写好一个测一个、让 AI 把整个项目从头到尾跑一遍、用真实浏览器测试；文档的作用是让测试与修改有明确范围，而不是替代测试。'
    }
  ]
};

const markdownDocs = [
  {
    title: '完整笔记：AI 开工前要准备什么',
    content: `> 来源视频：抖音 @大华-AI新媒体《想要AI做项目做得好，地基打好少不了！》· 2026-11-17
> 视频时长：约 1 分 32 秒 · 标签：#AI #项目架构 #vibecoding大赏 #codex #企业
> 原视频：<${SOURCE_URL}>
> 说明：10 个文件名称与职责来自视频画面；模板为按职责整理的可改写示例。

## 一句话总结

用 AI 做项目，第一版 60 分很快就能生成；但要把它优化到 90 分，必须先打好地基：**根目录 + docs/ 共 10 个开工文件 + 清晰规则 + 三步实施（明确需求 → 写功能 → 审计 Bug）**。

## 视频章节

| 时间 | 章节 | 内容 |
| --- | --- | --- |
| 00:00 | 引言 | AI 开工前要准备什么；根目录与 docs/；首版 60 分 → 优化目标 90 分 |
| 00:26 | 项目框架搭建 | 开工目录 10 个文件、AGENTS.md、项目索引、项目记忆、PRD、模块地图等 |
| 01:03 | 项目实施步骤 | 业务文档 → 写功能（写好一个测一个）→ 审计 Bug（整项目从头到尾跑一遍） |

## 开工目录：10 个文件

\`\`\`text
项目名/
├── AGENTS.md          ① 开工说明
├── 项目索引.md        ② 去哪儿找
├── 项目记忆.md        ③ 从哪儿接着做
├── README.md          ④ 怎么把项目跑起来
├── .gitignore         ⑤ 哪些文件要跳过
└── docs/              项目文档
    ├── PRD.md         ⑥ 需求文档
    ├── UI设计.md      ⑦ 页面设计
    ├── 模块地图.md    ⑧ 改一块会影响哪儿
    ├── 里程碑.md      ⑨ 每一阶段做到哪儿
    └── 错误台账.md    ⑩ 出过什么错，怎么修的
\`\`\`

### 各文件职责

1. **AGENTS.md（开工说明）**：AI 接任务前，先知道协作规则；反复跟 AI 讲的事情都写进这里。
2. **项目索引.md（去哪儿找）**：按任务定位入口文件；例如「查依赖：项目索引.md → 模块地图.md，只沿这一条路径读取」。
3. **项目记忆.md（从哪儿接着做）**：记录已定规则、当前进度与下一步；反复交代的事写进这里。
4. **README.md（怎么把项目跑起来）**：环境要求、安装、启动与测试命令。
5. **.gitignore（哪些文件要跳过）**：依赖、构建产物、密钥、本地数据不入库。
6. **docs/PRD.md（需求文档）**：记录第一版的目标、功能和验收条件；先讲清楚给谁用、做什么、做到什么算达标。
7. **docs/UI设计.md（页面设计）**：页面布局、视觉规范与组件状态。
8. **docs/模块地图.md（改一块会影响哪儿）**：写清模块职责、代码入口、依赖与被谁依赖；改前先看谁依赖它，AI 就能快速找到要改的地方。
9. **docs/里程碑.md（每一阶段做到哪儿）**：阶段目标与完成标准。
10. **docs/错误台账.md（出过什么错，怎么修的）**：现象、根因、修复与防复发措施。

## 为什么要有地基：60 分 → 90 分

- **首版 60 分**：需求 → 生成 → 可运行，第一版出来非常快；
- **优化目标 90 分**：需要反复修改；修改后要运行测试，检查「当前功能」与「关联功能」；
- **没有地基**：不知道这次修改会影响谁，关联功能容易被打坏，越改越觉得不好用；
- **打好地基**：按项目索引找入口、按模块地图看影响范围、按 PRD 验收、把新规则与新坑写回文档。

## 项目实施三步

### 01 明确需求
- 自己先写业务文档，包含需求与改动点；
- 让 AI 分析需求、从产品视角判断；
- 写成具体可执行的执行文档，并写清验收条件（给谁用、做什么、做到什么算达标）。

### 02 写功能
- 按需求一处一处实现；
- 写好一个就测试一个；
- 每次只改一个模块，改前查模块地图，改后当前功能与关联功能回归。

### 03 审计 Bug
- 让 AI 把整个项目从头到尾跑一遍；
- 真实浏览器测试 + 独立审查 + 自动修 Bug；
- 全部修好后再回归一遍，并把新踩的坑写进错误台账。

## 视频后半段示例：「superpower+gstack 编程」工作流

1. **业务文档整理**
   - 自己编写业务文档，包含需求、改动点
   - 使用 \`/brainstorming\` 根据当前和文档对需求进行分析，分析之后生成业务文档
   - 使用 \`/office-hours\` 对业务文档和需求在产品视角进行判断
   - 通过 \`/writing-plans\` 编写具体详细的业务执行文档
   - （可选）\`/autoplan\` CEO → 设计 → 工程自动审查流水线
2. **代码实现**
   - \`/test-driven-development\` 测试驱动开发，强制 TDD，会生成单元测试
   - \`/subagent-driven-development\` 每个任务派独立子代理 + 两阶段审查
3. **bug 排查**
   - \`/systematic-debugging\`
   - \`/browse\` 真实 Chromium 浏览器，约 100ms 响应
   - \`/requesting-code-review\` 独立 reviewer 通道，作者审查者分离
   - \`/review\` 找 CI 通过但生产爆炸的 Bug
   - \`/codex\` OpenAI Codex 独立审查
   - \`/verification-before-completion\` 声明完成前必须收集证据
   - \`/qa\` 真实浏览器测试 + 自动修 Bug
   - \`/plan-design-review\` AI Slop 检测 + 交互状态覆盖

> 以上命令是视频作者示例工作流中的技能 / 命令名，按你的工具链替换即可。

## 参考

- 原视频：<${SOURCE_URL}>`
  },
  {
    title: '速查：10 个文件怎么填 & 开工提示词',
    content: `## 10 个文件速查

| 文件 | 回答的问题 | 关键内容 |
| --- | --- | --- |
| AGENTS.md | 怎么协作 | 开工前必读、协作规则、禁止事项 |
| 项目索引.md | 去哪儿找 | 任务 → 先读 / 再读 / 代码入口 |
| 项目记忆.md | 从哪儿接着做 | 已定规则、当前进度、下一步 |
| README.md | 怎么跑起来 | 环境、安装、启动、测试 |
| .gitignore | 哪些不提交 | 依赖、构建产物、密钥、本地数据 |
| docs/PRD.md | 做成什么样 | 目标、功能、验收条件、非目标 |
| docs/UI设计.md | 页面怎么设计 | 页面清单、设计令牌、组件状态 |
| docs/模块地图.md | 改一块影响谁 | 模块职责、代码入口、依赖、被谁依赖 |
| docs/里程碑.md | 每一阶段到哪儿 | 阶段目标、任务、完成标准 |
| docs/错误台账.md | 出过错怎么修 | 现象、根因、修复、防复发 |

## 开工提示词（可直接复制）

### 1. 初始化项目地基
\`\`\`text
请帮我初始化这个项目的地基，在根目录创建 AGENTS.md、项目索引.md、项目记忆.md、README.md、.gitignore，在 docs/ 创建 PRD.md、UI设计.md、模块地图.md、里程碑.md、错误台账.md 共 10 个文件。项目是：{项目描述}；技术栈：{技术栈}；目标用户：{给谁用}。每个文件先写清职责与骨架，不要编造不存在的模块。
\`\`\`

### 2. 完善 AGENTS.md
\`\`\`text
请完善 AGENTS.md：写明项目一句话、开工前必读文件、协作规则（一次只改一个模块、改前查模块地图、改后回归当前与关联功能、完成前提供验证证据）、反复交代的规则 {规则} 以及禁止事项。
\`\`\`

### 3. 写 PRD
\`\`\`text
请把以下需求写成 docs/PRD.md：背景与目标、第一版范围（做什么 / 不做什么）、功能清单、每项功能的验收条件、非功能要求。不确定的地方标注「待确认」。需求：{需求描述}
\`\`\`

## 三步实施速查

1. **明确需求**：自己写业务文档（需求 + 改动点）→ AI 分析 → 产品视角判断 → 写执行文档与验收
2. **写功能**：一次一个模块，写好一个测一个；改前查模块地图，改后回归当前与关联功能
3. **审计 Bug**：整项目从头到尾跑一遍（真实浏览器 + 独立审查 + 自动修 Bug），全部修好再回归，新坑写进错误台账`
  }
];

const linksOther = {
  links: [
    {
      title: '原视频：想要AI做项目做得好，地基打好少不了！（@大华-AI新媒体）',
      url: SOURCE_URL,
      description: '2026-11-17 · 约 1 分 32 秒 · 本条目来源视频',
      tag: '来源视频'
    }
  ]
};

const blockMap = {
  'content-head': {},
  'media-block': {},
  'file-block': {},
  'workflow-block': workflowOther,
  'principles-block': principlesOther,
  'compare-block': compareOther,
  'steps-block': stepsOther,
  'code-block': codeOther,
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
    category: 'AI 编程',
    name: 'AI 项目规划',
    description:
      'AI 项目规划 / 开工前准备模板：端到端流程、地基原则、有无地基对比、开工步骤、10 个文件模板（代码片段）、提示词、验收清单、FAQ、完整笔记与来源。',
    tags: ['AI 编程', '项目规划', '项目架构', 'AGENTS.md'],
    version: '1.0',
    visibility: 'public',
    aiPrompt: TEMPLATE_AI_PROMPT,
    enabled: true,
    sortOrder: 80,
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
  let parent = await Collection.findOne({ where: { parentId: null, name: 'AI 编程' }, raw: true });
  if (!parent) {
    const created = await collectionService.create({
      ...ctx,
      input: { name: 'AI 编程', description: 'AI 编程方法与工程实践合集', sortOrder: 40 }
    });
    parent = { id: created.id };
    logStdout(`✅ 已创建父集合：AI 编程（id=${created.id}）`);
  }
  let child = await Collection.findOne({ where: { parentId: Number(parent.id), name: '项目规划' }, raw: true });
  if (!child) {
    const created = await collectionService.create({
      ...ctx,
      input: {
        name: '项目规划',
        parentId: Number(parent.id),
        description: '用 AI 做项目前的规划方法、目录结构与协作规则',
        docMd: COLLECTION_DOC,
        sortOrder: 10
      }
    });
    child = { id: created.id };
    logStdout(`✅ 已创建子集合：项目规划（id=${created.id}）`);
  } else {
    await collectionService.update({
      ...ctx,
      id: child.id,
      input: {
        description: '用 AI 做项目前的规划方法、目录结构与协作规则',
        docMd: COLLECTION_DOC
      }
    });
    logStdout(`♻️  子集合已更新：项目规划（id=${child.id}）`);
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
    filename: 'AI项目规划-开工前准备速览.html'
  });
  await ensureFile(actorId, item.publicId, {
    role: 'cover',
    content: COVER_HTML,
    filename: 'cover-ai-project-plan.html',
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

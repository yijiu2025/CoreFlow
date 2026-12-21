/**
 * 「AI 项目规划：开工前要准备什么」条目的数据、截图资源、HTML 交互速览与封面
 *
 * 来源视频：抖音 @大华-AI新媒体《想要AI做项目做得好，地基打好少不了！》（2026-11-17）
 *   https://www.douyin.com/jingxuan?modal_id=7709068882648124682
 *
 * 10 个开工文件（根目录 5 个 + docs/ 5 个）来自视频画面；模板为按视频职责整理的可直接使用示例。
 * 截图位于 `scripts/vault/assets/ai-project-plan/`（关键帧，已合成 1200×900 横版）。
 *
 * @author yijiu2025
 * @since 2026-12-22
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildScreenshotCover } from './cover-builder.mjs';

const ASSET_DIR = fileURLToPath(new URL('./assets/ai-project-plan/', import.meta.url));
const SOURCE_URL = 'https://www.douyin.com/jingxuan?modal_id=7709068882648124682';
const VIDEO_NOTE = '来源：抖音 @大华-AI新媒体 · 2026-11-17 · 视频 01:32';

const SCREENSHOTS = [
  {
    file: 'plan-tree.jpg',
    uploadName: 'ai-project-plan-tree.jpg',
    name: '开工目录 · 10 个文件',
    detail:
      '根目录 5 个文件（AGENTS.md / 项目索引 / 项目记忆 / README / .gitignore）+ docs/ 5 个文档（PRD / UI设计 / 模块地图 / 里程碑 / 错误台账）。'
  },
  {
    file: 'plan-60-90.jpg',
    uploadName: 'ai-project-plan-60-90.jpg',
    name: '60 分首版 → 90 分优化目标',
    detail: '首版 60 分很快能生成；要从 60 分优化到 90 分，修改后要跑测试：当前功能与关联功能都要能回归。'
  },
  {
    file: 'plan-agents.jpg',
    uploadName: 'ai-project-plan-agents.jpg',
    name: 'AGENTS.md · 开工说明',
    detail: 'AI 接任务前先知道协作规则：把反复交代的事和已定规则都写在 AGENTS.md。'
  },
  {
    file: 'plan-prd.jpg',
    uploadName: 'ai-project-plan-prd.jpg',
    name: 'docs/PRD.md · 需求文档',
    detail: '记录第一版的目标、功能和验收条件，先讲清楚「做到什么算达标」。'
  },
  {
    file: 'plan-workflow.jpg',
    uploadName: 'ai-project-plan-workflow.jpg',
    name: '示例工作流：superpower+gstack 编程',
    detail: '视频后半段展示的业务文档整理 → 代码实现 → bug 排查工作流（含 TDD、独立审查、真实浏览器 QA 等）。'
  }
];

const SHOTS = SCREENSHOTS.map(shot => ({
  ...shot,
  buffer: fs.readFileSync(path.join(ASSET_DIR, shot.file))
}));

/** 10 个开工文件（路径 / 职责 / 说明 / 可直接改写的模板） */
const PROJECT_FILES = [
  {
    path: 'AGENTS.md',
    role: '开工说明',
    tag: '根目录',
    desc: 'AI 接任务前，先知道协作规则。把反复交代的事、已定规则、禁止事项写在这里。',
    template: `# AGENTS.md

## 项目一句话
用一句话说明这个项目是什么、给谁用。

## 开工前必读
1. 项目索引.md —— 按任务找到入口文件
2. 项目记忆.md —— 当前进度与已定规则
3. docs/模块地图.md —— 这次修改会影响哪些模块

## 协作规则
- 每次只改一个模块；写入前先说明改动计划
- 改动前先查 模块地图.md，列出受影响的关联功能
- 新规则 / 反复交代的事，随手写进 项目记忆.md
- 完成前必须提供验证证据（测试结果 / 浏览器截图 / 复现步骤）

## 禁止事项
- 不直接改生成目录 / 构建产物
- 不提交 .env、密钥、本地数据
- 不在未读需求文档前凭空新增功能`
  },
  {
    path: '项目索引.md',
    role: '去哪儿找',
    tag: '根目录',
    desc: '按任务列出「先读什么、再读什么、改哪个入口」，让 AI 只沿一条路径读取，不一次读完所有文件。',
    template: `# 项目索引

| 任务类型 | 先读 | 再读 | 代码入口 |
| --- | --- | --- | --- |
| 改需求 / 加功能 | docs/PRD.md | docs/模块地图.md | 对应模块目录 |
| 改页面 / 样式 | docs/UI设计.md | docs/模块地图.md | src/pages/** |
| 改数据结构 | docs/模块地图.md | docs/PRD.md | src/models/** |
| 修 Bug | docs/错误台账.md | docs/模块地图.md | 出错模块入口 |
| 发版 / 验收 | docs/里程碑.md | docs/PRD.md | 测试与脚本目录 |`
  },
  {
    path: '项目记忆.md',
    role: '从哪儿接着做',
    tag: '根目录',
    desc: '记录反复跟 AI 讲过的事、已经定下来的规则、当前做到哪、下一步做什么。',
    template: `# 项目记忆

## 已定规则
- 规则 1：……
- 规则 2：……

## 当前进度
- 已完成：……
- 进行中：……
- 已知问题：……

## 下一步
1. ……
2. ……`
  },
  {
    path: 'README.md',
    role: '怎么把项目跑起来',
    tag: '根目录',
    desc: '让任何人（和 AI）知道怎么安装、配置环境变量、启动、测试与构建。',
    template: `# 项目名

## 环境要求
- Node.js 22+

## 启动
\`\`\`bash
cp .env.example .env
npm install
npm run dev
\`\`\`

## 测试
\`\`\`bash
npm test
\`\`\`

## 目录说明
- \`src/\` 业务代码
- \`docs/\` 需求、设计、模块地图与归档文档`
  },
  {
    path: '.gitignore',
    role: '哪些文件要跳过',
    tag: '根目录',
    desc: '忽略依赖、构建产物、密钥、本地数据库和运行期缓存，避免误提交。',
    template: `node_modules/
dist/
build/
.env
.env.*
!.env.example
*.log
data/
storage/
.DS_Store`
  },
  {
    path: 'docs/PRD.md',
    role: '需求文档',
    tag: 'docs/',
    desc: '记录第一版的目标、功能与验收条件：先讲清楚给谁用、做什么、做到什么算达标。',
    template: `# PRD · 第一版

## 背景与目标
给谁用？解决什么问题？

## 范围
- 第一版要做：……
- 明确不做：……

## 功能清单
| 功能 | 说明 | 优先级 |
| --- | --- | --- |
| …… | …… | P0 |

## 验收条件
- [ ] 条件 1：……
- [ ] 条件 2：……`
  },
  {
    path: 'docs/UI设计.md',
    role: '页面设计',
    tag: 'docs/',
    desc: '页面布局、视觉规范、组件状态与交互反馈，保证多个页面风格一致。',
    template: `# UI 设计

## 页面清单
- 首页：……
- 详情页：……

## 设计令牌
- 主色：……
- 圆角：……
- 间距：8px 网格

## 组件状态
每个按钮 / 输入框 / 卡片需覆盖：默认、hover、focus、active、disabled、loading、空态、错误态。`
  },
  {
    path: 'docs/模块地图.md',
    role: '改一块会影响哪儿',
    tag: 'docs/',
    desc: '记录模块职责、代码入口与依赖关系：定位这次修改落在哪个模块，修改前先看谁依赖它。',
    template: `# 模块地图

## 模块清单
| 模块 | 职责 | 代码入口 | 依赖 | 被谁依赖 |
| --- | --- | --- | --- | --- |
| 用户 | 登录 / 资料 | src/app/user/ | db | API、前端 |
| 订单 | 下单 / 状态 | src/app/order/ | 用户、支付 | API |

## 修改前检查
1. 本次修改落在哪个模块？
2. 哪些模块依赖它？
3. 需要同步更新哪些测试与文档？`
  },
  {
    path: 'docs/里程碑.md',
    role: '每一阶段做到哪儿',
    tag: 'docs/',
    desc: '按阶段列出目标、任务与完成标准，防止项目做完一版就不知道下一步做什么。',
    template: `# 里程碑

## M1 · 可运行首版（60 分）
- [ ] 核心流程可运行
- [ ] README 能按步骤跑起来

## M2 · 优化到 90 分
- [ ] 当前功能与关联功能回归通过
- [ ] UI 状态与错误态完整
- [ ] 全流程从零跑一遍`
  },
  {
    path: 'docs/错误台账.md',
    role: '出过什么错，怎么修的',
    tag: 'docs/',
    desc: '记录已经踩过的坑：现象、根因、修复方式与防复发措施，避免 AI 反复犯同一个错。',
    template: `# 错误台账

## 错误 001 · 简短标题
- 现象：……
- 根因：……
- 修复：……
- 防复发：补充测试 / 更新 AGENTS.md 规则`
  }
];

/** 三步实施 */
const WORKFLOW_STEPS = [
  {
    no: '01',
    title: '明确需求',
    desc: '先写业务文档（需求、改动点），再让 AI 帮你分析需求、从产品视角判断，最后写成具体的执行文档；先讲清楚给谁用、做什么、做到什么算达标。',
    points: ['自己写业务文档：需求 + 改动点', '用 AI 分析需求 / 产物视角判断', '写成可执行的计划与验收标准']
  },
  {
    no: '02',
    title: '写功能',
    desc: '按需求一处一处实现，写好一个就测试一个；每次只改一个模块，先查模块地图确认影响范围。',
    points: ['按需求拆分任务', '写好一个就测试一个', '当前功能与关联功能回归']
  },
  {
    no: '03',
    title: '审计 Bug',
    desc: '让 AI 把整个项目从头到尾跑一遍，用真实浏览器测试与独立审查找问题，修完后再回归一遍。',
    points: ['从头到尾跑一遍完整流程', '真实浏览器测试 + 自动修 Bug', '全部修好后再验收']
  }
];

function buildHtmlDemo() {
  const shots = SHOTS.map(s => ({
    name: s.name,
    detail: s.detail,
    data: `data:image/jpeg;base64,${s.buffer.toString('base64')}`
  }));
  const files = PROJECT_FILES;
  const steps = WORKFLOW_STEPS;
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>AI 开工前要准备什么 · 项目规划速览</title>
<style>
  *{box-sizing:border-box}
  html,body{margin:0;background:#0a0c0a;color:#f3f1ea;font-family:"PingFang SC","Microsoft YaHei",system-ui,sans-serif}
  body{padding:14px;line-height:1.5}
  .app{max-width:1080px;margin:0 auto;display:flex;flex-direction:column;gap:12px}
  header.top{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:10px;padding:15px 16px;border:1px solid rgba(255,255,255,.1);border-radius:16px;background:linear-gradient(135deg,rgba(245,200,75,.16),rgba(10,12,10,.94) 55%,rgba(79,124,255,.1))}
  .kicker{font-family:ui-monospace,Consolas,monospace;font-size:10px;letter-spacing:.13em;color:#c9b477;font-weight:700}
  h1{margin:4px 0 2px;font-size:clamp(22px,3.4vw,32px);line-height:1.1;letter-spacing:-.025em}
  h1 em{font-style:normal;color:#f5c84b}
  .sub{margin:0;font-size:12px;color:#b3b6aa}
  .chips{display:flex;flex-wrap:wrap;gap:6px}
  .chip{font-size:10.5px;padding:4px 9px;border-radius:999px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.05);color:#d6d8cc;white-space:nowrap}
  .tabs{display:flex;flex-wrap:wrap;gap:6px}
  .tab{padding:8px 13px;border-radius:10px;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.04);color:#cbd0c2;font:inherit;font-size:12px;cursor:pointer}
  .tab:hover{background:rgba(255,255,255,.08)}
  .tab.on{border-color:rgba(245,200,75,.8);background:rgba(245,200,75,.16);color:#fff;font-weight:650}
  .panel{display:none;padding:15px;border:1px solid rgba(255,255,255,.1);border-radius:16px;background:rgba(16,20,16,.78)}
  .panel.on{display:block}
  .tree-layout{display:grid;grid-template-columns:320px minmax(0,1fr);gap:12px}
  .tree-card{padding:12px;border-radius:12px;background:#f4f2ec;color:#1b2018;border:1px solid #e2ded2;font-family:ui-monospace,Consolas,monospace;font-size:11px}
  .tree-title{font-weight:700;margin-bottom:6px;font-family:inherit}
  .tree-row{display:flex;align-items:center;gap:6px;width:100%;padding:5px 6px;border:0;border-radius:7px;background:transparent;color:#3a4034;text-align:left;font:inherit;font-size:10.5px;cursor:pointer}
  .tree-row:hover{background:#ece8dc}
  .tree-row.on{background:#f7e7ad;color:#1b2018;font-weight:700}
  .tree-row .idx{flex:none;width:16px;color:#9a948a;font-size:9px}
  .tree-row.on .idx{color:#8a6d12}
  .tree-row .role{margin-left:auto;font-size:9px;color:#8b857a;font-family:"PingFang SC","Microsoft YaHei",system-ui,sans-serif}
  .tree-row.on .role{color:#6f5710}
  .detail{padding:13px;border-radius:12px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.035);display:flex;flex-direction:column;gap:8px;min-width:0}
  .detail-head{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
  .detail-head b{font-family:ui-monospace,Consolas,monospace;font-size:13px;color:#fff}
  .detail .tag{font-size:9.5px;padding:2px 7px;border-radius:999px;background:rgba(245,200,75,.15);color:#f5c84b}
  .detail p{margin:0;font-size:11.5px;color:#b9beb0;line-height:1.65}
  pre{margin:0;padding:11px;border-radius:10px;border:1px solid rgba(255,255,255,.1);background:#080b09;color:#cfd6c8;font-family:ui-monospace,Consolas,monospace;font-size:10px;line-height:1.65;overflow:auto;max-height:250px;white-space:pre}
  .copy{align-self:flex-start;padding:5px 10px;border-radius:999px;border:1px solid rgba(245,200,75,.5);background:rgba(245,200,75,.14);color:#f5e6b6;font:inherit;font-size:10.5px;cursor:pointer}
  .copy:hover{background:rgba(245,200,75,.24)}
  .score-wrap{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:12px}
  .score-card{padding:14px;border-radius:12px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.035)}
  .score-card h3{margin:0 0 8px;font-size:12px;color:#f5c84b}
  .score-nums{display:flex;align-items:baseline;gap:8px;font-size:12px;color:#b9beb0;margin-bottom:8px}
  .score-nums b{font-size:34px;color:#fff;letter-spacing:-.04em;line-height:1}
  .score-nums em{font-style:normal;color:#f5c84b;font-weight:700}
  .bar{height:9px;border-radius:999px;background:rgba(255,255,255,.1);overflow:hidden;margin-bottom:10px}
  .bar i{display:block;height:100%;border-radius:999px;background:linear-gradient(90deg,#f5c84b,#ff9a4d);width:60%;transition:width 400ms cubic-bezier(.16,1,.3,1)}
  .score-card ul{margin:0;padding-left:16px;font-size:10.5px;color:#b9beb0;line-height:1.75}
  .toggle-row{display:flex;gap:6px;margin-bottom:10px}
  .mini-btn{padding:5px 10px;border-radius:8px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.05);color:#cbd0c2;font:inherit;font-size:10.5px;cursor:pointer}
  .mini-btn.on{border-color:rgba(245,200,75,.7);background:rgba(245,200,75,.16);color:#fff}
  .steps{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
  .step{padding:12px;border-radius:12px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.035);display:flex;flex-direction:column;gap:6px}
  .step .no{font-family:ui-monospace,Consolas,monospace;font-size:11px;color:#f5c84b;font-weight:700}
  .step h3{margin:0;font-size:13px}
  .step p{margin:0;font-size:10.5px;color:#aeb4a6;line-height:1.65}
  .step ul{margin:0;padding-left:15px;font-size:10.5px;color:#cbd0c2;line-height:1.75}
  .workflow-doc{margin-top:10px;padding:12px;border-radius:12px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.03);font-size:10.5px;color:#b9beb0;line-height:1.75}
  .workflow-doc b{color:#fff}
  .workflow-doc code{color:#f5c84b;font-family:ui-monospace,Consolas,monospace;font-size:10px}
  .shots{display:grid;grid-template-columns:220px minmax(0,1fr);gap:12px}
  .shot-tabs{display:flex;flex-direction:column;gap:6px}
  .shot-tab{display:flex;flex-direction:column;gap:2px;padding:8px 9px;border-radius:9px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.04);color:#e2e6da;text-align:left;font:inherit;cursor:pointer}
  .shot-tab b{font-size:10.5px;line-height:1.4}
  .shot-tab span{font-size:9px;color:#8f9788}
  .shot-tab.on{border-color:rgba(245,200,75,.75);background:rgba(245,200,75,.12)}
  .shot-stage{border:1px solid rgba(255,255,255,.14);border-radius:12px;overflow:hidden;background:#000}
  .shot-stage img{display:block;width:100%;height:auto;max-height:520px;object-fit:contain}
  .shot-cap{margin-top:8px;font-size:10.5px;color:#b3b6aa;line-height:1.6}
  .foot{margin:0;font-size:10px;color:#7d8476;line-height:1.6}
  @media (max-width:820px){
    .tree-layout,.score-wrap,.shots{grid-template-columns:1fr}
    .steps{grid-template-columns:1fr}
    .shot-tabs{flex-direction:row;overflow-x:auto}
    .shot-tab{flex:none;white-space:nowrap}
    .shot-tab span{display:none}
  }
</style>
</head>
<body>
<div class="app">
  <header class="top">
    <div>
      <div class="kicker">AI PROJECT FOUNDATION · 开工前准备</div>
      <h1>AI 开工前，<em>先把地基打好</em></h1>
      <p class="sub">用 AI 做项目，第一版 60 分很快；想稳稳优化到 90 分，靠的是目录、文档与规则</p>
    </div>
    <div class="chips">
      <span class="chip">10 个开工文件</span>
      <span class="chip">60 → 90 分</span>
      <span class="chip">三步实施</span>
    </div>
  </header>

  <nav class="tabs" id="tabs">
    <button type="button" class="tab on" data-panel="p1">10 个开工文件</button>
    <button type="button" class="tab" data-panel="p2">60 → 90 优化</button>
    <button type="button" class="tab" data-panel="p3">三步实施</button>
    <button type="button" class="tab" data-panel="p4">原视频截图</button>
  </nav>

  <section class="panel on" id="p1">
    <div class="tree-layout">
      <div class="tree-card" id="treeCard"></div>
      <div class="detail" id="detail">
        <div class="detail-head"><b id="dPath"></b><span class="tag" id="dTag"></span><span class="tag" id="dRole"></span></div>
        <p id="dDesc"></p>
        <pre id="dTpl"></pre>
        <button type="button" class="copy" id="copyTpl">复制模板</button>
      </div>
    </div>
  </section>

  <section class="panel" id="p2">
    <div class="toggle-row">
      <button type="button" class="mini-btn on" id="mode60">首版 · 60 分</button>
      <button type="button" class="mini-btn" id="mode90">优化目标 · 90 分</button>
      <button type="button" class="mini-btn" id="simModify">模拟修改一处并跑测试</button>
    </div>
    <div class="score-wrap">
      <div class="score-card">
        <h3>Vibe Coding · 首版</h3>
        <div class="score-nums"><b id="scoreNum">60</b>分 <span id="scoreArrow">首版</span></div>
        <div class="bar"><i id="scoreBar"></i></div>
        <ul id="scoreList">
          <li>需求 → 生成 → 可运行，第一版出来非常快</li>
          <li>但生成的首版通常只是 60 分</li>
          <li>想优化到 90 分，需要反复修改与回归测试</li>
        </ul>
      </div>
      <div class="score-card">
        <h3>修改后运行测试</h3>
        <p style="margin:0 0 7px;font-size:10.5px;color:#b9beb0;line-height:1.65" id="modifyText">点击上方「模拟修改一处并跑测试」：有模块地图与测试的支撑，改一处能知道影响了谁，当前功能与关联功能都能回归。</p>
        <ul id="modifyList">
          <li>没有地基：改一处，当前功能报错、关联功能也炸，越改越觉得难用</li>
          <li>打好地基：改前查模块地图，改后跑当前功能 + 关联功能测试</li>
          <li>错误写进错误台账，规则补进 AGENTS.md，下次不再踩</li>
        </ul>
      </div>
    </div>
  </section>

  <section class="panel" id="p3">
    <div class="steps" id="steps"></div>
    <div class="workflow-doc">
      <b>视频后半段示例：「superpower+gstack 编程」工作流</b><br />
      1. 业务文档整理：自己写业务文档（需求、改动点）→ <code>/brainstorming</code> 分析需求 → <code>/office-hours</code> 产品视角判断 → <code>/writing-plans</code> 写执行文档 →（可选）<code>/autoplan</code> CEO → 设计 → 工程自动审查流水线<br />
      2. 代码实现：<code>/test-driven-development</code> 强制 TDD 生成单元测试 → <code>/subagent-driven-development</code> 每个任务派独立子代理 + 两阶段审查<br />
      3. bug 排查：<code>/systematic-debugging</code> · <code>/browse</code> 真实 Chromium 浏览器 · <code>/requesting-code-review</code> 独立 reviewer · <code>/review</code> 找 CI 通过但生产爆炸的 Bug · <code>/codex</code> 独立审查 · <code>/verification-before-completion</code> 完成前必须收集证据 · <code>/qa</code> 真实浏览器测试 + 自动修 Bug · <code>/plan-design-review</code> AI Slop 检测 + 交互状态覆盖
    </div>
  </section>

  <section class="panel" id="p4">
    <div class="shots">
      <div class="shot-tabs" id="shotTabs"></div>
      <div>
        <div class="shot-stage"><img id="shotImg" alt="" /></div>
        <p class="shot-cap" id="shotCap"></p>
      </div>
    </div>
  </section>

  <p class="foot">内容依据抖音 @大华-AI新媒体《想要AI做项目做得好，地基打好少不了！》（2026-11-17）整理；10 个文件职责来自视频画面，模板为按职责整理的可改写示例。</p>
</div>
<script>
  var FILES = ${JSON.stringify(files)};
  var STEPS = ${JSON.stringify(steps)};
  var SHOTS = ${JSON.stringify(shots)};
  var tabs = document.getElementById('tabs');
  tabs.addEventListener('click', function (e) {
    var btn = e.target.closest('.tab');
    if (!btn) return;
    var id = btn.getAttribute('data-panel');
    Array.prototype.forEach.call(tabs.querySelectorAll('.tab'), function (x) { x.classList.toggle('on', x === btn); });
    Array.prototype.forEach.call(document.querySelectorAll('.panel'), function (p) { p.classList.toggle('on', p.id === id); });
  });
  var activeFile = 0;
  var treeCard = document.getElementById('treeCard');
  function renderTree() {
    treeCard.innerHTML = '<div class="tree-title">项目名/</div>';
    FILES.forEach(function (f, i) {
      var btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'tree-row' + (i === activeFile ? ' on' : '');
      var idx = document.createElement('span'); idx.className = 'idx'; idx.textContent = String(i + 1).padStart(2, '0');
      var path = document.createElement('span'); path.textContent = f.path;
      var role = document.createElement('span'); role.className = 'role'; role.textContent = f.role;
      btn.appendChild(idx); btn.appendChild(path); btn.appendChild(role);
      btn.addEventListener('click', function () { activeFile = i; renderTree(); renderDetail(); });
      treeCard.appendChild(btn);
    });
  }
  function renderDetail() {
    var f = FILES[activeFile];
    document.getElementById('dPath').textContent = f.path;
    document.getElementById('dTag').textContent = f.tag;
    document.getElementById('dRole').textContent = f.role;
    document.getElementById('dDesc').textContent = f.desc;
    document.getElementById('dTpl').textContent = f.template;
  }
  document.getElementById('copyTpl').addEventListener('click', function () {
    var btn = this, text = FILES[activeFile].template;
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).catch(function () {});
    btn.textContent = '已复制'; setTimeout(function () { btn.textContent = '复制模板'; }, 1200);
  });
  renderTree(); renderDetail();

  // 60 → 90
  var mode60 = document.getElementById('mode60'), mode90 = document.getElementById('mode90');
  function setScore(mode) {
    var is90 = mode === 90;
    mode60.classList.toggle('on', !is90); mode90.classList.toggle('on', is90);
    document.getElementById('scoreNum').textContent = is90 ? '90' : '60';
    document.getElementById('scoreArrow').textContent = is90 ? '优化目标' : '首版';
    document.getElementById('scoreBar').style.width = is90 ? '90%' : '60%';
    document.getElementById('scoreList').innerHTML = is90
      ? '<li>有 AGENTS.md 规则 + 模块地图 + PRD + 里程碑</li><li>每次只改一个模块，改前先查关联依赖</li><li>改后当前功能与关联功能都能回归通过</li>'
      : '<li>需求 → 生成 → 可运行，第一版出来非常快</li><li>但生成的首版通常只是 60 分</li><li>想优化到 90 分，需要反复修改与回归测试</li>';
  }
  mode60.addEventListener('click', function () { setScore(60); });
  mode90.addEventListener('click', function () { setScore(90); });
  document.getElementById('simModify').addEventListener('click', function () {
    var txt = document.getElementById('modifyText'), list = document.getElementById('modifyList');
    txt.textContent = '正在修改一处功能并运行测试……先按 项目索引.md 找到入口，再按 模块地图.md 找到关联功能。';
    setTimeout(function () {
      txt.textContent = '测试完成：当前功能 ✓ 通过，关联功能 ✓ 通过。有地基时，改一处知道影响了谁；没有地基时，改一处可能把当前功能与关联功能一起改坏。';
      list.innerHTML = '<li>当前功能：✓ 通过</li><li>关联功能（按模块地图）：✓ 通过</li><li>新踩的坑写入 docs/错误台账.md，规则补进 AGENTS.md</li>';
    }, 500);
  });

  // 三步实施
  var stepsEl = document.getElementById('steps');
  STEPS.forEach(function (s) {
    var card = document.createElement('article');
    card.className = 'step';
    card.innerHTML = '<span class="no">STEP ' + s.no + '</span><h3>' + s.title + '</h3><p>' + s.desc + '</p><ul>' + s.points.map(function (p) { return '<li>' + p + '</li>'; }).join('') + '</ul>';
    stepsEl.appendChild(card);
  });

  // 截图
  var shotTabs = document.getElementById('shotTabs');
  var shotImg = document.getElementById('shotImg');
  var shotCap = document.getElementById('shotCap');
  var activeShot = 0;
  SHOTS.forEach(function (s, i) {
    var btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'shot-tab';
    var b = document.createElement('b'); b.textContent = s.name;
    btn.appendChild(b);
    btn.addEventListener('click', function () { activeShot = i; renderShot(); });
    shotTabs.appendChild(btn);
  });
  function renderShot() {
    Array.prototype.forEach.call(shotTabs.querySelectorAll('.shot-tab'), function (el, i) { el.classList.toggle('on', i === activeShot); });
    var s = SHOTS[activeShot];
    shotImg.src = s.data; shotImg.alt = s.name;
    shotCap.innerHTML = '<strong>' + s.name + '</strong> — ' + s.detail;
  }
  renderShot();
</script>
</body>
</html>`;
}

const COVER_HTML = buildScreenshotCover({
  imagePath: new URL('./assets/ai-project-plan/plan-tree.jpg', import.meta.url),
  imagePosition: 'center',
  kicker: 'AI PROJECT FOUNDATION · 开工前准备',
  titleHtml: 'AI 项目规划<br><em>开工前先打好地基</em>',
  subtitle: '10 个开工文件 + 规则写清楚 + 三步实施：明确需求 → 写功能 → 审计 Bug',
  tags: [
    { label: '根目录', value: '5 个文件' },
    { label: 'docs/', value: '5 个文档' },
    { label: '目标', value: '60 → 90 分' }
  ],
  accent: '#f5c84b',
  shade: 'rgba(7,10,8,.95)',
  footerLeft: 'AI PROJECT PLANNING · 10 FILES',
  footerRight: '@大华-AI新媒体 · 2026-11-17'
});

export { SOURCE_URL, VIDEO_NOTE, SCREENSHOTS, SHOTS, PROJECT_FILES, WORKFLOW_STEPS, buildHtmlDemo, COVER_HTML };

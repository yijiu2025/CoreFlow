/**
 * Modern Web Guidance 条目的真实官网截图资源与 HTML 交互预览构建
 *
 * 4 张截图存放于 `scripts/vault/assets/modern-web-guidance/`（GitHub 仓库、README 速览、
 * Why / What's Included、Chrome 官方文档，均为 1440×900 真实页面截图 jpg）；
 * `buildHtmlDemo()` 把它们以 base64 内嵌进自包含 HTML，供 media-block iframe 沙箱预览：
 * 支持切换「项目速览 / 特性清单 / 安装命令 / 真实截图 / 评测数据」，不依赖外部图片、字体或脚本。
 *
 * @author yijiu2025
 * @since 2026-12-21
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ASSET_DIR = fileURLToPath(new URL('./assets/modern-web-guidance/', import.meta.url));

/** 截图清单（顺序即展示顺序） */
const SCREENSHOTS = [
  {
    key: 'github',
    file: 'github.jpg',
    uploadName: 'modern-web-guidance-github.jpg',
    name: 'GitHub 仓库',
    tag: 'GoogleChrome/modern-web-guidance',
    detail:
      '真实仓库首页：Apache-2.0 协议，31.3k+ Star；仓库内同时提供 Claude Code、Codex、Cursor、Grok 等代理的插件目录与 skills 指南。'
  },
  {
    key: 'readme',
    file: 'readme.jpg',
    uploadName: 'modern-web-guidance-readme.jpg',
    name: 'README · 快速开始',
    tag: 'Quickstart',
    detail:
      '一行命令完成安装：npx modern-web-guidance@latest install（需要 Node.js 22+）；还提供 search / retrieve / legacy-scan 三个免安装试用命令。'
  },
  {
    key: 'features',
    file: 'readme-features.jpg',
    uploadName: 'modern-web-guidance-why.jpg',
    name: '为什么 & 包含什么',
    tag: 'Why / What’s Included',
    detail:
      '项目要解决的是「模型训练数据里充满旧代码」：把现代浏览器 API、性能与无障碍实践、轻量回退策略直接注入代理上下文。'
  },
  {
    key: 'docs',
    file: 'docs.jpg',
    uploadName: 'modern-web-guidance-docs.jpg',
    name: 'Chrome 官方文档',
    tag: 'developer.chrome.com',
    detail:
      'Chrome for Developers 的 Modern Web Guidance 文档首页：支持你偏好的 AI 编码代理，提供开始使用与浏览指南入口。'
  }
];

/**
 * 读取截图文件（返回 Buffer）
 * @param {{file: string}} shot 截图项
 * @returns {Buffer} 图片二进制
 */
function readShot(shot) {
  return fs.readFileSync(path.join(ASSET_DIR, shot.file));
}

/**
 * 构建自包含 HTML 交互预览（真实截图内嵌 base64）
 * @returns {string} HTML 文本
 */
function buildHtmlDemo() {
  const shots = SCREENSHOTS.map(shot => ({
    key: shot.key,
    name: shot.name,
    tag: shot.tag,
    detail: shot.detail,
    data: `data:image/jpeg;base64,${readShot(shot).toString('base64')}`
  }));

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Modern Web Guidance · 项目速览</title>
<style>
  *{box-sizing:border-box}
  html,body{margin:0;background:#0b1220;color:#e6edf7;font-family:"PingFang SC","Microsoft YaHei",system-ui,sans-serif}
  body{padding:14px;line-height:1.55}
  .app{max-width:1120px;margin:0 auto;display:flex;flex-direction:column;gap:12px}
  .hero{display:flex;flex-wrap:wrap;align-items:center;gap:12px;padding:14px 16px;border:1px solid rgba(255,255,255,.1);border-radius:16px;background:linear-gradient(135deg,rgba(66,133,244,.18),rgba(52,168,83,.1) 45%,rgba(251,188,5,.08));}
  .logo{width:38px;height:38px;border-radius:12px;background:conic-gradient(#ea4335 0 25%,#fbbc05 0 50%,#34a853 0 75%,#4285f4 0);box-shadow:0 0 0 4px rgba(255,255,255,.08);flex:none}
  .brand{display:flex;flex-direction:column;gap:2px;min-width:0}
  .brand h1{margin:0;font-size:17px;letter-spacing:-.01em}
  .brand span{font-size:11px;color:#9fb0c7}
  .chips{display:flex;flex-wrap:wrap;gap:6px;margin-left:auto}
  .chip{font-size:10.5px;padding:4px 8px;border-radius:999px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.05);color:#cbd5e1;white-space:nowrap}
  .tabs{display:flex;flex-wrap:wrap;gap:6px}
  .tab{padding:8px 12px;border-radius:10px;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.04);color:#cbd5e1;font:inherit;font-size:12px;cursor:pointer}
  .tab:hover{background:rgba(255,255,255,.09)}
  .tab.on{border-color:rgba(96,165,250,.75);background:rgba(66,133,244,.18);color:#fff;font-weight:650}
  .panel{display:none;border:1px solid rgba(255,255,255,.1);border-radius:16px;background:rgba(15,23,42,.72);padding:16px}
  .panel.on{display:block}
  .hero-grid{display:grid;grid-template-columns:minmax(0,1.25fr) minmax(0,.95fr);gap:14px;align-items:start}
  .headline{margin:0 0 8px;font-size:clamp(20px,3vw,28px);line-height:1.25;letter-spacing:-.02em}
  .headline em{font-style:normal;background:linear-gradient(90deg,#60a5fa,#34d399 55%,#fbbf24);-webkit-background-clip:text;background-clip:text;color:transparent}
  .lead{margin:0 0 10px;font-size:12.5px;color:#b6c4d8;line-height:1.7}
  .cmd{display:flex;align-items:center;gap:8px;padding:10px 12px;border-radius:10px;border:1px solid rgba(96,165,250,.35);background:#07101f;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12px;color:#bfdbfe;overflow:auto}
  .cmd code{white-space:nowrap;flex:1}
  .copy{flex:none;padding:5px 9px;border-radius:8px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.08);color:#e2e8f0;font:inherit;font-size:11px;cursor:pointer}
  .copy:hover{background:rgba(255,255,255,.15)}
  .stats{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
  .stat{padding:12px;border-radius:12px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.04)}
  .stat b{display:block;font-size:22px;line-height:1.1;color:#fff;letter-spacing:-.02em}
  .stat span{display:block;margin-top:4px;font-size:10.5px;color:#9fb0c7;line-height:1.45}
  .cards{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-top:14px}
  .card{padding:12px;border-radius:12px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.035)}
  .card h3{margin:0 0 6px;font-size:12.5px;color:#fff}
  .card p{margin:0;font-size:11px;color:#b6c4d8;line-height:1.65}
  .card .k{display:inline-block;margin-bottom:6px;font-size:10px;color:#93c5fd;font-weight:700;letter-spacing:.08em}
  .section-title{margin:0 0 10px;font-size:14px;color:#fff}
  .sub{margin:0 0 12px;font-size:11.5px;color:#9fb0c7}
  .bars{display:flex;flex-direction:column;gap:10px;margin-bottom:14px}
  .bar-row{display:grid;grid-template-columns:120px minmax(0,1fr) 54px;gap:8px;align-items:center;font-size:11.5px;color:#cbd5e1}
  .bar{height:10px;border-radius:999px;background:rgba(255,255,255,.08);overflow:hidden}
  .bar i{display:block;height:100%;border-radius:999px}
  .b1{width:100%;background:linear-gradient(90deg,#4285f4,#60a5fa)}
  .b2{width:26%;background:linear-gradient(90deg,#34a853,#4ade80)}
  .b3{width:63%;background:linear-gradient(90deg,#f59e0b,#fbbf24)}
  .tag-list{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0 14px}
  .tag{font-size:10.5px;padding:4px 8px;border-radius:999px;border:1px solid rgba(255,255,255,.13);background:rgba(255,255,255,.05);color:#cbd5e1}
  .cols2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
  .box{padding:12px;border-radius:12px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.035)}
  .box h4{margin:0 0 6px;font-size:12px;color:#fff}
  .box ul{margin:0;padding-left:16px;font-size:11px;color:#b6c4d8;line-height:1.8}
  .box code,.mono{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;color:#bfdbfe}
  .cmd-block{margin-bottom:10px}
  .cmd-block .lbl{font-size:11px;color:#93c5fd;margin:0 0 4px;font-weight:650}
  .methods{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
  .method{padding:10px;border-radius:10px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.035);font-size:11px;color:#cbd5e1;line-height:1.6}
  .method b{display:block;color:#fff;font-size:11.5px;margin-bottom:3px}
  .shots{display:grid;grid-template-columns:190px minmax(0,1fr);gap:12px;align-items:start}
  .shot-tabs{display:flex;flex-direction:column;gap:6px}
  .shot-tab{display:flex;flex-direction:column;gap:2px;padding:8px 10px;border-radius:10px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.04);color:#e2e8f0;text-align:left;font:inherit;cursor:pointer}
  .shot-tab b{font-size:11.5px}
  .shot-tab span{font-size:9.5px;color:#94a3b8}
  .shot-tab.on{border-color:rgba(96,165,250,.75);background:rgba(66,133,244,.16)}
  .shot-stage{border:1px solid rgba(255,255,255,.14);border-radius:12px;background:#fff;overflow:hidden;display:grid;place-items:center}
  .shot-stage img{display:block;width:100%;height:auto;max-height:520px;object-fit:contain;object-position:top center}
  .shot-cap{margin-top:8px;font-size:11px;color:#b6c4d8;line-height:1.6}
  .shot-cap strong{color:#fff}
  .eval-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-bottom:12px}
  .eval-card{padding:12px;border-radius:12px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.035)}
  .eval-card h4{margin:0 0 8px;font-size:11.5px;color:#fff;line-height:1.4}
  .eval-nums{display:flex;align-items:baseline;gap:6px;font-size:11px;color:#9fb0c7}
  .eval-nums b{font-size:20px;color:#fff}
  .eval-nums .up{color:#4ade80;font-weight:700}
  .eval-bar{height:8px;border-radius:999px;background:rgba(255,255,255,.08);margin-top:8px;overflow:hidden}
  .eval-bar i{display:block;height:100%;border-radius:999px;background:linear-gradient(90deg,#4285f4,#34d399)}
  table{width:100%;border-collapse:collapse;font-size:11px}
  th,td{padding:7px 8px;border-bottom:1px solid rgba(255,255,255,.08);text-align:left;color:#cbd5e1}
  th{color:#93c5fd;font-weight:650;background:rgba(255,255,255,.03)}
  td b{color:#fff}
  .foot{margin:2px 2px 0;font-size:10.5px;color:#7f8ea3;line-height:1.6}
  @media (max-width:820px){
    .hero-grid,.cols2{grid-template-columns:1fr}
    .cards,.eval-grid{grid-template-columns:1fr}
    .methods{grid-template-columns:1fr}
    .shots{grid-template-columns:1fr}
    .shot-tabs{flex-direction:row;overflow-x:auto}
    .shot-tab{flex:none;white-space:nowrap}
    .shot-tab span{display:none}
    .chips{margin-left:0}
  }
</style>
</head>
<body>
<div class="app">
  <header class="hero">
    <div class="logo"></div>
    <div class="brand">
      <h1>Modern Web Guidance</h1>
      <span>GoogleChrome 开源 · 给 AI 编程代理的现代 Web 指南</span>
    </div>
    <div class="chips">
      <span class="chip">Apache-2.0</span>
      <span class="chip">Node.js 22+</span>
      <span class="chip">31.3k+ Star</span>
    </div>
  </header>

  <nav class="tabs" id="tabs">
    <button type="button" class="tab on" data-panel="overview">项目速览</button>
    <button type="button" class="tab" data-panel="features">284 项特性</button>
    <button type="button" class="tab" data-panel="install">安装与命令</button>
    <button type="button" class="tab" data-panel="shots">真实截图</button>
    <button type="button" class="tab" data-panel="eval">评测数据</button>
  </nav>

  <section class="panel on" id="panel-overview">
    <div class="hero-grid">
      <div>
        <h2 class="headline">让 AI 写前端，<br /><em>不再停留在 2019 年</em></h2>
        <p class="lead">大模型的训练数据里堆满旧代码，写前端时总默认老写法、为已有原生方案的任务生成臃肿的 JavaScript 或引入重型 polyfill。Modern Web Guidance 把现代 Web 平台知识、最佳实践和浏览器兼容性数据做成技能包，直接注入你的 AI 编程代理上下文。</p>
        <div class="cmd"><code>npx modern-web-guidance@latest install</code><button type="button" class="copy" data-copy="npx modern-web-guidance@latest install">复制</button></div>
      </div>
      <div class="stats">
        <div class="stat"><b>284</b><span>现代 Web 特性<br />CSS &amp; Layout 150 · HTML &amp; DOM 39 · JS &amp; APIs 95</span></div>
        <div class="stat"><b>212</b><span>真实开发用例<br />覆盖无障碍、CSS、表单、性能、隐私、PWA、UI 等 13 类</span></div>
        <div class="stat"><b>+35–43pp</b><span>评测通过率提升<br />Claude Code / Codex CLI / Antigravity CLI</span></div>
        <div class="stat"><b>4 方</b><span>共同维护<br />Chrome · Edge · Firefox · MDN 团队 + 社区</span></div>
      </div>
    </div>
    <div class="cards">
      <div class="card"><span class="k">问题</span><h3>模型知识滞后</h3><p>训练数据里的旧代码让代理默认使用过时模式；即使知道某个 API，也缺少生产可用的实现密度。</p></div>
      <div class="card"><span class="k">做法</span><h3>先本地检索再写</h3><p>代理激活技能后运行 <span class="mono">search</span> → <span class="mono">retrieve</span>，把相关指南的代码模式、陷阱与回退直接放进上下文。</p></div>
      <div class="card"><span class="k">结果</span><h3>更现代、更轻、更稳</h3><p>优先原生平台 API 与无障碍能力，按 Baseline 判断兼容性；关键行为才写 &lt;50 LOC 轻量回退。</p></div>
    </div>
  </section>

  <section class="panel" id="panel-features">
    <h2 class="section-title">覆盖范围：284 项现代 Web 特性 + 212 个真实开发用例</h2>
    <p class="sub">指南刻意保持 token-efficient：通过评测剪掉模型已经掌握的低价值内容，只保留真正能提升代码质量的模式。</p>
    <div class="bars">
      <div class="bar-row"><span>CSS &amp; Layout</span><div class="bar"><i class="b1"></i></div><b>150 项</b></div>
      <div class="bar-row"><span>HTML &amp; DOM</span><div class="bar"><i class="b2"></i></div><b>39 项</b></div>
      <div class="bar-row"><span>JavaScript &amp; APIs</span><div class="bar"><i class="b3"></i></div><b>95 项</b></div>
    </div>
    <h3 class="section-title">212 个真实开发用例分类</h3>
    <div class="tag-list">
      <span class="tag">accessibility</span><span class="tag">built-in-ai</span><span class="tag">css</span><span class="tag">forms</span><span class="tag">html</span><span class="tag">js</span><span class="tag">performance</span><span class="tag">privacy</span><span class="tag">pwa</span><span class="tag">security</span><span class="tag">ui-atoms</span><span class="tag">ui-behaviors</span><span class="tag">ui-components</span>
    </div>
    <div class="cols2">
      <div class="box">
        <h4>指南关注什么</h4>
        <ul>
          <li><b>Modern Browser APIs</b>：帮模型正确组织它经常误用的 API</li>
          <li><b>Performance &amp; Accessibility</b>：优先平台级 API，浏览器可优化且自带无障碍语义</li>
          <li><b>Responsible Fallbacks</b>：轻量回退代替重型 polyfill 与旧库</li>
          <li><b>Baseline-Aware</b>：接入 Baseline 实时兼容性数据</li>
          <li><b>实验特性门禁</b>：Origin Trial / volatile 特性默认不直接 retrieve</li>
        </ul>
      </div>
      <div class="box">
        <h4>常见指南示例</h4>
        <ul>
          <li><span class="mono">animate-to-from-top-layer</span>：弹窗 / 顶层元素的进入退出动画</li>
          <li><span class="mono">navigation-drawer</span>：导航抽屉组件的现代实现</li>
          <li><span class="mono">accessible-error-announcement</span>：表单错误与读屏同步</li>
          <li><span class="mono">style-parent-with-has</span>：用 <span class="mono">:has()</span> 按子元素状态改父级样式</li>
          <li><span class="mono">responsive-design</span>：容器查询、动态视口单位与响应式排版</li>
        </ul>
      </div>
    </div>
  </section>

  <section class="panel" id="panel-install">
    <h2 class="section-title">安装与常用命令</h2>
    <p class="sub">通用安装向导需要 Node.js 22+；也可以不安装，直接用 npx 试用 search / retrieve / legacy-scan。</p>
    <div class="cols2">
      <div>
        <div class="cmd-block"><p class="lbl">安装（交互式向导）</p><div class="cmd"><code>npx modern-web-guidance@latest install</code><button type="button" class="copy" data-copy="npx modern-web-guidance@latest install">复制</button></div></div>
        <div class="cmd-block"><p class="lbl">搜索指南</p><div class="cmd"><code>npx modern-web-guidance@latest search "animate a dialog modal backdrop"</code><button type="button" class="copy" data-copy='npx modern-web-guidance@latest search "animate a dialog modal backdrop"'>复制</button></div></div>
        <div class="cmd-block"><p class="lbl">按 ID 取回指南</p><div class="cmd"><code>npx modern-web-guidance@latest retrieve "animate-to-from-top-layer"</code><button type="button" class="copy" data-copy='npx modern-web-guidance@latest retrieve "animate-to-from-top-layer"'>复制</button></div></div>
        <div class="cmd-block"><p class="lbl">扫描旧代码</p><div class="cmd"><code>npx modern-web-guidance@latest legacy-scan .</code><button type="button" class="copy" data-copy="npx modern-web-guidance@latest legacy-scan .">复制</button></div></div>
        <div class="cmd-block"><p class="lbl">更新技能包</p><div class="cmd"><code>npx modern-web-guidance@latest update</code><button type="button" class="copy" data-copy="npx modern-web-guidance@latest update">复制</button></div></div>
      </div>
      <div>
        <div class="methods">
          <div class="method"><b>Claude Code</b>/plugin marketplace add GoogleChrome/modern-web-guidance<br />/plugin install modern-web-guidance@googlechrome</div>
          <div class="method"><b>OpenAI Codex</b>codex plugin marketplace add GoogleChrome/modern-web-guidance<br />codex plugin add modern-web-guidance@googlechrome</div>
          <div class="method"><b>GitHub Copilot CLI</b>/plugin marketplace add GoogleChrome/modern-web-guidance<br />/plugin install modern-web-guidance@googlechrome</div>
          <div class="method"><b>Vercel Skills / gh skill</b>npx skills add GoogleChrome/modern-web-guidance<br />gh skill install GoogleChrome/modern-web-guidance</div>
        </div>
        <div class="box" style="margin-top:10px">
          <h4>.mwgrc 项目配置（提交到仓库共享）</h4>
          <div class="cmd" style="margin-top:6px"><code>{ "telemetry": false, "allowOriginTrials": false, "allowVolatileFeatures": false }</code></div>
          <p class="sub" style="margin:8px 0 0">CLI 本地离线运行、不需要 API key；默认后台发送匿名遥测，可用配置或 <span class="mono">DISABLE_TELEMETRY=1</span> 关闭。</p>
        </div>
      </div>
    </div>
  </section>

  <section class="panel" id="panel-shots">
    <h2 class="section-title">真实页面截图</h2>
    <p class="sub">以下均为 1440×900 真实浏览器截图，点击左侧切换。</p>
    <div class="shots">
      <div class="shot-tabs" id="shotTabs"></div>
      <div>
        <div class="shot-stage"><img id="shotImg" alt="" /></div>
        <p class="shot-cap" id="shotCap"></p>
      </div>
    </div>
  </section>

  <section class="panel" id="panel-eval">
    <h2 class="section-title">评测数据：装上指南后通过率提升多少</h2>
    <p class="sub">README 的自动评测对比「有 / 无 Modern Web Guidance」在真实浏览器里的任务通过率；完整分项见官方 Eval Dashboard。</p>
    <div class="eval-grid">
      <div class="eval-card">
        <h4>Claude Code · Opus 5.5<br />（2026-12-09 · 229 tasks）</h4>
        <div class="eval-nums"><b>55%</b><span>→</span><b>92%</b><span class="up">+37pp</span></div>
        <div class="eval-bar"><i style="width:92%"></i></div>
      </div>
      <div class="eval-card">
        <h4>Antigravity CLI · Gemini 4 Argon<br />（2026-12-09 · 229 tasks）</h4>
        <div class="eval-nums"><b>57%</b><span>→</span><b>97%</b><span class="up">+40pp</span></div>
        <div class="eval-bar"><i style="width:97%"></i></div>
      </div>
      <div class="eval-card">
        <h4>Codex CLI · GPT-6.1-Sol<br />（2026-11-20 · 229 tasks）</h4>
        <div class="eval-nums"><b>49%</b><span>→</span><b>85%</b><span class="up">+36pp</span></div>
        <div class="eval-bar"><i style="width:85%"></i></div>
      </div>
    </div>
    <table>
      <thead><tr><th>日期</th><th>代理 + 模型</th><th>任务 / 检查项</th><th>无指南 → 有指南</th><th>提升</th></tr></thead>
      <tbody>
        <tr><td>Dec 9</td><td><b>antigravity_cli</b> · gemini-4-argon</td><td>229 / 1908</td><td>57% → 97%</td><td><b>+40pp</b></td></tr>
        <tr><td>Dec 9</td><td><b>claude_code</b> · opus-5-5</td><td>229 / 2025</td><td>55% → 92%</td><td><b>+37pp</b></td></tr>
        <tr><td>Dec 6</td><td><b>antigravity_cli</b> · gemini-4-argon</td><td>229 / 1884</td><td>55% → 98%</td><td><b>+43pp</b></td></tr>
        <tr><td>Dec 6</td><td><b>claude_code</b> · opus-5-5</td><td>229 / 2025</td><td>54% → 93%</td><td><b>+39pp</b></td></tr>
        <tr><td>Nov 20</td><td><b>codex_cli</b> · gpt-6.1-sol</td><td>229 / 1961</td><td>49% → 85%</td><td><b>+36pp</b></td></tr>
      </tbody>
    </table>
    <p class="sub" style="margin:10px 0 0">注：数据摘自仓库 README 的 Recent eval results snapshot；评测会随模型与指南更新持续变化。来源视频发布于 2026-11-16，当时快报数字为 56%→86/88% 左右。</p>
  </section>

  <p class="foot">内容依据 GoogleChrome/modern-web-guidance 仓库 README 与 Chrome for Developers 文档整理（2026-12-21）；来源视频：抖音「小豹AI效率工坊」第 39 集。具体命令、支持代理与数据以官方仓库最新说明为准。</p>
</div>
<script>
  var shots = ${JSON.stringify(shots)};
  var tabs = document.getElementById('tabs');
  var panels = document.querySelectorAll('.panel');
  tabs.addEventListener('click', function (e) {
    var btn = e.target.closest('.tab');
    if (!btn) return;
    var id = btn.getAttribute('data-panel');
    Array.prototype.forEach.call(tabs.querySelectorAll('.tab'), function (el) {
      el.classList.toggle('on', el === btn);
    });
    Array.prototype.forEach.call(panels, function (el) {
      el.classList.toggle('on', el.id === 'panel-' + id);
    });
  });

  document.addEventListener('click', function (e) {
    var btn = e.target.closest('.copy');
    if (!btn) return;
    var text = btn.getAttribute('data-copy') || '';
    var done = function () { btn.textContent = '已复制'; setTimeout(function () { btn.textContent = '复制'; }, 1200); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(function () { fallbackCopy(text); done(); });
    } else { fallbackCopy(text); done(); }
  });
  function fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch (e) {}
    document.body.removeChild(ta);
  }

  var shotTabs = document.getElementById('shotTabs');
  var shotImg = document.getElementById('shotImg');
  var shotCap = document.getElementById('shotCap');
  var activeShot = 0;
  shots.forEach(function (s, i) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'shot-tab';
    var b = document.createElement('b'); b.textContent = s.name;
    var sp = document.createElement('span'); sp.textContent = s.tag;
    btn.appendChild(b); btn.appendChild(sp);
    btn.addEventListener('click', function () { activeShot = i; renderShot(); });
    shotTabs.appendChild(btn);
  });
  function renderShot() {
    Array.prototype.forEach.call(shotTabs.querySelectorAll('.shot-tab'), function (el, i) {
      el.classList.toggle('on', i === activeShot);
    });
    var s = shots[activeShot];
    shotImg.src = s.data;
    shotImg.alt = s.name + ' 截图';
    shotCap.innerHTML = '<strong>' + s.name + '</strong> · ' + s.tag + ' — ' + s.detail;
  }
  renderShot();
</script>
</body>
</html>`;
}

export { SCREENSHOTS, ASSET_DIR, readShot, buildHtmlDemo };

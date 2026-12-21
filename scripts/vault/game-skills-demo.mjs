/**
 * 「AI 开发小游戏，12 款游戏开发 Skill」条目的截图资源、技能数据、HTML 交互预览与封面
 *
 * 截图位于 `scripts/vault/assets/ai-game-skills/skill-card-*.jpg`（抖音图文 @AISolo大西瓜 7 张图卡）。
 * `SKILL_ITEMS` 同时用于 skill-catalog 积木与 HTML 速览页；来源仓库与安装命令按 skills.sh 检索结果核对。
 * `COVER_HTML` 使用 6 张图卡拼贴背景 + 文字叠层。
 *
 * 来源：https://www.douyin.com/jingxuan?modal_id=7696132553283046682
 *
 * @author yijiu2025
 * @since 2026-12-21
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildScreenshotCover } from './cover-builder.mjs';

const ASSET_DIR = fileURLToPath(new URL('./assets/ai-game-skills/', import.meta.url));

/** 图卡截图清单（顺序即展示顺序） */
const SCREENSHOTS = [
  {
    file: 'skill-card-0.jpg',
    uploadName: 'game-skills-overview.jpg',
    name: '12 个游戏开发 Skill 总览',
    tag: '1/7 · 榜单',
    detail: '12 个值得收藏的游戏开发技能榜：从 AI 游戏生成、引擎、联机到 UI、手感、素材与关卡。'
  },
  {
    file: 'skill-card-1.jpg',
    uploadName: 'game-skills-01-02.jpg',
    name: '01-02：higgsfield-game-generation / game-engine',
    tag: '2/7 · 生成与引擎',
    detail: 'AI 驱动小游戏生成 prompt / 玩法工作流；游戏引擎基础、架构与开发流程通用技能库。'
  },
  {
    file: 'skill-card-2.jpg',
    uploadName: 'game-skills-03-04.jpg',
    name: '03-04：multiplayer-game / game-developer',
    tag: '3/7 · 联机与通用',
    detail: '多人联机与实时同步（房间匹配 / 状态同步 / 延迟与断线）；通用游戏开发（主循环 / 角色控制 / 资源管理）。'
  },
  {
    file: 'skill-card-3.jpg',
    uploadName: 'game-skills-05-06.jpg',
    name: '05-06：game-ui-design / game-design-theory',
    tag: '4/7 · UI 与理论',
    detail: '游戏界面布局、视觉层级和交互反馈；玩法设计、数值循环和留存机制的理论基础。'
  },
  {
    file: 'skill-card-4.jpg',
    uploadName: 'game-skills-07-08.jpg',
    name: '07-08：game-feel / game-ui-ux',
    tag: '5/7 · 手感与 UX',
    detail: '震动 / 动效、音效反馈、命中停顿与粒子表现；新手引导、路径优化、减少误触与迷路。'
  },
  {
    file: 'skill-card-5.jpg',
    uploadName: 'game-skills-09-10.jpg',
    name: '09-10：threejs-game-ui-designer / develop-web-game',
    tag: '6/7 · Web 与 Three.js',
    detail: '把 Three.js 场景与游戏 UI 融合；Web 端小游戏开发与发布（浏览器适配 / 资源优化 / 上线门槛低）。'
  },
  {
    file: 'skill-card-6.jpg',
    uploadName: 'game-skills-11-12.jpg',
    name: '11-12：pixel-art-game-assets / procedural-level-design',
    tag: '7/7 · 素材与关卡',
    detail: '像素风角色、道具与场景素材设计；程序化关卡与地图生成（提升可重玩性 / 节省关卡制作时间）。'
  }
];

const SHOTS = SCREENSHOTS.map(shot => ({
  ...shot,
  buffer: fs.readFileSync(path.join(ASSET_DIR, shot.file))
}));

/** 12 个游戏开发 Skill（顺序与视频榜单一致） */
const SKILL_ITEMS = [
  {
    no: '01',
    name: 'higgsfield-game-generation',
    category: 'AI 游戏生成 / 玩法逻辑',
    description: '面向 AI 驱动小游戏生成的 prompt / 玩法工作流合集',
    highlights: ['快速产出玩法原型', '补全规则与交互', '适合 demo 验证'],
    heat: '26.1k',
    source: 'higgsfield-ai/skills',
    sourceUrl: 'https://github.com/higgsfield-ai/skills',
    install: 'npx skills add https://github.com/higgsfield-ai/skills --skill higgsfield-game-generation',
    note: ''
  },
  {
    no: '02',
    name: 'game-engine',
    category: '游戏引擎 / 架构思路',
    description: '围绕游戏引擎基础、架构与开发流程的通用技能库',
    highlights: ['理解渲染与场景系统', '组件化思路', '适合搭建项目骨架'],
    heat: '11.9k',
    source: 'github/awesome-copilot',
    sourceUrl: 'https://github.com/github/awesome-copilot',
    install: 'npx skills add https://github.com/github/awesome-copilot --skill game-engine',
    note: ''
  },
  {
    no: '03',
    name: 'multiplayer-game',
    category: '多人联机 / 实时游戏',
    description: '聚焦多人联机与实时同步机制的开发技能',
    highlights: ['房间匹配', '状态同步', '延迟与断线处理'],
    heat: '7.1k',
    source: 'rivet-dev/skills',
    sourceUrl: 'https://github.com/rivet-dev/skills',
    install: 'npx skills add https://github.com/rivet-dev/skills --skill multiplayer-game',
    note: ''
  },
  {
    no: '04',
    name: 'game-developer',
    category: '通用游戏开发',
    description: '通用游戏开发能力合集，适合快速上手各种小游戏类型',
    highlights: ['主循环', '角色控制', '资源管理'],
    heat: '4.5k',
    source: 'jeffallan/claude-skills',
    sourceUrl: 'https://github.com/jeffallan/claude-skills',
    install: 'npx skills add https://github.com/jeffallan/claude-skills --skill game-developer',
    note: ''
  },
  {
    no: '05',
    name: 'game-ui-design',
    category: '游戏 UI 设计',
    description: '针对游戏界面布局、视觉层级和交互反馈的设计技能',
    highlights: ['HUD/菜单设计', '信息层级清晰', '更像成熟产品'],
    heat: '2.5k',
    source: 'omer-metin/skills-for-antigravity',
    sourceUrl: 'https://github.com/omer-metin/skills-for-antigravity',
    install: 'npx skills add https://github.com/omer-metin/skills-for-antigravity --skill game-ui-design',
    note: ''
  },
  {
    no: '06',
    name: 'game-design-theory',
    category: '游戏设计理论',
    description: '聚焦玩法设计、数值循环和留存机制的理论基础',
    highlights: ['核心循环拆解', '关卡节奏', '成长与奖励机制'],
    heat: '1.8k',
    source: 'pluginagentmarketplace/custom-plugin-game-developer',
    sourceUrl: 'https://github.com/pluginagentmarketplace/custom-plugin-game-developer',
    install:
      'npx skills add https://github.com/pluginagentmarketplace/custom-plugin-game-developer --skill game-design-theory',
    note: ''
  },
  {
    no: '07',
    name: 'game-feel',
    category: '手感 / 反馈 / 打击感',
    description: '专注手感、反馈与打击感的体验优化技能',
    highlights: ['震动 / 动效', '音效反馈', '命中停顿与粒子表现'],
    heat: '1.3k',
    source: 'gamedev-skills/awesome-gamedev-agent-skills',
    sourceUrl: 'https://github.com/gamedev-skills/awesome-gamedev-agent-skills',
    install: 'npx skills add https://github.com/gamedev-skills/awesome-gamedev-agent-skills --skill game-feel',
    note: ''
  },
  {
    no: '08',
    name: 'game-ui-ux',
    category: '游戏 UI / UX',
    description: '更偏用户体验的游戏 UI/UX 能力集合',
    highlights: ['新手引导', '路径优化', '减少误触与迷路'],
    heat: '1.3k',
    source: 'gamedev-skills/awesome-gamedev-agent-skills',
    sourceUrl: 'https://github.com/gamedev-skills/awesome-gamedev-agent-skills',
    install: 'npx skills add https://github.com/gamedev-skills/awesome-gamedev-agent-skills --skill game-ui-ux',
    note: ''
  },
  {
    no: '09',
    name: 'threejs-game-ui-designer',
    category: 'Three.js 游戏 UI',
    description: '把 Three.js 场景与游戏 UI 融合的前端技能',
    highlights: ['3D 场景叠加 UI', '轻量网页小游戏', '适合展示型项目'],
    heat: '1.2k',
    source: 'majidmanzarpour/threejs-game-skills',
    sourceUrl: 'https://github.com/majidmanzarpour/threejs-game-skills',
    install: 'npx skills add https://github.com/majidmanzarpour/threejs-game-skills --skill threejs-game-ui-designer',
    note: ''
  },
  {
    no: '10',
    name: 'develop-web-game',
    category: 'Web 小游戏开发',
    description: '面向 Web 端小游戏开发与发布的实用技能',
    highlights: ['浏览器适配', '资源优化', '上线门槛低'],
    heat: '1.0k',
    source: 'openai/skills',
    sourceUrl: 'https://github.com/openai/skills',
    install: 'npx skills add https://github.com/openai/skills --skill develop-web-game',
    note: ''
  },
  {
    no: '11',
    name: 'pixel-art-game-assets',
    category: '像素美术 / 游戏素材',
    description: '像素风小游戏常用角色、道具与场景素材设计技能',
    highlights: ['风格统一', '适合复古小游戏', '素材复用率高'],
    heat: '0.9k',
    source: '',
    sourceUrl: '',
    install: '',
    note: 'skills.sh 暂未检索到同名条目，可搜索 pixel-art 相关技能替代。'
  },
  {
    no: '12',
    name: 'procedural-level-design',
    category: '程序化关卡 / 地图生成',
    description: '面向程序化关卡与地图生成的玩法构建技能',
    highlights: ['提升可重玩性', '自动生成地图', '节省关卡制作时间'],
    heat: '0.8k',
    source: '',
    sourceUrl: '',
    install: '',
    note: 'skills.sh 暂未检索到同名条目，可搜索 procedural / roguelike 关卡生成相关技能替代。'
  }
];

/**
 * 构建自包含 HTML 交互预览
 * @returns {string} HTML 文本
 */
function buildHtmlDemo() {
  const skills = SKILL_ITEMS;
  // 交互预览内嵌压缩图（宽度 620），保证 HTML 小于 1MB 以通过服务端 MIME 嗅探
  const shots = SHOTS.map((shot, index) => ({
    name: shot.name,
    tag: shot.tag,
    detail: shot.detail,
    data: `data:image/jpeg;base64,${fs.readFileSync(path.join(ASSET_DIR, 'skill-demo-' + index + '.jpg')).toString('base64')}`
  }));
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>AI 开发小游戏 · 12 款游戏开发 Skill</title>
<style>
  *{box-sizing:border-box}
  html,body{margin:0;background:#0b1220;color:#eaf0ff;font-family:"PingFang SC","Microsoft YaHei",system-ui,sans-serif}
  body{padding:14px;line-height:1.5}
  .app{max-width:1100px;margin:0 auto;display:flex;flex-direction:column;gap:12px}
  header.top{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:10px;padding:14px 16px;border:1px solid rgba(255,255,255,.1);border-radius:16px;background:linear-gradient(135deg,rgba(255,122,26,.2),rgba(11,18,32,.92) 48%,rgba(79,124,255,.16))}
  .kicker{font-family:ui-monospace,Consolas,monospace;font-size:10px;letter-spacing:.14em;color:#9fb3d6;font-weight:700}
  h1{margin:4px 0 2px;font-size:clamp(22px,3.4vw,32px);line-height:1.1;letter-spacing:-.025em}
  h1 em{font-style:normal;color:#ff9a4d}
  .sub{margin:0;font-size:12px;color:#aebbd4}
  .chips{display:flex;flex-wrap:wrap;gap:6px}
  .chip{font-size:10.5px;padding:4px 9px;border-radius:999px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.06);color:#d0dbf2;white-space:nowrap}
  .tabs{display:flex;flex-wrap:wrap;gap:6px}
  .tab{padding:8px 13px;border-radius:10px;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.04);color:#cbd8f2;font:inherit;font-size:12px;cursor:pointer}
  .tab:hover{background:rgba(255,255,255,.09)}
  .tab.on{border-color:rgba(255,154,77,.8);background:rgba(255,122,26,.2);color:#fff;font-weight:650}
  .panel{display:none;padding:15px;border:1px solid rgba(255,255,255,.1);border-radius:16px;background:rgba(15,23,42,.75)}
  .panel.on{display:block}
  .toolbar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px}
  .ptitle{margin:0;font-size:14px}
  .psub{margin:2px 0 0;font-size:11px;color:#8fa2c2}
  .search{height:30px;min-width:200px;flex:0 1 300px;padding:0 10px;border:1px solid rgba(255,255,255,.14);border-radius:8px;background:#0c1424;color:#eaf0ff;font:inherit;font-size:11.5px;outline:none}
  .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:9px}
  .card{padding:11px 12px;border:1px solid rgba(255,255,255,.1);border-radius:11px;background:rgba(255,255,255,.035);display:flex;flex-direction:column;gap:6px}
  .card header{display:flex;align-items:flex-start;gap:8px}
  .no{flex:none;min-width:28px;height:23px;padding:0 6px;border-radius:7px;display:grid;place-items:center;background:rgba(255,122,26,.18);color:#ffb36b;font-family:ui-monospace,Consolas,monospace;font-size:10px;font-weight:700}
  .names{flex:1;min-width:0}
  .name{display:block;font-family:ui-monospace,Consolas,monospace;font-size:11.5px;font-weight:700;word-break:break-word}
  .cat{display:block;font-size:9.5px;color:#8fa2c2;margin-top:1px}
  .heat{flex:none;padding:2px 7px;border-radius:999px;background:rgba(255,179,107,.14);color:#ffc38a;font-size:10px;font-weight:700;white-space:nowrap}
  .desc{margin:0;font-size:11px;color:#b3c2da;line-height:1.55}
  .hls{display:flex;flex-wrap:wrap;gap:5px}
  .hls span{font-size:9.5px;padding:2px 7px;border-radius:999px;background:rgba(255,255,255,.06);color:#cbd8f2}
  .meta{margin-top:auto;padding-top:5px;border-top:1px dashed rgba(255,255,255,.12);display:flex;flex-direction:column;gap:5px}
  .src{display:flex;gap:6px;font-size:9.5px;color:#8fa2c2;min-width:0}
  .src a{color:#8fb0ff;text-decoration:none;font-family:ui-monospace,Consolas,monospace;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .src a:hover{text-decoration:underline}
  .cmd{display:flex;align-items:flex-start;gap:6px;padding:6px 7px;border-radius:8px;background:#08101f;border:1px solid rgba(255,255,255,.08)}
  .cmd code{flex:1;min-width:0;font-family:ui-monospace,Consolas,monospace;font-size:9.5px;color:#9dc0ff;line-height:1.5;word-break:break-all}
  .copy{flex:none;padding:3px 7px;border-radius:6px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.08);color:#e2e8f0;font:inherit;font-size:9px;cursor:pointer}
  .copy:hover{background:rgba(255,255,255,.16)}
  .note{margin:0;font-size:9.5px;color:#8195b4;line-height:1.5}
  .shots{display:grid;grid-template-columns:220px minmax(0,1fr);gap:12px}
  .shot-tabs{display:flex;flex-direction:column;gap:6px}
  .shot-tab{display:flex;flex-direction:column;gap:2px;padding:8px 9px;border-radius:9px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.04);color:#e2e8f0;text-align:left;font:inherit;cursor:pointer}
  .shot-tab b{font-size:10.5px;line-height:1.4}
  .shot-tab span{font-size:9px;color:#8fa2c2}
  .shot-tab.on{border-color:rgba(255,154,77,.8);background:rgba(255,122,26,.16)}
  .shot-stage{border:1px solid rgba(255,255,255,.14);border-radius:12px;overflow:hidden;background:#000}
  .shot-stage img{display:block;width:100%;height:auto;max-height:560px;object-fit:contain}
  .shot-cap{margin-top:8px;font-size:10.5px;color:#b3c2da;line-height:1.6}
  .shot-cap strong{color:#fff}
  .flows{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
  .flow{padding:12px;border-radius:11px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.035)}
  .flow h4{margin:0 0 5px;font-size:11.5px;color:#ffb36b}
  .flow p{margin:0 0 7px;font-size:10.5px;color:#b3c2da;line-height:1.65}
  .flow code{display:block;font-family:ui-monospace,Consolas,monospace;font-size:9.5px;color:#9dc0ff;line-height:1.6;white-space:pre-wrap;word-break:break-word}
  .foot{margin:0;font-size:10px;color:#7688a5;line-height:1.6}
  @media (max-width:820px){
    .shots,.flows{grid-template-columns:1fr}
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
      <div class="kicker">AI GAME DEV SKILLS · 12 PICKS</div>
      <h1>开发小游戏，<em>12 款游戏开发 Skill</em></h1>
      <p class="sub">从玩法生成、游戏引擎、多人联机，到 UI、手感、像素素材与程序化关卡</p>
    </div>
    <div class="chips">
      <span class="chip">12 个 Skill</span>
      <span class="chip">来源按 skills.sh 核对</span>
      <span class="chip">安装命令可复制</span>
    </div>
  </header>

  <nav class="tabs" id="tabs">
    <button type="button" class="tab on" data-panel="p1">Skill 速览</button>
    <button type="button" class="tab" data-panel="p2">原帖图卡</button>
    <button type="button" class="tab" data-panel="p3">组合工作流</button>
  </nav>

  <section class="panel on" id="p1">
    <div class="toolbar">
      <div><h2 class="ptitle">12 个游戏开发 Skill</h2><p class="psub">热度数值取自视频图卡；来源仓库与安装命令按 skills.sh 检索结果（2026-12-21）</p></div>
      <input class="search" id="search" type="search" placeholder="搜索名称 / 方向 / 亮点…" />
    </div>
    <div class="grid" id="grid"></div>
  </section>

  <section class="panel" id="p2">
    <div class="shots">
      <div class="shot-tabs" id="shotTabs"></div>
      <div>
        <div class="shot-stage"><img id="shotImg" alt="" /></div>
        <p class="shot-cap" id="shotCap"></p>
      </div>
    </div>
  </section>

  <section class="panel" id="p3">
    <div class="flows">
      <div class="flow"><h4>从零做一个可玩原型</h4><p>先用玩法工作流把规则跑通，再用通用开发与引擎技能搭骨架，最后调手感。</p><code>higgsfield-game-generation + game-developer + game-engine + game-feel</code></div>
      <div class="flow"><h4>做一个能联机的小游戏</h4><p>先把核心玩法做成可运行原型，再接入房间匹配、状态同步与断线处理。</p><code>develop-web-game + multiplayer-game + game-ui-ux</code></div>
      <div class="flow"><h4>把界面做得像成熟产品</h4><p>用 UI 设计技能定 HUD / 菜单与信息层级，需要 3D 场景时叠加 Three.js UI。</p><code>game-ui-design + game-ui-ux + threejs-game-ui-designer</code></div>
      <div class="flow"><h4>让关卡更耐玩、素材更统一</h4><p>用设计理论拆核心循环，用程序化关卡提升重玩性，像素素材保持视觉统一。</p><code>game-design-theory + procedural-level-design + pixel-art-game-assets</code></div>
    </div>
  </section>

  <p class="foot">内容依据抖音 @AISolo大西瓜 图文《AI开发小游戏，12款游戏开发Skill》（2026-10-13）整理；来源与安装命令按 skills.sh 公开检索结果核对，第 11、12 项暂未检索到同名条目。</p>
</div>
<script>
  var SKILLS = ${JSON.stringify(skills)};
  var SHOTS = ${JSON.stringify(shots)};
  var tabs = document.getElementById('tabs');
  tabs.addEventListener('click', function (e) {
    var btn = e.target.closest('.tab');
    if (!btn) return;
    var id = btn.getAttribute('data-panel');
    Array.prototype.forEach.call(tabs.querySelectorAll('.tab'), function (x) { x.classList.toggle('on', x === btn); });
    Array.prototype.forEach.call(document.querySelectorAll('.panel'), function (p) { p.classList.toggle('on', p.id === id); });
  });
  document.addEventListener('click', function (e) {
    var btn = e.target.closest('.copy');
    if (!btn) return;
    var text = btn.getAttribute('data-copy') || '';
    var done = function () { btn.textContent = '已复制'; setTimeout(function () { btn.textContent = '复制命令'; }, 1200); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done).catch(function () { done(); });
    else done();
  });
  var grid = document.getElementById('grid');
  var search = document.getElementById('search');
  function renderSkills() {
    var q = search.value.trim().toLowerCase();
    grid.innerHTML = '';
    SKILLS.filter(function (s) {
      if (!q) return true;
      return [s.no, s.name, s.category, s.description, s.highlights.join(' '), s.source].join(' ').toLowerCase().indexOf(q) >= 0;
    }).forEach(function (s) {
      var card = document.createElement('article');
      card.className = 'card';
      var head = document.createElement('header');
      var no = document.createElement('span'); no.className = 'no'; no.textContent = s.no;
      var names = document.createElement('div'); names.className = 'names';
      var name = document.createElement('span'); name.className = 'name'; name.textContent = s.name;
      var cat = document.createElement('span'); cat.className = 'cat'; cat.textContent = s.category;
      names.appendChild(name); names.appendChild(cat);
      var heat = document.createElement('span'); heat.className = 'heat'; heat.textContent = '★ ' + s.heat;
      head.appendChild(no); head.appendChild(names); head.appendChild(heat);
      var desc = document.createElement('p'); desc.className = 'desc'; desc.textContent = s.description;
      var hls = document.createElement('div'); hls.className = 'hls';
      s.highlights.forEach(function (h) { var sp = document.createElement('span'); sp.textContent = h; hls.appendChild(sp); });
      card.appendChild(head); card.appendChild(desc); card.appendChild(hls);
      var meta = document.createElement('div'); meta.className = 'meta';
      if (s.sourceUrl) {
        var src = document.createElement('div'); src.className = 'src';
        var lab = document.createElement('span'); lab.textContent = '来源';
        var a = document.createElement('a'); a.href = s.sourceUrl; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = s.source;
        src.appendChild(lab); src.appendChild(a); meta.appendChild(src);
      }
      if (s.install) {
        var cmd = document.createElement('div'); cmd.className = 'cmd';
        var code = document.createElement('code'); code.textContent = s.install;
        var btn = document.createElement('button'); btn.type = 'button'; btn.className = 'copy'; btn.textContent = '复制命令'; btn.setAttribute('data-copy', s.install);
        cmd.appendChild(code); cmd.appendChild(btn); meta.appendChild(cmd);
      }
      if (s.note) { var n = document.createElement('p'); n.className = 'note'; n.textContent = s.note; meta.appendChild(n); }
      card.appendChild(meta);
      grid.appendChild(card);
    });
  }
  search.addEventListener('input', renderSkills);
  renderSkills();

  var shotTabs = document.getElementById('shotTabs');
  var shotImg = document.getElementById('shotImg');
  var shotCap = document.getElementById('shotCap');
  var activeShot = 0;
  SHOTS.forEach(function (s, i) {
    var btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'shot-tab';
    var b = document.createElement('b'); b.textContent = s.name;
    var sp = document.createElement('span'); sp.textContent = s.tag;
    btn.appendChild(b); btn.appendChild(sp);
    btn.addEventListener('click', function () { activeShot = i; renderShot(); });
    shotTabs.appendChild(btn);
  });
  function renderShot() {
    Array.prototype.forEach.call(shotTabs.querySelectorAll('.shot-tab'), function (el, i) { el.classList.toggle('on', i === activeShot); });
    var s = SHOTS[activeShot];
    shotImg.src = s.data; shotImg.alt = s.name;
    shotCap.innerHTML = '<strong>' + s.name + '</strong> · ' + s.tag + ' — ' + s.detail;
  }
  renderShot();
</script>
</body>
</html>`;
}

/** 自包含 HTML 封面：6 张图卡拼贴 + 深色叠层 */
const COVER_HTML = buildScreenshotCover({
  imagePath: new URL('./assets/ai-game-skills/skills-cover-collage.jpg', import.meta.url),
  imagePosition: 'center',
  kicker: 'AI GAME DEV SKILLS · 12 PICKS',
  titleHtml: '开发小游戏<br><em>12 款游戏开发 Skill</em>',
  subtitle: '从玩法生成、游戏引擎、多人联机，到 UI、手感、像素素材与程序化关卡',
  tags: [
    { label: '榜首', value: 'higgsfield-game-generation 26.1k' },
    { label: '来源', value: 'skills.sh 检索核对' },
    { label: '12 个', value: '游戏开发 Skill' }
  ],
  accent: '#ffb36b',
  shade: 'rgba(8,12,22,.96)',
  footerLeft: '12 GAME DEV SKILLS · 10 SOURCES VERIFIED',
  footerRight: '@AISolo大西瓜 · 2026-10-13'
});

export { SCREENSHOTS, SHOTS, SKILL_ITEMS, buildHtmlDemo, COVER_HTML };

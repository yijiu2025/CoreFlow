/**
 * 6 种底部导航动效的自包含 HTML 交互演示构建器 + 封面构建
 *
 * 每个模式使用同一套「山外」户外 App 手机壳与 4 项底部导航（首页 / 发现 / 收藏 / 我的），
 * 分别实现：弹球落槽 / 伸缩展签 / 双线合框 / 机械翻牌 / 滑动放大 / 再点回顶。
 * 零外链、无外部请求，可直接在 vault media-block iframe 中运行。
 *
 * @author yijiu2025
 * @since 2026-12-22
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildScreenshotCover } from './cover-builder.mjs';
import { EFFECTS, VIDEO_NOTE } from './nav-effects-data.mjs';

const ASSET_DIR = fileURLToPath(new URL('./assets/nav-effects/', import.meta.url));

function getShots(key) {
  return EFFECTS[key].screenshots.map(shot => ({
    ...shot,
    buffer: fs.readFileSync(path.join(ASSET_DIR, shot.file))
  }));
}

function buildCover(key) {
  const e = EFFECTS[key];
  return buildScreenshotCover({
    imagePath: new URL(`./assets/nav-effects/${e.screenshots[0].file}`, import.meta.url),
    imagePosition: 'center',
    kicker: `BOTTOM NAVIGATION · CASE ${e.no} / 06`,
    titleHtml: `${e.slug}<br><em>${e.en}</em>`,
    subtitle: e.summary.slice(0, 82),
    tags: [
      { label: '动效', value: e.motion.duration },
      { label: '触发', value: '点击 / 拖动' },
      { label: '模式', value: `${e.no} / 06` }
    ],
    accent: e.accent,
    shade: 'rgba(7,10,18,.95)',
    footerLeft: '6 BOTTOM NAV EFFECTS · AI PROMPT',
    footerRight: '@林逸AIGC · 2026-12-13'
  });
}

const ICONS = {
  home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11.5 12 4l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/></svg>',
  compass:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5z"/></svg>',
  bookmark:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 4h12v16l-6-4-6 4z"/></svg>',
  user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg>',
  arrowUp:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5m0 0-6 6m6-6 6 6"/></svg>'
};

const TABS = [
  {
    name: '首页',
    icon: ICONS.home,
    title: '星野之夜',
    sub: '星空观测 · 边境',
    meta: '8.5 km · 782 m',
    bg: 'linear-gradient(160deg,#2a2352,#5b4bba 45%,#1c2238)'
  },
  {
    name: '发现',
    icon: ICONS.compass,
    title: '雪山之径',
    sub: '高山草甸 · 进阶',
    meta: '12.4 km · 638 m',
    bg: 'linear-gradient(160deg,#3d6b8a,#a5c6d8 50%,#2f4d3c)'
  },
  {
    name: '收藏',
    icon: ICONS.bookmark,
    title: '山间营地',
    sub: '林间营地 · 适中',
    meta: '4.2 km · 231 m',
    bg: 'linear-gradient(160deg,#1f4a3a,#2f8f5b 40%,#b06c2e)'
  },
  {
    name: '我的',
    icon: ICONS.user,
    title: '海边小镇',
    sub: '沿海公路 · 轻松',
    meta: '6.9 km · 112 m',
    bg: 'linear-gradient(160deg,#6e8ea2,#c7d9d8 45%,#4a6b58)'
  }
];

const SHARED_CSS = `
  *{box-sizing:border-box}
  html,body{margin:0;background:#0b1018;color:#e9eef8;font-family:"PingFang SC","Microsoft YaHei",system-ui,sans-serif}
  body{padding:14px;line-height:1.5}
  .app{max-width:1080px;margin:0 auto;display:flex;flex-direction:column;gap:12px}
  header.top{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:10px;padding:14px 16px;border:1px solid rgba(255,255,255,.1);border-radius:16px;background:linear-gradient(135deg,rgba(255,255,255,.06),rgba(9,14,24,.92))}
  .kicker{font-family:ui-monospace,Consolas,monospace;font-size:10px;letter-spacing:.13em;color:#8fa3c2;font-weight:700}
  h1{margin:4px 0 2px;font-size:clamp(22px,3.4vw,32px);line-height:1.1;letter-spacing:-.03em}
  h1 em{font-style:normal;color:var(--accent)}
  .sub{margin:0;font-size:12px;color:#aebbd4;max-width:760px}
  .case{font-family:ui-monospace,Consolas,monospace;font-size:1.6rem;font-weight:800;color:var(--accent);line-height:1}
  .stage{display:grid;place-items:center;padding:16px;border-radius:18px;border:1px solid rgba(255,255,255,.1);background:radial-gradient(circle at 50% 0%,rgba(79,124,255,.12),transparent 60%),#0f1421}
  .phone{width:min(100%,330px);border-radius:40px;border:1px solid rgba(255,255,255,.18);background:#070a12;padding:9px;box-shadow:0 26px 60px -30px rgba(0,0,0,.9)}
  .screen{position:relative;border-radius:31px;overflow:hidden;background:#101524;min-height:500px;display:flex;flex-direction:column}
  .status{display:flex;justify-content:space-between;align-items:center;padding:9px 16px 4px;font-size:8px;color:#cfd6e6;font-weight:600}
  .cam{width:36px;height:12px;border-radius:999px;background:#05070c;margin:0 auto}
  .content{flex:1;padding:4px 12px 0;display:flex;flex-direction:column;gap:7px;min-height:0}
  .brand-row{display:flex;justify-content:space-between;font-size:9px;color:#cfd6e6}
  .photo{height:172px;border-radius:16px;position:relative;overflow:hidden;transition:background 420ms ease;flex:none}
  .photo::after{content:"";position:absolute;inset:0;background:radial-gradient(circle at 72% 26%,rgba(255,255,255,.25),transparent 45%),linear-gradient(0deg,rgba(5,8,16,.55),transparent 55%)}
  .photo-tag{position:absolute;right:9px;top:9px;z-index:1;padding:2px 7px;border-radius:999px;background:rgba(8,12,22,.55);color:#e7edf9;font-size:8px;border:1px solid rgba(255,255,255,.22)}
  .screen-title{margin:0;font-size:17px;font-weight:800;color:#fff;letter-spacing:-.02em;transition:opacity 180ms ease}
  .screen-sub{margin:0;font-size:9px;color:#9fb0c6}
  .screen-meta{font-size:9.5px;color:#dbe4f5;display:flex;gap:10px;align-items:center}
  .screen-meta span{display:flex;flex-direction:column;color:#8fa3c2;font-size:7.5px}
  .screen-meta b{color:#f2f6ff;font-size:11px;margin-top:1px}
  .nav-area{position:relative;padding:8px 10px 13px;flex:none}
  .prompt{padding:14px;border:1px solid rgba(255,255,255,.1);border-radius:16px;background:rgba(15,23,42,.72);display:flex;flex-direction:column;gap:9px}
  .prompt-card{padding:12px 13px;border-radius:12px;border:1px solid color-mix(in srgb,var(--accent) 45%,rgba(255,255,255,.12));background:linear-gradient(135deg,rgba(255,255,255,.045),rgba(11,16,24,.8));display:flex;flex-direction:column;gap:6px}
  .prompt-card .lbl{display:flex;justify-content:space-between;gap:8px;font-family:ui-monospace,Consolas,monospace;font-size:9px;letter-spacing:.08em;color:var(--accent)}
  .prompt-card p{margin:0;font-size:12px;line-height:1.75;color:#e2e9f6}
  .copy{align-self:flex-start;padding:5px 10px;border-radius:999px;border:1px solid color-mix(in srgb,var(--accent) 50%,rgba(255,255,255,.15));background:color-mix(in srgb,var(--accent) 16%,transparent);color:#fff;font:inherit;font-size:10.5px;cursor:pointer}
  .copy:hover{background:color-mix(in srgb,var(--accent) 26%,transparent)}
  .wrong{padding:11px 13px;border-radius:12px;border:1px solid rgba(255,90,110,.35);background:rgba(120,20,36,.16);font-size:11px;color:#f3c6cd;line-height:1.65}
  .wrong b{display:block;font-family:ui-monospace,Consolas,monospace;font-size:9px;letter-spacing:.08em;color:#ff8fa2;margin-bottom:4px}
  .wrong em{display:block;font-style:normal;color:#fff;font-weight:650;margin-bottom:2px}
  .foot{margin:0;font-size:10px;color:#7688a5;line-height:1.6}
  .tip{margin:0;text-align:center;font-size:10px;color:#8fa3c2}
  /* 通用 4 项导航 */
  .nav{position:relative;display:flex;align-items:center;border-radius:999px;background:#f6f2ea;padding:6px;height:54px;user-select:none;-webkit-user-select:none}
  .nav-item{position:relative;flex:1;display:flex;align-items:center;justify-content:center;gap:5px;height:42px;border-radius:999px;color:#555d6d;cursor:pointer;background:none;border:0;font:inherit;padding:0;min-width:0;overflow:hidden;transition:flex 380ms cubic-bezier(.16,1,.3,1),background 260ms ease,color 220ms ease}
  .nav-item svg{width:20px;height:20px;flex:none;display:block}
  .nav-item .lbl{max-width:0;opacity:0;overflow:hidden;white-space:nowrap;font-size:11px;font-weight:700;transition:max-width 380ms cubic-bezier(.16,1,.3,1),opacity 180ms ease}
  .nav-item.active{flex:2.15;background:linear-gradient(135deg,#f8cf7b,#e9a646);color:#2a1c08}
  .nav-item.active .lbl{max-width:52px;opacity:1;transition-delay:160ms}
  .nav-item:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
  /* 01 弹球 */
  .navbd .nav-item .ico{display:grid;place-items:center;transition:opacity 80ms;}
  .navbd .nav-item.active .ico{opacity:0}
  .ball{position:absolute;top:0;left:0;width:38px;height:38px;border-radius:50%;background:#0f1422;border:2px solid var(--accent);display:grid;place-items:center;color:#f7f9ff;z-index:5;pointer-events:none;will-change:transform;box-shadow:0 6px 12px -6px rgba(0,0,0,.7)}
  .ball svg{width:19px;height:19px}
  .ball.squash{animation:squash 260ms cubic-bezier(.34,1.56,.64,1)}
  @keyframes squash{0%{scale:1.28 .74}55%{scale:.92 1.12}100%{scale:1 1}}
  .navbd .nav-item.active::after{content:"";position:absolute;left:50%;bottom:4px;width:22px;height:5px;margin-left:-11px;border-radius:50%;background:rgba(15,20,34,.22);filter:blur(1px)}
  /* 02 伸缩展签 */
  .navexp{background:#1c2230;border:1px solid rgba(255,255,255,.1)}
  .navexp .nav-item{color:#aebbd4}
  .navexp .nav-item.active{background:linear-gradient(135deg,#f4c96f,#e2a13e);color:#2a1c08}
  /* 03 双线合框 */
  .navsf{background:#141a28;border:1px solid rgba(255,255,255,.14);color:#9fb0c6}
  .navsf .nav-item{color:#9fb0c6;flex:1}
  .navsf .nav-item.active{flex:1;background:transparent;color:var(--accent)}
  .navsf .nav-item.active svg{fill:currentColor}
  .sf-frame{position:absolute;top:0;bottom:0;left:0;border:1.6px solid var(--accent);border-radius:14px;opacity:0;pointer-events:none;transition:opacity 160ms ease;z-index:2}
  .sf-line{position:absolute;height:1.8px;background:var(--accent);border-radius:999px;opacity:0;pointer-events:none;z-index:3;transition:left 280ms cubic-bezier(.16,1,.3,1),width 280ms cubic-bezier(.16,1,.3,1),opacity 120ms ease}
  .sf-line.bottom{transition-delay:80ms}
  /* 04 机械翻牌 */
  .navflip{background:transparent;border:0;padding:0;gap:8px;height:58px}
  .flip-item{position:relative;flex:1;height:52px;border-radius:11px;overflow:hidden;perspective:420px;cursor:pointer;border:0;padding:0;background:transparent;transform-style:preserve-3d}
  .flip-half{position:absolute;left:0;width:100%;height:50%;overflow:hidden;display:flex;align-items:center;justify-content:center;background:#f2ede4;color:#3a4150;transition:background 200ms ease,box-shadow 200ms ease;backface-visibility:hidden}
  .flip-top{top:0;transform-origin:center bottom;border-radius:11px 11px 0 0;box-shadow:inset 0 -1px 0 rgba(0,0,0,.08)}
  .flip-bottom{top:50%;transform-origin:center top;border-radius:0 0 11px 11px;background:#e7e1d6}
  .flip-layer{position:absolute;left:0;width:100%;height:52px;display:flex;align-items:center;justify-content:center;gap:4px;font-size:11px;font-weight:700}
  .flip-top .flip-layer{top:0}
  .flip-bottom .flip-layer{bottom:0}
  .flip-layer svg{width:20px;height:20px}
  .flip-layer .txt{display:none}
  .flip-item.active .flip-half{background:linear-gradient(135deg,#f6c766,#e5a53d);color:#2a1c08}
  .flip-item.active .flip-bottom{background:linear-gradient(135deg,#e3ad4a,#d3902c)}
  .flip-item.active .flip-layer svg{display:none}
  .flip-item.active .flip-layer .txt{display:inline}
  /* 05 滑动放大 */
  .navswipe{background:#f6f2ea;padding:6px 4px}
  .navswipe .nav-item{flex:1;overflow:visible;transition:transform 180ms cubic-bezier(.16,1,.3,1),color 180ms ease}
  .navswipe .nav-item svg{transition:inherit}
  .navswipe .nav-item.active{background:transparent;color:var(--accent);flex:1}
  .swipe-bubble{position:absolute;bottom:calc(100% + 8px);left:0;transform:translateX(-50%);padding:4px 9px;border-radius:999px;background:#1b2230;color:#fff;font-size:9.5px;font-weight:650;white-space:nowrap;opacity:0;pointer-events:none;transition:opacity 120ms ease;z-index:6}
  .swipe-bubble.show{opacity:1}
  /* 06 再点回顶 */
  .navtop{background:linear-gradient(135deg,#1a2030,#0f1422);border:1px solid rgba(255,255,255,.12);color:#9fb0c6}
  .navtop .nav-item{color:#9fb0c6;flex:1;overflow:visible}
  .navtop .nav-item.active{background:transparent;color:var(--accent);flex:1}
  .scroll{height:292px;overflow-y:auto;padding:0 12px;scrollbar-width:none}
  .scroll::-webkit-scrollbar{display:none}
  .scroll-head{padding:8px 0 4px}
  .scroll-head h3{margin:0 0 2px;font-size:14px;color:#fff}
  .scroll-list{display:flex;flex-direction:column;gap:8px;padding-bottom:14px}
  .scroll-card{display:flex;gap:8px;padding:8px;border-radius:12px;background:#171d2c;border:1px solid rgba(255,255,255,.08)}
  .scroll-thumb{width:58px;height:44px;border-radius:9px;flex:none;background:linear-gradient(135deg,#6ea3b8,#2e5f54)}
  .scroll-card b{display:block;font-size:10.5px;color:#f2f6ff;margin-bottom:2px}
  .scroll-card small{display:block;font-size:8.5px;color:#8fa3c2;line-height:1.5}
  .top-ico-wrap{position:relative;width:24px;height:24px;display:grid;place-items:center;flex:none}
  .top-ico-wrap .ico{position:absolute;transition:transform 260ms cubic-bezier(.16,1,.3,1),opacity 200ms ease}
  .top-ico-wrap .arrow{position:absolute;opacity:0;transform:translateY(12px);transition:transform 260ms cubic-bezier(.16,1,.3,1),opacity 200ms ease;display:grid;place-items:center}
  .top-ico-wrap .arrow svg{width:19px;height:19px}
  .top-ring{position:absolute;inset:-3px;width:30px;height:30px;transform:rotate(-90deg);pointer-events:none}
  .top-ring circle{fill:none;stroke-width:2}
  .top-ring .bg{stroke:rgba(255,255,255,.14)}
  .top-ring .fg{stroke:currentColor;stroke-linecap:round;stroke-dasharray:88;stroke-dashoffset:88}
  .navtop .nav-item.top-mode .top-ico-wrap .ico{transform:translateY(-16px);opacity:0}
  .navtop .nav-item.top-mode .top-ico-wrap .arrow{transform:none;opacity:1}
  @media (prefers-reduced-motion:reduce){
    .nav-item,.nav-item .lbl,.photo,.flip-half,.top-ico-wrap .ico,.top-ico-wrap .arrow{transition-duration:80ms!important}
    .ball.squash{animation:none}
  }
`;

function phoneShell(navHtml, contentHtml = '', extra = '') {
  return `<div class="stage"><div class="phone"><div class="screen">
    <div class="status"><span>9:41</span><span class="cam"></span><span>5G ▮▮▮</span></div>
    <div class="content" id="content">
      <div class="brand-row"><span>△ 山外</span><span id="pageTabName">首页</span></div>
      ${
        contentHtml ||
        `<div class="photo" id="photo"><span class="photo-tag" id="photoTag">1 / 6</span></div>
      <h3 class="screen-title" id="pageTitle">星野之夜</h3>
      <p class="screen-sub" id="pageSub">星空观测 · 边境</p>
      <div class="screen-meta"><span>路线<b id="metaDist">8.5 km</b></span><span>爬升<b id="metaUp">782 m</b></span></div>`
      }
    </div>
    <div class="nav-area" id="navArea">${navHtml}${extra}</div>
  </div></div></div>`;
}

function promptBlock(e) {
  return `<div class="prompt" style="--accent:${e.accent}">
    <div class="prompt-card"><div class="lbl"><span>AI 描述词 · 视频原文 · 复制即用</span><span>PROMPT ${e.no}</span></div><p>${e.prompt}</p><button type="button" class="copy" id="copyPrompt">复制提示词</button></div>
    <div class="wrong"><b>常见写法 · 效果平平</b><em>「${e.wrongQuote}」</em><span>→ ${e.wrongResult}。${e.wrongDetail}</span></div>
  </div>`;
}

function commonHead(key) {
  const e = EFFECTS[key];
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><title>${e.title} · 交互演示</title><style>${SHARED_CSS}</style></head><body>
  <div class="app" style="--accent:${e.accent}">
    <header class="top"><div><div class="kicker">BOTTOM NAVIGATION · AI PROMPT SERIES</div><h1>${e.slug} <em>${e.en}</em></h1><p class="sub">${e.summary}</p></div><div class="case">${e.no}/06</div></header>`;
}

const COMMON_SCRIPT = `
  var PROMPT = __PROMPT__;
  var $ = function (id) { return document.getElementById(id); };
  var active = 0;
  var TABS = __TABS__;
  $('copyPrompt').addEventListener('click', function () {
    var btn = this;
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(PROMPT).catch(function () {});
    btn.textContent = '已复制'; setTimeout(function () { btn.textContent = '复制提示词'; }, 1200);
  });
  function setPage(i) {
    active = i;
    var t = TABS[i];
    if ($('pageTabName')) $('pageTabName').textContent = t.name;
    if ($('photo')) $('photo').style.background = t.bg;
    if ($('pageTitle')) $('pageTitle').textContent = t.title;
    if ($('pageSub')) $('pageSub').textContent = t.sub;
    if ($('metaDist')) $('metaDist').textContent = t.meta.split(' · ')[0];
    if ($('metaUp')) $('metaUp').textContent = t.meta.split(' · ')[1] || '';
  }
`;

function tabsJs() {
  return JSON.stringify(TABS.map(t => ({ name: t.name, title: t.title, sub: t.sub, meta: t.meta, bg: t.bg })));
}

function buildBallDrop() {
  const e = EFFECTS['ball-drop'];
  const navItems = TABS.map(
    (t, i) =>
      `<button type="button" class="nav-item${i === 0 ? ' active' : ''}" data-i="${i}" aria-label="${t.name}"><span class="ico">${t.icon}</span></button>`
  ).join('');
  return `${commonHead('ball-drop')}
  ${phoneShell(`<nav class="nav navbd" id="nav" aria-label="底部导航">${navItems}<span class="ball" id="ball">${ICONS.home}</span></nav>`, '', '<p class="tip">点击导航项：圆球沿抛物线跃向目标，落地时凹槽下沉并压扁回弹</p>')}
  ${promptBlock(e)}
  <p class="foot">${VIDEO_NOTE} · 提示词按视频画面原文录入；交互演示为本地实现。</p></div>
  <script>${COMMON_SCRIPT.replace('__PROMPT__', JSON.stringify(e.prompt)).replace('__TABS__', tabsJs())}
  var nav = $('nav'), ball = $('ball');
  var anim = null, ballX = 0, ballY = 0, currentIdx = 0;
  function itemCenter(i) {
    var item = nav.querySelector('.nav-item[data-i="' + i + '"]');
    var nr = nav.getBoundingClientRect(), ir = item.getBoundingClientRect();
    return { x: ir.left - nr.left + ir.width / 2, y: ir.top - nr.top + ir.height / 2 };
  }
  function placeBall(x, y) { ball.style.transform = 'translate(' + x + 'px,' + y + 'px)'; ballX = x; ballY = y; }
  function initBall() { var c = itemCenter(0); placeBall(c.x - 19, c.y - 19); }
  function launch(to) {
    if (to === currentIdx) return;
    if (anim) cancelAnimationFrame(anim);
    var navRect = nav.getBoundingClientRect();
    var startX = ballX + 19, startY = ballY + 19;
    var end = itemCenter(to);
    var fromIdx = currentIdx;
    var t0 = performance.now(), dur = 480;
    var oldItem = nav.querySelector('.nav-item[data-i="' + fromIdx + '"]');
    var newItem = nav.querySelector('.nav-item[data-i="' + to + '"]');
    oldItem.classList.add('active');
    ball.classList.remove('squash');
    function frame(now) {
      var p = Math.min(1, (now - t0) / dur);
      var x = startX + (end.x - startX) * p;
      var y = startY + (end.y - startY) * p - 58 * 4 * p * (1 - p);
      placeBall(x - 19, y - 19);
      if (p >= 0.5 && ball.dataset.face !== String(to)) { ball.dataset.face = String(to); ball.innerHTML = TABS[to].icon; }
      if (p < 1) { anim = requestAnimationFrame(frame); return; }
      anim = null;
      oldItem.classList.remove('active');
      newItem.classList.add('active');
      currentIdx = to;
      setPage(to);
      ball.classList.remove('squash'); void ball.offsetWidth; ball.classList.add('squash');
      var c = itemCenter(to); placeBall(c.x - 19, c.y - 19);
    }
    anim = requestAnimationFrame(frame);
  }
  nav.querySelectorAll('.nav-item').forEach(function (btn) {
    btn.addEventListener('click', function () { launch(Number(btn.getAttribute('data-i'))); });
  });
  initBall();
  window.addEventListener('resize', function () { var c = itemCenter(currentIdx); placeBall(c.x - 19, c.y - 19); });
  </script></body></html>`;
}

function buildExpandingTab() {
  const e = EFFECTS['expanding-tab'];
  const navItems = TABS.map(
    (t, i) =>
      `<button type="button" class="nav-item${i === 0 ? ' active' : ''}" data-i="${i}"><span class="ico">${t.icon}</span><span class="lbl">${t.name}</span></button>`
  ).join('');
  return `${commonHead('expanding-tab')}
  ${phoneShell(`<nav class="nav navexp" id="nav" aria-label="底部导航">${navItems}</nav>`, '', '<p class="tip">点击另一项：旧文字先淡出，旧项收窄多少新项就展开多少，新项过半再显字</p>')}
  ${promptBlock(e)}
  <p class="foot">${VIDEO_NOTE} · 提示词按视频画面原文录入；交互演示为本地实现。</p></div>
  <script>${COMMON_SCRIPT.replace('__PROMPT__', JSON.stringify(e.prompt)).replace('__TABS__', tabsJs())}
  var nav = $('nav');
  nav.querySelectorAll('.nav-item').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var i = Number(btn.getAttribute('data-i'));
      if (i === active) return;
      nav.querySelectorAll('.nav-item').forEach(function (b) { b.classList.toggle('active', b === btn); });
      setPage(i);
    });
  });
  </script></body></html>`;
}

function buildSplitFrame() {
  const e = EFFECTS['split-frame'];
  const navItems = TABS.map(
    (t, i) =>
      `<button type="button" class="nav-item${i === 0 ? ' active' : ''}" data-i="${i}"><span class="ico">${t.icon}</span></button>`
  ).join('');
  const nav = `<nav class="nav navsf" id="nav" aria-label="底部导航">${navItems}<span class="sf-frame" id="sfFrame"></span><span class="sf-line top" id="sfTop"></span><span class="sf-line bottom" id="sfBottom"></span></nav>`;
  return `${commonHead('split-frame')}
  ${phoneShell(nav, '', '<p class="tip">点击另一项：旧方框断开，上下两条线滑向目标，先到的等齐后合拢成新框，目标图标填色</p>')}
  ${promptBlock(e)}
  <p class="foot">${VIDEO_NOTE} · 提示词按视频画面原文录入；交互演示为本地实现。</p></div>
  <script>${COMMON_SCRIPT.replace('__PROMPT__', JSON.stringify(e.prompt)).replace('__TABS__', tabsJs())}
  var nav = $('nav'), frame = $('sfFrame'), lineTop = $('sfTop'), lineBottom = $('sfBottom');
  var busy = false;
  function itemRect(i) {
    var item = nav.querySelector('.nav-item[data-i="' + i + '"]');
    var nr = nav.getBoundingClientRect(), ir = item.getBoundingClientRect();
    return { left: ir.left - nr.left + 2, top: ir.top - nr.top - 2, width: ir.width - 4, height: ir.height + 4 };
  }
  function placeFrame(i, show) {
    var r = itemRect(i);
    frame.style.left = r.left + 'px'; frame.style.top = r.top + 'px';
    frame.style.width = r.width + 'px'; frame.style.height = r.height + 'px';
    frame.style.opacity = show ? '1' : '0';
  }
  function moveTo(i) {
    if (i === active || busy) return;
    busy = true;
    var from = itemRect(active), to = itemRect(i);
    frame.style.opacity = '0';
    lineTop.style.transition = 'none'; lineBottom.style.transition = 'none';
    lineTop.style.left = from.left + 'px'; lineTop.style.width = from.width + 'px'; lineTop.style.top = (from.top + 1) + 'px'; lineTop.style.opacity = '1';
    lineBottom.style.left = from.left + 'px'; lineBottom.style.width = from.width + 'px'; lineBottom.style.top = (from.top + from.height - 3) + 'px'; lineBottom.style.opacity = '1';
    void lineTop.offsetWidth;
    lineTop.style.transition = ''; lineBottom.style.transition = '';
    requestAnimationFrame(function () {
      lineTop.style.left = to.left + 'px'; lineTop.style.width = to.width + 'px';
      lineBottom.style.left = to.left + 'px'; lineBottom.style.width = to.width + 'px';
    });
    setTimeout(function () {
      lineTop.style.opacity = '0'; lineBottom.style.opacity = '0';
      nav.querySelectorAll('.nav-item').forEach(function (b, idx) { b.classList.toggle('active', idx === i); });
      placeFrame(i, true);
      setPage(i);
      busy = false;
    }, 440);
  }
  nav.querySelectorAll('.nav-item').forEach(function (btn) {
    btn.addEventListener('click', function () { moveTo(Number(btn.getAttribute('data-i'))); });
  });
  requestAnimationFrame(function () { placeFrame(0, true); });
  window.addEventListener('resize', function () { placeFrame(active, true); });
  </script></body></html>`;
}

function buildFlipTab() {
  const e = EFFECTS['flip-tab'];
  const navItems = TABS.map(
    (t, i) =>
      `<button type="button" class="flip-item${i === 0 ? ' active' : ''}" data-i="${i}" aria-label="${t.name}"><span class="flip-half flip-top"><span class="flip-layer">${t.icon}<span class="txt">${t.name}</span></span></span><span class="flip-half flip-bottom"><span class="flip-layer">${t.icon}<span class="txt">${t.name}</span></span></span></button>`
  ).join('');
  return `${commonHead('flip-tab')}
  ${phoneShell(`<nav class="nav navflip" id="nav" aria-label="底部导航">${navItems}</nav>`, '', '<p class="tip">点击另一项：目标上半片绕水平中缝向下翻，最薄时换面，下半片接住新文字；旧项反向翻回</p>')}
  ${promptBlock(e)}
  <p class="foot">${VIDEO_NOTE} · 提示词按视频画面原文录入；交互演示为本地实现。</p></div>
  <script>${COMMON_SCRIPT.replace('__PROMPT__', JSON.stringify(e.prompt)).replace('__TABS__', tabsJs())}
  var nav = $('nav');
  function flipTo(item, toActive) {
    var top = item.querySelector('.flip-top');
    var bottom = item.querySelector('.flip-bottom');
    if (top.getAnimations) top.getAnimations().forEach(function (a) { a.cancel(); });
    if (bottom.getAnimations) bottom.getAnimations().forEach(function (a) { a.cancel(); });
    if (!top.animate) { item.classList.toggle('active', toActive); return; }
    var down = top.animate([{ transform: 'rotateX(0deg)' }, { transform: 'rotateX(-90deg)' }], { duration: 150, easing: 'ease-in', fill: 'forwards' });
    down.onfinish = function () {
      item.classList.toggle('active', toActive);
      top.animate([{ transform: 'rotateX(90deg)' }, { transform: 'rotateX(0deg)' }], { duration: 180, easing: 'cubic-bezier(.16,1,.3,1)' });
      bottom.animate([{ transform: 'translateY(0) scaleY(1)' }, { transform: 'translateY(2px) scaleY(.9)' }, { transform: 'none' }], { duration: 260, easing: 'ease-out' });
    };
  }
  nav.querySelectorAll('.flip-item').forEach(function (item) {
    item.addEventListener('click', function () {
      var i = Number(item.getAttribute('data-i'));
      if (i === active) return;
      var old = nav.querySelector('.flip-item[data-i="' + active + '"]');
      flipTo(old, false);
      flipTo(item, true);
      setPage(i);
    });
  });
  </script></body></html>`;
}

function buildSwipeZoom() {
  const e = EFFECTS['swipe-zoom'];
  const navItems = TABS.map(
    (t, i) =>
      `<button type="button" class="nav-item${i === 0 ? ' active' : ''}" data-i="${i}"><span class="ico">${t.icon}</span></button>`
  ).join('');
  const nav = `<nav class="nav navswipe" id="nav" aria-label="底部导航">${navItems}<span class="swipe-bubble" id="swipeBubble">首页</span></nav>`;
  return `${commonHead('swipe-zoom')}
  ${phoneShell(nav, '', '<p class="tip">在导航上按住并左右拖动：最近项上浮放大，两侧缩小，气泡跟随；松手才切页，拖出导航松手取消</p>')}
  ${promptBlock(e)}
  <p class="foot">${VIDEO_NOTE} · 提示词按视频画面原文录入；交互演示为本地实现。</p></div>
  <script>${COMMON_SCRIPT.replace('__PROMPT__', JSON.stringify(e.prompt)).replace('__TABS__', tabsJs())}
  var nav = $('nav'), bubble = $('swipeBubble');
  var items = Array.prototype.slice.call(nav.querySelectorAll('.nav-item'));
  var dragging = false, preview = -1, original = 0;
  function centers() {
    var nr = nav.getBoundingClientRect();
    return items.map(function (it) { var r = it.getBoundingClientRect(); return r.left - nr.left + r.width / 2; });
  }
  function resetItems() {
    items.forEach(function (it) { it.style.transform = ''; });
    items.forEach(function (it, i) { it.classList.toggle('active', i === original); });
    bubble.classList.remove('show');
  }
  function updatePreview(clientX) {
    var nr = nav.getBoundingClientRect();
    var x = Math.max(0, Math.min(nr.width, clientX - nr.left));
    var cs = centers();
    var nearest = 0, best = Infinity;
    cs.forEach(function (cx, i) { var d = Math.abs(cx - x); if (d < best) { best = d; nearest = i; } });
    preview = nearest;
    items.forEach(function (it, i) {
      var d = Math.abs(cs[i] - x);
      if (i === nearest) it.style.transform = 'translateY(-10px) scale(1.32)';
      else {
        var s = Math.max(0.82, 1.05 - d / 160);
        it.style.transform = 'scale(' + s.toFixed(2) + ')';
      }
    });
    bubble.textContent = TABS[nearest].name;
    bubble.style.left = Math.max(22, Math.min(nr.width - 22, x)) + 'px';
    bubble.classList.add('show');
  }
  nav.addEventListener('pointerdown', function (e) {
    if (e.button !== undefined && e.button !== 0) return;
    dragging = true; original = active;
    try { if (nav.setPointerCapture) nav.setPointerCapture(e.pointerId); } catch (err) {}
    updatePreview(e.clientX);
    e.preventDefault();
  });
  nav.addEventListener('pointermove', function (e) { if (dragging) updatePreview(e.clientX); });
  function finish(e) {
    if (!dragging) return;
    dragging = false;
    var nr = nav.getBoundingClientRect();
    var inside = e && e.clientX >= nr.left && e.clientX <= nr.right && e.clientY >= nr.top - 30 && e.clientY <= nr.bottom + 30;
    if (inside && preview >= 0) {
      original = preview;
      setPage(preview);
    }
    resetItems();
    bubble.classList.remove('show');
    preview = -1;
  }
  nav.addEventListener('pointerup', finish);
  nav.addEventListener('pointercancel', finish);
  nav.addEventListener('click', function (e) { e.preventDefault(); });
  nav.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      var next = Math.max(0, Math.min(3, active + (e.key === 'ArrowRight' ? 1 : -1)));
      original = next;
      nav.querySelectorAll('.nav-item').forEach(function (b, i) { b.classList.toggle('active', i === next); });
      setPage(next);
    }
  });
  </script></body></html>`;
}

function buildBackToTop() {
  const e = EFFECTS['back-to-top'];
  const cards = [
    ['观海码头', '1.4 km · 海风与渔船'],
    ['山岗远眺', '2.6 km · 俯瞰整个海湾'],
    ['落日海滩', '3.8 km · 日落前最佳'],
    ['海边小镇', '5.2 km · 咖啡与老书店'],
    ['灯塔步道', '6.4 km · 往返约两小时'],
    ['礁石潮池', '7.1 km · 退潮后可见'],
    ['旧船厂艺术区', '8.0 km · 周末市集'],
    ['海岸线尽头', '9.3 km · 终点观景台']
  ]
    .map(
      ([title, desc]) =>
        `<div class="scroll-card"><span class="scroll-thumb"></span><div><b>${title}</b><small>${desc}</small></div></div>`
    )
    .join('');
  const content = `<div class="scroll" id="scroll">
    <div class="scroll-head"><h3>海边小镇</h3><small style="font-size:8.5px;color:#8fa3c2">沿海公路 · 轻松 · 6.9 km · 112 m</small></div>
    <div class="scroll-list">${cards}</div>
  </div>`;
  const navItems = TABS.map((t, i) => {
    const inner =
      i === 0
        ? `<span class="top-ico-wrap"><span class="ico">${t.icon}</span><span class="arrow"><svg class="top-ring" viewBox="0 0 30 30"><circle class="bg" cx="15" cy="15" r="14"/><circle class="fg" id="topRingFg" cx="15" cy="15" r="14"/></svg>${ICONS.arrowUp}</span></span>`
        : `<span class="ico">${t.icon}</span>`;
    return `<button type="button" class="nav-item${i === 0 ? ' active' : ''}" data-i="${i}" aria-label="${t.name}">${inner}</button>`;
  }).join('');
  return `${commonHead('back-to-top')}
  ${phoneShell(`<nav class="nav navtop" id="nav" aria-label="底部导航">${navItems}</nav>`, content, '<p class="tip">列表向下滚超过一屏：当前项变成向上箭头；再点当前项平滑回顶，进度环随实际回滚画满；手动滑动立即打断</p>')}
  ${promptBlock(e)}
  <p class="foot">${VIDEO_NOTE} · 提示词按视频画面原文录入；交互演示为本地实现。</p></div>
  <script>${COMMON_SCRIPT.replace('__PROMPT__', JSON.stringify(e.prompt)).replace('__TABS__', tabsJs())}
  var scroll = $('scroll'), nav = $('nav');
  var ring = $('topRingFg');
  var C = 2 * Math.PI * 14;
  ring.style.strokeDasharray = C.toFixed(1);
  ring.style.strokeDashoffset = C.toFixed(1);
  var activeItem = nav.querySelector('.nav-item[data-i="0"]');
  var autoRaf = 0, autoStart = 0, autoFrom = 0, autoRunning = false;
  function setRing(p) { ring.style.strokeDashoffset = (C * (1 - Math.max(0, Math.min(1, p)))).toFixed(1); }
  function syncTopMode() {
    var canTop = scroll.scrollHeight > scroll.clientHeight + 40;
    var show = canTop && scroll.scrollTop > 60;
    activeItem.classList.toggle('top-mode', show);
    activeItem.setAttribute('aria-label', show ? '回到顶部' : '首页');
    if (!show && !autoRunning) setRing(0);
  }
  scroll.addEventListener('scroll', function () { if (!autoRunning) syncTopMode(); });
  syncTopMode();
  function interrupt() {
    if (!autoRunning) return;
    autoRunning = false;
    cancelAnimationFrame(autoRaf);
    setRing(0);
    syncTopMode();
  }
  scroll.addEventListener('wheel', interrupt, { passive: true });
  scroll.addEventListener('touchstart', interrupt, { passive: true });
  scroll.addEventListener('pointerdown', interrupt);
  function scrollToTop() {
    if (autoRunning) return;
    var from = scroll.scrollTop;
    if (from <= 0) return;
    autoRunning = true; autoFrom = from; autoStart = performance.now();
    var dur = 650;
    function frame(now) {
      if (!autoRunning) return;
      var p = Math.min(1, (now - autoStart) / dur);
      var eased = 1 - Math.pow(1 - p, 3);
      scroll.scrollTop = from * (1 - eased);
      setRing(p);
      if (p < 1) { autoRaf = requestAnimationFrame(frame); return; }
      autoRunning = false;
      scroll.scrollTop = 0;
      setRing(0);
      syncTopMode();
    }
    autoRaf = requestAnimationFrame(frame);
  }
  nav.querySelectorAll('.nav-item').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var i = Number(btn.getAttribute('data-i'));
      if (i === 0 && scroll.scrollTop > 0) { scrollToTop(); return; }
      if (i === 0) return;
      nav.querySelectorAll('.nav-item').forEach(function (b) { b.classList.toggle('active', b === btn); });
      activeItem = btn;
      scroll.scrollTop = 0;
      activeItem.classList.remove('top-mode');
      setPage(i);
    });
  });
  </script></body></html>`;
}

function buildNavDemo(key) {
  if (key === 'ball-drop') return buildBallDrop();
  if (key === 'expanding-tab') return buildExpandingTab();
  if (key === 'split-frame') return buildSplitFrame();
  if (key === 'flip-tab') return buildFlipTab();
  if (key === 'swipe-zoom') return buildSwipeZoom();
  if (key === 'back-to-top') return buildBackToTop();
  throw new Error(`未知底部导航动效：${key}`);
}

export { EFFECTS, getShots, buildCover, buildNavDemo };

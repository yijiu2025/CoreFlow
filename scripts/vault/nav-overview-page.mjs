/**
 * 底部导航动效导航页（自包含 HTML，零外部请求）
 */
import { EFFECTS, EFFECT_KEYS, VIDEO_NOTE } from './nav-effects-data.mjs';
import { NAV_ENTRIES, ELASTIC_NAV, NAV_MORE_TYPES, NAV_MORE_PROMPTS, NAV_PROMPTS, NAV_LINKS } from './nav-overview-data.mjs';
import { esc, shell, codeBlock, promptCards, linkCards } from './game-dev-page-shell.mjs';

const MINI_CSS = `
.mini-stage{height:78px;display:grid;place-items:center;border-radius:11px;border:1px solid rgba(255,255,255,.08);background:radial-gradient(circle at 50% 0%,rgba(255,255,255,.07),transparent 65%),#0b111d;overflow:hidden}
.mini-nav{position:relative;width:176px;height:36px;border-radius:999px;background:#f6f2ea;display:flex;align-items:center;padding:4px;gap:2px;box-shadow:0 6px 14px -8px rgba(0,0,0,.8)}
.mini-nav span.d{flex:1;display:grid;place-items:center;height:28px;border-radius:999px;color:#5a6273;font-size:9px;font-weight:700;position:relative;z-index:1}
.mini-nav.dark{background:#141a28;border:1px solid rgba(255,255,255,.14)}
.mini-nav.dark span.d{color:#aebbd4}
.m-ball{position:absolute;top:4px;left:4px;width:28px;height:28px;border-radius:50%;background:#0f1422;border:2px solid #ff7a1a;z-index:2;animation:navBall 2.2s cubic-bezier(.34,1.56,.64,1) infinite}
@keyframes navBall{0%,15%{transform:translate(0,0)}50%{transform:translate(80px,-14px)}85%,100%{transform:translate(132px,0) scale(1.08,.88)}}
.m-exp{position:absolute;top:4px;left:4px;width:44px;height:28px;border-radius:999px;background:linear-gradient(135deg,#f4c96f,#e2a13e);z-index:0;animation:navExp 2.2s cubic-bezier(.16,1,.3,1) infinite alternate}
@keyframes navExp{0%{transform:translateX(0);width:44px}100%{transform:translateX(86px);width:54px}}
.mini-nav.exp span.d:nth-child(2){color:#2a1c08;z-index:2}
.mini-nav.sf{background:#141a28;border:1px solid rgba(255,255,255,.14);overflow:hidden}
.m-line{position:absolute;height:1.6px;background:#a78bfa;border-radius:999px;z-index:2}
.m-line.top{top:4px;left:4px;width:38px;animation:navTop 2.2s cubic-bezier(.16,1,.3,1) infinite}
.m-line.bot{bottom:4px;left:4px;width:38px;animation:navBot 2.2s cubic-bezier(.16,1,.3,1) infinite}
@keyframes navTop{0%,15%{transform:translateX(0);opacity:1}55%,100%{transform:translateX(88px);opacity:1}}
@keyframes navBot{0%,15%{transform:translateX(0);opacity:1}55%,100%{transform:translateX(88px);opacity:1}}
.m-frame{position:absolute;top:3px;left:4px;width:40px;height:30px;border:1.4px solid #a78bfa;border-radius:8px;z-index:1;opacity:0;animation:navFrame 2.2s ease infinite}
@keyframes navFrame{0%,45%{transform:translateX(0);opacity:0}60%,90%{transform:translateX(88px);opacity:1}100%{transform:translateX(88px);opacity:0}}
.mini-nav.flip{background:transparent;border:0;padding:0;gap:6px;box-shadow:none}
.m-fliptile{flex:1;height:32px;border-radius:8px;display:grid;place-items:center;font-size:9px;font-weight:800;color:#3a4150;background:linear-gradient(180deg,#f8f4ec,#e8e1d5);transform-origin:center;animation:navFlip 2.4s cubic-bezier(.16,1,.3,1) infinite}
@keyframes navFlip{0%,15%{transform:rotateX(0deg);background:#f8f4ec;color:#3a4150}45%,85%{transform:rotateX(180deg);background:#f2bf55;color:#2a1c08}100%{transform:rotateX(0deg);background:#f8f4ec;color:#3a4150}}
.m-bubble{position:absolute;top:-19px;left:50%;transform:translateX(-50%);padding:2px 7px;border-radius:999px;background:#1b2230;color:#fff;font-size:8px;font-weight:700;white-space:nowrap;animation:navBubble 2.2s ease infinite}
.m-zoom{display:inline-grid;place-items:center;width:26px;height:26px;border-radius:50%;background:#e7a53d;color:#2a1c08;animation:navZoom 2.2s ease infinite}
@keyframes navBubble{0%,100%{opacity:.35;transform:translate(-50%,4px)}45%,65%{opacity:1;transform:translate(-50%,0)}}
@keyframes navZoom{0%,100%{transform:scale(1)}45%,65%{transform:scale(1.35) translateY(-3px)}}
.m-arrow{width:22px;height:22px;border-radius:50%;border:2px solid #ff7a7a;display:grid;place-items:center;color:#ff7a7a;font-size:11px;font-weight:800;animation:navTopArrow 2.2s ease infinite}
@keyframes navTopArrow{0%,100%{transform:translateY(5px);opacity:.55}45%,65%{transform:translateY(-3px);opacity:1}}
.m-elastic{position:absolute;top:4px;left:4px;width:40px;height:28px;border-radius:999px;background:linear-gradient(135deg,#ffd166,#f59e3d);z-index:0;animation:navElastic 2.2s cubic-bezier(.34,1.56,.64,1) infinite}
@keyframes navElastic{0%,20%{transform:translateX(0) scaleX(1)}55%{transform:translateX(82px) scaleX(1.28)}85%,100%{transform:translateX(132px) scaleX(1)}}
@media(prefers-reduced-motion:reduce){.mini-nav *{animation:none!important}}
`;

function miniPreview(key) {
  if (key === 'ball-drop') {
    return `<div class="mini-nav"><span class="d">⌂</span><span class="d">◎</span><span class="d">▱</span><span class="d">◯</span><span class="m-ball"></span></div>`;
  }
  if (key === 'expanding-tab') {
    return `<div class="mini-nav exp"><span class="m-exp"></span><span class="d">⌂</span><span class="d">发现</span><span class="d">▱</span><span class="d">◯</span></div>`;
  }
  if (key === 'split-frame') {
    return `<div class="mini-nav sf"><span class="d">⌂</span><span class="d">◎</span><span class="d">▱</span><span class="d">◯</span><span class="m-frame"></span><span class="m-line top"></span><span class="m-line bot"></span></div>`;
  }
  if (key === 'flip-tab') {
    return `<div class="mini-nav flip"><span class="m-fliptile">⌂</span><span class="m-fliptile" style="animation-delay:.2s">◎</span><span class="m-fliptile" style="animation-delay:.4s">▱</span><span class="m-fliptile" style="animation-delay:.6s">◯</span></div>`;
  }
  if (key === 'swipe-zoom') {
    return `<div class="mini-nav" style="overflow:visible"><span class="d">⌂</span><span class="d"><span class="m-zoom">◎</span></span><span class="d">▱</span><span class="d">◯</span><span class="m-bubble">发现</span></div>`;
  }
  return `<div class="mini-nav dark"><span class="d">⌂</span><span class="d">◎</span><span class="d">▱</span><span class="d">◯</span><span class="m-arrow">↑</span></div>`;
}

function navPanel() {
  const elasticCard = `<article class="card" style="display:flex;flex-direction:column;gap:6px;border-color:color-mix(in srgb,${ELASTIC_NAV.accent} 42%,rgba(255,255,255,.09))">
  <div class="mini-stage"><div class="mini-nav"><span class="m-elastic"></span><span class="d">⌂</span><span class="d">◎</span><span class="d">▱</span><span class="d">◯</span></div></div>
  <div class="num">07 / 07 · ${esc(ELASTIC_NAV.en)} · 自研扩展</div>
  <h3 style="margin:0">${esc(ELASTIC_NAV.slug)}</h3>
  <p style="margin:0">${esc(ELASTIC_NAV.summary)}</p>
  <p class="muted" style="margin:0">时长 ${esc(ELASTIC_NAV.motion.duration)} · ${esc(ELASTIC_NAV.motion.easing)}</p>
  <p style="margin:0;color:#cbd8ec"><b>适合：</b>${esc(ELASTIC_NAV.scenario)}</p>
  <div class="pill-row" style="margin-top:auto"><a class="tag accent" href="../item/${esc(ELASTIC_NAV.publicId)}" target="_top">打开条目 →</a><span class="tag">${esc(ELASTIC_NAV.motion.trigger)}</span></div>
</article>`;
  return `<div class="callout"><b>7 种模式 · 一种一个条目：</b>前 6 种来自原视频，07 弹性标签为自研扩展；点击「打开条目」进入对应 vault 详情页看完整交互演示、动效参数、对比、验收清单与增强提示词。</div>
<div class="grid g3">${EFFECT_KEYS.map(k => {
    const e = EFFECTS[k];
    const n = NAV_ENTRIES[k];
    return `<article class="card" style="display:flex;flex-direction:column;gap:6px">
  <div class="mini-stage">${miniPreview(k)}</div>
  <div class="num">${e.no} / 07 · ${esc(e.en)}</div>
  <h3 style="margin:0">${esc(e.slug)}</h3>
  <p style="margin:0">${esc(e.summary)}</p>
  <p class="muted" style="margin:0">时长 ${esc(e.motion.duration)} · ${esc(e.motion.easing)}</p>
  <p style="margin:0;color:#cbd8ec"><b>适合：</b>${esc(n.scenario)}</p>
  <div class="pill-row" style="margin-top:auto"><a class="tag accent" href="../item/${esc(n.publicId)}" target="_top">打开条目 →</a><span class="tag">${esc(e.motion.trigger)}</span></div>
</article>`;
  }).join('')}${elasticCard}</div>`;
}

function guidePanel() {
  return `<div class="callout"><b>怎么选：</b>先看你的核心诉求，再看「不适合」避免踩坑。6 种视频模式 + 1 个自研扩展（弹性标签），能力对等，差别在反馈语义与使用场景。</div>
<div class="table-wrap"><table>
<thead><tr><th>你的需求</th><th>推荐模式</th><th>适合场景</th><th>不适合</th><th>条目</th></tr></thead>
<tbody>${EFFECT_KEYS.map(k => {
    const e = EFFECTS[k];
    const n = NAV_ENTRIES[k];
    return `<tr><td><b>${esc(n.pick)}</b></td><td><b>${esc(e.slug)}</b><br><span class="muted">${esc(e.en)}</span></td><td>${esc(n.scenario)}</td><td>${esc(n.avoid)}</td><td><a href="../item/${esc(n.publicId)}" target="_top">打开 →</a></td></tr>`;
  }).join('')}<tr><td><b>${esc(ELASTIC_NAV.pick)}</b></td><td><b>${esc(ELASTIC_NAV.slug)}</b><br><span class="muted">${esc(ELASTIC_NAV.en)} · 自研扩展</span></td><td>${esc(ELASTIC_NAV.scenario)}</td><td>${esc(ELASTIC_NAV.avoid)}</td><td><a href="../item/${esc(ELASTIC_NAV.publicId)}" target="_top">打开 →</a></td></tr></tbody>
</table></div>
<div class="grid g2">
  <article class="card"><h3>一句话决策树</h3>
    <p>想要<b>点击的落点与回弹</b> → 弹球落槽；<br>想让<b>当前页名称常显</b> → 伸缩展签；<br>想要<b>深色科技 / 编辑感</b> → 双线合框；<br>想要<b>机械 / 复古 / 游戏化</b> → 机械翻牌；<br>想在<b>手机端拖动预览</b> → 滑动放大；<br>想给<b>长列表加回顶</b> → 再点回顶；<br>想要<b>弹簧物理 + 拉伸回弹 + 拖动预览</b> → 弹性标签。</p>
  </article>
  <article class="card"><h3>共同的无障碍与降级</h3>
    <p>所有模式都要求：点击当前项不重复触发、连点不堆积动画、支持键盘左右键、当前项 aria-current="page"、prefers-reduced-motion 时关闭位移 / 翻转 / 缩放只保留直接切换。</p>
  </article>
</div>`;
}

const MORE_CSS = `
.more-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
@media(max-width:820px){.more-grid{grid-template-columns:1fr}}
.preview{height:186px;display:grid;place-items:center;border-radius:12px;border:1px solid rgba(255,255,255,.08);background:radial-gradient(circle at 50% 0%,rgba(255,255,255,.06),transparent 60%),#0b111d;overflow:hidden}
.mp{position:relative;width:190px;height:148px;border-radius:20px;background:#0f1625;border:1px solid rgba(255,255,255,.14);display:flex;flex-direction:column;overflow:hidden;box-shadow:0 12px 28px -16px rgba(0,0,0,.8)}
.mp-body{flex:1;padding:8px 9px 0;min-height:0;position:relative;overflow:hidden}
.mp-title{font-size:11px;font-weight:750;color:#eaf3ff;line-height:1.25}
.mp-sub{font-size:7.5px;color:#8293ad;line-height:1.35;margin-top:1px}
.mp-bar{flex:none;margin:5px 7px 7px;height:34px;border-radius:999px;background:#f6f2ea;display:flex;align-items:center;padding:3px;gap:2px;position:relative}
.mp-item{flex:1;height:28px;border:0;background:transparent;color:#586174;font:inherit;font-size:6.8px;font-weight:650;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;border-radius:999px;cursor:pointer;position:relative;z-index:1;min-width:0;white-space:nowrap;padding:0}
.mp-item svg{width:11px;height:11px;display:block}
.mp-item.on{color:#2a1c08;font-weight:800}
.mp-ind{position:absolute;top:3px;left:3px;height:28px;width:40px;border-radius:999px;background:linear-gradient(135deg,#f8cf6b,#e5a53d);z-index:0;transition:left .28s cubic-bezier(.16,1,.3,1),width .28s cubic-bezier(.16,1,.3,1)}
.mp[data-pv="floating"] .mp-bar{position:absolute;left:8px;right:8px;bottom:7px;margin:0;background:rgba(255,255,255,.74);backdrop-filter:blur(10px);box-shadow:0 7px 18px rgba(0,0,0,.35)}
.mp[data-pv="floating"] .mp-body{padding-bottom:42px}
.mp-fab{flex:none;width:34px;height:34px;border-radius:50%;border:2px solid #fff;background:#f2a23a;color:#2a1c08;font-size:18px;font-weight:800;line-height:1;margin-top:-16px;box-shadow:0 5px 12px rgba(0,0,0,.4);cursor:pointer;z-index:3;padding:0}
.mp-toast{position:absolute;left:50%;bottom:48px;transform:translateX(-50%);padding:3px 7px;border-radius:999px;background:#1b2436;color:#fff;font-size:7.5px;white-space:nowrap;opacity:0;transition:.18s;z-index:4}
.mp-toast.show{opacity:1}
.mp-chips{display:flex;gap:5px;overflow-x:auto;padding:5px 7px 8px;scrollbar-width:none;flex:none}
.mp-chips::-webkit-scrollbar{display:none}
.mp-chip{flex:none;padding:5px 8px;border-radius:999px;border:1px solid rgba(255,255,255,.15);background:rgba(255,255,255,.06);color:#b9c8de;font:inherit;font-size:7.2px;cursor:pointer;white-space:nowrap}
.mp-chip.on{background:#ffd166;color:#2a1c08;border-color:#ffd166;font-weight:800}
.mp[data-pv="appbar"] .mp-bar{height:32px;border-radius:10px;background:#182337;border:1px solid rgba(255,255,255,.12);padding:2px 4px}
.mp-act{flex:1;height:26px;border:0;background:transparent;color:#cbd8ee;font:inherit;font-size:7.2px;cursor:pointer;border-radius:7px}
.mp-act:hover{background:rgba(255,255,255,.09)}
.mp-adapt{display:flex;flex-direction:row}
.mp-adapt .mp-rail{width:38px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;background:#0b111d;border-right:1px solid rgba(255,255,255,.08);padding:4px 3px;flex:none}
.mp-adapt .mp-rail button{width:28px;height:28px;border-radius:9px;border:0;background:transparent;color:#93a4bd;display:grid;place-items:center;cursor:pointer;padding:0}
.mp-adapt .mp-rail button svg{width:12px;height:12px}
.mp-adapt .mp-rail button.on{background:color-mix(in srgb,var(--accent) 22%,transparent);color:var(--accent)}
.mp-adapt .mp-rail-bottom{display:none}
.mp-adapt.mobile{flex-direction:column}
.mp-adapt.mobile .mp-rail{display:none}
.mp-adapt.mobile .mp-rail-bottom{display:flex}
.mp-toggle{align-self:flex-start;margin-top:6px;padding:4px 7px;border-radius:7px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.06);color:#dbe6f7;font:inherit;font-size:7.2px;cursor:pointer}
.mp-seg{margin:5px 8px 8px;height:32px;border-radius:10px;background:#e8e2d7;display:flex;padding:3px;position:relative;gap:2px;flex:none}
.mp-seg button{flex:1;border:0;background:transparent;border-radius:8px;font:inherit;font-size:7.8px;color:#5b6475;cursor:pointer;position:relative;z-index:1;padding:0}
.mp-seg button.on{color:#2a1c08;font-weight:800}
.mp-seg-ind{position:absolute;top:3px;left:3px;height:26px;width:40px;border-radius:8px;background:#fff;box-shadow:0 2px 6px rgba(0,0,0,.18);transition:left .25s cubic-bezier(.16,1,.3,1),width .25s;z-index:0}
.mp-menu{position:absolute;left:50%;bottom:48px;transform:translateX(-50%) translateY(6px);display:flex;gap:5px;opacity:0;pointer-events:none;transition:.18s;z-index:4}
.mp.open .mp-menu{opacity:1;pointer-events:auto;transform:translateX(-50%) translateY(0)}
.mp-menu button{padding:5px 7px;border-radius:999px;border:1px solid rgba(255,255,255,.18);background:#1b2436;color:#eef4ff;font:inherit;font-size:7.2px;cursor:pointer;white-space:nowrap}
.mp-plus{flex:none;width:34px;height:34px;border-radius:50%;border:2px solid #fff;background:#f2a23a;color:#2a1c08;font-size:18px;font-weight:800;line-height:1;margin-top:-16px;box-shadow:0 5px 12px rgba(0,0,0,.4);cursor:pointer;z-index:3;padding:0}
.mp-badge{position:absolute;top:1px;right:7px;min-width:12px;height:12px;padding:0 3px;border-radius:999px;background:#e5484d;color:#fff;font-size:6.5px;font-weight:800;display:grid;place-items:center;line-height:1}
.mp-badge.dot{width:7px;height:7px;min-width:0;padding:0;font-size:0}
.mp-badge.hide{display:none}
.mp-mini{padding:3px 6px;border-radius:6px;border:1px solid rgba(255,255,255,.15);background:rgba(255,255,255,.06);color:#dbe6f7;font:inherit;font-size:7px;cursor:pointer}
.mp-pager-wrap{flex:1;min-height:0;overflow:hidden;touch-action:none;cursor:grab}
.mp-pager{display:flex;width:400%;height:100%;transition:transform .28s cubic-bezier(.16,1,.3,1)}
.mp-page{width:25%;padding:8px 9px;flex:none;font-size:9px;color:#eaf3ff}
.mp-page small{display:block;font-size:7.5px;color:#8394ae;margin-top:2px}
.mp[data-pv="glass"]{background:linear-gradient(135deg,#2a1b5e,#0f6d8f 45%,#c2447a);border:0}
.mp[data-pv="glass"] .mp-title{color:#fff}
.mp[data-pv="glass"] .mp-sub{color:rgba(255,255,255,.75)}
.mp[data-pv="glass"] .mp-bar{background:rgba(255,255,255,.18);border:1px solid rgba(255,255,255,.36);backdrop-filter:blur(12px);box-shadow:0 8px 24px rgba(0,0,0,.3)}
.mp[data-pv="glass"] .mp-item{color:rgba(255,255,255,.8)}
.mp[data-pv="glass"] .mp-item.on{color:#fff}
.mp[data-pv="glass"] .mp-ind{background:rgba(255,255,255,.42);border:1px solid rgba(255,255,255,.58)}
.mp-sheet-bg{position:absolute;inset:0;background:rgba(0,0,0,.4);opacity:0;pointer-events:none;transition:.18s;z-index:4}
.mp-sheet{position:absolute;left:0;right:0;bottom:0;padding:8px 8px 10px;border-radius:14px 14px 0 0;background:#172234;border:1px solid rgba(255,255,255,.12);transform:translateY(102%);transition:transform .22s cubic-bezier(.16,1,.3,1);z-index:5;display:flex;flex-direction:column;gap:4px}
.mp.open .mp-sheet{transform:none}
.mp.open .mp-sheet-bg{opacity:1;pointer-events:auto}
.mp-sheet button{padding:6px;border-radius:8px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.05);color:#eaf1ff;font:inherit;font-size:8px;cursor:pointer}
.mp-prompt{margin-top:2px}
.mp-prompt summary{cursor:pointer;font-size:10px;color:var(--accent);font-weight:700;padding:3px 0}
.mp-prompt .code-wrap{margin-top:4px}
.mp-prompt pre.code{font-size:10px}
`;

const MI = {
  home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11.5 12 4l9 7.5V20h-6v-6H9v6H3z"/></svg>',
  compass: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5z"/></svg>',
  bookmark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 4h12v16l-6-4-6 4z"/></svg>',
  user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg>'
};
const TAB4 = [['首页', 'home'], ['发现', 'compass'], ['收藏', 'bookmark'], ['我的', 'user']];

function barItems(activeIndex = 0) {
  return TAB4.map(
    ([label, ico], i) => `<button type="button" class="mp-item${i === activeIndex ? ' on' : ''}" data-label="${label}">${MI[ico]}<span>${label}</span></button>`
  ).join('');
}

function morePreview(no) {
  if (no === '07') {
    return `<div class="mp" data-pv="standard"><div class="mp-body"><div class="mp-title" data-title>首页</div><div class="mp-sub">标准固定导航 · 点击切换</div></div><div class="mp-bar" data-bar><span class="mp-ind"></span>${barItems(0)}</div></div>`;
  }
  if (no === '08') {
    return `<div class="mp" data-pv="floating" style="background:linear-gradient(150deg,#46348b,#127d8b 55%,#d9654a);border:0"><div class="mp-body"><div class="mp-title" data-title style="color:#fff">首页</div><div class="mp-sub" style="color:rgba(255,255,255,.75)">内容从胶囊下方透出 · 点击切换</div></div><div class="mp-bar" data-bar><span class="mp-ind"></span>${barItems(0)}</div></div>`;
  }
  if (no === '09') {
    return `<div class="mp" data-pv="fab"><div class="mp-body"><div class="mp-title" data-title>首页</div><div class="mp-sub" data-sub>点 + 试试中心 FAB</div><div class="mp-toast" data-toast>发布 / 拍摄</div></div><div class="mp-bar" data-bar style="overflow:visible"><button type="button" class="mp-item on" data-label="首页">${MI.home}<span>首页</span></button><button type="button" class="mp-item" data-label="发现">${MI.compass}<span>发现</span></button><button type="button" class="mp-fab" data-fab>+</button><button type="button" class="mp-item" data-label="消息">${MI.bookmark}<span>消息</span></button><button type="button" class="mp-item" data-label="我的">${MI.user}<span>我的</span></button></div></div>`;
  }
  if (no === '10') {
    return `<div class="mp" data-pv="scroll"><div class="mp-body"><div class="mp-title" data-title>推荐</div><div class="mp-sub">标签可横滑 · 选中自动居中</div></div><div class="mp-chips">${['推荐', '游戏', '动画', '音乐', '设计', '科技', '生活', '更多'].map((x, i) => `<button type="button" class="mp-chip${i === 0 ? ' on' : ''}" data-label="${x}">${x}</button>`).join('')}</div></div>`;
  }
  if (no === '11') {
    return `<div class="mp" data-pv="appbar"><div class="mp-body"><div class="mp-title">已选 3 项</div><div class="mp-sub" data-sub>底部应用栏 · 上下文操作（非主导航）</div></div><div class="mp-bar" data-bar>${['分享', '收藏', '删除', '⋯'].map(a => `<button type="button" class="mp-act" data-act="${a}">${a}</button>`).join('')}</div></div>`;
  }
  if (no === '12') {
    return `<div class="mp mp-adapt" data-pv="rail"><div class="mp-rail">${TAB4.map(([l, k], i) => `<button type="button" class="${i === 0 ? 'on' : ''}" data-label="${l}" aria-label="${l}">${MI[k]}</button>`).join('')}</div><div class="mp-body"><div class="mp-title" data-title>首页</div><div class="mp-sub" data-sub>自适应：宽屏 Rail / 窄屏底栏</div><button type="button" class="mp-toggle" data-toggle>切换为底部导航</button></div><div class="mp-bar mp-rail-bottom" data-bar><span class="mp-ind"></span>${barItems(0)}</div></div>`;
  }
  if (no === '13') {
    return `<div class="mp" data-pv="seg"><div class="mp-body"><div class="mp-title" data-title>日视图</div><div class="mp-sub">分段胶囊 / 滑动指示器</div></div><div class="mp-seg" data-bar><span class="mp-seg-ind"></span>${['日', '周', '月', '年'].map((x, i) => `<button type="button" class="${i === 0 ? 'on' : ''}" data-label="${x}">${x}</button>`).join('')}</div></div>`;
  }
  if (no === '14') {
    return `<div class="mp" data-pv="expand"><div class="mp-body"><div class="mp-title" data-title>首页</div><div class="mp-sub" data-sub>点 + 展开快捷动作</div><div class="mp-menu">${['拍摄', '发布', '扫码'].map(x => `<button type="button" data-label="${x}">${x}</button>`).join('')}</div></div><div class="mp-bar" style="overflow:visible"><button type="button" class="mp-item on" data-label="首页">${MI.home}<span>首页</span></button><button type="button" class="mp-item" data-label="发现">${MI.compass}<span>发现</span></button><button type="button" class="mp-plus" data-plus>+</button><button type="button" class="mp-item" data-label="消息">${MI.bookmark}<span>消息</span></button><button type="button" class="mp-item" data-label="我的">${MI.user}<span>我的</span></button></div></div>`;
  }
  if (no === '15') {
    return `<div class="mp" data-pv="badge"><div class="mp-body"><div class="mp-title" data-title>消息中心</div><div class="mp-sub" data-sub>点击下方按钮切换未读状态</div><div class="pill-row" style="margin-top:5px;gap:4px">${[['3', '3'], ['120', '99+'], ['0', '0'], ['dot', '红点']].map(([v, l]) => `<button type="button" class="mp-mini" data-badge="${v}">${l}</button>`).join('')}</div></div><div class="mp-bar"><button type="button" class="mp-item on" data-label="首页">${MI.home}<span>首页</span></button><button type="button" class="mp-item" data-msg>${MI.bookmark}<span class="mp-badge">3</span><span>消息</span></button><button type="button" class="mp-item" data-label="发现">${MI.compass}<span>发现</span></button><button type="button" class="mp-item" data-label="我的">${MI.user}<span>我的</span></button></div></div>`;
  }
  if (no === '16') {
    return `<div class="mp" data-pv="swipe"><div class="mp-pager-wrap" data-pager-wrap><div class="mp-pager" data-pager>${[['首页 · 星野', '左右拖动内容'], ['发现 · 雪山', '指示器跟随手指'], ['收藏 · 营地', '松手吸附到最近页'], ['我的 · 海边', '点击标签也能切换']].map(([t, d]) => `<div class="mp-page">${t}<small>${d}</small></div>`).join('')}</div></div><div class="mp-bar" data-bar><span class="mp-ind"></span>${barItems(0)}</div></div>`;
  }
  if (no === '17') {
    return `<div class="mp" data-pv="glass"><div class="mp-body"><div class="mp-title" data-title>首页</div><div class="mp-sub">玻璃拟态 / 液态玻璃 · 点击切换</div></div><div class="mp-bar" data-bar><span class="mp-ind"></span>${barItems(0)}</div></div>`;
  }
  return `<div class="mp" data-pv="more"><div class="mp-body"><div class="mp-title" data-title>首页</div><div class="mp-sub" data-sub>4 核心入口 + 更多收纳</div></div><div class="mp-sheet-bg" data-sheet-bg></div><div class="mp-sheet"><button type="button" data-label="设置">设置</button><button type="button" data-label="帮助">帮助</button><button type="button" data-label="关于">关于</button></div><div class="mp-bar" data-bar><button type="button" class="mp-item on" data-label="首页">${MI.home}<span>首页</span></button><button type="button" class="mp-item" data-label="发现">${MI.compass}<span>发现</span></button><button type="button" class="mp-item" data-label="收藏">${MI.bookmark}<span>收藏</span></button><button type="button" class="mp-item" data-more>${MI.user}<span>更多</span></button></div></div>`;
}

const MORE_SCRIPT = `
(function(){
  function placeInd(bar, ind, item){
    if(!bar || !ind || !item) return;
    ind.style.left = item.offsetLeft + 'px';
    ind.style.width = item.offsetWidth + 'px';
  }
  document.querySelectorAll('.mp').forEach(function(root){
    var pv = root.getAttribute('data-pv');
    var title = root.querySelector('[data-title]');
    var sub = root.querySelector('[data-sub]');
    var bar = root.querySelector('[data-bar]');
    var ind = root.querySelector('.mp-ind');
    function activate(item){
      root.querySelectorAll('.mp-item.on, .mp-rail button.on, .mp-chip.on, .mp-seg button.on').forEach(function(b){ if(b.closest('.mp')===root) b.classList.remove('on'); });
      if(item) item.classList.add('on');
      var label = item && item.getAttribute('data-label');
      if(label && title && pv !== 'seg' && pv !== 'rail') title.textContent = label;
      if(label && title && pv === 'rail') title.textContent = label;
      if(ind && item && bar) placeInd(bar, ind, item);
    }
    if(pv === 'standard' || pv === 'floating' || pv === 'glass'){
      root.querySelectorAll('.mp-item').forEach(function(item){ item.addEventListener('click', function(){ activate(item); }); });
      requestAnimationFrame(function(){ placeInd(bar, ind, root.querySelector('.mp-item.on')); });
    }
    if(pv === 'fab'){
      root.querySelectorAll('.mp-item').forEach(function(item){ item.addEventListener('click', function(){ activate(item); }); });
      var fab = root.querySelector('[data-fab]');
      var toast = root.querySelector('[data-toast]');
      if(fab) fab.addEventListener('click', function(){ if(toast) toast.classList.toggle('show'); });
    }
    if(pv === 'scroll'){
      root.querySelectorAll('.mp-chip').forEach(function(chip){
        chip.addEventListener('click', function(){
          activate(chip);
          if(chip.scrollIntoView) chip.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
        });
      });
    }
    if(pv === 'appbar'){
      root.querySelectorAll('.mp-act').forEach(function(btn){
        btn.addEventListener('click', function(){ if(sub) sub.textContent = '执行：' + btn.getAttribute('data-act'); });
      });
    }
    if(pv === 'rail'){
      var toggle = root.querySelector('[data-toggle]');
      function setRail(label){
        root.querySelectorAll('[data-label]').forEach(function(b){ if(b.getAttribute('data-label')===label) b.classList.add('on'); else b.classList.remove('on'); });
        if(title) title.textContent = label;
        if(ind && bar){ var hit = root.querySelector('.mp-rail-bottom .mp-item.on'); if(hit) placeInd(bar, ind, hit); }
      }
      root.querySelectorAll('[data-label]').forEach(function(btn){
        btn.addEventListener('click', function(){ setRail(btn.getAttribute('data-label')); });
      });
      if(toggle) toggle.addEventListener('click', function(){
        root.classList.toggle('mobile');
        toggle.textContent = root.classList.contains('mobile') ? '切换为侧边 Rail' : '切换为底部导航';
        requestAnimationFrame(function(){ if(bar && ind){ var hit = root.querySelector('.mp-rail-bottom .mp-item.on'); if(hit) placeInd(bar, ind, hit); } });
      });
    }
    if(pv === 'seg'){
      var segInd = root.querySelector('.mp-seg-ind');
      root.querySelectorAll('.mp-seg button').forEach(function(btn){
        btn.addEventListener('click', function(){
          activate(btn);
          if(title) title.textContent = btn.getAttribute('data-label') + '视图';
          if(segInd) placeInd(bar, segInd, btn);
        });
      });
      requestAnimationFrame(function(){ if(segInd) placeInd(bar, segInd, root.querySelector('.mp-seg button.on')); });
    }
    if(pv === 'expand'){
      var plus = root.querySelector('[data-plus]');
      root.querySelectorAll('.mp-menu button').forEach(function(btn){
        btn.addEventListener('click', function(){
          root.classList.remove('open');
          if(title) title.textContent = btn.getAttribute('data-label');
          if(sub) sub.textContent = '已选择：' + btn.getAttribute('data-label');
        });
      });
      if(plus) plus.addEventListener('click', function(){ root.classList.toggle('open'); });
      root.querySelectorAll('.mp-bar .mp-item').forEach(function(item){ item.addEventListener('click', function(){ activate(item); }); });
    }
    if(pv === 'badge'){
      var badge = root.querySelector('.mp-badge');
      root.querySelectorAll('[data-badge]').forEach(function(btn){
        btn.addEventListener('click', function(){
          var v = btn.getAttribute('data-badge');
          if(!badge) return;
          badge.classList.remove('hide','dot');
          if(v === '0'){ badge.classList.add('hide'); }
          else if(v === 'dot'){ badge.classList.add('dot'); badge.textContent = ''; }
          else { badge.textContent = Number(v) > 99 ? '99+' : v; }
        });
      });
      root.querySelectorAll('.mp-item').forEach(function(item){
        item.addEventListener('click', function(){
          if(item.hasAttribute('data-msg')){
            activate(item);
            if(badge){ badge.classList.add('hide'); }
            if(sub) sub.textContent = '已读 · 未读徽标隐藏';
          } else activate(item);
        });
      });
    }
    if(pv === 'swipe'){
      var pager = root.querySelector('[data-pager]');
      var wrap = root.querySelector('[data-pager-wrap]');
      var items = root.querySelectorAll('.mp-bar .mp-item');
      var index = 0;
      function go(i, dragPct){
        index = Math.max(0, Math.min(3, i));
        if(pager){ pager.style.transition = dragPct === undefined ? '' : 'none'; pager.style.transform = 'translateX(-' + (index * 25 + (dragPct || 0)) + '%)'; }
        items.forEach(function(b, bi){ b.classList.toggle('on', bi === index); });
        if(ind) placeInd(bar, ind, items[index]);
        if(title) title.textContent = ['首页', '发现', '收藏', '我的'][index];
      }
      items.forEach(function(btn, i){ btn.addEventListener('click', function(){ go(i); }); });
      var startX = 0, dragging = false;
      if(wrap && pager){
        wrap.addEventListener('pointerdown', function(e){ dragging = true; startX = e.clientX; try{ wrap.setPointerCapture(e.pointerId); }catch(err){} });
        wrap.addEventListener('pointermove', function(e){ if(!dragging) return; var dx = e.clientX - startX; var pct = (dx / wrap.clientWidth) * 25; pager.style.transition = 'none'; pager.style.transform = 'translateX(-' + (index * 25 - pct) + '%)'; });
        function end(e){ if(!dragging) return; dragging = false; var dx = e.clientX - startX; var next = index; if(dx < -24) next = index + 1; else if(dx > 24) next = index - 1; go(next); }
        wrap.addEventListener('pointerup', end);
        wrap.addEventListener('pointercancel', end);
      }
      go(0);
    }
    if(pv === 'more'){
      var sheetBg = root.querySelector('[data-sheet-bg]');
      var moreBtn = root.querySelector('[data-more]');
      function close(){ root.classList.remove('open'); }
      if(moreBtn) moreBtn.addEventListener('click', function(e){ e.stopPropagation(); root.classList.toggle('open'); });
      if(sheetBg) sheetBg.addEventListener('click', close);
      root.querySelectorAll('.mp-sheet button').forEach(function(btn){
        btn.addEventListener('click', function(){ close(); if(title) title.textContent = btn.getAttribute('data-label'); if(sub) sub.textContent = '已打开：' + btn.getAttribute('data-label'); });
      });
      root.querySelectorAll('.mp-bar .mp-item').forEach(function(item){
        if(item.hasAttribute('data-more')) return;
        item.addEventListener('click', function(){ activate(item); });
      });
    }
  });
  function refreshIndicators(){
    document.querySelectorAll('.mp').forEach(function(root){
      var bar = root.querySelector('[data-bar]');
      var ind = root.querySelector('.mp-ind');
      var on = root.querySelector('.mp-item.on');
      if(bar && ind && on) placeInd(bar, ind, on);
      var segInd = root.querySelector('.mp-seg-ind');
      var segOn = root.querySelector('.mp-seg button.on');
      if(segInd && bar && segOn) placeInd(bar, segInd, segOn);
    });
  }
  document.querySelectorAll('.tab').forEach(function(t){ t.addEventListener('click', function(){ setTimeout(refreshIndicators, 60); }); });
  window.addEventListener('resize', refreshIndicators);
  setTimeout(refreshIndicators, 0);
})();
`;

function moreTypesPanel() {
  const cards = NAV_MORE_TYPES.map(t => `<article class="card" style="display:flex;flex-direction:column;gap:6px">
  <div class="preview">${morePreview(t.no)}</div>
  <div class="num">${esc(t.no)} · ${esc(t.group)} · ${esc(t.en)}</div>
  <h3 style="margin:0">${esc(t.name)}</h3>
  <p style="margin:0">${esc(t.desc)}</p>
  <p style="margin:0;color:#9fb0c8"><b>适合：</b>${esc(t.fit)}</p>
  <p style="margin:0;color:#d9a5ad"><b>避免：</b>${esc(t.avoid)}</p>
  ${t.refs.length ? `<div class="pill-row">${t.refs.map(r => `<a class="tag" href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">${esc(r.label)} ↗</a>`).join('')}</div>` : ''}
  <details class="mp-prompt"><summary>查看 / 复制提示词</summary>${codeBlock(NAV_MORE_PROMPTS[t.no] || '')}</details>
</article>`).join('');
  return `<div class="callout"><b>12 种扩展类型都带可点击的小预览：</b>直接在上方卡片里点按钮 / 拖动 / 展开菜单看效果；每张卡片下方展开「查看 / 复制提示词」即可复制对应 AI 提示词。</div>
<div class="more-grid">${cards}</div>
<div class="card"><h3>组合速查</h3>
  <ul style="margin:6px 0 0;padding-left:18px;display:grid;gap:5px;font-size:11.5px;color:#b9c6dc;line-height:1.7">
    <li><b>默认稳妥：</b>标准固定导航 + 6 种视频动效任选其一。</li>
    <li><b>内容沉浸：</b>浮动胶囊导航 + 滑动放大 / 再点回顶。</li>
    <li><b>有明确第一动作：</b>中心凸起 FAB / 缺口底栏 + 徽标 / 状态点。</li>
    <li><b>入口多于 5 个：</b>可横滑标签栏 / 更多收纳 + 自适应 Navigation Rail。</li>
    <li><b>视觉皮肤：</b>玻璃拟态 / 分段胶囊 / 滑动指示器可叠在任意结构上，但要检查对比度与低端设备降级。</li>
  </ul>
</div>`;
}

function paramsPanel() {
  return `<div class="callout"><b>参数对比：</b>时长 / 延迟 / 缓动 / 触发 / 变化属性 / 降级，一表看清 7 种模式的节奏差异。</div>
<div class="table-wrap"><table>
<thead><tr><th>模式</th><th>时长 / 延迟</th><th>缓动</th><th>触发</th><th>变化属性</th><th>降级</th></tr></thead>
<tbody>${EFFECT_KEYS.map(k => {
    const e = EFFECTS[k];
    return `<tr><td><b>${esc(e.slug)}</b><br><span class="muted">${esc(e.en)}</span></td><td>${esc(e.motion.duration)}<br><span class="muted">${esc(e.motion.delay)}</span></td><td><code>${esc(e.motion.easing)}</code></td><td>${esc(e.motion.trigger)}</td><td>${esc(e.motion.transform)}</td><td>${esc(e.motion.reducedMotion)}</td></tr>`;
  }).join('')}<tr><td><b>${esc(ELASTIC_NAV.slug)}</b><br><span class="muted">${esc(ELASTIC_NAV.en)} · 自研扩展</span></td><td>${esc(ELASTIC_NAV.motion.duration)}<br><span class="muted">${esc(ELASTIC_NAV.motion.delay)}</span></td><td><code>${esc(ELASTIC_NAV.motion.easing)}</code></td><td>${esc(ELASTIC_NAV.motion.trigger)}</td><td>${esc(ELASTIC_NAV.motion.transform)}</td><td>${esc(ELASTIC_NAV.motion.reducedMotion)}</td></tr></tbody>
</table></div>`;
}

function promptsPanel() {
  const items = [
    ...NAV_PROMPTS,
    ...EFFECT_KEYS.map(k => ({
      title: `${EFFECTS[k].slug} · 视频原版提示词`,
      prompt: EFFECTS[k].prompt,
      hint: '按视频画面原文录入，可直接复制'
    })),
    {
      title: '弹性标签 Elastic Tab · 自研扩展提示词',
      prompt: ELASTIC_NAV.prompt,
      hint: '弹簧指示器 + 横向拉伸 + 落地回弹 + 拖动预览'
    }
  ];
  return promptCards(items);
}

function sourcePanel() {
  return `<div class="callout">${esc(VIDEO_NOTE)} · 前 6 个条目来自原视频；07 弹性标签为自研扩展；6 个演示均已重写 / 修复交互演示。</div>
${linkCards(NAV_LINKS)}
<div class="card"><h3>本次重写 / 修复清单</h3>
  <ul style="margin:6px 0 0;padding-left:18px;display:grid;gap:5px;font-size:11.5px;color:#b9c6dc;line-height:1.7">
    <li>全部 6 个演示：初始页面状态正确显示首屏内容（修复空白渐变图）。</li>
    <li>弹球落槽：修复 active 项误套橙色胶囊、目标图标显示 undefined 的问题。</li>
    <li>双线合框：修复目标图标被整块填色成圆点的问题，改为描边 + 淡色底。</li>
    <li>机械翻牌：重写为稳定的 3D 翻牌，修复翻回时被旧动画锁在 90° 的半截翻牌。</li>
    <li>滑动放大：用真实 Pointer Events 验证拖动预览、松手切页、拖出取消。</li>
    <li>再点回顶：修复切换标签后箭头失效，进度环按实际回滚距离计算，手动滑动立即打断。</li>
  </ul>
</div>`;
}

function buildNavOverviewPage() {
  const tabs = [
    { id: 'nav', label: '导航（7 种模式）', html: navPanel() },
    { id: 'guide', label: '选型指南', html: guidePanel() },
    { id: 'more', label: '更多类型（12 种）', html: moreTypesPanel() },
    { id: 'params', label: '参数对比', html: paramsPanel() },
    { id: 'prompts', label: '提示词', html: promptsPanel() },
    { id: 'source', label: '来源与说明', html: sourcePanel() }
  ];
  return shell({
    title: '底部导航动效导航：7 种动效 + 12 种扩展类型',
    accent: '#ff9f43',
    accent2: '#38bdf8',
    kicker: 'BOTTOM NAVIGATION · GUIDE 00 / 07',
    heading: '底部导航<em>动效导航</em>',
    sub: '7 种动效 + 12 种扩展类型：6 种视频动效 + 自研弹性标签，以及标准固定导航、浮动胶囊、中心 FAB、可横滑标签栏、自适应 Rail 等。',
    meta: ['@林逸AIGC', '2026-12-13 · 04:27'],
    tags: ['底部导航', '导航动效', 'Tab Bar', '导航', '更多类型'],
    stats: [
      ['7', '种动效模式'],
      ['12', '种扩展类型'],
      ['7', '个独立条目'],
      ['4:27', '原视频时长']
    ],
    keypoints: [
      '<b>7 种动效模式：</b>6 种视频动效（弹球落槽 / 伸缩展签 / 双线合框 / 机械翻牌 / 滑动放大 / 再点回顶）+ 自研扩展 07 弹性标签（Elastic Tab），每个条目可直达完整演示与提示词。',
      '<b>弹性标签：</b>弹簧胶囊指示器追赶目标、途中横向拉伸、落地压扁回弹；支持点击、按住拖动预览、松手吸附与拖出取消。',
      '<b>12 种扩展类型：</b>标准固定导航、浮动胶囊、中心凸起 FAB / 缺口底栏、可横滑标签栏、底部应用栏、自适应 Navigation Rail、分段胶囊、中心展开菜单、徽标、手势横滑、玻璃拟态、更多收纳，每种都带可点击预览 + 可复制提示词。',
      '<b>6 个演示已适配 iframe：</b>紧凑双栏布局、风景插画首屏、底部导航完整可见；弹球图标、双线合框、翻牌 3D、滑动预览、回顶进度环均验证通过。'
    ],
    tabs,
    extraCss: MINI_CSS + MORE_CSS,
    script: MORE_SCRIPT
  });
}

export { buildNavOverviewPage };

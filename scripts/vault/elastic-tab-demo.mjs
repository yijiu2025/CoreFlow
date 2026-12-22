/**
 * 底部导航自定义扩展：弹性标签（Elastic Tab）交互演示
 * 弹簧指示器 + 横向拉伸 + 落地压扁回弹 + 拖动预览 + 键盘 / reduced-motion 降级
 */
const ACCENT = '#ff9d3c';

const TABS = [
  { name: '首页', icon: '⌂', title: '星野之夜', sub: '星空观测 · 边境', meta: '8.5 km · 782 m' },
  { name: '发现', icon: '◎', title: '雪山之径', sub: '高山草甸 · 进阶', meta: '12.4 km · 638 m' },
  { name: '收藏', icon: '▱', title: '山间营地', sub: '林间营地 · 适中', meta: '4.2 km · 231 m' },
  { name: '我的', icon: '◯', title: '海边小镇', sub: '沿海公路 · 轻松', meta: '6.9 km · 112 m' }
];

const SCENES = [
  `<svg viewBox="0 0 320 180" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs><linearGradient id="e0" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#17112e"/><stop offset=".55" stop-color="#3b2b72"/><stop offset="1" stop-color="#6b4b9a"/></linearGradient></defs><rect width="320" height="180" fill="url(#e0)"/><circle cx="248" cy="42" r="19" fill="#f7f0c6" opacity=".92"/><g fill="#fff"><circle cx="40" cy="30" r="1.3"/><circle cx="84" cy="48" r="1"/><circle cx="130" cy="24" r="1.2"/><circle cx="176" cy="58" r="1"/><circle cx="284" cy="70" r="1.2"/></g><path d="M0 142 L64 96 L112 132 L160 92 L224 138 L268 110 L320 140 L320 180 L0 180 Z" fill="#1b2140"/><path d="M0 158 L52 128 L108 154 L170 122 L236 158 L284 138 L320 156 L320 180 L0 180 Z" fill="#10162b"/><path d="M150 180 L166 150 L182 180 Z" fill="#f5c46a"/></svg>`,
  `<svg viewBox="0 0 320 180" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs><linearGradient id="e1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2f6d95"/><stop offset=".6" stop-color="#9cc9df"/><stop offset="1" stop-color="#d7e7e9"/></linearGradient></defs><rect width="320" height="180" fill="url(#e1)"/><circle cx="258" cy="38" r="17" fill="#fff3c9"/><path d="M0 134 L58 70 L98 106 L142 58 L206 122 L252 84 L320 132 L320 180 L0 180 Z" fill="#4b6c82"/><path d="M58 70 L76 88 L64 94 L52 86 Z M142 58 L162 76 L146 82 L132 72 Z" fill="#f3fbff"/><path d="M0 150 L84 122 L166 148 L242 128 L320 150 L320 180 L0 180 Z" fill="#2f5d48"/></svg>`,
  `<svg viewBox="0 0 320 180" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs><linearGradient id="e2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#173b34"/><stop offset=".55" stop-color="#3c8a62"/><stop offset="1" stop-color="#b8a05d"/></linearGradient></defs><rect width="320" height="180" fill="url(#e2)"/><circle cx="66" cy="38" r="15" fill="#ffe7a3" opacity=".85"/><path d="M0 126 C52 94 108 104 160 126 C212 148 264 116 320 128 L320 180 L0 180 Z" fill="#22553c"/><path d="M0 152 C64 128 128 142 192 154 C238 162 282 150 320 156 L320 180 L0 180 Z" fill="#153b2b"/><path d="M104 132 L148 132 L126 92 Z" fill="#f0c15b"/><path d="M126 92 L126 132 L148 132 Z" fill="#c98632"/></svg>`,
  `<svg viewBox="0 0 320 180" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs><linearGradient id="e3" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#294c68"/><stop offset=".5" stop-color="#7fa9b7"/><stop offset=".75" stop-color="#e7c38f"/><stop offset="1" stop-color="#d58b5c"/></linearGradient></defs><rect width="320" height="180" fill="url(#e3)"/><circle cx="238" cy="78" r="20" fill="#ffe1a8" opacity=".9"/><path d="M0 104 L54 78 L108 98 L158 74 L214 100 L266 82 L320 104 L320 180 L0 180 Z" fill="#355b63"/><path d="M0 126 L320 126 L320 180 L0 180 Z" fill="#3e7c8d"/><path d="M0 140 Q24 132 48 140 T96 140 T144 140 T192 140 T240 140 T288 140 T336 140 L336 180 L0 180 Z" fill="#5a9aaa" opacity=".7"/><g fill="#f4e3c2"><rect x="52" y="102" width="22" height="16" rx="2"/><path d="M50 102 L63 92 L76 102 Z" fill="#c45f45"/><rect x="80" y="108" width="18" height="12" rx="2"/><path d="M78 108 L89 99 L100 108 Z" fill="#c45f45"/></g></svg>`
];

const CSS = `
*{box-sizing:border-box}
html,body{margin:0;background:#0b1018;color:#e9eef8;font-family:"PingFang SC","Microsoft YaHei",system-ui,sans-serif}
body{padding:10px;line-height:1.45}
a{color:var(--accent);text-decoration:none}
.app{max-width:1080px;margin:0 auto;display:grid;grid-template-columns:minmax(0,1fr) 312px;gap:8px 10px;align-items:start}
header.top,.foot{grid-column:1/-1}
.stage{grid-column:1}.prompt{grid-column:2}
header.top{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:8px;padding:10px 13px;border:1px solid rgba(255,255,255,.1);border-radius:14px;background:linear-gradient(135deg,rgba(255,157,60,.16),rgba(9,14,24,.94) 55%,rgba(96,165,250,.12))}
.kicker{font-family:ui-monospace,Consolas,monospace;font-size:9.5px;letter-spacing:.13em;color:#8fa3c2;font-weight:700}
h1{margin:3px 0 2px;font-size:clamp(20px,2.8vw,26px);line-height:1.1;letter-spacing:-.03em}
h1 em{font-style:normal;color:var(--accent)}
.sub{margin:0;font-size:11.5px;color:#aebbd4;max-width:820px}
.case{font-family:ui-monospace,Consolas,monospace;font-size:1.25rem;font-weight:800;color:var(--accent);line-height:1}
.stage{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;padding:9px;border-radius:15px;border:1px solid rgba(255,255,255,.1);background:radial-gradient(circle at 50% 0%,rgba(255,157,60,.12),transparent 60%),#0f1421}
.phone{width:min(100%,298px);border-radius:36px;border:1px solid rgba(255,255,255,.18);background:#070a12;padding:8px;box-shadow:0 22px 50px -28px rgba(0,0,0,.9)}
.screen{position:relative;border-radius:28px;overflow:hidden;background:#101524;min-height:420px;display:flex;flex-direction:column}
.status{display:flex;justify-content:space-between;align-items:center;padding:8px 14px 3px;font-size:8px;color:#cfd6e6;font-weight:600}
.cam{width:34px;height:11px;border-radius:999px;background:#05070c;margin:0 auto}
.content{flex:1;padding:3px 11px 0;display:flex;flex-direction:column;gap:5px;min-height:0}
.brand-row{display:flex;justify-content:space-between;font-size:9px;color:#cfd6e6}
.photo{height:150px;border-radius:14px;position:relative;overflow:hidden;flex:none}
.photo svg{width:100%;height:100%;display:block}
.photo::after{content:"";position:absolute;inset:0;background:linear-gradient(0deg,rgba(5,8,16,.42),transparent 45%);pointer-events:none}
.photo-tag{position:absolute;right:8px;top:8px;z-index:2;padding:2px 7px;border-radius:999px;background:rgba(8,12,22,.55);color:#e7edf9;font-size:8px;border:1px solid rgba(255,255,255,.22)}
.screen-title{margin:0;font-size:16px;font-weight:800;color:#fff;letter-spacing:-.02em}
.screen-sub{margin:0;font-size:9px;color:#9fb0c6}
.screen-meta{font-size:9.5px;color:#dbe4f5;display:flex;gap:10px;align-items:center}
.screen-meta span{display:flex;flex-direction:column;color:#8fa3c2;font-size:7.5px}
.screen-meta b{color:#f2f6ff;font-size:11px;margin-top:1px}
.nav-area{position:relative;padding:5px 8px 9px;flex:none}
.etab-nav{position:relative;display:flex;align-items:center;border-radius:999px;background:#f6f2ea;padding:4px;height:46px;user-select:none;-webkit-user-select:none;touch-action:none}
.etab-pill{position:absolute;top:4px;left:0;height:38px;border-radius:999px;background:linear-gradient(135deg,#ffd166,#f59e3d);box-shadow:0 5px 12px -5px rgba(180,95,0,.7);will-change:transform,width;pointer-events:none;z-index:0;transform-origin:center}
.etab-item{position:relative;z-index:1;flex:1;height:38px;border:0;background:transparent;color:#596174;display:flex;align-items:center;justify-content:center;gap:3px;font:inherit;font-size:10px;font-weight:700;cursor:pointer;padding:0;min-width:0;border-radius:999px}
.etab-item .ico{font-size:16px;line-height:1;display:grid;place-items:center;width:18px;height:18px}
.etab-item .lbl{max-width:0;opacity:0;overflow:hidden;white-space:nowrap;transition:max-width .34s cubic-bezier(.34,1.56,.64,1),opacity .18s ease}
.etab-item.active{color:#2a1c08}
.etab-item.active .lbl{max-width:34px;opacity:1}
.etab-item:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
.etab-bubble{position:absolute;bottom:calc(100% + 7px);left:0;transform:translateX(-50%);padding:3px 8px;border-radius:999px;background:#1b2436;color:#fff;font-size:9px;font-weight:650;white-space:nowrap;opacity:0;pointer-events:none;transition:opacity .12s;z-index:5}
.etab-bubble.show{opacity:1}
.tip{margin:0;text-align:center;font-size:9.5px;color:#8fa3c2;max-width:300px;line-height:1.45}
.prompt{padding:10px;border:1px solid rgba(255,255,255,.1);border-radius:14px;background:rgba(15,23,42,.72);display:flex;flex-direction:column;gap:7px}
.prompt-card{padding:9px 10px;border-radius:11px;border:1px solid color-mix(in srgb,var(--accent) 45%,rgba(255,255,255,.12));background:linear-gradient(135deg,rgba(255,255,255,.045),rgba(11,16,24,.8));display:flex;flex-direction:column;gap:5px}
.prompt-card .lbl{display:flex;justify-content:space-between;gap:8px;font-family:ui-monospace,Consolas,monospace;font-size:8.5px;letter-spacing:.08em;color:var(--accent)}
.prompt-card p{margin:0;font-size:11px;line-height:1.65;color:#e2e9f6}
.copy{align-self:flex-start;padding:4px 9px;border-radius:999px;border:1px solid color-mix(in srgb,var(--accent) 50%,rgba(255,255,255,.15));background:color-mix(in srgb,var(--accent) 16%,transparent);color:#fff;font:inherit;font-size:10px;cursor:pointer}
.copy:hover{background:color-mix(in srgb,var(--accent) 26%,transparent)}
.wrong{padding:8px 10px;border-radius:11px;border:1px solid rgba(255,90,110,.35);background:rgba(120,20,36,.16);font-size:10.5px;color:#f3c6cd;line-height:1.55}
.wrong b{display:block;font-family:ui-monospace,Consolas,monospace;font-size:8.5px;letter-spacing:.08em;color:#ff8fa2;margin-bottom:3px}
.wrong em{display:block;font-style:normal;color:#fff;font-weight:650;margin-bottom:2px}
.foot{margin:0;font-size:9.5px;color:#7688a5;line-height:1.5}
@media(max-width:820px){.app{grid-template-columns:1fr}.stage,.prompt{grid-column:1}.prompt{order:2}}
@media(max-height:560px){.screen{min-height:360px}.photo{height:112px}}
@media(prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}
`;

function buildElasticTabDemo() {
  const prompt =
    '做一个四项底部导航（弹性标签 Elastic Tab）：选中项是一枚弹性胶囊，点击另一项时胶囊以弹簧效果移向目标，途中横向拉伸、落地压扁回弹；选中项展开图标 + 文字，其余只留图标；支持按住左右拖动预览（最近项显示气泡，松手吸附，拖出导航取消），点击当前项不重复触发；支持键盘左右键、aria-current="page" 与 prefers-reduced-motion 降级。';
  const navItems = TABS.map(
    (t, i) =>
      `<button type="button" class="etab-item${i === 0 ? ' active' : ''}" data-i="${i}" aria-label="${t.name}" aria-current="${i === 0 ? 'page' : 'false'}"><span class="ico">${t.icon}</span><span class="lbl">${t.name}</span></button>`
  ).join('');
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><title>弹性标签 Elastic Tab · 交互演示</title><style>:root{--accent:${ACCENT}}${CSS}</style></head><body>
  <div class="app" style="--accent:${ACCENT}">
    <header class="top"><div><div class="kicker">BOTTOM NAVIGATION · CUSTOM 07</div><h1>弹性标签 <em>Elastic Tab</em></h1><p class="sub">弹簧指示器：点击切换时胶囊追赶目标，途中横向拉伸、落地压扁回弹；支持按住左右拖动预览与松手吸附。</p></div><div class="case">07/07</div></header>
    <div class="stage"><div class="phone"><div class="screen">
      <div class="status"><span>9:41</span><span class="cam"></span><span>5G ▮▮▮</span></div>
      <div class="content" id="content">
        <div class="brand-row"><span>△ 山外</span><span id="pageTabName">首页</span></div>
        <div class="photo" id="photo"></div>
        <h3 class="screen-title" id="pageTitle">星野之夜</h3>
        <p class="screen-sub" id="pageSub">星空观测 · 边境</p>
        <div class="screen-meta"><span>路线<b id="metaDist">8.5 km</b></span><span>爬升<b id="metaUp">782 m</b></span></div>
      </div>
      <div class="nav-area">
        <nav class="etab-nav" id="nav" aria-label="底部导航">
          <span class="etab-pill" id="pill"></span>
          ${navItems}
          <span class="etab-bubble" id="bubble">首页</span>
        </nav>
      </div>
    </div></div>
    <p class="tip">点击另一项 / 按住左右拖动：弹性胶囊带拉伸与回弹；松手吸附最近项，拖出导航取消</p></div>
    <aside class="prompt">
      <div class="prompt-card"><div class="lbl"><span>AI 描述词 · 自研扩展 · 复制即用</span><span>PROMPT 07</span></div><p id="promptText"></p><button type="button" class="copy" id="copyPrompt">复制提示词</button></div>
      <div class="wrong"><b>常见写法 · 效果平平</b><em>「点一下换个高亮色」</em><span>→ AI 多半给你：静态高亮块直接跳变，没有弹性跟随、拉伸回弹与拖动预览。</span></div>
    </aside>
    <p class="foot">自研扩展 · 非原视频 6 种模式 · 交互演示为本地实现（弹簧参数 stiffness 320 / damping 22 / mass 1）</p>
  </div>
  <script>
  var TABS = ${JSON.stringify(TABS.map(t => ({ name: t.name, title: t.title, sub: t.sub, meta: t.meta })))};
  var SCENES = ${JSON.stringify(SCENES)};
  var PROMPT = ${JSON.stringify(prompt)};
  var $ = function(id){ return document.getElementById(id); };
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  $('promptText').textContent = PROMPT;
  $('copyPrompt').addEventListener('click', function(){
    var btn = this;
    if(navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(PROMPT).catch(function(){});
    btn.textContent = '已复制'; setTimeout(function(){ btn.textContent = '复制提示词'; }, 1200);
  });
  var nav = $('nav'), pill = $('pill'), bubble = $('bubble');
  var items = Array.prototype.slice.call(nav.querySelectorAll('.etab-item'));
  var active = 0, x = 0, w = 0, vx = 0, vw = 0, tx = 0, tw = 0, raf = 0;
  function setPage(i){
    active = i;
    var t = TABS[i];
    items.forEach(function(it, idx){
      it.classList.toggle('active', idx === i);
      it.setAttribute('aria-current', idx === i ? 'page' : 'false');
    });
    $('pageTabName').textContent = t.name;
    $('photo').innerHTML = SCENES[i] + '<span class="photo-tag">0' + (i + 1) + ' / 04</span>';
    $('pageTitle').textContent = t.title;
    $('pageSub').textContent = t.sub;
    $('metaDist').textContent = t.meta.split(' · ')[0];
    $('metaUp').textContent = t.meta.split(' · ')[1] || '';
  }
  function measure(i){
    var it = items[i];
    return { x: it.offsetLeft, w: it.offsetWidth };
  }
  function applyPill(){
    var stretch = Math.min(34, Math.abs(vx) * 1.4 + Math.abs(tx - x) * 0.1);
    var squash = 1 - Math.min(0.14, Math.abs(vx) * 0.004 + Math.abs(tx - x) * 0.0004);
    pill.style.width = (w + stretch) + 'px';
    pill.style.transform = 'translateX(' + (x - stretch / 2) + 'px) scaleY(' + squash.toFixed(3) + ')';
  }
  function step(){
    var ax = (tx - x) * 0.13;
    vx = (vx + ax) * 0.82; x += vx;
    var aw = (tw - w) * 0.13;
    vw = (vw + aw) * 0.82; w += vw;
    applyPill();
    if(Math.abs(vx) > 0.05 || Math.abs(x - tx) > 0.2 || Math.abs(vw) > 0.05 || Math.abs(w - tw) > 0.2){
      raf = requestAnimationFrame(step);
    } else {
      x = tx; w = tw; vx = 0; vw = 0; raf = 0; applyPill();
    }
  }
  function goTo(i){
    var m = measure(i);
    tx = m.x; tw = m.w;
    setPage(i);
    if(reduce){
      if(raf){ cancelAnimationFrame(raf); raf = 0; }
      x = tx; w = tw; vx = 0; vw = 0; applyPill();
      return;
    }
    if(!raf) raf = requestAnimationFrame(step);
  }
  function init(){
    var m = measure(0);
    tx = m.x; tw = m.w; x = tx; w = tw;
    applyPill(); setPage(0);
  }
  items.forEach(function(it, i){
    it.addEventListener('click', function(){
      if(suppress) return;
      if(i !== active) goTo(i);
    });
  });
  nav.addEventListener('keydown', function(e){
    if(e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    var next = Math.max(0, Math.min(items.length - 1, active + (e.key === 'ArrowRight' ? 1 : -1)));
    if(next !== active){ goTo(next); items[next].focus(); }
  });
  var dragging = false, moved = false, suppress = false, startX = 0, original = 0, previewIdx = 0, lastX = 0, lastT = 0;
  nav.addEventListener('pointerdown', function(e){
    if(e.button !== undefined && e.button !== 0) return;
    dragging = true; moved = false; startX = e.clientX; original = active; previewIdx = active;
    lastX = e.clientX; lastT = performance.now();
    try{ nav.setPointerCapture(e.pointerId); }catch(err){}
  });
  nav.addEventListener('pointermove', function(e){
    if(!dragging) return;
    var dx = e.clientX - startX;
    if(!moved && Math.abs(dx) > 6){
      moved = true; nav.classList.add('dragging');
      if(raf){ cancelAnimationFrame(raf); raf = 0; }
    }
    if(!moved) return;
    var nr = nav.getBoundingClientRect();
    var px = e.clientX - nr.left;
    var nx = Math.max(4, Math.min(nr.width - w - 4, px - w / 2));
    var now = performance.now(), dt = Math.max(8, now - lastT);
    vx = ((e.clientX - lastX) / dt) * 12;
    lastX = e.clientX; lastT = now; x = nx;
    applyPill();
    var best = 0, bd = 1e9;
    items.forEach(function(it, idx){
      var r = it.getBoundingClientRect();
      var c = r.left - nr.left + r.width / 2;
      var d = Math.abs(c - px);
      if(d < bd){ bd = d; best = idx; }
    });
    previewIdx = best;
    bubble.textContent = TABS[best].name;
    bubble.style.left = Math.max(24, Math.min(nr.width - 24, px)) + 'px';
    bubble.classList.add('show');
  });
  function endDrag(e){
    if(!dragging) return;
    dragging = false;
    nav.classList.remove('dragging');
    bubble.classList.remove('show');
    if(!moved) return;
    moved = false;
    suppress = true; setTimeout(function(){ suppress = false; }, 80);
    var nr = nav.getBoundingClientRect();
    var inside = e && e.clientX >= nr.left - 6 && e.clientX <= nr.right + 6 && e.clientY >= nr.top - 24 && e.clientY <= nr.bottom + 24;
    goTo(inside ? previewIdx : original);
  }
  nav.addEventListener('pointerup', endDrag);
  nav.addEventListener('pointercancel', endDrag);
  window.addEventListener('resize', function(){
    var m = measure(active);
    tx = m.x; tw = m.w;
    if(!dragging){ x = tx; w = tw; vx = 0; vw = 0; applyPill(); }
  });
  init();
  </script></body></html>`;
}

export { buildElasticTabDemo, ACCENT };

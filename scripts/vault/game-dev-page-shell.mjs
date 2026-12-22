/**
 * 游戏开发条目的自包含 HTML 页面外壳（共享样式 + 标签页 + 复制按钮）
 * 零外链、零外部请求，可直接放进 vault media-block iframe。
 */

const esc = s =>
  String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

const BASE_CSS = `
*{box-sizing:border-box}
html,body{margin:0;background:#090e18;color:#eaf0fb;font-family:"PingFang SC","Microsoft YaHei",system-ui,sans-serif}
body{padding:14px;line-height:1.55}
a{color:var(--accent);text-decoration:none}a:hover{text-decoration:underline}
.app{max-width:1120px;margin:0 auto;display:flex;flex-direction:column;gap:10px}
.hero{padding:15px 17px;border:1px solid rgba(255,255,255,.1);border-radius:16px;background:linear-gradient(135deg,color-mix(in srgb,var(--accent) 22%,#0b1220),rgba(9,14,24,.96) 55%,color-mix(in srgb,var(--accent2) 14%,#0b1220))}
.kicker{font-family:ui-monospace,Consolas,monospace;font-size:10px;letter-spacing:.14em;color:#9fb0cc;font-weight:700}
h1{margin:4px 0 4px;font-size:clamp(21px,3.4vw,31px);line-height:1.15;letter-spacing:-.02em}
h1 em{font-style:normal;color:var(--accent)}
.sub{margin:0;font-size:12px;color:#aebbd4;max-width:900px}
.meta{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:9px;font-size:11px;color:#8fa0bc}
.tag{display:inline-flex;align-items:center;padding:3px 8px;border-radius:999px;border:1px solid rgba(255,255,255,.13);background:rgba(255,255,255,.05);color:#d3def1;font-size:10.5px;white-space:nowrap}
.tag.accent{border-color:color-mix(in srgb,var(--accent) 55%,transparent);color:var(--accent);background:color-mix(in srgb,var(--accent) 10%,transparent)}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:8px}
.stat{padding:10px 12px;border-radius:12px;border:1px solid rgba(255,255,255,.09);background:rgba(255,255,255,.035)}
.stat b{display:block;font-family:ui-monospace,Consolas,monospace;font-size:clamp(18px,2.6vw,25px);color:var(--accent);line-height:1.1;letter-spacing:-.02em}
.stat span{display:block;margin-top:3px;font-size:10.5px;color:#93a3bd}
.keypoints{padding:11px 13px;border-radius:12px;border:1px solid color-mix(in srgb,var(--accent) 38%,rgba(255,255,255,.08));background:color-mix(in srgb,var(--accent) 8%,rgba(12,18,31,.9))}
.keypoints h2{margin:0 0 6px;font-size:11.5px;color:var(--accent);letter-spacing:.03em}
.keypoints ul{margin:0;padding-left:18px;display:grid;gap:4px}
.keypoints li{font-size:12px;color:#d8e2f3}
.tabs{display:flex;flex-wrap:wrap;gap:6px}
.tab{padding:8px 13px;border-radius:10px;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.04);color:#cbd8f2;font:inherit;font-size:12px;cursor:pointer;transition:.15s}
.tab:hover{background:rgba(255,255,255,.08)}
.tab.on{border-color:var(--accent);color:#0b1220;background:var(--accent);font-weight:700}
.panel{display:none;flex-direction:column;gap:10px}
.panel.on{display:flex}
.card{padding:13px 14px;border-radius:14px;border:1px solid rgba(255,255,255,.09);background:rgba(15,23,42,.72)}
.card h3{margin:0 0 6px;font-size:13.5px;color:#eef3fc;display:flex;align-items:center;gap:7px;flex-wrap:wrap}
.card h4{margin:10px 0 5px;font-size:12px;color:#cbd8ef}
.card p{margin:0 0 6px;font-size:12px;color:#b9c6dc;line-height:1.75}
.card p:last-child{margin-bottom:0}
.muted{color:#8c9bb3!important;font-size:11px!important}
.grid{display:grid;gap:9px}
.g2{grid-template-columns:repeat(2,minmax(0,1fr))}
.g3{grid-template-columns:repeat(3,minmax(0,1fr))}
.g4{grid-template-columns:repeat(4,minmax(0,1fr))}
@media(max-width:760px){.g2,.g3,.g4{grid-template-columns:1fr}}
.mini{padding:11px 12px;border-radius:12px;border:1px solid rgba(255,255,255,.085);background:rgba(255,255,255,.035)}
.mini h4{margin:0 0 4px;font-size:12.5px;color:#e8effb}
.mini p{margin:0;font-size:11.5px;color:#a9b7cd;line-height:1.65}
.mini .num{font-family:ui-monospace,Consolas,monospace;font-size:10px;color:var(--accent);font-weight:700;letter-spacing:.08em}
.pill-row{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}
.pill{padding:5px 9px;border-radius:8px;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.045);font-size:11px;color:#cbd8ee}
.pill.hot{border-color:color-mix(in srgb,var(--accent) 45%,transparent);color:var(--accent);background:color-mix(in srgb,var(--accent) 9%,transparent)}
.callout{padding:11px 13px;border-radius:12px;border-left:3px solid var(--accent);background:rgba(255,255,255,.045);font-size:12px;color:#d6e1f2;line-height:1.75}
.callout b{color:var(--accent)}
.steps{display:flex;flex-direction:column;gap:8px;counter-reset:step}
.step{display:flex;gap:10px;align-items:flex-start;padding:10px 12px;border-radius:12px;border:1px solid rgba(255,255,255,.085);background:rgba(255,255,255,.03)}
.step .n{flex:none;width:23px;height:23px;border-radius:50%;display:grid;place-items:center;background:color-mix(in srgb,var(--accent) 18%,transparent);border:1px solid color-mix(in srgb,var(--accent) 55%,transparent);color:var(--accent);font-family:ui-monospace,Consolas,monospace;font-size:10.5px;font-weight:700}
.step .txt{font-size:12px;color:#cbd8ec;line-height:1.7}
.step .txt b{color:#eef4ff}
.code-wrap{position:relative;margin-top:6px}
pre.code{margin:0;padding:11px 12px;border-radius:10px;background:#050912;border:1px solid rgba(255,255,255,.09);color:#cfe0f7;font-family:ui-monospace,Consolas,monospace;font-size:11px;line-height:1.65;white-space:pre-wrap;word-break:break-word;overflow:auto}
.copy{position:absolute;top:7px;right:7px;padding:4px 8px;border-radius:7px;border:1px solid rgba(255,255,255,.16);background:rgba(15,23,42,.9);color:#dbe6f7;font:inherit;font-size:10px;cursor:pointer;z-index:2}
.copy:hover{border-color:var(--accent);color:var(--accent)}
.copy.done{color:#4ade80;border-color:#4ade80}
.flow{display:flex;flex-wrap:wrap;align-items:stretch;gap:7px}
.flow .node{flex:1 1 150px;padding:10px 11px;border-radius:11px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.04)}
.flow .node b{display:block;font-size:11.5px;color:#eef4ff;margin-bottom:2px}
.flow .node span{font-size:10.5px;color:#95a5bf}
.flow .arrow{display:grid;place-items:center;color:var(--accent);font-size:16px;font-weight:700}
.table-wrap{overflow:auto;border-radius:12px;border:1px solid rgba(255,255,255,.09)}
table{border-collapse:collapse;width:100%;min-width:560px;font-size:11.5px}
th,td{padding:8px 10px;border-bottom:1px solid rgba(255,255,255,.07);text-align:left;vertical-align:top}
th{background:rgba(255,255,255,.05);color:#aebed7;font-weight:650;white-space:nowrap}
td{color:#c5d2e6}
tr:last-child td{border-bottom:0}
code{font-family:ui-monospace,Consolas,monospace;font-size:10.5px;padding:1px 5px;border-radius:5px;background:rgba(255,255,255,.075);color:var(--accent)}
.bar{height:7px;border-radius:999px;background:rgba(255,255,255,.08);overflow:hidden;margin-top:6px}
.bar i{display:block;height:100%;border-radius:999px;background:var(--accent)}
.big-quote{padding:12px 14px;border-radius:12px;border:1px dashed color-mix(in srgb,var(--accent) 45%,transparent);font-size:13px;color:#e5edfa;background:rgba(255,255,255,.03)}
.progress-track{height:18px;border-radius:999px;background:rgba(255,255,255,.07);position:relative;overflow:hidden;margin:10px 0 4px}
.progress-track i{position:absolute;inset:0 auto 0 0;width:91%;background:linear-gradient(90deg,var(--accent2),var(--accent));border-radius:999px}
.progress-track span{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-family:ui-monospace,Consolas,monospace;font-size:10px;color:#08101c;font-weight:700;letter-spacing:.06em}
.mock{padding:12px;border-radius:12px;border:1px solid rgba(255,255,255,.09);background:rgba(255,255,255,.03)}
.mock .screen{height:180px;border-radius:10px;padding:11px;display:flex;flex-direction:column;gap:7px;overflow:hidden}
.mock .saas{background:#f5f6fa;color:#252b3b}
.mock .game{background:linear-gradient(160deg,#2c2418,#15130f);color:#f6e7c4;border:1px solid #7a6235}
.mock .btn{border-radius:8px;padding:7px 10px;font-size:11px;font-weight:700;text-align:center}
.mock .saas .btn{background:#6d5dfc;color:#fff}
.mock .game .btn{background:linear-gradient(#ffd45e,#f5a623);color:#3c2600;border:1px solid #fff0a8;box-shadow:0 3px 0 #a96a10,inset 0 1px 0 #fff7c9}
.mock .row{display:flex;gap:6px;align-items:center}
.mock .tile{flex:1;border-radius:6px;height:28px}
.mock .saas .tile{background:#fff;border:1px solid #dde1ea}
.mock .game .tile{background:#4b3a22;border:1px solid #8a6c39}
.skill-search{display:flex;gap:7px;flex-wrap:wrap;align-items:center}
.skill-search input{flex:1;min-width:180px;height:34px;padding:0 11px;border-radius:9px;border:1px solid rgba(255,255,255,.13);background:rgba(255,255,255,.05);color:#eaf1ff;font:inherit;font-size:12px;outline:none}
.skill-search input:focus{border-color:var(--accent)}
.filter{display:flex;flex-wrap:wrap;gap:6px}
.filter button{padding:6px 10px;border-radius:999px;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.04);color:#c5d2e8;font:inherit;font-size:10.5px;cursor:pointer}
.filter button.on{border-color:var(--accent);color:var(--accent);background:color-mix(in srgb,var(--accent) 10%,transparent);font-weight:700}
.skill-card{padding:11px 12px;border-radius:12px;border:1px solid rgba(255,255,255,.085);background:rgba(255,255,255,.035);display:flex;flex-direction:column;gap:5px}
.skill-card .top{display:flex;justify-content:space-between;gap:8px;align-items:flex-start}
.skill-card .name{font-family:ui-monospace,Consolas,monospace;font-size:11.5px;color:var(--accent);word-break:break-word}
.skill-card p{margin:0;font-size:11px;color:#b6c4da;line-height:1.65}
.skill-card .src{display:flex;gap:4px;flex-wrap:wrap}
.skill-card .src span{font-size:9.5px;padding:2px 6px;border-radius:999px;border:1px solid rgba(255,255,255,.11);color:#9fb0ca}
.empty{padding:18px;text-align:center;color:#8fa0ba;font-size:12px;border:1px dashed rgba(255,255,255,.14);border-radius:12px}
.footer-note{font-size:10.5px;color:#7f8ea6;text-align:center;padding:4px 0 2px}
@media(prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}
`;

function renderTabs(tabs) {
  if (tabs.length <= 1) {
    return `<section class="panel on">${tabs[0].html}</section>`;
  }
  const nav = tabs
    .map((t, i) => `<button class="tab${i === 0 ? ' on' : ''}" data-tab="${esc(t.id)}" type="button">${esc(t.label)}</button>`)
    .join('');
  const panels = tabs
    .map((t, i) => `<section class="panel${i === 0 ? ' on' : ''}" id="panel-${esc(t.id)}">${t.html}</section>`)
    .join('');
  return `<nav class="tabs" role="tablist">${nav}</nav>${panels}`;
}

function shell({
  title,
  accent = '#ff9f43',
  accent2 = '#60a5fa',
  kicker = 'GAME DEV NOTE · 游戏开发',
  heading,
  sub = '',
  meta = [],
  tags = [],
  stats = [],
  keypoints = [],
  tabs,
  extraCss = '',
  script = ''
}) {
  const statsHtml = stats.length
    ? `<div class="stats">${stats.map(([v, l]) => `<div class="stat"><b>${esc(v)}</b><span>${esc(l)}</span></div>`).join('')}</div>`
    : '';
  const keypointsHtml = keypoints.length
    ? `<section class="keypoints"><h2>重点先看</h2><ul>${keypoints.map(k => `<li>${k}</li>`).join('')}</ul></section>`
    : '';
  const metaHtml = meta.length
    ? `<div class="meta">${meta.map(m => `<span>${esc(m)}</span>`).join('')}${tags.map(t => `<span class="tag accent">${esc(t)}</span>`).join('')}</div>`
    : '';
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(title)}</title>
<style>:root{--accent:${accent};--accent2:${accent2}}${BASE_CSS}${extraCss}</style>
</head>
<body>
<div class="app">
  <header class="hero">
    <div class="kicker">${esc(kicker)}</div>
    <h1>${heading}</h1>
    ${sub ? `<p class="sub">${esc(sub)}</p>` : ''}
    ${metaHtml}
  </header>
  ${statsHtml}
  ${keypointsHtml}
  ${renderTabs(tabs)}
  <div class="footer-note">来源视频 / 图文逐帧核对 · 自包含页面，无外部请求 · 2026-12-22 整理</div>
</div>
<script>
(function(){
  document.querySelectorAll('.tab').forEach(function(btn){
    btn.addEventListener('click', function(){
      document.querySelectorAll('.tab').forEach(function(b){b.classList.toggle('on', b===btn);});
      document.querySelectorAll('.panel').forEach(function(p){p.classList.toggle('on', p.id === 'panel-' + btn.dataset.tab);});
    });
  });
  document.addEventListener('click', function(e){
    var btn = e.target.closest ? e.target.closest('.copy') : null;
    if(!btn) return;
    var wrap = btn.closest('.code-wrap');
    var pre = wrap ? wrap.querySelector('pre.code') : null;
    var text = pre ? pre.innerText : '';
    var done = function(){ btn.textContent = '已复制'; btn.classList.add('done'); setTimeout(function(){ btn.textContent='复制'; btn.classList.remove('done'); }, 1200); };
    if(navigator.clipboard && navigator.clipboard.writeText){ navigator.clipboard.writeText(text).then(done).catch(function(){}); }
    else { var ta=document.createElement('textarea'); ta.value=text; document.body.appendChild(ta); ta.select(); try{document.execCommand('copy'); done();}catch(err){} document.body.removeChild(ta); }
  });
})();
${script}
</script>
</body>
</html>`;
}

function codeBlock(text, lang = '') {
  return `<div class="code-wrap"><button class="copy" type="button">复制</button><pre class="code">${esc(text)}</pre></div>`;
}

function promptCards(items) {
  return `<div class="grid g2">${items
    .map(
      (p, i) => `<article class="card">
  <h3><span class="num">PROMPT ${String(i + 1).padStart(2, '0')}</span> ${esc(p.title)}</h3>
  ${p.hint ? `<p class="muted">${esc(p.hint)}</p>` : ''}
  ${codeBlock(p.prompt)}
</article>`
    )
    .join('')}</div>`;
}

function linkCards(links) {
  return `<div class="grid g2">${links
    .map(
      l => `<article class="mini">
  <div class="num">${esc(l.tag || 'LINK')}</div>
  <h4><a href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${esc(l.title)}</a></h4>
  <p>${esc(l.description || '')}</p>
</article>`
    )
    .join('')}</div>`;
}

function stepList(steps) {
  return `<div class="steps">${steps
    .map((s, i) => `<div class="step"><div class="n">${i + 1}</div><div class="txt">${s}</div></div>`)
    .join('')}</div>`;
}

export { esc, shell, codeBlock, promptCards, linkCards, stepList };

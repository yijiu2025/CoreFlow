/**
 * LiquidGlass-Vue 详细介绍页面（自包含 HTML，含 CSS 液态玻璃交互体验）
 */
import { SUMMARY, COMPONENT_GROUPS, PROMPTS, LINKS } from './liquidglass-data.mjs';
import { esc, shell, codeBlock, promptCards, linkCards, stepList } from './game-dev-page-shell.mjs';

const LG_CSS = `
.lg-stage{position:relative;height:360px;border-radius:16px;border:1px solid rgba(255,255,255,.12);overflow:hidden;background:#0a1020;isolation:isolate}
.lg-bg{position:absolute;inset:-20%;z-index:0;filter:blur(2px);background:
 radial-gradient(circle at 18% 25%,#ff6b9d 0 18%,transparent 42%),
 radial-gradient(circle at 82% 18%,#5eead4 0 16%,transparent 40%),
 radial-gradient(circle at 70% 78%,#f59e0b 0 20%,transparent 46%),
 radial-gradient(circle at 28% 80%,#6366f1 0 22%,transparent 48%),
 linear-gradient(135deg,#1e1b4b,#0f766e 50%,#7c2d12)}
.lg-stage.animate .lg-bg{animation:lgFlow 9s ease-in-out infinite alternate}
@keyframes lgFlow{0%{transform:scale(1) rotate(0deg)}50%{transform:scale(1.08) rotate(3deg)}100%{transform:scale(1.03) rotate(-3deg)}}
.lg-stage::after{content:"";position:absolute;inset:0;z-index:1;pointer-events:none;background:linear-gradient(180deg,rgba(5,8,16,.12),rgba(5,8,16,.38))}
.lg-wrap{position:relative;z-index:2;height:100%;padding:16px;display:flex;align-items:center;justify-content:center}
.lg-card{width:min(100%,520px);padding:16px 16px 14px;border-radius:22px;background:rgba(255,255,255,.14);border:1px solid rgba(255,255,255,.45);box-shadow:0 18px 50px -18px rgba(0,0,0,.55),inset 0 1px 0 rgba(255,255,255,.55),inset 0 -1px 0 rgba(255,255,255,.12);backdrop-filter:blur(18px) saturate(1.5);-webkit-backdrop-filter:blur(18px) saturate(1.5);color:#fff;position:relative;overflow:hidden}
.lg-card::before{content:"";position:absolute;inset:-40% -20% auto;height:70%;background:linear-gradient(115deg,rgba(255,255,255,.34),transparent 45%);transform:rotate(-8deg);pointer-events:none}
.lg-card h3{margin:0 0 3px;font-size:15px;color:#fff;display:flex;align-items:center;gap:8px}
.lg-card .sub{margin:0 0 10px;font-size:10.5px;color:rgba(255,255,255,.8)}
.lg-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:9px}
.lg-seg{position:relative;display:inline-flex;padding:3px;border-radius:999px;background:rgba(255,255,255,.16);border:1px solid rgba(255,255,255,.3);backdrop-filter:blur(8px)}
.lg-seg button{position:relative;z-index:1;border:0;background:transparent;color:rgba(255,255,255,.85);font:inherit;font-size:10.5px;font-weight:700;padding:6px 12px;border-radius:999px;cursor:pointer}
.lg-seg button.on{color:#0f172a}
.lg-seg-ind{position:absolute;top:3px;left:3px;height:26px;border-radius:999px;background:rgba(255,255,255,.86);transition:left .28s cubic-bezier(.16,1,.3,1),width .28s;z-index:0}
.lg-btn{border:1px solid rgba(255,255,255,.45);background:rgba(255,255,255,.18);color:#fff;font:inherit;font-size:11px;font-weight:700;padding:7px 13px;border-radius:11px;cursor:pointer;backdrop-filter:blur(8px);box-shadow:inset 0 1px 0 rgba(255,255,255,.5),0 5px 14px -8px rgba(0,0,0,.5);transition:transform .15s,background .15s}
.lg-btn:hover{background:rgba(255,255,255,.28)}
.lg-btn:active{transform:scale(.96)}
.lg-btn.primary{background:linear-gradient(135deg,rgba(255,255,255,.4),rgba(255,255,255,.18));border-color:rgba(255,255,255,.7)}
.lg-switch{position:relative;width:42px;height:24px;border-radius:999px;border:1px solid rgba(255,255,255,.45);background:rgba(255,255,255,.16);cursor:pointer;padding:0}
.lg-switch i{position:absolute;top:2px;left:2px;width:18px;height:18px;border-radius:50%;background:#fff;box-shadow:0 2px 5px rgba(0,0,0,.3);transition:transform .22s cubic-bezier(.34,1.56,.64,1)}
.lg-switch.on{background:rgba(110,231,183,.42)}
.lg-switch.on i{transform:translateX(18px)}
.lg-slider{-webkit-appearance:none;appearance:none;width:150px;height:6px;border-radius:999px;background:rgba(255,255,255,.26);outline:none}
.lg-slider::-webkit-slider-thumb{-webkit-appearance:none;width:16px;height:16px;border-radius:50%;background:#fff;border:1px solid rgba(255,255,255,.8);box-shadow:0 2px 6px rgba(0,0,0,.35);cursor:pointer}
.lg-slider::-moz-range-thumb{width:16px;height:16px;border-radius:50%;background:#fff;border:1px solid rgba(255,255,255,.8);cursor:pointer}
.lg-label{font-size:10px;color:rgba(255,255,255,.86);font-weight:600}
.lg-toast{position:absolute;left:50%;bottom:16px;transform:translate(-50%,10px);z-index:5;padding:7px 13px;border-radius:999px;background:rgba(15,23,42,.82);border:1px solid rgba(255,255,255,.25);color:#fff;font-size:10.5px;font-weight:650;opacity:0;pointer-events:none;transition:.2s;backdrop-filter:blur(10px)}
.lg-toast.show{opacity:1;transform:translate(-50%,0)}
.lg-sheet-bg{position:absolute;inset:0;z-index:3;background:rgba(4,8,18,.42);opacity:0;pointer-events:none;transition:.2s}
.lg-sheet{position:absolute;left:10px;right:10px;bottom:10px;z-index:4;padding:12px 13px;border-radius:18px;background:rgba(255,255,255,.16);border:1px solid rgba(255,255,255,.45);backdrop-filter:blur(20px) saturate(1.5);color:#fff;transform:translateY(120%);transition:transform .26s cubic-bezier(.16,1,.3,1);box-shadow:0 18px 40px -16px rgba(0,0,0,.55)}
.lg-stage.sheet-open .lg-sheet{transform:none}
.lg-stage.sheet-open .lg-sheet-bg{opacity:1;pointer-events:auto}
.lg-sheet h4{margin:0 0 4px;font-size:12px;color:#fff}
.lg-sheet p{margin:0 0 8px;font-size:10.5px;color:rgba(255,255,255,.82)}
.lg-demo-bar{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:8px}
.lg-demo-bar button{padding:5px 9px;border-radius:8px;border:1px solid rgba(255,255,255,.15);background:rgba(255,255,255,.06);color:#dbe6f7;font:inherit;font-size:10px;cursor:pointer}
.lg-demo-bar button.on{border-color:var(--accent);color:var(--accent)}
.lg-comp{display:flex;flex-direction:column;gap:4px}
.lg-comp .top{display:flex;justify-content:space-between;gap:8px;align-items:flex-start}
.lg-comp code{font-size:10px}
`;

const LG_SCRIPT = `
(function(){
  var stage = document.getElementById('lgStage');
  if(!stage) return;
  var seg = stage.querySelector('.lg-seg');
  var segInd = stage.querySelector('.lg-seg-ind');
  var segBtns = Array.prototype.slice.call(stage.querySelectorAll('.lg-seg button'));
  var segVal = document.getElementById('lgSegVal');
  function placeInd(btn){
    if(!seg || !segInd || !btn) return;
    segInd.style.left = btn.offsetLeft + 'px';
    segInd.style.width = btn.offsetWidth + 'px';
  }
  segBtns.forEach(function(b){
    b.addEventListener('click', function(){
      segBtns.forEach(function(x){ x.classList.toggle('on', x===b); });
      if(segVal) segVal.textContent = b.getAttribute('data-label');
      placeInd(b);
    });
  });
  setTimeout(function(){ placeInd(stage.querySelector('.lg-seg button.on')); }, 0);
  document.querySelectorAll('.tab').forEach(function(tab){
    tab.addEventListener('click', function(){ setTimeout(function(){ placeInd(stage.querySelector('.lg-seg button.on')); }, 60); });
  });
  window.addEventListener('resize', function(){ placeInd(stage.querySelector('.lg-seg button.on')); });
  var count = 0;
  var countBtn = document.getElementById('lgCountBtn');
  var countVal = document.getElementById('lgCountVal');
  var toast = document.getElementById('lgToast');
  var toastTimer = 0;
  function showToast(msg){
    if(!toast) return;
    toast.textContent = msg;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function(){ toast.classList.remove('show'); }, 1600);
  }
  if(countBtn) countBtn.addEventListener('click', function(){
    count += 1;
    if(countVal) countVal.textContent = String(count);
    showToast('已点击 ' + count + ' 次');
  });
  var sw = document.getElementById('lgSwitch');
  if(sw) sw.addEventListener('click', function(){ sw.classList.toggle('on'); sw.setAttribute('aria-checked', sw.classList.contains('on') ? 'true' : 'false'); });
  var slider = document.getElementById('lgSlider');
  var sliderVal = document.getElementById('lgSliderVal');
  if(slider) slider.addEventListener('input', function(){ if(sliderVal) sliderVal.textContent = slider.value + '%'; });
  var sheetBtn = document.getElementById('lgSheetBtn');
  var sheetBg = stage.querySelector('.lg-sheet-bg');
  function closeSheet(){ stage.classList.remove('sheet-open'); }
  if(sheetBtn) sheetBtn.addEventListener('click', function(){ stage.classList.add('sheet-open'); });
  if(sheetBg) sheetBg.addEventListener('click', closeSheet);
  var sheetOk = stage.querySelector('[data-sheet-close]');
  if(sheetOk) sheetOk.addEventListener('click', closeSheet);
  var bgBtn = document.getElementById('lgBgBtn');
  if(bgBtn) bgBtn.addEventListener('click', function(){
    stage.classList.toggle('animate');
    bgBtn.classList.toggle('on');
    bgBtn.textContent = stage.classList.contains('animate') ? '动态背景：开' : '动态背景：关';
  });
})();
`;

function buildLiquidGlassPage() {
  const compHtml = COMPONENT_GROUPS.map(
    g => `<div class="card"><h3>${esc(g.title)} <span class="muted">${esc(g.en)}</span></h3><div class="grid g2">${g.items
      .map(([en, zh, d]) => `<article class="mini lg-comp"><div class="top"><span class="name" style="font-family:ui-monospace,Consolas,monospace;font-size:10.5px;color:var(--accent);word-break:break-word">${esc(en)}</span><span class="tag accent">${esc(zh)}</span></div><p>${esc(d)}</p></article>`)
      .join('')}</div></div>`
  ).join('');

  const demoHtml = `<div class="lg-stage animate" id="lgStage">
  <div class="lg-bg"></div>
  <div class="lg-wrap">
    <div class="lg-card">
      <h3>LiquidGlass Playground <span class="tag accent">CSS 模拟</span></h3>
      <p class="sub">彩色流动背景 + backdrop-filter 毛玻璃 / 高光边缘；点击按钮、切分段、开抽屉体验组件交互。</p>
      <div class="lg-row">
        <div class="lg-seg" role="tablist" aria-label="时间范围">
          <span class="lg-seg-ind"></span>
          <button type="button" class="on" data-label="日">日</button>
          <button type="button" data-label="周">周</button>
          <button type="button" data-label="月">月</button>
        </div>
        <span class="lg-label">当前：<b id="lgSegVal">日</b></span>
      </div>
      <div class="lg-row">
        <span class="lg-label">玻璃开关</span>
        <button type="button" class="lg-switch on" id="lgSwitch" role="switch" aria-checked="true" aria-label="玻璃开关"><i></i></button>
        <span class="lg-label" style="margin-left:8px">音量 <b id="lgSliderVal">68%</b></span>
        <input type="range" min="0" max="100" value="68" class="lg-slider" id="lgSlider" aria-label="音量" />
      </div>
      <div class="lg-row">
        <button type="button" class="lg-btn primary" id="lgCountBtn">点一下</button>
        <span class="lg-label">已点击 <b id="lgCountVal">0</b> 次</span>
        <button type="button" class="lg-btn" id="lgSheetBtn">打开底部抽屉</button>
      </div>
    </div>
  </div>
  <div class="lg-sheet-bg"></div>
  <div class="lg-sheet" role="dialog" aria-label="玻璃底部抽屉">
    <h4>GlassSheet · 底部抽屉</h4>
    <p>真实组件支持 v-model 开合、snap-points 多段吸附、showClose / dismissible / tint / live；这里演示点击外部或按钮关闭。</p>
    <button type="button" class="lg-btn primary" data-sheet-close>关闭抽屉</button>
  </div>
  <div class="lg-toast" id="lgToast" role="status" aria-live="polite"></div>
</div>
<div class="lg-demo-bar"><button type="button" class="on" id="lgBgBtn">动态背景：开</button><span class="muted">提示：这是用 CSS 毛玻璃模拟的交互示意；真实库的折射由 WebGL2 渲染。</span></div>`;

  const tabs = [
    {
      id: 'overview',
      label: '概览',
      html: `<div class="callout"><b>${esc(SUMMARY)}</b></div>
<div class="grid g3">
  <article class="card"><div class="num">26 + 1</div><h3>26 个组件 + 扫幕过渡</h3><p>从按钮、卡片、表单控件到抽屉、对话框、Toast、底部导航、滑动列表，以及 sweepPage / sweepFrom 页面过渡。</p></article>
  <article class="card"><div class="num">WebGL2</div><h3>实时折射 / 色散 / 高光</h3><p>玻璃表面实时折射背景颜色与图案，带边缘高光与轻微色散；页面组件共享 WebGL2 渲染器。</p></article>
  <article class="card"><div class="num">Fallback</div><h3>CSS 毛玻璃降级</h3><p>WebGL2 不可用时自动降级为 CSS 毛玻璃，组件依然可操作；扫幕过渡不支持时 sweepPage 返回 false。</p></article>
</div>
<div class="card"><h3>它还包含</h3>
  <ul style="margin:6px 0 0;padding-left:18px;display:grid;gap:5px;font-size:11.5px;color:#b9c6dc;line-height:1.7">
    <li><b>动态背景 live：</b>支持滚动色带 / 动态背景；静态背景用默认参数。</li>
    <li><b>Glass Playground：</b>在线调折射 / 色散 / 磨砂参数，本地图片只在浏览器内处理。</li>
    <li><b>键盘与 ARIA：</b>Vue 版 UI SDK 为控件提供键盘操作、焦点管理与 ARIA 语义。</li>
    <li><b>reduced-motion：</b>尊重 prefers-reduced-motion（如 GlassSwipeList 直接移除项）。</li>
    <li><b>实验性 GlassEngine / GlassView：</b>与组件共享渲染引擎；SSR / 无 WebGL2 时 getGlassEngine() 返回 null。</li>
  </ul>
</div>`
    },
    { id: 'components', label: '组件一览', html: compHtml },
    { id: 'demo', label: '在线体验', html: demoHtml },
    {
      id: 'install',
      label: '安装与用法',
      html: `<div class="card"><h3>安装（Vue 3.5+）</h3>${codeBlock('npm install @thegw/liquidglass-vue\n# 或 pnpm / yarn / bun')}<p class="muted" style="margin-top:6px">在应用入口只导入一次样式：</p>${codeBlock("import '@thegw/liquidglass-vue/style.css'")}</div>
<div class="card"><h3>基础示例</h3>${codeBlock(`<script setup lang="ts">
import { ref } from 'vue'
import { GlassButton, GlassCard } from '@thegw/liquidglass-vue'

const count = ref(0)
</script>

<template>
  <div class="scene">
    <GlassCard class="card">
      <p aria-live="polite">已点击 {{ count }} 次</p>
      <GlassButton @click="count++">点一下</GlassButton>
    </GlassCard>
  </div>
</template>`)}</div>
<div class="card"><h3>关键用法要点</h3>${stepList([
        '<b>GlassTabBar：</b>mode="both"（默认图标+文字）/ "icon" / "text"；向下滚动可收起为图标；支持 :mode="{ expanded: \'both\', collapsed: \'text\' }"；每项需要 label。',
        '<b>GlassSheet：</b>v-model 控制开合、v-model:snap 当前比例、snap-points（如 [0.3, 0.6, 0.9]）、showClose（默认 true）、dismissible、tint、live。',
        '<b>GlassSwipeList：</b>exitAnimation 可选 particles（默认）/ slide / scale / fold / liquid；每项需要稳定 id。',
        '<b>GlassRadioGroup / GlassRadio：</b>v-model 绑定选中值（null 可清空）；options 或默认插槽；设置 name 时表单只提交选中值。',
        '<b>扫幕过渡：</b>sweepPage() / sweepFrom() 基于 View Transition API；不支持时 sweepPage() 返回 false，调用方继续普通更新。',
        '<b>GlassEngine / GlassView：</b>getGlassEngine() 在 SSR / 无 WebGL2 时返回 null；准备静态降级并在 view.lost() 恢复。'
      ])}</div>`
    },
    {
      id: 'notes',
      label: '浏览器与注意',
      html: `<div class="grid g2">
  <article class="card"><h3>环境要求</h3>
    <p><b>Vue 3.5+</b>（本地开发 Node.js 22.12+）；背景折射依赖 <b>WebGL2</b>；扫幕过渡依赖 <b>View Transition API</b>。</p>
    <p>WebGL2 不可用时会降级为 CSS 毛玻璃；扫幕过渡不支持时 sweepPage 返回 false。</p>
  </article>
  <article class="card"><h3>性能与可访问性</h3>
    <p>页面玻璃组件共享 WebGL2 上下文，只在画面需要更新时绘制；不要为每个组件单独创建引擎。提供键盘 / 焦点 / ARIA 与 prefers-reduced-motion 降级。</p>
  </article>
  <article class="card"><h3>SSR</h3><p>getGlassEngine() 在服务端返回 null；不要在 SSR 直接创建引擎，保留静态降级。</p></article>
  <article class="card"><h3>许可与来源</h3><p>MIT 许可；上游为 Bilal Abdullah Gürşen 的 Liquid Glass UI（基于上游 commit 476bd84，保留上游版权与许可 LICENSE.upstream）。</p><p class="muted">信息核对：GitHub README 与官网 2026-12-22；组件 API 以仓库 / 官网文档为准。</p></article>
</div>`
    },
    { id: 'prompt', label: '提示词', html: promptCards(PROMPTS) },
    { id: 'links', label: '来源与链接', html: `<div class="callout">来源视频：@GW Nexus · 2026-12-10 · 抖音</div>${linkCards(LINKS)}` }
  ];

  return shell({
    title: 'LiquidGlass-Vue：Vue 3 液态玻璃组件库详细介绍',
    accent: '#7dd3fc',
    accent2: '#f472b6',
    kicker: 'LIQUID GLASS · VUE 3 COMPONENT LIBRARY',
    heading: 'LiquidGlass-Vue：<em>Vue 3 液态玻璃组件库</em>',
    sub: '实时折射背景的 Vue 3 液态玻璃组件库：26 个组件 + 扫幕过渡、WebGL2 折射与 CSS 降级、动态背景、Glass Playground、键盘 / ARIA。',
    meta: ['@GW Nexus', '2026-12-10 · 来源视频'],
    tags: ['Vue 3', '液态玻璃', 'WebGL2', '组件库', 'MIT'],
    stats: [
      ['26', '个组件 + 扫幕过渡'],
      ['WebGL2', '实时折射 / 色散'],
      ['CSS', '毛玻璃自动降级'],
      ['MIT', '开源许可']
    ],
    keypoints: [
      '<b>不是普通毛玻璃：</b>玻璃表面实时折射背景颜色与图案，带边缘高光和轻微色散；页面组件共享 WebGL2 渲染器。',
      '<b>26 个组件：</b>按钮 / 底部导航 / 分段 / 滑动确认 / 滑动列表 / 卡片 / 轮播 / 表单全套 / 抽屉 / 对话框 / Toast / 思考球等。',
      '<b>降级完整：</b>无 WebGL2 用 CSS 毛玻璃；无 View Transition API 时 sweepPage() 返回 false；SSR 下 getGlassEngine() 返回 null。',
      '<b>可调参：</b>Glass Playground 在线调折射 / 色散 / 磨砂，本地图片只在浏览器内处理。'
    ],
    tabs,
    extraCss: LG_CSS,
    script: LG_SCRIPT
  });
}

export { buildLiquidGlassPage };

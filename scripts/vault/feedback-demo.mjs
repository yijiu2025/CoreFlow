/**
 * 9 种通知 & 反馈 UI 组件的自包含 HTML 交互演示 + 截图 / 封面构建
 *
 * 每个组件一个独立演示页（零外链、无外部请求），可直接在 vault media-block iframe 中运行：
 * Toast / Snackbar / Notice Bar / Modal Dialog / Bottom Sheet / Inline Error / Tooltip / Coach Mark / Badge。
 *
 * @author yijiu2025
 * @since 2026-12-22
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildScreenshotCover } from './cover-builder.mjs';
import { COMPONENTS, COMPONENT_KEYS } from './feedback-components-data.mjs';

const ASSET_DIR = fileURLToPath(new URL('./assets/feedback-components/', import.meta.url));

/** 返回某组件的截图（带 buffer） */
function getShots(key) {
  const c = COMPONENTS[key];
  return c.screenshots.map(s => ({ ...s, buffer: fs.readFileSync(path.join(ASSET_DIR, s.file)) }));
}

/** 构建封面（截图满版 + 文字叠层） */
function buildCover(key) {
  const c = COMPONENTS[key];
  return buildScreenshotCover({
    imagePath: new URL(`./assets/feedback-components/${c.screenshots[0].file}`, import.meta.url),
    imagePosition: 'center',
    kicker: `FEEDBACK UI · CASE ${c.no} / 09`,
    titleHtml: `${c.slug}<br><em>${c.en}</em>`,
    subtitle: c.summary.slice(0, 86),
    tags: [
      { label: '场景', value: c.motion.trigger.slice(0, 26) },
      { label: '时长', value: c.motion.duration },
      { label: '模式', value: `${c.no} / 09` }
    ],
    accent: c.accent,
    shade: 'rgba(7,10,18,.95)',
    footerLeft: '9 FEEDBACK COMPONENTS · AI PROMPT',
    footerRight: '@Clip设计夹 · 2026-12-01'
  });
}

const ESC = s => String(s || '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

const SHARED_CSS = `
*{box-sizing:border-box}
html,body{margin:0;background:#0c111b;color:#e9eef8;font-family:"PingFang SC","Microsoft YaHei",system-ui,sans-serif}
body{padding:14px;line-height:1.5}
.app{max-width:1080px;margin:0 auto;display:flex;flex-direction:column;gap:10px}
header.top{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:8px;padding:12px 15px;border:1px solid rgba(255,255,255,.1);border-radius:14px;background:linear-gradient(135deg,rgba(255,255,255,.06),rgba(9,14,24,.92))}
.kicker{font-family:ui-monospace,Consolas,monospace;font-size:10px;letter-spacing:.13em;color:#8fa3c2;font-weight:700}
h1{margin:4px 0 2px;font-size:clamp(21px,3.2vw,30px);line-height:1.15;letter-spacing:-.02em}
h1 em{font-style:normal;color:var(--accent)}
.sub{margin:0;font-size:11.5px;color:#aebbd4;max-width:780px}
.stage{position:relative;min-height:440px;padding:16px;border-radius:16px;border:1px solid rgba(255,255,255,.1);background:#f3f0ea;color:#1d2433;overflow:hidden;display:flex;align-items:center;justify-content:center}
.fs-card{width:min(100%,420px);padding:16px;border-radius:14px;border:1px solid #e5dfd4;background:#fff;box-shadow:0 14px 34px -20px rgba(20,26,40,.35)}
.fs-card h2{margin:0 0 5px;font-size:15px}
.fs-card p{margin:0 0 10px;font-size:11.5px;color:#727b8c;line-height:1.6}
.fs-btn{height:34px;padding:0 14px;border-radius:9px;border:1px solid #ddd6ca;background:#fff;color:#333b48;font:inherit;font-size:12px;font-weight:600;cursor:pointer}
.fs-btn:hover{border-color:#bdb5a7}
.fs-btn.primary{background:var(--accent);border-color:var(--accent);color:#fff}
.fs-btn.primary:hover{filter:brightness(.95)}
.fs-btn.danger{background:#fff;border-color:#f3c4c4;color:#d92d20}
.fs-btn.ghost{background:#faf8f4}
.fs-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.fs-label{display:block;font-size:11px;font-weight:600;margin-bottom:5px;color:#3d4554}
.fs-input{width:100%;height:36px;padding:0 11px;border-radius:9px;border:1px solid #dcd5c8;background:#fff;font:inherit;font-size:12px;color:#1d2433;outline:none;transition:border-color .15s,box-shadow .15s}
.fs-input:focus{border-color:var(--accent);box-shadow:0 0 0 3px color-mix(in srgb,var(--accent) 18%,transparent)}
.fs-input.is-invalid{border-color:#e5484d;box-shadow:0 0 0 3px rgba(229,72,77,.14)}
.fs-error{margin:6px 0 0;font-size:11px;color:#dc2626;display:none}
.fs-error.show{display:block}
.fs-ok{margin:6px 0 0;font-size:11px;color:#16a34a;display:none}.fs-ok.show{display:block}
.fs-toast{position:absolute;left:50%;bottom:24px;transform:translate(-50%,12px);display:inline-flex;align-items:center;gap:7px;padding:9px 14px;border-radius:10px;background:#1c2433;color:#fff;font-size:12px;font-weight:600;opacity:0;pointer-events:none;transition:opacity .18s ease,transform .18s ease;box-shadow:0 12px 28px -12px rgba(0,0,0,.45)}
.fs-toast.show{opacity:1;transform:translate(-50%,0)}
.fs-snackbar{position:absolute;left:16px;right:16px;bottom:18px;max-width:420px;margin:0 auto;display:flex;align-items:center;gap:12px;padding:11px 14px;border-radius:11px;background:#262e3d;color:#f7f9fc;font-size:12px;opacity:0;transform:translateY(18px);pointer-events:none;transition:opacity .2s ease,transform .2s ease;box-shadow:0 14px 30px -14px rgba(0,0,0,.5)}
.fs-snackbar.show{opacity:1;transform:translateY(0);pointer-events:auto}
.fs-snackbar span{flex:1}
.fs-text-btn{border:0;background:transparent;color:#7cc4ff;font:inherit;font-size:12px;font-weight:700;cursor:pointer;padding:4px 6px;border-radius:6px}
.fs-text-btn:hover{background:rgba(124,196,255,.12)}
.fs-notice{width:min(100%,560px);display:flex;align-items:center;gap:8px;padding:10px 12px;border-radius:10px;border:1px solid #cfe0fb;background:#eff6ff;color:#1e4d92;font-size:11.5px}
.fs-notice svg{width:16px;height:16px;flex:none;color:#2563eb}
.fs-notice span{flex:1;min-width:0}
.fs-notice a{color:#2563eb;font-weight:700;text-decoration:none;white-space:nowrap;cursor:pointer}
.fs-notice button{border:0;background:transparent;color:#6b8fc7;font:inherit;cursor:pointer;padding:2px 4px;line-height:1}
.fs-notice-wrap{position:absolute;top:14px;left:16px;right:16px;display:flex;flex-direction:column;gap:8px;align-items:center}
.fs-backdrop{position:absolute;inset:0;background:rgba(15,22,35,.45);display:flex;align-items:center;justify-content:center;padding:16px;opacity:0;visibility:hidden;transition:opacity .18s ease,visibility .18s ease;z-index:5}
.fs-backdrop.show{opacity:1;visibility:visible}
.fs-modal{width:min(100%,320px);padding:16px;border-radius:14px;background:#fff;box-shadow:0 24px 50px -18px rgba(0,0,0,.45);transform:scale(.96);transition:transform .18s ease}
.fs-backdrop.show .fs-modal{transform:scale(1)}
.fs-modal h3{margin:0 0 6px;font-size:14.5px;color:#172033}
.fs-modal p{margin:0 0 14px;font-size:11.5px;color:#697386;line-height:1.6}
.fs-modal-actions{display:flex;justify-content:flex-end;gap:8px}
.fs-backdrop--sheet{align-items:flex-end;padding:0}
.fs-sheet{width:min(100%,420px);margin:0 auto;padding:8px 12px 14px;border-radius:16px 16px 0 0;background:#fff;box-shadow:0 -16px 40px -18px rgba(0,0,0,.4);transform:translateY(100%);transition:transform .24s cubic-bezier(.22,1,.36,1)}
.fs-backdrop--sheet.show .fs-sheet{transform:translateY(0)}
.fs-handle{width:38px;height:4px;border-radius:999px;background:#d6cfc3;margin:2px auto 10px}
.fs-sheet-item{display:flex;width:100%;align-items:center;justify-content:center;height:42px;border:0;border-bottom:1px solid #f0ece4;background:transparent;font:inherit;font-size:12.5px;color:#293242;cursor:pointer}
.fs-sheet-item:last-child{border-bottom:0}
.fs-sheet-item:hover{background:#faf8f4}
.fs-sheet-item.danger{color:#dc2626}
.fs-stat-row{display:flex;align-items:center;gap:5px;margin-bottom:4px;font-size:11px;color:#6d7688}
.fs-info{position:relative;display:inline-grid;place-items:center;width:17px;height:17px;padding:0;border-radius:50%;border:1px solid #cbd5e1;background:#fff;color:#64748b;font:inherit;font-size:10px;font-weight:700;cursor:pointer}
.fs-big{font-size:28px;font-weight:750;color:#192233;letter-spacing:-.02em}
.fs-tip{position:absolute;left:50%;bottom:calc(100% + 9px);transform:translate(-50%,4px);white-space:nowrap;padding:7px 10px;border-radius:8px;background:#1f2937;color:#fff;font-size:11px;opacity:0;visibility:hidden;transition:opacity .15s ease,transform .15s ease,visibility .15s ease;pointer-events:none;z-index:3;box-shadow:0 10px 24px -10px rgba(0,0,0,.45)}
.fs-tip::after{content:"";position:absolute;left:50%;top:100%;transform:translateX(-50%);border:5px solid transparent;border-top-color:#1f2937}
.fs-tip.show{opacity:1;visibility:visible;transform:translate(-50%,0)}
.fs-tooltip-card{position:relative;width:min(100%,360px);padding:16px;border-radius:14px;border:1px solid #e5dfd4;background:#fff}
.fs-plus{width:42px;height:42px;border-radius:50%;border:0;background:var(--accent);color:#fff;font-size:22px;font-weight:500;cursor:pointer;display:grid;place-items:center;line-height:1}
.fs-coach{position:absolute;inset:0;z-index:6;display:none}
.fs-coach.show{display:block}
.fs-spot{position:absolute;border-radius:50%;box-shadow:0 0 0 9999px rgba(15,22,35,.58);pointer-events:none}
.fs-coach-bubble{position:absolute;width:190px;padding:11px 12px;border-radius:11px;background:#fff;box-shadow:0 18px 40px -18px rgba(0,0,0,.45);font-size:11.5px;color:#273043;opacity:0;transform:scale(.96);transition:opacity .18s ease,transform .18s ease}
.fs-coach.show .fs-coach-bubble{opacity:1;transform:scale(1)}
.fs-coach-bubble p{margin:0 0 9px;line-height:1.55}
.fs-coach-bubble button{height:28px;padding:0 11px;border-radius:8px;border:1px solid #ddd6ca;background:#fff;font:inherit;font-size:11px;font-weight:650;cursor:pointer}
.fs-badge-row{display:flex;gap:14px;align-items:center;margin-bottom:12px}
.fs-icon-btn{position:relative;width:40px;height:40px;border-radius:11px;border:1px solid #e3ddd2;background:#fff;color:#3c4556;display:grid;place-items:center;cursor:pointer}
.fs-icon-btn svg{width:19px;height:19px}
.fs-badge{position:absolute;top:-5px;right:-6px;min-width:18px;height:18px;padding:0 5px;border-radius:999px;background:#e5484d;color:#fff;font-size:9.5px;font-weight:750;display:grid;place-items:center;line-height:1;box-shadow:0 0 0 2px #fff}
.fs-badge.hide{display:none}
.fs-badge-btns{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}
.fs-badge-btns button{height:28px;padding:0 10px;border-radius:8px;border:1px solid #ddd6ca;background:#fff;font:inherit;font-size:10.5px;cursor:pointer}
.fs-badge-btns button.on{border-color:var(--accent);color:var(--accent);font-weight:700}
.fs-muted{font-size:10.5px;color:#818b9d}
.prompt-card{padding:10px 12px;border-radius:12px;border:1px solid rgba(255,255,255,.1);background:rgba(15,23,42,.72)}
.prompt-card b{display:block;font-size:10.5px;color:#8fb8ff;margin-bottom:4px;letter-spacing:.02em}
.prompt-card p{margin:0;font-size:11.5px;color:#c8d3e6;line-height:1.65}
@media(prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}
`;

const DEMOS = {
  toast: {
    html: `<div class="fs-card">
  <h2>心愿单</h2>
  <p>点击按钮，在屏幕底部显示一条 Toast，2 秒后自动消失。</p>
  <button class="fs-btn primary" id="toastBtn">加入心愿单</button>
</div>
<div class="fs-toast" id="toast" role="status" aria-live="polite">已加入心愿单</div>`,
    js: `(function(){const btn=document.getElementById('toastBtn'),toast=document.getElementById('toast');let timer=null;btn.addEventListener('click',()=>{toast.classList.remove('show');void toast.offsetWidth;toast.classList.add('show');clearTimeout(timer);timer=setTimeout(()=>toast.classList.remove('show'),2000);});})();`
  },
  snackbar: {
    html: `<div class="fs-card">
  <h2 id="tripTitle">大阪 3 晚 4 天</h2>
  <p id="tripDesc">点击删除后，底部浮出一条 Snackbar，可点「撤销」恢复。</p>
  <button class="fs-btn danger" id="delBtn">删除行程</button>
</div>
<div class="fs-snackbar" id="snackbar" role="status" aria-live="polite"><span id="snackText">已删除行程</span><button class="fs-text-btn" id="undoBtn">撤销</button></div>`,
    js: `(function(){const del=document.getElementById('delBtn'),bar=document.getElementById('snackbar'),undo=document.getElementById('undoBtn'),title=document.getElementById('tripTitle'),desc=document.getElementById('tripDesc'),text=document.getElementById('snackText');let timer=null,deleted=false;function hide(){bar.classList.remove('show');clearTimeout(timer);}function restore(){deleted=false;title.textContent='大阪 3 晚 4 天';desc.textContent='点击删除后，底部浮出一条 Snackbar，可点「撤销」恢复。';del.disabled=false;hide();}del.addEventListener('click',()=>{deleted=true;title.textContent='已删除行程';desc.textContent='行程已删除，可在底部 Snackbar 点击「撤销」恢复。';text.textContent='已删除行程';del.disabled=true;bar.classList.add('show');clearTimeout(timer);timer=setTimeout(hide,4000);});undo.addEventListener('click',(e)=>{e.stopPropagation();if(deleted)restore();});})();`
  },
  'notice-bar': {
    html: `<div class="fs-notice-wrap">
  <div class="fs-notice" id="notice" role="region" aria-label="公告">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 11l18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/></svg>
    <span>优惠券将在 3 天后截止</span>
    <a href="#" id="noticeDetail">查看详情</a>
    <button type="button" id="noticeClose" aria-label="关闭公告">✕</button>
  </div>
  <button class="fs-btn ghost" id="noticeReopen" style="display:none">重新显示通告</button>
</div>
<div class="fs-card" style="margin-top:60px">
  <h2>首页内容</h2>
  <p>通告栏嵌在导航栏下方 / 内容流顶部，不打断页面操作。</p>
</div>`,
    js: `(function(){const n=document.getElementById('notice'),close=document.getElementById('noticeClose'),reopen=document.getElementById('noticeReopen'),detail=document.getElementById('noticeDetail');close.addEventListener('click',()=>{n.style.display='none';reopen.style.display='inline-flex';});reopen.addEventListener('click',()=>{n.style.display='flex';reopen.style.display='none';});detail.addEventListener('click',(e)=>{e.preventDefault();detail.textContent='已查看详情';});})();`
  },
  'modal-dialog': {
    html: `<div class="fs-card">
  <h2>订单支付</h2>
  <p>点击支付，弹出模态对话框；处理完之前无法回到原页面。</p>
  <button class="fs-btn primary" id="openModal">支付 ¥128</button>
  <p class="fs-muted" id="modalResult" style="margin-top:10px"></p>
</div>
<div class="fs-backdrop" id="modalBackdrop">
  <div class="fs-modal" role="dialog" aria-modal="true" aria-labelledby="modalTitle">
    <h3 id="modalTitle">要支付吗？</h3>
    <p>支付后取消将收取手续费</p>
    <div class="fs-modal-actions">
      <button class="fs-btn" id="cancelModal">取消</button>
      <button class="fs-btn primary" id="confirmModal">支付</button>
    </div>
  </div>
</div>`,
    js: `(function(){const bd=document.getElementById('modalBackdrop'),open=document.getElementById('openModal'),cancel=document.getElementById('cancelModal'),ok=document.getElementById('confirmModal'),res=document.getElementById('modalResult');function show(){bd.classList.add('show');ok.focus();}function hide(msg){bd.classList.remove('show');open.focus();if(msg)res.textContent=msg;}open.addEventListener('click',show);cancel.addEventListener('click',()=>hide('已取消支付'));ok.addEventListener('click',()=>hide('支付成功'));bd.addEventListener('click',e=>{if(e.target===bd)hide('点遮罩关闭');});document.addEventListener('keydown',e=>{if(e.key==='Escape'&&bd.classList.contains('show'))hide('按 Esc 关闭');});})();`
  },
  'bottom-sheet': {
    html: `<div class="fs-card">
  <h2>行程详情</h2>
  <p>点击「选项」，底部操作面板从屏幕下方滑出；顶部有拖动条，支持点击外部关闭。</p>
  <button class="fs-btn primary" id="openSheet">选项</button>
  <p class="fs-muted" id="sheetResult" style="margin-top:10px"></p>
</div>
<div class="fs-backdrop fs-backdrop--sheet" id="sheetBackdrop">
  <div class="fs-sheet" role="dialog" aria-modal="true" aria-label="操作选项">
    <div class="fs-handle"></div>
    <button class="fs-sheet-item" data-act="分享">分享</button>
    <button class="fs-sheet-item" data-act="重命名">重命名</button>
    <button class="fs-sheet-item danger" data-act="删除">删除</button>
  </div>
</div>`,
    js: `(function(){const bd=document.getElementById('sheetBackdrop'),open=document.getElementById('openSheet'),res=document.getElementById('sheetResult');function show(){bd.classList.add('show');}function hide(msg){bd.classList.remove('show');open.focus();if(msg)res.textContent=msg;}open.addEventListener('click',show);bd.addEventListener('click',e=>{if(e.target===bd)hide('点击外部关闭');});bd.querySelectorAll('.fs-sheet-item').forEach(btn=>btn.addEventListener('click',()=>hide('已选择：'+btn.dataset.act)));document.addEventListener('keydown',e=>{if(e.key==='Escape'&&bd.classList.contains('show'))hide('按 Esc 关闭');});})();`
  },
  'inline-error': {
    html: `<form class="fs-card" id="emailForm" novalidate>
  <h2>订阅通知</h2>
  <p>提交表单时校验邮箱；错误时红框 + 红字，不弹窗不加遮罩。</p>
  <label class="fs-label" for="emailInput">电子邮箱</label>
  <input class="fs-input" id="emailInput" type="email" placeholder="clipedesign@ulux" autocomplete="email" aria-describedby="emailError" />
  <p class="fs-error" id="emailError" role="alert">请检查邮箱格式</p>
  <p class="fs-ok" id="emailOk">邮箱格式正确</p>
  <button class="fs-btn primary" type="submit" style="margin-top:10px">提交</button>
</form>`,
    js: `(function(){const form=document.getElementById('emailForm'),input=document.getElementById('emailInput'),err=document.getElementById('emailError'),ok=document.getElementById('emailOk');function validate(){const v=input.value.trim();const valid=/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(v);input.classList.toggle('is-invalid',!valid);input.setAttribute('aria-invalid',String(!valid));err.classList.toggle('show',!valid);ok.classList.toggle('show',valid);return valid;}form.addEventListener('submit',e=>{e.preventDefault();validate();});input.addEventListener('input',()=>{if(input.classList.contains('is-invalid'))validate();});})();`
  },
  tooltip: {
    html: `<div class="fs-tooltip-card">
  <div class="fs-stat-row">本月储蓄率
    <button class="fs-info" id="tipBtn" type="button" aria-describedby="tipText" aria-label="查看计算口径">i</button>
    <div class="fs-tip" id="tipText" role="tooltip">按最近 3 个月支出计算</div>
  </div>
  <div class="fs-big">24%</div>
  <p class="fs-muted" style="margin:10px 0 0">悬停 / 聚焦 300ms 后浮出气泡；鼠标移开即消失；移动端点击触发。</p>
</div>`,
    js: `(function(){const btn=document.getElementById('tipBtn'),tip=document.getElementById('tipText');let timer=null;function show(){clearTimeout(timer);timer=setTimeout(()=>tip.classList.add('show'),300);}function hide(){clearTimeout(timer);tip.classList.remove('show');}btn.addEventListener('mouseenter',show);btn.addEventListener('mouseleave',hide);btn.addEventListener('focus',show);btn.addEventListener('blur',hide);btn.addEventListener('click',e=>{e.stopPropagation();if(tip.classList.contains('show'))hide();else{clearTimeout(timer);tip.classList.add('show');}});document.addEventListener('click',e=>{if(!btn.contains(e.target))hide();});document.addEventListener('keydown',e=>{if(e.key==='Escape')hide();});})();`
  },
  'coach-mark': {
    html: `<div class="fs-card">
  <h2>我的项目</h2>
  <p>首次进入项目页时，半透明遮罩覆盖全页，把 + 按钮挖空高亮。</p>
  <button class="fs-plus" id="coachTarget" type="button" aria-label="连接账户">+</button>
  <p class="fs-muted" id="coachStatus" style="margin-top:10px">引导展示中…</p>
  <button class="fs-btn ghost" id="replayCoach" type="button" style="margin-top:6px">重新播放引导</button>
</div>
<div class="fs-coach show" id="coachOverlay">
  <div class="fs-spot" id="coachSpot"></div>
  <div class="fs-coach-bubble" id="coachBubble">
    <p>在这里连接账户</p>
    <button id="coachOk" type="button">知道了</button>
  </div>
</div>`,
    js: `(function(){const overlay=document.getElementById('coachOverlay'),spot=document.getElementById('coachSpot'),bubble=document.getElementById('coachBubble'),target=document.getElementById('coachTarget'),ok=document.getElementById('coachOk'),replay=document.getElementById('replayCoach'),status=document.getElementById('coachStatus');function place(){const st=overlay.parentElement.getBoundingClientRect(),tr=target.getBoundingClientRect();const x=tr.left-st.left,y=tr.top-st.top,w=tr.width,h=tr.height;spot.style.left=(x-7)+'px';spot.style.top=(y-7)+'px';spot.style.width=(w+14)+'px';spot.style.height=(h+14)+'px';bubble.style.left=Math.min(Math.max(12,x+w+18),st.width-206)+'px';bubble.style.top=Math.max(12,y-34)+'px';}function close(msg){overlay.classList.remove('show');status.textContent=msg;}function open(){overlay.classList.add('show');place();ok.focus();}ok.addEventListener('click',()=>close('已关闭引导，不再出现'));target.addEventListener('click',()=>{if(overlay.classList.contains('show'))close('已点击 + 按钮');});replay.addEventListener('click',open);window.addEventListener('resize',place);place();})();`
  },
  badge: {
    html: `<div class="fs-card">
  <h2>消息中心</h2>
  <p>有未读时显示红色圆形数字，超过 99 显示「99+」，为 0 时隐藏。</p>
  <div class="fs-badge-row">
    <button class="fs-icon-btn" id="bellBtn" type="button" aria-label="通知">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 10-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/><path d="M10 21h4"/></svg>
      <span class="fs-badge" id="badge">3</span>
    </button>
    <button class="fs-icon-btn" id="msgBtn" type="button" aria-label="消息">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a4 4 0 0 1-4 4H8l-5 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4z"/></svg>
      <span class="fs-badge" id="badge2">3</span>
    </button>
  </div>
  <div class="fs-badge-btns" role="group" aria-label="切换未读数量">
    <button type="button" data-count="0">0 条未读</button>
    <button type="button" data-count="3" class="on">3 条未读</button>
    <button type="button" data-count="120">120 条未读</button>
  </div>
  <p class="fs-muted" id="badgeStatus" style="margin-top:10px">当前 3 条未读</p>
</div>`,
    js: `(function(){const badge=document.getElementById('badge'),badge2=document.getElementById('badge2'),status=document.getElementById('badgeStatus'),btns=[].slice.call(document.querySelectorAll('.fs-badge-btns button'));function render(n){const text=n>99?'99+':String(n);[badge,badge2].forEach(b=>{b.textContent=text;b.classList.toggle('hide',n===0);});status.textContent=n===0?'当前 0 条未读：Badge 已隐藏':(n>99?'当前 '+n+' 条未读：显示 99+':'当前 '+n+' 条未读：显示红色圆形数字');btns.forEach(b=>b.classList.toggle('on',Number(b.dataset.count)===n));}btns.forEach(b=>b.addEventListener('click',()=>render(Number(b.dataset.count))));render(3);})();`
  }
};

/** 构建某组件的自包含 HTML 演示 */
function buildFeedbackDemo(key) {
  const c = COMPONENTS[key];
  const demo = DEMOS[key];
  if (!c || !demo) throw new Error(`未知通知反馈组件：${key}`);
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${ESC(c.title)} · 交互演示</title>
<style>:root{--accent:${c.accent}}${SHARED_CSS}</style>
</head>
<body>
<div class="app">
  <header class="top">
    <div>
      <div class="kicker">FEEDBACK UI · CASE ${c.no} / 09</div>
      <h1>${ESC(c.slug)} <em>${ESC(c.en)}</em></h1>
      <p class="sub">${ESC(c.summary)}</p>
    </div>
  </header>
  <section class="stage">${demo.html}</section>
  <div class="prompt-card"><b>这样告诉 AI</b><p>${ESC(c.prompt)}</p></div>
</div>
<script>${demo.js}</script>
</body>
</html>`;
}

export { COMPONENTS, COMPONENT_KEYS, getShots, buildCover, buildFeedbackDemo };

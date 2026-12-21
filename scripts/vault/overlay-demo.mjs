/**
 * 8 种弹窗 / 浮层交互的自包含 HTML 演示构建器 + 封面构建
 *
 * 每个模式复用同一套 Nordic Task Flow 风格任务页，分别演示：
 * 轻提示 Toast / 悬停卡片 Hover Card / 抽屉面板 Drawer / 气泡确认框 Popconfirm /
 * 气泡提示 Tooltip / 警告框 Alert Dialog / 模态窗口 Modal / 漫游式引导 Onboarding Tour。
 * 零外链、无外部请求，直接可在 vault media-block iframe 中运行。
 *
 * @author yijiu2025
 * @since 2026-12-21
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildScreenshotCover } from './cover-builder.mjs';
import { PATTERNS, VIDEO_NOTE } from './overlay-patterns-data.mjs';

const ASSET_DIR = fileURLToPath(new URL('./assets/overlay-patterns/', import.meta.url));

/** 返回某模式的截图（带 buffer） */
function getShots(key) {
  const pattern = PATTERNS[key];
  return [
    {
      ...pattern.screenshot,
      buffer: fs.readFileSync(path.join(ASSET_DIR, pattern.screenshot.file))
    }
  ];
}

/** 构建封面（截图满版 + 文字叠层） */
function buildCover(key) {
  const p = PATTERNS[key];
  return buildScreenshotCover({
    imagePath: new URL(`./assets/overlay-patterns/${p.screenshot.file}`, import.meta.url),
    imagePosition: 'center',
    kicker: `OVERLAY INTERACTION · CASE ${p.no} / 08`,
    titleHtml: `${p.slug}<br><em>${p.en}</em>`,
    subtitle: p.summary.slice(0, 80),
    tags: [
      { label: '场景', value: p.motion.trigger.slice(0, 26) },
      { label: '时长', value: p.motion.duration },
      { label: '模式', value: `${p.no} / 08` }
    ],
    accent: p.accent,
    shade: 'rgba(7,10,18,.95)',
    footerLeft: '8 OVERLAY PATTERNS · AI PROMPT',
    footerRight: '@阿甘探AI · 2026-10-24'
  });
}

/* ── 共享样式 ─────────────────────────────────────────────────────────── */

const SHARED_CSS = `
  *{box-sizing:border-box}
  html,body{margin:0;background:#0c111b;color:#e9eef8;font-family:"PingFang SC","Microsoft YaHei",system-ui,sans-serif}
  body{padding:14px;line-height:1.5}
  .app{max-width:1080px;margin:0 auto;display:flex;flex-direction:column;gap:12px}
  header.top{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:10px;padding:14px 16px;border:1px solid rgba(255,255,255,.1);border-radius:16px;background:linear-gradient(135deg,rgba(255,255,255,.06),rgba(9,14,24,.92))}
  .kicker{font-family:ui-monospace,Consolas,monospace;font-size:10px;letter-spacing:.13em;color:#8fa3c2;font-weight:700}
  h1{margin:4px 0 2px;font-size:clamp(22px,3.4vw,32px);line-height:1.1;letter-spacing:-.03em}
  h1 em{font-style:normal;color:var(--accent)}
  .sub{margin:0;font-size:12px;color:#aebbd4;max-width:760px}
  .case{font-family:ui-monospace,Consolas,monospace;font-size:1.6rem;font-weight:800;color:var(--accent);line-height:1}
  .stage{border-radius:18px;border:1px solid rgba(255,255,255,.1);background:#f6f3ee;color:#1d2433;overflow:hidden;position:relative}
  .mock{position:relative;min-height:470px;background:#f6f3ee}
  .appbar{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:12px 16px;background:#fbf9f5;border-bottom:1px solid #e8e2d8}
  .brand{display:flex;align-items:center;gap:8px}
  .brand .logo{width:30px;height:30px;border-radius:9px;background:#e8672e;color:#fff;display:grid;place-items:center;font-size:13px;font-weight:800;flex:none}
  .brand b{display:block;font-size:13px;line-height:1.2;color:#1b2230}
  .brand small{display:block;font-size:9px;color:#8b857a}
  .app-actions{display:flex;align-items:center;gap:6px}
  .icon-btn{width:30px;height:30px;border-radius:9px;border:1px solid #e4ded3;background:#fff;color:#e8672e;font:inherit;font-size:14px;cursor:pointer;display:grid;place-items:center}
  .icon-btn:hover{border-color:#e8672e}
  .ghost-btn{height:30px;padding:0 11px;border-radius:9px;border:1px solid #e4ded3;background:#fff;color:#3f4654;font:inherit;font-size:11px;cursor:pointer;display:inline-flex;align-items:center;gap:4px}
  .ghost-btn:hover{border-color:#cfc8bc}
  .primary-btn{height:30px;padding:0 12px;border-radius:9px;border:1px solid #e8672e;background:#e8672e;color:#fff;font:inherit;font-size:11px;font-weight:650;cursor:pointer}
  .primary-btn:hover{background:#d95b24}
  .body{display:grid;grid-template-columns:210px minmax(0,1fr);gap:12px;padding:14px 16px 18px}
  .side{display:flex;flex-direction:column;gap:9px}
  .search{height:30px;width:100%;padding:0 10px;border-radius:9px;border:1px solid #e6e0d6;background:#fff;font:inherit;font-size:10.5px;color:#5d6472;outline:none}
  .side-card{padding:10px;border-radius:12px;border:1px solid #e8e2d8;background:#fbf9f5}
  .side-card h4{margin:0 0 7px;font-size:9.5px;color:#8b857a;font-weight:700;letter-spacing:.02em}
  .filter{display:flex;justify-content:space-between;align-items:center;padding:6px 8px;border-radius:8px;font-size:10.5px;color:#4b5260;cursor:default}
  .filter em{font-style:normal;font-size:9.5px;color:#9a9488}
  .filter.on{background:#fdeee5;color:#c9561e;font-weight:650}
  .filter.on em{color:#c9561e}
  .member-row{display:flex;align-items:center;gap:8px}
  .avatar{width:28px;height:28px;border-radius:50%;background:linear-gradient(135deg,#8ea2ff,#4f7cff);color:#fff;display:grid;place-items:center;font-size:11px;font-weight:700;flex:none}
  .member-row b{display:block;font-size:10.5px}
  .member-row small{display:block;font-size:9px;color:#8b857a}
  .main{min-width:0}
  .main-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:9px}
  .main-head h2{margin:0;font-size:14px;letter-spacing:-.01em}
  .main-head span{font-size:9.5px;color:#8b857a}
  .task-list{display:flex;flex-direction:column;gap:8px}
  .task{display:flex;align-items:flex-start;gap:9px;padding:11px 12px;border-radius:12px;border:1px solid #e8e2d8;background:#fff}
  .task.done .task-main b{color:#9a9488;text-decoration:line-through}
  .task .check{width:18px;height:18px;border-radius:50%;border:1.5px solid #d5cfc4;background:#fff;flex:none;margin-top:2px;padding:0}
  .task.done .check{background:#3aa76d;border-color:#3aa76d}
  .task-main{flex:1;min-width:0}
  .tags{display:flex;flex-wrap:wrap;gap:4px;margin-bottom:4px}
  .tag{font-size:8.5px;padding:1px 6px;border-radius:5px;font-weight:650}
  .tag.red{background:#fdeaea;color:#c83a3a}
  .tag.yellow{background:#fdf3df;color:#a76a12}
  .tag.blue{background:#e8effd;color:#3c62c8}
  .tag.green{background:#e4f5eb;color:#2b8a54}
  .tag.gray{background:#f0ede7;color:#6c665c}
  .task-main b{display:block;font-size:11.5px;line-height:1.4;margin-bottom:2px}
  .task-main p{margin:0 0 5px;font-size:10px;color:#7c766b;line-height:1.5}
  .task-meta{display:flex;flex-wrap:wrap;gap:10px;font-size:9.5px;color:#8b857a;align-items:center}
  .assignee{display:inline-flex;align-items:center;gap:4px;color:#5d6472}
  .mini-avatar{width:14px;height:14px;border-radius:50%;background:#d9d2c6;display:inline-grid;place-items:center;font-size:7px;font-weight:700;color:#5d6472}
  .task-actions{display:flex;align-items:center;gap:5px;flex:none}
  .small-btn{height:24px;padding:0 8px;border-radius:7px;border:1px solid #e4ded3;background:#fbf9f5;color:#4b5260;font:inherit;font-size:9.5px;cursor:pointer}
  .small-btn:hover{border-color:#cfc8bc}
  .small-btn.primary-soft{background:#fdeee5;border-color:#f4c7ae;color:#c9561e;font-weight:650}
  .icon-action{width:24px;height:24px;border-radius:7px;border:1px solid transparent;background:transparent;color:#b0a99d;font:inherit;font-size:11px;cursor:pointer}
  .icon-action:hover{background:#fdeaea;color:#c83a3a}
  .task-empty{padding:26px 12px;text-align:center;color:#9a9488;font-size:11px;border:1px dashed #d9d2c6;border-radius:12px;background:#fbf9f5}
  /* 通用底部提示 */
  .panel{padding:14px;border:1px solid rgba(255,255,255,.1);background:rgba(15,23,42,.72);display:flex;flex-direction:column;gap:9px}
  .prompt-card{padding:12px 13px;border-radius:12px;border:1px solid color-mix(in srgb,var(--accent) 45%,rgba(255,255,255,.12));background:linear-gradient(135deg,rgba(255,255,255,.045),rgba(11,16,24,.8));display:flex;flex-direction:column;gap:6px}
  .prompt-card .lbl{display:flex;justify-content:space-between;gap:8px;font-family:ui-monospace,Consolas,monospace;font-size:9px;letter-spacing:.08em;color:var(--accent)}
  .prompt-card p{margin:0;font-size:12px;line-height:1.75;color:#e2e9f6}
  .copy{align-self:flex-start;padding:5px 10px;border-radius:999px;border:1px solid color-mix(in srgb,var(--accent) 50%,rgba(255,255,255,.15));background:color-mix(in srgb,var(--accent) 16%,transparent);color:#fff;font:inherit;font-size:10.5px;cursor:pointer}
  .copy:hover{background:color-mix(in srgb,var(--accent) 26%,transparent)}
  .wrong{padding:11px 13px;border-radius:12px;border:1px solid rgba(255,90,110,.35);background:rgba(120,20,36,.16);font-size:11px;color:#f3c6cd;line-height:1.65}
  .wrong b{display:block;font-family:ui-monospace,Consolas,monospace;font-size:9px;letter-spacing:.08em;color:#ff8fa2;margin-bottom:4px}
  .wrong em{display:block;font-style:normal;color:#fff;font-weight:650;margin-bottom:2px}
  .foot{margin:0;font-size:10px;color:#7688a5;line-height:1.6}
  /* Toast */
  .toast{position:absolute;left:50%;top:12px;z-index:40;transform:translate(-50%,-14px);opacity:0;pointer-events:none;display:flex;align-items:center;gap:7px;padding:9px 16px;border-radius:999px;background:#1c2230;color:#fff;font-size:11px;font-weight:650;box-shadow:0 14px 30px -14px rgba(0,0,0,.45);transition:opacity 220ms cubic-bezier(.16,1,.3,1),transform 220ms cubic-bezier(.16,1,.3,1)}
  .toast.show{opacity:1;transform:translate(-50%,0)}
  .toast-dot{width:18px;height:18px;border-radius:50%;background:#3aa76d;display:grid;place-items:center;font-size:10px;color:#fff}
  /* Hover card */
  .assignee-wrap{position:relative;display:inline-flex;align-items:center;gap:4px;cursor:default}
  .assignee-trigger{border:0;background:none;padding:0;font:inherit;color:#5d6472;display:inline-flex;align-items:center;gap:4px;cursor:pointer}
  .hover-card{position:absolute;left:0;top:100%;margin-top:8px;z-index:25;width:230px;padding:11px;border-radius:12px;border:1px solid #e3ddd2;background:#fff;box-shadow:0 18px 40px -22px rgba(25,20,12,.4);opacity:0;visibility:hidden;transform:translateY(-4px);transition:opacity 180ms ease,transform 180ms ease,visibility 180ms}
  .assignee-wrap.open .hover-card{opacity:1;visibility:visible;transform:none}
  .hover-card .hc-head{display:flex;align-items:center;gap:8px;margin-bottom:6px}
  .hover-card .hc-head b{display:block;font-size:11.5px}
  .hover-card .hc-head small{display:block;font-size:9px;color:#8b857a}
  .hover-card p{margin:0 0 5px;font-size:10px;color:#6c665c;line-height:1.5}
  .hover-card .hc-meta{display:flex;justify-content:space-between;font-size:9px;color:#8b857a;border-top:1px solid #f0ede7;padding-top:6px;margin-top:6px}
  /* Drawer */
  .mask{position:absolute;inset:0;z-index:30;background:rgba(18,16,12,.38);opacity:0;visibility:hidden;transition:opacity 240ms ease,visibility 240ms}
  .mask.on{opacity:1;visibility:visible}
  .drawer{position:absolute;top:0;right:0;bottom:0;z-index:31;width:min(78%,360px);background:#fff;border-left:1px solid #e8e2d8;box-shadow:-20px 0 50px -30px rgba(20,15,8,.45);transform:translateX(102%);transition:transform 340ms cubic-bezier(.16,1,.3,1);display:flex;flex-direction:column;overflow:auto}
  .drawer.on{transform:none}
  .drawer-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:13px 14px;border-bottom:1px solid #f0ede7}
  .drawer-head b{font-size:12px}
  .drawer-body{padding:13px 14px;display:flex;flex-direction:column;gap:10px}
  .drawer-body h3{margin:0;font-size:15px;line-height:1.35;letter-spacing:-.01em}
  .drawer-body p{margin:0;font-size:10.5px;color:#6c665c;line-height:1.65}
  .drawer-meta{display:grid;grid-template-columns:1fr 1fr;gap:8px;padding:9px;border-radius:10px;background:#faf7f2;border:1px solid #eee9e0;font-size:9.5px;color:#8b857a}
  .drawer-meta b{display:block;color:#2a3140;font-size:10.5px;margin-top:2px}
  .progress{height:5px;border-radius:999px;background:#f0ede7;overflow:hidden}
  .progress i{display:block;height:100%;width:62%;border-radius:999px;background:#e8672e}
  .drawer-log{display:flex;flex-direction:column;gap:5px;font-size:9.5px;color:#8b857a;border-top:1px solid #f0ede7;padding-top:8px}
  .drawer-log span::before{content:"●";color:#e8672e;font-size:6px;margin-right:5px;vertical-align:1px}
  /* Popconfirm */
  .popover{position:absolute;z-index:35;width:210px;padding:10px;border-radius:11px;border:1px solid #e3ddd2;background:#fff;box-shadow:0 18px 40px -22px rgba(25,20,12,.4);opacity:0;visibility:hidden;transform:translateY(-4px);transition:opacity 180ms ease,transform 180ms ease,visibility 180ms}
  .popover.open{opacity:1;visibility:visible;transform:none}
  .popover::before{content:"";position:absolute;top:-6px;right:26px;width:10px;height:10px;background:#fff;border-left:1px solid #e3ddd2;border-top:1px solid #e3ddd2;transform:rotate(45deg)}
  .popover p{margin:0 0 8px;font-size:10.5px;font-weight:650;color:#2a3140;display:flex;align-items:center;gap:5px}
  .popover p i{font-style:normal;width:16px;height:16px;border-radius:50%;background:#fdeaea;color:#c83a3a;display:grid;place-items:center;font-size:9px;flex:none}
  .popover-actions{display:flex;justify-content:flex-end;gap:5px}
  .pop-cancel{height:24px;padding:0 9px;border-radius:7px;border:1px solid #e4ded3;background:#fbf9f5;color:#5d6472;font:inherit;font-size:9.5px;cursor:pointer}
  .pop-danger{height:24px;padding:0 9px;border-radius:7px;border:1px solid #d64545;background:#d64545;color:#fff;font:inherit;font-size:9.5px;font-weight:650;cursor:pointer}
  /* Tooltip */
  .tour-wrap{position:relative;display:inline-flex}
  .tooltip{position:absolute;top:calc(100% + 8px);right:0;z-index:38;width:max-content;max-width:220px;padding:8px 10px;border-radius:9px;background:#1b2230;color:#f2f5fb;font-size:10px;line-height:1.55;box-shadow:0 14px 28px -16px rgba(0,0,0,.5);opacity:0;visibility:hidden;transform:translateY(-4px);transition:opacity 160ms ease,transform 160ms ease,visibility 160ms;pointer-events:none}
  .tooltip::before{content:"";position:absolute;top:-5px;right:13px;width:9px;height:9px;background:#1b2230;transform:rotate(45deg)}
  .tooltip.show{opacity:1;visibility:visible;transform:none}
  /* Overlay / alert / modal */
  .overlay{position:absolute;inset:0;z-index:45;display:grid;place-items:center;padding:16px;background:rgba(20,17,12,.42);backdrop-filter:blur(2px);opacity:0;visibility:hidden;transition:opacity 220ms ease,visibility 220ms}
  .overlay.on{opacity:1;visibility:visible}
  .dialog{width:min(92%,340px);padding:18px;border-radius:16px;background:#fff;box-shadow:0 26px 60px -26px rgba(20,15,8,.55);transform:scale(.96);transition:transform 220ms cubic-bezier(.16,1,.3,1)}
  .overlay.on .dialog{transform:none}
  .alert-dialog{text-align:center;display:flex;flex-direction:column;align-items:center;gap:7px}
  .alert-icon{width:38px;height:38px;border-radius:50%;background:#fdeaea;color:#d64545;display:grid;place-items:center;font-size:18px;font-weight:800}
  .alert-dialog h3{margin:0;font-size:15px}
  .risk-tag{font-size:9px;padding:3px 8px;border-radius:999px;background:#fdeaea;color:#c83a3a;font-weight:650}
  .alert-dialog p{margin:0;font-size:10.5px;color:#6c665c;line-height:1.65}
  .alert-actions{display:flex;gap:8px;width:100%;margin-top:6px}
  .alert-actions button{flex:1;height:34px;border-radius:9px;font:inherit;font-size:11px;cursor:pointer}
  .btn-cancel{border:1px solid #e4ded3;background:#f6f3ee;color:#3f4654;font-weight:600}
  .btn-danger{border:1px solid #d64545;background:#d64545;color:#fff;font-weight:700}
  .modal-card{width:min(94%,430px);padding:16px;border-radius:16px;background:#fff;box-shadow:0 26px 60px -26px rgba(20,15,8,.55);transform:scale(.96);transition:transform 220ms cubic-bezier(.16,1,.3,1)}
  .overlay.on .modal-card{transform:none}
  .modal-head{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:11px}
  .modal-head b{font-size:13px}
  .modal-x{width:24px;height:24px;border-radius:50%;border:0;background:#f4f1eb;color:#6c665c;font:inherit;font-size:13px;cursor:pointer}
  .modal-form{display:flex;flex-direction:column;gap:9px}
  .field label{display:block;font-size:9.5px;color:#5d6472;font-weight:650;margin-bottom:4px}
  .field input,.field textarea,.field select{width:100%;padding:8px 9px;border-radius:9px;border:1px solid #e4ded3;background:#fbf9f5;font:inherit;font-size:10.5px;color:#2a3140;outline:none}
  .field input:focus,.field textarea:focus,.field select:focus{border-color:#e8672e;background:#fff}
  .field textarea{min-height:58px;resize:vertical}
  .field-row{display:grid;grid-template-columns:1fr 1fr;gap:8px}
  .field-error{font-size:9px;color:#d64545;min-height:13px;margin:0}
  .modal-actions{display:flex;justify-content:flex-end;gap:7px;margin-top:3px}
  .modal-actions button{height:32px;padding:0 12px;border-radius:9px;font:inherit;font-size:10.5px;cursor:pointer}
  /* Tour */
  .spotlight{position:absolute;z-index:50;border:2px solid var(--accent);border-radius:10px;box-shadow:0 0 0 9999px rgba(14,18,28,.58);pointer-events:none;opacity:0;transition:all 250ms ease}
  .spotlight.on{opacity:1}
  .tour-card{position:absolute;z-index:51;width:min(86%,300px);padding:13px;border-radius:13px;background:#fff;box-shadow:0 22px 50px -24px rgba(15,12,8,.5);opacity:0;visibility:hidden;transform:translateY(4px);transition:opacity 220ms ease,transform 220ms ease,visibility 220ms}
  .tour-card.on{opacity:1;visibility:visible;transform:none}
  .tour-step{font-size:9px;font-family:ui-monospace,Consolas,monospace;color:#e8672e;font-weight:700;letter-spacing:.06em;margin-bottom:4px}
  .tour-card h4{margin:0 0 4px;font-size:12px}
  .tour-card p{margin:0 0 10px;font-size:10px;color:#6c665c;line-height:1.6}
  .tour-actions{display:flex;align-items:center;justify-content:space-between;gap:6px}
  .tour-skip{border:0;background:none;color:#8b857a;font:inherit;font-size:9.5px;cursor:pointer;padding:0}
  .tour-nav{display:flex;gap:5px}
  .tour-nav button{height:26px;padding:0 9px;border-radius:7px;border:1px solid #e4ded3;background:#fbf9f5;color:#4b5260;font:inherit;font-size:9.5px;cursor:pointer}
  .tour-nav button.primary{background:#e8672e;border-color:#e8672e;color:#fff;font-weight:650}
  @media (max-width:760px){
    .body{grid-template-columns:1fr}
    .side{flex-direction:row;overflow-x:auto}
    .side-card{min-width:180px}
  }
  @media (prefers-reduced-motion:reduce){
    .toast,.hover-card,.drawer,.mask,.popover,.tooltip,.overlay,.dialog,.modal-card,.spotlight,.tour-card{transition-duration:80ms}
    .toast{transform:translate(-50%,0)}
  }
`;

function taskCard(t, index, patternKey) {
  const assigneeHtml =
    patternKey === 'hover-card' && index === 1
      ? `<span class="assignee-wrap" id="hoverWrap"><button type="button" class="assignee-trigger" id="hoverTrigger" aria-expanded="false" aria-controls="hoverCard"><span class="mini-avatar">E</span>${t.assignee}</button><div class="hover-card" id="hoverCard" role="dialog" aria-label="${t.assignee} 资料卡"><div class="hc-head"><span class="avatar" style="background:linear-gradient(135deg,#f0a28a,#d96b4a)">E</span><div><b>${t.assignee}</b><small>全栈前端架构师 · 在线</small></div></div><p>erik.moller@nordic.example</p><div class="hc-meta"><span>关联任务</span><b>1 项</b></div></div></span>`
      : `<span class="assignee"><span class="mini-avatar">${t.assignee[0]}</span>${t.assignee}</span>`;
  return `<article class="task${t.done ? ' done' : ''}" data-title="${t.title}" data-desc="${t.desc}" data-assignee="${t.assignee}" data-date="${t.date}">
    <button type="button" class="check" aria-label="标记完成"></button>
    <div class="task-main">
      <div class="tags"><span class="tag ${t.priorityClass}">${t.priority}</span><span class="tag ${t.statusClass}">${t.status}</span></div>
      <b>${t.title}</b>
      <p>${t.desc}</p>
      <div class="task-meta">${assigneeHtml}<span>📅 ${t.date}</span></div>
    </div>
    <div class="task-actions"><button type="button" class="small-btn detail-btn">详情</button><button type="button" class="icon-action del-btn" aria-label="删除任务">🗑</button></div>
  </article>`;
}

function buildMockApp(pattern) {
  const tasks = [
    {
      title: '制定 Nordics Design System 2.0 规范',
      desc: '统一按钮组件、设计令牌（Design Tokens）以及北欧风颜色系统。',
      assignee: 'Elena Rostova',
      date: '2026-10-25',
      priority: '高优先级',
      priorityClass: 'red',
      status: '进行中',
      statusClass: 'blue'
    },
    {
      title: '完善 Popconfirm 气泡与卡片 Hover 响应',
      desc: '提升移动端与桌面端交互流畅度，优化层级显示。',
      assignee: 'Erik Møller',
      date: '2026-10-26',
      priority: '中优先级',
      priorityClass: 'yellow',
      status: '未开始',
      statusClass: 'gray'
    },
    {
      title: '周会进度总结与看板导出',
      desc: '整理三季度迭代产出，向产品团队汇报。',
      assignee: 'Sofia Berg',
      date: '2026-10-24',
      priority: '低优先级',
      priorityClass: 'gray',
      status: '已完成',
      statusClass: 'green',
      done: true
    }
  ];
  const list = tasks.map((t, i) => taskCard(t, i, pattern.key)).join('');
  return `
  <div class="appbar">
    <div class="brand"><span class="logo">≡</span><div><b>Nordic Task Flow</b><small>极简北欧风 · 高效任务协同</small></div></div>
    <div class="app-actions">
      <span class="tour-wrap"><button type="button" class="icon-btn" id="tourBtn" aria-label="漫游引导">✦</button><span class="tooltip" id="tooltip" role="tooltip">点击启动 4 步交互漫游导览，快速了解关键功能。</span></span>
      <button type="button" class="ghost-btn" id="clearBtn">🗑 清空</button>
      <button type="button" class="primary-btn" id="newBtn">+ 新建任务</button>
    </div>
  </div>
  <div class="body">
    <aside class="side">
      <input class="search" placeholder="搜索任务标题或描述..." aria-label="搜索任务" />
      <div class="side-card" id="filterCard">
        <h4>分类视图</h4>
        <div class="filter on"><span>☰ 全部任务</span><em id="countAll">3</em></div>
        <div class="filter"><span>○ 未开始</span><em>1</em></div>
        <div class="filter"><span>◔ 进行中</span><em>1</em></div>
        <div class="filter"><span>✓ 已完成</span><em>1</em></div>
      </div>
      <div class="side-card" id="memberCard">
        <h4>成员卡片（HOVER测试）</h4>
        <div class="member-row"><span class="avatar">E</span><div><b>Elena Rostova</b><small>悬停查看详细名片</small></div></div>
      </div>
    </aside>
    <main class="main">
      <div class="main-head"><h2>全部任务</h2><span id="taskMeta">共 3 项任务</span>${pattern.key === 'toast' ? '<button type="button" class="small-btn primary-soft" id="saveBtn" style="margin-left:auto">保存修改</button>' : ''}</div>
      <div class="task-list" id="taskList">${list}</div>
    </main>
  </div>`;
}

function patternExtras(pattern) {
  const k = pattern.key;
  if (k === 'toast') {
    return `<div class="toast" id="toast" role="status" aria-live="polite"><span class="toast-dot">✓</span><span id="toastText">已完成</span></div>`;
  }
  if (k === 'drawer') {
    return `<div class="mask" id="drawerMask"></div><aside class="drawer" id="drawer" role="dialog" aria-modal="true" aria-label="任务详情"><div class="drawer-head"><b>任务详情</b><button type="button" class="modal-x" id="drawerClose" aria-label="关闭抽屉">×</button></div><div class="drawer-body"><div class="tags"><span class="tag blue">进行中</span><span class="tag gray">编号 TSK-104</span></div><h3 id="drawerTitle">准备第四季度团队 Sprint 复盘与周报模板</h3><p id="drawerDesc">梳理 Q3 各项目产出，整理团队 KPI 完成情况，并产出一份周报结构模板。</p><div class="drawer-meta"><span>负责人<b id="drawerAssignee">Astrid Lindgren</b></span><span>截止时间<b id="drawerDate">2026-10-30</b></span><span>优先级<b>低</b></span><span>所属分类<b>工作</b></span></div><div><p style="margin-bottom:5px;font-size:9.5px;color:#8b857a">里程碑进展</p><div class="progress"><i></i></div></div><div class="drawer-log"><span>任务创建并设定了初稿维度 · 10月22日 11:00</span><span>关联资源与文件 · 暂无关联附件</span></div></div></aside>`;
  }
  if (k === 'popover-confirm') {
    return `<div class="popover" id="popover" role="alertdialog" aria-labelledby="popTitle"><p id="popTitle"><i>!</i>确认要删除该任务？</p><div class="popover-actions"><button type="button" class="pop-cancel" id="popCancel">取消</button><button type="button" class="pop-danger" id="popConfirm">确认删除</button></div></div><div class="toast" id="toast" role="status" aria-live="polite"><span class="toast-dot">✓</span><span id="toastText">已删除</span></div>`;
  }
  if (k === 'alert-dialog') {
    return `<div class="overlay" id="alertOverlay"><div class="dialog alert-dialog" role="alertdialog" aria-modal="true" aria-labelledby="alertTitle"><span class="alert-icon" aria-hidden="true">!</span><h3 id="alertTitle">清空所有任务？</h3><span class="risk-tag">⚠ 高风险操作 · 数据无法恢复</span><p>您即将在系统中彻底清空全部任务列表。清空后，所有当前未完成与已完成数据都将被抹除。是否确认继续？</p><div class="alert-actions"><button type="button" class="btn-cancel" id="alertCancel">取消</button><button type="button" class="btn-danger" id="alertConfirm">确认清空</button></div></div></div>`;
  }
  if (k === 'modal') {
    return `<div class="overlay" id="modalOverlay"><div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="modalTitle"><div class="modal-head"><b id="modalTitle">新建任务</b><button type="button" class="modal-x" id="modalClose" aria-label="关闭弹窗">×</button></div><form class="modal-form" id="taskForm" novalidate><div class="field"><label for="taskTitle">任务名称 *</label><input id="taskTitle" type="text" placeholder="例如：准备第四季度复盘" /><p class="field-error" id="taskError"></p></div><div class="field"><label for="taskDesc">任务描述</label><textarea id="taskDesc" placeholder="补充任务目标、验收标准…"></textarea></div><div class="field-row"><div class="field"><label for="taskPriority">优先级</label><select id="taskPriority"><option>高优先级</option><option selected>中优先级</option><option>低优先级</option></select></div><div class="field"><label for="taskAssignee">执行人</label><input id="taskAssignee" type="text" placeholder="如：Elena" /></div></div><div class="modal-actions"><button type="button" class="btn-cancel" id="modalCancel">取消</button><button type="submit" class="primary-btn" style="height:32px;padding:0 13px">保存提交</button></div></form></div></div>`;
  }
  if (k === 'onboarding-tour') {
    return `<div class="spotlight" id="spotlight"></div><div class="tour-card" id="tourCard"><div class="tour-step" id="tourStep">步骤 1/4</div><h4 id="tourTitle">漫游引导</h4><p id="tourDesc"></p><div class="tour-actions"><button type="button" class="tour-skip" id="tourSkip">跳过导览</button><div class="tour-nav"><button type="button" id="tourPrev">上一步</button><button type="button" class="primary" id="tourNext">下一步</button></div></div></div>`;
  }
  return '';
}

function promptAndWrong(pattern) {
  return `<div class="panel" style="--accent:${pattern.accent}"><div class="prompt-card"><div class="lbl"><span>参考提示词 · 按视频要点整理 · 复制即用</span><span>PROMPT ${pattern.no}</span></div><p>${pattern.prompt}</p><button type="button" class="copy" id="copyPrompt">复制提示词</button></div><div class="wrong"><b>常见写法 · 效果平平</b><em>「${pattern.wrongQuote}」</em><span>→ ${pattern.wrongResult}。${pattern.wrongDetail}</span></div></div>`;
}

function scriptFor(key) {
  const p = PATTERNS[key];
  const head = `
    var PROMPT = ${JSON.stringify(p.prompt)};
    var $ = function (id) { return document.getElementById(id); };
    var toastTimer = 0;
    function showToast(text) {
      var t = $('toast'); if (!t) return;
      if (text && $('toastText')) $('toastText').textContent = text;
      t.classList.add('show');
      clearTimeout(toastTimer);
      toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2000);
    }
    $('copyPrompt').addEventListener('click', function () {
      var btn = this;
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(PROMPT).catch(function () {});
      btn.textContent = '已复制'; setTimeout(function () { btn.textContent = '复制提示词'; }, 1200);
    });
  `;
  if (key === 'toast') {
    return `${head}
      $('saveBtn').addEventListener('click', function () { showToast('已完成'); });
      setTimeout(function () { showToast('已完成'); }, 500);
    `;
  }
  if (key === 'hover-card') {
    return `${head}
      var wrap = $('hoverWrap'), trigger = $('hoverTrigger'), card = $('hoverCard');
      var hideTimer = 0;
      function open() { clearTimeout(hideTimer); wrap.classList.add('open'); trigger.setAttribute('aria-expanded', 'true'); }
      function closeSoon() { clearTimeout(hideTimer); hideTimer = setTimeout(function () { wrap.classList.remove('open'); trigger.setAttribute('aria-expanded', 'false'); }, 150); }
      trigger.addEventListener('mouseenter', open);
      trigger.addEventListener('mouseleave', closeSoon);
      trigger.addEventListener('focus', open);
      trigger.addEventListener('blur', closeSoon);
      trigger.addEventListener('click', function () { if (wrap.classList.contains('open')) { wrap.classList.remove('open'); trigger.setAttribute('aria-expanded', 'false'); } else open(); });
      card.addEventListener('mouseenter', function () { clearTimeout(hideTimer); });
      card.addEventListener('mouseleave', closeSoon);
      document.addEventListener('keydown', function (e) { if (e.key === 'Escape') { wrap.classList.remove('open'); trigger.setAttribute('aria-expanded', 'false'); trigger.focus(); } });
      document.addEventListener('click', function (e) { if (!wrap.contains(e.target)) { wrap.classList.remove('open'); trigger.setAttribute('aria-expanded', 'false'); } });
    `;
  }
  if (key === 'drawer') {
    return `${head}
      var drawer = $('drawer'), mask = $('drawerMask'), lastFocus = null;
      function openDrawer(btn) {
        lastFocus = btn;
        var task = btn.closest('.task');
        if (task) {
          $('drawerTitle').textContent = task.getAttribute('data-title') || '';
          $('drawerDesc').textContent = task.getAttribute('data-desc') || '';
          $('drawerAssignee').textContent = task.getAttribute('data-assignee') || '';
          $('drawerDate').textContent = task.getAttribute('data-date') || '';
        }
        drawer.classList.add('on'); mask.classList.add('on');
        setTimeout(function () { $('drawerClose').focus(); }, 60);
      }
      function closeDrawer() {
        drawer.classList.remove('on'); mask.classList.remove('on');
        if (lastFocus) lastFocus.focus();
      }
      document.querySelectorAll('.detail-btn').forEach(function (b) { b.addEventListener('click', function () { openDrawer(b); }); });
      $('drawerClose').addEventListener('click', closeDrawer);
      mask.addEventListener('click', closeDrawer);
      document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && drawer.classList.contains('on')) closeDrawer(); });
    `;
  }
  if (key === 'popover-confirm') {
    return `${head}
      var pop = $('popover'), currentBtn = null;
      function closePop() { pop.classList.remove('open'); currentBtn = null; }
      document.querySelectorAll('.del-btn').forEach(function (btn) {
        btn.addEventListener('click', function (e) {
          e.stopPropagation();
          if (currentBtn === btn && pop.classList.contains('open')) { closePop(); return; }
          currentBtn = btn;
          var stage = document.querySelector('.mock').getBoundingClientRect();
          var r = btn.getBoundingClientRect();
          var left = Math.max(8, Math.min(stage.width - 220, r.right - stage.left - 210));
          var top = r.bottom - stage.top + 8;
          pop.style.left = left + 'px';
          pop.style.top = top + 'px';
          pop.classList.add('open');
          $('popCancel').focus();
        });
      });
      $('popCancel').addEventListener('click', function () { var b = currentBtn; closePop(); if (b) b.focus(); });
      $('popConfirm').addEventListener('click', function () {
        var task = currentBtn ? currentBtn.closest('.task') : null;
        if (task) task.remove();
        var left = document.querySelectorAll('.task').length;
        $('countAll').textContent = String(left);
        $('taskMeta').textContent = '共 ' + left + ' 项任务';
        if (!left) $('taskList').innerHTML = '<div class="task-empty">暂无任务</div>';
        closePop();
        showToast('已删除');
      });
      document.addEventListener('click', function (e) { if (pop.classList.contains('open') && !pop.contains(e.target) && !e.target.closest('.del-btn')) closePop(); });
      document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closePop(); });
    `;
  }
  if (key === 'tooltip') {
    return `${head}
      var tip = $('tooltip'), tourBtn = $('tourBtn'), showTimer = 0;
      function showTip() { clearTimeout(showTimer); showTimer = setTimeout(function () { tip.classList.add('show'); }, 150); }
      function hideTip() { clearTimeout(showTimer); tip.classList.remove('show'); }
      tourBtn.addEventListener('mouseenter', showTip);
      tourBtn.addEventListener('mouseleave', hideTip);
      tourBtn.addEventListener('focus', showTip);
      tourBtn.addEventListener('blur', hideTip);
      tourBtn.addEventListener('click', function () { if (tip.classList.contains('show')) hideTip(); else showTip(); });
      document.addEventListener('keydown', function (e) { if (e.key === 'Escape') hideTip(); });
    `;
  }
  if (key === 'alert-dialog') {
    return `${head}
      var overlay = $('alertOverlay'), lastFocus = null;
      function openAlert() { lastFocus = $('clearBtn'); overlay.classList.add('on'); setTimeout(function () { $('alertCancel').focus(); }, 40); }
      function closeAlert() { overlay.classList.remove('on'); if (lastFocus) lastFocus.focus(); }
      $('clearBtn').addEventListener('click', openAlert);
      $('alertCancel').addEventListener('click', closeAlert);
      $('alertConfirm').addEventListener('click', function () {
        $('taskList').innerHTML = '<div class="task-empty">所有任务已清空</div>';
        $('countAll').textContent = '0'; $('taskMeta').textContent = '共 0 项任务';
        closeAlert();
      });
      overlay.addEventListener('click', function (e) { if (e.target === overlay) closeAlert(); });
      document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && overlay.classList.contains('on')) closeAlert(); });
    `;
  }
  if (key === 'modal') {
    return `${head}
      var overlay = $('modalOverlay'), lastFocus = null;
      function openModal() { lastFocus = $('newBtn'); overlay.classList.add('on'); setTimeout(function () { $('taskTitle').focus(); }, 40); }
      function closeModal() { overlay.classList.remove('on'); $('taskError').textContent = ''; if (lastFocus) lastFocus.focus(); }
      $('newBtn').addEventListener('click', openModal);
      $('modalClose').addEventListener('click', closeModal);
      $('modalCancel').addEventListener('click', closeModal);
      overlay.addEventListener('click', function (e) { if (e.target === overlay) closeModal(); });
      document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && overlay.classList.contains('on')) closeModal(); });
      $('taskForm').addEventListener('submit', function (e) {
        e.preventDefault();
        var title = $('taskTitle').value.trim();
        if (!title) { $('taskError').textContent = '请填写任务名称'; $('taskTitle').focus(); return; }
        var desc = $('taskDesc').value.trim() || '（未填写描述）';
        var priority = $('taskPriority').value;
        var assignee = $('taskAssignee').value.trim() || '未分配';
        var cls = priority === '高优先级' ? 'red' : priority === '中优先级' ? 'yellow' : 'gray';
        var card = document.createElement('article');
        card.className = 'task';
        card.setAttribute('data-title', title); card.setAttribute('data-desc', desc); card.setAttribute('data-assignee', assignee); card.setAttribute('data-date', '2026-10-24');
        card.innerHTML = '<button type="button" class="check" aria-label="标记完成"></button><div class="task-main"><div class="tags"><span class="tag ' + cls + '">' + priority + '</span><span class="tag gray">未开始</span></div><b>' + title.replace(/</g, '&lt;') + '</b><p>' + desc.replace(/</g, '&lt;') + '</p><div class="task-meta"><span class="assignee"><span class="mini-avatar">' + assignee[0] + '</span>' + assignee.replace(/</g, '&lt;') + '</span><span>📅 2026-10-24</span></div></div><div class="task-actions"><button type="button" class="small-btn detail-btn">详情</button><button type="button" class="icon-action del-btn" aria-label="删除任务">🗑</button></div>';
        $('taskList').insertBefore(card, $('taskList').firstChild);
        var total = document.querySelectorAll('.task').length;
        $('countAll').textContent = String(total); $('taskMeta').textContent = '共 ' + total + ' 项任务';
        $('taskForm').reset();
        closeModal();
        showToast('已创建任务');
      });
    `;
  }
  if (key === 'onboarding-tour') {
    return `${head}
      var steps = [
        { target: '#tourBtn', title: '漫游引导', desc: '随时点击此处的“漫游引导”按钮重新启动功能介绍流程。' },
        { target: '#newBtn', title: '新建任务', desc: '点击这里快速创建一条新的任务。' },
        { target: '#filterCard', title: '分类视图', desc: '按未开始 / 进行中 / 已完成筛选任务，快速找到要处理的事项。' },
        { target: '#taskList', title: '任务列表', desc: '在任务卡片上可以查看详情、删除或更新进度。' }
      ];
      var step = 0, active = false;
      function positionTour() {
        var mock = document.querySelector('.mock').getBoundingClientRect();
        var target = document.querySelector(steps[step].target);
        if (!target) return;
        var r = target.getBoundingClientRect();
        var pad = 6;
        var spot = $('spotlight');
        spot.style.left = (r.left - mock.left - pad) + 'px';
        spot.style.top = (r.top - mock.top - pad) + 'px';
        spot.style.width = (r.width + pad * 2) + 'px';
        spot.style.height = (r.height + pad * 2) + 'px';
        var card = $('tourCard');
        var cw = 300, ch = 150;
        var left = r.right - mock.left + 12;
        if (left + cw > mock.width - 8) left = r.left - mock.left - cw - 12;
        if (left < 8) left = Math.max(8, Math.min(mock.width - cw - 8, r.left - mock.left));
        var top = r.top - mock.top;
        if (top + ch > mock.height - 8) top = Math.max(8, mock.height - ch - 8);
        card.style.left = left + 'px';
        card.style.top = top + 'px';
        $('tourStep').textContent = '步骤 ' + (step + 1) + '/' + steps.length;
        $('tourTitle').textContent = steps[step].title;
        $('tourDesc').textContent = steps[step].desc;
        $('tourPrev').disabled = step === 0;
        $('tourNext').textContent = step === steps.length - 1 ? '完成' : '下一步';
      }
      function startTour() {
        active = true; step = 0;
        $('spotlight').classList.add('on'); $('tourCard').classList.add('on');
        positionTour();
      }
      function stopTour() {
        active = false;
        $('spotlight').classList.remove('on'); $('tourCard').classList.remove('on');
      }
      $('tourBtn').addEventListener('click', startTour);
      $('tourSkip').addEventListener('click', stopTour);
      $('tourPrev').addEventListener('click', function () { if (step > 0) { step -= 1; positionTour(); } });
      $('tourNext').addEventListener('click', function () { if (step < steps.length - 1) { step += 1; positionTour(); } else stopTour(); });
      document.addEventListener('keydown', function (e) {
        if (!active) return;
        if (e.key === 'Escape') stopTour();
        if (e.key === 'ArrowRight' && step < steps.length - 1) { step += 1; positionTour(); }
        if (e.key === 'ArrowLeft' && step > 0) { step -= 1; positionTour(); }
      });
      window.addEventListener('resize', function () { if (active) positionTour(); });
      setTimeout(startTour, 500);
    `;
  }
  return head;
}

/** 构建某个模式的 HTML 交互演示 */
function buildOverlayDemo(key) {
  const pattern = PATTERNS[key];
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><title>${pattern.title} · 交互演示</title><style>${SHARED_CSS}</style></head><body>
  <div class="app" style="--accent:${pattern.accent}">
    <header class="top"><div><div class="kicker">OVERLAY INTERACTION · AI PROMPT SERIES</div><h1>${pattern.slug} <em>${pattern.en}</em></h1><p class="sub">${pattern.summary}</p></div><div class="case">${pattern.no}/08</div></header>
    <div class="stage"><div class="mock" id="mock">${buildMockApp(pattern)}${patternExtras(pattern)}</div></div>
    ${promptAndWrong(pattern)}
    <p class="foot">${VIDEO_NOTE} · 提示词按视频要点整理；交互演示为本地实现。</p>
  </div>
  <script>${scriptFor(key)}</script>
  </body></html>`;
}

export { PATTERNS, getShots, buildCover, buildOverlayDemo };

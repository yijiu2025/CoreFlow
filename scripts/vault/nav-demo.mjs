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

const SCENES = [
  `<svg viewBox="0 0 320 180" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs><linearGradient id="s0sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#17112e"/><stop offset=".55" stop-color="#3b2b72"/><stop offset="1" stop-color="#6b4b9a"/></linearGradient></defs><rect width="320" height="180" fill="url(#s0sky)"/><circle cx="248" cy="42" r="19" fill="#f7f0c6" opacity=".92"/><circle cx="242" cy="38" r="19" fill="#2a1f56" opacity=".5"/><g fill="#fff"><circle cx="40" cy="30" r="1.3"/><circle cx="84" cy="48" r="1"/><circle cx="130" cy="24" r="1.2"/><circle cx="176" cy="58" r="1"/><circle cx="284" cy="70" r="1.2"/><circle cx="60" cy="72" r=".9"/><circle cx="212" cy="28" r=".9"/></g><path d="M0 142 L64 96 L112 132 L160 92 L224 138 L268 110 L320 140 L320 180 L0 180 Z" fill="#1b2140"/><path d="M0 158 L52 128 L108 154 L170 122 L236 158 L284 138 L320 156 L320 180 L0 180 Z" fill="#10162b"/><path d="M150 180 L166 150 L182 180 Z" fill="#f5c46a"/><path d="M166 180 L166 150 L158 180 Z" fill="#2b3155"/></svg>`,
  `<svg viewBox="0 0 320 180" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs><linearGradient id="s1sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2f6d95"/><stop offset=".6" stop-color="#9cc9df"/><stop offset="1" stop-color="#d7e7e9"/></linearGradient></defs><rect width="320" height="180" fill="url(#s1sky)"/><circle cx="258" cy="38" r="17" fill="#fff3c9"/><path d="M0 134 L58 70 L98 106 L142 58 L206 122 L252 84 L320 132 L320 180 L0 180 Z" fill="#4b6c82"/><path d="M58 70 L76 88 L64 94 L52 86 Z M142 58 L162 76 L146 82 L132 72 Z M252 84 L270 98 L256 104 L242 94 Z" fill="#f3fbff"/><path d="M0 150 L84 122 L166 148 L242 128 L320 150 L320 180 L0 180 Z" fill="#2f5d48"/><path d="M146 180 C158 156 172 146 188 134 C178 154 174 166 174 180 Z" fill="#d9c49a" opacity=".85"/></svg>`,
  `<svg viewBox="0 0 320 180" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs><linearGradient id="s2sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#173b34"/><stop offset=".55" stop-color="#3c8a62"/><stop offset="1" stop-color="#b8a05d"/></linearGradient></defs><rect width="320" height="180" fill="url(#s2sky)"/><circle cx="66" cy="38" r="15" fill="#ffe7a3" opacity=".85"/><path d="M0 126 C52 94 108 104 160 126 C212 148 264 116 320 128 L320 180 L0 180 Z" fill="#22553c"/><path d="M0 152 C64 128 128 142 192 154 C238 162 282 150 320 156 L320 180 L0 180 Z" fill="#153b2b"/><path d="M104 132 L148 132 L126 92 Z" fill="#f0c15b"/><path d="M126 92 L126 132 L148 132 Z" fill="#c98632"/><path d="M126 132 L126 146" stroke="#ffe8a8" stroke-width="1.2"/><g fill="#103326"><path d="M218 138 L228 108 L238 138 Z"/><path d="M238 142 L246 116 L254 142 Z"/><path d="M70 140 L78 116 L86 140 Z"/></g><circle cx="170" cy="142" r="5" fill="#ffb347"/><circle cx="170" cy="142" r="10" fill="#ffb347" opacity=".18"/></svg>`,
  `<svg viewBox="0 0 320 180" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs><linearGradient id="s3sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#294c68"/><stop offset=".5" stop-color="#7fa9b7"/><stop offset=".75" stop-color="#e7c38f"/><stop offset="1" stop-color="#d58b5c"/></linearGradient></defs><rect width="320" height="180" fill="url(#s3sky)"/><circle cx="238" cy="78" r="20" fill="#ffe1a8" opacity=".9"/><path d="M0 104 L54 78 L108 98 L158 74 L214 100 L266 82 L320 104 L320 180 L0 180 Z" fill="#355b63"/><path d="M0 126 L320 126 L320 180 L0 180 Z" fill="#3e7c8d"/><path d="M0 140 Q24 132 48 140 T96 140 T144 140 T192 140 T240 140 T288 140 T336 140 L336 180 L0 180 Z" fill="#5a9aaa" opacity=".7"/><path d="M0 154 Q26 146 52 154 T104 154 T156 154 T208 154 T260 154 T312 154 L320 154 L320 180 L0 180 Z" fill="#2e6477" opacity=".8"/><g fill="#f4e3c2"><rect x="52" y="102" width="22" height="16" rx="2"/><path d="M50 102 L63 92 L76 102 Z" fill="#c45f45"/><rect x="80" y="108" width="18" height="12" rx="2"/><path d="M78 108 L89 99 L100 108 Z" fill="#c45f45"/></g><path d="M63 118 L63 180 M64 142 L128 136" stroke="#1e3c48" stroke-width="2" opacity=".5"/></svg>`
];

const SHARED_CSS = `
  *{box-sizing:border-box}
  html,body{margin:0;background:#0b1018;color:#e9eef8;font-family:"PingFang SC","Microsoft YaHei",system-ui,sans-serif}
  body{padding:10px;line-height:1.45}
  .app{max-width:1080px;margin:0 auto;display:grid;grid-template-columns:minmax(0,1fr) 312px;gap:8px 10px;align-items:start}
  header.top,.foot{grid-column:1/-1}
  .stage{grid-column:1}
  .prompt{grid-column:2}
  header.top{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:8px;padding:10px 13px;border:1px solid rgba(255,255,255,.1);border-radius:14px;background:linear-gradient(135deg,rgba(255,255,255,.06),rgba(9,14,24,.92))}
  .kicker{font-family:ui-monospace,Consolas,monospace;font-size:9.5px;letter-spacing:.13em;color:#8fa3c2;font-weight:700}
  h1{margin:3px 0 2px;font-size:clamp(20px,2.8vw,26px);line-height:1.1;letter-spacing:-.03em}
  h1 em{font-style:normal;color:var(--accent)}
  .sub{margin:0;font-size:11.5px;color:#aebbd4;max-width:820px}
  .case{font-family:ui-monospace,Consolas,monospace;font-size:1.25rem;font-weight:800;color:var(--accent);line-height:1}
  .layout{display:grid;grid-template-columns:minmax(0,1fr) 312px;gap:10px;align-items:start}
  .stage{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;padding:9px;border-radius:15px;border:1px solid rgba(255,255,255,.1);background:radial-gradient(circle at 50% 0%,rgba(79,124,255,.12),transparent 60%),#0f1421}
  .phone{width:min(100%,298px);border-radius:36px;border:1px solid rgba(255,255,255,.18);background:#070a12;padding:8px;box-shadow:0 22px 50px -28px rgba(0,0,0,.9)}
  .screen{position:relative;border-radius:28px;overflow:hidden;background:#101524;min-height:420px;display:flex;flex-direction:column}
  .status{display:flex;justify-content:space-between;align-items:center;padding:8px 14px 3px;font-size:8px;color:#cfd6e6;font-weight:600}
  .cam{width:34px;height:11px;border-radius:999px;background:#05070c;margin:0 auto}
  .content{flex:1;padding:3px 11px 0;display:flex;flex-direction:column;gap:5px;min-height:0}
  .brand-row{display:flex;justify-content:space-between;font-size:9px;color:#cfd6e6}
  .photo{height:150px;border-radius:14px;position:relative;overflow:hidden;transition:background 420ms ease;flex:none}
  .photo svg{width:100%;height:100%;display:block}
  .photo::after{content:"";position:absolute;inset:0;background:linear-gradient(0deg,rgba(5,8,16,.42),transparent 45%);pointer-events:none}
  .photo-tag{position:absolute;right:8px;top:8px;z-index:2;padding:2px 7px;border-radius:999px;background:rgba(8,12,22,.55);color:#e7edf9;font-size:8px;border:1px solid rgba(255,255,255,.22)}
  .screen-title{margin:0;font-size:16px;font-weight:800;color:#fff;letter-spacing:-.02em;transition:opacity 180ms ease}
  .screen-sub{margin:0;font-size:9px;color:#9fb0c6}
  .screen-meta{font-size:9.5px;color:#dbe4f5;display:flex;gap:10px;align-items:center}
  .screen-meta span{display:flex;flex-direction:column;color:#8fa3c2;font-size:7.5px}
  .screen-meta b{color:#f2f6ff;font-size:11px;margin-top:1px}
  .nav-area{position:relative;padding:5px 8px 9px;flex:none}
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
  .tip{margin:0;text-align:center;font-size:9.5px;color:#8fa3c2;max-width:300px;line-height:1.45}
  @media(max-width:820px){.app{grid-template-columns:1fr}.stage,.prompt{grid-column:1}.prompt{order:2}}
  @media(max-height:560px){.screen{min-height:360px}.photo{height:112px}.prompt-card p{font-size:10.5px}}
  /* 通用 4 项导航 */
  .nav{position:relative;display:flex;align-items:center;border-radius:999px;background:#f6f2ea;padding:6px;height:54px;user-select:none;-webkit-user-select:none}
  .nav-item{position:relative;flex:1;display:flex;align-items:center;justify-content:center;gap:5px;height:42px;border-radius:999px;color:#555d6d;cursor:pointer;background:none;border:0;font:inherit;padding:0;min-width:0;overflow:hidden;transition:flex 380ms cubic-bezier(.16,1,.3,1),background 260ms ease,color 220ms ease}
  .nav-item svg{width:20px;height:20px;flex:none;display:block}
  .nav-item .lbl{max-width:0;opacity:0;overflow:hidden;white-space:nowrap;font-size:11px;font-weight:700;transition:max-width 380ms cubic-bezier(.16,1,.3,1),opacity 180ms ease}
  .nav-item.active{flex:2.15;background:linear-gradient(135deg,#f8cf7b,#e9a646);color:#2a1c08}
  .nav-item.active .lbl{max-width:52px;opacity:1;transition-delay:160ms}
  .nav-item:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
  /* 01 弹球 */
  .navbd .nav-item{flex:1;transition:none}
  .navbd .nav-item .ico{display:grid;place-items:center;transition:opacity 80ms;}
  .navbd .nav-item.active{flex:1;background:transparent;color:#555d6d}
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
  .navsf .nav-item .ico{display:grid;place-items:center;width:32px;height:32px;border-radius:10px;transition:background 200ms ease,color 200ms ease}
  .navsf .nav-item.active{flex:1;background:transparent;color:var(--accent)}
  .navsf .nav-item.active .ico{background:color-mix(in srgb,var(--accent) 20%,transparent);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--accent) 45%,transparent)}
  .navsf .nav-item.active svg{fill:none;stroke-width:2.2}
  .sf-frame{position:absolute;top:0;bottom:0;left:0;border:1.6px solid var(--accent);border-radius:14px;opacity:0;pointer-events:none;transition:opacity 160ms ease,transform 180ms ease;z-index:2}
  .sf-line{position:absolute;height:1.8px;background:var(--accent);border-radius:999px;opacity:0;pointer-events:none;z-index:3;transition:left 290ms cubic-bezier(.16,1,.3,1),width 290ms cubic-bezier(.16,1,.3,1),top 290ms cubic-bezier(.16,1,.3,1),opacity 120ms ease}
  .sf-line.bottom{transition-delay:90ms}
  /* 04 机械翻牌 */
  .navflip{background:transparent;border:0;padding:0;gap:8px;height:58px;perspective:640px}
  .flip-item{position:relative;flex:1;height:52px;border-radius:11px;border:0;padding:0;background:transparent;cursor:pointer;perspective:460px;min-width:0}
  .flip-inner{position:relative;display:block;width:100%;height:100%;border-radius:11px;transform-style:preserve-3d;transition:transform 420ms cubic-bezier(.16,1,.3,1)}
  .flip-item.active .flip-inner{transform:rotateX(180deg)}
  .flip-face{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;gap:4px;border-radius:11px;overflow:hidden;backface-visibility:hidden;-webkit-backface-visibility:hidden}
  .flip-front{background:linear-gradient(180deg,#f8f4ec,#e8e1d5);color:#3a4150;box-shadow:inset 0 -1px 0 rgba(0,0,0,.1),0 2px 5px -3px rgba(0,0,0,.5)}
  .flip-back{background:linear-gradient(135deg,#f8cf6b,#e3a23b);color:#2a1c08;transform:rotateX(180deg);box-shadow:inset 0 1px 0 rgba(255,255,255,.55),0 3px 8px -4px rgba(0,0,0,.6)}
  .flip-ico{display:grid;place-items:center}
  .flip-ico svg{width:20px;height:20px;display:block}
  .flip-txt{font-size:11px;font-weight:800;white-space:nowrap;letter-spacing:.01em}
  /* 05 滑动放大 */
  .navswipe{background:#f6f2ea;padding:6px 4px;touch-action:none}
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
        `<div class="photo" id="photo" style="background:${TABS[0].bg}"><span class="photo-tag" id="photoTag">01 / 04</span></div>
      <h3 class="screen-title" id="pageTitle">星野之夜</h3>
      <p class="screen-sub" id="pageSub">星空观测 · 边境</p>
      <div class="screen-meta"><span>路线<b id="metaDist">8.5 km</b></span><span>爬升<b id="metaUp">782 m</b></span></div>`
      }
    </div>
    <div class="nav-area" id="navArea">${navHtml}</div>
  </div></div>${extra || ''}</div>`;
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
  var SCENES = __SCENES__;
  $('copyPrompt').addEventListener('click', function () {
    var btn = this;
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(PROMPT).catch(function () {});
    btn.textContent = '已复制'; setTimeout(function () { btn.textContent = '复制提示词'; }, 1200);
  });
  function setPage(i) {
    active = i;
    var t = TABS[i];
    if ($('pageTabName')) $('pageTabName').textContent = t.name;
    if ($('photo')) {
      $('photo').style.background = t.bg;
      $('photo').innerHTML = (SCENES[i] || '') + '<span class="photo-tag" id="photoTag">0' + (i + 1) + ' / 04</span>';
    }
    if ($('pageTitle')) $('pageTitle').textContent = t.title;
    if ($('pageSub')) $('pageSub').textContent = t.sub;
    if ($('metaDist')) $('metaDist').textContent = t.meta.split(' · ')[0];
    if ($('metaUp')) $('metaUp').textContent = t.meta.split(' · ')[1] || '';
  }
  setPage(0);
`;

function commonScript(e) {
  return COMMON_SCRIPT.replace('__PROMPT__', JSON.stringify(e.prompt))
    .replace('__TABS__', tabsJs())
    .replace('__SCENES__', JSON.stringify(SCENES));
}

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
  <script>${commonScript(e)}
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
      if (p >= 0.5 && ball.dataset.face !== String(to)) {
        ball.dataset.face = String(to);
        var ico = newItem.querySelector('.ico');
        ball.innerHTML = ico ? ico.innerHTML : '';
      }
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
  <script>${commonScript(e)}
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
  <script>${commonScript(e)}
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
      `<button type="button" class="flip-item${i === 0 ? ' active' : ''}" data-i="${i}" aria-label="${t.name}"><span class="flip-inner"><span class="flip-face flip-front"><span class="flip-ico">${t.icon}</span></span><span class="flip-face flip-back"><span class="flip-ico">${t.icon}</span><span class="flip-txt">${t.name}</span></span></span></button>`
  ).join('');
  return `${commonHead('flip-tab')}
  ${phoneShell(`<nav class="nav navflip" id="nav" aria-label="底部导航">${navItems}</nav>`, '', '<p class="tip">点击另一项：翻牌绕水平中缝翻面，最薄时换面，旧项反向翻回图标</p>')}
  ${promptBlock(e)}
  <p class="foot">${VIDEO_NOTE} · 提示词按视频画面原文录入；交互演示为本地实现。</p></div>
  <script>${commonScript(e)}
  var nav = $('nav');
  nav.querySelectorAll('.flip-item').forEach(function (item) {
    item.addEventListener('click', function () {
      var i = Number(item.getAttribute('data-i'));
      if (i === active) return;
      nav.querySelectorAll('.flip-item').forEach(function (b) { b.classList.toggle('active', b === item); });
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
  <script>${commonScript(e)}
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
    ['海岸线尽头', '9.3 km · 终点观景台'],
    ['松林小径', '10.2 km · 林间光影'],
    ['白鹭湿地', '11.4 km · 观鸟平台'],
    ['渔港灯塔', '12.1 km · 清晨薄雾'],
    ['终点咖啡馆', '13.0 km · 热可可补给']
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
    const inner = `<span class="top-ico-wrap"><span class="ico">${t.icon}</span><span class="arrow"><svg class="top-ring" viewBox="0 0 30 30"><circle class="bg" cx="15" cy="15" r="14"/><circle class="fg top-ring-fg" cx="15" cy="15" r="14"/></svg>${ICONS.arrowUp}</span></span>`;
    return `<button type="button" class="nav-item${i === 0 ? ' active' : ''}" data-i="${i}" aria-label="${t.name}">${inner}</button>`;
  }).join('');
  return `${commonHead('back-to-top')}
  ${phoneShell(`<nav class="nav navtop" id="nav" aria-label="底部导航">${navItems}</nav>`, content, '<p class="tip">列表向下滚超过阈值：当前项变成向上箭头；再点当前项平滑回顶，进度环随实际回滚画满；手动滑动立即打断</p>')}
  ${promptBlock(e)}
  <p class="foot">${VIDEO_NOTE} · 提示词按视频画面原文录入；交互演示为本地实现。</p></div>
  <script>${commonScript(e)}
  var scroll = $('scroll'), nav = $('nav');
  var C = 2 * Math.PI * 14;
  var activeItem = nav.querySelector('.nav-item[data-i="0"]');
  var autoRaf = 0, autoRunning = false;
  function ringOf(item) { return item ? item.querySelector('.top-ring-fg') : null; }
  function setRing(item, p) {
    var ring = ringOf(item);
    if (!ring) return;
    var v = Math.max(0, Math.min(1, p));
    ring.style.strokeDasharray = C.toFixed(1);
    ring.style.strokeDashoffset = (C * (1 - v)).toFixed(1);
  }
  nav.querySelectorAll('.top-ring-fg').forEach(function (ring) {
    ring.style.strokeDasharray = C.toFixed(1);
    ring.style.strokeDashoffset = C.toFixed(1);
  });
  function syncTopMode() {
    var show = !autoRunning && scroll.scrollTop > 60;
    nav.querySelectorAll('.nav-item').forEach(function (b) {
      var on = b === activeItem;
      b.classList.toggle('top-mode', on && show);
      b.setAttribute('aria-label', on && show ? '回到顶部' : TABS[Number(b.getAttribute('data-i'))].name);
    });
    if (!show && !autoRunning) setRing(activeItem, 0);
  }
  scroll.addEventListener('scroll', function () { if (!autoRunning) syncTopMode(); });
  syncTopMode();
  function interrupt() {
    if (!autoRunning) return;
    autoRunning = false;
    cancelAnimationFrame(autoRaf);
    setRing(activeItem, 0);
    syncTopMode();
  }
  scroll.addEventListener('wheel', interrupt, { passive: true });
  scroll.addEventListener('touchstart', interrupt, { passive: true });
  scroll.addEventListener('pointerdown', interrupt);
  function scrollToTop() {
    if (autoRunning) return;
    var from = scroll.scrollTop;
    if (from <= 0) return;
    autoRunning = true;
    var start = performance.now(), dur = 650;
    function frame(now) {
      if (!autoRunning) return;
      var p = Math.min(1, (now - start) / dur);
      var eased = 1 - Math.pow(1 - p, 3);
      scroll.scrollTop = from * (1 - eased);
      setRing(activeItem, 1 - scroll.scrollTop / from);
      if (p < 1) { autoRaf = requestAnimationFrame(frame); return; }
      autoRunning = false;
      scroll.scrollTop = 0;
      setRing(activeItem, 0);
      syncTopMode();
    }
    autoRaf = requestAnimationFrame(frame);
  }
  nav.querySelectorAll('.nav-item').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var i = Number(btn.getAttribute('data-i'));
      if (btn === activeItem) {
        if (scroll.scrollTop > 0) scrollToTop();
        return;
      }
      if (autoRunning) interrupt();
      nav.querySelectorAll('.nav-item').forEach(function (b) { b.classList.toggle('active', b === btn); });
      activeItem = btn;
      scroll.scrollTop = 0;
      syncTopMode();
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

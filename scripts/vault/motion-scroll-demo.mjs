/**
 * 「首屏与滚动 21 个网页动效名字」的截图资源、动效词典数据、HTML 交互预览与封面
 *
 * 截图位于 `scripts/vault/assets/motion-atlas/motion-21-*.jpg`（视频关键帧）。
 * `GLOSSARY_ITEMS` 同时被 seed-motion-scroll-21.mjs 用作 motion-glossary 数据源；
 * `buildHtmlDemo()` 生成自包含交互页：首屏入场演示 / 可滚动舞台 / 21 个名字速查。
 *
 * 来源视频：https://www.douyin.com/jingxuan?modal_id=7708807679724113193
 *
 * @author yijiu2025
 * @since 2026-12-21
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ASSET_DIR = fileURLToPath(new URL('./assets/motion-atlas/', import.meta.url));

/** 截图清单（顺序即展示顺序） */
const SCREENSHOTS = [
  {
    file: 'motion-21-overview.jpg',
    uploadName: 'motion-21-overview.jpg',
    name: '21 个名字总览',
    detail: '按六组拆开：手感 / 首屏入场 / 首屏文字 / 开始滚动 / 做工 / 版本和评价（横向与浏览）。'
  },
  {
    file: 'motion-21-hero.jpg',
    uploadName: 'motion-21-hero.jpg',
    name: '首屏入场与揭示',
    detail: 'COBALT 75 首屏：按行显现、交错出现、揭示与模糊显现配合，首屏标题与产品图各有节奏。'
  },
  {
    file: 'motion-21-text.jpg',
    uploadName: 'motion-21-text.jpg',
    name: '首屏文字动效',
    detail: '文字变形、按字符显现、乱码解码与打字机：让首屏标题和输入框里的字动起来。'
  },
  {
    file: 'motion-21-scroll.jpg',
    uploadName: 'motion-21-scroll.jpg',
    name: '固定式滚动叙事',
    detail: '外层给足滚动长度，内层 sticky 固定舞台；滚动进度驱动文字步骤与画面切换，图片序列逐帧变化。'
  },
  {
    file: 'motion-21-marquee.jpg',
    uploadName: 'motion-21-marquee.jpg',
    name: '横向滚动与跑马灯',
    detail: '评价区的跑马灯与横向浏览：无缝循环、滚动吸附，让长内容在短视口里也能被看完。'
  }
];

/** 动效词典 21 项（顺序与视频总览一致） */
const GLOSSARY_ITEMS = [
  {
    group: '01 手感',
    name: '缓动',
    en: 'Easing',
    desc: '同一段位移换一条时间曲线：linear 匀速像传送带，ease-out 开始快、结尾慢，更符合真实物体停下来的直觉。',
    say: '入场动画用缓动，不要匀速 linear：主元素用 ease-out / cubic-bezier(.22,1,.36,1)，离场用 ease-in，时长 200–400ms。',
    params: '200–400ms · ease-out / cubic-bezier(.22,1,.36,1)',
    keywords: 'timing-function / cubic-bezier / transition'
  },
  {
    group: '01 手感',
    name: '弹簧',
    en: 'Spring',
    desc: '位移或缩放带一点过冲与回弹，像真实弹簧；常用于按钮、卡片、弹窗出现，让动作更有生命感。',
    say: '卡片出现用弹簧：缩放从 0.92 过冲到 1.02 再回到 1，带一点回弹，时长 450ms；减少动态效果时直接显示终态。',
    params: '300–500ms · cubic-bezier(.34,1.56,.64,1)',
    keywords: 'spring / overshoot / cubic-bezier / scale'
  },
  {
    group: '02 首屏入场',
    name: '基础款',
    en: 'Fade · Slide · Scale',
    desc: '淡入、位移、缩放三种最基础的入场：透明度 0→1、轻微上移、轻微放大或缩小，稳且不抢戏。',
    say: '首屏标题用基础款入场：opacity 0→1、translateY 16px→0、scale 0.98→1，ease-out 400ms。',
    params: '300–500ms · ease-out · opacity / translateY / scale',
    keywords: 'fade / slide / scale / @keyframes'
  },
  {
    group: '02 首屏入场',
    name: '按行显现',
    en: 'Line reveal',
    desc: '标题按行从遮罩里向上揭开，一行一行出现，而不是整段一起淡入。',
    say: '标题用按行显现：每行套一层 overflow:hidden，行内文字从 translateY(100%) 到 0，逐行错开 80ms，时长 600ms ease-out。',
    params: '每行 500–700ms · 行间错开 60–100ms',
    keywords: 'overflow: hidden / translateY / clip-path / line reveal'
  },
  {
    group: '02 首屏入场',
    name: '交错出现',
    en: 'Stagger',
    desc: '一组卡片、导航项或列表项按顺序依次入场：共享同一动画，只把 delay 依次错开。',
    say: '列表或卡片用交错出现：同一组元素共享同样时长和缓动，每个延迟 60–80ms 依次入场，并配 IntersectionObserver 只播一次。',
    params: '步进 50–100ms · 同曲线同时长',
    keywords: 'stagger / animation-delay / IntersectionObserver'
  },
  {
    group: '02 首屏入场',
    name: '模糊显现',
    en: 'Blur reveal',
    desc: '元素从高斯模糊加低透明度变成清晰，比单纯淡入更柔和，适合图片、卡片与首屏主视觉。',
    say: '图片或卡片入场用模糊显现：从 filter: blur(12px)、opacity: 0 开始，600ms ease-out 过渡到 blur(0)、opacity: 1。',
    params: '500–800ms · ease-out · blur(8–16px) → 0',
    keywords: 'filter: blur() / opacity / transition'
  },
  {
    group: '02 首屏入场',
    name: '揭示',
    en: 'Reveal',
    desc: '用遮罩或裁切把元素逐步揭开（clip-path / 划块），强调「呈现出来」的过程，常与轻微缩放搭配。',
    say: '首屏主视觉用揭示：用 clip-path 从裁切区域逐步展开到完整显示，600ms ease-out，可搭配 scale 0.96→1。',
    params: '500–800ms · clip-path inset / polygon',
    keywords: 'clip-path / mask / reveal / scale'
  },
  {
    group: '02 首屏入场',
    name: '流光文字',
    en: 'Text shimmer',
    desc: '文字上有一道高光从左往右扫过，常见于标题、按钮或 Logo 的强调，注意别影响正文可读性。',
    say: '标题文字加流光文字：用 background-clip:text + linear-gradient 高光从左往右扫过，3 秒循环一次，减少动态效果时停掉。',
    params: '2–4s 循环 · background-position',
    keywords: 'background-clip: text / shimmer / linear-gradient'
  },
  {
    group: '03 首屏文字',
    name: '按字符显现',
    en: 'Character reveal',
    desc: '把文字拆成单个字符，按节奏依次从透明或下方位移进入，适合短标题与 Logo 字。',
    say: '首屏短标题用按字符显现：把每个字拆成 span，按 30–50ms 延迟依次从透明和 translateY(40%) 进入，400ms ease-out。',
    params: '字间 20–50ms · 400ms ease-out',
    keywords: 'split text / span / animation-delay'
  },
  {
    group: '03 首屏文字',
    name: '乱码解码',
    en: 'Scramble text',
    desc: '文字先显示随机字符或乱码，再在几百毫秒内逐位稳定成目标文案，带一点黑客 / 解码感。',
    say: '标题用乱码解码：先显示随机字符，逐位在 600ms 内稳定成真实文案，结束后保持不动；减少动态效果时直接显示原文。',
    params: '400–800ms · 逐位解码',
    keywords: 'scramble / character cycling / requestAnimationFrame'
  },
  {
    group: '03 首屏文字',
    name: '文字变形',
    en: 'Text morphing',
    desc: '同一位置的两组词用遮罩、位移或缩放平滑切换成另一个词，而不是硬切换或整段淡入淡出。',
    say: '首屏关键词用文字变形：两组文字在同一位置用裁剪容器交替滑入滑出，每次切换 500ms ease-out。',
    params: '400–600ms · 遮罩 + 位移',
    keywords: 'text morph / clip / translateY / stagger'
  },
  {
    group: '03 首屏文字',
    name: '打字机',
    en: 'Typewriter',
    desc: '文字像打字机一样逐字出现，可带闪烁光标；适合开场短句、终端 / 代码风格界面。',
    say: '给开场文案加打字机：逐字显示，步进 50–80ms，结尾光标闪烁；减少动态效果时直接显示全文。',
    params: '50–80ms / 字 · 光标闪烁 1s',
    keywords: 'typewriter / setTimeout / steps()'
  },
  {
    group: '04 开始滚动',
    name: '平滑滚动',
    en: 'Smooth scroll',
    desc: '点击锚点或回到顶部时，页面平滑滚到目标位置，而不是瞬间跳转；注意不要劫持用户滚轮。',
    say: '锚点导航用平滑滚动：点击导航时 scrollIntoView({ behavior: "smooth" })，不要给全站强制 scroll-behavior: smooth，并尊重 prefers-reduced-motion。',
    params: '400–700ms · scroll-behavior: smooth',
    keywords: 'scrollIntoView / scroll-behavior / scrollend'
  },
  {
    group: '04 开始滚动',
    name: '滚动触发',
    en: 'Scroll-triggered / Scroll-linked',
    desc: '元素进入视口才播放入场叫滚动触发；元素样式随滚动进度实时变化叫滚动联动（Scroll-linked）。',
    say: '给区块做滚动触发：用 IntersectionObserver 在进入视口 30% 时加 is-visible 播放一次入场；需要随滚动进度变化时用 scroll-driven animation 或 scroll 事件。',
    params: 'threshold 0.2–0.3 · once',
    keywords: 'IntersectionObserver / animation-timeline / scroll()'
  },
  {
    group: '04 开始滚动',
    name: '视差',
    en: 'Parallax',
    desc: '背景、主体、前景以不同速度滚动，制造纵深和层次；移动端与性能敏感页面要克制。',
    say: '首屏背景做轻量视差：背景层滚动速度比前景慢 0.3，位移用 transform: translate3d，并配 prefers-reduced-motion 降级。',
    params: '速度差 0.2–0.5 · transform',
    keywords: 'parallax / translate3d / requestAnimationFrame'
  },
  {
    group: '05 做工',
    name: '固定式滚动叙事',
    en: 'Sticky scrollytelling',
    desc: '外层是一条长滚动轨道，内层用 position: sticky 固定舞台；滚动时按进度切换舞台里的步骤、文字或画面。',
    say: '做固定式滚动叙事：外层给 300–500vh 滚动长度，内层 sticky top:0 100vh 舞台；滚动进度映射成 3 个步骤，文字与画面同步切换。',
    params: 'sticky + 300–500vh 轨道',
    keywords: 'position: sticky / scrollytelling / scroll progress'
  },
  {
    group: '05 做工',
    name: '滚动缩放',
    en: 'Scroll zoom',
    desc: '随滚动进度放大或缩小图片、容器，常见于从全景推进到局部细节；配合 sticky 固定视口。',
    say: '图片做滚动缩放：外层 sticky 固定，滚动进度 0→1 时 transform: scale(1 → 1.6)，用 clamp 限制范围并配 reduced-motion。',
    params: 'scale 1 → 1.4–1.8 · 随滚动进度',
    keywords: 'scroll-driven / transform: scale / sticky'
  },
  {
    group: '05 做工',
    name: '图片序列',
    en: 'Image sequence',
    desc: '预加载一组同尺寸帧图，滚动时按进度切换当前帧（img.src 或 canvas drawImage），形成「滚动播放视频」的效果。',
    say: '做图片序列：预加载一组同尺寸帧图，滚动进度映射到帧序号，用 canvas drawImage 或切换 img.src；先保证首帧与加载占位。',
    params: '帧数按素材 · 滚动进度映射',
    keywords: 'canvas / image sequence / preload / scrub'
  },
  {
    group: '06 横向与浏览',
    name: '横向滚动',
    en: 'Horizontal scroll',
    desc: '把纵向滚动转换成轨道横向位移（常见于横向作品集、产品展示），外层 sticky、内层 track 按进度 translateX。',
    say: '做一个横向滚动的作品列表：外层 sticky，纵向滚动进度映射成轨道 translateX 从 0 到负的（总宽 − 视口宽）。',
    params: 'translateX 随 scroll 进度 · sticky',
    keywords: 'horizontal scroll / translateX / sticky'
  },
  {
    group: '06 横向与浏览',
    name: '滚动吸附',
    en: 'Scroll snap',
    desc: '滚动停下时自动吸附到最近的卡片或整屏，适合轮播、整屏翻页与横向卡片列表。',
    say: '横向卡片用滚动吸附：容器 overflow-x: auto + scroll-snap-type: x mandatory，每张卡片 scroll-snap-align: center，加 scroll-padding 留边距。',
    params: 'scroll-snap-type: x mandatory / proximity',
    keywords: 'scroll-snap-type / scroll-snap-align / scroll-padding'
  },
  {
    group: '06 横向与浏览',
    name: '跑马灯',
    en: 'Marquee',
    desc: '内容无缝循环横向滚动，常见于 Logo 墙、公告条、评价标签带；把内容复制两份，位移到 -50% 即可无缝循环。',
    say: '做无缝跑马灯：把内容复制两份排成一行，CSS animation translateX 从 0 到 -50% 线性无限循环，hover 暂停，reduced-motion 停止。',
    params: 'linear 无限循环 · 20–40s · 复制两份',
    keywords: 'marquee / @keyframes / translateX / infinite'
  }
];

function readShot(shot) {
  return fs.readFileSync(path.join(ASSET_DIR, shot.file));
}

const SHOTS = SCREENSHOTS.map(shot => ({ ...shot, buffer: readShot(shot) }));

/**
 * 构建自包含 HTML 交互预览
 * @returns {string} HTML 文本
 */
function buildHtmlDemo() {
  const items = GLOSSARY_ITEMS;
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>21 个网页动效名字 · 首屏与滚动</title>
<style>
  *{box-sizing:border-box}
  html,body{margin:0;background:#121212;color:#f2f0ea;font-family:"PingFang SC","Microsoft YaHei",system-ui,sans-serif}
  body{padding:14px;line-height:1.5}
  .app{max-width:1100px;margin:0 auto;display:flex;flex-direction:column;gap:12px}
  header.top{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:10px;padding:14px 16px;border:1px solid #2a2a28;border-radius:16px;background:linear-gradient(135deg,#1a1a18,#101010)}
  .kicker{font-family:ui-monospace,Consolas,monospace;font-size:10px;letter-spacing:.14em;color:#8d8b82;font-weight:700}
  h1{margin:4px 0 2px;font-size:clamp(22px,3.4vw,32px);line-height:1.1;letter-spacing:-.025em}
  h1 em{font-style:normal;color:#ff7a1a}
  .sub{margin:0;font-size:12px;color:#a6a39a}
  .chips{display:flex;flex-wrap:wrap;gap:6px}
  .chip{font-size:10px;padding:4px 8px;border-radius:999px;border:1px solid #33322e;background:#1a1a18;color:#c9c6bc;white-space:nowrap}
  .tabs{display:flex;flex-wrap:wrap;gap:6px}
  .tab{padding:8px 13px;border-radius:10px;border:1px solid #33322e;background:#1a1a18;color:#c9c6bc;font:inherit;font-size:12px;cursor:pointer}
  .tab:hover{background:#232320}
  .tab.on{border-color:#d7ff3f;background:#d7ff3f;color:#101010;font-weight:700}
  .panel{display:none;padding:14px;border:1px solid #2a2a28;border-radius:16px;background:#191917}
  .panel.on{display:block}
  .head-row{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;margin-bottom:10px}
  .ptitle{margin:0;font-size:14px}
  .psub{margin:2px 0 0;font-size:11px;color:#8d8b82}
  .btn{padding:7px 13px;border-radius:999px;border:1px solid #3a3935;background:#22221f;color:#f2f0ea;font:inherit;font-size:11.5px;cursor:pointer}
  .btn:hover{border-color:#d7ff3f;color:#d7ff3f}
  .btn.primary{background:#d7ff3f;border-color:#d7ff3f;color:#101010;font-weight:700}
  /* 首屏舞台 */
  .browser{border:1px solid #35342f;border-radius:14px;overflow:hidden;background:#efede5;color:#141414}
  .browser-bar{display:flex;align-items:center;gap:6px;padding:7px 10px;background:#1f1f1c;border-bottom:1px solid #2c2b27}
  .dots{display:flex;gap:4px}
  .dots i{width:7px;height:7px;border-radius:50%;background:#5b5a55;display:block}
  .url{flex:1;max-width:220px;margin:0 auto;padding:2px 10px;border-radius:999px;background:#2b2a26;color:#8d8b82;font-family:ui-monospace,Consolas,monospace;font-size:9px;text-align:center}
  .hero{position:relative;display:grid;grid-template-columns:1.02fr .98fr;gap:18px;padding:26px 30px 20px;min-height:330px;overflow:hidden}
  .hero-bg{position:absolute;inset:0;background:radial-gradient(circle at 78% 42%,rgba(122,196,0,.16),transparent 46%),radial-gradient(circle at 10% 80%,rgba(79,107,255,.08),transparent 40%);opacity:0;clip-path:inset(0 0 100% 0);transition:clip-path 700ms cubic-bezier(.16,1,.3,1),opacity 500ms ease}
  .play .hero-bg{opacity:1;clip-path:inset(0 0 0 0)}
  .hero-left{position:relative;z-index:2;display:flex;flex-direction:column;gap:10px}
  .nav{display:flex;justify-content:space-between;font-size:10.5px;font-weight:650;letter-spacing:.02em;color:#25241f}
  .nav span{display:flex;gap:12px;color:#6d6a60;font-weight:500}
  .badge{display:inline-flex;align-items:center;gap:6px;width:fit-content;padding:3px 8px;border-radius:999px;border:1px solid #b5b1a6;font-size:9px;color:#5c594f;background:rgba(255,255,255,.5)}
  .badge b{color:#3a5bff;font-size:9.5px}
  .hero-title{margin:2px 0 0;font-size:clamp(28px,4.2vw,44px);line-height:1.08;letter-spacing:-.045em;font-family:"Songti SC","SimSun",serif;font-weight:800}
  .line-mask{display:block;overflow:hidden;padding-bottom:2px}
  .line-inner{display:block;transform:translateY(105%)}
  .play .line-inner{animation:lineUp 700ms cubic-bezier(.16,1,.3,1) forwards}
  .line-mask:nth-child(2) .line-inner{animation-delay:120ms}
  .hero-copy{margin:0;font-size:11px;line-height:1.7;color:#5c594f;max-width:320px;opacity:0;transform:translateY(10px)}
  .play .hero-copy{animation:basicIn 500ms ease-out 420ms forwards}
  .hero-actions{display:flex;flex-wrap:wrap;align-items:center;gap:8px;opacity:0;transform:translateY(8px) scale(.96)}
  .play .hero-actions{animation:basicIn 450ms cubic-bezier(.34,1.56,.64,1) 540ms forwards}
  .cta{padding:7px 13px;border-radius:999px;background:#3a5bff;color:#fff;font-size:10.5px;font-weight:700;border:0}
  .cta.ghost{background:transparent;color:#25241f;border-bottom:1px solid #25241f;border-radius:0;padding:4px 2px}
  .hero-stats{display:flex;gap:14px;margin-top:auto;padding-top:10px;border-top:1px solid #d7d3c8;opacity:0;transform:translateY(10px)}
  .play .hero-stats{animation:basicIn 450ms ease-out 640ms forwards}
  .hero-stats div{display:flex;flex-direction:column;font-size:9px;color:#7a766b}
  .hero-stats b{font-size:17px;color:#141414;letter-spacing:-.03em;font-weight:700}
  .hero-right{position:relative;z-index:2;display:grid;place-items:center}
  .kbd{position:relative;width:min(100%,290px);aspect-ratio:1.45;border-radius:14px;background:linear-gradient(145deg,#e8e1d5,#d7c7b3);border:1px solid #c9b9a3;box-shadow:0 22px 38px -22px rgba(30,22,12,.55);transform:rotate(-9deg);opacity:0;filter:blur(14px);padding:12px 10px;display:grid;grid-template-columns:repeat(10,1fr);gap:5px;align-content:center}
  .play .kbd{animation:blurIn 700ms cubic-bezier(.16,1,.3,1) 300ms forwards}
  .kbd i{display:block;height:16px;border-radius:4px;background:#faf7f0;box-shadow:0 1px 0 #cdbfae}
  .kbd i.blue{background:#3a5bff}
  .kbd i.wide{grid-column:span 2}
  .shimmer-text{position:absolute;left:0;top:0;font-size:clamp(26px,3.4vw,34px);font-weight:900;letter-spacing:-.06em;color:#141414;background:linear-gradient(100deg,#141414 35%,#6f7b55 48%,#141414 62%);background-size:240% 100%;-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent;opacity:0;pointer-events:none}
  .play .shimmer-text{opacity:.13;animation:shimmer 3.2s linear 500ms infinite}
  .fx-strip{display:flex;flex-wrap:wrap;gap:6px;padding:10px 14px;background:#191917;border-top:1px solid #2a2a28}
  .fx{font-size:10px;padding:3px 8px;border-radius:999px;border:1px solid #33322e;background:#1f1f1c;color:#a6a39a;cursor:default}
  .fx b{color:#d7ff3f;font-weight:600;margin-right:3px}
  .hero-extra{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-top:10px}
  .hero-extra .card{padding:10px;border:1px solid #2f2e2a;border-radius:10px;background:#1d1d1a;font-size:10.5px;color:#a6a39a;line-height:1.55}
  .hero-extra .card b{display:block;color:#f2f0ea;font-size:11px;margin-bottom:3px}
  .hero-extra code{color:#d7ff3f;font-family:ui-monospace,Consolas,monospace;font-size:10px}
  /* 滚动舞台 */
  .scroll-layout{display:grid;grid-template-columns:190px minmax(0,1fr);gap:12px}
  .scroll-nav{display:flex;flex-direction:column;gap:5px;max-height:470px;overflow:auto;padding-right:2px}
  .scroll-nav button{display:flex;gap:6px;align-items:baseline;padding:7px 9px;border:1px solid #2f2e2a;border-radius:8px;background:#1d1d1a;color:#c9c6bc;font:inherit;font-size:10.5px;text-align:left;cursor:pointer}
  .scroll-nav button:hover{border-color:#d7ff3f;color:#d7ff3f}
  .scroll-nav button b{font-size:9px;color:#7f7c73;font-variant-numeric:tabular-nums}
  .viewport-wrap{border:1px solid #35342f;border-radius:14px;overflow:hidden;background:#0f0f0e}
  .viewport{height:460px;overflow-y:auto;scroll-behavior:smooth;position:relative;background:#111}
  .v-bar{display:flex;align-items:center;justify-content:space-between;padding:6px 10px;background:#1c1c19;border-bottom:1px solid #2b2a26;font-size:9px;color:#8d8b82;font-family:ui-monospace,Consolas,monospace}
  .v-sec{position:relative;padding:26px 20px;border-bottom:1px solid #22221f}
  .v-kicker{font-family:ui-monospace,Consolas,monospace;font-size:8.5px;letter-spacing:.14em;color:#8d8b82;margin-bottom:6px}
  .v-title{margin:0 0 8px;font-size:20px;letter-spacing:-.03em}
  .v-title em{font-style:normal;color:#d7ff3f}
  .v-copy{margin:0;font-size:10.5px;color:#a6a39a;line-height:1.65;max-width:520px}
  .parallax{position:absolute;inset:-80px 0;background-image:linear-gradient(rgba(255,255,255,.04) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.04) 1px,transparent 1px);background-size:36px 36px;pointer-events:none;will-change:transform}
  .v-sec > *:not(.parallax){position:relative;z-index:1}
  .reveal-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-top:14px}
  .reveal-card{padding:12px;border-radius:10px;border:1px solid #2e2d29;background:#1a1a18;opacity:0;transform:translateY(18px);transition:opacity 500ms ease,transform 500ms cubic-bezier(.16,1,.3,1)}
  .reveal-card.in{opacity:1;transform:none}
  .reveal-card b{display:block;font-size:11px;color:#f2f0ea;margin-bottom:4px}
  .reveal-card span{font-size:10px;color:#9b988f;line-height:1.55;display:block}
  .jump-row{display:flex;flex-wrap:wrap;gap:6px;margin-top:12px}
  .track{position:relative;height:720px}
  .sticky{position:sticky;top:0;height:460px;padding:22px 20px;display:flex;flex-direction:column;justify-content:center;gap:10px;overflow:hidden}
  .sticky .bgmove{position:absolute;inset:0;background:radial-gradient(circle at 30% 30%,rgba(215,255,63,.13),transparent 46%),radial-gradient(circle at 76% 70%,rgba(79,107,255,.13),transparent 46%);opacity:.6}
  .sticky > *:not(.bgmove){position:relative;z-index:1}
  .story-steps{display:flex;gap:8px;margin-top:4px}
  .story-step{flex:1;padding:8px;border:1px solid #302f2a;border-radius:8px;font-size:10px;color:#8d8b82;background:rgba(20,20,18,.6);transition:border-color 200ms,color 200ms,background 200ms}
  .story-step.on{border-color:#d7ff3f;color:#d7ff3f;background:rgba(215,255,63,.08)}
  .story-visual{margin-top:6px;height:130px;border-radius:12px;border:1px solid #2e2d29;background:linear-gradient(135deg,#20201d,#121211);display:grid;place-items:center;font-size:12px;color:#d7ff3f;font-family:ui-monospace,Consolas,monospace;overflow:hidden}
  .zoom-inner{width:62%;height:180px;margin:0 auto;border-radius:14px;border:1px solid #34332e;background:radial-gradient(circle at 35% 30%,#e9e3d8,#c9b8a2 60%,#9d876f);display:grid;place-items:center;color:#24231f;font-weight:800;font-size:18px;will-change:transform}
  .seq-canvas{display:block;margin:0 auto;border-radius:12px;border:1px solid #2e2d29;background:#141412}
  .horiz-sticky{position:sticky;top:0;height:460px;display:flex;align-items:center;overflow:hidden;padding:20px 0}
  .horiz-track{display:flex;gap:12px;padding:0 20px;will-change:transform}
  .h-card{width:230px;flex:none;height:260px;border-radius:14px;border:1px solid #32312c;background:linear-gradient(160deg,#1e1e1b,#131312);padding:16px;display:flex;flex-direction:column;justify-content:space-between}
  .h-card b{font-size:30px;color:#d7ff3f;letter-spacing:-.04em}
  .h-card span{font-size:10.5px;color:#9b988f;line-height:1.6}
  .snap-row{display:flex;gap:10px;margin-top:12px;padding:4px 4px 10px;overflow-x:auto;scroll-snap-type:x mandatory;scroll-padding:4px}
  .snap-card{flex:none;width:150px;height:120px;border-radius:12px;border:1px solid #31302b;background:#1b1b18;scroll-snap-align:start;padding:10px;font-size:10px;color:#a6a39a}
  .snap-card b{display:block;color:#d7ff3f;font-size:11px;margin-bottom:4px}
  .marquee{overflow:hidden;margin-top:12px;border-top:1px solid #2b2a26;border-bottom:1px solid #2b2a26;background:#0f0f0e}
  .marquee-track{display:flex;gap:20px;width:max-content;padding:9px 0;animation:marquee 14s linear infinite;font-size:10px;letter-spacing:.06em;color:#b9b6ac;font-family:ui-monospace,Consolas,monospace}
  .marquee:hover .track,.marquee:hover .marquee-track{animation-play-state:paused}
  /* 速查 */
  .names-toolbar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;margin-bottom:12px}
  .names-search{height:30px;min-width:200px;flex:1;max-width:300px;padding:0 10px;border:1px solid #34332e;border-radius:8px;background:#111;color:#f2f0ea;font:inherit;font-size:11.5px;outline:none}
  .names-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:9px}
  .name-card{padding:11px;border:1px solid #2d2c28;border-radius:10px;background:#1c1c19;display:flex;flex-direction:column;gap:5px}
  .name-card header{display:flex;justify-content:space-between;align-items:flex-start;gap:6px}
  .name-card b{font-size:12px;display:block}
  .name-card em{font-style:normal;font-size:9.5px;color:#8d8b82;display:block}
  .name-card p{margin:0;font-size:10.5px;color:#a6a39a;line-height:1.55}
  .name-card code{font-size:9.5px;color:#8d8b82;font-family:ui-monospace,Consolas,monospace;word-break:break-word}
  .name-card button{flex:none;padding:3px 7px;border-radius:7px;border:1px solid #3a3935;background:#232320;color:#c9c6bc;font:inherit;font-size:9.5px;cursor:pointer}
  .name-card button:hover{border-color:#d7ff3f;color:#d7ff3f}
  .foot{margin:0;font-size:10px;color:#7d7a71;line-height:1.6}
  @keyframes lineUp{to{transform:translateY(0)}}
  @keyframes basicIn{to{opacity:1;transform:none}}
  @keyframes blurIn{to{opacity:1;filter:blur(0);transform:rotate(-9deg)}}
  @keyframes shimmer{from{background-position:120% 0}to{background-position:-120% 0}}
  @keyframes marquee{from{transform:translateX(0)}to{transform:translateX(-50%)}}
  @media (max-width:820px){
    .hero{grid-template-columns:1fr;padding:20px}
    .hero-right{min-height:190px}
    .scroll-layout{grid-template-columns:1fr}
    .scroll-nav{flex-direction:row;max-height:none;overflow-x:auto}
    .scroll-nav button{flex:none;white-space:nowrap}
    .reveal-grid{grid-template-columns:1fr}
    .hero-extra{grid-template-columns:1fr}
  }
  @media (prefers-reduced-motion:reduce){
    .viewport{scroll-behavior:auto}
    .line-inner,.hero-copy,.hero-actions,.hero-stats,.kbd{animation:none!important;transform:none!important;opacity:1!important;filter:none!important}
    .hero-bg{clip-path:none;opacity:1}
    .reveal-card{opacity:1;transform:none;transition:none}
    .marquee-track{animation:none}
  }
</style>
</head>
<body>
<div class="app">
  <header class="top">
    <div>
      <div class="kicker">MOTION ATLAS · 02 · HERO &amp; SCROLL</div>
      <h1>这期的 <em>21 个</em> 网页动效</h1>
      <p class="sub">看完能叫出网页首屏和滚动时的 21 个动效名字，跟 AI 说一句就能做出来</p>
    </div>
    <div class="chips">
      <span class="chip">6 组分类</span>
      <span class="chip">21 个中英文名字</span>
      <span class="chip">含可滚动演示</span>
    </div>
  </header>

  <nav class="tabs" id="tabs">
    <button type="button" class="tab on" data-panel="heroPanel">首屏入场演示</button>
    <button type="button" class="tab" data-panel="scrollPanel">滚动演示</button>
    <button type="button" class="tab" data-panel="namesPanel">21 个名字速查</button>
  </nav>

  <section class="panel on" id="heroPanel">
    <div class="head-row">
      <div>
        <h2 class="ptitle">首屏入场：10 个动效同时发生</h2>
        <p class="psub">按行显现 / 交错出现 / 模糊显现 / 揭示 / 流光文字 / 文字变形 / 乱码解码 / 按字符显现 / 打字机 / 基础款</p>
      </div>
      <button type="button" class="btn primary" id="heroReplay">重播首屏</button>
    </div>
    <div class="browser" id="heroStage">
      <div class="browser-bar"><span class="dots"><i></i><i></i><i></i></span><span class="url">cobalt75.com</span></div>
      <div class="hero">
        <div class="hero-bg"></div>
        <div class="hero-left">
          <div class="nav"><b>COBALT 75</b><span><i>键盘</i><i>键帽</i><i>配件</i><i>购物袋</i></span></div>
          <span class="badge"><b>限量首发</b> 七十五配列 · 机械键盘</span>
          <h2 class="hero-title"><span class="line-mask"><span class="line-inner">少一点，</span></span><span class="line-mask"><span class="line-inner">刚刚好。</span></span></h2>
          <p class="hero-copy">81 键 75% 配列，CNC 铝合金机身。去掉用不上的，留下每天都在敲的。</p>
          <div class="hero-actions"><button type="button" class="cta">立即选购 ¥899</button><button type="button" class="cta ghost">查看参数 →</button></div>
          <div class="hero-stats"><div><b>81</b>键</div><div><b>3.6</b>mm 键程</div><div><b>90</b>天续航</div><div><b>3</b>模连接</div></div>
        </div>
        <div class="hero-right">
          <span class="shimmer-text" id="scrambleText">COBALT 75</span>
          <div class="kbd" aria-hidden="true">
            <i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i>
            <i></i><i></i><i></i><i class="blue"></i><i></i><i></i><i></i><i></i><i></i><i></i>
            <i></i><i></i><i></i><i class="blue"></i><i class="wide"></i><i></i><i></i><i></i><i></i><i class="blue"></i>
            <i class="wide"></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i class="wide"></i>
          </div>
        </div>
      </div>
      <div class="fx-strip">
        <span class="fx"><b>01</b>基础款 Fade·Slide·Scale</span>
        <span class="fx"><b>02</b>按行显现 Line reveal</span>
        <span class="fx"><b>03</b>交错出现 Stagger</span>
        <span class="fx"><b>04</b>模糊显现 Blur reveal</span>
        <span class="fx"><b>05</b>揭示 Reveal</span>
        <span class="fx"><b>06</b>流光文字 Text shimmer</span>
        <span class="fx" id="morphChip"><b>07</b>文字变形：<span id="morphText">为代码而生</span></span>
        <span class="fx"><b>08</b>乱码解码 Scramble</span>
        <span class="fx"><b>09</b>按字符显现：<span id="charText">敲得舒服</span></span>
        <span class="fx"><b>10</b>打字机：<span id="typedText">Hello, Cobalt 75.</span></span>
      </div>
    </div>
    <div class="hero-extra">
      <div class="card"><b>缓动 Easing / 弹簧 Spring</b>主体用 <code>cubic-bezier(.16,1,.3,1)</code> 收尾；按钮与购买动作用轻微过冲，让手感更自然。</div>
      <div class="card"><b>一眼看懂的顺序</b>先揭示背景 → 标题按行显现 → 图片模糊显现 → 文案与按钮交错出现 → 文字细节最后收尾。</div>
      <div class="card"><b>别忘了降级</b><code>prefers-reduced-motion: reduce</code> 时直接显示终态，保留层级与可读性。</div>
    </div>
  </section>

  <section class="panel" id="scrollPanel">
    <div class="head-row">
      <div>
        <h2 class="ptitle">滚动演示：11 个滚动动效</h2>
        <p class="psub">在右边窗口里上下滚动；也可以点左侧的名字跳到对应片段</p>
      </div>
      <button type="button" class="btn" id="scrollReset">回到顶部</button>
    </div>
    <div class="scroll-layout">
      <div class="scroll-nav" id="scrollNav">
        <button type="button" data-target="secHero"><b>01</b>平滑滚动 / 滚动触发 / 视差</button>
        <button type="button" data-target="secStory"><b>02</b>固定式滚动叙事</button>
        <button type="button" data-target="secZoom"><b>03</b>滚动缩放</button>
        <button type="button" data-target="secSeq"><b>04</b>图片序列</button>
        <button type="button" data-target="secHoriz"><b>05</b>横向滚动</button>
        <button type="button" data-target="secSnap"><b>06</b>滚动吸附</button>
        <button type="button" data-target="secMarquee"><b>07</b>跑马灯</button>
      </div>
      <div class="viewport-wrap">
        <div class="v-bar"><span>COBALT 75 · 滚动舞台</span><span id="scrollPct">scroll 0%</span></div>
        <div class="viewport" id="viewport">
          <section class="v-sec" id="secHero" style="min-height:380px">
            <div class="parallax" id="parallaxBg"></div>
            <div class="v-kicker">01 · SMOOTH SCROLL / SCROLL-TRIGGERED / PARALLAX</div>
            <h3 class="v-title">往下滚，<em>细节开始出现</em></h3>
            <p class="v-copy">首屏元素进入视口时触发入场；背景网格以更慢的速度移动形成视差；点按钮体验平滑滚动。</p>
            <div class="jump-row">
              <button type="button" class="btn" data-jump="secStory">平滑滚动到下一段 ↓</button>
              <button type="button" class="btn" data-jump="secHoriz">跳到横向滚动</button>
            </div>
            <div class="reveal-grid">
              <div class="reveal-card"><b>滚动触发</b><span>进入视口 30% 才播放，元素依次错峰出现。</span></div>
              <div class="reveal-card"><b>滚动联动</b><span>滚动进度实时驱动缩放、位移与步骤切换。</span></div>
              <div class="reveal-card"><b>视差</b><span>背景层比前景慢，让页面有纵深。</span></div>
            </div>
          </section>
          <section class="track" id="secStory">
            <div class="sticky">
              <div class="bgmove"></div>
              <div class="v-kicker">02 · STICKY SCROLLYTELLING</div>
              <h3 class="v-title">固定式滚动叙事</h3>
              <p class="v-copy">外层给 720px 滚动长度，内层 sticky 固定舞台；滚动进度映射成 3 个步骤。</p>
              <div class="story-steps"><div class="story-step on" data-step="0">01 少一点</div><div class="story-step" data-step="1">02 刚刚好</div><div class="story-step" data-step="2">03 敲得舒服</div></div>
              <div class="story-visual" id="storyVisual">STEP 01 · 去掉用不上的</div>
            </div>
          </section>
          <section class="track" id="secZoom">
            <div class="sticky">
              <div class="v-kicker">03 · SCROLL ZOOM</div>
              <h3 class="v-title">滚动缩放</h3>
              <p class="v-copy">滚动进度 0 → 1，图片从 1 倍放大到 1.5 倍，像镜头推进到细节。</p>
              <div class="zoom-inner" id="zoomInner">COBALT 75</div>
            </div>
          </section>
          <section class="track" id="secSeq">
            <div class="sticky">
              <div class="v-kicker">04 · IMAGE SEQUENCE</div>
              <h3 class="v-title">图片序列</h3>
              <p class="v-copy">滚动进度映射到帧序号，逐帧绘制形成「滚动播放视频」的效果。</p>
              <canvas class="seq-canvas" id="seqCanvas" width="260" height="150"></canvas>
            </div>
          </section>
          <section class="track" id="secHoriz">
            <div class="horiz-sticky">
              <div class="horiz-track" id="horizTrack">
                <div class="h-card"><b>01</b><span>横向滚动：纵向滚动进度被映射成轨道的 translateX。</span></div>
                <div class="h-card"><b>02</b><span>外层 sticky 固定视口，内层轨道宽度超出时横向移动。</span></div>
                <div class="h-card"><b>03</b><span>轨道里的卡片按顺序展示，滚动结束刚好露出最后一张。</span></div>
                <div class="h-card"><b>04</b><span>和滚动缩放、图片序列共用同一套进度计算方式。</span></div>
                <div class="h-card"><b>05</b><span>移动端可降级成普通横向滑动 + scroll-snap。</span></div>
              </div>
            </div>
          </section>
          <section class="v-sec" id="secSnap">
            <div class="v-kicker">05 · SCROLL SNAP</div>
            <h3 class="v-title">滚动吸附</h3>
            <p class="v-copy">横向滑动卡片，松手后自动吸附到最近的卡片；也可以用下面的按钮切换。</p>
            <div class="snap-row" id="snapRow">
              <div class="snap-card"><b>整机</b>俯视视角，看看 75% 配列。</div>
              <div class="snap-card"><b>旋钮</b>右上角金属旋钮，旋转调节音量。</div>
              <div class="snap-card"><b>侧面</b>6.5° 倾角，长时间敲不累。</div>
              <div class="snap-card"><b>键帽</b>PBT 热升华，磨砂手感。</div>
            </div>
            <div class="jump-row"><button type="button" class="btn" id="snapPrev">← 上一张</button><button type="button" class="btn" id="snapNext">下一张 →</button></div>
          </section>
          <section class="v-sec" id="secMarquee">
            <div class="v-kicker">06 · MARQUEE</div>
            <h3 class="v-title">跑马灯</h3>
            <p class="v-copy">内容复制两份、线性平移到 -50%，就能无缝循环；悬停可暂停。</p>
            <div class="marquee"><div class="marquee-track"><span>lowprofile ★★★★★</span><span>KEYLINE ★★★★★</span><span>卓哲志 ★★★★★</span><span>Thock Review ★★★★★</span><span>lowprofile ★★★★★</span><span>KEYLINE ★★★★★</span><span>卓哲志 ★★★★★</span><span>Thock Review ★★★★★</span></div></div>
          </section>
        </div>
      </div>
    </div>
  </section>

  <section class="panel" id="namesPanel">
    <div class="names-toolbar">
      <div><h2 class="ptitle">21 个名字速查</h2><p class="psub">点「复制说法」把提示语发给 AI；数据与条目「动效词典」积木同源</p></div>
      <input class="names-search" id="namesSearch" type="search" placeholder="搜索中文名 / 英文 / 描述…" />
    </div>
    <div class="names-grid" id="namesGrid"></div>
  </section>

  <p class="foot">内容依据泊舟的AI思考《零基础AI编程必修课》第 9 集（2026-11-17）整理；参数为常见起点，按页面节奏调整，并为 prefers-reduced-motion 做降级。</p>
</div>
<script>
  var ITEMS = ${JSON.stringify(items)};
  var tabs = document.getElementById('tabs');
  tabs.addEventListener('click', function (e) {
    var btn = e.target.closest('.tab');
    if (!btn) return;
    var id = btn.getAttribute('data-panel');
    Array.prototype.forEach.call(tabs.querySelectorAll('.tab'), function (x) { x.classList.toggle('on', x === btn); });
    Array.prototype.forEach.call(document.querySelectorAll('.panel'), function (p) { p.classList.toggle('on', p.id === id); });
    if (id === 'heroPanel') playHero();
  });

  // ── 首屏舞台 ──
  var heroStage = document.getElementById('heroStage');
  var scrambleText = document.getElementById('scrambleText');
  var morphText = document.getElementById('morphText');
  var charText = document.getElementById('charText');
  var typedText = document.getElementById('typedText');
  var scrambleTimer = null;
  var typeTimer = null;
  var morphTimer = null;
  var charTimer = null;
  var scrambleRun = 0;
  function scramble(target) {
    if (scrambleTimer) clearInterval(scrambleTimer);
    var chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#%&*';
    var frame = 0;
    var total = 26;
    scrambleTimer = setInterval(function () {
      frame += 1;
      var out = '';
      for (var i = 0; i < target.length; i++) {
        if (target[i] === ' ') { out += ' '; continue; }
        if (i < Math.floor(frame / 2.2)) out += target[i];
        else out += chars[Math.floor(Math.random() * chars.length)];
      }
      scrambleText.textContent = out;
      if (frame >= total) { clearInterval(scrambleTimer); scrambleText.textContent = target; }
    }, 28);
  }
  function typewrite(target) {
    if (typeTimer) clearInterval(typeTimer);
    typedText.textContent = '';
    var i = 0;
    typeTimer = setInterval(function () {
      i += 1;
      typedText.textContent = target.slice(0, i) + (i < target.length ? '▌' : '');
      if (i >= target.length) clearInterval(typeTimer);
    }, 62);
  }
  function charReveal(target) {
    if (charTimer) clearInterval(charTimer);
    charText.textContent = '';
    var chars = target.split('');
    var i = 0;
    var charTimer = setInterval(function () {
      var span = document.createElement('span');
      span.textContent = chars[i];
      span.style.cssText = 'display:inline-block;opacity:0;transform:translateY(40%);animation:basicIn 360ms cubic-bezier(.16,1,.3,1) forwards';
      charText.appendChild(span);
      i += 1;
      if (i >= chars.length) clearInterval(charTimer);
    }, 38);
  }
  var morphWords = ['为代码而生', '为手感而生', '为桌面而生'];
  var morphIdx = 0;
  function startMorph() {
    if (morphTimer) clearInterval(morphTimer);
    morphIdx = 0;
    morphText.textContent = morphWords[0];
    morphTimer = setInterval(function () {
      morphIdx = (morphIdx + 1) % morphWords.length;
      morphText.textContent = morphWords[morphIdx];
    }, 1600);
  }
  var heroPlayTimer = null;
  function playHero() {
    heroStage.classList.remove('play');
    if (heroPlayTimer) clearTimeout(heroPlayTimer);
    // 强制 reflow 以重启动画
    void heroStage.offsetWidth;
    heroPlayTimer = setTimeout(function () {
      heroStage.classList.add('play');
      scramble('COBALT 75');
      typewrite('Hello, Cobalt 75.');
      charReveal('敲得舒服');
      startMorph();
    }, 30);
  }
  document.getElementById('heroReplay').addEventListener('click', playHero);

  // ── 滚动舞台 ──
  var viewport = document.getElementById('viewport');
  var parallaxBg = document.getElementById('parallaxBg');
  var storySteps = Array.prototype.slice.call(document.querySelectorAll('.story-step'));
  var storyVisual = document.getElementById('storyVisual');
  var zoomInner = document.getElementById('zoomInner');
  var horizTrack = document.getElementById('horizTrack');
  var seqCanvas = document.getElementById('seqCanvas');
  var seqCtx = seqCanvas.getContext('2d');
  var scrollPct = document.getElementById('scrollPct');

  function clamp01(n) { return Math.max(0, Math.min(1, n)); }
  function sectionProgress(el) {
    var vr = viewport.getBoundingClientRect();
    var er = el.getBoundingClientRect();
    var total = el.offsetHeight - viewport.clientHeight;
    if (total <= 0) return 0;
    return clamp01(-(er.top - vr.top) / total);
  }
  function drawSequence(frame, total) {
    var w = seqCanvas.width, h = seqCanvas.height;
    seqCtx.clearRect(0, 0, w, h);
    seqCtx.fillStyle = '#141412';
    seqCtx.fillRect(0, 0, w, h);
    var p = frame / total;
    seqCtx.save();
    seqCtx.translate(w / 2, h / 2);
    seqCtx.rotate(-0.18 + p * 0.36);
    seqCtx.scale(0.85 + p * 0.25, 0.85 + p * 0.25);
    seqCtx.fillStyle = '#d9cab6';
    seqCtx.fillRect(-92, -44, 184, 88);
    seqCtx.fillStyle = '#fbf8f2';
    for (var r = 0; r < 4; r++) {
      for (var c = 0; c < 10; c++) {
        if (c === 6 && r === 1) seqCtx.fillStyle = '#d7ff3f';
        else if (c === 6 && r === 2) seqCtx.fillStyle = '#3a5bff';
        else if (c === 7 && r === 2) seqCtx.fillStyle = '#d7ff3f';
        else seqCtx.fillStyle = '#fbf8f2';
        seqCtx.fillRect(-86 + c * 17, -36 + r * 17, 13, 12);
      }
    }
    seqCtx.restore();
    seqCtx.fillStyle = '#8d8b82';
    seqCtx.font = '10px ui-monospace, Consolas, monospace';
    seqCtx.fillText('FRAME ' + String(frame).padStart(2, '0') + ' / ' + total, 10, h - 10);
  }
  function updateScrollStage() {
    var st = viewport.scrollTop;
    var max = Math.max(1, viewport.scrollHeight - viewport.clientHeight);
    scrollPct.textContent = 'scroll ' + Math.round((st / max) * 100) + '%';
    parallaxBg.style.transform = 'translateY(' + st * 0.16 + 'px)';
    // 滚动叙事
    var p1 = sectionProgress(document.getElementById('secStory'));
    var step = Math.min(2, Math.floor(p1 * 3));
    storySteps.forEach(function (el, i) { el.classList.toggle('on', i === step); });
    var labels = ['STEP 01 · 去掉用不上的', 'STEP 02 · 留下每天都在敲的', 'STEP 03 · 3.6mm 键程，敲得舒服'];
    storyVisual.textContent = labels[step];
    // 滚动缩放
    var p2 = sectionProgress(document.getElementById('secZoom'));
    zoomInner.style.transform = 'scale(' + (1 + p2 * 0.5).toFixed(3) + ')';
    // 图片序列
    var p3 = sectionProgress(document.getElementById('secSeq'));
    var frame = Math.min(60, Math.max(1, Math.round(p3 * 59) + 1));
    drawSequence(frame, 60);
    // 横向滚动
    var p4 = sectionProgress(document.getElementById('secHoriz'));
    var overflow = Math.max(0, horizTrack.scrollWidth - viewport.clientWidth);
    horizTrack.style.transform = 'translateX(' + (-p4 * overflow).toFixed(1) + 'px)';
  }
  viewport.addEventListener('scroll', function () { requestAnimationFrame(updateScrollStage); });
  document.getElementById('scrollNav').addEventListener('click', function (e) {
    var btn = e.target.closest('button[data-target]');
    if (!btn) return;
    var el = document.getElementById(btn.getAttribute('data-target'));
    if (!el) return;
    var top = el.offsetTop;
    viewport.scrollTo({ top: top, behavior: 'smooth' });
  });
  viewport.addEventListener('click', function (e) {
    var btn = e.target.closest('button[data-jump]');
    if (!btn) return;
    var el = document.getElementById(btn.getAttribute('data-jump'));
    if (el) viewport.scrollTo({ top: el.offsetTop, behavior: 'smooth' });
  });
  // 视口内滚动触发
  var io = new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) {
      if (entry.isIntersecting) entry.target.classList.add('in');
    });
  }, { root: viewport, threshold: 0.25 });
  document.querySelectorAll('.reveal-card').forEach(function (el) { io.observe(el); });
  // 吸附按钮
  var snapRow = document.getElementById('snapRow');
  document.getElementById('snapPrev').addEventListener('click', function () {
    snapRow.scrollBy({ left: -170, behavior: 'smooth' });
  });
  document.getElementById('snapNext').addEventListener('click', function () {
    snapRow.scrollBy({ left: 170, behavior: 'smooth' });
  });
  document.getElementById('scrollReset').addEventListener('click', function () {
    viewport.scrollTo({ top: 0, behavior: 'smooth' });
  });

  // ── 速查列表 ──
  var namesGrid = document.getElementById('namesGrid');
  var namesSearch = document.getElementById('namesSearch');
  function renderNames() {
    var q = namesSearch.value.trim().toLowerCase();
    namesGrid.innerHTML = '';
    ITEMS.filter(function (it) {
      if (!q) return true;
      return [it.name, it.en, it.desc, it.say, it.params, it.keywords].join(' ').toLowerCase().indexOf(q) >= 0;
    }).forEach(function (it) {
      var card = document.createElement('article');
      card.className = 'name-card';
      var head = document.createElement('header');
      var box = document.createElement('div');
      var b = document.createElement('b'); b.textContent = it.name;
      var em = document.createElement('em'); em.textContent = it.en + ' · ' + it.group;
      box.appendChild(b); box.appendChild(em);
      var btn = document.createElement('button'); btn.type = 'button'; btn.textContent = '复制说法';
      btn.addEventListener('click', function () {
        var text = it.say || it.name;
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).catch(function () {});
        btn.textContent = '已复制';
        setTimeout(function () { btn.textContent = '复制说法'; }, 1200);
      });
      head.appendChild(box); head.appendChild(btn);
      var p = document.createElement('p'); p.textContent = it.desc;
      var code = document.createElement('code'); code.textContent = it.params + ' · ' + it.keywords;
      card.appendChild(head); card.appendChild(p); card.appendChild(code);
      namesGrid.appendChild(card);
    });
  }
  namesSearch.addEventListener('input', renderNames);
  renderNames();
  // 初始化
  playHero();
  updateScrollStage();
</script>
</body>
</html>`;
}

/** 自包含 HTML 封面 */
const COVER_HTML = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><style>
html,body{margin:0;height:100%;overflow:hidden;background:#101010;font-family:"PingFang SC","Microsoft YaHei",system-ui,sans-serif;color:#f2f0ea}
.bg{position:fixed;inset:0;background-image:linear-gradient(rgba(255,255,255,.045) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.045) 1px,transparent 1px);background-size:5vmin 5vmin;mask-image:radial-gradient(circle at 50% 45%,#000 30%,transparent 80%)}
.wrap{position:relative;height:100%;display:grid;place-items:center;padding:5%}
.card{width:min(92%,640px);height:min(84%,470px);border-radius:26px;border:1px solid #2e2d29;background:linear-gradient(150deg,#1b1b18,#0c0c0b);box-shadow:0 30px 70px -30px rgba(0,0,0,.9);padding:5.8% 6.4%;display:flex;flex-direction:column;justify-content:center;gap:2vmin;position:relative;overflow:hidden}
.card::before{content:"21";position:absolute;right:3vmin;top:-2vmin;font-size:18vmin;font-weight:900;letter-spacing:-.08em;color:rgba(215,255,63,.08)}
.kicker{font-family:ui-monospace,Consolas,monospace;font-size:1.45vmin;letter-spacing:.14em;color:#8d8b82;font-weight:700}
h1{margin:0;font-size:6.2vmin;line-height:1.05;letter-spacing:-.04em}
h1 em{font-style:normal;color:#ff7a1a}
.sub{margin:0;font-size:1.95vmin;line-height:1.5;color:#b3b0a6}
.groups{display:flex;flex-wrap:wrap;gap:1vmin;margin-top:.6vmin}
.groups span{font-size:1.35vmin;padding:.5vmin 1vmin;border:1px solid #35342f;border-radius:999px;background:#1c1c19;color:#c9c6bc}
.groups b{color:#d7ff3f;font-weight:600;margin-right:.4vmin}
.ticker{margin-top:1vmin;overflow:hidden;border-top:1px solid #2c2b27;border-bottom:1px solid #2c2b27;padding:.8vmin 0;font-family:ui-monospace,Consolas,monospace;font-size:1.3vmin;color:#a6a39a;white-space:nowrap}
.ticker span{display:inline-block;padding-left:3vmin;animation:run 12s linear infinite}
.foot{display:flex;justify-content:space-between;font-family:ui-monospace,Consolas,monospace;font-size:1.25vmin;color:#7d7a71}
@keyframes run{from{transform:translateX(0)}to{transform:translateX(-50%)}}
@media (prefers-reduced-motion:reduce){.ticker span{animation:none}}
</style></head><body><div class="bg"></div><div class="wrap"><div class="card"><div class="kicker">MOTION ATLAS · 02 · HERO &amp; SCROLL</div><h1>这期的 <em>21 个</em><br>网页动效名字</h1><p class="sub">看完能叫出网页首屏和滚动时的 21 个动效名字，跟 AI 说一句就能做出来。</p><div class="groups"><span><b>01</b>手感</span><span><b>02</b>首屏入场</span><span><b>03</b>首屏文字</span><span><b>04</b>开始滚动</span><span><b>05</b>做工</span><span><b>06</b>横向与浏览</span></div><div class="ticker"><span>缓动 · 弹簧 · 按行显现 · 交错出现 · 模糊显现 · 揭示 · 流光文字 · 按字符显现 · 乱码解码 · 文字变形 · 打字机 · 平滑滚动 · 视差 · 滚动叙事 · 滚动缩放 · 图片序列 · 横向滚动 · 滚动吸附 · 跑马灯 · 缓动 · 弹簧 · 按行显现 · 交错出现 · 模糊显现 · 揭示 · 流光文字 · 按字符显现 · 乱码解码 · 文字变形 · 打字机 · 平滑滚动 · 视差 · 滚动叙事 · 滚动缩放 · 图片序列 · 横向滚动 · 滚动吸附 · 跑马灯</span></div><div class="foot"><span>21 NAMES · 6 GROUPS</span><span>泊舟的AI思考 · 第 9 集</span></div></div></div></body></html>`;

export { SCREENSHOTS, SHOTS, GLOSSARY_ITEMS, readShot, buildHtmlDemo, COVER_HTML };

/**
 * 「加载那 3 秒」条目的截图资源、自包含 HTML 交互预览与封面
 *
 * 截图位于 `scripts/vault/assets/motion-atlas/loading-*.jpg`（视频关键帧，已合成 1200×900 横版）。
 * `buildHtmlDemo()` 生成零外链的单文件演示：切换 3 个加载动效，实时播放骨架屏扫光、
 * 非匀速真实进度条与模糊到清晰；`COVER_HTML` 为匹配的自包含封面。
 *
 * 来源视频：https://www.douyin.com/jingxuan?modal_id=7704635591618514227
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
    file: 'loading-intro.jpg',
    uploadName: 'loading-motion-intro.jpg',
    name: '开场：一个转圈',
    detail: 'AI 做的页面一加载，基本就是中间一个圈在转；这期给出 3 个能直接跟 AI 说的名字。'
  },
  {
    file: 'loading-skeleton.jpg',
    uploadName: 'loading-shimmer-skeleton.jpg',
    name: '01 扫光骨架屏',
    detail: '先按真实内容的样子画骨架占位，再让一道高光从左往右扫过；加载完成后骨架换成真内容。'
  },
  {
    file: 'loading-progress.jpg',
    uploadName: 'loading-smooth-progress.jpg',
    name: '02 平滑进度条',
    detail: '上传 / 发布时进度条只跟随真实进度，每次变化用过渡平滑补到新位置，不编匀速假进度。'
  },
  {
    file: 'loading-blur.jpg',
    uploadName: 'loading-blur-to-clear.jpg',
    name: '03 模糊到清晰',
    detail: '元素从模糊加透明开始，模糊程度和透明度一起回到正常；示例起始模糊 14px，时长 700ms。'
  }
];

/**
 * 读取截图文件（返回 Buffer）
 * @param {{file: string}} shot 截图项
 * @returns {Buffer} 图片二进制
 */
function readShot(shot) {
  return fs.readFileSync(path.join(ASSET_DIR, shot.file));
}

const SHOTS = SCREENSHOTS.map(shot => ({
  ...shot,
  buffer: readShot(shot)
}));

/**
 * 构建自包含 HTML 交互预览
 * @returns {string} HTML 文本
 */
function buildHtmlDemo() {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>加载那 3 秒 · 3 个加载动效名字</title>
<style>
  *{box-sizing:border-box}
  html,body{margin:0;background:#f2f1ec;color:#101216;font-family:"PingFang SC","Microsoft YaHei",system-ui,sans-serif}
  body{padding:14px;line-height:1.55}
  .app{max-width:1080px;margin:0 auto;display:flex;flex-direction:column;gap:12px}
  header.top{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:10px;padding:14px 16px;border:1px solid #dedbd2;border-radius:16px;background:#faf9f5}
  .kicker{font-size:10px;letter-spacing:.14em;color:#8a867c;font-weight:700}
  h1{margin:4px 0 2px;font-size:clamp(22px,3.4vw,32px);line-height:1.1;letter-spacing:-.02em}
  h1 em{font-style:normal;color:#ff5a1f}
  .sub{margin:0;font-size:12px;color:#6f6b62}
  .chips{display:flex;flex-wrap:wrap;gap:6px}
  .chip{font-size:10.5px;padding:4px 9px;border-radius:999px;border:1px solid #d8d4ca;background:#fff;color:#4a463f;white-space:nowrap}
  .tabs{display:flex;flex-wrap:wrap;gap:6px}
  .tab{display:flex;align-items:center;gap:6px;padding:8px 12px;border-radius:10px;border:1px solid #d8d4ca;background:#faf9f5;color:#4a463f;font:inherit;font-size:12px;cursor:pointer}
  .tab b{font-size:10px;font-weight:700;font-variant-numeric:tabular-nums}
  .tab:hover{background:#fff}
  .tab.on{background:#101216;border-color:#101216;color:#fff;font-weight:650}
  .panel{display:none;grid-template-columns:minmax(0,.92fr) minmax(0,1.08fr);gap:16px;padding:18px;border:1px solid #dedbd2;border-radius:16px;background:#faf9f5}
  .panel.on{display:grid}
  .num{font-size:52px;line-height:1;font-weight:800;letter-spacing:-.04em;margin:0 0 2px}
  .p1 .num{color:#ff5a1f}.p2 .num{color:#7ac400}.p3 .num{color:#4f6bff}
  .ptitle{margin:0;font-size:clamp(20px,2.6vw,26px);letter-spacing:-.02em}
  .pen{margin:4px 0 10px;font-family:ui-monospace,Consolas,monospace;font-size:10.5px;letter-spacing:.08em;color:#8a867c}
  .pdesc{margin:0 0 10px;font-size:12.5px;color:#4a463f;line-height:1.75}
  .params{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px}
  .param{font-size:10.5px;padding:3px 8px;border-radius:999px;background:#eeebe3;color:#4a463f;font-variant-numeric:tabular-nums}
  .say{padding:10px 11px;border-radius:10px;background:#101216;color:#f8f7f3;font-size:11.5px;line-height:1.65;position:relative}
  .say .lbl{display:block;margin-bottom:4px;color:#ffb08f;font-size:10px;font-weight:700;letter-spacing:.04em}
  .p2 .say .lbl{color:#c8f56b}.p3 .say .lbl{color:#9fb0ff}
  .say .copy{margin-top:8px;padding:4px 9px;border-radius:999px;border:1px solid rgba(255,255,255,.24);background:rgba(255,255,255,.1);color:#fff;font:inherit;font-size:10.5px;cursor:pointer}
  .say .copy:hover{background:rgba(255,255,255,.18)}
  .stage{display:grid;place-items:center}
  .phone{width:min(100%,300px);border-radius:32px;border:1px solid #e0ddd4;background:#fff;box-shadow:0 22px 50px -28px rgba(20,18,12,.35);padding:14px;display:flex;flex-direction:column;gap:10px;min-height:390px}
  .phone-bar{display:flex;align-items:center;justify-content:space-between;font-size:10px;color:#3a3740;font-weight:600}
  .phone-title{margin:0;font-size:18px;letter-spacing:-.02em}
  .phone-tabs{display:flex;gap:10px;font-size:11px;color:#9a968c}
  .phone-tabs b{color:#101216}
  /* 01 skeleton */
  .feed-card{display:flex;flex-direction:column;gap:7px}
  .feed-head{display:flex;align-items:center;gap:7px}
  .avatar{width:24px;height:24px;border-radius:50%;background:linear-gradient(135deg,#f2a27a,#d96b4a);flex:none}
  .s-line{height:8px;border-radius:4px;background:#e8e5dd}
  .s-image{height:132px;border-radius:12px;background:#e8e5dd}
  .s-img-mini{height:76px;border-radius:12px;background:#e8e5dd}
  .skeleton-wrap{display:flex;flex-direction:column;gap:9px}
  .shimmer{background:linear-gradient(100deg,#e8e5dd 20%,#f7f5ef 36%,#e8e5dd 52%);background-size:260% 100%;animation:shimmer 1.5s linear infinite}
  .loading-only{display:none;flex-direction:column;gap:9px}
  .is-loading .loading-only{display:flex}
  .is-loading .real-only{display:none}
  .real-photo{height:132px;border-radius:12px;background:linear-gradient(180deg,#f6c78f 0%,#fde2b8 42%,#5fb7c9 43%,#2f8fa8 100%);position:relative;overflow:hidden}
  .real-photo::after{content:"";position:absolute;left:0;right:0;bottom:0;height:38%;background:linear-gradient(180deg,transparent,rgba(244,231,205,.85))}
  .real-coffee{height:76px;border-radius:12px;background:radial-gradient(circle at 35% 45%,#fff1dc 0 18%,#c98b50 19% 28%,#7a4c2b 29% 46%,#3a2a22 47%)}
  .real-text{margin:0;font-size:11.5px;color:#4a463f;line-height:1.6}
  .meta-line{display:flex;gap:10px;font-size:10px;color:#9a968c}
  .btn-row{display:flex;flex-wrap:wrap;gap:8px;margin-top:4px;justify-content:center}
  .btn{padding:8px 14px;border-radius:999px;border:1px solid #101216;background:#101216;color:#fff;font:inherit;font-size:11.5px;font-weight:600;cursor:pointer}
  .btn:hover{opacity:.86}
  .btn.ghost{background:#fff;color:#101216;border-color:#d3cfc5}
  /* 02 progress */
  .publish-card{display:flex;flex-direction:column;gap:9px}
  .thumbs{display:flex;gap:6px}
  .thumb{width:22%;aspect-ratio:1;border-radius:10px}
  .thumb.a{background:linear-gradient(180deg,#f6c78f,#fde2b8 45%,#5fb7c9 46%,#2f8fa8)}
  .thumb.b{background:radial-gradient(circle at 35% 45%,#fff1dc 0 18%,#c98b50 19% 28%,#7a4c2b 29% 46%,#3a2a22 47%)}
  .thumb.c{background:linear-gradient(180deg,#9fd3e6,#3b8fa6 55%,#2d6b7c)}
  .upload-box{padding:10px;border:1px solid #e8e5dd;border-radius:12px;display:flex;flex-direction:column;gap:7px;background:#fdfcf9}
  .upload-head{display:flex;justify-content:space-between;font-size:11.5px;font-weight:650}
  .bar-track{height:8px;border-radius:999px;background:#eeeae1;overflow:hidden}
  .bar-fill{width:0%;height:100%;border-radius:999px;background:linear-gradient(90deg,#b7f000,#7ac400);transition:width 600ms cubic-bezier(.16,1,.3,1)}
  .upload-note{font-size:10px;color:#9a968c;min-height:15px}
  .publish-btn{height:38px;border-radius:999px;border:0;background:#9be000;color:#101216;font:inherit;font-size:12px;font-weight:700;cursor:pointer}
  .publish-btn.done{background:#101216;color:#fff}
  /* 03 blur */
  .album{display:flex;flex-direction:column;gap:9px}
  .album-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px}
  .photo{height:86px;border-radius:12px;border:0;padding:0;cursor:pointer;overflow:hidden;position:relative;opacity:1;filter:blur(0);transform:scale(1);transition:filter 700ms cubic-bezier(.16,1,.3,1),opacity 700ms cubic-bezier(.16,1,.3,1),transform 700ms cubic-bezier(.16,1,.3,1)}
  .photo.big{grid-column:1/-1;height:132px}
  .photo.a{background:linear-gradient(180deg,#f6c78f,#fde2b8 45%,#5fb7c9 46%,#2f8fa8)}
  .photo.b{background:linear-gradient(180deg,#9fd3e6,#3b8fa6 55%,#2d6b7c)}
  .photo.c{background:radial-gradient(circle at 35% 45%,#fff1dc 0 18%,#c98b50 19% 28%,#7a4c2b 29% 46%,#3a2a22 47%)}
  .photo.is-blurred{filter:blur(14px);opacity:0;transform:scale(1.04)}
  .photo-label{position:absolute;left:8px;top:8px;padding:2px 7px;border-radius:999px;background:rgba(16,18,22,.72);color:#fff;font-size:9px;letter-spacing:.03em}
  .foot{margin:0;font-size:10.5px;color:#7b776e;line-height:1.6}
  @keyframes shimmer{from{background-position:120% 0}to{background-position:-120% 0}}
  @media (max-width:780px){
    .panel{grid-template-columns:1fr}
    .stage{order:-1}
    .phone{min-height:auto}
  }
  @media (prefers-reduced-motion:reduce){
    .shimmer{animation:none;background:#e8e5dd}
    .bar-fill{transition:none}
    .photo{transition:opacity 200ms linear;filter:none;transform:none}
    .photo.is-blurred{filter:none;transform:none}
  }
</style>
</head>
<body>
<div class="app">
  <header class="top">
    <div>
      <div class="kicker">DONGLANG · MOTION ATLAS · LOADING &amp; STATE</div>
      <h1>加载那 3 秒，<em>别只给一个转圈</em></h1>
      <p class="sub">3 个能直接跟 AI 说的名字：扫光骨架屏 / 平滑进度条 / 模糊到清晰</p>
    </div>
    <div class="chips">
      <span class="chip">01 扫光骨架屏 · 1500ms</span>
      <span class="chip">02 平滑进度条 · 600ms</span>
      <span class="chip">03 模糊到清晰 · 700ms</span>
    </div>
  </header>

  <nav class="tabs" id="tabs">
    <button type="button" class="tab on" data-panel="p1"><b>01</b> 扫光骨架屏</button>
    <button type="button" class="tab" data-panel="p2"><b>02</b> 平滑进度条</button>
    <button type="button" class="tab" data-panel="p3"><b>03</b> 模糊到清晰</button>
  </nav>

  <section class="panel p1 on" id="p1">
    <div>
      <div class="num">01</div>
      <h2 class="ptitle">扫光骨架屏</h2>
      <div class="pen">SKELETON SHIMMER · 1500MS LOOP</div>
      <p class="pdesc">内容还没回来时，先按真实内容的样子画好骨架：头像、昵称、正文、图片都占据和最终内容一致的位置；再让一道高光从左往右扫过。加载完成后，骨架换成真实内容。</p>
      <div class="params"><span class="param">1500ms / 次</span><span class="param">高光宽度约 28%</span><span class="param">linear 循环</span></div>
      <div class="say"><span class="lbl">跟 AI 说</span>把页面的加载状态换成扫光骨架屏：先按真实内容排版画灰色占位块（头像、标题、图片、列表行都对应好），再加一道高光从左往右扫过，1.5 秒扫一次；真实内容到达后用 200ms 淡出骨架并替换。</div>
    </div>
    <div class="stage">
      <div class="phone" id="skeletonPhone">
        <div class="phone-bar"><span>9:41</span><span>5G 100%</span></div>
        <h3 class="phone-title">关注</h3>
        <div class="phone-tabs"><b>关注</b><span>推荐</span><span>附近</span></div>
        <div class="loading-only" aria-hidden="true">
          <div class="feed-card">
            <div class="feed-head"><span class="avatar shimmer"></span><span class="s-line shimmer" style="width:86px"></span></div>
            <span class="s-line shimmer" style="width:92%"></span>
            <span class="s-line shimmer" style="width:64%"></span>
            <span class="s-image shimmer"></span>
            <div class="meta-line"><span class="s-line shimmer" style="width:52px"></span><span class="s-line shimmer" style="width:36px"></span></div>
          </div>
          <div class="feed-card">
            <div class="feed-head"><span class="avatar shimmer"></span><span class="s-line shimmer" style="width:72px"></span></div>
            <span class="s-line shimmer" style="width:84%"></span>
            <span class="s-img-mini shimmer"></span>
          </div>
        </div>
        <div class="real-only feed-card">
          <div class="feed-head"><span class="avatar"></span><strong style="font-size:11.5px">林夏 Lynn</strong></div>
          <p class="real-text">傍晚去海边走了一圈，风很软，浪一层一层推上来。</p>
          <div class="real-photo" aria-hidden="true"></div>
          <div class="meta-line"><span>♥ 1.2k</span><span>💬 86</span><span>收藏</span></div>
          <div class="feed-head"><span class="avatar" style="background:linear-gradient(135deg,#5b7cfa,#3a4db0)"></span><strong style="font-size:11.5px">阿哲 Joe</strong></div>
          <p class="real-text">周末的第一杯，拉花终于没翻车。</p>
          <div class="real-coffee" aria-hidden="true"></div>
        </div>
        <div class="btn-row"><button type="button" class="btn" id="skeletonReplay">重新加载</button></div>
      </div>
    </div>
  </section>

  <section class="panel p2" id="p2">
    <div>
      <div class="num">02</div>
      <h2 class="ptitle">平滑进度条</h2>
      <div class="pen">SMOOTH PROGRESS · 600MS EASE</div>
      <p class="pdesc">上传、发布这类有真实进度的操作，进度条只反映真实进度。每拿到一次新进度，就把填充条平滑地挪到对应位置，中间的跳动用过渡补平；不要自己编一根匀速往前走的假进度条。</p>
      <div class="params"><span class="param">每段 600ms 过渡</span><span class="param">ease-out cubic-bezier(.16,1,.3,1)</span><span class="param">不伪造进度</span></div>
      <div class="say"><span class="lbl">跟 AI 说</span>把上传进度条改成平滑进度条：不要匀速假进度，只跟随真实上传进度；每次进度更新时用 600ms ease-out 过渡把填充条平滑补到新位置，并显示当前百分比。</div>
    </div>
    <div class="stage">
      <div class="phone">
        <div class="phone-bar"><span>9:41</span><span>5G 100%</span></div>
        <h3 class="phone-title">发布作品</h3>
        <p class="real-text">3 张照片 · 周末去了趟海边</p>
        <div class="thumbs"><span class="thumb a"></span><span class="thumb b"></span><span class="thumb c"></span></div>
        <div class="upload-box">
          <div class="upload-head"><span id="uploadLabel">等待上传</span><span id="uploadPct">0%</span></div>
          <div class="bar-track"><div class="bar-fill" id="barFill"></div></div>
          <div class="upload-note" id="uploadNote">进度来自真实分片回调，不匀速猜</div>
        </div>
        <button type="button" class="publish-btn" id="publishBtn">开始上传</button>
      </div>
    </div>
  </section>

  <section class="panel p3" id="p3">
    <div>
      <div class="num">03</div>
      <h2 class="ptitle">模糊到清晰</h2>
      <div class="pen">BLUR IN · 700MS EASE</div>
      <p class="pdesc">元素从模糊加透明开始，模糊程度和透明度一起回到正常。视频里的参数是起始模糊 14px、时长 700ms，缓动 cubic-bezier(0.16, 1, 0.3, 1)；比单纯淡入更柔和。</p>
      <div class="params"><span class="param">起始模糊 14px</span><span class="param">700ms</span><span class="param">cubic-bezier(.16,1,.3,1)</span></div>
      <div class="say"><span class="lbl">跟 AI 说</span>图片加载出来时用模糊到清晰：从 filter: blur(14px) 和 opacity 0 开始，700ms 内用 cubic-bezier(.16,1,.3,1) 缓动到 blur(0) 和 opacity 1，进入视口后播放一次。</div>
    </div>
    <div class="stage">
      <div class="phone">
        <div class="phone-bar"><span>9:41</span><span>5G 100%</span></div>
        <h3 class="phone-title">相册</h3>
        <div class="album">
          <div class="album-grid">
            <button type="button" class="photo big a" id="photoA" aria-label="海边照片"><span class="photo-label">海边 · 傍晚</span></button>
            <button type="button" class="photo b" id="photoB" aria-label="山湖照片"><span class="photo-label">山湖</span></button>
            <button type="button" class="photo c" id="photoC" aria-label="咖啡照片"><span class="photo-label">咖啡</span></button>
          </div>
          <p class="real-text">照片默认从模糊里出来；点击任意图片也可以重新播放。</p>
          <div class="btn-row"><button type="button" class="btn" id="blurReplay">重新播放</button></div>
        </div>
      </div>
    </div>
  </section>

  <p class="foot">名字说对了，AI 才做得对。截图与参数取自北煜《动廊集合》第 1 集《加载那 3 秒，别只给一个转圈》（2026-11-05）；记得为 prefers-reduced-motion 提供降级。</p>
</div>
<script>
  var tabs = document.getElementById('tabs');
  tabs.addEventListener('click', function (e) {
    var btn = e.target.closest('.tab');
    if (!btn) return;
    var id = btn.getAttribute('data-panel');
    Array.prototype.forEach.call(tabs.querySelectorAll('.tab'), function (x) {
      x.classList.toggle('on', x === btn);
    });
    Array.prototype.forEach.call(document.querySelectorAll('.panel'), function (p) {
      p.classList.toggle('on', p.id === id);
    });
  });

  // 01 扫光骨架屏：重新加载 -> 1.4s 后替换成真实内容
  var phone = document.getElementById('skeletonPhone');
  var skeletonTimer = null;
  document.getElementById('skeletonReplay').addEventListener('click', function () {
    if (skeletonTimer) clearTimeout(skeletonTimer);
    phone.classList.add('is-loading');
    skeletonTimer = setTimeout(function () {
      phone.classList.remove('is-loading');
    }, 1400);
  });

  // 02 平滑进度条：模拟真实进度回调（非匀速、有停顿）
  var barFill = document.getElementById('barFill');
  var uploadPct = document.getElementById('uploadPct');
  var uploadLabel = document.getElementById('uploadLabel');
  var uploadNote = document.getElementById('uploadNote');
  var publishBtn = document.getElementById('publishBtn');
  var progressTimers = [];
  var steps = [
    { pct: 6, wait: 280, note: '建立连接…' },
    { pct: 19, wait: 640, note: '正在上传第 1 张…' },
    { pct: 23, wait: 760, note: '第 1 张处理中…' },
    { pct: 41, wait: 360, note: '正在上传第 2 张…' },
    { pct: 58, wait: 820, note: '第 2 张压缩中…' },
    { pct: 76, wait: 520, note: '正在上传第 3 张…' },
    { pct: 93, wait: 780, note: '服务器校验中…' },
    { pct: 100, wait: 420, note: '上传完成' }
  ];
  function clearProgressTimers() {
    progressTimers.forEach(clearTimeout);
    progressTimers = [];
  }
  function resetProgress() {
    clearProgressTimers();
    barFill.style.width = '0%';
    uploadPct.textContent = '0%';
    uploadLabel.textContent = '等待上传';
    uploadNote.textContent = '进度来自真实分片回调，不匀速猜';
    publishBtn.textContent = '开始上传';
    publishBtn.classList.remove('done');
    publishBtn.disabled = false;
  }
  publishBtn.addEventListener('click', function () {
    if (publishBtn.classList.contains('done')) {
      resetProgress();
      return;
    }
    clearProgressTimers();
    barFill.style.width = '0%';
    uploadPct.textContent = '0%';
    publishBtn.disabled = true;
    publishBtn.textContent = '上传中…';
    var elapsed = 0;
    steps.forEach(function (step, i) {
      elapsed += step.wait;
      var t = setTimeout(function () {
        barFill.style.width = step.pct + '%';
        uploadPct.textContent = step.pct + '%';
        uploadLabel.textContent = step.pct >= 100 ? '上传完成' : '正在上传';
        uploadNote.textContent = step.note;
        if (step.pct >= 100) {
          publishBtn.disabled = false;
          publishBtn.textContent = '已发布 ✓（点此重置）';
          publishBtn.classList.add('done');
        }
      }, elapsed);
      progressTimers.push(t);
    });
  });

  // 03 模糊到清晰
  var photos = Array.prototype.slice.call(document.querySelectorAll('.photo'));
  var blurTimer = null;
  function replayBlur() {
    if (blurTimer) clearTimeout(blurTimer);
    photos.forEach(function (p) { p.classList.add('is-blurred'); });
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        blurTimer = setTimeout(function () {
          photos.forEach(function (p) { p.classList.remove('is-blurred'); });
        }, 60);
      });
    });
  }
  document.getElementById('blurReplay').addEventListener('click', replayBlur);
  photos.forEach(function (p) {
    p.addEventListener('click', function () {
      p.classList.add('is-blurred');
      requestAnimationFrame(function () {
        requestAnimationFrame(function () {
          p.classList.remove('is-blurred');
        });
      });
    });
  });
  // 初始先模糊再清晰，展示效果
  replayBlur();
</script>
</body>
</html>`;
}

/** 自包含 HTML 封面 */
const COVER_HTML = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><style>
html,body{margin:0;height:100%;overflow:hidden;background:#f2f1ec;font-family:"PingFang SC","Microsoft YaHei",system-ui,sans-serif;color:#101216}
.wrap{height:100%;display:grid;place-items:center;padding:5%}
.card{position:relative;width:min(92%,620px);height:min(84%,460px);border-radius:28px;border:1px solid #dcd8ce;background:linear-gradient(145deg,#fbfaf6,#ece9e0);box-shadow:0 26px 70px -35px rgba(20,18,12,.4);padding:6% 6.5%;display:flex;flex-direction:column;justify-content:center;gap:2.4vmin;overflow:hidden}
.card::before{content:"LOADING";position:absolute;right:-2vmin;top:2vmin;font-size:16vmin;font-weight:900;letter-spacing:-.06em;color:rgba(16,18,22,.045);pointer-events:none}
.kicker{font-family:ui-monospace,Consolas,monospace;font-size:1.5vmin;letter-spacing:.12em;color:#8a867c;font-weight:700}
h1{margin:0;font-size:6.2vmin;line-height:1.06;letter-spacing:-.035em}
h1 em{font-style:normal;color:#ff5a1f}
.sub{margin:0;font-size:2vmin;line-height:1.5;color:#5b574f}
.tiles{display:grid;grid-template-columns:repeat(3,1fr);gap:1.4vmin;margin-top:.6vmin}
.tile{padding:1.6vmin 1.5vmin;border-radius:1.6vmin;border:1px solid #dcd8ce;background:#fff;display:flex;flex-direction:column;gap:.8vmin}
.tile b{font-size:1.55vmin;display:flex;justify-content:space-between;align-items:center}
.tile b i{font-style:normal;font-family:ui-monospace,Consolas,monospace;font-size:1.3vmin;color:#8a867c}
.tile .art{height:6.2vmin;border-radius:1vmin;position:relative;overflow:hidden}
.t1 .art{background:#e8e5dd}
.t1 .art::after{content:"";position:absolute;inset:0;background:linear-gradient(100deg,transparent 20%,rgba(255,255,255,.95) 42%,transparent 62%);background-size:220% 100%;animation:shimmer 1.5s linear infinite}
.t2 .art{background:#eeeae1;display:flex;align-items:center;padding:1.4vmin}
.t2 .art::after{content:"";height:1.1vmin;border-radius:999px;background:linear-gradient(90deg,#9be000,#7ac400);width:68%;animation:fill 2.4s cubic-bezier(.16,1,.3,1) infinite}
.t3 .art{background:linear-gradient(180deg,#f6c78f,#fde2b8 45%,#5fb7c9 46%,#2f8fa8)}
.t3 .art::after{content:"";position:absolute;inset:0;backdrop-filter:blur(8px);animation:clear 2.4s cubic-bezier(.16,1,.3,1) infinite}
.foot{display:flex;align-items:center;justify-content:space-between;font-size:1.5vmin;color:#7b776e;font-family:ui-monospace,Consolas,monospace}
@keyframes shimmer{from{background-position:120% 0}to{background-position:-120% 0}}
@keyframes fill{0%{width:8%}55%{width:72%}100%{width:100%}}
@keyframes clear{0%,15%{opacity:1;filter:blur(8px)}55%,100%{opacity:0;filter:blur(0)}}
@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important}}
</style></head><body><div class="wrap"><div class="card"><div class="kicker">DONGLANG · MOTION ATLAS · 01</div><h1>加载那 3 秒<br><em>别只给一个转圈</em></h1><p class="sub">扫光骨架屏 / 平滑进度条 / 模糊到清晰——3 个能直接跟 AI 说的加载动效名字</p><div class="tiles"><div class="tile t1"><b>骨架屏<i>01</i></b><div class="art"></div></div><div class="tile t2"><b>进度条<i>02</i></b><div class="art"></div></div><div class="tile t3"><b>模糊到清晰<i>03</i></b><div class="art"></div></div></div><div class="foot"><span>1500ms / 600ms / 700ms</span><span>LOADING &amp; STATE</span></div></div></div></body></html>`;

export { SCREENSHOTS, SHOTS, readShot, buildHtmlDemo, COVER_HTML };

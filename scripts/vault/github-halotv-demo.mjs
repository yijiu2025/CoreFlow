/**
 * HaloTV 条目的截图资源、自包含 HTML 交互预览与封面
 *
 * 截图位于 `scripts/vault/assets/github-favorites/halotv-*.jpg`（抖音 @Null_｜HaloTV 作者
 * 第 11 集《HaloTV 3.0 正式发布》关键帧，已裁为 1200×675）。
 * `buildHtmlDemo()` 生成零外链的「项目速览 / 实机画面 / 版本选择 / 安装步骤」交互页；
 * `COVER_HTML` 用真实首页截图做满版背景 + 文字叠层，避免纯色文字封面。
 *
 * 来源视频：https://www.douyin.com/jingxuan?modal_id=7706496742577892067
 * 官方仓库：https://github.com/Null9797/halo-tv
 *
 * @author yijiu2025
 * @since 2026-12-21
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ASSET_DIR = fileURLToPath(new URL('./assets/github-favorites/', import.meta.url));

/** 截图清单（顺序即展示顺序） */
const SCREENSHOTS = [
  {
    file: 'halotv-home.jpg',
    uploadName: 'halotv-3-clock-layout.jpg',
    name: '时钟 · 日期 · 天气自由布局',
    tag: '3.0 · 信息怎么摆由你决定',
    detail: '时间、日期、农历、天气可放左侧 / 居中 / 右侧 / 状态栏 / 隐藏，支持最高最低温度与桌面文字颜色。'
  },
  {
    file: 'halotv-clock.jpg',
    uploadName: 'halotv-3-home-mountain.jpg',
    name: '首页与壁纸',
    tag: '3.0 · 静态与动态壁纸',
    detail: '干净无广告的首页 + 静态 / 动态壁纸，玻璃质感 Dock 放常用应用。'
  },
  {
    file: 'halotv-assistant.jpg',
    uploadName: 'halotv-3-mobile-assistant.jpg',
    name: '手机助手',
    tag: '3.0 · 同一 Wi-Fi 连接电视',
    detail: '手机端上传照片与视频、更换应用图标、调整桌面设置、推送更新包；电视需支持网络调试。'
  },
  {
    file: 'halotv-kids.jpg',
    uploadName: 'halotv-3-kids-mode.jpg',
    name: '儿童模式',
    tag: '3.0 · 答题解锁观看时间',
    detail: '家长选应用、设每日时长；小朋友用遥控器答题，每轮 5 题答对 4 题解锁，奖励仍受总时长限制。'
  },
  {
    file: 'halotv-lake.jpg',
    uploadName: 'halotv-3-home-dock.jpg',
    name: '首页与 Dock',
    tag: '3.0 · 干净无广告',
    detail: '玻璃质感 Dock 与图标圆角同步，常用应用一排放 4–8 个（5.x 支持双排桌面）。'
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

function dataUrl(shot) {
  return `data:image/jpeg;base64,${shot.buffer.toString('base64')}`;
}

/**
 * 构建自包含 HTML 交互预览
 * @returns {string} HTML 文本
 */
function buildHtmlDemo() {
  const shots = SHOTS.map(shot => ({
    name: shot.name,
    tag: shot.tag,
    detail: shot.detail,
    data: dataUrl(shot)
  }));
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>HaloTV · 开源电视桌面项目速览</title>
<style>
  *{box-sizing:border-box}
  html,body{margin:0;background:#080e1c;color:#e8eefb;font-family:"PingFang SC","Microsoft YaHei",system-ui,sans-serif}
  body{padding:14px;line-height:1.55}
  .app{max-width:1080px;margin:0 auto;display:flex;flex-direction:column;gap:12px}
  header.top{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:10px;padding:14px 16px;border:1px solid rgba(255,255,255,.1);border-radius:16px;background:linear-gradient(135deg,rgba(79,124,255,.22),rgba(8,14,28,.9) 55%,rgba(255,154,77,.12))}
  .kicker{font-family:ui-monospace,Consolas,monospace;font-size:10px;letter-spacing:.14em;color:#8fa4c8;font-weight:700}
  h1{margin:4px 0 2px;font-size:clamp(22px,3.4vw,32px);line-height:1.1;letter-spacing:-.025em}
  h1 em{font-style:normal;color:#7fa0ff}
  .sub{margin:0;font-size:12px;color:#a9b8d4}
  .chips{display:flex;flex-wrap:wrap;gap:6px}
  .chip{font-size:10.5px;padding:4px 9px;border-radius:999px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.06);color:#cbd8f2;white-space:nowrap}
  .tabs{display:flex;flex-wrap:wrap;gap:6px}
  .tab{padding:8px 13px;border-radius:10px;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.04);color:#cbd8f2;font:inherit;font-size:12px;cursor:pointer}
  .tab:hover{background:rgba(255,255,255,.09)}
  .tab.on{border-color:rgba(127,160,255,.8);background:rgba(79,124,255,.22);color:#fff;font-weight:650}
  .panel{display:none;padding:15px;border:1px solid rgba(255,255,255,.1);border-radius:16px;background:rgba(15,23,42,.75)}
  .panel.on{display:block}
  .grid2{display:grid;grid-template-columns:minmax(0,1.08fr) minmax(0,.92fr);gap:14px}
  .desc{margin:0 0 10px;font-size:12.5px;color:#b9c6df;line-height:1.75}
  .features{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
  .feat{padding:10px;border-radius:11px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.035)}
  .feat b{display:block;font-size:11.5px;color:#fff;margin-bottom:3px}
  .feat span{font-size:10.5px;color:#9fb0cb;line-height:1.6;display:block}
  .links{display:flex;flex-direction:column;gap:6px;margin-bottom:12px}
  .link{display:flex;align-items:center;gap:6px;padding:7px 9px;border-radius:9px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.035);font-size:10.5px}
  .link b{flex:none;color:#8fa4c8;font-weight:600;min-width:66px}
  .link code{flex:1;min-width:0;color:#9dc0ff;font-family:ui-monospace,Consolas,monospace;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .copy{flex:none;padding:4px 8px;border-radius:7px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.08);color:#e2e8f0;font:inherit;font-size:10px;cursor:pointer}
  .copy:hover{background:rgba(255,255,255,.15)}
  .stats{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-bottom:12px}
  .stat{padding:10px;border-radius:11px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.04)}
  .stat b{display:block;font-size:17px;color:#fff;line-height:1.2}
  .stat span{display:block;font-size:9.5px;color:#8fa4c8;margin-top:2px}
  .shots{display:grid;grid-template-columns:200px minmax(0,1fr);gap:12px}
  .shot-tabs{display:flex;flex-direction:column;gap:6px}
  .shot-tab{display:flex;flex-direction:column;gap:2px;padding:8px 9px;border-radius:9px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.04);color:#e2e8f0;text-align:left;font:inherit;cursor:pointer}
  .shot-tab b{font-size:11px}
  .shot-tab span{font-size:9px;color:#8fa4c8}
  .shot-tab.on{border-color:rgba(127,160,255,.8);background:rgba(79,124,255,.18)}
  .shot-stage{border:1px solid rgba(255,255,255,.14);border-radius:12px;overflow:hidden;background:#000}
  .shot-stage img{display:block;width:100%;height:auto;max-height:500px;object-fit:contain}
  .shot-cap{margin-top:8px;font-size:10.5px;color:#b9c6df;line-height:1.6}
  .shot-cap strong{color:#fff}
  .versions{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
  .ver{padding:12px;border-radius:12px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.035);display:flex;flex-direction:column;gap:6px}
  .ver b{font-size:12px;color:#fff}
  .ver .tag{font-size:9.5px;color:#9dc0ff;font-family:ui-monospace,Consolas,monospace}
  .ver p{margin:0;font-size:10.5px;color:#9fb0cb;line-height:1.65}
  .ver.reco{border-color:rgba(127,160,255,.65);box-shadow:0 0 0 1px rgba(127,160,255,.2) inset}
  .steps{display:flex;flex-direction:column;gap:8px}
  .step{display:flex;gap:10px;padding:10px;border-radius:11px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.035)}
  .step b.no{flex:none;width:24px;height:24px;border-radius:50%;display:grid;place-items:center;background:rgba(79,124,255,.25);color:#9dc0ff;font-size:10px}
  .step strong{display:block;font-size:11.5px;color:#fff;margin-bottom:2px}
  .step p{margin:0;font-size:10.5px;color:#9fb0cb;line-height:1.65}
  .note{margin:10px 0 0;font-size:10px;color:#8195b4;line-height:1.6}
  .foot{margin:0;font-size:10px;color:#7688a5;line-height:1.6}
  @media (max-width:820px){
    .grid2,.shots{grid-template-columns:1fr}
    .versions,.features{grid-template-columns:1fr}
    .shot-tabs{flex-direction:row;overflow-x:auto}
    .shot-tab{flex:none;white-space:nowrap}
    .shot-tab span{display:none}
  }
</style>
</head>
<body>
<div class="app">
  <header class="top">
    <div>
      <div class="kicker">GITHUB FAVORITES · ANDROID TV LAUNCHER</div>
      <h1>HaloTV <em>3.0</em> · 把电视变成一家人都喜欢的样子</h1>
      <p class="sub">基于 Aerial 二次开发的开源电视桌面 · 干净无广告 · 可自定义</p>
    </div>
    <div class="chips">
      <span class="chip">Null9797/halo-tv</span>
      <span class="chip">视频介绍 3.0 · 仓库当前 5.2</span>
      <span class="chip">Android 5.0+ / 轻量版 4.0+</span>
    </div>
  </header>

  <nav class="tabs" id="tabs">
    <button type="button" class="tab on" data-panel="p1">项目速览</button>
    <button type="button" class="tab" data-panel="p2">实机画面</button>
    <button type="button" class="tab" data-panel="p3">版本选择</button>
    <button type="button" class="tab" data-panel="p4">安装步骤</button>
  </nav>

  <section class="panel on" id="p1">
    <div class="grid2">
      <div>
        <p class="desc">HaloTV 把电视桌面做得干净、无广告、可自定义：干净首页、玻璃质感 Dock、静态与动态壁纸、时钟天气自由布局、儿童模式与长辈模式、手机助手。视频发布于 2026-11-10，介绍 HaloTV 3.0；仓库当前已更新到 5.2，并新增双排桌面、控制中心编辑、按键映射、4K 视频屏保开关等能力。</p>
        <div class="features">
          <div class="feat"><b>干净无广告首页</b><span>打开电视直接进入桌面，没有推荐流和广告位。</span></div>
          <div class="feat"><b>玻璃质感 Dock</b><span>底栏应用可自定义，长方形 / 正方形 / 圆形图标自由切换。</span></div>
          <div class="feat"><b>静态与动态壁纸</b><span>在线或本地壁纸；视频屏保默认 1080p，4K 需手动开启。</span></div>
          <div class="feat"><b>时钟天气自由布局</b><span>左侧 / 居中 / 右侧 / 状态栏 / 隐藏，支持农历与最高最低温。</span></div>
          <div class="feat"><b>儿童模式</b><span>家长选应用、设时长；每轮 5 题答对 4 题解锁观看时间。</span></div>
          <div class="feat"><b>长辈模式 / 手机助手</b><span>常用应用更好找；手机同一 Wi-Fi 传照片、改设置、推更新。</span></div>
          <div class="feat"><b>三种版本</b><span>标准版 / 守护版 Android 5.0+；轻量版 Lite 支持 Android 4.0–4.4。</span></div>
          <div class="feat"><b>基于 Aerial 二次开发</b><span>保留原版权与 MIT 许可，个人与家庭免费使用。</span></div>
        </div>
      </div>
      <div>
        <div class="links">
          <div class="link"><b>GitHub</b><code>https://github.com/Null9797/halo-tv</code><button type="button" class="copy" data-copy="https://github.com/Null9797/halo-tv">复制</button></div>
          <div class="link"><b>官网</b><code>https://halo-tv.pages.dev/</code><button type="button" class="copy" data-copy="https://halo-tv.pages.dev/">复制</button></div>
          <div class="link"><b>下载</b><code>https://github.com/Null9797/halo-tv/releases</code><button type="button" class="copy" data-copy="https://github.com/Null9797/halo-tv/releases">复制</button></div>
        </div>
        <div class="stats">
          <div class="stat"><b>5.2</b><span>仓库当前版本（视频介绍 3.0）</span></div>
          <div class="stat"><b>约 1.8k</b><span>GitHub Star（2026-12 观察）</span></div>
          <div class="stat"><b>HaloTV + MIT</b><span>个人与家庭免费使用</span></div>
          <div class="stat"><b>HTML / Android</b><span>基于 Aerial 二次开发</span></div>
        </div>
        <p class="note">升级前请按原版别覆盖升级（标准 / 守护 / 轻量）；从 4.x 首次升级可能切换为神奇 App；4K 视频屏保需在「壁纸与屏保」阅读 15 秒提示后手动开启。</p>
      </div>
    </div>
  </section>

  <section class="panel" id="p2">
    <div class="shots">
      <div class="shot-tabs" id="shotTabs"></div>
      <div>
        <div class="shot-stage"><img id="shotImg" alt="" /></div>
        <p class="shot-cap" id="shotCap"></p>
      </div>
    </div>
  </section>

  <section class="panel" id="p3">
    <div class="versions">
      <div class="ver reco"><b>标准版</b><span class="tag">Android 5.0+ · 首次安装优先</span><p>适合大多数电视，首次安装优先选标准版；按原版别覆盖升级。</p></div>
      <div class="ver"><b>守护版</b><span class="tag">Android 5.0+ · 电视限制第三方桌面时</span><p>电视系统限制第三方桌面 / 容易被杀后台时尝试守护版，保持桌面常驻。</p></div>
      <div class="ver"><b>轻量版 Lite</b><span class="tag">Android 4.0+ · 老电视 / 低配设备</span><p>Lite 3.0 为 Android 4.0–4.4 设备准备；仅支持本地视频屏保。</p></div>
    </div>
    <p class="note">已安装独立版请选相同类型覆盖升级；下载地址以官网与 GitHub Releases 为准，校验值见 Releases 附件。</p>
  </section>

  <section class="panel" id="p4">
    <div class="steps">
      <div class="step"><b class="no">1</b><div><strong>确认电视系统与版本</strong><p>查看电视 Android 版本：5.0+ 优先标准版；电视限制第三方桌面再试守护版；Android 4.0–4.4 老设备选轻量版。</p></div></div>
      <div class="step"><b class="no">2</b><div><strong>下载 APK</strong><p>从 GitHub Releases 或官网下载对应版本 APK（如 HaloTV-5.2-standard.apk）；也可以从官网提供的网盘入口下载。</p></div></div>
      <div class="step"><b class="no">3</b><div><strong>安装到电视</strong><p>通过 U 盘或电视端文件管理器安装 APK；必要时在电视设置中允许安装未知来源应用。</p></div></div>
      <div class="step"><b class="no">4</b><div><strong>用手机助手连接（可选）</strong><p>手机与电视连接同一 Wi-Fi，打开网络调试；用 HaloTV 手机助手搜索 / 手动连接电视，上传照片视频、换应用图标、调设置、推送更新。</p></div></div>
      <div class="step"><b class="no">5</b><div><strong>首次设置</strong><p>选壁纸与屏保、摆放时钟天气、配置儿童模式应用与每日时长、开启长辈模式；需要 4K 视频屏保时在设置中阅读提示后手动开启。</p></div></div>
    </div>
  </section>

  <p class="foot">内容依据抖音 @Null_｜HaloTV 作者 第 11 集《HaloTV 3.0 正式发布》（2026-11-10）与 GitHub 仓库 Null9797/halo-tv 当前 README（5.2）整理；安装、升级与二次开发规则以仓库文档与许可为准。</p>
</div>
<script>
  var shots = ${JSON.stringify(shots)};
  var tabs = document.getElementById('tabs');
  tabs.addEventListener('click', function (e) {
    var btn = e.target.closest('.tab');
    if (!btn) return;
    var id = btn.getAttribute('data-panel');
    Array.prototype.forEach.call(tabs.querySelectorAll('.tab'), function (x) { x.classList.toggle('on', x === btn); });
    Array.prototype.forEach.call(document.querySelectorAll('.panel'), function (p) { p.classList.toggle('on', p.id === id); });
  });
  document.addEventListener('click', function (e) {
    var btn = e.target.closest('.copy');
    if (!btn) return;
    var text = btn.getAttribute('data-copy') || '';
    var done = function () { btn.textContent = '已复制'; setTimeout(function () { btn.textContent = '复制'; }, 1200); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done).catch(function () { done(); });
    else done();
  });
  var shotTabs = document.getElementById('shotTabs');
  var shotImg = document.getElementById('shotImg');
  var shotCap = document.getElementById('shotCap');
  var activeShot = 0;
  shots.forEach(function (s, i) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'shot-tab';
    var b = document.createElement('b'); b.textContent = s.name;
    var sp = document.createElement('span'); sp.textContent = s.tag;
    btn.appendChild(b); btn.appendChild(sp);
    btn.addEventListener('click', function () { activeShot = i; renderShot(); });
    shotTabs.appendChild(btn);
  });
  function renderShot() {
    Array.prototype.forEach.call(shotTabs.querySelectorAll('.shot-tab'), function (el, i) { el.classList.toggle('on', i === activeShot); });
    var s = shots[activeShot];
    shotImg.src = s.data;
    shotImg.alt = s.name;
    shotCap.innerHTML = '<strong>' + s.name + '</strong> · ' + s.tag + ' — ' + s.detail;
  }
  renderShot();
</script>
</body>
</html>`;
}

/** 自包含 HTML 封面：真实首页截图满版背景 + 深色叠层 */
const COVER_HTML = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><style>
html,body{margin:0;height:100%;overflow:hidden;background:#07101f;font-family:"PingFang SC","Microsoft YaHei",system-ui,sans-serif;color:#f4f7ff}
.bg{position:fixed;inset:0;background:url("${dataUrl(SHOTS[4])}") center/cover no-repeat;transform:scale(1.04)}
.shade{position:fixed;inset:0;background:linear-gradient(100deg,rgba(6,12,24,.94) 0%,rgba(6,12,24,.76) 42%,rgba(6,12,24,.18) 100%)}
.wrap{position:relative;height:100%;display:flex;align-items:center;padding:5.5% 7%}
.card{width:min(88%,620px);display:flex;flex-direction:column;gap:2.1vmin}
.kicker{display:flex;align-items:center;gap:1.2vmin;font-family:ui-monospace,Consolas,monospace;font-size:1.45vmin;letter-spacing:.13em;color:#9db7ee;font-weight:700}
.logo{width:3.6vmin;height:3.6vmin;border-radius:1.1vmin;background:linear-gradient(145deg,#4f7cff,#1d3db8);display:grid;place-items:center;font-size:1.2vmin;color:#fff;letter-spacing:-.02em}
h1{margin:0;font-size:6.3vmin;line-height:1.05;letter-spacing:-.04em;text-shadow:0 2px 20px rgba(0,0,0,.35)}
h1 em{font-style:normal;background:linear-gradient(90deg,#8fb0ff,#ffb36b);-webkit-background-clip:text;background-clip:text;color:transparent}
.sub{margin:0;font-size:2.1vmin;line-height:1.5;color:#d3ddf2;max-width:46vmin}
.tags{display:flex;flex-wrap:wrap;gap:1vmin;margin-top:.4vmin}
.tags span{font-size:1.35vmin;padding:.55vmin 1.05vmin;border-radius:999px;border:1px solid rgba(255,255,255,.22);background:rgba(9,16,30,.55);color:#dbe6ff;backdrop-filter:blur(4px)}
.tags b{color:#8fb0ff;font-weight:600;margin-right:.4vmin}
.addr{margin-top:.8vmin;display:flex;flex-wrap:wrap;gap:1.4vmin;font-family:ui-monospace,Consolas,monospace;font-size:1.35vmin;color:#a9bce0}
.addr b{color:#7f9fe0;font-weight:600;margin-right:.4vmin}
.foot{position:absolute;left:7%;bottom:4.5%;font-family:ui-monospace,Consolas,monospace;font-size:1.25vmin;color:#8ea4c8;letter-spacing:.04em}
</style></head><body><div class="bg"></div><div class="shade"></div><div class="wrap"><div class="card"><div class="kicker"><span class="logo">H</span>GITHUB FAVORITES · ANDROID TV LAUNCHER</div><h1>HaloTV <em>3.0</em></h1><p class="sub">把电视，变成一家人都喜欢的样子。干净无广告的首页、玻璃质感 Dock、静态与动态壁纸、可自由摆放的时钟天气。</p><div class="tags"><span><b>开源</b>Null9797/halo-tv</span><span><b>平台</b>Android 5.0+ / 轻量版 4.0+</span><span><b>基于</b>Aerial 二次开发</span><span><b>协议</b>HaloTV + MIT</span></div><div class="addr"><span><b>GitHub</b>github.com/Null9797/halo-tv</span><span><b>官网</b>halo-tv.pages.dev</span></div></div></div><div class="foot">VIDEO · 2026-11-10 · 仓库当前 5.2 · 个人与家庭免费</div></body></html>`;

export { SCREENSHOTS, SHOTS, readShot, buildHtmlDemo, COVER_HTML };

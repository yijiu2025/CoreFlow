/**
 * UI 组件库条目的真实官网截图资源与 HTML 交互预览构建
 *
 * 6 张截图存放于 `scripts/vault/assets/ui-libraries/`（真实官网页面截图，jpg）；
 * `buildHtmlDemo()` 把它们以 base64 内嵌进自包含 HTML，供 media-block iframe 沙箱预览：
 * 左侧切换组件库，右侧查看真实界面截图与说明，不依赖外部图片/脚本。
 *
 * @author yijiu2025
 * @since 2026-12-21
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ASSET_DIR = fileURLToPath(new URL('./assets/ui-libraries/', import.meta.url));

/** 截图清单（顺序即展示顺序） */
const SCREENSHOTS = [
  {
    key: 'boardui',
    file: 'boardui.jpg',
    uploadName: 'boardui-dashboard.jpg',
    name: 'BoardUI',
    tag: '苹果系 · 后台 / 数据看板',
    detail:
      '真实官网仪表盘模板：干净克制的苹果系，柔和配色、圆润卡片、清晰信息层级；信息很多也能排得有条理。'
  },
  {
    key: 'bencho',
    file: 'bencho.jpg',
    uploadName: 'bencho-asset-swap.jpg',
    name: 'Bencho',
    tag: '交互细腻 · 微交互',
    detail:
      '真实组件页（Asset swap）：磁吸选择、滑动确认、卡片拖拽等交互都能在线体验和调整，适合打磨按钮、菜单、滑块。'
  },
  {
    key: 'heroui-pro',
    file: 'heroui-pro.jpg',
    uploadName: 'heroui-pro.jpg',
    name: 'HeroUI Pro',
    tag: '精致成熟 · 产品后台 / 个人工具',
    detail:
      '真实官网首页：精致成熟的产品感，字体、间距、圆角与颜色搭配讲究；支持品牌设计系统映射、主题与 AI 工具链。'
  },
  {
    key: 'beui-pro',
    file: 'beui-pro.jpg',
    uploadName: 'beui-pro-context-window.jpg',
    name: 'beUI Pro',
    tag: '设计感 · 品牌 / 落地页',
    detail:
      '真实组件页（Context Window）：渐变、光影、插画与多种版式，适合有品牌辨识度的产品与展示页面。'
  },
  {
    key: 'libraries-dev',
    file: 'libraries-dev.jpg',
    uploadName: 'libraries-dev.jpg',
    name: 'Libraries.dev',
    tag: '未来感 · AI 状态',
    detail:
      '真实官网首页：动态光球、声音光环、液态金属等效果，特别适合表现 AI 正在思考、聆听或生成的状态。'
  },
  {
    key: 'watermelon-ui',
    file: 'watermelon-ui.jpg',
    uploadName: 'watermelon-ui-feature.jpg',
    name: 'Watermelon UI',
    tag: '多设计方向 · 免费开源',
    detail:
      '真实 Feature 区块页：风格丰富，从简洁工具界面到更有表现力的展示页面都有；免费开源，适合找布局灵感。'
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

/**
 * 构建自包含 HTML 预览（真实截图内嵌 base64，点击左侧组件库切换）
 * @returns {string} HTML 文本
 */
function buildHtmlDemo() {
  const libs = SCREENSHOTS.map(shot => ({
    name: shot.name,
    tag: shot.tag,
    detail: shot.detail,
    data: `data:image/jpeg;base64,${readShot(shot).toString('base64')}`
  }));
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>6 个宝藏 UI 组件库 · 真实官网截图</title>
<style>
  *{box-sizing:border-box}
  html,body{margin:0;height:100%;background:#080d1c;color:#f8fafc;font-family:"PingFang SC","Microsoft YaHei",system-ui,sans-serif;overflow:hidden}
  .wrap{height:100%;display:grid;grid-template-columns:190px minmax(0,1fr);gap:10px;padding:12px}
  .side{display:flex;flex-direction:column;gap:6px;min-height:0;overflow:auto;padding-right:2px}
  .side h1{margin:0 0 2px;font-size:13px;letter-spacing:.02em;color:#f8fafc}
  .side small{font-size:10px;color:#94a3b8;line-height:1.5}
  .tab{display:flex;flex-direction:column;gap:2px;width:100%;padding:7px 9px;border:1px solid rgba(255,255,255,.1);border-radius:9px;background:rgba(255,255,255,.04);color:#e2e8f0;text-align:left;cursor:pointer;font:inherit}
  .tab b{font-size:11.5px;font-weight:650}
  .tab span{font-size:9.5px;color:#94a3b8}
  .tab:hover{background:rgba(255,255,255,.08)}
  .tab.on{border-color:rgba(251,146,60,.7);background:rgba(251,146,60,.14)}
  .tab.on span{color:#fdba74}
  .main{display:flex;flex-direction:column;gap:7px;min-width:0;min-height:0}
  .shot{flex:1;min-height:0;border:1px solid rgba(255,255,255,.14);border-radius:12px;background:#fff;overflow:hidden;display:grid;place-items:center}
  .shot img{display:block;width:100%;height:100%;object-fit:contain;object-position:top center}
  .cap{display:flex;flex-direction:column;gap:2px}
  .cap strong{font-size:11.5px;color:#fff}
  .cap p{margin:0;font-size:10.5px;line-height:1.5;color:#cbd5e1}
  @media (max-width:640px){
    .wrap{grid-template-columns:1fr;grid-template-rows:auto minmax(0,1fr)}
    .side{flex-direction:row;overflow-x:auto;overflow-y:hidden}
    .side h1,.side small{display:none}
    .tab{width:auto;flex:none;white-space:nowrap}
    .tab span{display:none}
  }
</style>
</head>
<body>
<div class="wrap">
  <aside class="side" id="side"><h1>6 个宝藏 UI 组件库</h1><small>真实官网截图 · 点击切换</small></aside>
  <main class="main">
    <div class="shot"><img id="shot" alt="" /></div>
    <div class="cap"><strong id="name"></strong><p id="detail"></p></div>
  </main>
</div>
<script>
  const libs = ${JSON.stringify(libs)};
  const side = document.getElementById('side');
  const shot = document.getElementById('shot');
  const nameEl = document.getElementById('name');
  const detailEl = document.getElementById('detail');
  let active = 0;
  libs.forEach((lib, i) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'tab';
    const b = document.createElement('b'); b.textContent = lib.name;
    const s = document.createElement('span'); s.textContent = lib.tag;
    btn.appendChild(b); btn.appendChild(s);
    btn.addEventListener('click', () => { active = i; render(); });
    side.appendChild(btn);
  });
  function render() {
    Array.from(side.querySelectorAll('.tab')).forEach((el, i) => el.classList.toggle('on', i === active));
    const lib = libs[active];
    shot.src = lib.data;
    shot.alt = lib.name + ' 官网截图';
    nameEl.textContent = lib.name + ' · ' + lib.tag;
    detailEl.textContent = lib.detail;
  }
  render();
</script>
</body>
</html>`;
}

export { SCREENSHOTS, ASSET_DIR, readShot, buildHtmlDemo };

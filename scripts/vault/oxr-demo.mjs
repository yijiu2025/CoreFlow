/**
 * OXR 条目的截图资源、自包含 HTML 交互预览与封面
 *
 * 截图位于 `scripts/vault/assets/github-favorites/oxr-*.jpg`：
 *   · 视频关键帧（抖音 @阿甘探AI《国产开源模型拿下三榜第一，OCR“新物种”，OXR》，2026-10-27）
 *   · 官方 README 图（Benchmark leaderboards / 架构 / RSI 闭环）
 *
 * 官方仓库：https://github.com/SoMarkAI/OXR
 * 来源视频：https://www.douyin.com/jingxuan?modal_id=7701322822542560566
 *
 * @author yijiu2025
 * @since 2026-12-22
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildScreenshotCover } from './cover-builder.mjs';

const ASSET_DIR = fileURLToPath(new URL('./assets/github-favorites/', import.meta.url));

/** 截图清单（顺序即展示顺序） */
const SCREENSHOTS = [
  {
    file: 'oxr-leaderboards.jpg',
    uploadName: 'oxr-benchmark-leaderboards.jpg',
    name: '三榜第一 · olmOCR / OmniDocBench / DocParsingBench',
    tag: '1.3B 参数 · 三榜第一',
    tags: 'OCR / 评测 / 三榜第一',
    detail:
      'OXR-1.0 在 olmOCR-Bench、OmniDocBench、DocParsingBench 三个文档解析榜单同时排名第一（官方 README 数据：87.84 / 97.18 / 87.76）。'
  },
  {
    file: 'oxr-ocr-to-oxr.jpg',
    uploadName: 'oxr-ocr-to-oxr.jpg',
    name: 'OCR → OXR：光学万物识别',
    tag: '不是传统 OCR',
    tags: 'OCR / 概念',
    detail:
      'OCR 是 Optical Character Recognition（光学字符识别），OXR 是 Optical Everything Recognition（光学万物识别）：从识别文字扩展到识别整份文档的结构与元素。'
  },
  {
    file: 'oxr-parsing.jpg',
    uploadName: 'oxr-parsing-to-markdown.jpg',
    name: '文档解析成 Markdown / 结构化数据',
    tag: 'PDF / 图片 → Markdown / JSON',
    tags: 'OCR / 输出格式',
    detail:
      '把文档内容转换成 Markdown 或 JSON，并附带布局坐标（bounding box）与阅读顺序，方便直接进入 RAG / 知识库 / Agent 工作流。'
  },
  {
    file: 'oxr-elements.jpg',
    uploadName: 'oxr-complex-document-elements.jpg',
    name: '复杂文档：A3 试卷 / 公式 / 表格 / 手写',
    tag: '13 类文档元素',
    tags: 'OCR / 复杂文档 / 13 类元素',
    detail:
      '能区分标题、正文、表格、图片、代码块、公式、化学方程式、化学结构等 13 类元素，适配 A3 试卷、报纸、竖排文字与手写体等复杂版式。'
  },
  {
    file: 'oxr-pipeline.jpg',
    uploadName: 'oxr-architecture-pipeline.jpg',
    name: '架构：可插拔版面分析 + OXR 识别',
    tag: 'Layout Analysis 独立可替换',
    tags: 'OCR / 架构 / 版面分析',
    detail:
      '系统由版面分析模型 + OXR 模型组成：版面分析独立可插拔，可替换成自定义模型；OXR 负责内容识别并把阅读顺序融合进识别阶段。'
  },
  {
    file: 'oxr-rsi.jpg',
    uploadName: 'oxr-rsi-self-improvement-loop.jpg',
    name: 'RSI 自我迭代闭环',
    tag: '无需人工标注问题所在',
    tags: 'OCR / 训练 / RSI',
    detail:
      'RSI（Recursive Self-Improvement）：用真实文档寻找弱项，自动分类 / 归因 / 生成训练数据，形成后训练迭代闭环；视频把它拆成预测与分类 → 归因与训练规划 → 数据生成。'
  },
  {
    file: 'oxr-demo.jpg',
    uploadName: 'oxr-online-demo.jpg',
    name: 'OXR Online Demo 上传解析',
    tag: '在线体验 / 免费 API',
    tags: 'OCR / 演示 / 免费 API',
    detail:
      '官方提供 free-oxr.somark.ai 在线 Demo 与免费 API（免注册、有队列、稳定性不保证，不建议用于生产）；也可本地 Docker 启动 /demo。'
  }
];

/** 读取截图文件（返回 Buffer） */
const SHOTS = SCREENSHOTS.map(shot => ({
  ...shot,
  buffer: fs.readFileSync(path.join(ASSET_DIR, shot.file))
}));

/**
 * 构建自包含 HTML 交互预览（零外链、无外部请求）
 * @returns {string} HTML 文本
 */
function buildHtmlDemo() {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>OXR · 开源文档解析模型速览</title>
<style>
  *{box-sizing:border-box}
  html,body{margin:0;background:#080b12;color:#eef2fb;font-family:"PingFang SC","Microsoft YaHei",system-ui,sans-serif}
  body{padding:12px;line-height:1.55}
  .app{max-width:1080px;margin:0 auto;display:flex;flex-direction:column;gap:10px}
  header.top{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:8px;padding:12px 14px;border:1px solid rgba(255,255,255,.1);border-radius:14px;background:linear-gradient(135deg,rgba(245,158,11,.2),rgba(8,11,18,.92) 55%,rgba(127,160,255,.12))}
  .kicker{font-family:ui-monospace,Consolas,monospace;font-size:10px;letter-spacing:.13em;color:#c7a36a;font-weight:700}
  h1{margin:3px 0 2px;font-size:clamp(20px,3vw,30px);line-height:1.1;letter-spacing:-.02em}
  h1 em{font-style:normal;color:#f59e0b}
  .sub{margin:0;font-size:11.5px;color:#a9b4ca}
  .chips{display:flex;flex-wrap:wrap;gap:5px}
  .chip{font-size:10px;padding:3px 8px;border-radius:999px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.06);color:#d5ddeb;white-space:nowrap}
  .chip.hot{border-color:rgba(245,158,11,.55);background:rgba(245,158,11,.14);color:#fbbf24}
  .tabs{display:flex;flex-wrap:wrap;gap:5px}
  .tab{padding:7px 11px;border-radius:9px;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.04);color:#c8d1e1;font:inherit;font-size:11.5px;cursor:pointer}
  .tab:hover{background:rgba(255,255,255,.09)}
  .tab.on{border-color:rgba(245,158,11,.8);background:rgba(245,158,11,.18);color:#fff;font-weight:650}
  .panel{display:none;padding:13px;border:1px solid rgba(255,255,255,.1);border-radius:14px;background:rgba(14,19,31,.82)}
  .panel.on{display:block}
  .grid2{display:grid;grid-template-columns:minmax(0,1.05fr) minmax(0,.95fr);gap:11px}
  .grid3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
  .desc{margin:0 0 8px;font-size:12px;color:#b8c2d6;line-height:1.72}
  .desc b{color:#fff}
  .stat{padding:10px;border-radius:11px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.035)}
  .stat b{display:block;font-size:20px;line-height:1.1;color:#fbbf24;letter-spacing:-.02em}
  .stat span{display:block;margin-top:3px;font-size:10px;color:#98a5bc}
  .feat{padding:9px 10px;border-radius:10px;border:1px solid rgba(255,255,255,.09);background:rgba(255,255,255,.03)}
  .feat b{display:block;font-size:11px;color:#fff;margin-bottom:2px}
  .feat span{display:block;font-size:10px;color:#98a5bc;line-height:1.55}
  .flow{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-top:8px;padding:9px 10px;border-radius:10px;border:1px dashed rgba(245,158,11,.35);background:rgba(245,158,11,.06);font-size:10.5px;color:#d6ddeb}
  .flow i{font-style:normal;color:#f59e0b;font-weight:700}
  .elem-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:6px}
  .elem{padding:7px 9px;border-radius:9px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.035);cursor:pointer;transition:.15s}
  .elem:hover,.elem.on{border-color:rgba(245,158,11,.55);background:rgba(245,158,11,.1)}
  .elem b{display:block;font-size:10.5px;color:#fff}
  .elem span{display:block;font-size:9.5px;color:#98a5bc;margin-top:2px}
  .elem code{font-family:ui-monospace,Consolas,monospace;font-size:9px;color:#fbbf24}
  .bar-row{display:grid;grid-template-columns:132px 1fr 44px;align-items:center;gap:7px;margin:5px 0;font-size:10px}
  .bar-label{color:#aab5c9;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .bar-label.me{color:#fbbf24;font-weight:700}
  .bar-track{height:14px;border-radius:4px;background:rgba(255,255,255,.06);overflow:hidden}
  .bar-fill{height:100%;border-radius:4px;background:rgba(148,163,184,.55);width:0;transition:width .7s cubic-bezier(.22,1,.36,1)}
  .bar-row.me .bar-fill{background:linear-gradient(90deg,#d97706,#fbbf24)}
  .bar-val{text-align:right;font-family:ui-monospace,Consolas,monospace;color:#dbe3f2}
  .bench-title{font-size:11px;color:#fff;font-weight:700;margin:9px 0 3px}
  .bench-title small{font-weight:400;color:#7f8ba1;margin-left:5px}
  .rsi{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
  .step{padding:10px;border-radius:11px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.035);cursor:pointer;transition:.15s}
  .step.on,.step:hover{border-color:rgba(245,158,11,.55);background:rgba(245,158,11,.09)}
  .step .no{font-family:ui-monospace,Consolas,monospace;font-size:10px;color:#f59e0b;font-weight:700}
  .step b{display:block;font-size:11.5px;margin:3px 0 4px;color:#fff}
  .step span{display:block;font-size:10px;color:#9ba8be;line-height:1.6}
  .loop{margin-top:8px;padding:8px 10px;border-radius:10px;border:1px solid rgba(52,211,153,.35);background:rgba(52,211,153,.08);font-size:10.5px;color:#a7f3d0}
  .code{margin:6px 0;padding:9px 10px;border-radius:9px;border:1px solid rgba(255,255,255,.1);background:#05070c;color:#c7d2e4;font-family:ui-monospace,Consolas,monospace;font-size:10px;line-height:1.65;overflow:auto;white-space:pre}
  .kv{display:grid;grid-template-columns:86px 1fr;gap:5px 8px;font-size:10.5px;margin:6px 0}
  .kv dt{color:#8f9bb0}.kv dd{margin:0;color:#d6deec}
  .warn{padding:8px 10px;border-radius:9px;border:1px solid rgba(245,158,11,.35);background:rgba(245,158,11,.08);font-size:10px;color:#fcd9a0;line-height:1.65}
  .links{display:flex;flex-wrap:wrap;gap:5px;margin-top:8px}
  .links code{font-family:ui-monospace,Consolas,monospace;font-size:9.5px;color:#b8c5dc;background:rgba(255,255,255,.05);padding:3px 7px;border-radius:6px;border:1px solid rgba(255,255,255,.08)}
  footer{font-size:9.5px;color:#6f7c92;text-align:center;padding:2px 0 4px}
  @media(max-width:720px){.grid2,.rsi{grid-template-columns:1fr}.grid3{grid-template-columns:repeat(2,minmax(0,1fr))}}
</style>
</head>
<body>
<div class="app">
  <header class="top">
    <div>
      <div class="kicker">SOMARKAI / OXR · OPEN SOURCE DOCUMENT PARSING</div>
      <h1>OXR · <em>文档解析新物种</em></h1>
      <p class="sub">Optical Everything Recognition — 把 PDF / 文档图片变成 Agent-Friendly 的 Markdown / JSON</p>
    </div>
    <div class="chips">
      <span class="chip hot">三榜第一</span>
      <span class="chip">1.3B 参数</span>
      <span class="chip">13 类元素</span>
      <span class="chip">RSI 闭环</span>
      <span class="chip">Apache 2.0 附加条款</span>
    </div>
  </header>

  <nav class="tabs" role="tablist">
    <button class="tab on" data-tab="overview">速览</button>
    <button class="tab" data-tab="elements">13 类元素</button>
    <button class="tab" data-tab="bench">三榜第一</button>
    <button class="tab" data-tab="rsi">RSI 闭环</button>
    <button class="tab" data-tab="start">接入方式</button>
  </nav>

  <section class="panel on" data-panel="overview">
    <div class="grid2">
      <div>
        <p class="desc"><b>OXR = Optical Everything Recognition（光学万物识别）</b>。传统 OCR 只识别文字；OXR 把整份文档解析成结构化数据：标题、正文、表格、公式、图片、代码块、化学式、化学结构等 <b>13 类元素</b>，同时输出 <b>布局坐标</b> 与 <b>阅读顺序</b>，结果是 <b>Markdown</b> 或 <b>JSON</b>。</p>
        <p class="desc">SoMark 团队开源，从零预训练，<b>仅 1.3B 参数</b>；后训练阶段使用 <b>RSI（递归自我改进）闭环</b>，在 <b>olmOCR-Bench / OmniDocBench / DocParsingBench</b> 三榜同时第一，RTX PRO 6000 开源文档解析速度测试也排名第一。</p>
        <div class="grid3">
          <div class="stat"><b>#1 ×3</b><span>olmOCR-Bench 87.84<br>OmniDocBench 97.18<br>DocParsingBench 87.76</span></div>
          <div class="stat"><b>1.3B</b><span>参数规模<br>速度与精度兼顾</span></div>
          <div class="stat"><b>13 类</b><span>文档元素<br>均带 bounding box</span></div>
        </div>
        <div class="flow"><span>Layout Analysis</span><i>→</i><span>OXR Model</span><i>→</i><span>Recognition（13 类元素）</span><i>+</i><span>Reading Order</span><i>→</i><span>Markdown / JSON</span></div>
      </div>
      <div>
        <div class="grid2" style="grid-template-columns:1fr 1fr">
          <div class="feat"><b>三榜第一</b><span>olmOCR-Bench / OmniDocBench / DocParsingBench 同时 #1，表格解析优势明显。</span></div>
          <div class="feat"><b>1.3B 参数</b><span>小参数模型也能高精度：视频称“速度也快的不像话”。</span></div>
          <div class="feat"><b>13 类文档元素</b><span>从文本/标题/表格/公式到化学方程式、化学结构与代码块。</span></div>
          <div class="feat"><b>可插拔版面分析</b><span>Layout Analysis 独立模块，可替换自定义版面模型。</span></div>
          <div class="feat"><b>RSI 自我迭代</b><span>用真实文档找弱项，自动生成训练数据，无需人工标注问题所在。</span></div>
          <div class="feat"><b>Agent 友好输出</b><span>Markdown / JSON + 布局坐标，直接接 RAG、知识库与智能体。</span></div>
        </div>
        <div class="links">
          <code>github.com/SoMarkAI/OXR</code><code>somark.ai/oxr</code><code>huggingface.co/SoMarkAI/OXR-1.0</code>
        </div>
      </div>
    </div>
  </section>

  <section class="panel" data-panel="elements">
    <p class="desc">OXR 可识别 <b>13 类文档元素</b>（JSON 输出带 layout 坐标；页眉 / 页脚默认会被过滤，可按需开启）。点击任意元素查看输出格式：</p>
    <div class="elem-grid" id="elemGrid"></div>
    <div class="loop" id="elemTip">点击上方元素查看 JSON type 与输出格式。</div>
  </section>

  <section class="panel" data-panel="bench">
    <p class="desc">官方 README Benchmark leaderboards（2026-12 观察）：OXR-1.0 在三个文档解析榜单同时排名第一。</p>
    <div class="bench" id="benchWrap"></div>
    <div class="loop">数据来源：SoMarkAI/OXR README · three-benchmark-leaderboards-olm-main.png；完整复现方式见仓库 docs/benchmark.md。</div>
  </section>

  <section class="panel" data-panel="rsi">
    <p class="desc"><b>RSI（Recursive Self-Improvement，递归自我改进）</b>：文档解析有明确标准答案，适合让模型用真实文档寻找自身弱项，自动转换成下一轮训练数据——<b>无需人工标注问题所在</b>。</p>
    <div class="rsi">
      <div class="step on" data-step="0"><span class="no">01</span><b>预测与分类</b><span>对无标签真实文档：OXR 推理后由通用多模态模型分 Correct / Wrong / Uncertain；对同一页多次 rollout，分歧样本进入 Uncertain，高分歧样本加缩放 / 模糊 / 压缩扰动。</span></div>
      <div class="step" data-step="1"><span class="no">02</span><b>归因与训练规划</b><span>通用模型对每个样本提出可能原因，相似原因聚类成规则 / 训练计划，定位数据分布弱区。</span></div>
      <div class="step" data-step="2"><span class="no">03</span><b>数据生成</b><span>按错误类型生成对抗样本，匹配参考风格与真实样本，回灌下一轮训练，形成闭环。</span></div>
    </div>
    <div class="loop" id="rsiTip">当前步骤：预测与分类 — 先用 rollout 与扰动把“错例 / 弱例”找出来。</div>
  </section>

  <section class="panel" data-panel="start">
    <div class="grid2">
      <div>
        <p class="desc"><b>免费 API（仅测试）</b>：免注册、有队列、稳定性不保证，官方不建议用于生产。</p>
        <div class="code">pip install somark
somark --base-url https://free-oxr.somark.ai/api/v1 --api-key dummy \\
  parse document.pdf --formats md,json --out ./parsed-output/</div>
        <p class="desc"><b>本地 Docker（推荐）</b>：Linux + NVIDIA GPU（CUDA 13.0），24GB 显存起步，≥48GB 推荐。</p>
        <div class="code">git clone https://github.com/SoMarkAI/OXR.git && cd OXR
hf download SoMarkAI/OXR-1.0 --local-dir ./models/OXR-1.0
docker build -f docker/Dockerfile.allinone -t oxr-1.0 .
docker run --rm --gpus all --ipc=host -p 127.0.0.1:8000:8000 \\
  -v "$PWD/models/OXR-1.0:/models/oxr-model:ro" oxr-1.0</div>
        <p class="desc">启动后打开 <code>http://localhost:8000/demo</code> 上传 PDF / 图片，查看原文、Markdown 预览、layout 框与阅读顺序；或调用 <code>/v1/parse/sync</code> 传 <code>output_formats=markdown / json</code>。</p>
      </div>
      <div>
        <dl class="kv">
          <dt>在线 Demo</dt><dd>free-oxr.somark.ai（镜像 free-oxr.somark.cn）</dd>
          <dt>模型权重</dt><dd>Hugging Face / ModelScope：OXR-1.0（BF16）</dd>
          <dt>运行环境</dt><dd>Linux · NVIDIA GPU · CUDA 13.0 · Python 3.12</dd>
          <dt>显存建议</dt><dd>24GB 起步（低并发）；≥48GB 推荐（长文档 / 高并发）</dd>
          <dt>输出格式</dt><dd>Markdown / JSON（含布局坐标与阅读顺序）</dd>
          <dt>生态兼容</dt><dd>兼容 SoMark API / somark-py / somark-js，改 baseURL 即可</dd>
        </dl>
        <div class="warn"><b>许可提示</b>：OXR Open Source License 基于 Apache 2.0 附加条款。合并融资或年收入超过 200 万美元需取得商业授权；对外提供产品或服务需显著显示 “Powered by SoMark OXR” 并链接 https://github.com/SoMarkAI/OXR ；个人与非商业研究豁免。</div>
      </div>
    </div>
  </section>

  <footer>OXR · SoMarkAI/OXR · 信息以官方仓库与 README 为准 · 原视频 @阿甘探AI 2026-10-27</footer>
</div>
<script>
(function(){
  var tabs=[].slice.call(document.querySelectorAll('.tab'));
  var panels=[].slice.call(document.querySelectorAll('.panel'));
  function activate(name){
    tabs.forEach(function(t){t.classList.toggle('on',t.dataset.tab===name)});
    panels.forEach(function(p){p.classList.toggle('on',p.dataset.panel===name)});
    if(name==='bench') requestAnimationFrame(function(){ renderBench(); });
  }
  tabs.forEach(function(t){t.addEventListener('click',function(){activate(t.dataset.tab)})});

  var elements=[
    ['Caption','说明文字','Plain text'],['Footnote','脚注','Plain text'],['Formula','数学公式','LaTeX'],
    ['Text','正文','Plain text'],['Footer','页脚','Plain text（默认过滤）'],['Header','页眉','Plain text（默认过滤）'],
    ['Figure','图片 / 图表','Image'],['Title','标题','Plain text'],['Table','表格','HTML / Markdown'],
    ['Stamp','印章','Plain text / Image'],['Chemical Equation','化学方程式','LaTeX（\\\\ce，mhchem）'],
    ['Code Block','代码块','Markdown code block'],['Chemical Structure','化学结构','SMILES / Image']
  ];
  var grid=document.getElementById('elemGrid');
  var tip=document.getElementById('elemTip');
  elements.forEach(function(e){
    var d=document.createElement('div');
    d.className='elem';
    d.innerHTML='<b>'+e[0]+'</b><span>'+e[1]+' · <code>'+e[0]+'</code></span><span>'+e[2]+'</span>';
    d.addEventListener('click',function(){
      [].slice.call(grid.children).forEach(function(x){x.classList.remove('on')});
      d.classList.add('on');
      tip.textContent='JSON type: '+e[0]+' · 中文: '+e[1]+' · 输出格式: '+e[2];
    });
    grid.appendChild(d);
  });

  var benchmarks=[
    {name:'olmOCR-Bench',rows:[['OXR-1.0',87.84],['Infinite-Parser2-Pro',87.60],['Chandra-OCR-2',85.80],['dots.ocr',83.90],['MinerU2.5-Pro',83.40]]},
    {name:'OmniDocBench',rows:[['OXR-1.0',97.18],['Next model',96.91],['Next model',96.83],['Next model',96.47],['Next model',96.34]]},
    {name:'DocParsingBench',rows:[['OXR-1.0',87.76],['PaddleOCR-VL-1.6',85.17],['dots.ocr',84.46],['FireRed-OCR',84.05],['Next model',83.13]]}
  ];
  var benchWrap=document.getElementById('benchWrap');
  function renderBench(){
    if(benchWrap.dataset.done) return;
    benchWrap.dataset.done='1';
    benchmarks.forEach(function(b){
      var t=document.createElement('div'); t.className='bench-title'; t.innerHTML=b.name+'<small>Overall score (%)</small>'; benchWrap.appendChild(t);
      var max=Math.max.apply(null,b.rows.map(function(r){return r[1]}));
      b.rows.forEach(function(r,idx){
        var row=document.createElement('div'); row.className='bar-row'+(idx===0?' me':'');
        row.innerHTML='<span class="bar-label">'+r[0]+'</span><span class="bar-track"><span class="bar-fill" data-w="'+Math.round(r[1]/max*100)+'"></span></span><span class="bar-val">'+r[1].toFixed(2)+'</span>';
        benchWrap.appendChild(row);
      });
    });
    setTimeout(function(){[].slice.call(document.querySelectorAll('.bar-fill')).forEach(function(f){f.style.width=f.dataset.w+'%'})},50);
  }
  var steps=[].slice.call(document.querySelectorAll('.step'));
  var rsiTip=document.getElementById('rsiTip');
  var tips=[
    '当前步骤：预测与分类 — 先用 rollout 与扰动把“错例 / 弱例”找出来。',
    '当前步骤：归因与训练规划 — 通用模型逐样本归因，相似原因聚类成训练计划。',
    '当前步骤：数据生成 — 按错误类型生成对抗样本，回流训练形成闭环。'
  ];
  steps.forEach(function(s){s.addEventListener('click',function(){
    steps.forEach(function(x){x.classList.remove('on')}); s.classList.add('on');
    rsiTip.textContent=tips[+s.dataset.step];
  })});
})();
</script>
</body>
</html>`;
}

const COVER_HTML = buildScreenshotCover({
  imagePath: path.join(ASSET_DIR, 'oxr-leaderboards.jpg'),
  imagePosition: 'center',
  kicker: 'SOMARKAI / OXR · OPEN SOURCE DOCUMENT PARSING',
  titleHtml: 'OXR<br><em>文档解析新物种</em>',
  subtitle:
    '1.3B 参数拿下三榜第一：把 PDF / 图片变成 Markdown / JSON，还能输出布局坐标与 13 类文档元素。',
  tags: [
    { label: '三榜第一', value: 'olmOCR / OmniDocBench / DocParsing' },
    { label: '1.3B', value: '参数' },
    { label: '13 类', value: '文档元素' },
    { label: 'RSI', value: '自我迭代闭环' }
  ],
  footerLeft: 'OPEN SOURCE · GITHUB.COM/SOMARKAI/OXR',
  footerRight: '视频来源 @阿甘探AI · 2026-10-27',
  accent: '#f59e0b',
  shade: 'rgba(5,7,14,.95)'
});

export { SCREENSHOTS, SHOTS, buildHtmlDemo, COVER_HTML };

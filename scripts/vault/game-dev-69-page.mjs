/**
 * 拆解 69 个爆款小游戏：3 个让人上瘾的界面细节（自包含 HTML）
 */
import { SOURCE_URL, TITLE, SUMMARY, TAGS, PROMPTS, LINKS } from './game-dev-69-data.mjs';
import { esc, shell, promptCards, linkCards, stepList } from './game-dev-page-shell.mjs';

function build69TipsPage() {
  const tabs = [
    {
      id: 'core',
      label: '核心看点',
      html: `<div class="callout"><b>一句话：</b>很多爆款小游戏的沉迷不是玩法多复杂，而是界面交互在悄悄引导多巴胺：<b>92% 进度条 + 拇指黄金扇形区 + 150ms 三段式爽感闭环</b>。</div>
<div class="grid g3">
  <article class="card"><div class="num">DETAIL 01 · 92%</div><h3>蔡格尼克进度条</h3><p>进度条卡在 92% 左右，配「再来一局」按钮；未完成执念让玩家下意识点下一局。</p></article>
  <article class="card"><div class="num">DETAIL 02 · 15°~35°</div><h3>拇指黄金扇形区</h3><p>低优先级按钮放左上角，赚钱 / 关键按钮放右下拇指热区；按钮尺寸「普通 vs 强化」。</p></article>
  <article class="card"><div class="num">DETAIL 03 · 150ms</div><h3>三段式爽感闭环</h3><p>0–50ms 按钮压缩回弹 → 50–130ms 金币沿贝塞尔曲线飞向顶栏 → 130–150ms 图标放大 ×1.2 + 音调升高。</p></article>
</div>
<div class="card"><h3>150ms 时间轴</h3>
  <div class="progress-track" style="height:26px"><i style="width:100%"></i><span>0–50ms 按压回弹 · 50–130ms 金币飞行 · 130–150ms 图标 ×1.2 + 音效</span></div>
  <p class="muted">视频把奖励动画放慢 100 倍拆开：先确认「点到了」，再把奖励运到顶栏，最后用图标放大 + 数字滚动 + 音调逐次升高给大脑发奖励。</p>
</div>`
    },
    {
      id: 'details',
      label: '三个细节拆解',
      html: `<div class="card"><h3>① 进度条卡在 92%（蔡格尼克效应）</h3>
<p>进度条接近满但没满，画面停在胜利 / 结算界面：奖励开箱、宝箱、再来一局按钮都在眼前，进度条却差一格。人对未完成的事念念不忘，于是下意识点「再来一局」。</p>
${stepList([
        '进度条留一个可见但很小的缺口（示例 92%）',
        '结算 / 奖励界面不要遮住「差一点」的进度反馈',
        '把「再来一局」放在同一视觉焦点内',
        '缺口要真实可达成，下一局真的能补上——不做假进度欺骗'
      ])}</div>
<div class="card"><h3>② 拇指黄金扇形区（按解剖学摆按钮）</h3>
<p>竖屏单手操作时，拇指自然扫过屏幕右下方的扇形热区（视频标注 15%~35%）。不赚钱 / 低优先级按钮放左上角；赚钱 / 关键行动放右下角拇指热区。</p>
${stepList([
        '低优先级 / 不赚钱的按钮 → 左上角或拇指够不着的位置',
        '赚钱 / 关键按钮（领取、购买、再来一局、开始）→ 右下角 15°~35° 黄金扇形区',
        '按钮尺寸分级：「普通」vs「强化」，主按钮更大、更靠近拇指',
        '单手握住时拇指不用挪窝就能点到关键按钮',
        '用不同机型轮廓核对拇指热区（跨机型适配）'
      ])}</div>
<div class="card"><h3>③ 150ms 三段式爽感闭环</h3>
<div class="grid g3">
  <div class="mini"><div class="num">0–50ms</div><h4>按压反馈</h4><p>点击「领取」，按钮压缩回弹，先确认「我点到了」。</p></div>
  <div class="mini"><div class="num">50–130ms</div><h4>金币飞行</h4><p>金币（示例 ×1000）沿贝塞尔曲线飞向顶栏，把奖励从点击点运到账户。</p></div>
  <div class="mini"><div class="num">130–150ms</div><h4>数值与图标爆发</h4><p>顶栏图标瞬间放大 ×1.2、数字滚动（示例 28,980）、音调逐次升高。</p></div>
</div>
<p style="margin-top:8px">关键不是某一个动画，而是三段时间咬合：按压 → 飞行 → 顶栏结算全部在 150ms 内完成；音效跟着金币到达逐次升高，形成「叮叮叮」奖励感。</p></div>`
    },
    {
      id: 'ai',
      label: 'AI 开发（Codex + GamRef）',
      html: `<div class="grid g2">
  <article class="card"><h3>只让 AI 写 → 死板的网页布局</h3>
    <p>视频展示：Game / 通关 / 结算 50% / 按钮 Cancel，点了「没反应…」——看起来像网页而不是游戏。</p>
    <div class="mock"><div class="screen saas"><div class="btn">Game</div><div class="btn">通关</div><div class="btn">Cancel</div><div style="font-size:10px;color:#6b7280">没反应… / 结算 50%</div></div></div>
  </article>
  <article class="card"><h3>Codex + GamRef MCP → 游戏开发技能库</h3>
    <p>先给 Codex 挂上 GamRef MCP：新建项目「小游戏」→ 正在挂载 MCP → GamRef MCP 已连接 → 游戏开发技能库已安装。</p>
    <div class="code-wrap"><button class="copy" type="button">复制</button><pre class="code">> 新建项目：小游戏
> 正在挂载 MCP …
✓ GamRef MCP 已连接
✓ 游戏开发技能库已安装
> 做一个结算页
→ 调用 GamRef MCP
✓ UI 布局骨架</pre></div>
  </article>
</div>
<div class="card"><h3>可调用的能力</h3>
  <div class="pill-row"><span class="pill hot">结算界面</span><span class="pill hot">按钮弹簧回弹</span><span class="pill">UI 布局骨架</span><span class="pill">跨机型拇指热区</span><span class="pill">游戏 UI 质感</span></div>
  <p style="margin-top:8px">把 3 个上瘾细节写成验收清单，交给 Codex + GamRef MCP 生成后再按清单检查，比只说「做个好看的游戏 UI」可靠得多。</p>
</div>`
    },
    { id: 'prompt', label: '提示词', html: promptCards(PROMPTS) },
    {
      id: 'source',
      label: '来源',
      html: `<div class="callout">${esc('@Renzo AI · 2026-12-16 · 01:22 · 第 2 集')}</div>${linkCards(LINKS)}`
    }
  ];
  return shell({
    title: TITLE,
    accent: '#f472b6',
    accent2: '#fbbf24',
    kicker: 'GAME DEV · 69 MINI GAMES 08 / 08',
    heading: '拆解 69 个爆款小游戏：<em>3 个上瘾细节</em>',
    sub: SUMMARY,
    meta: ['@Renzo AI', '2026-12-16 · 01:22 · 第 2 集'],
    tags: TAGS,
    stats: [
      ['69', '款跑量小游戏复盘'],
      ['92%', '进度条卡点'],
      ['15°~35°', '拇指黄金扇形区'],
      ['150ms', '三段式爽感闭环']
    ],
    keypoints: [
      '<b>① 92% 进度条：</b>蔡格尼克效应——差一点就满，配「再来一局」让玩家下意识开下一局。',
      '<b>② 拇指黄金扇形区：</b>不赚钱的按钮放左上角，赚钱 / 关键按钮放右下角 15°~35°；按钮尺寸分普通 / 强化。',
      '<b>③ 150ms 三段式：</b>0–50ms 按钮压缩回弹 → 50–130ms 金币沿贝塞尔曲线飞向顶栏 → 130–150ms 图标放大 ×1.2 + 音调升高。',
      '<b>AI 开发：</b>Codex 挂 GamRef MCP，调用结算界面 / 按钮回弹 / UI 布局骨架，别再生成死板网页。'
    ],
    tabs
  });
}

export { build69TipsPage };

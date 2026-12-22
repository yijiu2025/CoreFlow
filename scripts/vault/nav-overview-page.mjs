/**
 * 底部导航动效导航页（自包含 HTML，零外部请求）
 */
import { EFFECTS, EFFECT_KEYS, VIDEO_NOTE } from './nav-effects-data.mjs';
import { NAV_ENTRIES, NAV_MORE_TYPES, NAV_PROMPTS, NAV_LINKS } from './nav-overview-data.mjs';
import { esc, shell, promptCards, linkCards } from './game-dev-page-shell.mjs';

const MINI_CSS = `
.mini-stage{height:78px;display:grid;place-items:center;border-radius:11px;border:1px solid rgba(255,255,255,.08);background:radial-gradient(circle at 50% 0%,rgba(255,255,255,.07),transparent 65%),#0b111d;overflow:hidden}
.mini-nav{position:relative;width:176px;height:36px;border-radius:999px;background:#f6f2ea;display:flex;align-items:center;padding:4px;gap:2px;box-shadow:0 6px 14px -8px rgba(0,0,0,.8)}
.mini-nav span.d{flex:1;display:grid;place-items:center;height:28px;border-radius:999px;color:#5a6273;font-size:9px;font-weight:700;position:relative;z-index:1}
.mini-nav.dark{background:#141a28;border:1px solid rgba(255,255,255,.14)}
.mini-nav.dark span.d{color:#aebbd4}
.m-ball{position:absolute;top:4px;left:4px;width:28px;height:28px;border-radius:50%;background:#0f1422;border:2px solid #ff7a1a;z-index:2;animation:navBall 2.2s cubic-bezier(.34,1.56,.64,1) infinite}
@keyframes navBall{0%,15%{transform:translate(0,0)}50%{transform:translate(80px,-14px)}85%,100%{transform:translate(132px,0) scale(1.08,.88)}}
.m-exp{position:absolute;top:4px;left:4px;width:44px;height:28px;border-radius:999px;background:linear-gradient(135deg,#f4c96f,#e2a13e);z-index:0;animation:navExp 2.2s cubic-bezier(.16,1,.3,1) infinite alternate}
@keyframes navExp{0%{transform:translateX(0);width:44px}100%{transform:translateX(86px);width:54px}}
.mini-nav.exp span.d:nth-child(2){color:#2a1c08;z-index:2}
.mini-nav.sf{background:#141a28;border:1px solid rgba(255,255,255,.14);overflow:hidden}
.m-line{position:absolute;height:1.6px;background:#a78bfa;border-radius:999px;z-index:2}
.m-line.top{top:4px;left:4px;width:38px;animation:navTop 2.2s cubic-bezier(.16,1,.3,1) infinite}
.m-line.bot{bottom:4px;left:4px;width:38px;animation:navBot 2.2s cubic-bezier(.16,1,.3,1) infinite}
@keyframes navTop{0%,15%{transform:translateX(0);opacity:1}55%,100%{transform:translateX(88px);opacity:1}}
@keyframes navBot{0%,15%{transform:translateX(0);opacity:1}55%,100%{transform:translateX(88px);opacity:1}}
.m-frame{position:absolute;top:3px;left:4px;width:40px;height:30px;border:1.4px solid #a78bfa;border-radius:8px;z-index:1;opacity:0;animation:navFrame 2.2s ease infinite}
@keyframes navFrame{0%,45%{transform:translateX(0);opacity:0}60%,90%{transform:translateX(88px);opacity:1}100%{transform:translateX(88px);opacity:0}}
.mini-nav.flip{background:transparent;border:0;padding:0;gap:6px;box-shadow:none}
.m-fliptile{flex:1;height:32px;border-radius:8px;display:grid;place-items:center;font-size:9px;font-weight:800;color:#3a4150;background:linear-gradient(180deg,#f8f4ec,#e8e1d5);transform-origin:center;animation:navFlip 2.4s cubic-bezier(.16,1,.3,1) infinite}
@keyframes navFlip{0%,15%{transform:rotateX(0deg);background:#f8f4ec;color:#3a4150}45%,85%{transform:rotateX(180deg);background:#f2bf55;color:#2a1c08}100%{transform:rotateX(0deg);background:#f8f4ec;color:#3a4150}}
.m-bubble{position:absolute;top:-19px;left:50%;transform:translateX(-50%);padding:2px 7px;border-radius:999px;background:#1b2230;color:#fff;font-size:8px;font-weight:700;white-space:nowrap;animation:navBubble 2.2s ease infinite}
.m-zoom{display:inline-grid;place-items:center;width:26px;height:26px;border-radius:50%;background:#e7a53d;color:#2a1c08;animation:navZoom 2.2s ease infinite}
@keyframes navBubble{0%,100%{opacity:.35;transform:translate(-50%,4px)}45%,65%{opacity:1;transform:translate(-50%,0)}}
@keyframes navZoom{0%,100%{transform:scale(1)}45%,65%{transform:scale(1.35) translateY(-3px)}}
.m-arrow{width:22px;height:22px;border-radius:50%;border:2px solid #ff7a7a;display:grid;place-items:center;color:#ff7a7a;font-size:11px;font-weight:800;animation:navTopArrow 2.2s ease infinite}
@keyframes navTopArrow{0%,100%{transform:translateY(5px);opacity:.55}45%,65%{transform:translateY(-3px);opacity:1}}
@media(prefers-reduced-motion:reduce){.mini-nav *{animation:none!important}}
`;

function miniPreview(key) {
  if (key === 'ball-drop') {
    return `<div class="mini-nav"><span class="d">⌂</span><span class="d">◎</span><span class="d">▱</span><span class="d">◯</span><span class="m-ball"></span></div>`;
  }
  if (key === 'expanding-tab') {
    return `<div class="mini-nav exp"><span class="m-exp"></span><span class="d">⌂</span><span class="d">发现</span><span class="d">▱</span><span class="d">◯</span></div>`;
  }
  if (key === 'split-frame') {
    return `<div class="mini-nav sf"><span class="d">⌂</span><span class="d">◎</span><span class="d">▱</span><span class="d">◯</span><span class="m-frame"></span><span class="m-line top"></span><span class="m-line bot"></span></div>`;
  }
  if (key === 'flip-tab') {
    return `<div class="mini-nav flip"><span class="m-fliptile">⌂</span><span class="m-fliptile" style="animation-delay:.2s">◎</span><span class="m-fliptile" style="animation-delay:.4s">▱</span><span class="m-fliptile" style="animation-delay:.6s">◯</span></div>`;
  }
  if (key === 'swipe-zoom') {
    return `<div class="mini-nav" style="overflow:visible"><span class="d">⌂</span><span class="d"><span class="m-zoom">◎</span></span><span class="d">▱</span><span class="d">◯</span><span class="m-bubble">发现</span></div>`;
  }
  return `<div class="mini-nav dark"><span class="d">⌂</span><span class="d">◎</span><span class="d">▱</span><span class="d">◯</span><span class="m-arrow">↑</span></div>`;
}

function navPanel() {
  return `<div class="callout"><b>6 种模式 · 一种一个条目：</b>点击「打开条目」进入对应 vault 详情页看完整交互演示、动效参数、对比、验收清单与增强提示词。</div>
<div class="grid g3">${EFFECT_KEYS.map(k => {
    const e = EFFECTS[k];
    const n = NAV_ENTRIES[k];
    return `<article class="card" style="display:flex;flex-direction:column;gap:6px">
  <div class="mini-stage">${miniPreview(k)}</div>
  <div class="num">${e.no} / 06 · ${esc(e.en)}</div>
  <h3 style="margin:0">${esc(e.slug)}</h3>
  <p style="margin:0">${esc(e.summary)}</p>
  <p class="muted" style="margin:0">时长 ${esc(e.motion.duration)} · ${esc(e.motion.easing)}</p>
  <p style="margin:0;color:#cbd8ec"><b>适合：</b>${esc(n.scenario)}</p>
  <div class="pill-row" style="margin-top:auto"><a class="tag accent" href="../item/${esc(n.publicId)}" target="_top">打开条目 →</a><span class="tag">${esc(e.motion.trigger)}</span></div>
</article>`;
  }).join('')}</div>`;
}

function guidePanel() {
  return `<div class="callout"><b>怎么选：</b>先看你的核心诉求，再看「不适合」避免踩坑。6 种模式都来自同一支视频，能力对等，差别在反馈语义与使用场景。</div>
<div class="table-wrap"><table>
<thead><tr><th>你的需求</th><th>推荐模式</th><th>适合场景</th><th>不适合</th><th>条目</th></tr></thead>
<tbody>${EFFECT_KEYS.map(k => {
    const e = EFFECTS[k];
    const n = NAV_ENTRIES[k];
    return `<tr><td><b>${esc(n.pick)}</b></td><td><b>${esc(e.slug)}</b><br><span class="muted">${esc(e.en)}</span></td><td>${esc(n.scenario)}</td><td>${esc(n.avoid)}</td><td><a href="../item/${esc(n.publicId)}" target="_top">打开 →</a></td></tr>`;
  }).join('')}</tbody>
</table></div>
<div class="grid g2">
  <article class="card"><h3>一句话决策树</h3>
    <p>想要<b>点击的落点与回弹</b> → 弹球落槽；<br>想让<b>当前页名称常显</b> → 伸缩展签；<br>想要<b>深色科技 / 编辑感</b> → 双线合框；<br>想要<b>机械 / 复古 / 游戏化</b> → 机械翻牌；<br>想在<b>手机端拖动预览</b> → 滑动放大；<br>想给<b>长列表加回顶</b> → 再点回顶。</p>
  </article>
  <article class="card"><h3>共同的无障碍与降级</h3>
    <p>所有模式都要求：点击当前项不重复触发、连点不堆积动画、支持键盘左右键、当前项 aria-current="page"、prefers-reduced-motion 时关闭位移 / 翻转 / 缩放只保留直接切换。</p>
  </article>
</div>`;
}

function moreTypesPanel() {
  const groups = [...new Set(NAV_MORE_TYPES.map(t => t.group))];
  const cards = groups
    .map(
      g => `<div class="card"><h3>${esc(g)}</h3><div class="grid g2">${NAV_MORE_TYPES.filter(t => t.group === g)
        .map(
          t => `<article class="mini">
  <div class="num">${esc(t.no)} · ${esc(t.en)}</div>
  <h4>${esc(t.name)}</h4>
  <p>${esc(t.desc)}</p>
  <p style="margin-top:5px;color:#9fb0c8"><b>适合：</b>${esc(t.fit)}</p>
  <p style="margin-top:3px;color:#d9a5ad"><b>避免：</b>${esc(t.avoid)}</p>
  ${t.refs.length ? `<div class="pill-row">${t.refs.map(r => `<a class="tag" href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">${esc(r.label)} ↗</a>`).join('')}</div>` : ''}
</article>`
        )
        .join('')}</div></div>`
    )
    .join('');
  return `<div class="callout"><b>6 种视频模式是「动效做法」，这里是「结构与交互类型」。</b>两者可以叠加：例如浮动胶囊 + 弹球落槽、标准固定导航 + 徽标、可横滑标签栏 + 自适应 Navigation Rail。</div>
${cards}
<div class="card"><h3>组合速查</h3>
  <ul style="margin:6px 0 0;padding-left:18px;display:grid;gap:5px;font-size:11.5px;color:#b9c6dc;line-height:1.7">
    <li><b>默认稳妥：</b>标准固定导航 + 6 种视频动效任选其一。</li>
    <li><b>内容沉浸：</b>浮动胶囊导航 + 滑动放大 / 再点回顶。</li>
    <li><b>有明确第一动作：</b>中心凸起 FAB / 缺口底栏 + 徽标 / 状态点。</li>
    <li><b>入口多于 5 个：</b>可横滑标签栏 / 更多收纳 + 自适应 Navigation Rail。</li>
    <li><b>视觉皮肤：</b>玻璃拟态 / 分段胶囊 / 滑动指示器可叠在任意结构上，但要检查对比度与低端设备降级。</li>
  </ul>
</div>`;
}

function paramsPanel() {
  return `<div class="callout"><b>参数对比：</b>时长 / 延迟 / 缓动 / 触发 / 变化属性 / 降级，一表看清 6 种模式的节奏差异。</div>
<div class="table-wrap"><table>
<thead><tr><th>模式</th><th>时长 / 延迟</th><th>缓动</th><th>触发</th><th>变化属性</th><th>降级</th></tr></thead>
<tbody>${EFFECT_KEYS.map(k => {
    const e = EFFECTS[k];
    return `<tr><td><b>${esc(e.slug)}</b><br><span class="muted">${esc(e.en)}</span></td><td>${esc(e.motion.duration)}<br><span class="muted">${esc(e.motion.delay)}</span></td><td><code>${esc(e.motion.easing)}</code></td><td>${esc(e.motion.trigger)}</td><td>${esc(e.motion.transform)}</td><td>${esc(e.motion.reducedMotion)}</td></tr>`;
  }).join('')}</tbody>
</table></div>`;
}

function promptsPanel() {
  const items = [
    ...NAV_PROMPTS,
    ...EFFECT_KEYS.map(k => ({
      title: `${EFFECTS[k].slug} · 视频原版提示词`,
      prompt: EFFECTS[k].prompt,
      hint: '按视频画面原文录入，可直接复制'
    }))
  ];
  return promptCards(items);
}

function sourcePanel() {
  return `<div class="callout">${esc(VIDEO_NOTE)} · 6 个条目均已重写 / 修复交互演示。</div>
${linkCards(NAV_LINKS)}
<div class="card"><h3>本次重写 / 修复清单</h3>
  <ul style="margin:6px 0 0;padding-left:18px;display:grid;gap:5px;font-size:11.5px;color:#b9c6dc;line-height:1.7">
    <li>全部 6 个演示：初始页面状态正确显示首屏内容（修复空白渐变图）。</li>
    <li>弹球落槽：修复 active 项误套橙色胶囊、目标图标显示 undefined 的问题。</li>
    <li>双线合框：修复目标图标被整块填色成圆点的问题，改为描边 + 淡色底。</li>
    <li>机械翻牌：重写为稳定的 3D 翻牌，修复翻回时被旧动画锁在 90° 的半截翻牌。</li>
    <li>滑动放大：用真实 Pointer Events 验证拖动预览、松手切页、拖出取消。</li>
    <li>再点回顶：修复切换标签后箭头失效，进度环按实际回滚距离计算，手动滑动立即打断。</li>
  </ul>
</div>`;
}

function buildNavOverviewPage() {
  const tabs = [
    { id: 'nav', label: '导航（6 种模式）', html: navPanel() },
    { id: 'guide', label: '选型指南', html: guidePanel() },
    { id: 'more', label: '更多类型（12 种）', html: moreTypesPanel() },
    { id: 'params', label: '参数对比', html: paramsPanel() },
    { id: 'prompts', label: '提示词', html: promptsPanel() },
    { id: 'source', label: '来源与说明', html: sourcePanel() }
  ];
  return shell({
    title: '底部导航动效导航：6 种动效 + 12 种扩展类型',
    accent: '#ff9f43',
    accent2: '#38bdf8',
    kicker: 'BOTTOM NAVIGATION · GUIDE 00 / 06',
    heading: '底部导航<em>动效导航</em>',
    sub: '6 种视频动效 + 12 种扩展类型：弹球落槽 / 伸缩展签 / 双线合框 / 机械翻牌 / 滑动放大 / 再点回顶，以及标准固定导航、浮动胶囊、中心 FAB、可横滑标签栏、自适应 Rail 等。',
    meta: ['@林逸AIGC', '2026-12-13 · 04:27'],
    tags: ['底部导航', '导航动效', 'Tab Bar', '导航', '更多类型'],
    stats: [
      ['6', '种视频动效'],
      ['12', '种扩展类型'],
      ['6', '个独立条目'],
      ['4:27', '原视频时长']
    ],
    keypoints: [
      '<b>6 种视频动效：</b>弹球落槽 / 伸缩展签 / 双线合框 / 机械翻牌 / 滑动放大 / 再点回顶，每个条目可直达完整演示与提示词。',
      '<b>12 种扩展类型：</b>标准固定导航、浮动胶囊、中心凸起 FAB / 缺口底栏、可横滑标签栏、底部应用栏、自适应 Navigation Rail、分段胶囊、中心展开菜单、徽标、手势横滑、玻璃拟态、更多收纳。',
      '<b>选型不踩坑：</b>每种类型都写了适合与避免场景，并与 6 种动效自由组合。',
      '<b>6 个交互演示已重写并适配 iframe：</b>紧凑双栏布局、风景插画首屏、底部导航完整可见；弹球图标、双线合框、翻牌 3D、滑动预览、回顶进度环均验证通过。'
    ],
    tabs,
    extraCss: MINI_CSS
  });
}

export { buildNavOverviewPage };

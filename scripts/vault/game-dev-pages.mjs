/**
 * 游戏开发条目 + 汇总条目的自包含 HTML 交互页面
 */
import {
  SKILL_CATEGORIES,
  SKILL_CATALOG,
  TUTORIAL_GROUPS,
  TOOL_MATRIX
} from './game-dev-catalog.mjs';
import {
  ENTRY_UPDATES,
  SOURCE_LINKS,
  SUMMARY_PROMPTS,
  SUMMARY_LINKS
} from './game-dev-summary-data.mjs';
import { esc, shell, codeBlock, promptCards, linkCards, stepList } from './game-dev-page-shell.mjs';

const SOURCE_BY_PID = Object.fromEntries(SOURCE_LINKS.map(s => [s.vaultPublicId, s]));

function sourceTab(publicId) {
  const s = SOURCE_BY_PID[publicId];
  const links = ENTRY_UPDATES[publicId]?.links || [];
  return `<div class="callout">来源：<b>${esc(s?.title || '')}</b> · @${esc(s?.author || '')} · ${esc(s?.date || '')} · ${esc(s?.type || '')}${s?.duration ? ' · ' + esc(s.duration) : ''}</div>${linkCards(links)}`;
}

/* ── 01｜12 款游戏开发 Skill（已在原条目详细页，汇总页可引用） ───────── */

/* ── 02｜awesome-gamedev-agent-skills 77+ ─────────────────────────── */

function pageAwesomeSkills() {
  const patch = ENTRY_UPDATES.mWBuUu8E1Ntn;
  const engines = ['Godot', 'Unity', 'Unreal', 'Phaser', 'Roblox', 'Ebitengine', 'PixiJS', 'three.js', 'Bevy', 'pygame', 'LÖVE', 'Defold'];
  const categories = [
    ['godot-2d-movement', '角色移动', 'Godot 2D 角色跑跳、平台跳跃'],
    ['level-design', '关卡设计', '布局、节奏、难度曲线'],
    ['game-ai', '敌人行为', '敌人 AI 与状态机'],
    ['save-systems', '存档系统', '本地 / 云端存档、槽位与迁移'],
    ['game-feel', '打击感', '命中停顿、震动、粒子与音效反馈'],
    ['create-game-assets', '游戏素材', '角色、道具与场景素材']
  ];
  const tabs = [
    {
      id: 'core',
      label: '核心看点',
      html: `<div class="callout">仓库：<b>awesome-gamedev-agent-skills</b> — “Game-dev skills for your AI coding agent. Build any game, in any engine.”<br>视频发布时 <b>77 个 Skill</b>；GitHub 当前约 <b>82 个</b>，持续更新。</div>
<div class="grid g3">${categories
        .map(
          ([n, t, d], i) => `<article class="mini"><div class="num">0${i + 1} · ${esc(n)}</div><h4>${esc(t)}</h4><p>${esc(d)}</p></article>`
        )
        .join('')}</div>
<div class="card"><h3>只说想做什么，Skill 自己找</h3>
<div class="flow">
  <div class="node"><b>① 识别游戏引擎</b><span>检测到 project.godot → Godot</span></div><div class="arrow">→</div>
  <div class="node"><b>② 理解当前任务</b><span>“给角色加二段跳” → 角色移动 + 平台跳跃</span></div><div class="arrow">→</div>
  <div class="node"><b>③ 加载对应 Skill</b><span>只加载相关 Skill，避免上下文过载</span></div>
</div></div>
<div class="card"><h3>支持 12 种引擎</h3><div class="pill-row">${engines.map(e => `<span class="pill">${esc(e)}</span>`).join('')}</div></div>
<div class="card"><h3>先做可玩原型，再一步步完善</h3>
<div class="flow">
  <div class="node"><b>01 灰盒原型</b><span>先验证核心循环与手感</span></div><div class="arrow">→</div>
  <div class="node"><b>02 玩法打磨</b><span>关卡 / 敌人 / 反馈</span></div><div class="arrow">→</div>
  <div class="node"><b>03 继续迭代</b><span>素材 / UI / 内容扩展</span></div>
</div></div>`
    },
    {
      id: 'howto',
      label: '使用教程',
      html: `<div class="card"><h3>4 步用起来</h3>${stepList([
        '<b>告诉 AI 项目和目标</b>：引擎是 Godot / Unity / Web，当前任务是什么（例如“给角色加二段跳”）。',
        '<b>先走 router</b>：让 AI 识别引擎与任务，只选 1–3 个相关 Skill，不要一次加载全部。',
        '<b>做灰盒原型</b>：先实现移动、碰撞、得分、失败与重开，用 prototype-fast 跑通核心循环。',
        '<b>再补打磨项</b>：按卡点补 level-design / game-ai / game-feel / create-game-assets，改完立刻试玩。'
      ])}</div>
      <div class="callout"><b>可复制提示词：</b>请用 awesome-gamedev-agent-skills 的 router 分析我的项目：引擎是 {Godot / Unity / Web}，目标玩法是 {一句话玩法}。按「识别引擎 → 拆解任务 → 加载 1–3 个相关 Skill」执行，先用灰盒原型做出核心循环，再列出 3 个后续打磨点。</div>
      <div class="card"><h3>注意</h3><p class="muted">1. 视频发布时 77 个 Skill，仓库会持续新增，以 GitHub README 为准；<br>2. Skill 的引擎版本要对齐项目版本，避免混用不兼容实现；<br>3. 安装前在 skills.sh / GitHub 查看来源与安全审计。</p></div>`
    },
    { id: 'prompt', label: '提示词', html: promptCards(patch.prompts) },
    { id: 'source', label: '来源与仓库', html: sourceTab('mWBuUu8E1Ntn') }
  ];
  return shell({
    title: 'AI 做游戏：77+ 游戏开发 Skill 开源合集',
    accent: '#ff8a3d',
    accent2: '#ffd166',
    kicker: 'GAME DEV · SKILL KIT 02 / 08',
    heading: 'AI 做游戏：<em>77+ 游戏开发 Skill</em> 开源合集',
    sub: 'awesome-gamedev-agent-skills：把角色移动、关卡、敌人 AI、存档、打击感、素材拆成对应 Skill；Skill Router 按引擎与任务自动匹配。',
    meta: ['@大豪老师（AI版）', '2026-11-05 · 00:47'],
    tags: ['游戏开发', 'Skill', '开源合集'],
    stats: [
      ['77', '视频发布时 Skill 数'],
      ['≈82', 'GitHub 当前 Skill 数'],
      ['12', '支持游戏引擎'],
      ['6', '视频展示的高频卡点']
    ],
    keypoints: [
      '<b>77 个游戏开发 Skill 打包开源</b>（仓库现约 82 个），覆盖移动 / 关卡 / 敌人 / 存档 / 打击感 / 素材。',
      '<b>Skill Router</b>：只说想做什么，根据引擎（project.godot → Godot）和任务自动选 Skill。',
      '<b>12 种引擎</b>：Godot / Unity / Unreal / Phaser / Roblox / Ebitengine / PixiJS / three.js / Bevy / pygame / LÖVE / Defold。',
      '<b>prototype-fast</b>：灰盒原型 → 玩法打磨 → 继续迭代。'
    ],
    tabs
  });
}

/* ── 03｜爆款小游戏的三层上瘾机关 ───────────────────────────────── */

function pageAddiction() {
  const patch = ENTRY_UPDATES.L2_6rEmI3EUF;
  const games = [
    {
      n: '羊了个羊',
      code: 'Buffer[7]',
      point: '20+ 层暗牌遮挡，栈满即死局，近失卡点 90%',
      detail: '表层明牌诱饵 vs 深坑暗牌盲盒；15+ 花色盲抽；7 格卡槽塞满异色溢出暴毙；凑齐 3 张同图案清栈释放槽位。'
    },
    {
      n: '解压打毛线',
      code: 'SparePeg[3]',
      point: '立体缠绕压线，极限窄暂存轴，抽杂线秒锁死',
      detail: '治愈毛线皮（感官柔和化）+ 80% 内层线头被交叉压住；备用空轴砍半仅 2~5 孔位；抽杂线秒锁死。'
    },
    {
      n: '沙画消消',
      code: 'Queue[6] + g↓',
      point: '传送带三合一，流沙重力坍塌，实时碎最优解',
      detail: '流沙重力截面动态改写底色（上层红/蓝/绿沙，最底层黄沙优先消除）；三桶合一 200×3；黄桶 600 省 2 槽；底层抽走上层滑落改写接触面。'
    },
    {
      n: '合成大西瓜',
      code: 'RigidBody2D',
      point: '圆形滚动挤压，红线高度上限，半瓜卡小果',
      detail: '水果按刚体滚动挤压；越过红线失败；半瓜卡小果造成几何隔离死局。'
    },
    {
      n: '箭了又箭',
      code: 'DAG + HP[3]',
      point: '有向无环图，弹回扣 3 滴血，倒计时施压',
      detail: 'hasCycle()=false 保证 100% 有解；点错变红退回原位碰撞弹回；9×12 点阵拐弯折线制造追踪错觉；3 滴血 + 00:18 倒计时。'
    }
  ];
  const formulas = [
    ['入口层', '单指输入 + 熵减反馈', '砍掉教程弹窗与复杂按键，每次点击在 <150ms 内消除视觉混乱，3 秒建立爽感。', 'Tap() → Entropy ↓'],
    ['架构层', '窄缓冲区 + 单一扰动', '容量 3~7 格，且只配 1 种动态变量（遮挡 / 流沙重力 / 刚体滚动），防大脑宕机。', 'Buffer[3..7] + 1 Chaos'],
    ['底线层', '逆向/DAG 可解底线', '逆向铺牌或无环图保证 100% 有解——让玩家输了怪自己贪心，不骂暗改概率。', '100% Solvable ✓']
  ];
  const tabs = [
    {
      id: 'layers',
      label: '三层总览',
      html: `<div class="callout">五款游戏剥开糖衣，底层是同一套「三层上瘾机关」：<b>① 3 秒视觉熵减 → ② 极窄缓冲区死锁 → ③ 90% 近失卖扩容券</b>。</div>
<div class="grid g3">${[
        ['第一层', '3 秒零教程的视觉熵减', 'Voodoo 直觉铁律：玩家只看画面 3 秒，必须瞬间读懂「目标是什么 / 危险是什么」。三大新锐爆款：抽箭头《箭了又箭》、吸流沙《沙画消消》、扯线织画《解压打毛线》。'],
        ['第二层', '卡在记忆极限的极窄缓冲区', '人类瞬时工作记忆 4±1 个组块（Nelson Cowan 2001）；Buffer[K] K∈[3,7]；容量太宽没压力，太窄寸步难行。两大门派：离散卡槽溢出 / 空间与容错挤压。'],
        ['第三层', '80% 顺风，91% 近失', '0% 开局顺畅 → 80% 沉没成本拉满 → 91% 只剩最后一角突然爆仓；近失效应 + 蔡格尼克效应 + 「缓冲区扩容券」。']
      ]
        .map(
          ([k, t, d]) => `<article class="card"><div class="num">${k}</div><h3>${t}</h3><p>${d}</p></article>`
        )
        .join('')}</div>
<div class="card"><h3>单局通关进度轨迹</h3>
  <div class="progress-track"><i></i><span>0% 开顺畅 → 80% 沉没成本 → 91% 近失临界点</span></div>
  <p class="muted">《沙画消消》像素小松鼠显露 90%，最后几撮底色卡满传送带；《箭了又箭》满屏乱箭只剩最后几根时手滑耗尽第 3 滴血。</p>
</div>`
    },
    {
      id: 'cases',
      label: '五款案例',
      html: `<div class="grid g2">${games
        .map(
          g => `<article class="card"><h3>${esc(g.n)} <span class="tag accent">${esc(g.code)}</span></h3><p><b>${esc(g.point)}</b></p><p>${esc(g.detail)}</p></article>`
        )
        .join('')}</div>
<div class="callout"><b>共性：</b>失败不是随机概率，而是被设计在记忆极限与操作边缘；玩家觉得「再试一次就能过」。但底线是 100% 有解。</div>`
    },
    {
      id: 'formula',
      label: '公式与近失',
      html: `<div class="grid g3">${formulas
        .map(
          ([lvl, name, desc, mark]) => `<article class="card"><div class="num">FORMULA · ${lvl}</div><h3>${esc(name)}</h3><p>${esc(desc)}</p><div class="pill-row"><span class="pill hot">${esc(mark)}</span></div></article>`
        )
        .join('')}</div>
<div class="grid g2">
  <article class="card"><h3>近失效应 Near-Miss</h3><p>Larche et al. (2017) · 滑铁卢大学 60 名消除玩家实测：<b>差一步近失</b>的心率（HR）、皮肤电唤醒（SCL）与继续游玩冲动最高。</p>
    <div class="mini" style="margin-top:8px"><div class="num">继续游玩冲动（示意）</div>
      <div class="pill-row"><span class="pill">彻底惨败 ██</span><span class="pill">顺利通关 ████</span><span class="pill hot">差一步近失 ██████</span></div>
    </div>
    <p class="muted" style="margin-top:8px">大脑把「差一步失败」归因为「策略几乎对了」，不甘心拉满。</p>
  </article>
  <article class="card"><h3>2026 爆款双进化</h3><p><b>《箭了又箭》</b>：通关与登录零强制弹窗，仅 3 滴血耗尽失败时提供 15–30s 自愿复活广告，靠高留存稳居畅玩榜前五。</p><p><b>《羊了个羊》</b>：主动调低日常关卡难度，从 2022 年 0.1% 通关率虐人热搜转向 2026 年平均 5 分钟通关的通勤轻解压习惯。</p><p class="muted">DataEye & 北京商报 2026.11</p></article>
</div>
<div class="callout"><b>商业化闭环：</b>激励视频卖的不是外挂，是「临时扩容」—— Buffer[Full] + 扩容券（+1 槽位）。公平 + 主动降难做口碑，而不是强制广告透支留存。</div>`
    },
    { id: 'prompt', label: '提示词', html: promptCards(patch.prompts) },
    { id: 'source', label: '来源', html: sourceTab('L2_6rEmI3EUF') }
  ];
  return shell({
    title: '爆款小游戏的三层上瘾机关',
    accent: '#ff6b6b',
    accent2: '#34d399',
    kicker: 'GAME DEV · MECHANISM 03 / 08',
    heading: '爆款小游戏的三层<em>上瘾机关</em>',
    sub: '拆解《羊了个羊》《合成大西瓜》《箭了又箭》《沙画消消》《解压打毛线》：3 秒视觉熵减 / 极窄缓冲区 / 90% 近失效应。',
    meta: ['@小白也会玩AI', '2026-11-17 · 04:04'],
    tags: ['游戏设计', '休闲游戏', '独立游戏开发'],
    stats: [
      ['3', '层上瘾机关'],
      ['5', '拆解国民小游戏'],
      ['3', '可复用机制公式'],
      ['91%', '近失临界点']
    ],
    keypoints: [
      '<b>入口层：</b>单指输入 + 熵减反馈，3 秒内让玩家看懂目标与危险，每次点击 <150ms 消除视觉混乱。',
      '<b>架构层：</b>窄缓冲区 3~7 格 + 只配 1 种动态扰动（遮挡 / 流沙重力 / 刚体滚动）。',
      '<b>底线层：</b>逆向铺牌 / DAG 保证 100% 有解——让玩家输了怪自己贪心，不骂暗改概率。',
      '<b>第三层：</b>80% 沉没成本拉满，91% 只剩最后一角，近失效应 + 缓冲区扩容券。'
    ],
    tabs
  });
}

/* ── 04｜pixelfx ─────────────────────────────────────────────────── */

function pagePixelfx() {
  const patch = ENTRY_UPDATES.U98N34D0Avg0;
  const cats = [
    ['moves', 12], ['fire', 12], ['explosions', 12], ['water', 12], ['ice', 10], ['lightning', 11],
    ['sci-fi', 12], ['melee', 12], ['impacts', 11], ['projectiles', 13], ['spawn & death', 10],
    ['arcane', 12], ['holy', 10], ['shadow', 12], ['status', 13], ['nature', 13], ['weather', 12],
    ['ui', 12], ['pickups', 11], ['transitions', 10], ['critters', 12]
  ];
  const palettes = ['volt', 'fire', 'ember', 'ice', 'water', 'electric', 'poison', 'holy', 'shadow', 'smoke'];
  const paletteColors = {
    volt: '#f5e663', fire: '#ff7a1a', ember: '#ffb04d', ice: '#8fe8ff', water: '#4da3ff',
    electric: '#c7a6ff', poison: '#7ee081', holy: '#fff0a8', shadow: '#9b7bd4', smoke: '#aeb7c4'
  };
  const tabs = [
    {
      id: 'core',
      label: '核心看点',
      html: `<div class="callout"><b>每个特效不是一张图片，而是一小段可执行代码。</b> 颜色、方向、转速都能调整；复制即用，也能导出序列帧动画 / Sprite Sheet。</div>
<div class="grid g4">${palettes
        .slice(0, 8)
        .map(p => `<div class="mini"><div class="bar"><i style="background:${paletteColors[p] || '#fff'};width:100%"></i></div><p style="margin-top:5px">palette · <code>${p}</code></p></div>`)
        .join('')}</div>
<div class="card"><h3>21 类特效 · 共 244 个</h3><div class="grid g4" style="margin-top:6px">${cats
        .map(([n, c]) => `<div class="mini"><div class="num">${c} 个</div><p style="margin-top:4px"><code>${esc(n)}</code></p></div>`)
        .join('')}</div></div>
<div class="callout"><b>Claude Code Skill：</b>整个库附带一个 Skill，让 AI 查找、使用、导出、制作特效；可以给 AI 任意渲染 / 生成新特效。</div>`
    },
    {
      id: 'install',
      label: '安装与教程',
      html: `<div class="card"><h3>安装（Claude Code 插件）</h3>${codeBlock('/plugin marketplace add patch-gg/pixelfx\n/plugin install pixelfx@pixelfx')}
<p class="muted" style="margin-top:6px">或把仓库里的 skills/pixelfx 复制到 ~/.claude/skills/。</p></div>
<div class="card"><h3>作为代码库 / 导出 Sprite Sheet</h3>${codeBlock('npm i github:patch-gg/pixelfx\nnode tools/render.mjs ice/frost-nova --sheet')}
<p class="muted" style="margin-top:6px">也可手动复制 src/core 与所需特效目录（零依赖）。</p></div>
<div class="card"><h3>4 步制作流程</h3>${stepList([
        '选分类与特效：fire / ice / lightning / moves ...（共 244 个）',
        '调参数：palette、方向、转速、背景、seed，实时预览',
        '让 Claude Code Skill 查找 / 改造 / 生成 5 个候选并挑最好的',
        '导出序列帧 / Sprite Sheet 或直接复制代码到引擎'
      ])}</div>
<div class="callout"><b>许可：</b>代码与特效 MIT（可商用）；gallery/fonts 的 Patch Pixel 字体不在 MIT 内。</div>`
    },
    { id: 'prompt', label: '提示词', html: promptCards(patch.prompts) },
    { id: 'source', label: '来源与仓库', html: sourceTab('U98N34D0Avg0') }
  ];
  return shell({
    title: 'pixelfx：代码化像素风游戏特效',
    accent: '#22d3ee',
    accent2: '#a78bfa',
    kicker: 'GAME DEV · PIXEL FX 04 / 08',
    heading: '像素风游戏特效：<em>pixelfx</em>',
    sub: '244 个像素特效，每个特效不是图片而是一段代码；带 Claude Code Skill，可查找、使用、导出、生成新特效。',
    meta: ['@阿甘探AI', '2026-11-05 · 00:29'],
    tags: ['像素风', '特效', '开源', 'Skill'],
    stats: [
      ['244', '像素特效'],
      ['21', '特效分类'],
      ['1', 'Claude Code Skill'],
      ['MIT', '代码 / 特效许可']
    ],
    keypoints: [
      '<b>代码化特效：</b>不是图片序列帧，而是一小段可执行代码，可调颜色 / 方向 / 转速 / seed。',
      '<b>244 个特效 · 21 类：</b>火焰、爆炸、闪电、冰霜、水流、治疗、状态、天气、UI、拾取等。',
      '<b>两种安装：</b>/plugin marketplace add patch-gg/pixelfx 安装插件，或复制 skills/pixelfx 到 ~/.claude/skills/。',
      '<b>可导出 Art：</b>Sprite Sheet / 序列帧动画，用于 Godot 等引擎；MIT 许可（字体除外）。'
    ],
    tabs
  });
}

/* ── 05｜独立游戏开发 10 个 Skill ───────────────────────────────── */

function pageIndie10() {
  const patch = ENTRY_UPDATES.SCrqgvKVWM74;
  const items = [
    ['01', 'router', 18322, '入口 / 路由', '根据项目引擎和当前任务匹配合适的开发技能'],
    ['02', 'game-engine', 13767, '引擎 / 骨架', '借助模板搭建 2D 或 3D 网页游戏'],
    ['03', 'unity-ecs-patterns', 12932, 'Unity 专项', '优化 Unity 游戏逻辑，让大量游戏对象高效运行'],
    ['04', 'game-developer', 7299, '玩法 / 系统', '实现核心玩法，并测试跨平台性能和联机稳定性'],
    ['05', 'godot-master', 5635, 'Godot 专项', '规划 Godot 项目的系统分工，明确哪些模块能读写游戏状态'],
    ['06', 'threejs-game-ui-designer', 5043, '界面 / 体验', '为 Three.js 游戏设计适配不同屏幕的菜单和状态栏'],
    ['07', 'threejs-gameplay-systems', 4955, '玩法 / 系统', '搭建网页游戏的玩法循环，调校操作手感和关卡难度'],
    ['08', 'game-ui-design', 4849, '界面 / 体验', '按游戏类型设计菜单和状态栏，兼顾电视、掌机和手机可读性'],
    ['09', 'pixel-art-sprites', 3691, '美术 / 素材', '绘制像素角色、逐帧动画和可无缝拼接的地图素材'],
    ['10', 'co-op-game-intro-generator', 3647, '片头 / 宣传', '先用预览图确认风格，再生成双人合作游戏的片头视频']
  ];
  const maxHeat = 18322;
  const tabs = [
    {
      id: 'rank',
      label: '10 个 Skill 榜单',
      html: `<div class="callout"><b>先看热度，再看阶段</b>：热度来自图文图卡；安装前在 skills.sh 搜索名称查看来源仓库与安全审计。</div>
<div class="grid g2">${items
        .map(
          ([no, name, heat, cat, desc]) => `<article class="card">
  <h3><span class="num">${no}</span> <code>${esc(name)}</code> <span class="tag accent">${esc(cat)}</span></h3>
  <p>${esc(desc)}</p>
  <div class="bar"><i style="width:${Math.max(8, Math.round((heat / maxHeat) * 100))}%"></i></div>
  <p class="muted" style="margin-top:4px">热度 ${heat.toLocaleString('en-US')}</p>
</article>`
        )
        .join('')}</div>`
    },
    {
      id: 'stage',
      label: '阶段选型教程',
      html: `<div class="card"><h3>按开发阶段选 1–2 个，不要一次全塞</h3>${stepList([
        '<b>入口：</b><code>router</code> 先按引擎与任务匹配技能。',
        '<b>骨架：</b><code>game-engine</code> 搭 2D / 3D 网页游戏；Unity 用 <code>unity-ecs-patterns</code>；Godot 用 <code>godot-master</code>。',
        '<b>玩法：</b><code>game-developer</code> / <code>threejs-gameplay-systems</code> 做核心循环、操作手感、关卡难度。',
        '<b>界面：</b><code>threejs-game-ui-designer</code> / <code>game-ui-design</code> 做菜单、状态栏与多端可读性。',
        '<b>素材：</b><code>pixel-art-sprites</code> 做像素角色、逐帧动画、可无缝拼接地图。',
        '<b>片头：</b><code>co-op-game-intro-generator</code> 先预览风格再生成双人合作片头。'
      ])}</div>
      <div class="callout"><b>组合示例：</b>网页游戏 = game-engine + threejs-gameplay-systems + threejs-game-ui-designer；Unity = unity-ecs-patterns + game-developer + game-ui-design。</div>`
    },
    { id: 'prompt', label: '提示词', html: promptCards(patch.prompts) },
    { id: 'source', label: '来源', html: sourceTab('SCrqgvKVWM74') }
  ];
  return shell({
    title: '独立游戏开发：最热门的 10 个 Skill',
    accent: '#a78bfa',
    accent2: '#f472b6',
    kicker: 'GAME DEV · TOP 10 05 / 08',
    heading: '独立游戏开发：<em>最热门的 10 个 Skill</em>',
    sub: '图文笔记：router 领衔，覆盖引擎、玩法、Unity ECS、Godot、Three.js UI、像素精灵与双人合作片头。',
    meta: ['@仁戈AI 智能体', '2026-12-05 · 第 22 集 · 图文'],
    tags: ['独立游戏', 'Skill', '选型清单'],
    stats: [
      ['10', '热门 Skill'],
      ['18,322', '榜首 router 热度'],
      ['6', '开发阶段'],
      ['4', '网页 / UI 专项 Skill']
    ],
    keypoints: [
      '<b>router 第一</b>：先按引擎与任务匹配，再决定加载哪个 Skill。',
      '<b>网页游戏组合：</b>game-engine + threejs-gameplay-systems + threejs-game-ui-designer + game-ui-design。',
      '<b>引擎专项：</b>Unity → unity-ecs-patterns；Godot → godot-master。',
      '<b>素材与片头：</b>pixel-art-sprites、co-op-game-intro-generator。'
    ],
    tabs
  });
}

/* ── 06｜GamRef MCP ──────────────────────────────────────────────── */

function pageGamref() {
  const patch = ENTRY_UPDATES['GffJ1wnI-lMD'];
  const tabs = [
    {
      id: 'problem',
      label: '问题对比',
      html: `<div class="grid g2">
  <article class="mock"><h3 style="margin:0 0 8px;font-size:12.5px;color:#fca5a5">AI 默认输出（SaaS 后台感）</h3>
    <div class="screen saas">
      <div class="row"><b style="font-size:11px">Inventory</b><span style="margin-left:auto;font-size:10px;color:#6b7280">250 +</span></div>
      <div class="row"><div class="tile"></div><div class="tile"></div><div class="tile"></div></div>
      <div class="row"><div class="tile"></div><div class="tile"></div><div class="tile"></div></div>
      <div class="btn">Equip</div>
      <div style="font-size:10px;color:#6b7280">白色网页卡片 + 紫色圆角按钮</div>
    </div>
  </article>
  <article class="mock"><h3 style="margin:0 0 8px;font-size:12.5px;color:#fde68a">GamRef 思路（游戏 UI 质感）</h3>
    <div class="screen game">
      <div class="row"><b style="font-size:11px">INVENTORY</b><span style="margin-left:auto;font-size:10px;color:#d8b46a">250 +</span></div>
      <div class="row"><div class="tile"></div><div class="tile"></div><div class="tile"></div></div>
      <div class="row"><div class="tile"></div><div class="tile"></div><div class="tile"></div></div>
      <div class="btn">EQUIP</div>
      <div style="font-size:10px;color:#c7a669">厚实黄色按钮 + 金属 / 木质面板 + 高光斜角</div>
    </div>
  </article>
</div>
<div class="grid g3" style="margin-top:9px">
  <article class="stat"><b>3,023</b><span>旧做法：超长提示词字数</span></article>
  <article class="stat"><b>29</b><span>旧做法：到处找参考的标签页</span></article>
  <article class="stat"><b>72,510</b><span>旧做法：烧掉的 token</span></article>
</div>
<div class="callout">视频原话：<b>「别在游戏里塞 SaaS 模板了」</b>。问题不是换色，而是布局层级 + 材质 + 交互状态的系统。</div>`
    },
    {
      id: 'howto',
      label: '解决流程',
      html: `<div class="card"><h3>GamRef MCP 的 4 步工作流</h3>${stepList([
        '<b>保留布局：</b>先用线框 / 结构骨架确定界面层级与位置（顶栏货币、返回、左侧分类、右侧物品格、底部详情与按钮）。',
        '<b>喂真实手游 UI：</b>GamRef MCP 把真实手游 UI 的层级结构和布局直接喂给编程助手。',
        '<b>接入工具：</b>接入 Cursor 或 Claude（搜索「GamRef MCP」）；视频展示支持 CLAUDE / CURSOR。',
        '<b>出游戏质感：</b>厚实黄色按钮、金属 / 木质面板、斜角、高光、投影、9-slice、按钮状态。'
      ])}</div>
      <div class="grid g2">
        <article class="card"><h3>GamRef Skills 能力（配套视频）</h3>
          <div class="pill-row"><span class="pill hot">1000+ 商业游戏 UI 骨架</span><span class="pill">布局层级</span><span class="pill">9-slice</span><span class="pill">颜色 tokens</span><span class="pill">字号规范</span><span class="pill">按钮状态</span></div>
          <p style="margin-top:8px">毫秒级顿帧（示例 80ms）、震屏、受击闪白；代码示例：<code>import { hitStop, shake, flashWhite, fx, sfx } from "gamref-skills"</code>。</p>
        </article>
        <article class="card"><h3>注意</h3><p>作者在评论区说明：平台规则不允许发外链，需自行搜索工具全称；有评论问是否免费，作者回复「有 pro 版」。使用前确认价格与授权。</p><p class="muted">视频里的 1000+ 骨架等属于工具演示说法，落地前用项目实际 UI 验证。</p></article>
      </div>`
    },
    { id: 'prompt', label: '提示词', html: promptCards(patch.prompts) },
    { id: 'source', label: '来源与注意', html: sourceTab('GffJ1wnI-lMD') }
  ];
  return shell({
    title: 'GamRef MCP：让 AI 生成有质感的游戏 UI',
    accent: '#fbbf24',
    accent2: '#f97316',
    kicker: 'GAME DEV · GAME UI 06 / 08',
    heading: 'GamRef MCP：让 AI 生成<em>有质感的游戏 UI</em>',
    sub: '默认 AI 输出紫色按钮 + 白色网页卡片像 SaaS 后台；GamRef MCP 把真实手游 UI 结构喂给 AI，保留布局同时做出游戏质感。',
    meta: ['@Renzo AI', '2026-12-02 · 00:50'],
    tags: ['游戏 UI', 'MCP', '独立游戏'],
    stats: [
      ['3,023', '旧提示词字数'],
      ['29', '旧参考标签页'],
      ['72,510', '旧做法 token'],
      ['1000+', 'GamRef UI 骨架']
    ],
    keypoints: [
      '<b>问题：</b>AI 默认把游戏 UI 画成 SaaS 后台——紫色圆角按钮 + 白色网页卡片。',
      '<b>旧流程：</b>3,023 字超长提示词 + 29 个标签页参考 + 72,510 token，还不一定像。',
      '<b>GamRef 做法：</b>先保留布局线框，再把真实手游 UI 的层级结构与布局喂给 Cursor / Claude。',
      '<b>注意：</b>视频未给公开安装链接，可能有 Pro 付费版；1000+ 骨架与顿帧等为视频演示能力。'
    ],
    tabs
  });
}

/* ── 07｜四个 MCP 插件 ──────────────────────────────────────────── */

function pageFourPlugins() {
  const patch = ENTRY_UPDATES.Z0XipXLiSmZA;
  const plugins = [
    ['01', 'Playwright MCP', '看 / 测', 'AI 自己打开手机模拟器 / 浏览器点击测试、截图发现按钮歪了 / 文字挤出去，并自己改到测试通过（演示 12/28）。'],
    ['02', 'Sequential Thinking MCP', '想清楚', '写战斗连招、碰撞判定前先推演逻辑；避免伤害 Infinity、-1e-21、hp = 0 赋值、a.x = b.x 穿模、死循环。'],
    ['03', 'Git MCP', '可回退', '自动存档 / 快照；小需求「按钮改蓝」被 AI 顺手改 19 个文件时，可回到存档1 战斗系统 / 存档2 连招 / 存档3 背包 / 存档4 商店。'],
    ['04', 'GamRef MCP', '游戏 UI / 手感', '1000+ 商业游戏 UI 骨架、9-slice、颜色 tokens、字号规范、按钮状态；毫秒级顿帧、震屏、受击闪白；按钮按下清脆回弹。']
  ];
  const tabs = [
    {
      id: 'plugins',
      label: '四件套',
      html: `<div class="grid g2">${plugins
        .map(
          ([n, name, role, desc]) => `<article class="card"><div class="num">${n} · ${esc(role)}</div><h3>${esc(name)}</h3><p>${esc(desc)}</p></article>`
        )
        .join('')}</div>
<div class="card"><h3>组合工作流</h3>
  <div class="flow">
    <div class="node"><b>先推演</b><span>Sequential Thinking MCP</span></div><div class="arrow">→</div>
    <div class="node"><b>再存档</b><span>Git MCP</span></div><div class="arrow">→</div>
    <div class="node"><b>写代码</b><span>AI 小步实现</span></div><div class="arrow">→</div>
    <div class="node"><b>自动测</b><span>Playwright MCP</span></div><div class="arrow">→</div>
    <div class="node"><b>调手感</b><span>GamRef MCP / Skills</span></div>
  </div>
</div>`
    },
    {
      id: 'howto',
      label: '用法教程',
      html: `<div class="card"><h3>按顺序装进你的开发流程</h3>${stepList([
        '<b>写复杂逻辑前：</b>让 Sequential Thinking 先推演战斗连招 / 碰撞判定 / 经济系统，列出边界条件。',
        '<b>大改前：</b>用 Git MCP 打存档快照，按功能命名（战斗系统 / 连招 / 背包 / 商店）。',
        '<b>实现功能：</b>一次只改一类体验；要求 AI 先给改动清单再改代码。',
        '<b>自动测试：</b>用 Playwright MCP 打开模拟器 / 浏览器，点击、截图、定位 UI bug 并修复。',
        '<b>手感与 UI：</b>用 GamRef Skills 的 9-slice / 按钮状态 / 顿帧 / 震屏 / 受击闪白，别自己瞎调参数。',
        '<b>出问题：</b>用 Git MCP 回退到最近可用存档，再让 AI 重新尝试。'
      ])}</div>
<div class="card"><h3>GamRef Skills 代码示例</h3>${codeBlock('import { hitStop, shake, flashWhite, fx, sfx } from "gamref-skills"')}</div>
<div class="callout"><b>视频内置章节：</b>00:04 Playwright MCP · 00:14 Sequential Thinking MCP · 00:25 Git MCP · 00:34 GamRef MCP。视频未给各插件安装地址，请按全称在官方仓库 / MCP 市场确认。</div>`
    },
    { id: 'prompt', label: '提示词', html: promptCards(patch.prompts) },
    { id: 'source', label: '来源', html: sourceTab('Z0XipXLiSmZA') }
  ];
  return shell({
    title: '用 AI 开发游戏必备的 4 个插件',
    accent: '#4ade80',
    accent2: '#38bdf8',
    kicker: 'GAME DEV · MCP TOOLS 07 / 08',
    heading: '用 AI 开发游戏必备的<em>4 个插件</em>',
    sub: 'Playwright MCP 看/测 + Sequential Thinking 想清楚 + Git MCP 可回退 + GamRef MCP 管游戏 UI/手感。',
    meta: ['@Renzo AI', '2026-12-15 · 01:03'],
    tags: ['MCP', 'AI 工具', '独立开发'],
    stats: [
      ['4', 'MCP 插件'],
      ['19', 'AI 小需求误改文件示例'],
      ['12/28', '自动点击测试示例'],
      ['80ms', '毫秒级顿帧示例']
    ],
    keypoints: [
      '<b>Playwright MCP：</b>AI 自己打开手机模拟器 / 浏览器点击测试，截图发现按钮歪 / 文字溢出并修复。',
      '<b>Sequential Thinking：</b>写战斗连招、碰撞判定前先推演，避免伤害乱算、穿模、死循环。',
      '<b>Git MCP：</b>自动存档；AI 为小需求顺手改 19 个文件时可一键回退。',
      '<b>GamRef MCP：</b>1000+ 商业游戏 UI 骨架 + 毫秒级顿帧 / 震屏 / 受击闪白。'
    ],
    tabs
  });
}

/* ── 汇总页 ──────────────────────────────────────────────────────── */

function skillCardHtml(s) {
  const heat = s.heat ? `<span class="tag">热度 ${s.heat.toLocaleString('en-US')}</span>` : '';
  let nav = '';
  if (s.repo) {
    nav = `<div class="src" style="margin-top:2px"><a class="tag accent" href="${esc(s.repo)}" target="_blank" rel="noopener noreferrer">GitHub ↗</a><a class="tag" href="${esc(s.skillPage)}" target="_blank" rel="noopener noreferrer">skills.sh ↗</a></div>`;
  } else if (s.searchPage) {
    nav = `<div class="src" style="margin-top:2px"><a class="tag" href="${esc(s.searchPage)}" target="_blank" rel="noopener noreferrer">skills.sh 搜索（未找到同名）↗</a></div>`;
  } else if (s.url) {
    nav = `<div class="src" style="margin-top:2px"><a class="tag accent" href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">GitHub / 官网 ↗</a></div>`;
  }
  return `<article class="skill-card" data-cat="${esc(s.cat)}" data-text="${esc(s.name + ' ' + s.cat + ' ' + s.purpose + ' ' + s.sources.join(' ') + ' ' + (s.source || '')).toLowerCase()}">
  <div class="top"><span class="name">${esc(s.name)}</span><span class="tag accent">${esc(s.cat)}</span></div>
  <div class="src">${s.sources.map(x => `<span>${esc(x)}</span>`).join('')}${heat}</div>
  <p>${esc(s.purpose)}</p>
  <p style="color:#8fa0ba">${esc(s.note || '')}</p>
  ${nav}
</article>`;
}

function summarySkillsPanel() {
  const filters = SKILL_CATEGORIES.map((c, i) => `<button type="button" class="${i === 0 ? 'on' : ''}" data-cat="${esc(c)}">${esc(c)}</button>`).join('');
  return `<div class="card"><h3>统一 Skills 目录：3 份清单去重 + 5 个工具 / 插件</h3>
  <p class="muted">来源：12 款清单 / 77+ 合集 / 独立游戏 10 款 / 像素特效 / GamRef / 4 插件。输入名称或用途可搜索；点击分类筛选。</p>
  <div class="skill-search" style="margin-top:8px"><input id="skillSearch" type="search" placeholder="搜索 skill 名称、用途、来源..." /><span id="skillCount" class="muted"></span></div>
  <div class="filter" style="margin-top:8px">${filters}</div></div>
  <div class="grid g3" id="skillGrid">${SKILL_CATALOG.map(skillCardHtml).join('')}</div>
  <div class="empty" id="skillEmpty" style="display:none">没有匹配的 Skill，换个关键词或分类试试。</div>`;
}

function summaryNavPanel() {
  const groups = [
    { t: 'Skill 清单（3 条）', ids: ['ZuAblgp9a6qO', 'mWBuUu8E1Ntn', 'SCrqgvKVWM74'] },
    { t: '玩法机制（1 条）', ids: ['L2_6rEmI3EUF'] },
    { t: '美术 / UI / 开发插件（4 条）', ids: ['U98N34D0Avg0', 'GffJ1wnI-lMD', 'Z0XipXLiSmZA', 'USyBHcKtWKFs'] }
  ];
  const entryCard = s => {
    const href = `../item/${s.vaultPublicId}`;
    return `<article class="card" style="display:flex;flex-direction:column;gap:6px">
      <div class="num">${esc(s.type)}${s.duration ? ' · ' + esc(s.duration) : ''} · ${esc(s.date)}</div>
      <h3 style="margin:0">${esc(s.title)}</h3>
      <p class="muted" style="margin:0">@${esc(s.author)}</p>
      <div class="pill-row" style="margin-top:2px"><a class="tag accent" href="${href}" target="_top">打开条目 →</a><a class="tag" href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">原${s.type === '图文' ? '图文' : '视频'} ↗</a></div>
    </article>`;
  };
  const entryGroupsHtml = groups
    .map(
      g => `<div class="card"><h3>${esc(g.t)}</h3><div class="grid g3">${g.ids
        .map(id => SOURCE_LINKS.find(s => s.vaultPublicId === id))
        .filter(Boolean)
        .map(entryCard)
        .join('')}</div></div>`
    )
    .join('');
  const skillRepoHtml = SKILL_CATEGORIES.slice(1)
    .map(cat => {
      const rows = SKILL_CATALOG.filter(s => s.cat === cat);
      if (!rows.length) return '';
      const pills = rows
        .map(s => {
          if (s.repo) {
            return `<a class="tag accent" href="${esc(s.repo)}" target="_blank" rel="noopener noreferrer">${esc(s.name)} · GitHub ↗</a>`;
          }
          if (s.searchPage) {
            return `<a class="tag" href="${esc(s.searchPage)}" target="_blank" rel="noopener noreferrer">${esc(s.name)} · 搜索 ↗</a>`;
          }
          if (s.url) {
            return `<a class="tag accent" href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.name)} · GitHub ↗</a>`;
          }
          return `<span class="tag">${esc(s.name)}</span>`;
        })
        .join('');
      return `<div class="card"><h3>${esc(cat)}</h3><div class="pill-row">${pills}</div></div>`;
    })
    .join('');
  return `<div class="callout"><b>这是游戏开发总导航：</b>先点下方条目直达 vault 详情页；Skills 的 GitHub 地址已补到每个 Skill（21 个同名精确匹配 + 2 个未找到同名的搜索入口）。</div>
${entryGroupsHtml}
<div class="card"><h3>本汇总条目</h3><div class="pill-row"><a class="tag accent" href="../item/5yDZPMQXJzuA" target="_top">AI 游戏开发全景（当前条目）</a><button class="tag" type="button" data-goto="skills">Skills 总览（可搜索 / 筛选）</button><button class="tag" type="button" data-goto="tutorials">教程路线（6 组）</button><button class="tag" type="button" data-goto="tools">工具矩阵</button></div></div>
<div class="card"><h3>Skills GitHub 快捷导航（按分类）</h3><p class="muted">点击 Skill 名称直达 GitHub 仓库；标「搜索」的 2 项 skills.sh 未检索到同名条目，不伪造地址。</p></div>
${skillRepoHtml}`;
}

function summaryOverviewPanel() {
  const groups = [
    {
      t: 'Skill 清单（01 / 02 / 05）',
      items: [
        ['01', 'AI 开发小游戏：12 款游戏开发 Skill 清单', '图文 · @AISolo大西瓜'],
        ['02', 'AI 做游戏：77+ 游戏开发 Skill 开源合集', '视频 · @大豪老师（AI版）'],
        ['05', '独立游戏开发：最热门的 10 个 Skill', '图文 · @仁戈AI 智能体']
      ]
    },
    {
      t: '玩法机制（03）',
      items: [['03', '爆款小游戏的三层上瘾机关', '视频 04:04 · @小白也会玩AI']]
    },
    {
      t: '美术 / UI / 开发插件（04 / 06 / 07 / 08）',
      items: [
        ['04', '像素风游戏特效：pixelfx', '视频 · @阿甘探AI'],
        ['06', 'GamRef MCP：有质感的游戏 UI', '视频 · @Renzo AI'],
        ['07', '用 AI 开发游戏必备的 4 个插件', '视频 · @Renzo AI'],
        ['08', '拆解 69 个爆款小游戏：3 个上瘾细节', '视频 · @Renzo AI']
      ]
    }
  ];
  return `<div class="grid g3">${groups
    .map(
      g => `<article class="card"><h3>${esc(g.t)}</h3>${g.items
        .map(([n, t, m]) => `<div class="mini" style="margin-top:7px"><div class="num">${n}</div><h4>${esc(t)}</h4><p>${esc(m)}</p></div>`)
        .join('')}</article>`
    )
    .join('')}</div>
<div class="callout"><b>怎么读这份汇总：</b>先看「Skills 总览」统一选型，再看「教程路线」按阶段落地，最后用「工具矩阵」和「提示词」开工。</div>
<div class="card"><h3>8 条来源链接（6 视频 + 2 图文）</h3><div class="table-wrap"><table>
<thead><tr><th>#</th><th>类型</th><th>标题</th><th>作者 / 日期</th><th>链接</th></tr></thead>
<tbody>${SOURCE_LINKS.map((s, i) => `<tr><td>${String(i + 1).padStart(2, '0')}</td><td>${esc(s.type)}${s.duration ? ' · ' + esc(s.duration) : ''}</td><td>${esc(s.title)}</td><td>${esc(s.author)}<br><span class="muted">${esc(s.date)}</span></td><td><a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">打开</a></td></tr>`).join('')}</tbody>
</table></div></div>
<div class="card"><h3>6 步落地路线</h3>
  <div class="flow">
    <div class="node"><b>0 玩法机制</b><span>3 层公式定规则</span></div><div class="arrow">→</div>
    <div class="node"><b>1 Skill 原型</b><span>router + 1–3 Skill</span></div><div class="arrow">→</div>
    <div class="node"><b>2 像素特效</b><span>pixelfx</span></div><div class="arrow">→</div>
    <div class="node"><b>3 游戏 UI</b><span>GamRef</span></div><div class="arrow">→</div>
    <div class="node"><b>4 推演 + 存档</b><span>Sequential / Git MCP</span></div><div class="arrow">→</div>
    <div class="node"><b>5 测试上线</b><span>Playwright + 验收</span></div>
  </div>
</div>`;
}

function summaryTutorialsPanel() {
  return `<div class="callout"><b>教程按阶段分组：</b>玩法机制 → 原型 → 特效 → UI → 编码测试 → 上线验收。每一组都标注了对应视频编号，可回到单条条目看逐帧细节。</div>
<div class="grid g2">${TUTORIAL_GROUPS.map(
    g => `<article class="card"><div class="num">${esc(g.source)}</div><h3>${esc(g.title)}</h3><p><b>目标：</b>${esc(g.goal)}</p><ol style="margin:8px 0 0;padding-left:18px;display:grid;gap:5px;font-size:11.5px;color:#b9c6dc;line-height:1.65">${g.steps.map(s => `<li>${esc(s)}</li>`).join('')}</ol></article>`
  ).join('')}</div>`;
}

function summaryToolsPanel() {
  return `<div class="callout"><b>工具矩阵：</b>什么阶段用什么工具，一张表看清。带链接的可直接点开仓库。</div>
<div class="table-wrap"><table><thead><tr><th>工具</th><th>类型</th><th>作用</th><th>怎么用</th><th>注意</th></tr></thead>
<tbody>${TOOL_MATRIX.map(
    t => `<tr><td>${t.url ? `<a href="${esc(t.url)}" target="_blank" rel="noopener noreferrer">${esc(t.name)}</a>` : `<b>${esc(t.name)}</b>`}</td><td>${esc(t.type)}</td><td>${esc(t.role)}</td><td>${esc(t.how)}</td><td>${esc(t.note)}</td></tr>`
  ).join('')}</tbody></table></div>`;
}

function summaryPromptsPanel() {
  const all = [
    ...SUMMARY_PROMPTS,
    {
      title: '用三层公式做休闲解谜原型',
      prompt:
        '请按「三层上瘾机关」帮我设计一个休闲解谜小游戏原型，输出可运行的单文件 HTML5 版本：\n1) 入口层：单指输入 + 熵减反馈，无教程弹窗，玩家 3 秒内看懂目标与危险，每次点击在 150ms 内消除视觉混乱；\n2) 架构层：缓冲区容量 3~7 格，只引入 1 种动态扰动（遮挡 / 流沙重力 / 刚体滚动 任选其一）；\n3) 底线层：用逆向铺牌或 DAG 保证 100% 有解，失败时不暗改概率；\n4) 给出进度曲线：0%~80% 顺畅、90% 左右出现近失卡点；\n5) 列出验收清单：目标可见、危险可见、缓冲区不超载、可重开、无死锁。',
      hint: '来自视频 03 的三条公式'
    },
    {
      title: '用 pixelfx 给技能加像素特效',
      prompt:
        '请使用 pixelfx（https://github.com/patch-gg/pixelfx）为我的游戏技能添加一个 {霜冻新星 / 火焰爆炸 / 闪电链} 像素特效：先说明选用的特效分类与参数（palette、方向、速度、seed），再给出可直接运行的代码或导出 Sprite Sheet 的命令；风格保持统一调色板与像素网格，并说明如何在我的引擎中播放。',
      hint: '来自视频 04'
    },
    {
      title: '用 GamRef 思路重做游戏 UI',
      prompt:
        '请按 GamRef MCP 的思路，把我的游戏 {背包 / 主菜单 / 商店} 从「白色网页卡片」改成有质感的游戏 UI：\n1) 先保留并输出布局线框；\n2) 再描述材质与层级（厚实按钮、金属/木质面板、斜角、高光、投影、9-slice、按钮状态）；\n3) 给出可运行的单文件 HTML/CSS 原型，并标注哪些参数可替换为 GamRef 的真实 UI 参考。',
      hint: '来自视频 06'
    }
  ];
  return promptCards(all);
}

function summarySourcePanel() {
  return `<div class="card"><h3>8 条来源链接</h3>${linkCards(
    SOURCE_LINKS.map(s => ({
      title: `${s.title}（@${s.author}）`,
      url: s.url,
      description: `${s.date} · ${s.type}${s.duration ? ' · ' + s.duration : ''}`,
      tag: s.type === '图文' ? '来源图文' : '来源视频'
    }))
  )}</div>
<div class="card"><h3>仓库 / 目录 / 论文</h3>${linkCards(
    SUMMARY_LINKS.filter(l => !SOURCE_LINKS.some(s => s.url === l.url))
  )}</div>
<div class="callout"><b>核对说明：</b>5 条视频逐帧核对画面字幕 + 3 条有音轨视频做语音转写；2 条图文读取正文与图卡；awesome-gamedev-agent-skills / pixelfx 仓库与 README 交叉验证（2026-12-22）。GamRef MCP 与 4 个 MCP 插件视频未给公开安装地址，使用前请确认官方来源、授权与费用。</div>`;
}

function buildSummaryPage() {
  const tabs = [
    { id: 'nav', label: '导航', html: summaryNavPanel() },
    { id: 'overview', label: '总览', html: summaryOverviewPanel() },
    { id: 'skills', label: 'Skills 总览（统一目录）', html: summarySkillsPanel() },
    { id: 'tutorials', label: '教程路线（按阶段）', html: summaryTutorialsPanel() },
    { id: 'tools', label: '工具矩阵', html: summaryToolsPanel() },
    { id: 'prompts', label: '提示词', html: summaryPromptsPanel() },
    { id: 'sources', label: '来源链接', html: summarySourcePanel() }
  ];
  const script = `
(function(){
  var input = document.getElementById('skillSearch');
  var grid = document.getElementById('skillGrid');
  var empty = document.getElementById('skillEmpty');
  var count = document.getElementById('skillCount');
  if(!grid) return;
  var cards = Array.prototype.slice.call(grid.querySelectorAll('.skill-card'));
  var buttons = Array.prototype.slice.call(document.querySelectorAll('.filter button'));
  var activeCat = '全部';
  function apply(){
    var q = (input.value || '').trim().toLowerCase();
    var shown = 0;
    cards.forEach(function(card){
      var okCat = activeCat === '全部' || card.getAttribute('data-cat') === activeCat;
      var okQ = !q || card.getAttribute('data-text').indexOf(q) !== -1;
      var show = okCat && okQ;
      card.style.display = show ? '' : 'none';
      if(show) shown++;
    });
    count.textContent = '显示 ' + shown + ' / ' + cards.length + ' 项';
    empty.style.display = shown ? 'none' : '';
  }
  if(input){ input.addEventListener('input', apply); }
  buttons.forEach(function(btn){
    btn.addEventListener('click', function(){
      activeCat = btn.getAttribute('data-cat');
      buttons.forEach(function(b){ b.classList.toggle('on', b === btn); });
      apply();
    });
  });
  apply();
  document.querySelectorAll('[data-goto]').forEach(function(btn){
    btn.addEventListener('click', function(){
      var target = document.querySelector('.tab[data-tab="' + btn.getAttribute('data-goto') + '"]');
      if(target) target.click();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });
})();`;
  return shell({
    title: 'AI 游戏开发全景：8 条视频详细汇总',
    accent: '#ff9f43',
    accent2: '#60a5fa',
    kicker: 'GAME DEV · MASTER SUMMARY',
    heading: 'AI 游戏开发<em>全景汇总</em>',
    sub: '游戏开发总导航 + 8 条来源详细汇总：条目直达、Skills 统一分类与 GitHub 地址、教程按阶段分组、工具矩阵与可直接复制的提示词。',
    meta: ['5 条视频 + 2 条图文', '2026-12-22 汇总'],
    tags: ['游戏开发', '导航', 'Skills 总览', '教程分组'],
    stats: [
      ['8', '来源（6 视频 + 2 图文）'],
      ['23', '游戏开发 Skill（去重）'],
      ['5', '工具 / 插件'],
      ['6', '阶段教程']
    ],
    keypoints: [
      '<b>导航第一：</b>「导航」标签直达 8 个游戏开发条目；每个 Skill 补了 GitHub / skills.sh 地址（21 个精确匹配，2 个未找到同名仅给搜索入口）。',
      '<b>Skills 放在一起：</b>12 款清单 + 77+ 合集 + 独立游戏 10 款去重成统一目录，按「入口 / 引擎 / 玩法 / 界面 / 美术 / 手感 / 工具」分组，可搜索筛选。',
      '<b>教程放在一起：</b>玩法机制 → 原型 → 像素特效 → 游戏 UI → 编码测试 → 上线验收，6 组教程各自标注对应视频。',
      '<b>三条最核心公式：</b>Tap() → Entropy ↓、Buffer[3..7] + 1 Chaos、100% Solvable ✓。'
    ],
    tabs,
    script
  });
}

/* ── 入口 ────────────────────────────────────────────────────────── */

const BUILDERS = {
  mWBuUu8E1Ntn: pageAwesomeSkills,
  L2_6rEmI3EUF: pageAddiction,
  U98N34D0Avg0: pagePixelfx,
  SCrqgvKVWM74: pageIndie10,
  'GffJ1wnI-lMD': pageGamref,
  Z0XipXLiSmZA: pageFourPlugins
};

function buildGameDevPage(publicId) {
  if (publicId === '5yDZPMQXJzuA') return buildSummaryPage();
  const fn = BUILDERS[publicId];
  if (!fn) throw new Error(`未知游戏开发条目：${publicId}`);
  return fn();
}

const GAME_DEV_HTML_PUBLIC_IDS = ['mWBuUu8E1Ntn', 'L2_6rEmI3EUF', 'U98N34D0Avg0', 'SCrqgvKVWM74', 'GffJ1wnI-lMD', 'Z0XipXLiSmZA', '5yDZPMQXJzuA'];

export { buildGameDevPage, buildSummaryPage, GAME_DEV_HTML_PUBLIC_IDS };

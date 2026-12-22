/**
 * 游戏开发 Skills / 教程 / 工具的统一目录（供汇总 Markdown 与 HTML 页面共用）
 *
 * 把 3 份 Skill 清单（12 款 / 77+ 合集 / 独立游戏 10 款）去重后放在同一张表里，
 * 再补上 5 个工具 / 插件（pixelfx、GamRef、Playwright、Sequential Thinking、Git）。
 */

const SKILL_CATEGORIES = [
  '全部',
  '入口与路由',
  '引擎与骨架',
  '玩法与系统',
  '界面与体验',
  '美术与素材',
  '手感与反馈',
  '工具与插件'
];

const SKILL_CATALOG = [
  // ── 入口与路由 ──────────────────────────────────────────────
  {
    name: 'router',
    cat: '入口与路由',
    sources: ['77+ 合集', '独立游戏 10'],
    purpose: '根据项目引擎和当前任务匹配合适的开发技能',
    heat: 18322,
    note: '先走 router，再加载 1–3 个相关 Skill；不要一次全塞给 AI'
  },
  {
    name: 'higgsfield-game-generation',
    cat: '入口与路由',
    sources: ['12 款清单'],
    purpose: 'AI 游戏生成 / 玩法逻辑：快速产出玩法原型、补全规则与交互',
    heat: 26100,
    note: '适合从 0 到 1 验证玩法 demo'
  },

  // ── 引擎与骨架 ──────────────────────────────────────────────
  {
    name: 'game-engine',
    cat: '引擎与骨架',
    sources: ['12 款清单', '独立游戏 10'],
    purpose: '借助模板搭建 2D 或 3D 网页游戏，理解渲染 / 场景 / 组件化骨架',
    heat: 13767,
    note: '适合先搭可运行的游戏骨架'
  },
  {
    name: 'godot-master',
    cat: '引擎与骨架',
    sources: ['独立游戏 10'],
    purpose: '规划 Godot 项目的系统分工，明确哪些模块能读写游戏状态',
    heat: 5635,
    note: 'Godot 项目的模块边界与状态管理'
  },
  {
    name: 'unity-ecs-patterns',
    cat: '引擎与骨架',
    sources: ['独立游戏 10'],
    purpose: '优化 Unity 游戏逻辑，让大量游戏对象高效运行',
    heat: 12932,
    note: 'Unity 对象多、性能吃紧时优先看'
  },

  // ── 玩法与系统 ──────────────────────────────────────────────
  {
    name: 'game-developer',
    cat: '玩法与系统',
    sources: ['12 款清单', '独立游戏 10'],
    purpose: '实现核心玩法，并测试跨平台性能和联机稳定性',
    heat: 7299,
    note: '通用主力 Skill：主循环 / 角色控制 / 资源管理'
  },
  {
    name: 'game-design-theory',
    cat: '玩法与系统',
    sources: ['12 款清单'],
    purpose: '玩法设计、数值循环和留存机制的理论基础',
    heat: 1800,
    note: '核心循环拆解 / 关卡节奏 / 成长与奖励'
  },
  {
    name: 'threejs-gameplay-systems',
    cat: '玩法与系统',
    sources: ['独立游戏 10'],
    purpose: '搭建网页游戏的玩法循环，调校操作手感和关卡难度',
    heat: 4955,
    note: 'Three.js / Web 游戏玩法系统'
  },
  {
    name: 'multiplayer-game',
    cat: '玩法与系统',
    sources: ['12 款清单'],
    purpose: '多人联机 / 实时同步：房间匹配、状态同步、断线重连',
    heat: 7100,
    note: '先做最小双客户端验证，再谈延迟与丢包降级'
  },
  {
    name: 'procedural-level-design',
    cat: '玩法与系统',
    sources: ['12 款清单'],
    purpose: '程序化关卡 / 地图生成，提升可重玩性',
    heat: 800,
    note: 'skills.sh 暂未检索到同名条目，可搜 procedural / roguelike 替代'
  },
  {
    name: 'develop-web-game',
    cat: '玩法与系统',
    sources: ['12 款清单'],
    purpose: 'Web 小游戏开发与发布：浏览器适配、资源优化',
    heat: 1000,
    note: '面向浏览器小游戏的低门槛方案'
  },
  {
    name: 'godot-2d-movement',
    cat: '玩法与系统',
    sources: ['77+ 合集'],
    purpose: 'Godot 2D 角色移动（跑跳、平台跳跃等）',
    note: '“给角色加二段跳”这类任务由 router 匹配到它'
  },
  {
    name: 'level-design',
    cat: '玩法与系统',
    sources: ['77+ 合集'],
    purpose: '关卡设计：布局、节奏、难度曲线',
    note: '“做游戏卡在哪，就补哪一项”的六类之一'
  },
  {
    name: 'game-ai',
    cat: '玩法与系统',
    sources: ['77+ 合集'],
    purpose: '敌人行为 / 敌人 AI',
    note: '敌人行为逻辑与状态机'
  },
  {
    name: 'save-systems',
    cat: '玩法与系统',
    sources: ['77+ 合集'],
    purpose: '存档系统：本地 / 云端存档、槽位与迁移',
    note: '对应“存档 1–4”这类工程问题'
  },

  // ── 界面与体验 ──────────────────────────────────────────────
  {
    name: 'game-ui-design',
    cat: '界面与体验',
    sources: ['12 款清单', '独立游戏 10'],
    purpose: '按游戏类型设计菜单和状态栏，兼顾电视、掌机和手机可读性',
    heat: 4849,
    note: 'HUD / 菜单 / 状态栏的信息层级'
  },
  {
    name: 'game-ui-ux',
    cat: '界面与体验',
    sources: ['12 款清单'],
    purpose: '更偏用户体验的游戏 UI/UX：新手引导、路径优化、减少误触',
    heat: 1300,
    note: '和 game-ui-design 搭配，一个管视觉一个管体验'
  },
  {
    name: 'threejs-game-ui-designer',
    cat: '界面与体验',
    sources: ['12 款清单', '独立游戏 10'],
    purpose: '为 Three.js 游戏设计适配不同屏幕的菜单和状态栏',
    heat: 5043,
    note: '3D 场景叠加 UI / 轻量网页游戏'
  },

  // ── 美术与素材 ──────────────────────────────────────────────
  {
    name: 'pixel-art-game-assets',
    cat: '美术与素材',
    sources: ['12 款清单'],
    purpose: '像素风小游戏角色、道具与场景素材设计，强调风格统一',
    heat: 900,
    note: 'skills.sh 暂未检索到同名条目，可搜 pixel-art 相关替代'
  },
  {
    name: 'pixel-art-sprites',
    cat: '美术与素材',
    sources: ['独立游戏 10'],
    purpose: '绘制像素角色、逐帧动画和可无缝拼接的地图素材',
    heat: 3691,
    note: '比 pixel-art-game-assets 更偏精灵图与地图素材'
  },
  {
    name: 'create-game-assets',
    cat: '美术与素材',
    sources: ['77+ 合集'],
    purpose: '游戏素材生成 / 整理（角色、道具、场景）',
    note: '77+ 合集里的六类常见难题之一'
  },
  {
    name: 'co-op-game-intro-generator',
    cat: '美术与素材',
    sources: ['独立游戏 10'],
    purpose: '先用预览图确认风格，再生成双人合作游戏的片头视频',
    heat: 3647,
    note: '片头 / 宣传素材方向'
  },

  // ── 手感与反馈 ──────────────────────────────────────────────
  {
    name: 'game-feel',
    cat: '手感与反馈',
    sources: ['12 款清单', '77+ 合集'],
    purpose: '手感、反馈与打击感：震动、动效、音效、命中停顿与粒子',
    heat: 1300,
    note: '特效不要遮挡碰撞体；提供减弱震动 / 闪屏选项'
  },

  // ── 工具与插件（不是传统 Skill，但同样放进统一目录）──────────
  {
    name: 'pixelfx',
    cat: '工具与插件',
    sources: ['像素特效视频'],
    purpose: '244 个代码化像素特效 + Claude Code Skill（查找 / 使用 / 导出 / 生成）',
    note: 'https://github.com/patch-gg/pixelfx · MIT（字体除外）'
  },
  {
    name: 'GamRef MCP / GamRef Skills',
    cat: '工具与插件',
    sources: ['GamRef 视频', '4 插件视频'],
    purpose: '真实手游 UI 结构 / 1000+ 商业游戏 UI 骨架；顿帧、震屏、受击闪白',
    note: '支持 Claude / Cursor / Codex（以视频演示为准）；可能有 Pro 付费版'
  },
  {
    name: 'Playwright MCP',
    cat: '工具与插件',
    sources: ['4 插件视频'],
    purpose: 'AI 自己打开手机模拟器 / 浏览器点击测试、截图发现问题并修复',
    note: '适合 Web / 模拟器 UI 回归测试'
  },
  {
    name: 'Sequential Thinking MCP',
    cat: '工具与插件',
    sources: ['4 插件视频'],
    purpose: '写代码前先推演战斗连招、碰撞判定等复杂逻辑',
    note: '避免伤害溢出、赋值错误、穿模、死循环'
  },
  {
    name: 'Git MCP',
    cat: '工具与插件',
    sources: ['4 插件视频'],
    purpose: '自动存档 / 快照；AI 小需求误改大量文件时可回退',
    note: '按功能打存档：战斗系统 / 连招 / 背包 / 商店'
  }
];

/**
 * skills.sh 公开搜索（/api/search）查到的同名 Skill 来源仓库（2026-12-22 核对）
 * 格式：skill 名 → owner/repo + skillId
 */
const SKILL_REPOS = {
  router: { source: 'gamedev-skills/awesome-gamedev-agent-skills', skillId: 'router' },
  'higgsfield-game-generation': { source: 'higgsfield-ai/skills', skillId: 'higgsfield-game-generation' },
  'game-engine': { source: 'github/awesome-copilot', skillId: 'game-engine' },
  'godot-master': { source: 'thedivergentai/game-dev-agentic-skills', skillId: 'godot-master' },
  'unity-ecs-patterns': { source: 'wshobson/agents', skillId: 'unity-ecs-patterns' },
  'game-developer': { source: 'jeffallan/claude-skills', skillId: 'game-developer' },
  'game-design-theory': { source: 'pluginagentmarketplace/custom-plugin-game-developer', skillId: 'game-design-theory' },
  'threejs-gameplay-systems': { source: 'majidmanzarpour/threejs-game-skills', skillId: 'threejs-gameplay-systems' },
  'multiplayer-game': { source: 'rivet-dev/skills', skillId: 'multiplayer-game' },
  'develop-web-game': { source: 'openai/skills', skillId: 'develop-web-game' },
  'godot-2d-movement': { source: 'gamedev-skills/awesome-gamedev-agent-skills', skillId: 'godot-2d-movement' },
  'level-design': { source: 'gamedev-skills/awesome-gamedev-agent-skills', skillId: 'level-design' },
  'game-ai': { source: 'gamedev-skills/awesome-gamedev-agent-skills', skillId: 'game-ai' },
  'save-systems': { source: 'gamedev-skills/awesome-gamedev-agent-skills', skillId: 'save-systems' },
  'game-ui-design': { source: 'omer-metin/skills-for-antigravity', skillId: 'game-ui-design' },
  'game-ui-ux': { source: 'gamedev-skills/awesome-gamedev-agent-skills', skillId: 'game-ui-ux' },
  'threejs-game-ui-designer': { source: 'majidmanzarpour/threejs-game-skills', skillId: 'threejs-game-ui-designer' },
  'pixel-art-sprites': { source: 'omer-metin/skills-for-antigravity', skillId: 'pixel-art-sprites' },
  'create-game-assets': { source: 'gamedev-skills/awesome-gamedev-agent-skills', skillId: 'create-game-assets' },
  'co-op-game-intro-generator': { source: 'minimax-ai/minimax-h3', skillId: 'co-op-game-intro-generator' },
  'game-feel': { source: 'gamedev-skills/awesome-gamedev-agent-skills', skillId: 'game-feel' }
};

const SKILL_SEARCH_PAGES = {
  'procedural-level-design': 'https://www.skills.sh/search?q=procedural-level-design',
  'pixel-art-game-assets': 'https://www.skills.sh/search?q=pixel-art-game-assets'
};

for (const s of SKILL_CATALOG) {
  const hit = SKILL_REPOS[s.name];
  if (hit) {
    s.repo = `https://github.com/${hit.source}`;
    s.source = hit.source;
    s.skillPage = `https://www.skills.sh/${hit.source}/${hit.skillId}`;
    s.install = `npx skills add https://github.com/${hit.source} --skill ${hit.skillId}`;
  } else if (SKILL_SEARCH_PAGES[s.name]) {
    s.searchPage = SKILL_SEARCH_PAGES[s.name];
    s.repoNote = 'skills.sh 未检索到同名条目，可点搜索链接查看替代';
  }
}

const TUTORIAL_GROUPS = [
  {
    id: 't1',
    title: '玩法机制设计教程',
    source: '03 爆款小游戏三层上瘾机关',
    goal: '先设计「为什么想再来一局」，再写代码',
    steps: [
      '入口层：单指输入 + 熵减反馈，无教程弹窗，3 秒内让玩家看懂目标与危险，每次点击 <150ms 消除视觉混乱',
      '架构层：窄缓冲区 3~7 格 + 只配 1 种动态扰动（遮挡 / 流沙重力 / 刚体滚动）',
      '底线层：逆向铺牌或 DAG 保证 100% 有解，失败不暗改概率',
      '失败曲线：0%~80% 顺畅，80% 沉没成本拉满，90% 左右出现近失卡点',
      '参考五款案例：羊了个羊 Buffer[7]、解压打毛线 SparePeg[3]、沙画消消 Queue[6]+g↓、合成大西瓜 RigidBody2D、箭了又箭 DAG+HP[3]',
      '商业化：优先自愿复活 / 非强制广告与主动降难，避免强制弹窗透支留存'
    ]
  },
  {
    id: 't2',
    title: '从零做可玩原型教程',
    source: '01 12 款清单 + 02 77+ 合集 + 05 独立游戏 10 款',
    goal: '用 Skill Router 选对 1–3 个 Skill，先做灰盒原型',
    steps: [
      '确定引擎与平台（Godot / Unity / Unreal / Phaser / Roblox / Ebitengine / PixiJS / three.js / Bevy / pygame / LÖVE / Defold）',
      '让 router 先识别引擎（如 project.godot → Godot），再理解任务（如「给角色加二段跳」→ 角色移动 + 平台跳跃）',
      '只加载 1–3 个相关 Skill，不要一次加载全部 77/82 个',
      '按 prototype-fast 路径：灰盒原型 → 玩法打磨 → 继续迭代',
      '先做核心循环（移动、碰撞、得分、失败与重开），再补 UI、素材、关卡、打击感',
      '每改一个点立刻试玩；不要只让 AI 写代码不看效果'
    ]
  },
  {
    id: 't3',
    title: '像素特效制作教程',
    source: '04 pixelfx',
    goal: '用代码化像素特效替代图片序列帧，并按需导出',
    steps: [
      '安装：/plugin marketplace add patch-gg/pixelfx → /plugin install pixelfx@pixelfx（或复制 skills/pixelfx 到 ~/.claude/skills/）',
      '代码库：npm i github:patch-gg/pixelfx，或手动复制 src/core 与所需特效',
      '先定像素网格与统一调色板，再选 1–2 个特效叠加',
      '调 palette / 方向 / 速度 / seed，在演示页实时预览',
      '需要给引擎用时导出序列帧 / Sprite Sheet：node tools/render.mjs ice/frost-nova --sheet',
      '注意 MIT 许可；gallery/fonts 的 Patch Pixel 字体不在 MIT 内'
    ]
  },
  {
    id: 't4',
    title: '游戏 UI 质感教程',
    source: '06 GamRef MCP + 07 GamRef Skills',
    goal: '把「白色网页卡片 + 紫色按钮」改成有质感的游戏 UI',
    steps: [
      '先保留布局：用线框确定顶栏、分类、物品格、详情、按钮的层级与位置',
      '再接 GamRef MCP（Cursor / Claude），把真实手游 UI 的层级结构和布局喂给 AI',
      '用 GamRef Skills 的 1000+ 商业游戏 UI 骨架、9-slice、颜色 tokens、字号规范、按钮状态',
      '材质与反馈：厚实按钮、金属/木质面板、斜角、高光、投影、按钮按下回弹',
      '检查分辨率适配、对比度、文本溢出与本地化；别在游戏里塞 SaaS 模板',
      'GamRef 可能有 Pro 付费版；视频未给公开安装链接，需搜索工具全称确认授权'
    ]
  },
  {
    id: 't5',
    title: 'AI 编码与测试工作流教程',
    source: '07 四个 MCP 插件',
    goal: '让 AI 先想清楚、可回退、能自己测',
    steps: [
      '写复杂逻辑前：用 Sequential Thinking MCP 推演战斗连招 / 碰撞判定，避免伤害溢出、赋值错误、穿模、死循环',
      '大改前：用 Git MCP 自动存档（战斗系统 / 连招 / 背包 / 商店），AI 乱改 19 个文件也能回退',
      '实现功能：让 AI 小步改代码，一次只改一类体验',
      '测试：用 Playwright MCP 打开手机模拟器 / 浏览器点击测试、截图发现按钮歪 / 文字溢出并修复',
      '手感：GamRef Skills 的毫秒级顿帧（如 80ms）、震屏、受击闪白；按钮按下清脆回弹',
      '循环：推演 → 存档 → 改代码 → 自动测试 → 试玩验收'
    ]
  },
  {
    id: 't6',
    title: '上线前验收与商业化教程',
    source: '03 / 04 / 06 / 07 综合',
    goal: '从「能玩」到「敢上线」的检查清单',
    steps: [
      '玩法：3 秒看懂目标与危险；缓冲区 3~7 格且只有 1 种扰动；失败集中在 80%~91% 且可重开',
      '公平性：DAG / 逆向铺牌保证有解；不暗改概率；输了让玩家怪自己贪心',
      '美术：像素特效风格统一；UI 不是 SaaS 网页卡片；分辨率与文本溢出检查通过',
      '性能：大量对象 / 粒子 / 特效下帧率稳定；需要时降级特效或减少粒子',
      '商业化：零强制弹窗；失败时提供自愿复活 / 扩容；主动降难做口碑',
      '数据：观察重开率、首局时长、失败进度分布、7 日留存'
    ]
  }
];

const TOOL_MATRIX = [
  {
    name: 'awesome-gamedev-agent-skills',
    type: 'Skill 合集',
    url: 'https://github.com/gamedev-skills/awesome-gamedev-agent-skills',
    role: '77+（现约 82）游戏开发 Skill + router + 12 引擎 + prototype-fast',
    how: '按卡点加载 1–3 个 Skill；先让 router 识别引擎与任务',
    note: '视频发布时 77 个，仓库持续更新'
  },
  {
    name: 'pixelfx',
    type: '像素特效库 + Skill',
    url: 'https://github.com/patch-gg/pixelfx',
    role: '244 个代码化像素特效 / 21 类；支持调色板、方向、速度、seed、Sprite Sheet',
    how: '/plugin install pixelfx@pixelfx 或 npm i github:patch-gg/pixelfx',
    note: 'MIT（gallery/fonts 字体除外）'
  },
  {
    name: 'GamRef MCP',
    type: '游戏 UI MCP',
    url: '',
    role: '把真实手游 UI 层级/布局喂给 Cursor / Claude；1000+ 商业游戏 UI 骨架',
    how: '搜索 GamRef MCP；接入 Claude / Cursor（视频演示）',
    note: '视频未给公开安装链接；可能有 Pro 付费版'
  },
  {
    name: 'Playwright MCP',
    type: '测试 MCP',
    url: '',
    role: 'AI 自己打开手机模拟器 / 浏览器点击测试、截图、修复 UI',
    how: '在编码助手中接入 Playwright MCP',
    note: '更适合 Web / 模拟器；原生引擎需确认可用性'
  },
  {
    name: 'Sequential Thinking MCP',
    type: '推理 MCP',
    url: '',
    role: '写代码前推演复杂逻辑，减少伤害乱算 / 穿模 / 死循环',
    how: '战斗连招、碰撞判定、经济系统前先推演',
    note: '视频未给安装地址，按全称搜索官方来源'
  },
  {
    name: 'Git MCP',
    type: '存档 MCP',
    url: '',
    role: '自动存档 / 回退，防止 AI 小需求顺手改一堆文件',
    how: '按功能打快照：战斗系统 / 连招 / 背包 / 商店',
    note: '视频未给安装地址，按全称搜索官方来源'
  },
  {
    name: 'skills.sh',
    type: 'Skill 目录',
    url: 'https://skills.sh',
    role: '搜索 Skill 来源仓库、安装量、安全审计',
    how: '安装前查来源仓库与安全审计结果',
    note: '第 11/12 项 12 款清单 Skill 暂未检索到同名条目'
  }
];

function buildSkillsMarkdown() {
  const lines = [
    '# Skills 总览：把 3 份清单放在一起',
    '',
    '> 来源：01《12 款游戏开发 Skill 清单》+ 02《77+ 游戏开发 Skill 开源合集》+ 05《独立游戏开发最热门的 10 个 Skill》+ 04/06/07 的工具与插件。',
    '> 去重后共 23 个游戏开发 Skill + 5 个工具/插件，按用途分组；热度数字来自图文图卡，仅供选型参考。',
    ''
  ];
  for (const cat of SKILL_CATEGORIES.slice(1)) {
    const rows = SKILL_CATALOG.filter(x => x.cat === cat);
    if (!rows.length) continue;
    lines.push(`## ${cat}`, '', '| Skill | 来源 | GitHub / Skills | 用途 | 备注 |', '| --- | --- | --- | --- | --- |');
    for (const r of rows) {
      const heat = r.heat ? `（热度 ${r.heat.toLocaleString('en-US')}）` : '';
      const repo = r.repo
        ? `[${r.source}](https://github.com/${r.source}) · [skills.sh](${r.skillPage})`
        : r.searchPage
          ? `[skills.sh 搜索](${r.searchPage})（未找到同名）`
          : r.url
            ? `[GitHub](${r.url})`
            : '—';
      lines.push(`| \`${r.name}\` | ${r.sources.join(' / ')} | ${repo} | ${r.purpose}${heat} | ${r.note} |`);
    }
    lines.push('');
  }
  lines.push(
    '## 怎么选（速查）',
    '',
    '- 先路由：`router` 按引擎与任务匹配，一次只加载 1–3 个；',
    '- 从零原型：`higgsfield-game-generation` + `game-developer` + `game-engine` + `game-feel`；',
    '- 网页游戏：`develop-web-game` + `threejs-gameplay-systems` + `threejs-game-ui-designer`；',
    '- Unity：`unity-ecs-patterns`；Godot：`godot-master` + `godot-2d-movement`；',
    '- 界面：`game-ui-design` + `game-ui-ux` + `GamRef MCP / GamRef Skills`；',
    '- 素材：`pixel-art-sprites` / `pixel-art-game-assets` / `create-game-assets` + `pixelfx`；',
    '- 联机：`multiplayer-game`；关卡：`level-design` / `procedural-level-design`；存档：`save-systems`；',
    '- AI 工作流：`Sequential Thinking MCP` + `Git MCP` + `Playwright MCP` + `GamRef MCP`。',
    '',
    '## GitHub 地址与安装命令',
    '',
    '以下 21 个 Skill 通过 skills.sh 公开搜索找到同名条目（2026-12-22 核对）；`procedural-level-design` 与 `pixel-art-game-assets` 未检索到同名 Skill，仅提供搜索入口，不伪造来源。',
    ''
  );
  for (const r of SKILL_CATALOG.filter(x => x.repo)) {
    lines.push(`- \`${r.name}\` · [${r.source}](https://github.com/${r.source}) · \`${r.install}\``);
  }
  lines.push(
    '',
    '## 安装前核对',
    '',
    '- 12 款清单中的第 11/12 项在 skills.sh 未检索到同名条目（原条目已注明），不要伪造安装命令；',
    '- 其余 Skill 在 [skills.sh](https://skills.sh) 搜索名称查看来源仓库、安装量与安全审计；',
    '- 工具/插件（GamRef、Playwright、Sequential Thinking、Git）视频未给公开安装地址，按全称搜索官方来源并确认权限/费用。'
  );
  return lines.join('\n');
}

function buildTutorialsMarkdown() {
  const lines = [
    '# 教程分组：按阶段把 8 条视频串起来',
    '',
    '> 8 条视频不是 7 个孤立工具，而是一条从「玩法机制」到「原型 → 特效 → UI → 测试 → 上线」的完整路线。',
    ''
  ];
  for (const g of TUTORIAL_GROUPS) {
    lines.push(`## ${g.title}（${g.source}）`, '', `**目标**：${g.goal}`, '');
    g.steps.forEach((s, i) => lines.push(`${i + 1}. ${s}`));
    lines.push('');
  }
  lines.push('## 工具矩阵', '', '| 工具 | 类型 | 作用 | 怎么用 | 注意 |', '| --- | --- | --- | --- | --- |');
  for (const t of TOOL_MATRIX) {
    lines.push(`| ${t.name} | ${t.type} | ${t.role} | ${t.how} | ${t.note} |`);
  }
  return lines.join('\n');
}

export {
  SKILL_CATEGORIES,
  SKILL_CATALOG,
  TUTORIAL_GROUPS,
  TOOL_MATRIX,
  buildSkillsMarkdown,
  buildTutorialsMarkdown
};

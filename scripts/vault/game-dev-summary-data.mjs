/**
 * 游戏开发相关视频 / 图文详细汇总内容
 *
 * 来源：vault「游戏开发」集合 6 条 + 早期「AI 编程技能」集合 1 条（共 8 条）
 * 视频画面逐帧核对 + 抖音页面正文 + 官方仓库 README 交叉验证（2026-12-22）。
 */

const SOURCE_LINKS = [
  {
    id: '7696132553283046682',
    title: 'AI 开发小游戏，12 款游戏开发 Skill 清单',
    author: 'AISolo大西瓜',
    date: '2026-10-13',
    type: '图文',
    duration: '12 张图卡',
    url: 'https://www.douyin.com/jingxuan?modal_id=7696132553283046682',
    vaultPublicId: 'ZuAblgp9a6qO'
  },
  {
    id: '7704640171820198137',
    title: 'AI 做游戏：70+ 游戏开发 Skill 开源合集',
    author: '大豪老师（AI版）',
    date: '2026-11-05',
    type: '视频',
    duration: '00:47',
    url: 'https://www.douyin.com/jingxuan?modal_id=7704640171820198137',
    vaultPublicId: 'mWBuUu8E1Ntn'
  },
  {
    id: '7707308041925856554',
    title: '爆款小游戏的三层上瘾机关：视觉熵减 / 窄缓冲 / 近失效应',
    author: '小白也会玩AI',
    date: '2026-11-17',
    type: '视频',
    duration: '04:04',
    url: 'https://www.douyin.com/jingxuan?modal_id=7707308041925856554',
    vaultPublicId: 'L2_6rEmI3EUF'
  },
  {
    id: '7704507716705832242',
    title: '像素风游戏特效：每个特效不是图片而是一段代码（附 Skill 开源）',
    author: '阿甘探AI',
    date: '2026-11-05',
    type: '视频',
    duration: '00:29',
    url: 'https://www.douyin.com/jingxuan?modal_id=7704507716705832242',
    vaultPublicId: 'U98N34D0Avg0'
  },
  {
    id: '7715451489195412763',
    title: '独立游戏开发：最热门的 10 个 Skill',
    author: '仁戈AI 智能体',
    date: '2026-12-05',
    type: '图文',
    duration: '第 22 集',
    url: 'https://www.douyin.com/jingxuan?modal_id=7715451489195412763',
    vaultPublicId: 'SCrqgvKVWM74'
  },
  {
    id: '7714624328221874417',
    title: 'GamRef MCP：让 AI 生成有质感的游戏 UI',
    author: 'Renzo AI',
    date: '2026-12-02',
    type: '视频',
    duration: '00:50',
    url: 'https://www.douyin.com/jingxuan?modal_id=7714624328221874417',
    vaultPublicId: 'GffJ1wnI-lMD'
  },
  {
    id: '7719460517739597563',
    title: '用 AI 开发游戏必备的 4 个插件',
    author: 'Renzo AI',
    date: '2026-12-15',
    type: '视频',
    duration: '01:03',
    url: 'https://www.douyin.com/jingxuan?modal_id=7719460517739597563',
    vaultPublicId: 'Z0XipXLiSmZA'
  },
  {
    id: '7719830380836034490',
    title: '拆解 69 个爆款小游戏：3 个让人上瘾的界面细节',
    author: 'Renzo AI',
    date: '2026-12-16',
    type: '视频',
    duration: '01:22',
    url: 'https://www.douyin.com/jingxuan?modal_id=7719830380836034490',
    vaultPublicId: 'USyBHcKtWKFs'
  }
];

const ENTRY_UPDATES = {
  mWBuUu8E1Ntn: {
    summary:
      '视频推荐开源合集 awesome-gamedev-agent-skills：77 个游戏开发 Skill（GitHub 现约 82 个）覆盖角色移动、关卡设计、敌人行为、存档、打击感、游戏素材等；自带 Skill Router 按引擎与任务自动匹配，支持 Godot / Unity / Unreal / Phaser / Roblox / Ebitengine / PixiJS / three.js / Bevy / pygame / LÖVE / Defold 共 12 种引擎，并给出「灰盒原型 → 玩法打磨 → 继续迭代」的 prototype-fast 工作流。',
    docs: [
      {
        title: '完整笔记：awesome-gamedev-agent-skills（77+ 游戏开发 Skill）',
        content: `# AI 做游戏：awesome-gamedev-agent-skills

> 来源视频：https://www.douyin.com/jingxuan?modal_id=7704640171820198137
> 作者：大豪老师（AI版） · 2026-11-05 · 00:47
> 开源仓库：https://github.com/gamedev-skills/awesome-gamedev-agent-skills

## 一句话总结

视频推荐了专为 AI 编程助手准备的游戏开发 Skill 合集 **awesome-gamedev-agent-skills**：把「角色移动、关卡设计、敌人行为、存档系统、打击感、游戏素材」等高频难题拆成对应 Skill，覆盖 12 种游戏引擎；你只需说想做什么，Skill Router 会根据项目引擎和当前任务自动匹配，再用 \`prototype-fast\` 工作流从可玩原型一步步完善。

## 视频逐段内容

1. **77 个游戏开发 Skill 打包开源**：视频发布时仓库整理了 77 个游戏开发 Skill；GitHub 当前已增长到约 82 个（持续更新）。仓库定位是 "Game-dev skills for your AI coding agent. Build any game, in any engine."
2. **做游戏卡在哪，就补哪一项**：视频展示 6 类常见难题与对应 Skill：
   - 角色移动 \`godot-2d-movement\`
   - 关卡设计 \`level-design\`
   - 敌人行为 \`game-ai\`
   - 存档系统 \`save-systems\`
   - 打击感 \`game-feel\`
   - 游戏素材 \`create-game-assets\`
3. **只说想做什么，Skill 自己找**：演示了 Skill Router 的三步流程：
   - ① 识别游戏引擎：检测到 \`project.godot\` → Godot
   - ② 理解当前任务：输入「给我的角色加二段跳」→ 角色移动 + 平台跳跃
   - ③ 加载对应 Skill：只把相关 Skill 交给 AI，避免把 77 个全部塞进上下文
4. **不同引擎都有对应的 Skill**：视频列出 12 种引擎：Godot、Unity、Unreal、Phaser、Roblox、Ebitengine、PixiJS、three.js、Bevy、pygame、LÖVE、Defold。
5. **先把玩法做出来，再一步步完善**：仓库提供 \`prototype-fast\` / Game Loop 工作流，路径是：
   - 01 灰盒原型
   - 02 玩法打磨
   - 03 继续迭代
   视频强调：可以从一个可玩原型开始，也可以把手里已有的游戏继续做下去。
6. **开工，做个游戏试试！**：工具备齐后，从一个可玩的原型开始。

## 怎么用（建议流程）

1. 先把仓库克隆或加入 AI 编程助手的 Skills 目录；
2. 在项目里告诉 AI 当前引擎与目标，例如：「项目是 Godot，给角色加二段跳」；
3. 让 AI 先走 router 选择 Skill，再实现单一功能；
4. 先做灰盒原型验证核心循环，再补 UI、素材、关卡与打击感；
5. 一次只加载 1–3 个相关 Skill，改完一个点就试玩验证。

## 适用场景

- 从零做一个可玩的小游戏原型；
- 给现有项目补角色控制、敌人 AI、存档、关卡、打击感或素材；
- 需要跨 Godot / Unity / Unreal / Web 引擎找对应开发 Skill 的场景。

## 注意

- 视频发布时是 77 个 Skill，仓库会持续新增；以 GitHub README 当前列表为准；
- Skill 的引擎版本与项目实际版本要对齐，避免让 AI 混用不兼容的实现。`
      }
    ],
    prompts: [
      {
        title: '用 awesome-gamedev-agent-skills 做可玩原型',
        prompt:
          '请先用 awesome-gamedev-agent-skills 的 router 分析我的项目：引擎是 {Godot / Unity / Web}，目标玩法是 {一句话玩法}。按「识别引擎 → 拆解当前任务 → 加载 1–3 个相关 Skill」的顺序执行，先用灰盒原型做出核心循环（移动、碰撞、得分、失败与重开），再列出后续可打磨的 3 个点。不要一次性加载全部 Skill，也不要引入未使用的引擎依赖。',
        hint: '对应视频里的 Skill Router + prototype-fast 工作流'
      },
      {
        title: '给现有游戏补一个卡点',
        prompt:
          '我的游戏是 {引擎 / 技术栈}，当前卡在 {角色移动 / 关卡设计 / 敌人行为 / 存档 / 打击感 / 游戏素材}。请从 awesome-gamedev-agent-skills 里只挑选与这个问题相关的 Skill，先说明选择理由和改动清单，再按最小改动实现并给出试玩验收步骤。',
        hint: '做游戏卡在哪，就补哪一项'
      }
    ],
    links: [
      {
        title: '原视频：AI 做游戏：70+ 游戏开发 Skill 开源合集（@大豪老师（AI版））',
        url: 'https://www.douyin.com/jingxuan?modal_id=7704640171820198137',
        description: '2026-11-05 · 本条目来源视频',
        tag: '来源视频'
      },
      {
        title: 'gamedev-skills/awesome-gamedev-agent-skills',
        url: 'https://github.com/gamedev-skills/awesome-gamedev-agent-skills',
        description: '视频推荐的游戏开发 Skill 合集；含 router、12 种引擎与 prototype-fast 工作流',
        tag: 'GitHub 仓库'
      },
      {
        title: 'skills.sh — AI Agent Skills 目录',
        url: 'https://skills.sh',
        description: '查看 Skill 来源仓库、安装量与安全审计',
        tag: 'Skill 目录'
      }
    ]
  },

  L2_6rEmI3EUF: {
    summary:
      '拆解《羊了个羊》《合成大西瓜》《箭了又箭》《沙画消消》《解压打毛线》五款国民小游戏的三层上瘾机关：① 3 秒零教程的视觉熵减（玩家 3 秒内看懂目标与危险，每次点击 <150ms 消除混乱）；② 卡在人类瞬时记忆极限（3~5 个组块）的极窄缓冲区（Buffer[3..7]，7 格卡槽 / 2~5 个备用轴 / 3 滴血）；③ 前 80% 顺风、精准死在 91% 的近失效应 + 缓冲区扩容券。片尾给出三条可复用公式：Tap() → Entropy ↓、Buffer[3..7] + 1 Chaos、100% Solvable ✓。',
    docs: [
      {
        title: '完整笔记：爆款小游戏的三层上瘾机关',
        content: `# 爆款小游戏的三层上瘾机关

> 来源视频：https://www.douyin.com/jingxuan?modal_id=7707308041925856554
> 作者：小白也会玩AI · 2026-11-17 · 04:04
> 拆解对象：《羊了个羊》《合成大西瓜》《箭了又箭》《沙画消消》《解压打毛线》

## 一句话总结

五款国民小游戏剥开题材与美术，底层跑的是同一套「三层上瘾机关」：**① 3 秒零教程的视觉熵减 → ② 卡在人类瞬时记忆极限的极窄缓冲区 → ③ 80%~91% 进度上的近失效应与「缓冲区扩容券」**。片尾给程序员和独立开发者三条可复用机制公式。

## 总览：同一套三层上瘾机关

| 游戏 | 底层代码机关 | 卡点 |
| --- | --- | --- |
| 羊了个羊 | Buffer[7] | 20+ 层暗牌遮挡，栈满即死局，近失卡点 90% |
| 合成大西瓜 | RigidBody2D | 圆形滚动挤压，红线高度上限，半瓜卡小果 |
| 箭了又箭 | DAG + HP[3] | 有向无环图，弹回扣 3 滴血，倒计时施压 |
| 沙画消消 | Queue[6] + g↓ | 传送带三合一，流沙重力坍塌，实时碎最优解 |
| 解压打毛线 | SparePeg[3] | 立体缠绕压线，极限窄暂存轴，抽杂线秒锁死 |

## 第一层：3 秒零教程的视觉熵减（Voodoo 直觉铁律）

- 传统手游大忌：长篇文字引导（「新手引导 Step 1/12……点击左下角背包……」），玩家 3 秒划走；
- 玩家只看画面 3 秒，必须瞬间读懂两件事：
  - **目标是什么**：清空缠绕 / 填满画卷
  - **危险是什么**：卡槽塞满 / 越过红线
- 2025–2026 三大新锐爆款同屏实证：
  - 《箭了又箭》抽箭头
  - 《沙画消消》吸流沙
  - 《解压打毛线》扯线织画
- 机制本质：**单指输入 + 高密度「熵减反馈」**。每次点击都在 <150ms 内把混乱变成秩序：
  - 棋盘状态跃迁：无序乱麻 → 严整矩阵
  - 红轴归位 / 绿轴清空
  - 不加复杂按键，秘密不在输入，在「画面一操作就变整齐」的即时反馈。

## 第二层：卡在记忆极限边缘的「极窄缓冲区」

### 理论依据

- Nelson Cowan (2001)：人类瞬时工作记忆约 **4 ± 1 个组块**，同时只能心算 3~5 个独立组块；
- 容量记号：\`Buffer[K] · K ∈ [3, 7]\`；
- 容量太宽毫无压力，太窄寸步难行；**3~7 格**刚好让玩家觉得「我能算清」却频频爆仓。

### 两大门派

1. **离散卡槽溢出**：羊了个羊、解压打毛线、沙画消消
2. **空间与容错挤压**：合成大西瓜、箭了又箭

### 五个案例的代码机关

**① 《羊了个羊》｜20+ 层暗牌 × 7 格栈溢出（Buffer[7]）**

- 信息遮挡层：表层明牌诱饵 vs 深坑暗牌盲盒；
  - 表层可见牌可点击；
  - 下方压叠暗牌 ×150+，全遮挡；
  - 凑齐 3 张同图案 → 自动清栈释放槽位；
  - 15+ 种花色盲抽 → 极易连摸异色塞爆缓冲区。
- 7 格窄缓冲区 \`Buffer[0..6]\`：塞满 7 张异色直接栈溢出暴毙；近失卡点 90%。

**② 《解压打毛线》｜治愈毛线皮 × 极限缩槽锁死（SparePeg[3]）**

- 把冰冷五金件换成治愈毛线：**感官柔和化，底层死锁更狠**；
- 立体缠绕压线：80% 内层线头被交叉压住，必须拆外层才能看清深层颜色；
- 备用空轴大幅砍半：仅剩 2~5 个孔位（机制示意 7 格 → 2~5 格）；
- 抽杂线秒锁死。

**③ 《沙画消消》｜三桶合一 × 流沙重力坍塌（Queue[6] + g↓）**

- 流沙重力截面（g↓）动态改写底色：
  - 上层红沙 / 上层蓝沙 / 上层绿沙；
  - 最底层黄沙（优先吸附消除）；
  - 静态最优解：黄 → 绿 → 蓝，但流沙会改写最优解。
- 传送带卡槽 & 三桶合一：
  - 同色桶 200 / 200 / 200；
  - 合成减压：凑齐 3 个同色桶自动扩容，腾出传送带缓冲格；
  - 大容量黄桶 600，立省 2 个传送带槽位。
- 重力塌方破局：底层沙子一抽走，上层彩沙顺着重力哗啦坍塌，实时改写底色分布与接触面，逼玩家重新计算。

**④ 《合成大西瓜》｜圆形刚体滚动 × 几何隔离死局（RigidBody2D）**

- 圆形滚动挤压：水果按刚体滚动、互相挤压；
- 红线高度上限：越过红线即失败；
- 半瓜卡小果：几何隔离造成死局；
- 空间与容错双重挤压。

**⑤ 《箭了又箭》｜有向无环图 DAG + 碰撞弹回不死锁（DAG + HP[3]）**

- 图论本质：箭头阻挡依赖关系是**有向无环图（DAG）**，\`hasCycle() = false\`，保证 100% 有解；
  - 外层箭 A（无挡先出）→ 中层箭 B（解锁）→ 核心箭 C（清空）。
- 点错了怎么办？变红退回原位，绝不把路堵死：
  - 碰撞弹回，盘面零死锁。
- 施压闭环：
  - 9×12 点阵拐弯折线制造肉眼追踪错觉：L 形、U 形长箭头层层嵌套，稍微看走眼就会撞线；
  - 极窄「失误预算缓冲区」：3 滴血 + 倒计时（示例 00:18），仅剩 1 滴血时误触 -1。

## 第三层：前 80% 一路顺风，精准死在 91% 临界点

- 单局通关进度轨迹：**0% 开局顺畅爽感期 → 80% 沉没成本拉满 → 91% 只剩最后一角突然爆仓**；
- 案例：
  - 《沙画消消》像素小松鼠已显露 90%，偏偏最后几撮底色卡满传送带；
  - 《箭了又箭》满屏乱箭已清空大半，只剩最后几根时手滑耗尽第 3 滴血。
- **近失效应 Near-Miss**（Larche et al., 2017, PMC5445157）：
  - 滑铁卢大学 60 名消除玩家实测对比：彻底惨败 / 顺利通关 / 差一步近失；
  - 差一步近失的**心率（HR）、皮肤电唤醒（SCL）与继续游玩冲动**最强；
  - 大脑把「差一步失败」归因为「策略几乎对了」，不甘心拉满，触发所有结局里最猛烈的「再来一局」。
- **蔡格尼克效应**（Zeigarnik, 1927）：
  - 未完成执念 + 5 分钟沉没成本；
  - 对「差最后一角织完的画」念念不忘，舍不得重头再来。
- **商业化闭环**：
  - 激励视频卖的不是外挂，是「临时扩容」：\`Buffer[Full] + 扩容券（+1 槽位）\`；
  - 底部加孔位 / 清空空位、传送带 0/6 [+]/扩槽。
- **2026 爆款双进化**（DataEye & 北京商报 2026.11）：
  - 新锐标杆《箭了又箭》：通关与登录「零强制弹窗」，仅在 3 滴血耗尽失败时提供 15–30s 自愿复活广告，靠高留存稳居畅玩榜前五；
  - 四年长青《羊了个羊》：主动调低日常关卡难度，从 2022 年「0.1% 通关率」虐人热搜转向 2026 年平均 5 分钟通关的通勤轻解压习惯。

## 三条可复用机制公式（片尾）

| 层级 | 公式 | 要点 | 记号 |
| --- | --- | --- | --- |
| 入口层 | 单指输入 + 熵减反馈 | 砍掉教程弹窗与复杂按键，每次点击在 <150ms 内消除视觉混乱，3 秒建立爽感 | Tap() → Entropy ↓ |
| 架构层 | 窄缓冲区 + 单一扰动 | 容量 3~7 格，且只配 1 种动态变量（遮挡 / 流沙重力 / 刚体滚动），防大脑宕机 | Buffer[3..7] + 1 Chaos |
| 底线层 | 逆向/DAG 可解底线 | 逆向铺牌或无环图保证 100% 有解——让玩家输了怪自己贪心，不骂暗改概率 | 100% Solvable ✓ |

## 对独立开发者的启发

- 小团队做休闲爆款，真正值钱的不是堆 3D 美术，而是三条可复用机制公式；1–2 个月研发周期，轻美术重规则；
- 先设计失败边缘与重试动机，再包装玩法与奖励；
- 公平 + 主动降难做口碑，而不是靠强制广告透支留存；
- 玩家输了要怪自己贪心，而不是骂你暗改概率。`
      }
    ],
    prompts: [
      {
        title: '用三层公式设计一个休闲解谜原型',
        prompt:
          '请按「三层上瘾机关」帮我设计一个休闲解谜小游戏原型，输出可运行的单文件 HTML5 版本：\n1) 入口层：单指输入 + 熵减反馈，无教程弹窗，玩家 3 秒内看懂目标与危险，每次点击在 150ms 内消除视觉混乱；\n2) 架构层：缓冲区容量 3~7 格，只引入 1 种动态扰动（遮挡 / 流沙重力 / 刚体滚动 任选其一）；\n3) 底线层：用逆向铺牌或 DAG 保证 100% 有解，失败时不暗改概率；\n4) 给出进度曲线：0%~80% 顺畅、90% 左右出现近失卡点；\n5) 列出验收清单：目标可见、危险可见、缓冲区不超载、可重开、无死锁。',
        hint: '把视频里的三条公式直接变成可玩原型'
      },
      {
        title: '诊断我的小游戏为什么不好玩',
        prompt:
          '请用「3 秒视觉熵减 / 极窄缓冲区 / 近失效应」三层框架诊断我的小游戏：{玩法描述 + 当前问题}。逐项指出：玩家 3 秒内能否看懂目标与危险？缓冲区容量是否在 3~7 且只有一种扰动？失败是否集中在 80%~91% 且可重试？给出最小改动方案和验证指标（重开率、首局时长、失败进度分布）。',
        hint: '用来做玩法复盘与数值调优'
      }
    ],
    links: [
      {
        title: '原视频：爆款小游戏的三层上瘾机关（@小白也会玩AI）',
        url: 'https://www.douyin.com/jingxuan?modal_id=7707308041925856554',
        description: '2026-11-17 · 本条目来源视频',
        tag: '来源视频'
      },
      {
        title: 'PMC · Larche et al. (2017) 近失效应研究',
        url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC5445157/',
        description: '视频引用的近失效应（Near-Miss）实验：差一步失败与生理唤醒',
        tag: '论文'
      }
    ]
  },

  U98N34D0Avg0: {
    summary:
      'pixelfx（patch-gg/pixelfx）：244 个像素风游戏特效，每个特效不是图片/序列帧而是一小段可执行代码；覆盖火焰、爆炸、水、冰、闪电、治疗、状态、天气等 21 类，支持调色板、方向、转速、seed 调整与 Sprite Sheet 导出；附带 Claude Code Skill，可让 AI 查找、使用、导出、改造甚至生成新特效。',
    docs: [
      {
        title: '完整笔记：pixelfx 代码化像素特效 + Skill',
        content: `# 像素风游戏特效：pixelfx（每个特效是一段代码）

> 来源视频：https://www.douyin.com/jingxuan?modal_id=7704507716705832242
> 作者：阿甘探AI · 2026-11-05 · 00:29
> 开源仓库：https://github.com/patch-gg/pixelfx

## 一句话总结

**pixelfx** 把 244 个像素风游戏特效做成「一小段可执行代码」而不是图片或序列帧：可参数化调整调色板、方向、速度与 seed，支持导出 Sprite Sheet 给 Godot 等引擎；附带 Claude Code Skill，让 AI 直接查找、使用、导出、改造甚至生成新的像素特效。

## 视频看点

- 每个特效不是一张图，而是**一小段代码**（代码化特效）；
- 覆盖火焰、爆炸、闪电、冰霜、水流、治疗、状态、天气、UI、拾取等 21 类，共 244 个特效；
- 演示页可实时调节：
  - palette（调色板：volt / fire / ember / ice ...）
  - 方向、转速、速度
  - 背景（dark / ground / sky / light / black）
  - seed（随机种子）
- 颜色、方向、转速都能调整，复制即用，也能导出序列帧动画 / Sprite-sheet，用于 Godot 等引擎；
- 附带 Claude Code Skill：把 \`skills/pixelfx\` 复制到 \`~/.claude/skills/\` 或作为插件安装，然后用自然语言让 AI 查找/改造/导出/生成特效。

## 安装与使用

### 1) 作为 Claude Code 插件

\`\`\`bash
/plugin marketplace add patch-gg/pixelfx
/plugin install pixelfx@pixelfx
\`\`\`

也可以把仓库里的 \`skills/pixelfx\` 目录复制到 \`~/.claude/skills/\`。

### 2) 作为代码库

\`\`\`bash
npm i github:patch-gg/pixelfx
\`\`\`

也可以手动复制 \`src/core\` 与需要的特效目录（零依赖）。

### 3) 导出 Sprite Sheet

\`\`\`bash
node tools/render.mjs ice/frost-nova --sheet
\`\`\`

## 特效分类（21 类，共 244 个）

| 分类 | 数量 | 分类 | 数量 |
| --- | --- | --- | --- |
| moves | 12 | arcane | 12 |
| fire | 12 | holy | 10 |
| explosions | 12 | shadow | 12 |
| water | 12 | status | 13 |
| ice | 10 | nature | 13 |
| lightning | 11 | weather | 12 |
| sci-fi | 12 | ui | 12 |
| melee | 12 | pickups | 11 |
| impacts | 11 | transitions | 10 |
| projectiles | 13 | critters | 12 |
| spawn & death | 10 | | |

## 视频里的提示词示例

- "Add a frost nova to my mage's ultimate."
  - 在我的法师终极技能中加入一个霜冻新星效果。
- "Make five takes on a coin pickup sparkle and show me the best two."
  - 在捡到硬币的那一刻，进行五次尝试，然后选出最优秀的两次尝试结果展示给我。
- "Export the fire and explosions categories as sprite sheets for Godot."
  - 将包含火焰和爆炸效果的类别导出为 Sprite-sheet，以便用于 Godot 游戏开发。

## 使用建议

1. 先定像素网格与统一调色板，再选 1–2 个特效叠加，避免画面过载；
2. 用 seed 固定随机性，调色板与方向按项目主题统一；
3. 导出 Sprite Sheet 时确认帧率、画布尺寸、透明背景与引擎导入设置；
4. 许可：代码与特效为 MIT（可商用）；\`gallery/fonts\` 的 Patch Pixel 字体不在 MIT 范围内，发布前注意字体授权。`
      }
    ],
    prompts: [
      {
        title: '用 pixelfx 给技能加一个像素特效',
        prompt:
          '请使用 pixelfx（https://github.com/patch-gg/pixelfx）为我的游戏技能添加一个 {霜冻新星 / 火焰爆炸 / 闪电链} 像素特效：先说明选用的特效分类与参数（palette、方向、速度、seed），再给出可直接运行的代码或导出 Sprite Sheet 的命令；风格保持统一调色板与像素网格，并说明如何在我的引擎中播放。',
        hint: '对应视频里的 frost nova / sprite sheet 示例'
      },
      {
        title: '批量生成 5 个候选并挑 2 个',
        prompt:
          '请基于 pixelfx 的代码化特效，为「捡到金币」做一个拾取闪光特效：生成 5 个不同参数/调色板/运动方式的候选，对比它们的节奏、可读性与性能开销，选出最好的 2 个并给出可直接集成的代码。',
        hint: '对应视频里的 "Make five takes..." 用法'
      }
    ],
    links: [
      {
        title: '原视频：像素风游戏特效（@阿甘探AI）',
        url: 'https://www.douyin.com/jingxuan?modal_id=7704507716705832242',
        description: '2026-11-05 · 本条目来源视频',
        tag: '来源视频'
      },
      {
        title: 'patch-gg/pixelfx',
        url: 'https://github.com/patch-gg/pixelfx',
        description: '244 个代码化像素特效 + Claude Code Skill（MIT）',
        tag: 'GitHub 仓库'
      }
    ]
  },

  SCrqgvKVWM74: {
    summary:
      '图文《独立游戏开发：最热门的 10 个 Skill》完整清单：01 router（18,322）按引擎与任务匹配 Skill；02 game-engine（13,767）搭 2D/3D 网页游戏；03 unity-ecs-patterns（12,932）优化 Unity 大量对象；04 game-developer（7,299）核心玩法与跨平台性能；05 godot-master（5,635）规划 Godot 模块分工；06 threejs-game-ui-designer（5,043）Three.js 自适应菜单/状态栏；07 threejs-gameplay-systems（4,955）玩法循环与手感关卡；08 game-ui-design（4,849）多端菜单/状态栏可读性；09 pixel-art-sprites（3,691）像素角色/逐帧动画/可拼接地图；10 co-op-game-intro-generator（3,647）双人合作片头。',
    docs: [
      {
        title: '完整笔记：独立游戏开发最热门的 10 个 Skill',
        content: `# 独立游戏开发：最热门的 10 个 Skill

> 来源图文：https://www.douyin.com/jingxuan?modal_id=7715451489195412763
> 作者：仁戈AI 智能体 · 2026-12-05 · 第 22 集（合集·干货分享）
> 说明：本条为图文笔记，不是视频；热度数值按图文图卡记录。

## 一句话总结

整理了独立游戏开发相关的 10 个热门 Skill，覆盖：开发工具匹配、2D/3D 网页游戏搭建、Unity ECS、核心玩法与联机、Godot 项目分工、Three.js 菜单/状态栏、玩法循环与手感、跨端 UI 设计、像素角色/动画/地图素材，以及双人合作游戏片头生成。

## 10 个 Skill 清单

| # | Skill | 热度 | 用途 |
| --- | --- | ---: | --- |
| 01 | router | 18,322 | 根据项目引擎和当前任务匹配合适的开发技能 |
| 02 | game-engine | 13,767 | 借助模板搭建 2D 或 3D 网页游戏 |
| 03 | unity-ecs-patterns | 12,932 | 优化 Unity 游戏逻辑，让大量游戏对象高效运行 |
| 04 | game-developer | 7,299 | 实现核心玩法，并测试跨平台性能和联机稳定性 |
| 05 | godot-master | 5,635 | 规划 Godot 项目的系统分工，明确哪些模块能读写游戏状态 |
| 06 | threejs-game-ui-designer | 5,043 | 为 Three.js 游戏设计适配不同屏幕的菜单和状态栏 |
| 07 | threejs-gameplay-systems | 4,955 | 搭建网页游戏的玩法循环，调校操作手感和关卡难度 |
| 08 | game-ui-design | 4,849 | 按游戏类型设计菜单和状态栏，兼顾电视、掌机和手机上的可读性 |
| 09 | pixel-art-sprites | 3,691 | 绘制像素角色、逐帧动画和可无缝拼接的地图素材 |
| 10 | co-op-game-intro-generator | 3,647 | 先用预览图确认风格，再生成双人合作游戏的片头视频 |

## 按开发阶段怎么选

- **先选工具 / 入口**：router → 根据引擎和任务自动匹配
- **搭游戏骨架**：game-engine（2D/3D 网页游戏模板）
- **写核心玩法**：game-developer / threejs-gameplay-systems
- **引擎专项**：unity-ecs-patterns（Unity）、godot-master（Godot）
- **做界面**：threejs-game-ui-designer / game-ui-design
- **做美术素材**：pixel-art-sprites
- **做片头/宣传**：co-op-game-intro-generator

## 使用建议

1. 先告诉 AI 你的引擎、平台、目标与当前任务，让 router 选 1–2 个相关 Skill；
2. 不要一次把 10 个全部塞进上下文；
3. 可在 skills.sh 搜索 Skill 名称查看来源仓库、安装量与安全审计，再决定是否安装；
4. 生成后按引擎实机测试：性能、分辨率适配、输入手感与联机稳定性。`
      }
    ],
    prompts: [
      {
        title: '按 10 个 Skill 清单规划独立游戏开发',
        prompt:
          '我要开发一个独立游戏：{类型 / 引擎 / 平台 / 目标}。请参考「独立游戏开发最热门的 10 个 Skill」清单（router、game-engine、unity-ecs-patterns、game-developer、godot-master、threejs-game-ui-designer、threejs-gameplay-systems、game-ui-design、pixel-art-sprites、co-op-game-intro-generator），按我的阶段只选择最相关的 2–3 个 Skill，说明理由，并给出从原型到可玩 Demo 的分步计划与验收标准。',
        hint: '按阶段选用，不要 10 个全塞'
      },
      {
        title: '为网页游戏搭建玩法循环与 UI',
        prompt:
          '请用 threejs-gameplay-systems + threejs-game-ui-designer + game-ui-design 的思路，为我的网页小游戏 {玩法描述} 设计一个可玩原型：包含核心循环、操作手感参数、关卡难度曲线、菜单与状态栏的响应式布局；输出实现步骤和可验收的检查项。',
        hint: '网页游戏方向组合'
      }
    ],
    links: [
      {
        title: '原图文：独立游戏开发：最热门的 10 个 Skill（@仁戈AI 智能体）',
        url: 'https://www.douyin.com/jingxuan?modal_id=7715451489195412763',
        description: '2026-12-05 · 图文 · 本条目来源',
        tag: '来源图文'
      },
      {
        title: 'skills.sh — AI Agent Skills 目录',
        url: 'https://skills.sh',
        description: '搜索 Skill 名称，查看来源仓库、安装量与安全审计',
        tag: 'Skill 目录'
      }
    ]
  },

  'GffJ1wnI-lMD': {
    summary:
      'GamRef MCP：解决 Cursor / Claude 写游戏时 UI 像 SaaS 后台（紫色按钮 + 白色网页卡片）的问题。视频展示默认 AI 输出的 Engineer\'s Rage 主菜单与 Inventory 白色卡片；传统做法要写 3,023 字超长提示词、找 29 个标签参考、烧 72,510 token。GamRef 的思路是保留布局线框，再把真实手游 UI 结构喂给 AI，生成厚实黄色按钮、金属面板等有质感的游戏 UI；支持接入 Claude / Cursor。',
    docs: [
      {
        title: '完整笔记：GamRef MCP 与游戏 UI 质感',
        content: `# GamRef MCP：让 AI 生成有质感的游戏 UI

> 来源视频：https://www.douyin.com/jingxuan?modal_id=7714624328221874417
> 作者：Renzo AI · 2026-12-02 · 00:50

## 一句话总结

解决用 Cursor / Claude 写游戏时 UI 像 SaaS 后台的问题：默认 AI 会生成紫色圆角按钮 + 白色网页卡片；**GamRef MCP** 把真实手游 UI 结构喂给 AI，让界面保留正确布局骨架的同时拥有游戏质感（厚实黄色按钮、金属面板、斜角、高光与投影）。

## 视频拆解

1. **默认情况（AI 默认）**：
   - 让 AI 做游戏主菜单，得到「Engineer's Rage」：紫色圆角按钮 Start Game / Load / Settings / Quit；
   - 让 AI 做背包，得到白色网页卡片 Inventory：白底、紫色按钮、网页列表感；
   - 整体像 SaaS 后台，不像游戏。
2. **问题本质**：
   - 游戏 UI 需要厚实按钮、金属面板、斜角、高光、投影、9-slice、按钮状态等；
   - 不是简单换色，而是布局层级 + 材质 + 交互状态的系统。
3. **传统做法为什么痛苦**：
   - 写超长提示词（画面显示 3,023 字）；
   - 到处找参考（画面显示 29 个标签页）；
   - 烧掉大量 token（画面显示已用 72,510 token）；
   - 还要反复重来，甚至仍然像网页。
4. **GamRef 的做法**：
   - 先保留布局：用线框/结构骨架确定界面层级与位置；
   - 再用有质感的真实手游 UI 参考替换视觉层；
   - 接入方式：GamRef MCP 接入 Cursor 或 Claude，它会把真实手游 UI 的层级结构和布局直接喂给你的编程助手；视频原话「别在游戏里塞 SaaS 模板了」；
   - 视频结尾搜索「GamRef MCP」，展示支持 CLAUDE / CURSOR。
5. **评论区补充**：
   - 作者说明平台规则不允许发外链，需自行在公开搜索引擎搜索「GamRef MCP」；
   - 有评论问是否免费，作者回复「有 pro 版」；使用前自行确认价格与授权。

## 配套能力（来自《用 AI 开发游戏必备的 4 个插件》）

- **GamRef Skills 技能库**：
  - 1000+ 款商业游戏 UI 骨架；
  - 布局层级、9-slice、颜色 tokens、字号规范、按钮状态；
  - 毫秒级顿帧（示例 80ms）、震屏、受击闪白等手感参数；
  - 代码示例：\`import { hitStop, shake, flashWhite, fx, sfx } from "gamref-skills"\`；
  - 视频称可架进 Codex 使用。

## 适合场景

- 独立游戏主菜单、背包、HUD、商店、弹窗、结算页；
- 先让 AI 用线框锁定布局，再套游戏 UI 质感；
- 想减少「写几千字提示词 + 翻几十个参考图」的重复劳动。

## 注意

- 视频没有给出公开安装地址与价格；搜索工具全称并确认授权；
- 生成后仍要检查分辨率适配、对比度、可读性与本地化文本溢出；
- 视频中的 1000+ 骨架、毫秒级顿帧等属于工具能力/演示说法，落地前用项目实际 UI 验证。`
      }
    ],
    prompts: [
      {
        title: '用「线框 → 游戏质感」流程重做游戏背包 UI',
        prompt:
          '请按 GamRef MCP 视频里的思路，把我的游戏背包界面从「白色网页卡片」改成有质感的游戏 UI：\n1) 先保留并输出布局线框（顶栏货币、返回、左侧分类、右侧物品格、底部详情与 Equip 按钮）；\n2) 再描述材质与层级（厚实按钮、金属/木质面板、斜角、高光、投影、9-slice、按钮状态）；\n3) 给出可运行的单文件 HTML/CSS 原型，并标注哪些参数可替换为 GamRef 的真实 UI 参考。',
        hint: '对应视频里的「保留布局 + 有质感」'
      },
      {
        title: '检查 AI 生成的游戏 UI 是否像网页',
        prompt:
          '请检查下面这段游戏 UI 代码 / 截图：{粘贴代码或描述}。按游戏 UI 标准指出哪些地方像 SaaS 网页（白色卡片、紫色默认按钮、缺少层级与材质），并给出最小改动清单：按钮、面板、文字层级、状态反馈、分辨率适配。',
        hint: '用视频里的反例做自查'
      }
    ],
    links: [
      {
        title: '原视频：GamRef MCP：让 AI 生成有质感的游戏 UI（@Renzo AI）',
        url: 'https://www.douyin.com/jingxuan?modal_id=7714624328221874417',
        description: '2026-12-02 · 本条目来源视频',
        tag: '来源视频'
      },
      {
        title: '关联视频：用 AI 开发游戏必备的 4 个插件（@Renzo AI）',
        url: 'https://www.douyin.com/jingxuan?modal_id=7719460517739597563',
        description: '2026-12-15 · 同一作者的 GamRef Skills 能力补充',
        tag: '关联视频'
      }
    ]
  },

  Z0XipXLiSmZA: {
    summary:
      '用 AI 开发游戏必备的 4 个 MCP 插件：01 Playwright MCP 自动打开手机模拟器/浏览器点击测试、截图并修复按钮歪斜与文字溢出；02 Sequential Thinking 在写代码前先推演战斗连招与碰撞判定，避免伤害乱算、穿模、死循环；03 Git MCP 自动存档，AI 为小需求误改 19 个文件时可一键回退；04 GamRef MCP 提供 1000+ 商业游戏 UI 骨架、9-slice、颜色 tokens、字号规范、按钮状态，以及毫秒级顿帧、震屏、受击闪白等技能库。',
    docs: [
      {
        title: '完整笔记：用 AI 开发游戏必备的 4 个插件',
        content: `# 用 AI 开发游戏必备的 4 个插件（MCP）

> 来源视频：https://www.douyin.com/jingxuan?modal_id=7719460517739597563
> 作者：Renzo AI · 2026-12-15 · 01:03
> 视频内置章节要点：4 个 AI 游戏开发插件推荐，包括 Playwright MCP、Sequential Thinking MCP、Git MCP 和 GamRef MCP；提高开发效率，减少与 AI 扯皮的次数。

## 一句话总结

用 AI 写游戏时，给编码助手配上四个 MCP 插件：**Playwright 负责「看/测」，Sequential Thinking 负责「想清楚」，Git 负责「可回退」，GamRef 负责「游戏 UI/手感」**。四者组合减少 AI 乱改、反复返工与参数瞎调。

## 01 Playwright MCP｜让 AI 自己打开手机模拟器测试

- AI 自己打开浏览器/手机模拟器，点击页面进行测试；
- 自动截图发现问题：例如按钮歪了、文字挤出容器；
- 自己修改问题并重新测试（画面演示点击测试进度 12/28）；
- 相当于给 AI 装了「眼睛 + 鼠标」，不用人肉截图描述 bug。

## 02 Sequential Thinking MCP｜写代码前先推演逻辑

- 适合写战斗连招、碰撞判定等复杂逻辑时使用；
- 让 AI 在写代码前先在「脑子里」把步骤过几遍；
- 视频对比：
  - 没有推演时出现「烂代码」：伤害爆成 Infinity、-1e-21、\`hp = 0\` 写成赋值、\`a.x = b.x\` 直接穿模；
  - 推演后判定正确、伤害正常，避开穿模坑、乱算坑、死循环坑；
- 核心价值：少踩一堆低级坑。

## 03 Git MCP｜自动存档与回退

- 自动给项目做存档/快照；
- 演示：让 AI「帮我把按钮改成蓝色」这种小功能，AI 顺手改了 19 个文件（button.css、battle.ts、damage.ts、hitbox.ts、combo.ts、enemy.ts、skill.ts 等）；
- 有了 Git MCP 可以一键恢复到「存档1 战斗系统 / 存档2 连招 / 存档3 背包 / 存档4 商店」；
- 心态稳一半，敢让 AI 大改。

## 04 GamRef MCP｜游戏 UI 与手感技能库

- 自带游戏开发技能库 **GamRef Skills**：
  - **1000+ 款商业游戏 UI 骨架**；
  - 布局层级、9-slice、颜色 tokens、字号规范、按钮状态；
  - 毫秒级顿帧（演示 80ms）、震屏、受击闪白等手感参数；
  - 代码示例：\`import { hitStop, shake, flashWhite, fx, sfx } from "gamref-skills"\`；
  - 视频演示按钮按下「有手感」「清脆回弹」，不用自己瞎调半天参数。
- 与上一期《GamRef MCP：让 AI 生成有质感的游戏 UI》配套使用。

## 组合使用建议

1. 先让 Sequential Thinking 把战斗/碰撞/经济逻辑推演清楚；
2. 用 Git MCP 打存档，再让 AI 改代码；
3. 用 Playwright MCP 打开模拟器实测，截图发现问题后自动修；
4. 用 GamRef MCP / GamRef Skills 统一游戏 UI 质感与打击感参数；
5. 每次只改一类体验，改完立即试玩并对比。

## 注意

- 视频只做工具推荐，未给出各插件安装地址；请按插件全称在官方仓库/MCP 市场确认安装方式与权限；
- Playwright 适合 Web / 手机模拟器测试，原生引擎项目需确认可用性；
- GamRef 可能有 Pro 付费版，按需评估成本。`
      }
    ],
    prompts: [
      {
        title: '给我的 AI 游戏开发流程配齐四件套',
        prompt:
          '请帮我设计一个用 AI 开发游戏的 MCP 工具链：项目是 {引擎 / 平台 / 玩法}。按视频推荐的四件套分工——Playwright MCP（自动打开模拟器点击测试、截图修复 UI）、Sequential Thinking MCP（写战斗/碰撞逻辑前先推演）、Git MCP（自动存档与回退）、GamRef MCP（游戏 UI 骨架与顿帧/震屏/受击闪白）——给出接入顺序、每步验收点、以及出现问题时如何回退。',
        hint: '对应视频 01–04 四个插件'
      },
      {
        title: 'AI 乱改代码时如何用 Git MCP 兜底',
        prompt:
          '我的 AI 编码助手经常为一个小需求顺手改很多文件。请按 Git MCP 的思路设计一套自动存档规范：在哪些节点打快照（战斗系统 / 连招 / 背包 / 商店）、快照命名、回退触发条件、以及回退后如何让 AI 继续工作。给出可直接写入项目 AGENTS.md 的规则。',
        hint: '对应视频里的存档 1–4 与回退'
      }
    ],
    links: [
      {
        title: '原视频：用 AI 开发游戏必备的 4 个插件（@Renzo AI）',
        url: 'https://www.douyin.com/jingxuan?modal_id=7719460517739597563',
        description: '2026-12-15 · 本条目来源视频',
        tag: '来源视频'
      },
      {
        title: '关联视频：GamRef MCP：让 AI 生成有质感的游戏 UI（@Renzo AI）',
        url: 'https://www.douyin.com/jingxuan?modal_id=7714624328221874417',
        description: '2026-12-02 · GamRef MCP 的单独介绍',
        tag: '关联视频'
      }
    ]
  }
};

const SUMMARY_TITLE = 'AI 游戏开发全景：8 条视频详细汇总';

const SUMMARY_META = {
  summary:
    '游戏开发总导航 + 8 条视频/图文详细汇总：条目直达、Skills 统一分类（23 个 Skill + 5 个工具/插件，21 个已补 GitHub 地址）、教程按 6 个阶段分组、工具矩阵与提示词。3 条 Skill 清单（12 款 / 77+ 款 / 独立游戏 10 款）、三层上瘾机制、pixelfx 像素特效、GamRef MCP 与 4 个 MCP 插件。',
  tags: ['游戏开发', '导航', 'AI 游戏', '汇总', 'Skill', '独立游戏', 'VibeCoding']
};

const SUMMARY_DOCS = [
  {
    title: '8 条视频逐条详细汇总',
    content: `# AI 游戏开发全景：8 条视频详细汇总

> 汇总日期：2026-12-22
> 来源：vault「游戏开发」集合 8 条 + 早期「AI 编程技能」集合 1 条
> 说明：6 条视频已逐帧核对画面字幕，2 条图文已读取正文与图卡；仓库信息已与 GitHub README 交叉验证。

## 链接清单（共 8 条）

| # | 类型 | 标题 | 作者 | 日期 | 链接 |
| --- | --- | --- | --- | --- | --- |
| 1 | 图文 | AI 开发小游戏，12 款游戏开发 Skill 清单 | AISolo大西瓜 | 2026-10-13 | https://www.douyin.com/jingxuan?modal_id=7696132553283046682 |
| 2 | 视频 00:47 | AI 做游戏：70+ 游戏开发 Skill 开源合集 | 大豪老师（AI版） | 2026-11-05 | https://www.douyin.com/jingxuan?modal_id=7704640171820198137 |
| 3 | 视频 04:04 | 爆款小游戏的三层上瘾机关：视觉熵减 / 窄缓冲 / 近失效应 | 小白也会玩AI | 2026-11-17 | https://www.douyin.com/jingxuan?modal_id=7707308041925856554 |
| 4 | 视频 00:29 | 像素风游戏特效：每个特效不是图片而是一段代码（附 Skill 开源） | 阿甘探AI | 2026-11-05 | https://www.douyin.com/jingxuan?modal_id=7704507716705832242 |
| 5 | 图文 | 独立游戏开发：最热门的 10 个 Skill | 仁戈AI 智能体 | 2026-12-05 | https://www.douyin.com/jingxuan?modal_id=7715451489195412763 |
| 6 | 视频 00:50 | GamRef MCP：让 AI 生成有质感的游戏 UI | Renzo AI | 2026-12-02 | https://www.douyin.com/jingxuan?modal_id=7714624328221874417 |
| 7 | 视频 01:03 | 用 AI 开发游戏必备的 4 个插件 | Renzo AI | 2026-12-15 | https://www.douyin.com/jingxuan?modal_id=7719460517739597563 |
| 8 | 视频 01:22 | 拆解 69 个爆款小游戏：3 个让人上瘾的界面细节 | Renzo AI | 2026-12-16 | https://www.douyin.com/jingxuan?modal_id=7719830380836034490 |

## 01｜AI 开发小游戏：12 款游戏开发 Skill 清单（图文）

来源：https://www.douyin.com/jingxuan?modal_id=7696132553283046682
作者：AISolo大西瓜 · 2026-10-13 · 作者声明内容由 AI 生成

**核心内容**：以前做小游戏，玩法设计、引擎、界面、关卡、联机每一步都费时间；现在用 AI 编程配合合适的 Skill，可以明显提速。图文整理 12 个游戏开发 Skill：

| # | Skill | 方向 | 热度（图卡） |
| --- | --- | --- | ---: |
| 01 | higgsfield-game-generation | AI 游戏生成 / 玩法逻辑 | 26.1k |
| 02 | game-engine | 游戏引擎 / 架构思路 | 11.9k |
| 03 | multiplayer-game | 多人联机 / 实时同步 | 7.1k |
| 04 | game-developer | 通用游戏开发 | 4.5k |
| 05 | game-ui-design | 游戏 UI 设计 | 2.5k |
| 06 | game-design-theory | 游戏设计理论 | 1.8k |
| 07 | game-feel | 手感 / 反馈 / 打击感 | 1.3k |
| 08 | game-ui-ux | 游戏 UI / UX | 1.3k |
| 09 | threejs-game-ui-designer | Three.js 游戏 UI | 1.2k |
| 10 | develop-web-game | Web 小游戏开发 | 1.0k |
| 11 | pixel-art-game-assets | 像素美术 / 游戏素材 | 0.9k |
| 12 | procedural-level-design | 程序化关卡 / 地图 | 0.8k |

**推荐组合**：
- 从零做可玩原型：higgsfield-game-generation + game-developer + game-engine + game-feel
- 做联机小游戏：develop-web-game + multiplayer-game + game-ui-ux
- 界面像成熟产品：game-ui-design + game-ui-ux + threejs-game-ui-designer
- 关卡耐玩 + 素材统一：game-design-theory + procedural-level-design + pixel-art-game-assets

**备注**：第 11、12 项在 skills.sh 未检索到同名条目（vault 原条目已记录），安装前在 skills.sh 查来源仓库与安全审计。

## 02｜AI 做游戏：awesome-gamedev-agent-skills（77+ Skill 开源合集）

来源：https://www.douyin.com/jingxuan?modal_id=7704640171820198137
作者：大豪老师（AI版） · 2026-11-05 · 00:47
仓库：https://github.com/gamedev-skills/awesome-gamedev-agent-skills

**一句话**：专为 AI 编程助手准备的游戏开发 Skill 合集；视频发布时 77 个，GitHub 当前约 82 个。

**视频要点**：
1. 做游戏卡在哪，就补哪一项：角色移动 godot-2d-movement、关卡设计 level-design、敌人行为 game-ai、存档系统 save-systems、打击感 game-feel、游戏素材 create-game-assets。
2. 只说想做什么，Skill 自己找：Skill Router 三步——① 识别游戏引擎（project.godot → Godot）② 理解当前任务（给角色加二段跳 → 角色移动 + 平台跳跃）③ 加载对应 Skill。
3. 12 种引擎支持：Godot、Unity、Unreal、Phaser、Roblox、Ebitengine、PixiJS、three.js、Bevy、pygame、LÖVE、Defold。
4. 先做可玩原型，再一步步完善：prototype-fast / Game Loop：灰盒原型 → 玩法打磨 → 继续迭代。
5. 结尾：工具备齐，开工做个游戏试试。

## 03｜爆款小游戏的三层上瘾机关（04:04 深度拆解）

来源：https://www.douyin.com/jingxuan?modal_id=7707308041925856554
作者：小白也会玩AI · 2026-11-17 · 04:04
案例：《羊了个羊》《合成大西瓜》《箭了又箭》《沙画消消》《解压打毛线》

**总览**：五款游戏剥开糖衣，底层是同一套代码机关：
**① 3 秒视觉熵减 → ② 极窄缓冲区死锁 → ③ 90% 近失卖扩容券**。

**第一层：3 秒零教程的视觉熵减（Voodoo 直觉铁律）**
- 传统手游大忌：长篇文字引导，3 秒划走；
- 玩家只看画面 3 秒必须读懂：目标是什么（清空缠绕 / 填满画卷）、危险是什么（卡槽塞满 / 越过红线）；
- 三大新锐爆款：抽箭头《箭了又箭》、吸流沙《沙画消消》、扯线织画《解压打毛线》；
- 单指输入 + 高密度熵减反馈：每次点击 <150ms 内把混乱变秩序（无序乱麻 → 严整矩阵；红轴归位 / 绿轴清空）。

**第二层：卡在记忆极限边缘的极窄缓冲区**
- 理论：Nelson Cowan (2001) 人类瞬时工作记忆 4±1 个组块，同时只能心算 3~5 个独立组块；Buffer[K] K∈[3,7]；
- 容量太宽没压力，太窄寸步难行；3~7 格刚好「我能算清」却频频爆仓；
- 两大门派：离散卡槽溢出（羊了个羊 / 解压打毛线 / 沙画消消）；空间与容错挤压（合成大西瓜 / 箭了又箭）；
- 五个案例：
  - 羊了个羊 Buffer[7]：20+ 层暗牌遮挡；表层明牌诱饵 vs 深坑暗牌盲盒；15+ 花色盲抽；7 格卡槽塞满异色溢出暴毙；3 张同图案清栈；近失卡点 90%。
  - 解压打毛线 SparePeg[3]：治愈毛线皮（感官柔和化）+ 立体缠绕压线（80% 内层线头被交叉压住）；备用空轴砍半仅 2~5 孔位；抽杂线秒锁死。
  - 沙画消消 Queue[6] + g↓：传送带三合一 + 流沙重力坍塌；流沙重力截面（上层红/蓝/绿沙，最底层黄沙优先消除）；动态改写底色；三桶合一（200×3）合成减压自动扩容；黄桶 600 省 2 个传送带槽位；底层抽走上层滑落改写接触面。
  - 合成大西瓜 RigidBody2D：圆形滚动挤压 + 红线高度上限 + 半瓜卡小果；几何隔离死局。
  - 箭了又箭 DAG + HP[3]：有向无环图（hasCycle()=false）保证 100% 有解；点错变红退回原位，碰撞弹回盘面零死锁；9×12 点阵拐弯折线制造追踪错觉；3 滴血 + 倒计时（00:18），仅剩 1 滴血误触 -1。

**第三层：前 80% 一路顺风，精准死在 91% 临界点**
- 单局进度轨迹：0% 顺畅爽感期 → 80% 沉没成本拉满 → 91% 只剩最后一角突然爆仓；
- 沙画消消：像素小松鼠显露 90%，最后几撮底色卡满传送带；
- 箭了又箭：满屏乱箭清空大半，最后几根手滑耗尽第 3 滴血；
- 近失效应 Near-Miss（Larche et al., 2017, PMC5445157）：滑铁卢大学 60 名消除玩家实测，差一步近失的心率（HR）、皮肤电唤醒（SCL）与继续游玩冲动最高；大脑归因「策略几乎对了」；
- 蔡格尼克效应（Zeigarnik, 1927）：未完成执念 + 5 分钟沉没成本；
- 商业化：激励视频卖「临时扩容」——Buffer[Full] + 扩容券（+1 槽位）；底部加孔位/清空空位、传送带 0/6 [+]/扩槽；
- 2026 双进化（DataEye & 北京商报 2026.11）：
  - 《箭了又箭》：通关与登录零强制弹窗，仅 3 滴血耗尽失败时提供 15–30s 自愿复活广告，靠高留存稳居畅玩榜前五；
  - 《羊了个羊》：主动调低日常关卡难度，从 2022 年 0.1% 通关率虐人热搜转向 2026 年平均 5 分钟通关的通勤轻解压习惯。

**三条可复用公式（片尾）**：

| 层级 | 公式 | 要点 | 记号 |
| --- | --- | --- | --- |
| 入口层 | 单指输入 + 熵减反馈 | 砍掉教程弹窗与复杂按键，每次点击 <150ms 内消除视觉混乱，3 秒建立爽感 | Tap() → Entropy ↓ |
| 架构层 | 窄缓冲区 + 单一扰动 | 容量 3~7 格，只配 1 种动态变量（遮挡 / 流沙重力 / 刚体滚动） | Buffer[3..7] + 1 Chaos |
| 底线层 | 逆向/DAG 可解底线 | 逆向铺牌或无环图保证 100% 有解——输了怪自己贪心，不骂暗改概率 | 100% Solvable ✓ |

**给独立开发者**：小团队做休闲爆款，值钱的不是堆 3D 美术，而是三条可复用机制公式；1–2 个月研发周期、轻美术重规则；先设计失败边缘与重试动机，再包装玩法与奖励；公平 + 主动降难做口碑。

## 04｜像素风游戏特效：pixelfx（244 个代码化特效 + Skill）

来源：https://www.douyin.com/jingxuan?modal_id=7704507716705832242
作者：阿甘探AI · 2026-11-05 · 00:29
仓库：https://github.com/patch-gg/pixelfx

**核心**：244 个像素风特效，每一个不是图片/序列帧，而是一小段可执行代码；覆盖 21 类：moves、fire、explosions、water、ice、lightning、sci-fi、melee、impacts、projectiles、spawn & death、arcane、holy、shadow、status、nature、weather、ui、pickups、transitions、critters。

**视频演示**：
- 颜色、方向、转速都能调整；支持调色板（volt / fire / ember / ice...）、背景、seed；
- 可导出 Sprite-sheet 给 Godot 等引擎；
- 附带 Claude Code Skill：查找、使用、导出、制作特效。

**安装**：

\`\`\`bash
/plugin marketplace add patch-gg/pixelfx
/plugin install pixelfx@pixelfx
# 或把 skills/pixelfx 复制到 ~/.claude/skills/
# 或作为库：npm i github:patch-gg/pixelfx
# 导出 Sprite Sheet：node tools/render.mjs ice/frost-nova --sheet
\`\`\`

**视频示例提示词**：
- Add a frost nova to my mage's ultimate.（在法师终极技能中加入霜冻新星效果）
- Make five takes on a coin pickup sparkle and show me the best two.（做 5 个拾取金币闪光候选，挑最好的 2 个）
- Export the fire and explosions categories as sprite sheets for Godot.（导出火焰与爆炸类别为 Sprite Sheet）

**许可**：代码与特效 MIT（可商用）；gallery/fonts 的 Patch Pixel 字体不在 MIT 内。

## 05｜独立游戏开发：最热门的 10 个 Skill（图文）

来源：https://www.douyin.com/jingxuan?modal_id=7715451489195412763
作者：仁戈AI 智能体 · 2026-12-05 · 第 22 集

| # | Skill | 热度 | 用途 |
| --- | --- | ---: | --- |
| 01 | router | 18,322 | 根据项目引擎和当前任务匹配合适的开发技能 |
| 02 | game-engine | 13,767 | 借助模板搭建 2D 或 3D 网页游戏 |
| 03 | unity-ecs-patterns | 12,932 | 优化 Unity 游戏逻辑，让大量游戏对象高效运行 |
| 04 | game-developer | 7,299 | 实现核心玩法，测试跨平台性能和联机稳定性 |
| 05 | godot-master | 5,635 | 规划 Godot 项目的系统分工，明确哪些模块能读写游戏状态 |
| 06 | threejs-game-ui-designer | 5,043 | 为 Three.js 游戏设计适配不同屏幕的菜单和状态栏 |
| 07 | threejs-gameplay-systems | 4,955 | 搭建网页游戏的玩法循环，调校操作手感和关卡难度 |
| 08 | game-ui-design | 4,849 | 按游戏类型设计菜单和状态栏，兼顾电视/掌机/手机可读性 |
| 09 | pixel-art-sprites | 3,691 | 绘制像素角色、逐帧动画和可无缝拼接的地图素材 |
| 10 | co-op-game-intro-generator | 3,647 | 先用预览图确认风格，再生成双人合作游戏的片头视频 |

**按阶段选用**：router 先匹配 → game-engine 搭骨架 → game-developer / threejs-gameplay-systems 写玩法 → unity-ecs-patterns / godot-master 引擎专项 → threejs-game-ui-designer / game-ui-design 做界面 → pixel-art-sprites 做素材 → co-op-game-intro-generator 做片头。

## 06｜GamRef MCP：让 AI 生成有质感的游戏 UI

来源：https://www.douyin.com/jingxuan?modal_id=7714624328221874417
作者：Renzo AI · 2026-12-02 · 00:50

**问题**：Cursor / Claude 写游戏默认输出紫色圆角按钮 + 白色网页卡片，像 SaaS 后台（视频示例 Engineer's Rage 主菜单与 Inventory 背包）。

**旧流程痛点**：写 3,023 字超长提示词、开 29 个标签页找参考、烧 72,510 token，反复重来。

**GamRef 思路**：
1. 保留布局：先用线框/结构骨架锁定布局层级；
2. 喂真实手游 UI 结构给 AI，替换成有质感的材质（厚实黄色按钮、金属面板、斜角、高光、投影）；
3. 接入 Cursor 或 Claude，搜索「GamRef MCP」；支持 CLAUDE / CURSOR；
4. 评论区：作者说平台限制不放外链，需自行搜索；有 Pro 付费版。

**配套 GamRef Skills（见 07）**：1000+ 商业游戏 UI 骨架、布局层级、9-slice、颜色 tokens、字号规范、按钮状态；毫秒级顿帧（80ms）、震屏、受击闪白；代码 \`import { hitStop, shake, flashWhite, fx, sfx } from "gamref-skills"\`。

## 07｜用 AI 开发游戏必备的 4 个插件（MCP）

来源：https://www.douyin.com/jingxuan?modal_id=7719460517739597563
作者：Renzo AI · 2026-12-15 · 01:03

| # | 插件 | 作用 | 视频画面要点 |
| --- | --- | --- | --- |
| 01 | Playwright MCP | AI 自己打开手机模拟器/浏览器测试 | 自动点击、截图发现「按钮歪了 / 文字挤出去」，自己改到测试通过（12/28） |
| 02 | Sequential Thinking MCP | 写代码前先推演逻辑 | 战斗连招/碰撞判定；避免伤害 Infinity、hp = 0 赋值、a.x = b.x 穿模、死循环 |
| 03 | Git MCP | 自动存档与回退 | 小需求「按钮改蓝」被 AI 顺手改 19 个文件；可回到存档1 战斗系统 / 存档2 连招 / 存档3 背包 / 存档4 商店 |
| 04 | GamRef MCP | 游戏开发技能库 | 1000+ 商业游戏 UI 骨架、9-slice、颜色 tokens、字号规范、按钮状态；毫秒级顿帧、震屏、受击闪白；按钮按下清脆回弹 |

**组合价值**：Playwright 看/测 + Sequential Thinking 想清楚 + Git 可回退 + GamRef 管 UI/手感 → 减少与 AI 扯皮。

## 08｜拆解 69 个爆款小游戏：3 个让人上瘾的界面细节

来源：https://www.douyin.com/jingxuan?modal_id=7719830380836034490
作者：Renzo AI · 2026-12-16 · 01:22 · 第 2 集

**核心**：复盘 69 个跑量小游戏，沉迷往往不是玩法多厉害，而是界面交互在引导多巴胺。

- **① 进度条卡在 92%（蔡格尼克效应）**：进度条差一点满，钉住结算 / 胜利 / 开箱界面；未完成执念让玩家下意识点「再来一局」。缺口要真实可达成，不做假进度。
- **② 拇指黄金扇形区**：竖屏单手，拇指自然扫过屏幕右下 15%~35% 扇形区；不赚钱 / 低优先级按钮放左上角，赚钱 / 关键按钮放右下拇指热区；按钮尺寸分「普通 / 强化」，单手握住拇指不用挪窝，并核对跨机型热区。
- **③ 150ms 三段式爽感闭环**：0–50ms 按钮压缩回弹（确认点到）→ 50–130ms 金币沿贝塞尔曲线飞向顶栏（示例 ×1000）→ 130–150ms 顶栏图标放大 ×1.2 + 数字滚动（示例 28,980）+ 音调逐次升高。
- **AI 开发**：Codex 挂上 GamRef MCP（游戏开发技能库已安装），调用结算界面、按钮回弹、UI 布局骨架；避免生成「死板的网页布局」。
- **片尾投票**：你最容易哪个钩住？A 差一点就满的进度条 / B 大拇指边上的大按钮 / C 叮叮叮的金币。
`
  },
  {
    title: '落地路线、工具矩阵与提示词',
    content: `# 从玩法原型到上线的 AI 游戏开发工作流

> 把 8 条视频串成一条可执行的路线：先用机制公式定玩法，再用 Skill 合集搭原型，用 pixelfx / GamRef 做美术与 UI，最后用 4 个 MCP 插件测试、推演、存档、调手感。

## 一、推荐工作流（6 步）

### 第 0 步：先定玩法机制（看 03）
- 用三条公式白盒化设计：
  1. 入口层：单指输入 + 熵减反馈（<150ms 消除混乱，3 秒建立爽感）
  2. 架构层：窄缓冲区（3~7 格）+ 单一扰动（遮挡 / 流沙重力 / 刚体滚动）
  3. 底线层：逆向铺牌 / DAG 保证 100% 有解，不暗改概率
- 先写出「目标是什么 / 危险是什么 / 失败边缘在哪 / 为什么想再来一局」。

### 第 1 步：选 Skill，搭可玩原型（看 01 / 02 / 05）
- 用 router 按引擎与任务自动匹配；
- 从 12 款 / 77+ 款 / 独立游戏 10 款清单里按阶段选 1–3 个 Skill；
- 先用 \`prototype-fast\` 做灰盒原型：移动、碰撞、核心循环、得分、失败与重开；
- 引擎覆盖：Godot / Unity / Unreal / Phaser / Roblox / Ebitengine / PixiJS / three.js / Bevy / pygame / LÖVE / Defold。

### 第 2 步：做像素特效（看 04）
- 用 pixelfx 的 244 个代码化特效，先固定像素网格与调色板；
- 选 1–2 个特效叠加，调 palette / 方向 / 速度 / seed；
- 需要时导出 Sprite Sheet 给引擎，或用 Claude Code Skill 让 AI 直接改造。

### 第 3 步：做游戏 UI（看 06 / 07）
- 先线框后质感：保留布局 → 喂真实手游 UI 结构 → 生成有质感的按钮/面板；
- 用 GamRef Skills 的 1000+ 商业游戏 UI 骨架、9-slice、颜色 tokens、字号规范、按钮状态；
- 避免紫色默认按钮 + 白色网页卡片。

### 第 4 步：写复杂逻辑前先推演（看 07）
- 战斗连招、碰撞判定、经济系统先用 Sequential Thinking MCP 过几遍；
- 重点检查：伤害溢出/负数、赋值与比较、坐标穿模、死循环、边界条件。

### 第 5 步：自动测试 + 存档回退（看 07）
- Git MCP：大改前打存档（战斗 / 连招 / 背包 / 商店），小需求改爆也能回退；
- Playwright MCP：AI 自己打开手机模拟器/浏览器点击测试、截图找 UI bug、改完复测；
- 每轮只改一类体验，改完立刻试玩对比。

### 第 6 步：调手感与上线前验收（看 03 / 04 / 06 / 07）
- 打击感：毫秒级顿帧（如 80ms）、震屏、受击闪白、音效、按钮按下回弹；
- 玩法：检查失败进度是否集中在 80%~91%，重开是否顺畅；
- 商业化：优先考虑自愿复活 / 非强制广告与主动降难，避免强制弹窗透支留存；
- UI：分辨率适配、对比度、文本溢出、本地化检查。

## 二、工具矩阵（按问题选工具）

| 你遇到的问题 | 推荐工具 / 视频 | 怎么用 |
| --- | --- | --- |
| 不知道做什么玩法 / 玩家为什么上瘾 | 03 三层上瘾机关 | 用三条公式写玩法规则与失败曲线 |
| 不知道用哪个 Skill / 引擎不会选 | 01 / 02 / 05 + router | 说清引擎与任务，让 router 选 1–3 个 Skill |
| 角色移动 / 关卡 / 敌人 / 存档 / 打击感 / 素材 | 02 awesome-gamedev-agent-skills | 按卡点加载对应 Skill，prototype-fast 迭代 |
| 缺少像素风特效 | 04 pixelfx | 选特效、调 palette/方向/速度/seed，导出 Sprite Sheet |
| AI 画的 UI 像 SaaS 网页 | 06 GamRef MCP + 07 GamRef Skills | 线框锁布局 → 真实手游 UI 参考 → 有质感 UI |
| AI 写的战斗/碰撞逻辑有 bug | 07 Sequential Thinking MCP | 写代码前先推演步骤与边界 |
| AI 小需求乱改一堆文件 | 07 Git MCP | 自动存档，按功能快照回退 |
| UI 按钮歪 / 文字溢出没人测 | 07 Playwright MCP | AI 自动打开模拟器点击、截图、修复、复测 |
| 缺少多引擎 Skill 清单 | 01 / 05 | 按 12 款 / 10 款清单选型，skills.sh 查来源 |

## 三、可直接复制的提示词

### 提示词 A：用三层公式做休闲解谜原型
\`\`\`
请按「三层上瘾机关」帮我设计一个休闲解谜小游戏原型，输出可运行的单文件 HTML5 版本：
1) 入口层：单指输入 + 熵减反馈，无教程弹窗，玩家 3 秒内看懂目标与危险，每次点击在 150ms 内消除视觉混乱；
2) 架构层：缓冲区容量 3~7 格，只引入 1 种动态扰动（遮挡 / 流沙重力 / 刚体滚动 任选其一）；
3) 底线层：用逆向铺牌或 DAG 保证 100% 有解，失败时不暗改概率；
4) 给出进度曲线：0%~80% 顺畅、90% 左右出现近失卡点；
5) 列出验收清单：目标可见、危险可见、缓冲区不超载、可重开、无死锁。
\`\`\`

### 提示词 B：用 Skill Router 做可玩原型
\`\`\`
请用 awesome-gamedev-agent-skills 的 router 分析我的项目：引擎是 {Godot / Unity / Web}，目标玩法是 {一句话玩法}。
按「识别引擎 → 拆解当前任务 → 加载 1–3 个相关 Skill」执行，先用灰盒原型做出核心循环（移动、碰撞、得分、失败与重开），再列出后续可打磨的 3 个点。不要一次性加载全部 Skill。
\`\`\`

### 提示词 C：给技能加 pixelfx 像素特效
\`\`\`
请使用 pixelfx（https://github.com/patch-gg/pixelfx）为我的游戏技能添加一个 {霜冻新星 / 火焰爆炸 / 闪电链} 像素特效：
先说明选用的特效分类与参数（palette、方向、速度、seed），再给出可直接运行的代码或导出 Sprite Sheet 的命令；风格保持统一调色板与像素网格，并说明如何在我的引擎中播放。
\`\`\`

### 提示词 D：用 GamRef 思路重做游戏 UI
\`\`\`
请按 GamRef MCP 的思路，把我的游戏 {背包 / 主菜单 / 商店} 从「白色网页卡片」改成有质感的游戏 UI：
1) 先保留并输出布局线框；
2) 再描述材质与层级（厚实按钮、金属/木质面板、斜角、高光、投影、9-slice、按钮状态）；
3) 给出可运行的单文件 HTML/CSS 原型，并标注哪些参数可替换为 GamRef 的真实 UI 参考。
\`\`\`

### 提示词 E：配齐 AI 游戏开发四件套
\`\`\`
请帮我设计一个用 AI 开发游戏的 MCP 工具链：项目是 {引擎 / 平台 / 玩法}。
按四件套分工：Playwright MCP（自动打开模拟器点击测试、截图修复 UI）、Sequential Thinking MCP（写战斗/碰撞逻辑前先推演）、Git MCP（自动存档与回退）、GamRef MCP（游戏 UI 骨架与顿帧/震屏/受击闪白）。
给出接入顺序、每步验收点、以及出现问题时如何回退。
\`\`\`

## 四、来源与待核实项

- 8 条来源链接见「相关链接」积木与本汇总文档开头；
- 视频 03 引用：Larche et al. (2017) PMC5445157；Nelson Cowan (2001)；Zeigarnik (1927)；DataEye & 北京商报 (2026.11)；
- pixelfx 仓库已核对：https://github.com/patch-gg/pixelfx （244 effects / 21 categories / MIT，字体除外）；
- awesome-gamedev-agent-skills 仓库已核对：https://github.com/gamedev-skills/awesome-gamedev-agent-skills （当前约 82 个 Skill / 12 引擎）；
- GamRef MCP 与四个 MCP 插件：视频未提供公开安装链接/价格，使用前请按工具全称搜索官方来源并确认授权与费用；
- 12 款 / 10 款 Skill 清单的热度与名称来自图文原帖，安装前请在 skills.sh 查看来源仓库、安装量与安全审计。`
  }
];

const SUMMARY_PROMPTS = [
  {
    title: '按 8 条视频规划我的 AI 游戏开发路线',
    prompt:
      '我想用 AI 做一个 {类型} 小游戏，目标平台是 {Web / 手机 / 桌面}，引擎是 {Godot / Unity / Three.js / 其他}。请结合 8 条游戏开发视频的要点，给我一份分阶段计划：\n1) 先用「3 秒熵减 / 窄缓冲区 / 近失效应」三条公式定核心玩法与失败曲线；\n2) 从 12 款 / 77+ 款 / 独立游戏 10 款 Skill 清单中只选 2–3 个相关 Skill；\n3) 说明原型阶段用哪些 Skill、特效阶段是否用 pixelfx、UI 阶段如何用 GamRef 思路；\n4) 测试阶段如何组合 Playwright MCP / Sequential Thinking / Git MCP / GamRef；\n5) 每阶段给出可验收的交付物与风险。',
    hint: '跨 8 条视频的总规划提示词'
  },
  {
    title: '汇总成团队可执行的开发规范',
    prompt:
      '请把下面 8 条游戏开发视频的核心结论整理成一份团队可执行的《AI 游戏开发规范》：{粘贴或引用本汇总}。要求包含：玩法机制检查（三条公式）、Skill 选用规则（按引擎/任务路由、一次 1–3 个）、美术与特效规范（pixelfx / GamRef UI 骨架）、AI 编码流程（先推演、再存档、自动测试）、上线前验收清单。用简洁条目输出，不要堆概念。',
    hint: '把汇总变成团队规范'
  }
];

const SUMMARY_LINKS = [
  ...SOURCE_LINKS.map(item => ({
    title: `原${item.type === '图文' ? '图文' : '视频'}：${item.title}（@${item.author}）`,
    url: item.url,
    description: `${item.date} · ${item.type}${item.duration ? ' · ' + item.duration : ''} · 本汇总来源`,
    tag: item.type === '图文' ? '来源图文' : '来源视频'
  })),
  {
    title: 'gamedev-skills/awesome-gamedev-agent-skills',
    url: 'https://github.com/gamedev-skills/awesome-gamedev-agent-skills',
    description: '77+ 游戏开发 Skill 合集（当前约 82 个）、Skill Router、12 种引擎与 prototype-fast 工作流',
    tag: 'GitHub 仓库'
  },
  {
    title: 'patch-gg/pixelfx',
    url: 'https://github.com/patch-gg/pixelfx',
    description: '244 个代码化像素特效 + Claude Code Skill（MIT，字体除外）',
    tag: 'GitHub 仓库'
  },
  {
    title: 'skills.sh — AI Agent Skills 目录',
    url: 'https://skills.sh',
    description: '搜索 Skill 名称、来源仓库、安装量与安全审计',
    tag: 'Skill 目录'
  },
  {
    title: 'PMC · Larche et al. (2017) 近失效应研究',
    url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC5445157/',
    description: '视频 03 引用的近失效应实验（差一步失败与生理唤醒）',
    tag: '论文'
  }
];

const COLLECTION_DOC = `# 游戏开发

收集与游戏开发相关的视频 / 图文：AI 游戏 Skill 清单、爆款小游戏机制、像素特效、游戏 UI 与 AI 开发插件。已逐条读取并整理成详细笔记；总导航见下方。

## 总导航（先看这里）

- **AI 游戏开发全景：8 条视频详细汇总**（总导航 / Skills 统一目录 / 教程分组 / 工具矩阵 / 提示词）
  [打开汇总条目](item/5yDZPMQXJzuA)

## 条目导航

### Skill 清单

- [AI 开发小游戏：12 款游戏开发 Skill 清单](item/ZuAblgp9a6qO)（位于「AI 编程技能」集合；图文 · @AISolo大西瓜）
- [AI 做游戏：70+ 游戏开发 Skill 开源合集](item/mWBuUu8E1Ntn)（77+ Skill / 12 引擎 / Skill Router / prototype-fast · @大豪老师（AI版））
- [独立游戏开发：最热门的 10 个 Skill](item/SCrqgvKVWM74)（10 个热门 Skill 热度与用途 · @仁戈AI 智能体）

### 玩法机制

- [爆款小游戏的三层上瘾机关](item/L2_6rEmI3EUF)（3 秒视觉熵减 / 极窄缓冲区 / 近失效应 + 三条机制公式 · @小白也会玩AI）

### 美术 / UI / 开发插件

- [像素风游戏特效：pixelfx](item/U98N34D0Avg0)（244 个代码化像素特效 + Claude Code Skill · @阿甘探AI）
- [GamRef MCP：让 AI 生成有质感的游戏 UI](item/GffJ1wnI-lMD)（真实手游 UI 结构喂给 AI · @Renzo AI）
- [用 AI 开发游戏必备的 4 个插件](item/Z0XipXLiSmZA)（Playwright / Sequential Thinking / Git / GamRef · @Renzo AI）
- [拆解 69 个爆款小游戏：3 个让人上瘾的界面细节](item/USyBHcKtWKFs)（92% 进度条 / 拇指黄金扇形区 / 150ms 三段式爽感闭环 · @Renzo AI）

## Skills GitHub 地址

总导航的「Skills 总览」可搜索筛选 23 个 Skill + 5 个工具/插件，并已为 21 个同名 Skill 补上 GitHub 仓库与 skills.sh 页面：
- 77+ 合集：https://github.com/gamedev-skills/awesome-gamedev-agent-skills
- pixelfx：https://github.com/patch-gg/pixelfx
- 其余见汇总条目「Skills 总览」每个 Skill 卡片上的 GitHub / skills.sh 链接（2 个未找到同名的只给搜索入口）。

## 来源链接（共 8 条）

1. **AI 开发小游戏：12 款游戏开发 Skill 清单**（图文 · @AISolo大西瓜 · 2026-10-13）
   https://www.douyin.com/jingxuan?modal_id=7696132553283046682
2. **AI 做游戏：70+ 游戏开发 Skill 开源合集**（视频 · @大豪老师（AI版） · 2026-11-05）
   https://www.douyin.com/jingxuan?modal_id=7704640171820198137
3. **爆款小游戏的三层上瘾机关：视觉熵减 / 窄缓冲 / 近失效应**（视频 · @小白也会玩AI · 2026-11-17）
   https://www.douyin.com/jingxuan?modal_id=7707308041925856554
4. **像素风游戏特效：每个特效不是图片而是一段代码**（视频 · @阿甘探AI · 2026-11-05）
   https://www.douyin.com/jingxuan?modal_id=7704507716705832242
5. **独立游戏开发：最热门的 10 个 Skill**（图文 · @仁戈AI 智能体 · 2026-12-05）
   https://www.douyin.com/jingxuan?modal_id=7715451489195412763
6. **GamRef MCP：让 AI 生成有质感的游戏 UI**（视频 · @Renzo AI · 2026-12-02）
   https://www.douyin.com/jingxuan?modal_id=7714624328221874417
7. **用 AI 开发游戏必备的 4 个插件**（视频 · @Renzo AI · 2026-12-15）
   https://www.douyin.com/jingxuan?modal_id=7719460517739597563
8. **拆解 69 个爆款小游戏：3 个让人上瘾的界面细节**（视频 · @Renzo AI · 2026-12-16）
   https://www.douyin.com/jingxuan?modal_id=7719830380836034490

## 怎么用

1. 先打开「AI 游戏开发全景」的「导航」标签，直达条目或 Skills GitHub；
2. 「Skills 总览」按分类筛选 / 搜索，点卡片上的 GitHub 或 skills.sh 直接导航；
3. 「教程路线」按阶段落地：玩法机制 → 原型 → 像素特效 → 游戏 UI → 编码测试 → 上线验收；
4. 复制各条目的提示词，替换项目引擎与玩法后交给 AI。`;

export {
  SOURCE_LINKS,
  ENTRY_UPDATES,
  SUMMARY_TITLE,
  SUMMARY_META,
  SUMMARY_DOCS,
  SUMMARY_PROMPTS,
  SUMMARY_LINKS,
  COLLECTION_DOC
};

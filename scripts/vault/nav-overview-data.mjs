/**
 * 底部导航动效导航（集合 25 的导航条目 + 汇总内容）
 */
import { EFFECTS, EFFECT_KEYS, SOURCE_URL, VIDEO_NOTE } from './nav-effects-data.mjs';
import { ELASTIC_TAB } from './elastic-tab-data.mjs';

const NAV_OVERVIEW_TITLE = '底部导航动效导航：7 种动效 + 12 种扩展类型';

const ELASTIC_NAV = {
  key: 'elastic-tab',
  publicId: 'L8-F57P-wenx',
  title: '弹性标签（Elastic Tab）',
  en: 'Elastic Tab',
  slug: '弹性标签',
  accent: '#ff9d3c',
  summary: ELASTIC_TAB.summary,
  scenario: '想要弹簧物理手感：胶囊指示器追赶目标、途中横向拉伸、落地压扁回弹；支持拖动预览',
  pick: '点击 / 拖动都要有弹性：弹簧位移 + 横向拉伸 + 落地回弹 + 标签弹性展开',
  avoid: '需要极低动效或极度克制的工具型导航（弹簧动画有视觉存在感）',
  motion: ELASTIC_TAB.motion,
  prompt: ELASTIC_TAB.prompt
};

const NAV_ENTRIES = {
  'ball-drop': {
    publicId: '1I3pjdTwly_8',
    title: '弹球落槽（Ball Drop）',
    pick: '想用看得见的落点强化点击反馈：圆球沿抛物线跃向目标，凹槽下沉接住并压扁回弹',
    scenario: '轻游戏 / 社区 / 娱乐类 App 的底部导航；点击动作本身值得被看见',
    avoid: '信息密度很高、需要快速静默切换的工具型 App'
  },
  'expanding-tab': {
    publicId: 'yr9-qImoaNXY',
    title: '伸缩展签（Expanding Tab）',
    pick: '想省空间又想让当前页名称始终可见：选中项展开彩色底 + 文字，其余只留图标',
    scenario: '4 项以内的通用 App 导航；需要明确告诉用户「现在在哪一页」',
    avoid: '导航项超过 5 个或文案很长的场景（文字空间不够）'
  },
  'split-frame': {
    publicId: 's4XjL6sBdlyj',
    title: '双线合框（Split Frame）',
    pick: '想要编辑 / 科技感：旧方框断开，上下两条线分别沿导航上/下沿滑向目标，等齐后合成新框',
    scenario: '深色工具、创作类、影音类 App；强调选中框的「拼合」感',
    avoid: '极简或低动效偏好场景；线条动画在窄屏可能显得过细'
  },
  'flip-tab': {
    publicId: 'pXCw2L6X1Eru',
    title: '机械翻牌（Flip Tab）',
    pick: '想要机械 / 复古 / 实体按键感：翻牌绕水平中缝翻面，最薄时换面，旧项反向翻回图标',
    scenario: '游戏化产品、复古 / 掌机风 UI、需要强物理隐喻的导航',
    avoid: '频繁快速切换的场景（翻面有视觉过程，节奏偏重）'
  },
  'swipe-zoom': {
    publicId: '83ITwi1pEoe7',
    title: '滑动放大（Swipe Zoom）',
    pick: '移动端想支持拖动预览：按住左右拖动，最近项上浮放大、气泡跟随，松手才切页，拖出取消',
    scenario: '手机端 4 项导航、希望单手拖动快速定位；也适合演示手势交互',
    avoid: '桌面端为主或需要极快点击切换的场景'
  },
  'back-to-top': {
    publicId: 'SrvlRB8odpdZ',
    title: '再点回顶（Back to Top）',
    pick: '长列表页面：滚动超过阈值后当前项图标上滑变向上箭头，再点当前项回顶，进度环随实际回滚画满',
    scenario: '信息流 / 商品列表 / 内容社区等长滚动页面；复用当前导航项，不额外占悬浮按钮',
    avoid: '没有长列表、每页都很短的场景'
  }
};

const NAV_COLLECTION_DOC = `# 底部导航动效

收集底部导航（Tab Bar）的有手感动效：弹球落槽、伸缩展签、双线合框、机械翻牌、滑动放大、再点回顶。一种动效一个条目（独立封面、独立交互演示、独立提示词），统一放在本目录下。

## 总导航（先看这里）

- **底部导航动效导航：7 种动效 + 12 种扩展类型**
  [打开导航条目](item/__NAV_OVERVIEW_ID__)（导航 / 选型 / 更多类型 / 参数对比 / 全部提示词，含 7 个条目直达）
- **原视频**：6 种底部导航动效，附 AI 提示词（@林逸AIGC · 2026-12-13）
  ${SOURCE_URL}
- **自研扩展 07**：弹性标签（Elastic Tab）——弹簧指示器 + 横向拉伸 + 拖动预览

## 7 个条目

1. [弹球落槽（Ball Drop）](item/1I3pjdTwly_8)：圆球带图标沿抛物线跃向目标，落地凹槽下沉、压扁回弹；连点从当前位置改飞，点当前项不跳。
2. [伸缩展签（Expanding Tab）](item/yr9-qImoaNXY)：总宽固定，选中项展开彩色底 + 文字，旧项收窄多少新项展开多少，文字过半才出现且不换行。
3. [双线合框（Split Frame）](item/s4XjL6sBdlyj)：旧方框断开，上下两条线分别沿导航上/下沿滑向目标，先到的等齐后合拢成新框，目标图标填色。
4. [机械翻牌（Flip Tab）](item/pXCw2L6X1Eru)：翻牌绕水平中缝翻面，最薄时换面，旧项反向翻回图标，阴影随折角变化。
5. [滑动放大（Swipe Zoom）](item/83ITwi1pEoe7)：按住左右拖动预览，最近项放大、两侧缩小、气泡跟随；松手才切页，拖出取消。
6. [再点回顶（Back to Top）](item/SrvlRB8odpdZ)：列表滚动超过阈值后当前项变向上箭头，再点回顶，进度环随实际回滚画满，手动滑动立即打断。
7. [弹性标签（Elastic Tab）](item/L8-F57P-wenx)（自研扩展）：选中项是带弹簧物理的胶囊指示器，点击 / 拖动时追赶目标、横向拉伸、落地压扁回弹；选中项弹性展开图标 + 文字。

## 更多类型（导航条目内「更多类型」）

除 6 种视频动效外，导航条目还整理了 12 种底部导航结构 / 交互类型：标准固定导航、浮动胶囊、中心凸起 FAB / 缺口底栏、可横滑标签栏、底部应用栏、自适应 Navigation Rail、分段胶囊 / 滑动指示器、中心展开菜单、徽标 / 状态点、手势横滑联动、玻璃拟态 / 液态玻璃、更多 / 溢出收纳；每种都有**可点击的小预览 + 可复制的提示词**，可与 6 种动效自由组合。

## 怎么选

| 你的需求 | 推荐模式 |
| --- | --- |
| 点击要有「落点」和弹性反馈 | 弹球落槽 |
| 想让当前页名称始终清晰、省空间 | 伸缩展签 |
| 深色工具 / 科技 / 编辑感 | 双线合框 |
| 机械 / 复古 / 游戏化物理感 | 机械翻牌 |
| 手机端拖动预览、松手切页 | 滑动放大 |
| 长列表快速回顶、不额外加悬浮按钮 | 再点回顶 |
| 弹性 / 弹簧手感 + 拖动预览 | 弹性标签（自研扩展） |

## 使用方式

1. 先在「底部导航动效导航」按选型表选模式；
2. 进入对应条目看动效参数、常见写法对比与验收清单；
3. 复制视频原版提示词或增强版提示词给 AI；
4. 用重写后的交互演示核对点击 / 拖动 / 回顶 / reduced-motion。`;

const NAV_MARKDOWN_DOCS = [
  {
    title: '6 种底部导航动效导航与选型',
    content: `# 底部导航动效：6 种模式导航与选型

> 来源视频：${SOURCE_URL}
> 作者：@林逸AIGC · 2026-12-13 · 04:27
> 集合：前端开发 / 组件 / 底部导航动效

## 6 个条目直达

| # | 模式 | 核心动效 | 适合场景 | 条目 |
| --- | --- | --- | --- | --- |
| 01 | 弹球落槽 Ball Drop | 圆球沿抛物线跃向目标，凹槽下沉接住，压扁回弹 | 轻游戏 / 社区 / 娱乐；点击动作值得被看见 | [打开](../item/1I3pjdTwly_8) |
| 02 | 伸缩展签 Expanding Tab | 总宽固定，旧项收窄多少新项展开多少，过半显字 | 4 项以内通用 App；当前页名称要清晰 | [打开](../item/yr9-qImoaNXY) |
| 03 | 双线合框 Split Frame | 旧框断开，上下两条线滑向目标，等齐后合成新框 | 深色工具 / 创作 / 影音；科技与编辑感 | [打开](../item/s4XjL6sBdlyj) |
| 04 | 机械翻牌 Flip Tab | 翻牌绕水平中缝翻面，最薄时换面 | 游戏化 / 复古 / 掌机风；物理按键隐喻 | [打开](../item/pXCw2L6X1Eru) |
| 05 | 滑动放大 Swipe Zoom | 按住拖动预览，最近项放大 + 气泡，松手切页 | 手机端 4 项导航；单手拖动 | [打开](../item/83ITwi1pEoe7) |
| 06 | 再点回顶 Back to Top | 滚动后当前项变向上箭头，再点回顶 + 进度环 | 长列表 / 信息流；不多加悬浮按钮 | [打开](../item/SrvlRB8odpdZ) |

## 选型速查

- **点击要有落点与弹性** → 弹球落槽
- **省空间 + 当前页名称常显** → 伸缩展签
- **深色工具 / 科技编辑感** → 双线合框
- **机械 / 复古 / 游戏化** → 机械翻牌
- **手机端拖动预览** → 滑动放大
- **长列表回顶** → 再点回顶

## 交互演示重写说明

本次把 6 个条目的交互演示全部重写/修复：
- 初始页面状态正确显示首屏内容（不再出现空白渐变图）；
- 弹球落槽修复 active 项误套橙色胶囊、目标图标显示「undefined」的问题；
- 双线合框修复目标图标被整块填色成圆点的问题，改为描边 + 淡色描边底；
- 机械翻牌重写为稳定的 3D 翻牌（未选中显示图标，选中显示彩色底 + 文字），不再出现翻回时被旧动画锁在 90° 的半截翻牌；
- 滑动放大用真实 Pointer Events 验证：拖动预览、松手切页、拖出取消；
- 再点回顶修复切换到其他标签后箭头失效的问题：任意当前项都能变向上箭头，进度环按实际回滚距离计算，手动滑动会立即打断。`
  },
  {
    title: '动效参数与验收速查',
    content: `# 6 种底部导航动效参数速查

> 参数来自各条目 motion-block；时长 / 缓动 / 触发 / 变化属性 / reducedMotion 均为视频要点整理。

${EFFECT_KEYS.map(k => {
  const e = EFFECTS[k];
  const m = e.motion;
  return `## ${e.no}｜${e.slug} ${e.en}

- **时长**：${m.duration}
- **延迟**：${m.delay}
- **缓动**：${m.easing}
- **触发**：${m.trigger}
- **变化属性**：${m.transform}
- **降级**：${m.reducedMotion}
- **注意**：${m.note}
- **条目**：[打开](../item/${NAV_ENTRIES[k].publicId})
- **提示词**：${e.prompt}
`;
}).join('\n')}
## 通用验收

- [ ] 4 项导航结构稳定，点击当前项不重复触发动画
- [ ] 连点 / 中途切换不堆积动画实例，状态最终正确
- [ ] 支持键盘左右键切换与 aria-current="page"
- [ ] prefers-reduced-motion 时关闭位移 / 翻转 / 缩放，只保留直接切换
- [ ] 窄屏下文字不溢出、导航不换行、触控区域足够
- [ ] 不依赖外部资源，单文件 HTML 可离线打开`
  }
];

const NAV_PROMPTS = [
  {
    title: '帮我选一种底部导航动效',
    prompt:
      '我的 App 是 {类型}，底部导航有 {4} 项，主要使用场景是 {手机端 / 桌面端 / 长列表}。请在弹球落槽 / 伸缩展签 / 双线合框 / 机械翻牌 / 滑动放大 / 再点回顶 6 种模式中推荐 1 种，说明：为什么适合、不适合什么场景、需要的动效参数（时长 / 缓动 / 触发）、无障碍降级方式，并给出可复制的实现提示词。',
    hint: '按导航条目里的选型表快速收敛'
  },
  {
    title: '按选定模式做一个四项底部导航',
    prompt:
      '请按 {弹球落槽 / 伸缩展签 / 双线合框 / 机械翻牌 / 滑动放大 / 再点回顶} 做一个单文件 HTML 四项底部导航演示（首页 / 发现 / 收藏 / 我的）：包含页面切换内容、当前项 aria-current="page"、键盘左右键切换、连点边界处理，以及 prefers-reduced-motion 降级。不要引入外部依赖。',
    hint: '把方括号里的模式替换成你选的模式'
  }
];

const NAV_MORE_TYPES = [
  {
    no: '07',
    group: '布局结构',
    name: '标准固定导航',
    en: 'Standard Fixed Tab Bar',
    desc: '3–5 个等宽入口，图标 + 文字，选中项带高亮指示（Material 3 navigation bar 的胶囊指示 / iOS tab bar 的着色图标）。',
    fit: '大多数 App 的默认选择；入口稳定、可预期。',
    avoid: '超过 5 个入口（挤爆或需要折叠），或核心动作是「新建」而非「切换页面」。',
    refs: [
      { label: 'Material 3 · Navigation bar', url: 'https://m3.material.io/components/navigation-bar/overview' },
      { label: 'Apple HIG · Tab bars', url: 'https://developer.apple.com/design/human-interface-guidelines/tab-bars' }
    ]
  },
  {
    no: '08',
    group: '布局结构',
    name: '浮动胶囊导航',
    en: 'Floating Pill Bar',
    desc: '导航条脱离屏幕底边、做成圆角胶囊悬浮在内容上方；常用毛玻璃 / 描边 / 投影，内容可从下方透出。',
    fit: '内容沉浸型页面（视频、地图、图像、阅读）；想弱化导航存在感、强调内容。',
    avoid: '表单 / 工具类高密度页面；底部有系统手势条或需要贴底固定操作时易冲突。',
    refs: []
  },
  {
    no: '09',
    group: '布局结构',
    name: '中心凸起 FAB / 缺口底栏',
    en: 'Center FAB / Notched Bottom Bar',
    desc: '中间主操作按钮凸起或嵌入底栏缺口（Bottom App Bar + docked FAB），两侧放次级导航。',
    fit: '创作、发布、扫码、下单等有明确第一动作的产品。',
    avoid: '中心按钮职责不明确，或只是把普通 Tab 硬做成凸起。',
    refs: [
      { label: 'Material 3 · Bottom app bar', url: 'https://m3.material.io/components/bottom-app-bar/overview' },
      { label: 'Material 3 · FAB', url: 'https://m3.material.io/components/floating-action-button/overview' }
    ]
  },
  {
    no: '10',
    group: '布局结构',
    name: '可横滑标签栏',
    en: 'Scrollable Tabs',
    desc: '标签超过一屏时可横向滚动，选中项自动滚入可视区域；常用于底部分类、频道或内容分区。',
    fit: '入口超过 5 个或内容是分类 / 频道结构（视频、资讯、商品）。',
    avoid: '只有 3–4 个核心页面时会让用户误以为还有隐藏入口。',
    refs: [{ label: 'Material 3 · Tabs', url: 'https://m3.material.io/components/tabs/overview' }]
  },
  {
    no: '11',
    group: '布局结构',
    name: '底部应用栏',
    en: 'Bottom App Bar',
    desc: '贴底的上下文操作栏：放当前页面的动作（分享、删除、筛选）与溢出菜单，而不是主导航。',
    fit: '编辑、选择模式、上下文操作多的工具页面。',
    avoid: '把它当主导航用；页面切换仍应由 Tab Bar / Rail 负责。',
    refs: [{ label: 'Material 3 · Bottom app bar', url: 'https://m3.material.io/components/bottom-app-bar/overview' }]
  },
  {
    no: '12',
    group: '布局结构',
    name: '自适应导航栏',
    en: 'Adaptive Navigation Rail',
    desc: '手机用底部导航，平板 / 折叠屏 / 桌面切换为侧边 Navigation Rail 或展开侧栏，入口保持一致。',
    fit: '响应式产品、跨端 Web / PWA、平板与大屏。',
    avoid: '窄屏强行用 Rail；或移动端与桌面端入口数量、顺序不一致。',
    refs: [{ label: 'Material 3 · Navigation rail', url: 'https://m3.material.io/components/navigation-rail/overview' }]
  },
  {
    no: '13',
    group: '交互方式',
    name: '分段胶囊 / 滑动指示器',
    en: 'Segmented Pill / Sliding Indicator',
    desc: '底部是一个分段控件或单一胶囊指示器，选中时指示器在入口间滑动 / 变宽，强调当前分段。',
    fit: '2–5 个平级分区、需要强选中态的页面（如内容流筛选、看板切换）。',
    avoid: '入口语义差异很大或层级不等时（分段控件暗示平级）。',
    refs: []
  },
  {
    no: '14',
    group: '交互方式',
    name: '中心展开菜单',
    en: 'Center Expand / Radial Menu',
    desc: '点击中心按钮向上展开扇形 / 列表快捷动作（发布、拍摄、添加），收起后回到普通导航。',
    fit: '社交、内容创作类 App 的多动作入口。',
    avoid: '动作超过 5–6 个、或用户高频使用其中某一个（应收进主界面）。',
    refs: []
  },
  {
    no: '15',
    group: '交互方式',
    name: '徽标 / 状态点',
    en: 'Badge / Dot Tab',
    desc: '在导航图标右上角叠加数字徽标或小红点，表示未读 / 待处理；不是独立布局，而是叠加在任意导航模式上的状态层。',
    fit: '消息、通知、订单、任务等有未读状态的入口。',
    avoid: '所有入口都挂红点造成「红点疲劳」；数字过大时用 99+ 截断。',
    refs: [{ label: 'Material 3 · Badges', url: 'https://m3.material.io/components/badges/overview' }]
  },
  {
    no: '16',
    group: '交互方式',
    name: '手势横滑联动',
    en: 'Swipe-linked Tabs',
    desc: '内容区左右滑动时，底部选中项 / 指示器跟随手指或页面切换同步移动，支持点击与滑动双入口。',
    fit: '内容分页（资讯、图库、日历）且各页是平级关系。',
    avoid: '页面内已有横向滚动组件（地图、轮播）时容易手势冲突。',
    refs: []
  },
  {
    no: '17',
    group: '视觉与反馈',
    name: '玻璃拟态 / 液态玻璃',
    en: 'Glass / Morphing Bar',
    desc: '半透明模糊底板 + 高光边缘 + 选中胶囊形变 / 折射流动；强调轻盈、层次与现代感。',
    fit: '品牌感强的消费级产品、展示型页面；内容色彩丰富时层次明显。',
    avoid: '低对比度文字 / 复杂背景上可读性差；低端设备模糊开销高，需提供降级。',
    refs: []
  },
  {
    no: '18',
    group: '视觉与反馈',
    name: '更多 / 溢出收纳',
    en: 'More / Overflow Tab',
    desc: '超过 5 个入口时保留 4 个核心入口 + 一个「更多」入口，点开用底部弹层或列表收纳次级页面。',
    fit: '功能很多但不常用的长尾入口；需要保留 4 个核心路径。',
    avoid: '把核心页面藏进「更多」；弹层里入口过多造成二次迷路。',
    refs: [
      { label: 'Apple HIG · Tab bars', url: 'https://developer.apple.com/design/human-interface-guidelines/tab-bars' }
    ]
  }
];

const NAV_MORE_PROMPTS = {
  '07': '做一个 4 项标准固定底部导航（Material 3 Navigation Bar 风格）：图标 + 文字，选中项有胶囊高亮指示器；点击切换页面内容；当前项 aria-current="page"；支持键盘左右键；prefers-reduced-motion 时取消过渡；单文件 HTML、无外部依赖。',
  '08': '做一个浮动胶囊底部导航：圆角胶囊悬浮在内容上方，带半透明模糊底板 / 描边 / 投影；4 个入口（首页 / 发现 / 收藏 / 我的），选中项高亮；内容区在胶囊下方可滚动并透出；支持键盘与 reduced-motion；单文件 HTML。',
  '09': '做一个中心凸起 FAB 的底部导航（Bottom App Bar + 缺口）：中间主按钮凸起并带缺口 / 阴影，两侧放 4 个次级入口；点击 FAB 弹出快捷动作或提示；点击入口切换内容；注意不遮挡系统手势条；单文件 HTML。',
  '10': '做一个可横向滚动的底部标签栏：入口超过 5 个（推荐 / 游戏 / 动画 / 音乐 / 设计 / 科技 / 生活 / 更多），选中项自动滚入可视区域；点击切换内容；支持键盘左右键与触摸横滑；单文件 HTML。',
  '11': '做一个底部应用栏（Bottom App Bar，不是主导航）：显示当前上下文操作（分享 / 收藏 / 删除 / 筛选 / 溢出菜单），支持选择状态与禁用态；不要替代主导航；单文件 HTML。',
  '12': '做一个自适应导航：窄屏（手机）显示底部导航，宽屏（平板 / 桌面）切换为左侧 Navigation Rail 或展开侧栏；入口与顺序保持一致；窗口 resize 时平滑切换；支持 aria-current 与 reduced-motion；单文件 HTML。',
  '13': '做一个分段胶囊 / 滑动指示器：2–5 个平级分段（日 / 周 / 月 / 年），选中时单一胶囊指示器在入口间滑动并改变宽度；点击切换内容；键盘左右键可切换；prefers-reduced-motion 时直接切换；单文件 HTML。',
  '14': '做一个中心展开菜单的底部导航：中心 + 按钮点击后向上展开扇形或列表快捷动作（拍摄 / 发布 / 扫码），再次点击或点外部收起；选择动作后给反馈；支持键盘 Esc 关闭与 reduced-motion；单文件 HTML。',
  '15': '做一个带徽标 / 状态点的底部导航：消息入口支持数字徽标（如 3、99+）、小红点与隐藏状态；超过 99 显示 99+，为 0 时隐藏；点击入口可清除未读；支持 aria-label 说明未读数量；单文件 HTML。',
  '16': '做一个手势横滑联动的底部导航：内容区可左右滑动切换 4 个页面，底部选中项与指示器跟随手指 / 页面同步移动；点击标签也能切页；拖拽结束吸附到最近页；支持键盘与 reduced-motion；单文件 HTML。',
  '17': '做一个玻璃拟态 / 液态玻璃底部导航：半透明模糊底板 + 高光描边 + 选中胶囊形变 / 折射流动；4 个入口，点击切换选中态；在低端设备 / 不支持 backdrop-filter 时降级为纯色底；保证文字对比度；单文件 HTML。',
  '18': '做一个 4 核心入口 + 「更多」收纳的底部导航：首页 / 发现 / 收藏 / 更多；点「更多」从底部弹出弹层收纳设置 / 帮助 / 关于等次级入口；点外部或 Esc 关闭；不要让核心入口藏进更多；单文件 HTML。'
};

NAV_MARKDOWN_DOCS.push({
  title: '更多底部导航类型（扩展调研）',
  content: `# 更多底部导航类型（6 种视频模式之外）

> 6 种视频模式是「动效做法」；下面 12 种是「结构与交互类型」，两者可以叠加（例如：浮动胶囊 + 弹球落槽、标准固定导航 + 徽标）。

| # | 分组 | 类型 | 说明 | 适合 | 避免 |
| --- | --- | --- | --- | --- | --- |
${NAV_MORE_TYPES.map(t => `| ${t.no} | ${t.group} | **${t.name}**（${t.en}） | ${t.desc} | ${t.fit} | ${t.avoid} |`).join('\n')}

## 每个类型的可复制提示词

${NAV_MORE_TYPES.map(t => `### ${t.no} ${t.name}\n\n\`\`\`\n${NAV_MORE_PROMPTS[t.no]}\n\`\`\``).join('\n\n')}

## 怎么和 6 种动效组合

- **标准固定导航 + 弹球落槽 / 伸缩展签 / 双线合框 / 机械翻牌**：结构与动效正交，按品牌气质选动效。
- **浮动胶囊导航 + 滑动放大 / 再点回顶**：内容沉浸 + 手势 / 长列表回顶。
- **中心凸起 FAB + 徽标 / 状态点**：把第一动作和未读状态同时放在拇指区。
- **可横滑标签栏 / 更多收纳 + 自适应 Navigation Rail**：入口多于 5 个、跨端适配时使用。
- **玻璃拟态 / 分段胶囊**：作为视觉皮肤与选中态样式，叠在任意结构上；务必检查对比度与降级。

## 参考

- Material 3 Navigation bar：https://m3.material.io/components/navigation-bar/overview
- Material 3 Navigation rail：https://m3.material.io/components/navigation-rail/overview
- Material 3 Bottom app bar：https://m3.material.io/components/bottom-app-bar/overview
- Material 3 Tabs：https://m3.material.io/components/tabs/overview
- Material 3 Badges：https://m3.material.io/components/badges/overview
- Apple HIG Tab bars：https://developer.apple.com/design/human-interface-guidelines/tab-bars`
});

NAV_MARKDOWN_DOCS.push({
  title: '自研扩展 07：弹性标签（Elastic Tab）',
  content: `# 弹性标签（Elastic Tab）

> 自研扩展（非原视频 6 种模式）· 2026-12-22
> 条目：[打开弹性标签](../item/L8-F57P-wenx)

## 核心动效

- 选中项是一枚带弹簧物理的胶囊指示器；
- 点击另一项：胶囊以 spring（stiffness 320 / damping 22 / mass 1）追赶目标，途中横向拉伸（最多约 34px），落地压扁回弹；
- 选中项展开图标 + 文字，其余只留图标；标签弹性展开；
- 支持按住左右拖动预览：最近项显示气泡，松手吸附，拖出导航取消；点击当前项不重复触发；
- 支持键盘左右键、aria-current="page"、prefers-reduced-motion 降级。

## 提示词（复制即用）

\`\`\`
${ELASTIC_TAB.prompt}
\`\`\`

## 增强版提示词

\`\`\`
${ELASTIC_TAB.enhancedPrompt}
\`\`\`

## 验收清单

${ELASTIC_TAB.checklist.groups.map(g => `### ${g.title}\n\n${g.items}`).join('\n\n')}`
});

const NAV_LINKS = [
  {
    title: '原视频：6种底部导航动效，附AI提示词（@林逸AIGC）',
    url: SOURCE_URL,
    description: '2026-12-13 · 本导航来源视频',
    tag: '来源视频'
  },
  ...EFFECTS['back-to-top'].links.slice(1),
  ...EFFECTS['swipe-zoom'].links.slice(1)
];

export {
  NAV_OVERVIEW_TITLE,
  ELASTIC_NAV,
  NAV_ENTRIES,
  NAV_COLLECTION_DOC,
  NAV_MARKDOWN_DOCS,
  NAV_MORE_TYPES,
  NAV_MORE_PROMPTS,
  NAV_PROMPTS,
  NAV_LINKS
};

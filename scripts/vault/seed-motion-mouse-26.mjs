/**
 * 一次性内容种子：泊舟的AI思考《零基础AI编程必修课》第 10 集
 * 《零基础让AI做出高级网页动效：鼠标点击26个名字》
 *
 * 落库内容（幂等，可重复执行）：
 *   1. 模板 `motion-glossary`「网页动效图鉴」与集合「动效图鉴」（由 common 负责）；
 *   2. 条目「鼠标交互 26 个网页动效名字」，visibility=admin_only（进入审核）；
 *   3. 5 张关键帧截图（gallery-image）+ 自包含 HTML 交互预览（页面试玩 + 速查）+ HTML 封面。
 *
 * 来源视频：https://www.douyin.com/jingxuan?modal_id=7709126118539873587
 * 用法：node --env-file=.env scripts/vault/seed-motion-mouse-26.mjs
 */
import { seedMotionEntry } from './motion-atlas-common.mjs';
import { SHOTS, GLOSSARY_ITEMS, buildHtmlDemo, COVER_HTML } from './motion-mouse-demo.mjs';

const ITEM_TITLE = '零基础让 AI 做出高级网页动效：鼠标交互 26 个名字';
const ITEM_SUMMARY =
  '把网页上鼠标一碰、手一点就有反应的 26 个动效名字一次叫全：悬停、下拉菜单、磁吸按钮、跟随鼠标转动、自定义光标、指针响应背景、光标拖尾、倾斜卡片、悬停显现、提示气泡、光标聚光灯、共享元素转场、轮播、标签切换、图标形变、点击涟漪、成功反馈、数字滚动、轻提示、抽屉、布局过渡、折叠展开、骨架屏、弹窗、错误反馈、页面转场。';
const ITEM_TAGS = ['网页动效', '交互动效', '鼠标交互', 'AI 编程', '动效图鉴', 'Vibe Coding'];
const SOURCE_URL = 'https://www.douyin.com/jingxuan?modal_id=7709126118539873587';

const glossaryOther = {
  title: '这期的 26 个鼠标交互动效名字',
  subtitle: '按 7 组整理：鼠标一碰 / 指针 / 卖点卡片 / 挑版本 / 看详情 / 加购物袋 / 页尾和结账',
  items: GLOSSARY_ITEMS,
  note: '名字按视频总览画面逐项整理；提示语按视频语境写成可直接对 AI 说的版本，触屏与 prefers-reduced-motion 记得降级。'
};

const workflowOther = {
  title: '从鼠标移动到点击完成：4 步落地',
  subtitle: '先列交互路径，再给每个反馈起名字、定参数、写降级',
  stages: [
    {
      no: '01',
      name: '列出交互路径',
      tool: '页面 / 用户动作',
      description:
        '按「鼠标一碰 → 指针 → 看卡片 → 挑版本 → 看详情 → 加购物袋 → 页尾结账」走一遍，把每个需要反馈的节点列出来。',
      output: '一张交互路径清单',
      hint: '只给真正需要反馈的节点加动效，不要每个元素都动'
    },
    {
      no: '02',
      name: '给每个节点起名',
      tool: '动效词典',
      description:
        '比如导航下划线用「悬停」、CTA 用「磁吸按钮」、卡片用「倾斜卡片 / 光标聚光灯」、加购按钮用「点击涟漪 + 成功反馈 + 数字滚动 + 轻提示」。',
      output: '每个动作对应的动效名',
      hint: '点「复制说法」直接拿到提示语'
    },
    {
      no: '03',
      name: '定参数与状态',
      tool: '提示词 / 设计规范',
      description:
        '给时长、缓动、跟随系数与状态切换；按钮要有 hover / focus / active / loading / success / error，弹窗与抽屉要有焦点管理与 Esc 关闭。',
      output: '可执行的状态与参数表',
      hint: '微交互通常 150–350ms；弹簧可到 450ms'
    },
    {
      no: '04',
      name: '验收与降级',
      tool: '浏览器 + 触屏模拟',
      description:
        '用鼠标、键盘 Tab、触屏三种方式各走一遍：hover-only 的效果在触屏要有替代，自定义光标在触屏禁用，减少动态效果时收敛时长与运动幅度。',
      output: '可访问、可触屏的交互体验',
      hint: '不要只靠 hover 传递关键信息'
    }
  ],
  note: '视频用一套 Cobalt 75 产品页把 26 个效果串起来：从鼠标一碰，到看详情、加购物袋、页尾结账，每一步都有对应名字。'
};

const principlesOther = {
  title: '鼠标交互动效的 5 条原则',
  subtitle: '跟手、克制、可访问、状态明确、性能可控',
  principles: [
    {
      no: '01',
      title: '反馈要跟手，别拖泥带水',
      rule: '鼠标一碰、一按就要有反馈：hover 150–250ms、点击反馈 300–600ms；自定义光标外圈、磁吸按钮跟随时用轻量 lerp，不要卡顿。',
      why: '交互反馈太慢会让界面显得迟钝；没有反馈会让用户不确定是否点中。',
      example: '磁吸按钮最大偏移 10px 左右，离开立刻回弹；点击涟漪从点击点扩散 500ms 淡出。',
      antiPattern: '按钮点下去一秒后才变色，或者鼠标移开后按钮还卡在偏移位置。'
    },
    {
      no: '02',
      title: '动效服务于操作，不抢信息',
      rule: '一屏只保留 1–2 个吸睛效果（如光标聚光灯 / 共享元素转场），其余用克制的反馈；正文与价格永远比装饰显眼。',
      why: '鼠标每动一下就有一堆光效，会让用户疲劳，也会掩盖按钮和文案。',
      example: '卡片倾斜 ±8°、反光可控；光标拖尾只留小点并快速淡出。',
      antiPattern: '整页都是磁吸、拖尾、发光、弹跳，用户找不到「加入购物袋」在哪。'
    },
    {
      no: '03',
      title: '不要只靠 hover',
      rule: '关键信息与操作在触屏、键盘上也要可用：悬停显现的内容要能在 focus / 点击时出现；自定义光标只在桌面启用。',
      why: '触屏没有 hover；只用鼠标事件实现的交互，对键盘与移动端用户等于不存在。',
      example: '下拉菜单同时支持 :focus-within 与点击；工具提示用 aria-describedby 关联。',
      antiPattern: '把价格或操作按钮藏在 :hover 里，触屏用户永远看不到。'
    },
    {
      no: '04',
      title: '每个操作都有明确状态',
      rule: '点击 → 加载 → 成功 / 失败，状态用涟漪、旋转、对勾、Toast、错误抖动与文案明确表达，并用 aria-live 通知。',
      why: '用户点完不知道有没有成功，就会重复点击或离开；错误提示要说明怎么修。',
      example: '加入购物袋：涟漪 → 成功对勾 → 数字滚动 → Toast 倒计时；表单错误红框抖动 + 修正文案。',
      antiPattern: '点完按钮毫无反应；错误只显示「操作失败」不告诉用户怎么改。'
    },
    {
      no: '05',
      title: '性能与降级兜底',
      rule: '优先用 transform / opacity；指针事件用 rAF 节流；图标形变、共享元素转场、页面转场在不支持 View Transitions 或 reduced-motion 时退化为淡入 / 直接切换。',
      why: 'mousemove / pointermove 高频触发，逐帧改布局属性会掉帧；动画 API 也有兼容性差异。',
      example: '光标外圈用 requestAnimationFrame 插值；共享元素转场用 document.startViewTransition 并 try/catch 兜底。',
      antiPattern: '在 pointermove 里直接改 left/top 并强制同步布局，低端机直接卡成幻灯片。'
    }
  ],
  note: '这 26 个名字可以自由组合：产品页常用「悬停 + 下拉菜单 + 倾斜卡片 + 光标聚光灯 + 加入购物袋反馈 + Toast + 抽屉」。'
};

const stepsOther = {
  steps: [
    {
      title: '从导航与指针开始',
      description:
        '给导航加悬停下划线、下拉菜单；主按钮做磁吸；产品图跟随鼠标轻微转动；需要仪式感时加自定义光标与拖尾。',
      command: '',
      note: '桌面端启用，触屏自动回退系统光标'
    },
    {
      title: '给卖点卡片加反馈',
      description: '卖点卡片用倾斜卡片 / 悬停显现 / 提示气泡；挑版本卡用光标聚光灯；点击卡片用共享元素转场进入详情。',
      command: '',
      note: '共享元素转场记得给旧元素 / 新元素分配 view-transition-name'
    },
    {
      title: '详情页交互',
      description: '图片轮播（箭头 + 圆点 + 拖拽）、参数标签切换（下划线滑动）、收藏爱心图标形变。',
      command: '',
      note: '标签与轮播同步 aria-selected / 当前圆点'
    },
    {
      title: '加购物袋与结账',
      description:
        '按钮加点击涟漪与成功反馈，数字滚动更新购物袋数量，Toast 提示加购成功，抽屉展示购物袋，布局切换用 FLIP 过渡。',
      command: '',
      note: '数字滚动用 tabular-nums 固定宽度，避免抖动'
    },
    {
      title: '页尾与状态兜底',
      description:
        'FAQ 折叠展开、加载骨架屏、弹窗用原生 dialog、表单错误反馈、页面转场用 View Transitions 或淡入兜底。',
      command: '',
      note: '键盘 Tab 走一遍，确认所有交互可达'
    }
  ]
};

const promptOther = {
  items: [
    {
      title: '整套产品页交互提示词',
      prompt:
        '请为一个产品详情页实现下面这组鼠标交互：导航悬停下划线 + 下拉菜单；立即选购按钮做磁吸；主视觉跟随鼠标轻微 3D 转动；桌面端自定义光标（小点 + 慢半拍圆圈，悬停卡片变成带「了解」的实心圆）+ 轻量光标拖尾；卖点卡片用倾斜卡片 + 悬停显现，并加光标聚光灯；点击卡片用 View Transitions 共享元素转场进入详情；详情里图片轮播、参数标签切换、爱心图标形变；加入购物袋按钮做点击涟漪 → 成功反馈 → 数字滚动 → Toast 轻提示 → 右侧抽屉；表格用弹窗；FAQ 折叠展开；表单错误红框抖动；页面切换用淡入转场。要求所有交互支持键盘可达，触屏禁用自定义光标，prefers-reduced-motion 时缩短或移除动效。',
      hint: '一次把整页交互交给 AI 时，用它明确 26 个效果的范围'
    },
    {
      title: '自定义光标与指针响应提示词',
      prompt:
        '请实现一套桌面端指针效果：1) 自定义光标：6px 小点即时跟随，32px 外圈用 0.18 lerp 慢半拍跟随；悬停按钮时外圈放大到 44px，悬停卡片时变成带「了解」文字的 48px 实心圆；2) 指针响应背景：在 hero 背景生成网格圆点，pointermove 时 90px 半径内的圆点被推开 16px 并变蓝，离开后弹性回位；3) 光标拖尾：每 32ms 生成一个 5px 小点，480ms 内缩小淡出。触屏设备与 prefers-reduced-motion 下全部关闭，恢复系统光标。',
      hint: '适合需要仪式感的品牌官网 / 产品页首屏'
    },
    {
      title: '卡片与共享元素转场提示词',
      prompt:
        '卖点卡片做 3D 倾斜：鼠标位置映射为 rotateX / rotateY ±8°，叠加跟随鼠标的高光渐变。变体卡片做光标聚光灯：radial-gradient 光斑跟随鼠标，mask 点阵只在光圈内可见，边框靠近鼠标的一段变亮。点击卡片用 Shared Element Transition（View Transitions API，不支持时淡入缩放兜底）让卡片图和标题飞到详情页对应位置，关闭时飞回；具体元素用 view-transition-name 关联。',
      hint: '适合产品选择、版本对比、作品集卡片'
    },
    {
      title: '加购反馈链路提示词',
      prompt:
        '加入购物袋按钮实现完整反馈链路：pointerdown 从点击位置扩散涟漪并让按钮 scale(.96) 再回弹；点击后进入加载态并切换成对勾成功反馈；购物袋数字从旧值逐位滚动到新值（400ms，tabular-nums）；右上角滑入 Toast「已加入购物袋」，底部进度线 2.5s 倒计时后自动收起；点击购物袋打开右侧抽屉（遮罩淡入、Esc / 点遮罩关闭）。用 aria-live="polite" 通知结果。',
      hint: '适合电商、订阅、收藏等「点一下加进去」的操作'
    }
  ]
};

const checklistOther = {
  title: '鼠标交互验收清单',
  groups: [
    {
      title: '鼠标一碰与指针',
      items:
        '[ ] 导航悬停下划线、下拉菜单可正常展开且不卡顿\n[ ] 磁吸按钮最大偏移克制（约 10px），离开能复位\n[ ] 自定义光标只在桌面显示，触屏回退系统光标\n[ ] 指针响应圆点离开后能弹回原位，无明显残影\n[ ] 光标拖尾有数量限制，长时间移动不掉帧'
    },
    {
      title: '卡片与详情',
      items:
        '[ ] 倾斜卡片角度克制（±8° 左右），离开回正\n[ ] 悬停显现的颜色从鼠标进入的一侧铺开\n[ ] 提示气泡支持键盘聚焦与 aria-describedby\n[ ] 共享元素转场不支持时有淡入 / 缩放兜底\n[ ] 轮播可拖拽 / 箭头 / 圆点切换，当前圆点同步\n[ ] 标签切换下划线滑动 + 面板切换 + 键盘可用'
    },
    {
      title: '加购与反馈',
      items:
        '[ ] 按钮有 hover / focus / active / loading / success 状态\n[ ] 涟漪从点击位置扩散，不溢出圆角边界\n[ ] 购物袋数字滚动用 tabular-nums，不抖宽度\n[ ] Toast 自动收起且 aria-live 可读\n[ ] 抽屉打开有遮罩、焦点移入、Esc / 点遮罩关闭\n[ ] 布局过渡用 FLIP / View Transitions，元素不瞬移'
    },
    {
      title: '页尾与可访问性',
      items:
        '[ ] FAQ 折叠展开高度过渡平滑，aria-expanded 同步\n[ ] 骨架屏替换真内容无布局跳动\n[ ] 弹窗用原生 dialog 或同等焦点管理，Esc 关闭\n[ ] 表单错误有红框 + 轻微抖动 + 明确修正文案\n[ ] 页面转场在 reduced-motion 时直接切换\n[ ] 全流程可只用键盘 Tab / Enter / Esc 完成'
    }
  ]
};

const faqOther = {
  items: [
    {
      question: '这些鼠标效果一定要全部做吗？',
      answer:
        '不用。26 个名字是一张词汇表，产品页常用 6–8 个：悬停、下拉菜单、倾斜卡片、光标聚光灯、共享元素转场、点击涟漪 + 成功反馈 + Toast + 抽屉。先说清名字，再按页面目标挑。'
    },
    {
      question: '自定义光标性能好吗？会不会影响点击？',
      answer:
        '自定义光标要设置 pointer-events:none，不要拦截点击；外圈用 requestAnimationFrame + lerp 跟随，避免每帧直接改 left/top。拖尾限制生成频率（约 32ms 一个）并及时移除。触屏设备禁用。'
    },
    {
      question: '共享元素转场怎么实现？',
      answer:
        '现代浏览器可用 View Transitions API：给卡片图和详情页目标元素设置相同的 view-transition-name，在 document.startViewTransition(() => { 更新 DOM }) 中切换；不支持时用 CSS 淡入 / 缩放兜底，或手写 FLIP（记录旧位置→新位置→transform 过渡）。'
    },
    {
      question: '磁吸按钮和倾斜卡片的角度 / 距离怎么定？',
      answer:
        '宁小勿大：磁吸按钮最大偏移控制在 8–14px，倾斜卡片角度 ±6–10°；同时给离开复位加 150–250ms 的过渡。幅度过大会让用户觉得按钮在躲鼠标，反而难点击。'
    },
    {
      question: '触屏和 reduced-motion 怎么降级？',
      answer:
        '触屏设备禁用自定义光标与光标拖尾，悬停显现的信息改为常显或点击展开；prefers-reduced-motion 时缩短过渡、去掉缩放与位移、停掉拖尾与扫光，保留颜色 / 透明度变化与明确状态文案。'
    }
  ]
};

const markdownDocs = [
  {
    title: '完整笔记：鼠标交互 26 个名字',
    content: `> 来源视频：抖音 @泊舟的AI思考 · 《零基础AI编程必修课》第 10 集
> 标题：零基础让AI做出高级网页动效：鼠标点击26个名字 · 时长约 7 分 08 秒 · 发布于 2026-11-18 · 作者声明：内容由 AI 生成
> 视频链接：<${SOURCE_URL}>

## 一句话总结

看完能叫出网页上鼠标一碰、手一点就有反应的 **26 个动效名字**，跟 AI 说一句就能做出来。视频用一套 Cobalt 75 产品页演示：从鼠标一碰，到看详情、加购物袋、页尾结账。

## 章节时间线

| 时间 | 分组 | 名字 |
| --- | --- | --- |
| 00:00 | 引言 | 26 个鼠标交互动效总览 |
| 00:32 | 01 鼠标一碰 | 悬停、下拉菜单、磁吸按钮、跟随鼠标转动 |
| 01:33 | 02 指针 | 自定义光标、指针响应背景、光标拖尾 |
| 02:21 | 03 卖点卡片 | 倾斜卡片、悬停显现、提示气泡 |
| 03:03 | 04 挑版本 | 光标聚光灯、共享元素转场 |
| 03:43 | 05 看详情 | 轮播、标签切换、图标形变 |
| 04:27 | 06 加购物袋 | 点击涟漪、成功反馈、数字滚动、轻提示、抽屉、布局过渡 |
| 05:30 | 07 页尾和结账 | 折叠展开、骨架屏、弹窗、错误反馈、页面转场 |

## 01 鼠标一碰（4 个）

- **悬停**：导航下划线从左侧长出，移开从右侧收走（\`scaleX\` + 切换 \`transform-origin\`，200ms ease-out）。
- **下拉菜单**：hover / focus 展开面板，子项以 40ms 交错出现，支持 Esc 关闭与 \`aria-expanded\`。
- **磁吸按钮**：鼠标靠近时按钮往指针方向偏移 20–30%（最多约 10px），离开回弹复位。
- **跟随鼠标转动**：产品图根据指针位置旋转 \`rotateX / rotateY ±8°\`，加 \`perspective\` 与缓动过渡。

## 02 指针（3 个）

- **自定义光标**：小点即时跟随，外圈慢半拍（lerp 0.18）；悬停按钮放大，悬停卡片变成带「了解」的实心圆；触屏禁用。
- **指针响应背景**：网格圆点在指针靠近时按距离向外推开并变蓝，离开后弹性回弹。
- **光标拖尾**：指针移动生成小圆点，480ms 内缩小淡出，限制生成频率。

## 03 卖点卡片（3 个）

- **倾斜卡片**：鼠标放到卡片某角，该角下沉（\`rotateX / rotateY\`），表面高光跟着鼠标走。
- **悬停显现**：底色从鼠标进入的一侧铺开（记录进入坐标设 \`transform-origin\`），文字变白，隐藏描述浮出。
- **提示气泡**：hover / focus 在术语上方弹出带小三角的说明框（\`aria-describedby\`）。

## 04 挑版本（2 个）

- **光标聚光灯**：\`--mx/--my\` 记录鼠标坐标，\`radial-gradient\` 柔光 + \`mask\` 点阵 + 高亮边框跟随。
- **共享元素转场**：点击卡片整张铺满屏幕变成详情页，图与标题飞入（View Transitions API / FLIP，关闭时飞回）。

## 05 看详情（3 个）

- **轮播**：左右箭头 + 圆点切换 + 鼠标拖拽；滚动吸附停到整张，当前圆点高亮。
- **标签切换**：独立下划线元素平移到当前标签，内容短位移淡入切换。
- **图标形变**：空心爱心缩小，实心爱心弹入 + 粒子扩散；也可用 SVG / View Transitions。

## 06 加购物袋（6 个）

- **点击涟漪**：pointerdown 记录点击位置，从该点扩散圆环并淡出，按钮同时按压缩放。
- **成功反馈**：加载态切换成对勾并轻弹，\`aria-live\` 通知结果。
- **数字滚动**：购物袋数量从 0 滚到 1，像老式计数器逐位滚动，\`tabular-nums\` 固定宽度。
- **轻提示**：右上角滑入 Toast「已加入购物袋」，底部进度线 2.5s 倒计时后自动收起。
- **抽屉**：点击购物袋从右侧滑入面板，遮罩淡入，焦点移入、Esc / 点遮罩关闭。
- **布局过渡**：网格 / 列表切换用 FLIP 或 View Transitions 记录旧位置与新位置，平滑移动而非瞬移。

## 07 页尾和结账（5 个）

- **折叠展开**：FAQ 标题点击展开答案，\`grid-template-rows 0fr→1fr\` 过渡，箭头旋转。
- **骨架屏**：灰色占位 + 扫光，加载完成后替换真实内容。
- **弹窗**：原生 \`<dialog>\`（\`showModal\`），遮罩淡入，内容 \`scale(.96→1)\` 淡入，支持 Esc 与焦点管理。
- **错误反馈**：输入校验失败红框 + 左右抖动 0.4s，提示明确修正方法，\`aria-invalid\` 同步。
- **页面转场**：首页 ↔ 其他页用 View Transitions 淡出滑入，不支持时 CSS 淡入兜底。

## 参考

- [MDN · View Transition API](https://developer.mozilla.org/en-US/docs/Web/API/View_Transition_API)
- [MDN · dialog](https://developer.mozilla.org/en-US/docs/Web/HTML/Element/dialog)
- [MDN · prefers-reduced-motion](https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-reduced-motion)
- 原视频：<${SOURCE_URL}>`
  },
  {
    title: '速查表：26 个名字与提示词',
    content: `## 26 个名字速查（中英文）

| 分组 | 中文名 | 英文术语 | 一句话 |
| --- | --- | --- | --- |
| 01 鼠标一碰 | 悬停 | Hover effect | 下划线 / 色彩 / 位移反馈 |
| 01 鼠标一碰 | 下拉菜单 | Dropdown menu | hover / focus 展开，子项交错出现 |
| 01 鼠标一碰 | 磁吸按钮 | Magnetic button | 按钮朝鼠标方向轻微偏移再复位 |
| 01 鼠标一碰 | 跟随鼠标转动 | Pointer tilt / follow | 产品图随指针 ±8° 旋转 |
| 02 指针 | 自定义光标 | Custom cursor | 小点 + 慢半拍圆圈，悬停变文字 |
| 02 指针 | 指针响应背景 | Pointer-responsive background | 圆点被推开变蓝再弹回 |
| 02 指针 | 光标拖尾 | Cursor trail | 移动留下渐隐小点 |
| 03 卖点卡片 | 倾斜卡片 | 3D tilt card | 鼠标所在角下沉 + 反光跟随 |
| 03 卖点卡片 | 悬停显现 | Hover reveal | 底色从进入侧铺开，隐藏信息浮出 |
| 03 卖点卡片 | 提示气泡 | Tooltip | 术语上方弹出带三角说明 |
| 04 挑版本 | 光标聚光灯 | Cursor spotlight | 柔光 + 点阵 + 边框高亮跟随 |
| 04 挑版本 | 共享元素转场 | Shared element transition | 卡片图 / 标题飞到详情页 |
| 05 看详情 | 轮播 | Carousel | 箭头 / 圆点 / 拖拽切换图片 |
| 05 看详情 | 标签切换 | Tabs | 下划线滑到选中标签下方 |
| 05 看详情 | 图标形变 | Icon morph | 空心爱心缩下，实心弹出 + 粒子 |
| 06 加购物袋 | 点击涟漪 | Click ripple | 从点击位置扩散波纹 |
| 06 加购物袋 | 成功反馈 | Success feedback | 加载态切换成对勾 |
| 06 加购物袋 | 数字滚动 | Number roll | 购物袋数字逐位滚动 |
| 06 加购物袋 | 轻提示 | Toast | 滑入提示 + 进度线自动收起 |
| 06 加购物袋 | 抽屉 | Drawer | 侧边滑入购物袋 + 遮罩 |
| 06 加购物袋 | 布局过渡 | Layout transition | 网格 / 列表切换用 FLIP 平滑移动 |
| 07 页尾和结账 | 折叠展开 | Accordion | 答案区域高度展开 / 收起 |
| 07 页尾和结账 | 骨架屏 | Skeleton | 灰色占位 + 扫光替换真内容 |
| 07 页尾和结账 | 弹窗 | Modal / Dialog | 原生 dialog + 遮罩 + 焦点管理 |
| 07 页尾和结账 | 错误反馈 | Error feedback | 红框 + 轻抖 + 修正文案 |
| 07 页尾和结账 | 页面转场 | Page transition | 旧页淡出、新页滑入 |

## 提示词速查

完整提示词见条目「提示词积木」的 4 条：整套产品页交互 / 自定义光标与指针响应 / 卡片与共享元素转场 / 加购反馈链路。复制后把 {产品名}、{卡片数量}、{主色} 换成你的内容。

## 验收重点

- 自定义光标只在桌面显示，pointer-events:none；
- 所有 hover-only 信息在触屏 / 键盘上也有入口；
- 加购链路：涟漪 → 成功 → 数字滚动 → Toast → 抽屉；
- 共享元素 / 页面转场有淡入兜底；
- 全流程可只用键盘 Tab / Enter / Esc 完成。`
  }
];

const linksOther = {
  links: [
    {
      title: '原视频：零基础让AI做出高级网页动效：鼠标点击26个名字（泊舟的AI思考 第 10 集）',
      url: SOURCE_URL,
      description: '约 7 分 08 秒 · 发布于 2026-11-18 · 本条目来源视频',
      tag: '来源视频'
    },
    {
      title: 'MDN · View Transition API',
      url: 'https://developer.mozilla.org/en-US/docs/Web/API/View_Transition_API',
      description: '共享元素转场与页面转场的浏览器原生方案',
      tag: '参考文档'
    },
    {
      title: 'MDN · dialog 元素',
      url: 'https://developer.mozilla.org/en-US/docs/Web/HTML/Element/dialog',
      description: '原生弹窗：showModal、焦点管理与 Esc 关闭',
      tag: '参考文档'
    },
    {
      title: 'MDN · prefers-reduced-motion',
      url: 'https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-reduced-motion',
      description: '减少动态效果媒体查询：光标、拖尾、转场降级',
      tag: '无障碍'
    },
    {
      title: 'MDN · Pointer events',
      url: 'https://developer.mozilla.org/en-US/docs/Web/API/Pointer_events',
      description: 'pointermove / pointerdown 等指针事件参考',
      tag: '参考文档'
    }
  ]
};

const blockMap = {
  'content-head': {},
  'media-block': {},
  'file-block': {},
  'motion-glossary': glossaryOther,
  'workflow-block': workflowOther,
  'principles-block': principlesOther,
  'steps-block': stepsOther,
  'prompt-block': promptOther,
  'checklist-block': checklistOther,
  'faq-block': faqOther,
  'markdown-block': { documents: markdownDocs, toc: true },
  'links-block': linksOther
};

const demoHtml = buildHtmlDemo();

seedMotionEntry({
  title: ITEM_TITLE,
  summary: ITEM_SUMMARY,
  tags: ITEM_TAGS,
  blockMap,
  shots: SHOTS,
  demoHtml,
  demoFilename: '鼠标交互-26个动效名字.html',
  coverHtml: COVER_HTML,
  coverFilename: 'cover-motion-mouse-26.html'
})
  .then(() => process.exit(0))
  .catch(err => {
    console.error('❌ 种子脚本失败：', err);
    process.exit(1);
  });

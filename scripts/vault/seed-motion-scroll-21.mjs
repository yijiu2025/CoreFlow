/**
 * 一次性内容种子：泊舟的AI思考《零基础AI编程必修课》第 9 集
 * 《零基础让AI做出高级网页动效：21个名字》
 *
 * 落库内容（幂等，可重复执行）：
 *   1. 模板 `motion-glossary`「网页动效图鉴」与集合「动效图鉴」（由 common 负责）；
 *   2. 条目「首屏与滚动 21 个网页动效名字」，visibility=admin_only（进入审核）；
 *   3. 5 张关键帧截图（gallery-image）+ 自包含 HTML 交互预览（首屏演示 / 滚动舞台 / 速查）+ HTML 封面。
 *
 * 来源视频：https://www.douyin.com/jingxuan?modal_id=7708807679724113193
 * 用法：node --env-file=.env scripts/vault/seed-motion-scroll-21.mjs
 */
import { seedMotionEntry } from './motion-atlas-common.mjs';
import { SHOTS, GLOSSARY_ITEMS, buildHtmlDemo, COVER_HTML } from './motion-scroll-demo.mjs';

const ITEM_TITLE = '零基础让 AI 做出高级网页动效：首屏与滚动 21 个名字';
const ITEM_SUMMARY =
  '把网页首屏和滚动里的 21 个动效名字一次叫全：缓动、弹簧、按行显现、交错出现、模糊显现、揭示、流光文字、按字符显现、乱码解码、文字变形、打字机、平滑滚动、滚动触发、视差、固定式滚动叙事、滚动缩放、图片序列、横向滚动、滚动吸附、跑马灯。附中英文对照、典型参数与可直接复制的 AI 提示词。';
const ITEM_TAGS = ['网页动效', '首屏动画', '滚动动效', 'AI 编程', '动效图鉴', 'Vibe Coding'];
const SOURCE_URL = 'https://www.douyin.com/jingxuan?modal_id=7708807679724113193';

const glossaryOther = {
  title: '这期的 21 个网页动效名字',
  subtitle: '按 6 组整理：手感 / 首屏入场 / 首屏文字 / 开始滚动 / 做工 / 横向与浏览',
  items: GLOSSARY_ITEMS,
  note: '名字与英文术语按视频总览画面逐项整理；参数是常见起点，按页面节奏微调，并为 prefers-reduced-motion 做降级。'
};

const workflowOther = {
  title: '从叫出名字到让 AI 做对：4 步',
  subtitle: '先定节奏，再给名字、参数与降级，最后用滚动舞台验收',
  stages: [
    {
      no: '01',
      name: '先定叙事节奏',
      tool: '页面结构 / 分镜',
      description:
        '先决定首屏要让用户先看到什么，再决定滚动时哪一段用滚动触发、哪一段用固定式叙事或横向滚动；不要一上来把 21 个动效全堆在一页。',
      output: '一页的节奏顺序',
      hint: '首屏 1–2 个主效果，滚动中段 1 个叙事手法，其余按需'
    },
    {
      no: '02',
      name: '给效果起名字',
      tool: '动效词典',
      description:
        '用中文名 + 英文术语描述效果，例如「按行显现 Line reveal」「固定式滚动叙事 Sticky scrollytelling」「滚动吸附 Scroll snap」，并点「复制说法」拿到可直接发给 AI 的提示语。',
      output: '每个区块对应的动效名字',
      hint: '名字说对了，AI 才做得对'
    },
    {
      no: '03',
      name: '写参数与降级',
      tool: '提示词 / 设计规范',
      description:
        '给时长、缓动、错峰延迟与触发条件；声明 prefers-reduced-motion 时的降级方案，以及移动端是否关闭视差 / 横向滚动。',
      output: '可执行的参数清单',
      hint: '同一组元素共享同一时长与缓动曲线'
    },
    {
      no: '04',
      name: '用滚动舞台验收',
      tool: '浏览器 DevTools',
      description:
        '在真实页面里从首屏滚到底：检查入场是否只播一次、sticky 是否正常固定、横向滚动是否跟手、图片序列是否提前加载、滚动是否被劫持。',
      output: '验收通过的首屏 + 滚动动效',
      hint: '用 DevTools 的 Performance / Rendering 看掉帧与布局抖动'
    }
  ],
  note: '视频里的 21 个名字是一张「词汇表」：先能叫出名字，再按场景挑选，而不是把 21 个效果全部塞进同一页。'
};

const principlesOther = {
  title: '让首屏与滚动动效高级的 5 条原则',
  subtitle: '克制、同曲线、有节奏、不劫持滚动、可降级',
  principles: [
    {
      no: '01',
      title: '先有节奏，再有动效',
      rule: '先决定用户先看什么、后看什么，再用动效引导视线；首屏只保留 1–2 个主效果，其余作为细节补充。',
      why: '所有元素都在动等于没有重点；高级感来自先后顺序和留白。',
      example: '先揭示背景，再让标题按行显现，最后图片模糊显现与按钮交错出现。',
      antiPattern: '首屏 20 个元素同时弹入、旋转、闪烁，用户不知道看哪。'
    },
    {
      no: '02',
      title: '同一组元素共享同一条曲线',
      rule: '同一组交错入场的卡片、导航、统计数字要使用相同时长与缓动，只错开 delay。',
      why: '不同曲线混在一起会显得杂乱；统一曲线才有整体感。',
      example: '4 个统计项都用 400ms ease-out，只是 delay 依次为 0/60/120/180ms。',
      antiPattern: '有的 spring、有的 linear、有的 200ms 有的 900ms。'
    },
    {
      no: '03',
      title: '滚动只做增强，不劫持用户',
      rule: '不要用滚轮事件强行接管滚动；sticky、scroll-driven 与 IntersectionObserver 都基于浏览器原生滚动。',
      why: '劫持滚轮会让触控板 / 手机用户失去控制感，也容易破坏键盘与读屏体验。',
      example: '外层给长轨道 + 内层 sticky，滚动进度驱动内容变化。',
      antiPattern: 'preventDefault() 拦 wheel 事件，自己算滚动距离。'
    },
    {
      no: '04',
      title: '先加载、后播放，避免抖动',
      rule: '图片序列提前预加载，滚动叙事先保证占位与尺寸；动画只改 transform / opacity / filter，避免触发布局重排。',
      why: '滚动时掉帧和布局位移会直接毁掉质感；图片序列没加载完就滚动会闪白。',
      example: '用 canvas 绘制已预加载的帧，或在滚动前先加载首帧与占位图。',
      antiPattern: '滚到一半才发现 60 张帧图都没加载，画面一张张跳出来。'
    },
    {
      no: '05',
      title: '为 reduced-motion 与移动端降级',
      rule: 'prefers-reduced-motion: reduce 时停掉视差、缩放、跑马灯与长入场，直接显示终态；移动端慎用横向滚动与视差。',
      why: '大面积运动会影响前庭敏感用户；移动端视差与固定轨道更容易掉帧。',
      example: '媒体查询里 .marquee-track { animation: none; }，视差改为静态背景。',
      antiPattern: '所有动效在任何设备、任何系统偏好下都照常播放。'
    }
  ],
  note: '视频里的例子是一套完整演示；真正落地时按页面目标挑选 3–5 个名字即可。'
};

const stepsOther = {
  steps: [
    {
      title: '列出首屏要出现的元素',
      description: '标出标题、副标题、主视觉、按钮、统计数字各自应该先看到还是后看到。',
      command: '',
      note: '首屏顺序就是信息优先级'
    },
    {
      title: '给首屏选入场动效',
      description:
        '标题用按行显现 + 揭示；主视觉用模糊显现；按钮和统计用基础款 + 交错出现；短标签可用流光文字 / 文字变形 / 乱码解码 / 打字机 / 按字符显现。',
      command: '',
      note: '从「动效词典」复制对应说法'
    },
    {
      title: '规划滚动段落',
      description:
        '普通区块用滚动触发；需要纵深用视差；需要讲步骤用固定式滚动叙事；需要展示细节用滚动缩放 / 图片序列；需要横向浏览用横向滚动 + 滚动吸附；公告与评价用跑马灯。',
      command: '',
      note: '一个页面选 1 个主叙事手法，不要同时用三种'
    },
    {
      title: '把参数写进提示词',
      description: '给每个效果写清时长、缓动、错峰与触发条件，并明确 reduced-motion / 移动端降级。',
      command: '',
      note: '可直接用「提示词」积木里的模板'
    },
    {
      title: '用滚动舞台验收',
      description: '从首屏滚到底检查入场只播一次、sticky 不抖、横向滚动跟手、图片序列预加载完成、滚动未被劫持。',
      command: '',
      note: '在 DevTools 打开 Rendering → Paint flashing 看掉帧'
    }
  ]
};

const promptOther = {
  items: [
    {
      title: '整套首屏入场提示词',
      prompt:
        '请为这个首屏实现一套克制的入场动效：1) 背景用「揭示」clip-path 展开；2) 主标题用「按行显现」：每行 overflow:hidden，行内文字 translateY(100%)→0，行间错开 80ms；3) 主视觉图片用「模糊显现」blur(14px)+opacity 0 → 清晰，700ms；4) 按钮、统计数字用「基础款」+「交错出现」，每项错开 60ms；5) 顶部小标题可加轻微「流光文字」。全部用 cubic-bezier(.16,1,.3,1)，页面加载只播放一次；prefers-reduced-motion 时直接显示终态。',
      hint: '适合产品首页、落地页、个人作品集'
    },
    {
      title: '固定式滚动叙事提示词',
      prompt:
        '请用「固定式滚动叙事（Sticky scrollytelling）」做这一段：外层给 300–400vh 滚动长度，内层 sticky top:0 100vh 舞台；滚动进度 0→1 映射成 3 个步骤，每一步切换对应的标题、说明与画面（画面用 CSS 渐变或内联 SVG，不依赖外链图片）。进度条或步骤指示同步高亮，移动端降级为普通纵向卡片，prefers-reduced-motion 时静态显示三步内容。',
      hint: '适合讲产品细节、流程步骤、数据故事'
    },
    {
      title: '首屏文字动效提示词',
      prompt:
        '请给首屏文字加 3 个轻量文字动效：1) 主标题第一行「按字符显现」，每个字 30–50ms 错开；2) 顶部品牌词用「乱码解码」，随机字符 600ms 内逐位稳定成原文；3) 副标题里的一句短文案用「打字机」逐字出现（60ms/字）并带光标。要求：用语义化文本，不影响读屏（保留 aria-label），prefers-reduced-motion 时直接显示完整原文。',
      hint: '适合首屏标题、终端风格界面、品牌标语'
    },
    {
      title: '滚动触发与视差提示词',
      prompt:
        '请给页面里的区块加滚动动效：1) 卡片进入视口 30% 时触发一次入场（IntersectionObserver，once），用交错出现，每项延迟 60ms；2) 首屏背景做轻量视差，背景层位移速度为前景的 0.3，使用 transform: translate3d，滚动监听用 requestAnimationFrame 节流；3) prefers-reduced-motion 或移动端关闭视差，只保留静态显示。',
      hint: '适合长页面的内容区块与首屏背景'
    }
  ]
};

const checklistOther = {
  title: '首屏与滚动动效验收清单',
  groups: [
    {
      title: '首屏入场',
      items:
        '[ ] 首屏只保留 1–2 个主效果，视线顺序清晰\n[ ] 标题按行显现没有露出半截或卡住\n[ ] 图片 / 主视觉有固定宽高比，入场不引起布局位移\n[ ] 同组元素时长与缓动一致，只错开 delay\n[ ] 文字动效不影响读屏与可选中复制'
    },
    {
      title: '滚动叙事',
      items:
        '[ ] 没有监听 wheel 并 preventDefault 劫持滚动\n[ ] sticky 外层轨道高度合适，步骤与进度同步\n[ ] 滚动缩放有 clamp 上限，图片不糊不抖\n[ ] 图片序列已预加载，滚动时不闪白\n[ ] 横向滚动结束后能正常继续向下'
    },
    {
      title: '性能与降级',
      items:
        '[ ] 动画只改 transform / opacity / filter，不触发布局重排\n[ ] 滚动回调有 rAF 节流，滚动时无明显掉帧\n[ ] prefers-reduced-motion 下视差 / 缩放 / 跑马灯 / 长入场停用\n[ ] 移动端关闭或简化视差与横向滚动'
    },
    {
      title: '可访问性',
      items:
        '[ ] 装饰性动画元素有 aria-hidden\n[ ] 文字乱码 / 打字机保留可读的 aria-label 或最终文案\n[ ] 跑马灯悬停可暂停或提供静态内容\n[ ] 键盘与触控操作路径未受影响'
    }
  ]
};

const faqOther = {
  items: [
    {
      question: '21 个动效一定要全用上吗？',
      answer:
        '不要。视频里是把一个完整演示拆出 21 个名字，帮你建立词汇表；真正做页面时按叙事节奏挑 3–5 个就够，首屏只留 1–2 个主效果。'
    },
    {
      question: '首屏入场为什么建议用「按行显现」而不是整段淡入？',
      answer:
        '按行显现把标题拆成有节奏的阅读顺序，视线会跟着一行一行走；整段淡入虽然简单，但少了一层节奏感。实现上用 overflow:hidden 的遮罩 + translateY(100%)，每行错开 60–100ms。'
    },
    {
      question: '滚动触发和滚动联动有什么区别？',
      answer:
        '滚动触发是「元素进入视口时播放一次动画」，用 IntersectionObserver 即可；滚动联动是「元素样式随滚动进度实时变化」，如视差、滚动缩放、横向滚动，需要按滚动进度计算 transform。'
    },
    {
      question: 'sticky scrollytelling 为什么我写的 sticky 不生效？',
      answer:
        '常见原因：外层容器没有设置高度（例如 300–400vh），或者祖先元素设置了 overflow:hidden / overflow:auto 导致 sticky 的滚动容器变了。让外层给足滚动长度，并确保滚动容器的层级与 sticky 元素路径正确。'
    },
    {
      question: '图片序列 / 滚动缩放会不会很卡？',
      answer:
        '图片序列先把帧图压缩成同尺寸并预加载，滚动时只切换帧或用 canvas drawImage；缩放只改 transform 并加 will-change:transform，不要改 width/height。移动端和 reduced-motion 下直接显示静态图。'
    }
  ]
};

const markdownDocs = [
  {
    title: '完整笔记：首屏与滚动 21 个名字',
    content: `> 来源视频：抖音 @泊舟的AI思考 · 《零基础AI编程必修课》第 9 集
> 标题：零基础让AI做出高级网页动效：21个名字 · 时长约 7 分 14 秒 · 发布于 2026-11-17 · 作者声明：内容由 AI 生成
> 视频链接：<${SOURCE_URL}>

## 一句话总结

看完能叫出网页首屏和滚动时的 **21 个动效名字**，跟 AI 说一句就能做出来。视频用一套 COBALT 75 键盘官网演示，把 21 个名字拆成 6 组：手感、首屏入场、首屏文字、开始滚动、做工、横向与浏览。

## 章节时间线

| 时间 | 分组 | 名字 |
| --- | --- | --- |
| 00:00 | 引言 | 21 个网页动效总览 |
| 00:38 | 01 手感 | 缓动 Easing、弹簧 Spring |
| 01:33 | 02 首屏入场 | 基础款 Fade·Slide·Scale、按行显现 Line reveal、交错出现 Stagger、模糊显现 Blur reveal、揭示 Reveal、流光文字 Text shimmer |
| 02:38 | 03 首屏文字 | 按字符显现 Character reveal、乱码解码 Scramble text、文字变形 Text morphing、打字机 Typewriter |
| 03:30 | 04 开始滚动 | 平滑滚动 Smooth scroll、滚动触发 / 跟着滚动走 Scroll-triggered / Scroll-linked、视差 Parallax |
| 04:31 | 05 做工 | 固定式滚动叙事 Sticky scrollytelling、滚动缩放 Scroll zoom、图片序列 Image sequence |
| 05:53 | 06 横向与浏览 | 横向滚动 Horizontal scroll、滚动吸附 Scroll snap、跑马灯 Marquee |

## 01 手感（2 个）

### 缓动（Easing）
同一段位移换一条时间曲线：匀速 linear 像传送带；ease-out 开始快结尾慢，更符合真实物体停下来的直觉。界面微交互默认用 ease-out / \`cubic-bezier(.22,1,.36,1)\`，离场/收起用 ease-in，循环滚动用 linear；同一组元素共享同一条曲线。

### 弹簧（Spring）
位移或缩放带一点过冲与回弹，像真实弹簧；常用于按钮、卡片、弹窗出现。参数示例：\`cubic-bezier(.34,1.56,.64,1)\`，300–500ms；减少动态效果时直接显示终态。

## 02 首屏入场（6 个）

### 基础款（Fade · Slide · Scale）
淡入、位移、缩放三种最稳的基础入场：透明度 0→1、translateY 16px→0、scale 0.98→1，ease-out 300–500ms。

### 按行显现（Line reveal）
标题按行从遮罩里向上揭开：每行套一层 \`overflow:hidden\`，行内文字从 \`translateY(100%)\` 到 0，逐行错开 60–100ms，时长 500–700ms。

### 交错出现（Stagger）
一组卡片、导航项或列表项依次入场：共享同一时长与缓动，只把 animation-delay 依次错开 50–100ms，通常配合 IntersectionObserver 只播一次。

### 模糊显现（Blur reveal）
从高斯模糊加低透明度变成清晰：\`filter: blur(12px)\`、opacity 0 → blur(0)、opacity 1，500–800ms ease-out。

### 揭示（Reveal）
用遮罩或裁切把元素逐步揭开（\`clip-path\` 展开 / 划块），强调「呈现出来」的过程，常与轻微缩放搭配。

### 流光文字（Text shimmer）
文字上有一道高光从左往右扫过，用 \`background-clip:text\` + \`linear-gradient\` 做，2–4s 循环；不要用在长正文上，减少动态效果时停掉。

## 03 首屏文字（4 个）

### 按字符显现（Character reveal）
把文字拆成单个字符逐一进入：每个字 20–50ms 错开，从透明和 \`translateY(40%)\` 进入，400ms ease-out。

### 乱码解码（Scramble text）
先显示随机字符 / 乱码，再在 400–800ms 内逐位稳定成目标文案；用 requestAnimationFrame 或定时器更新显示字符，结束后保持不动。

### 文字变形（Text morphing）
同一位置的两组词用遮罩、位移或缩放交替切换成另一个词，每次 400–600ms ease-out，而不是整段硬切。

### 打字机（Typewriter）
逐字显示文案（50–80ms / 字），可带闪烁光标；开头短句、终端 / 代码风格界面最合适。

## 04 开始滚动（3 个）

### 平滑滚动（Smooth scroll）
锚点导航或回到顶部时平滑滚动：\`scrollIntoView({ behavior: 'smooth' })\`；不要给全站强制 \`scroll-behavior:smooth\`，尊重 reduced-motion。

### 滚动触发 / 跟着滚动走（Scroll-triggered / Scroll-linked）
- **滚动触发**：元素进入视口才播放入场，用 IntersectionObserver（threshold 0.2–0.3，once）；
- **滚动联动**：元素样式随滚动进度实时变化，用 scroll 事件 + rAF 或 scroll-driven animation。

### 视差（Parallax）
背景、主体、前景以不同速度滚动，制造纵深；背景层速度差 0.2–0.5，用 \`translate3d\`，移动端与 reduced-motion 关闭。

## 05 做工（3 个）

### 固定式滚动叙事（Sticky scrollytelling）
外层给 300–500vh 滚动长度，内层 \`position: sticky; top:0; height:100vh\` 固定舞台；滚动进度映射成步骤，文字和画面同步切换。

### 滚动缩放（Scroll zoom）
随滚动进度放大图片或容器：sticky 固定视口，进度 0→1 时 \`scale(1 → 1.4–1.8)\`，用 clamp 限制范围。

### 图片序列（Image sequence）
预加载一组同尺寸帧图，滚动进度映射到帧序号，用 canvas \`drawImage\` 或切换 \`img.src\`，形成「滚动播放视频」效果。

## 06 横向与浏览（3 个）

### 横向滚动（Horizontal scroll）
外层 sticky，纵向滚动进度映射成轨道 \`translateX\` 从 0 到负的（总宽 − 视口宽），用于横向作品集或产品展示。

### 滚动吸附（Scroll snap）
容器 \`overflow-x:auto; scroll-snap-type:x mandatory\`，每张卡片 \`scroll-snap-align:center\`，加 \`scroll-padding\` 留边距；滚动停下自动吸附最近卡片。

### 跑马灯（Marquee）
内容复制两份排成一行，\`@keyframes\` 把 \`translateX\` 从 0 到 -50% 线性无限循环；悬停可暂停，reduced-motion 停止。

## 落地建议

1. 一页只选 3–5 个名字，首屏 1–2 个主效果；
2. 同一组元素共享时长与缓动，只错开 delay；
3. 滚动只做增强，不劫持 scroll；
4. 图片序列先预加载，滚动动画只改 transform / opacity / filter；
5. \`prefers-reduced-motion\` 与移动端要有降级。

## 参考

- [MDN · Intersection Observer API](https://developer.mozilla.org/en-US/docs/Web/API/Intersection_Observer_API)
- [MDN · scroll-snap-type](https://developer.mozilla.org/en-US/docs/Web/CSS/scroll-snap-type)
- [MDN · prefers-reduced-motion](https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-reduced-motion)
- 原视频：<${SOURCE_URL}>`
  },
  {
    title: '速查表：21 个名字与提示词',
    content: `## 21 个名字速查（中英文）

| 分组 | 中文名 | 英文术语 | 一句话 |
| --- | --- | --- | --- |
| 01 手感 | 缓动 | Easing | 用时间曲线控制快慢，默认 ease-out |
| 01 手感 | 弹簧 | Spring | 带过冲与回弹，像真实弹簧 |
| 02 首屏入场 | 基础款 | Fade · Slide · Scale | 淡入 / 位移 / 缩放三件套 |
| 02 首屏入场 | 按行显现 | Line reveal | 标题逐行从遮罩里向上揭开 |
| 02 首屏入场 | 交错出现 | Stagger | 同组元素依次错开 delay |
| 02 首屏入场 | 模糊显现 | Blur reveal | 从模糊 + 透明到清晰 |
| 02 首屏入场 | 揭示 | Reveal | 用 clip-path / 遮罩逐步展开 |
| 02 首屏入场 | 流光文字 | Text shimmer | 高光从左往右扫过文字 |
| 03 首屏文字 | 按字符显现 | Character reveal | 每个字依次进入 |
| 03 首屏文字 | 乱码解码 | Scramble text | 随机字符逐位稳定成原文 |
| 03 首屏文字 | 文字变形 | Text morphing | 同位置两个词遮罩切换 |
| 03 首屏文字 | 打字机 | Typewriter | 逐字出现 + 光标闪烁 |
| 04 开始滚动 | 平滑滚动 | Smooth scroll | 锚点平滑滚到目标 |
| 04 开始滚动 | 滚动触发 | Scroll-triggered / Scroll-linked | 进视口触发 / 随进度联动 |
| 04 开始滚动 | 视差 | Parallax | 背景与前景不同速度 |
| 05 做工 | 固定式滚动叙事 | Sticky scrollytelling | sticky 舞台 + 滚动进度切步骤 |
| 05 做工 | 滚动缩放 | Scroll zoom | 随滚动缩放图片 / 容器 |
| 05 做工 | 图片序列 | Image sequence | 滚动切换帧图 / canvas 播放 |
| 06 横向与浏览 | 横向滚动 | Horizontal scroll | 纵向滚动驱动轨道 translateX |
| 06 横向与浏览 | 滚动吸附 | Scroll snap | 停下自动吸附最近卡片 |
| 06 横向与浏览 | 跑马灯 | Marquee | 复制两份无缝循环 |

## 提示词速查

完整提示词见条目「提示词积木」的 4 条：整套首屏入场 / 固定式滚动叙事 / 首屏文字动效 / 滚动触发与视差。复制后把 {页面结构}、{标题文案}、{主视觉素材} 换成你的内容即可。

## 验收重点

- 首屏 1–2 个主效果，顺序清晰；
- 同组元素同曲线同时长，只错开 delay；
- 不劫持 wheel 滚动；
- sticky 外层给足高度，图片序列提前预加载；
- reduced-motion 与移动端有降级。`
  }
];

const linksOther = {
  links: [
    {
      title: '原视频：零基础让AI做出高级网页动效：21个名字（泊舟的AI思考 第 9 集）',
      url: SOURCE_URL,
      description: '约 7 分 14 秒 · 发布于 2026-11-17 · 本条目来源视频',
      tag: '来源视频'
    },
    {
      title: 'MDN · Intersection Observer API',
      url: 'https://developer.mozilla.org/en-US/docs/Web/API/Intersection_Observer_API',
      description: '滚动触发 / 进入视口播放一次入场的标准实现',
      tag: '参考文档'
    },
    {
      title: 'MDN · scroll-snap-type',
      url: 'https://developer.mozilla.org/en-US/docs/Web/CSS/scroll-snap-type',
      description: '滚动吸附：横向卡片 / 整屏翻页的 CSS 写法',
      tag: '参考文档'
    },
    {
      title: 'MDN · prefers-reduced-motion',
      url: 'https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-reduced-motion',
      description: '减少动态效果媒体查询：视差 / 缩放 / 跑马灯降级',
      tag: '无障碍'
    },
    {
      title: 'MDN · animation-timeline',
      url: 'https://developer.mozilla.org/en-US/docs/Web/CSS/animation-timeline',
      description: 'CSS 滚动驱动动画（scroll() / view()）参考',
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
  demoFilename: '首屏与滚动-21个动效名字.html',
  coverHtml: COVER_HTML,
  coverFilename: 'cover-motion-scroll-21.html'
})
  .then(() => process.exit(0))
  .catch(err => {
    console.error('❌ 种子脚本失败：', err);
    process.exit(1);
  });

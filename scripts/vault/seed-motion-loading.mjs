/**
 * 一次性内容种子：北煜《动廊集合》第 1 集《加载那 3 秒，别只给一个转圈》
 *
 * 落库内容（幂等，可重复执行）：
 *   1. 模板 `motion-glossary`「网页动效图鉴」与集合「前端开发 / 组件 / 动效 / 动效图鉴」（由 common 负责）；
 *   2. 条目「加载那 3 秒：扫光骨架屏 / 平滑进度条 / 模糊到清晰」，visibility=admin_only（进入审核）；
 *   3. 4 张关键帧截图（gallery-image）+ 自包含 HTML 交互速览页（media-html）+ HTML 封面（role=cover）。
 *
 * 来源视频：https://www.douyin.com/jingxuan?modal_id=7704635591618514227
 * 用法：node --env-file=.env scripts/vault/seed-motion-loading.mjs
 */
import { seedMotionEntry } from './motion-atlas-common.mjs';
import { SHOTS, buildHtmlDemo, COVER_HTML } from './motion-loading-demo.mjs';

const ITEM_TITLE = '加载那 3 秒：扫光骨架屏 / 平滑进度条 / 模糊到清晰';
const ITEM_SUMMARY =
  'AI 做的页面一加载就是中间一个转圈？整理北煜《动廊集合》第 1 集的 3 个加载动效名字：扫光骨架屏、平滑进度条、模糊到清晰，附画面描述、典型参数、可直接复制的提示词、可交互演示与验收清单。';
const ITEM_TAGS = ['加载动效', '骨架屏', '进度条', '模糊到清晰', 'AI 编程', '动效图鉴'];
const SOURCE_URL = 'https://www.douyin.com/jingxuan?modal_id=7704635591618514227';

const glossaryOther = {
  title: '3 个加载动效的名字',
  subtitle: '下次让 AI 改加载状态时，直接说出名字，而不是只说「加个 loading」',
  items: [
    {
      group: '01 加载与状态',
      name: '扫光骨架屏',
      en: 'Shimmer Skeleton',
      desc: '内容未加载时，先按真实内容的版式画好灰色占位块（头像、标题、图片、列表行都对应好），再让一道高光从左往右扫过；加载完成后骨架替换成真实内容。',
      say: '把页面的加载状态换成扫光骨架屏：先按真实内容排版画灰色占位块（头像、标题、图片、列表行都对应好），再加一道高光从左往右扫过，1.5 秒扫一次；真实内容到达后用 200ms 淡出骨架并替换。',
      params: '1500ms / 次 · 高光约 28% · linear 循环',
      keywords: 'skeleton / shimmer / ::after / linear-gradient'
    },
    {
      group: '01 加载与状态',
      name: '平滑进度条',
      en: 'Smooth Progress Bar',
      desc: '上传、发布等有真实进度的操作里，进度条只反映真实进度；每拿到一次新进度，就用过渡把填充条平滑挪到对应位置，不编一根匀速往前走的假进度条。',
      say: '把上传进度条改成平滑进度条：不要匀速假进度，只跟随真实上传进度；每次进度更新时用 600ms ease-out 过渡把填充条平滑补到新位置，并显示当前百分比。',
      params: '600ms / 段 · cubic-bezier(.16,1,.3,1)',
      keywords: 'progress / transition: width / xhr.upload.onprogress'
    },
    {
      group: '01 加载与状态',
      name: '模糊到清晰',
      en: 'Blur to Clear',
      desc: '图片或卡片出现时，从模糊加透明开始，模糊程度和透明度一起回到正常；视频示例起始模糊 14px、时长 700ms，比单纯淡入更柔和。',
      say: '图片加载出来时用模糊到清晰：从 filter: blur(14px) 和 opacity 0 开始，700ms 内用 cubic-bezier(.16,1,.3,1) 缓动到 blur(0) 和 opacity 1，进入视口后播放一次。',
      params: '700ms · blur(14px) → 0 · ease-out',
      keywords: 'filter: blur() / opacity / transition'
    }
  ],
  note: '名字说对了，AI 才做得对。骨架贴合内容、进度反映真实、模糊配合透明度，三者都可以配 prefers-reduced-motion 降级。'
};

const workflowOther = {
  title: '从说出名字到让 AI 做对：4 步',
  subtitle: '别只说「加个 loading」，把效果名字、状态与参数一起说清楚',
  stages: [
    {
      no: '01',
      name: '说出名字',
      tool: 'AI 编程代理',
      description:
        '直接说「扫光骨架屏」「平滑进度条」「模糊到清晰」，而不是「加个 loading 动画」或「页面加载时转个圈」。名字决定 AI 往哪个实现方向走。',
      output: '明确的动效名称',
      hint: '视频的 3 个名字分别对应：占位骨架、上传进度、图片出现'
    },
    {
      no: '02',
      name: '说明状态与位置',
      tool: '页面 / 组件上下文',
      description:
        '说明效果出现在哪类内容上：列表页用骨架贴合真实排版；上传 / 发布时进度条必须来自真实进度；图片 / 卡片进入视口时从模糊里出来。',
      output: '触发时机 + 作用范围',
      hint: '骨架要和最终内容同尺寸，否则加载完成会跳版'
    },
    {
      no: '03',
      name: '给参数与降级',
      tool: '提示词 + 设计规范',
      description:
        '给出时长、缓动、循环方式与无障碍降级：骨架 1.5s 循环、进度每段 600ms 过渡、模糊 700ms；prefers-reduced-motion 时直接显示终态或只保留短淡入。',
      output: '可执行的参数清单',
      hint: '参数只是起点，按页面节奏微调'
    },
    {
      no: '04',
      name: '验收与替换',
      tool: '浏览器 DevTools',
      description:
        '检查骨架切换真实内容是否无布局跳动、进度是否只跟真实进度且不回退、图片加载失败是否有兜底；模拟慢网速与减少动态效果各看一遍。',
      output: '通过验收的加载体验',
      hint: '进度条不要为了「好看」偷偷匀速前进'
    }
  ],
  note: '这 3 个效果解决的是同一种焦虑：等待。让用户知道「正在来」「到哪了」「已经好了」，比一个孤零零的转圈更安心。'
};

const principlesOther = {
  title: '加载动效的 5 条原则',
  subtitle: '真实、贴合、克制、不跳版、可降级',
  principles: [
    {
      no: '01',
      title: '反馈真实状态，不撒谎',
      rule: '进度条只跟随真实进度；骨架屏只占位真实内容；不要为了「看起来顺」编一根匀速假进度或假装完成。',
      why: '假进度会让用户误判等待时间，进度回退或卡在 99% 更伤信任。',
      example: '上传时按 xhr.upload.onprogress / fetch 流进度更新百分比，每次更新用过渡补平。',
      antiPattern: '一开始就写个 setInterval 匀速把宽度加到 90%，等接口回来再跳 100%。'
    },
    {
      no: '02',
      title: '骨架要像真实内容的影子',
      rule: '骨架屏的块数、大小、图文比例尽量对照最终内容，加载完成后直接替换，避免大面积布局位移。',
      why: '骨架的作用是预告内容结构；如果骨架和真实内容不一样，替换瞬间会抖一下，比空白更难受。',
      example: '头像圆、两行标题、4:3 图片、底部操作行，一一对应最终卡片的尺寸。',
      antiPattern: '骨架只画一个居中的灰色大矩形，真实内容回来直接撑开页面。'
    },
    {
      no: '03',
      title: '模糊和透明度一起回到正常',
      rule: '图片用模糊到清晰时，把 filter: blur() 与 opacity 一起过渡，别只做模糊或只做淡入。',
      why: '模糊 + 透明同步收敛，视觉上像画面「对焦」出来，比单纯淡入更有层次。',
      example: '从 blur(14px) + opacity 0 在 700ms 内过渡到 blur(0) + opacity 1，配 ease-out。',
      antiPattern: '只对图片做 opacity 淡入，或模糊结束时突然从 3px 跳到 0。'
    },
    {
      no: '04',
      title: '占好位，别让加载完成时跳版',
      rule: '图片容器预留固定宽高比，进度条固定高度，骨架和真实内容共享同一套布局尺寸。',
      why: 'CLS（布局位移）往往发生在加载完成的一瞬间，用户正准备点按钮却被内容顶走。',
      example: '图片容器 aspect-ratio: 4 / 3；骨架使用同样的网格和间距。',
      antiPattern: '图片没有宽高，加载完把下方所有文字往下推一截。'
    },
    {
      no: '05',
      title: '尊重 prefers-reduced-motion',
      rule: '减少动态效果开启时，停掉扫光循环，缩短或取消模糊 / 位移动画，直接显示终态或只保留极短透明度切换。',
      why: '前庭敏感用户会被大面积扫光、缩放、模糊运动影响；降级不是可选项。',
      example:
        '@media (prefers-reduced-motion: reduce) { .shimmer { animation: none; } .photo { transition: opacity 200ms linear; } }',
      antiPattern: '扫光、模糊、进度动画全部照常播放，不考虑系统偏好。'
    }
  ],
  note: '判断标准很简单：让等待可预期、让内容结构提前可见、让切换不打扰用户。'
};

const stepsOther = {
  steps: [
    {
      title: '列出页面里的加载状态',
      description: '把页面里会等待的地方都找出来：列表 / 图墙首次加载、上传发布、图片进入视口、表单提交。',
      command: '',
      note: '不同场景用不同名字，不要全用同一个转圈'
    },
    {
      title: '给每个状态选名字',
      description: '列表 / 内容页 → 扫光骨架屏；上传 / 导出 → 平滑进度条；图片 / 卡片出现 → 模糊到清晰。',
      command: '',
      note: '对照「动效词典」里 3 个名字的画面描述'
    },
    {
      title: '把说法直接复制给 AI',
      description: '从「动效词典」点「复制说法」，再补充你的页面结构、触发时机与时长要求。',
      command: '',
      note: '可直接用「提示词」积木里的完整模板'
    },
    {
      title: '调参数并加降级',
      description: '骨架循环 1.5s 左右、进度过渡 600ms、模糊 700ms；补上 prefers-reduced-motion 与加载失败兜底。',
      command: '',
      note: '慢网速限速再检查一遍过渡是否自然'
    },
    {
      title: '验收并上线',
      description: '检查骨架替换无跳动、进度只跟随真实进度、图片有宽高占位；通过清单后再发布。',
      command: '',
      note: '参考「验收清单」逐项勾选'
    }
  ]
};

const promptOther = {
  items: [
    {
      title: '整套加载体验提示词',
      prompt:
        '请优化这个页面的加载体验，使用 3 个明确的动效：1) 列表首次加载用「扫光骨架屏」：骨架尺寸与真实内容一致，一道高光从左往右扫，1.5s 循环，内容到达后 200ms 淡出替换；2) 上传 / 发布用「平滑进度条」：只跟随真实进度，每次进度更新用 600ms ease-out 补平，不伪造匀速动画；3) 图片进入视口用「模糊到清晰」：从 blur(14px) + opacity 0 在 700ms 内过渡到清晰。所有图片预留 aspect-ratio，避免布局跳动；prefers-reduced-motion 时停掉扫光和位移，只保留短淡入。',
      hint: '一次把 3 个场景交给 AI，页面加载体验最完整'
    },
    {
      title: '扫光骨架屏提示词',
      prompt:
        '把这里的加载状态改成扫光骨架屏：先按真实内容排版画灰色占位块（头像、标题、正文、图片、操作行都对应最终尺寸），再让一道高光从左往右扫过，1.5 秒扫一次；真实内容到达后淡出骨架并替换为真实内容。不要出现布局跳动，并适配 prefers-reduced-motion。',
      hint: '适合列表页、详情页首屏、个人主页'
    },
    {
      title: '平滑进度条提示词',
      prompt:
        '把上传按钮和进度条改成平滑进度条：进度只来自真实上传回调，不要用匀速定时器伪造；每次进度更新时用 600ms cubic-bezier(.16,1,.3,1) 过渡把填充条平滑补到新位置，展示百分比与当前阶段（正在上传 / 校验中）；完成后按钮切换为「已发布 ✓」，失败时展示重试。',
      hint: '适合上传作品、导出文件、提交长任务'
    },
    {
      title: '模糊到清晰提示词',
      prompt:
        '图片加载完成进入视口时使用「模糊到清晰」：初始 filter: blur(14px)、opacity: 0，700ms 内用 cubic-bezier(.16,1,.3,1) 过渡到 blur(0)、opacity: 1；容器预留固定 aspect-ratio，加载失败显示占位图；prefers-reduced-motion 时去掉模糊和缩放，只保留 200ms 透明度切换。',
      hint: '适合相册、卡片封面、文章头图'
    }
  ]
};

const checklistOther = {
  title: '加载体验验收清单',
  groups: [
    {
      title: '骨架屏',
      items:
        '[ ] 骨架块与真实内容的头像 / 标题 / 图片 / 操作行位置和尺寸一致\n[ ] 扫光方向从左到右、循环周期约 1.2–1.6s\n[ ] 加载完成替换时没有明显布局跳动（CLS）\n[ ] 加载失败有重试 / 占位兜底'
    },
    {
      title: '平滑进度条',
      items:
        '[ ] 进度来自真实上传 / 任务回调，不是匀速假进度\n[ ] 进度变化用过渡补平，不回退、不卡死\n[ ] 展示当前百分比与阶段文案\n[ ] 完成 / 失败状态清晰，可重新操作'
    },
    {
      title: '模糊到清晰',
      items:
        '[ ] 起始模糊约 10–16px 且 opacity 为 0，与清晰同步收敛\n[ ] 图片容器预留宽高比，不撑开页面\n[ ] 进入视口只播放一次，滚动回来不重复闪\n[ ] 加载失败有兜底占位'
    },
    {
      title: '无障碍与性能',
      items:
        '[ ] prefers-reduced-motion 下停掉扫光 / 模糊 / 位移，保留终态或短淡入\n[ ] 动画只用 transform / opacity / filter，不触发反复 layout\n[ ] 首屏骨架不阻塞真实内容请求\n[ ] 动画元素有 aria-hidden，加载状态可被读屏感知'
    }
  ]
};

const faqOther = {
  items: [
    {
      question: '为什么不要一直用一个转圈？',
      answer:
        '转圈只告诉用户「在等」，不告诉用户「在等什么」「快到了吗」「内容大概长什么样」。骨架屏提前展示结构，进度条展示真实推进，模糊到清晰让图片出现更柔和，三种反馈都比孤零零的转圈更有信息量。'
    },
    {
      question: '扫光骨架屏和普通的灰色方块有什么区别？',
      answer:
        '关键不是颜色，而是**贴合真实内容**：头像圆、标题行、图片比例、操作行都在正确位置。扫光只是提示「内容正在加载」；如果骨架和真实内容形状差太多，替换时反而会跳版。'
    },
    {
      question: '平滑进度条为什么不能自己匀速走？',
      answer:
        '进度条是对真实任务的承诺。用定时器匀速把宽度加到 90% 会造成假象：任务卡住时进度条还在走，或到 100% 后长时间不动，用户会以为页面坏了。正确做法是只跟随真实回调，每次更新用过渡补平视觉跳动。'
    },
    {
      question: '什么时候用模糊到清晰，什么时候用普通淡入？',
      answer:
        '图片、相册、封面这类「画面感」内容用模糊到清晰更有对焦出现的感觉；纯文字或小控件用 150–250ms 淡入就够。不要在大量列表上同时播模糊，避免性能与视觉噪声。'
    },
    {
      question: 'prefers-reduced-motion 要降级到什么程度？',
      answer:
        '停掉循环扫光、缩放与大幅位移，模糊可直接取消或只保留很短的透明度切换；同时保证内容结构和加载状态仍然清晰可辨。可以用 `@media (prefers-reduced-motion: reduce)` 在 CSS 层统一处理。'
    }
  ]
};

const markdownDocs = [
  {
    title: '完整笔记：加载那 3 秒的 3 个名字',
    content: `> 来源视频：抖音 @BeiYu 北煜 · 第 1 集《加载那 3 秒，别只给一个转圈》· 合集《动廊集合》
> 发布时间：2026-11-05 · 视频时长约 1 分 35 秒 · 作者声明：内容由 AI 生成
> 视频链接：<${SOURCE_URL}>

## 一句话总结

AI 做的页面一加载，基本就是中间一个圈在转。这期换成 3 个能直接跟 AI 说的名字：**扫光骨架屏、平滑进度条、模糊到清晰**。名字说对了，AI 才做得对。

## 章节时间线

| 时间 | 章节 | 内容 |
| --- | --- | --- |
| 00:00 | 引言 | 一个转圈的 0.8s：加载反馈不该只有转圈 |
| 00:17 | 扫光骨架屏 | 按真实内容画灰色占位块，一道高光从左往右扫，1.5s 扫一次 |
| 00:36 | 平滑进度条 | 发布 / 上传时只跟随真实进度，进度变化用过渡补平，不编匀速假进度 |
| 00:56 | 模糊到清晰 | 从模糊加透明开始，模糊与透明度一起回到正常；起始 14px、700ms |
| 01:11 | 效果展示 | 三种加载效果放在一起看整体节奏 |
| 01:21 | 结语 | 去动廊里找、叫对名字，下次改加载时直接照说 |

## 01 扫光骨架屏（Shimmer Skeleton）

- **是什么**：内容未加载时，先展示和真实内容同形的灰色占位块，再让一道高光从左往右扫过；加载完成后骨架换成真实内容。
- **关键点**：
  - 骨架要按真实内容的版式画：头像圆、昵称行、正文行、图片比例、底部操作行一一对应；
  - 高光宽度约 28%，扫一次约 1500ms，循环播放；
  - 骨架与真实内容共享尺寸与间距，替换时不发生布局跳动。
- **跟 AI 说**：把页面的加载状态换成扫光骨架屏：先按真实内容排版画灰色占位块（头像、标题、图片、列表行都对应好），再加一道高光从左往右扫过，1.5 秒扫一次；真实内容到达后用 200ms 淡出骨架并替换。
- **CSS 线索**：\`background: linear-gradient(100deg, #e8e5dd 20%, #f7f5ef 36%, #e8e5dd 52%); background-size: 260% 100%; animation: shimmer 1.5s linear infinite;\`

## 02 平滑进度条（Smooth Progress Bar）

- **是什么**：上传、发布等有真实进度的操作里，进度条只反映真实进度；每拿到一次新进度，就用过渡把填充条平滑挪到对应位置，而不是自己编一根匀速往前走的条。
- **关键点**：
  - 进度值来自真实回调（\`xhr.upload.onprogress\`、流式响应等）；
  - 每次变化用 200–600ms 的 ease-out 过渡补平视觉跳动；
  - 不要回退、不要编造匀速进度，完成后给明确的完成反馈。
- **跟 AI 说**：把上传进度条改成平滑进度条：不要匀速假进度，只跟随真实上传进度；每次进度更新时用 600ms ease-out 过渡把填充条平滑补到新位置，并显示当前百分比。
- **CSS 线索**：\`.bar-fill { transition: width 600ms cubic-bezier(.16, 1, .3, 1); }\`

## 03 模糊到清晰（Blur to Clear）

- **是什么**：元素从模糊加透明开始，模糊程度和透明度一起回到正常；视频示例起始模糊 14px、时长 700ms。
- **关键点**：
  - 模糊与透明度同步收敛：\`filter: blur(14px)\` + \`opacity: 0\` → \`blur(0)\` + \`opacity: 1\`；
  - 缓动 \`cubic-bezier(0.16, 1, 0.3, 1)\`（ease-out 感，结尾柔和）；
  - 图片容器预留宽高比，加载失败要有占位兜底。
- **跟 AI 说**：图片加载出来时用模糊到清晰：从 filter: blur(14px) 和 opacity 0 开始，700ms 内用 cubic-bezier(.16,1,.3,1) 缓动到 blur(0) 和 opacity 1，进入视口后播放一次。
- **CSS 线索**：\`.photo { transition: filter 700ms cubic-bezier(.16,1,.3,1), opacity 700ms cubic-bezier(.16,1,.3,1); }\`

## 三个效果怎么选

| 场景 | 用法 | 关键参数 |
| --- | --- | --- |
| 列表 / 详情首屏首次加载 | 扫光骨架屏 | 1500ms / 次 · 高光约 28% |
| 上传 / 发布 / 导出 | 平滑进度条 | 600ms / 段过渡 · 跟随真实进度 |
| 图片 / 卡片进入视口 | 模糊到清晰 | 700ms · 起始模糊 14px |

## 注意事项

1. **名字要具体**：不要只说「加个 loading 动画」，直接说「扫光骨架屏」「平滑进度条」「模糊到清晰」。
2. **不要撒谎**：进度条不能匀速假走，骨架形状要贴合真实内容。
3. **不要跳版**：图片与骨架预留尺寸，加载完成替换时不推挤页面。
4. **无障碍降级**：\`prefers-reduced-motion: reduce\` 时停掉扫光循环与模糊位移，保留内容状态提示。

## 参考

- [MDN · prefers-reduced-motion](https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-reduced-motion)
- [MDN · filter](https://developer.mozilla.org/en-US/docs/Web/CSS/filter)
- [MDN · transition](https://developer.mozilla.org/en-US/docs/Web/CSS/transition)
- 原视频：<${SOURCE_URL}>`
  },
  {
    title: '提示词速查与验收清单',
    content: `## 直接复制给 AI 的 4 段提示词

### 1. 整套加载体验

\`\`\`text
请优化这个页面的加载体验，使用 3 个明确的动效：1) 列表首次加载用「扫光骨架屏」：骨架尺寸与真实内容一致，一道高光从左往右扫，1.5s 循环，内容到达后 200ms 淡出替换；2) 上传 / 发布用「平滑进度条」：只跟随真实进度，每次进度更新用 600ms ease-out 补平，不伪造匀速动画；3) 图片进入视口用「模糊到清晰」：从 blur(14px) + opacity 0 在 700ms 内过渡到清晰。所有图片预留 aspect-ratio，避免布局跳动；prefers-reduced-motion 时停掉扫光和位移，只保留短淡入。
\`\`\`

### 2. 扫光骨架屏

\`\`\`text
把这里的加载状态改成扫光骨架屏：先按真实内容排版画灰色占位块（头像、标题、正文、图片、操作行都对应最终尺寸），再让一道高光从左往右扫过，1.5 秒扫一次；真实内容到达后淡出骨架并替换为真实内容。不要出现布局跳动，并适配 prefers-reduced-motion。
\`\`\`

### 3. 平滑进度条

\`\`\`text
把上传按钮和进度条改成平滑进度条：进度只来自真实上传回调，不要用匀速定时器伪造；每次进度更新时用 600ms cubic-bezier(.16,1,.3,1) 过渡把填充条平滑补到新位置，展示百分比与当前阶段（正在上传 / 校验中）；完成后按钮切换为「已发布 ✓」，失败时展示重试。
\`\`\`

### 4. 模糊到清晰

\`\`\`text
图片加载完成进入视口时使用「模糊到清晰」：初始 filter: blur(14px)、opacity: 0，700ms 内用 cubic-bezier(.16,1,.3,1) 过渡到 blur(0)、opacity: 1；容器预留固定 aspect-ratio，加载失败显示占位图；prefers-reduced-motion 时去掉模糊和缩放，只保留 200ms 透明度切换。
\`\`\`

## 常用 CSS 片段速查

\`\`\`css
/* 扫光骨架屏 */
.shimmer {
  background: linear-gradient(100deg, #e8e5dd 20%, #f7f5ef 36%, #e8e5dd 52%);
  background-size: 260% 100%;
  animation: shimmer 1.5s linear infinite;
}
@keyframes shimmer { from { background-position: 120% 0; } to { background-position: -120% 0; } }

/* 平滑进度条 */
.bar-fill { transition: width 600ms cubic-bezier(.16, 1, .3, 1); }

/* 模糊到清晰 */
.photo {
  transition: filter 700ms cubic-bezier(.16, 1, .3, 1), opacity 700ms cubic-bezier(.16, 1, .3, 1);
}

@media (prefers-reduced-motion: reduce) {
  .shimmer { animation: none; }
  .bar-fill { transition: none; }
  .photo { transition: opacity 200ms linear; filter: none; }
}
\`\`\`

## 验收清单

- 骨架与真实内容的头像 / 标题 / 图片 / 操作行位置、尺寸一致；
- 扫光从左到右，循环周期 1.2–1.6s；
- 加载完成替换无布局跳动；
- 进度条只跟随真实进度，不回退、不匀速假走；
- 模糊起始约 10–16px 且与透明度同步收敛，容器预留宽高比；
- \`prefers-reduced-motion\` 下停掉扫光 / 模糊 / 位移，保留终态或短淡入；
- 加载失败有重试 / 占位兜底，加载状态可被读屏感知。`
  }
];

const linksOther = {
  links: [
    {
      title: '原视频：加载那 3 秒，别只给一个转圈（北煜 · 动廊集合 第 1 集）',
      url: SOURCE_URL,
      description: '约 1 分 35 秒 · 发布于 2026-11-05 · 本条目来源视频',
      tag: '来源视频'
    },
    {
      title: 'MDN · prefers-reduced-motion',
      url: 'https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-reduced-motion',
      description: '减少动态效果媒体查询：为加载动效做无障碍降级',
      tag: '无障碍'
    },
    {
      title: 'MDN · filter',
      url: 'https://developer.mozilla.org/en-US/docs/Web/CSS/filter',
      description: 'CSS filter 参考：blur() 起始模糊与过渡',
      tag: '参考文档'
    },
    {
      title: 'MDN · transition',
      url: 'https://developer.mozilla.org/en-US/docs/Web/CSS/transition',
      description: 'CSS 过渡参考：进度条与模糊到清晰的 transition 写法',
      tag: '参考文档'
    },
    {
      title: 'MDN · XMLHttpRequest.upload',
      url: 'https://developer.mozilla.org/en-US/docs/Web/API/XMLHttpRequest/upload',
      description: '上传进度事件（progress）参考：让进度条只跟随真实进度',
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
  demoFilename: '加载那3秒-交互速览.html',
  coverHtml: COVER_HTML,
  coverFilename: 'cover-motion-loading.html'
})
  .then(() => process.exit(0))
  .catch(err => {
    console.error('❌ 种子脚本失败：', err);
    process.exit(1);
  });

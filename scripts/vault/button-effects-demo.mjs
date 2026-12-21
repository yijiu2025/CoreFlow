/**
 * 「4 个有手感的按钮动效」条目数据、截图资源、HTML 交互预览与封面
 *
 * 来源视频：抖音 @林逸AIGC《别再只说"做个好看的按钮"了，这4个提示词让按钮有手感》（2026-10-07）
 *   https://www.douyin.com/jingxuan?modal_id=7693886128084660051
 * 4 个按钮动效：点赞爆粒子 / 提交按钮三连变 / 果冻开关 / 长按确认（拆成 4 个独立条目放进同一集合）。
 *
 * 截图位于 `scripts/vault/assets/button-effects/`（视频关键帧，已合成 1200×900 横版）。
 * `buildButtonDemo(kind)` 生成各效果的零外链交互演示；`COVER_HTML` 用截图做满版背景 + 文字叠层。
 *
 * @author yijiu2025
 * @since 2026-12-21
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildScreenshotCover } from './cover-builder.mjs';

const ASSET_DIR = fileURLToPath(new URL('./assets/button-effects/', import.meta.url));
const SOURCE_URL = 'https://www.douyin.com/jingxuan?modal_id=7693886128084660051';
const VIDEO_NOTE = '来源：抖音 @林逸AIGC · 2026-10-07 · 视频 01:09';

/* ── 4 个按钮动效数据 ─────────────────────────────────────────────────── */

const EFFECTS = {
  'like-burst': {
    key: 'like-burst',
    no: '01',
    slug: '点赞爆粒子',
    en: 'Like Burst',
    title: '点赞爆粒子（Like Burst）',
    accent: '#ff5a6e',
    summary:
      '点击点赞按钮：爱心先缩小到 0.8 倍再弹到 1.2 倍，最后回到 1 倍，同时由灰色变成红色；爱心周围炸开 8 个彩色小圆点，向外飞散并淡出；右边点赞数向上滚动 +1。总时长约 600ms，弹跳使用带回弹的曲线。',
    prompt:
      '做一个点赞按钮（Like Burst）：点击后爱心先缩小到 0.8 倍再弹到 1.2 倍，最后回到 1 倍，同时由灰色变成红色；爱心周围炸开 8 个彩色小圆点，向外飞散并淡出；右边的点赞数向上滚动 +1。总时长约 600ms，弹跳使用带回弹的曲线。',
    enhancedPrompt:
      '做一个点赞按钮（Like Burst）：点击后爱心先缩小到 0.8 倍再弹到 1.2 倍，最后回到 1 倍，同时由灰色变成红色；爱心周围炸开 8 个彩色小圆点，向外飞散并淡出；右边点赞数向上滚动 +1。总时长约 600ms，弹跳曲线 cubic-bezier(.34,1.56,.64,1)。要求：按钮用 <button aria-pressed>，粒子容器 aria-hidden；prefers-reduced-motion 时去掉粒子与弹跳，只保留颜色变化与数字 +1；连续快速点击也不卡顿。',
    wrongQuote: '做个好看的点赞按钮',
    wrongResult: 'AI 多半给你：爱心换个颜色，没有动画',
    wrongDetail: '只说「好看」时，AI 通常只做颜色切换；没有缩放弹跳、粒子飞散与数字滚动，点下去没有「爆开」的手感。',
    readoutRows: [
      { label: 'SCALE 缩放', key: 'scale', value: '1.00×' },
      { label: 'PARTICLES 粒子', key: 'particles', value: '0 个' },
      { label: 'COUNT 点赞数', key: 'count', value: '1,286' }
    ],
    curvePath: 'M 0 42 C 28 84, 52 12, 78 30 C 110 56, 132 24, 150 36',
    curveLabel: 'EASE BACK-OUT · 600MS · 8 DOTS',
    motion: {
      name: '点赞爆粒子 Like Burst',
      duration: '600ms',
      delay: '0ms',
      easing: 'cubic-bezier(.34,1.56,.64,1)（带回弹）',
      trigger: '点击点赞按钮',
      transform: '爱心 scale 1→0.8→1.2→1，灰→红；8 个彩色粒子向外飞散淡出；点赞数向上滚动 +1',
      reducedMotion: 'prefers-reduced-motion: reduce 时停掉粒子与弹跳，只保留爱心颜色切换与数字 +1。',
      note: '粒子用绝对定位 + transform 飞散并淡出，不要用布局属性；连续点击时重置粒子。'
    },
    compareRows: [
      {
        label: '提示词',
        cell1: '做个好看的点赞按钮',
        cell2: '做一个点赞按钮（Like Burst），写清缩放序列、粒子数量、数字滚动与时长'
      },
      {
        label: 'AI 常见输出',
        cell1: '爱心换个颜色，没有动画',
        cell2: '爱心 0.8→1.2→1 回弹 + 灰变红 + 8 粒子飞散 + 数字滚动'
      },
      {
        label: '手感来源',
        cell1: '只有颜色变化，点击没有反馈',
        cell2: '先压缩再回弹的节奏 + 粒子爆开 + 数字 +1 的即时反馈'
      },
      { label: '参数', cell1: '无', cell2: '总时长约 600ms，带回弹曲线' }
    ],
    checklist: {
      title: '点赞爆粒子验收清单',
      groups: [
        {
          title: '动效',
          items:
            '[ ] 点击后爱心先缩小到约 0.8 倍，再弹到约 1.2 倍，最后回到 1 倍\n[ ] 爱心由灰色变成红色，动画结束后保持已点赞态\n[ ] 周围炸开 8 个彩色小圆点，向外飞散并淡出\n[ ] 点赞数向上滚动 +1（不是瞬间跳变）'
        },
        {
          title: '无障碍与性能',
          items:
            '[ ] 按钮是 <button>，带 aria-pressed 与可读 aria-label\n[ ] 粒子容器 aria-hidden="true"\n[ ] prefers-reduced-motion 时停掉粒子与弹跳\n[ ] 连续快速点击不会堆积大量残留粒子'
        }
      ]
    },
    screenshots: [
      {
        file: 'like-burst-demo.jpg',
        uploadName: 'button-like-burst-demo.jpg',
        name: '点赞爆粒子 · 演示',
        detail: '点击后爱心缩放回弹、8 个粒子飞散、点赞数向上滚动 +1。'
      },
      {
        file: 'like-burst-wrong.jpg',
        uploadName: 'button-like-burst-wrong.jpg',
        name: '常见写法 · 效果平平',
        detail: '只说「做个好看的点赞按钮」，AI 多半只换颜色，没有动画。'
      }
    ],
    links: [
      {
        title: '原视频：4 个有手感的按钮动效提示词（@林逸AIGC）',
        url: SOURCE_URL,
        description: '2026-10-07 · 本条目来源视频',
        tag: '来源视频'
      },
      {
        title: 'MDN · prefers-reduced-motion',
        url: 'https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-reduced-motion',
        description: '减少动态效果媒体查询：粒子与弹跳降级',
        tag: '无障碍'
      }
    ]
  },
  'submit-morph': {
    key: 'submit-morph',
    no: '02',
    slug: '提交按钮三连变',
    en: 'Submit Morph',
    title: '提交按钮三连变（Submit Morph）',
    accent: '#4fd1ff',
    summary:
      '点击提交后文字淡出，按钮宽度收缩成圆形，圆形中间出现旋转的加载圆环；1.2 秒后按钮变成绿色并画出对勾；再过 1 秒恢复原状。收缩约 300ms，使用 ease-in-out。',
    prompt:
      '做一个提交按钮三段变化（Submit Morph）：点击后文字淡出，按钮宽度收缩成圆形，圆形中间出现旋转的加载圆环；1.2 秒后按钮变成绿色并画出对勾；再过 1 秒恢复原状。收缩约 300ms，使用 ease-in-out。',
    enhancedPrompt:
      '做一个提交按钮三段变化（Submit Morph）：默认是宽的圆角按钮「提交预约」；点击后文字淡出，按钮宽度约 300ms ease-in-out 收缩成 72px 圆形，中间出现旋转加载圆环；1.2 秒后按钮变绿并用描边动画画出白色对勾；再过 1 秒恢复默认宽度与文字。要求：加载中禁用重复点击；状态变化用 aria-live 通知；prefers-reduced-motion 时缩短宽度过渡、取消旋转（静态圆环）；提供重播按钮便于验收。',
    wrongQuote: '提交时加个加载状态',
    wrongResult: 'AI 多半给你：按钮变灰转圈，成功后变绿',
    wrongDetail:
      '只加 loading 图标，按钮形状不变，缺少「宽按钮 → 圆形加载 → 对勾 → 恢复」的三段节奏，成功反馈也不够明确。',
    readoutRows: [
      { label: 'WIDTH 宽度', key: 'width', value: '—' },
      { label: 'STATE 状态', key: 'state', value: '默认' },
      { label: 'ELAPSED 用时', key: 'elapsed', value: '0.0 s' }
    ],
    curvePath: 'M 0 16 C 24 16, 28 70, 52 70 L 112 70 C 130 70, 134 22, 150 22',
    curveLabel: 'EASE IN-OUT · 300MS · LOAD 1.2S',
    motion: {
      name: '提交按钮三连变 Submit Morph',
      duration: '300ms + 1.2s + 1s',
      delay: '0ms',
      easing: 'ease-in-out（宽度收缩）',
      trigger: '点击提交按钮',
      transform: '文字淡出 → 宽度收缩为圆形加载圆环 → 变绿画对勾 → 1s 后恢复原状',
      reducedMotion: 'prefers-reduced-motion: reduce 时缩短宽度过渡并停掉旋转加载，保留状态文字与颜色变化。',
      note: '加载期间禁用重复提交；对勾用 stroke-dashoffset 描边动画绘制；恢复原状时重置状态。'
    },
    compareRows: [
      {
        label: '提示词',
        cell1: '提交时加个加载状态',
        cell2: '做一个提交按钮三段变化（Submit Morph），写清收缩成圆形、加载、对勾、恢复四个节点'
      },
      {
        label: 'AI 常见输出',
        cell1: '按钮变灰转圈，成功后变绿',
        cell2: '按钮收缩成 72px 圆形 + 旋转圆环 + 绿色对勾 + 1s 后恢复'
      },
      {
        label: '手感来源',
        cell1: '形状不动，缺少过程感',
        cell2: '宽度收缩、加载、成功、复原四段连续节奏，用户知道走到哪一步'
      },
      { label: '参数', cell1: '未指定', cell2: '收缩约 300ms（ease-in-out），加载 1.2s，成功后 1s 恢复' }
    ],
    checklist: {
      title: '提交按钮三连变验收清单',
      groups: [
        {
          title: '三段状态',
          items:
            '[ ] 点击后文字淡出，按钮在约 300ms 内收缩成圆形\n[ ] 圆形中间出现旋转的加载圆环\n[ ] 1.2 秒后按钮变绿并画出对勾\n[ ] 再过 1 秒恢复原宽度与文字'
        },
        {
          title: '交互与无障碍',
          items:
            '[ ] 加载期间禁用重复提交\n[ ] 用 aria-live 通知「提交中 / 提交成功」\n[ ] 对勾使用 stroke 描边动画而非直接切换图标\n[ ] prefers-reduced-motion 时减少宽度过渡与旋转'
        }
      ]
    },
    screenshots: [
      {
        file: 'submit-morph-progress.jpg',
        uploadName: 'button-submit-morph-progress.jpg',
        name: '提交按钮三连变 · 加载中',
        detail: '按钮宽度收缩成圆形，中间旋转加载圆环；右侧实时显示宽度 / 状态 / 用时。'
      },
      {
        file: 'submit-morph-prompt.jpg',
        uploadName: 'button-submit-morph-prompt.jpg',
        name: '提示词卡片',
        detail: '视频给出的完整正确写法：收缩 300ms ease-in-out、加载 1.2s、成功对勾、1s 恢复。'
      }
    ],
    links: [
      {
        title: '原视频：4 个有手感的按钮动效提示词（@林逸AIGC）',
        url: SOURCE_URL,
        description: '2026-10-07 · 本条目来源视频',
        tag: '来源视频'
      },
      {
        title: 'MDN · CSS transitions',
        url: 'https://developer.mozilla.org/en-US/docs/Web/CSS/transition',
        description: '宽度收缩与颜色过渡的 CSS transition 参考',
        tag: '参考文档'
      }
    ]
  },
  'jelly-toggle': {
    key: 'jelly-toggle',
    no: '03',
    slug: '果冻开关',
    en: 'Jelly Toggle',
    title: '果冻开关（Jelly Toggle）',
    accent: '#3dd68c',
    summary:
      '点击开关后圆点滑向另一端，滑动途中先横向拉长成胶囊形，到达终点回弹恢复圆形；底色从灰色渐变为绿色。时长约 350ms，使用带回弹的弹簧曲线。',
    prompt:
      '做一个果冻开关（Jelly Toggle）：点击后圆点滑向另一端，滑动途中先横向拉长成胶囊形，到达终点回弹恢复圆形；底色从灰色渐变为绿色。时长约 350ms，使用带回弹的弹簧曲线。',
    enhancedPrompt:
      '做一个果冻开关（Jelly Toggle）：点击后圆点滑向另一端，滑动途中先横向拉长成胶囊形（scaleX 约 1.35、scaleY 约 0.85），到达终点回弹恢复圆形；轨道底色从灰色渐变为绿色。时长约 350ms，缓动 cubic-bezier(.34,1.56,.64,1)。要求：用 role="switch" + aria-checked，支持键盘 Space / Enter 切换；prefers-reduced-motion 时取消拉伸与回弹，只保留位移与颜色变化。',
    wrongQuote: '做个开关',
    wrongResult: 'AI 多半给你：圆点平滑滑过去，没有手感',
    wrongDetail: '普通 toggle 只有线性位移，缺少滑动中段的拉长与终点回弹；底色变化也很生硬。',
    readoutRows: [
      { label: 'KNOB 圆点', key: 'knob', value: '56 px' },
      { label: 'OFFSET 位移', key: 'offset', value: '0 px' },
      { label: 'TRACK 底色', key: 'track', value: '#3A3D46' }
    ],
    curvePath: 'M 0 50 C 30 50, 44 14, 64 12 C 88 10, 100 40, 120 38 L 150 38',
    curveLabel: 'EASE SPRING · 350MS · STRETCH',
    motion: {
      name: '果冻开关 Jelly Toggle',
      duration: '350ms',
      delay: '0ms',
      easing: 'cubic-bezier(.34,1.56,.64,1)（弹簧回弹）',
      trigger: '点击或键盘切换开关',
      transform: '圆点位移 + 途中 scaleX 1.35 / scaleY .85 拉长成胶囊形 → 终点恢复圆形；轨道 #3A3D46 → #3DD68C',
      reducedMotion: 'prefers-reduced-motion: reduce 时取消拉长与回弹，只保留位移与颜色切换。',
      note: '拉伸只作用于圆点本身，不要导致开关整体尺寸抖动；使用 transform 避免触发布局。'
    },
    compareRows: [
      {
        label: '提示词',
        cell1: '做个开关',
        cell2: '做一个果冻开关（Jelly Toggle），写清拉长方向、回弹、底色变化与时长'
      },
      {
        label: 'AI 常见输出',
        cell1: '圆点平滑滑过去，没有手感',
        cell2: '圆点途中拉长成胶囊形，到达终点回弹成圆形，轨道灰→绿'
      },
      { label: '手感来源', cell1: '匀速位移，没有弹性', cell2: '中段拉伸 + 弹簧回弹，像果冻被拨过去' },
      { label: '参数', cell1: '未指定', cell2: '约 350ms，带回弹的弹簧曲线' }
    ],
    checklist: {
      title: '果冻开关验收清单',
      groups: [
        {
          title: '动效',
          items:
            '[ ] 点击后圆点滑向另一端\n[ ] 滑动途中横向拉长成胶囊形，到达终点回弹恢复圆形\n[ ] 轨道底色由灰色渐变为绿色（关闭时反向）\n[ ] 总时长约 350ms，使用带回弹的弹簧曲线'
        },
        {
          title: '交互与无障碍',
          items:
            '[ ] 使用 role="switch" 与 aria-checked\n[ ] 支持键盘 Space / Enter 切换\n[ ] 快速连点时不卡顿、不残留拉伸状态\n[ ] prefers-reduced-motion 时取消拉伸与回弹'
        }
      ]
    },
    screenshots: [
      {
        file: 'jelly-toggle-demo.jpg',
        uploadName: 'button-jelly-toggle-demo.jpg',
        name: '果冻开关 · 常见写法对照',
        detail: '只说「做个开关」时 AI 多半只做平滑滑动；视频展示常见写法与效果平平的问题。'
      },
      {
        file: 'jelly-toggle-prompt.jpg',
        uploadName: 'button-jelly-toggle-prompt.jpg',
        name: '果冻开关 · 正确写法',
        detail: '滑动途中拉长成胶囊形，到达终点回弹恢复圆形，底色灰→绿，约 350ms 弹簧曲线。'
      }
    ],
    links: [
      {
        title: '原视频：4 个有手感的按钮动效提示词（@林逸AIGC）',
        url: SOURCE_URL,
        description: '2026-10-07 · 本条目来源视频',
        tag: '来源视频'
      },
      {
        title: 'MDN · CSS transforms',
        url: 'https://developer.mozilla.org/en-US/docs/Web/CSS/transform',
        description: 'scaleX / scaleY / translate 参考',
        tag: '参考文档'
      }
    ]
  },
  'hold-to-confirm': {
    key: 'hold-to-confirm',
    no: '04',
    slug: '长按确认',
    en: 'Hold to Confirm',
    title: '长按确认（Hold to Confirm）',
    accent: '#ff9a4d',
    summary:
      '圆形删除按钮，按住时外圈进度环顺时针走满，用时 1.5 秒；中途松手进度环倒退回零；走满后按钮左右轻震一下，变成对勾和「已删除」。适合删除等危险操作。',
    prompt:
      '做一个长按确认按钮（Hold to Confirm）：圆形删除按钮，按住时外圈进度环顺时针走满，用时 1.5 秒；中途松手进度环倒退回零；走满后按钮左右轻震一下，变成对勾和「已删除」。适合删除等危险操作。',
    enhancedPrompt:
      '做一个长按确认按钮（Hold to Confirm）：圆形删除按钮，按住（pointerdown / touchstart）时外圈进度环顺时针走满，用时 1.5 秒；中途松手、移出或取消时进度环倒退回零；走满后按钮左右轻震一下，变成对勾和「已删除」，并把卡片标记为已移到最近删除。要求：支持鼠标与触摸，禁用长按菜单；提供 aria-label 与状态文本；prefers-reduced-motion 时去掉震动。',
    wrongQuote: '做个删除按钮',
    wrongResult: 'AI 多半给你：点一下就删，或弹个普通确认框',
    wrongDetail:
      '普通删除按钮点一下就可能误删；确认框多一步但仍然是一次点击。长按 1.5 秒把「确认」变成持续动作，中途松手自动退回，危险操作更安全。',
    readoutRows: [
      { label: 'HOLD 按住时长', key: 'hold', value: '0.00 s' },
      { label: 'PROGRESS 进度', key: 'progress', value: '0 %' },
      { label: 'STATE 状态', key: 'state', value: '待命' }
    ],
    curvePath: 'M 0 70 L 150 12',
    curveLabel: 'LINEAR 1.5S · RELEASE → REWIND 0.4S',
    motion: {
      name: '长按确认 Hold to Confirm',
      duration: '1.5s · 退回 0.4s',
      delay: '0ms',
      easing: 'linear（进度环顺时针）· 完成轻震 300ms',
      trigger: 'pointerdown 按住 / pointerup 或移出松开',
      transform: '外圈进度环 0→100% 顺时针；中途松手倒退回 0；完成后按钮左右轻震并变为对勾 +「已删除」',
      reducedMotion: 'prefers-reduced-motion: reduce 时取消完成后的左右轻震，保留进度环与文案变化。',
      note: '用 pointer 事件同时覆盖鼠标与触摸，监听 pointercancel / pointerleave；完成后禁用按钮防重复触发。'
    },
    compareRows: [
      {
        label: '提示词',
        cell1: '做个删除按钮',
        cell2: '做一个长按确认按钮（Hold to Confirm），写清进度环、时长、松手退回与完成反馈'
      },
      {
        label: 'AI 常见输出',
        cell1: '点一下就删，或弹个普通确认框',
        cell2: '按住 1.5s 进度环走满才删除，中途松手倒退回零'
      },
      {
        label: '手感来源',
        cell1: '一次点击就完成，容易误触',
        cell2: '持续按住 + 进度反馈 + 回弹，把确认变成有重量的动作'
      },
      { label: '参数', cell1: '无', cell2: '按住 1.5s（linear），松手后退回，完成后轻震' }
    ],
    checklist: {
      title: '长按确认验收清单',
      groups: [
        {
          title: '按住与退回',
          items:
            '[ ] 按住时外圈进度环顺时针走满，用时 1.5 秒\n[ ] 中途松手 / 移出按钮，进度环倒退回 0\n[ ] 走满后按钮左右轻震一下\n[ ] 走满后变成对勾和「已删除」，状态不可重复触发'
        },
        {
          title: '多端与无障碍',
          items:
            '[ ] 鼠标与触摸都能按住（pointer 事件）\n[ ] 禁用长按弹出上下文菜单与文本选择\n[ ] 有可读的 aria-label 与状态提示\n[ ] prefers-reduced-motion 时取消左右轻震'
        }
      ]
    },
    screenshots: [
      {
        file: 'hold-confirm-progress.jpg',
        uploadName: 'button-hold-progress.jpg',
        name: '长按确认 · 按住中',
        detail: '按住时外圈进度环顺时针走满，右侧实时显示按住时长、进度与状态。'
      },
      {
        file: 'hold-confirm-done.jpg',
        uploadName: 'button-hold-done.jpg',
        name: '长按确认 · 已删除',
        detail: '走满 1.5 秒后按钮轻震变成对勾与「已删除」，卡片标记已移到最近删除。'
      }
    ],
    links: [
      {
        title: '原视频：4 个有手感的按钮动效提示词（@林逸AIGC）',
        url: SOURCE_URL,
        description: '2026-10-07 · 本条目来源视频',
        tag: '来源视频'
      },
      {
        title: 'MDN · Pointer events',
        url: 'https://developer.mozilla.org/en-US/docs/Web/API/Pointer_events',
        description: 'pointerdown / pointerup / pointercancel 参考',
        tag: '参考文档'
      }
    ]
  }
};

function assetPath(file) {
  return path.join(ASSET_DIR, file);
}

/** 返回某个效果的截图（带 buffer） */
function getShots(key) {
  const effect = EFFECTS[key];
  return effect.screenshots.map(shot => ({
    ...shot,
    buffer: fs.readFileSync(assetPath(shot.file))
  }));
}

/** 构建某个效果的封面 HTML（截图满版 + 文字叠层） */
function buildCover(key) {
  const effect = EFFECTS[key];
  return buildScreenshotCover({
    imagePath: new URL(`./assets/button-effects/${effect.screenshots[0].file}`, import.meta.url),
    imagePosition: 'center',
    kicker: `BUTTON MICRO-INTERACTION · CASE ${effect.no} / 04`,
    titleHtml: `${effect.slug}<br><em>${effect.en}</em>`,
    subtitle: effect.summary.slice(0, 78),
    tags: [
      { label: '提示词', value: '评论区完整写法已整理' },
      { label: '时长', value: effect.motion.duration },
      { label: '按钮动效', value: `${effect.no} / 04` }
    ],
    accent: effect.accent,
    shade: 'rgba(7,10,18,.96)',
    footerLeft: '4 BUTTONS · PROMPT SERIES',
    footerRight: '@林逸AIGC · 2026-10-07'
  });
}

/* ── 交互演示 ─────────────────────────────────────────────────────────── */

const SHARED_CSS = `
  *{box-sizing:border-box}
  html,body{margin:0;background:#0b1018;color:#e9eef8;font-family:"PingFang SC","Microsoft YaHei",system-ui,sans-serif}
  body{padding:14px;line-height:1.5}
  .app{max-width:1080px;margin:0 auto;display:flex;flex-direction:column;gap:12px}
  header.top{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:10px;padding:14px 16px;border:1px solid rgba(255,255,255,.1);border-radius:16px;background:linear-gradient(135deg,rgba(255,255,255,.06),rgba(9,14,24,.92))}
  .kicker{font-family:ui-monospace,Consolas,monospace;font-size:10px;letter-spacing:.13em;color:#8fa3c2;font-weight:700}
  h1{margin:4px 0 2px;font-size:clamp(22px,3.4vw,32px);line-height:1.1;letter-spacing:-.03em}
  h1 em{font-style:normal;color:var(--accent)}
  .sub{margin:0;font-size:12px;color:#aebbd4}
  .case{font-family:ui-monospace,Consolas,monospace;font-size:1.6rem;font-weight:800;color:var(--accent);line-height:1}
  .main{display:grid;grid-template-columns:minmax(0,1.02fr) minmax(0,.98fr);gap:12px}
  .phone{position:relative;padding:16px;border-radius:18px;border:1px solid rgba(255,255,255,.12);background:linear-gradient(160deg,#141b27,#0c111a);min-height:340px;display:flex;flex-direction:column;gap:10px;overflow:hidden}
  .phone-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
  .phone-head b{font-size:14px}
  .pill{font-size:9.5px;padding:3px 8px;border-radius:999px;background:rgba(61,214,140,.16);color:#6ee7b7;white-space:nowrap}
  .readout{padding:14px;border-radius:18px;border:1px solid rgba(255,255,255,.12);background:linear-gradient(160deg,#121926,#0b1018);display:flex;flex-direction:column;gap:10px}
  .readout .rh{display:flex;justify-content:space-between;align-items:center;font-family:ui-monospace,Consolas,monospace;font-size:9px;color:#8fa3c2;letter-spacing:.08em}
  .metrics{display:flex;flex-direction:column;gap:9px}
  .metric span{display:block;font-family:ui-monospace,Consolas,monospace;font-size:9px;letter-spacing:.08em;color:#8fa3c2}
  .metric b{display:block;font-size:26px;line-height:1.1;color:#f4f7ff;letter-spacing:-.02em;font-variant-numeric:tabular-nums}
  .metric b small{font-size:12px;color:#8fa3c2;margin-left:3px;font-weight:500}
  .curve{margin-top:auto;padding-top:6px;border-top:1px solid rgba(255,255,255,.08)}
  .curve svg{display:block;width:100%;height:56px}
  .curve span{display:block;margin-top:4px;font-family:ui-monospace,Consolas,monospace;font-size:8.5px;letter-spacing:.08em;color:#7f92af}
  .panel{padding:14px;border-radius:16px;border:1px solid rgba(255,255,255,.1);background:rgba(15,23,42,.72);display:flex;flex-direction:column;gap:9px}
  .prompt-card{padding:12px 13px;border-radius:12px;border:1px solid color-mix(in srgb,var(--accent) 45%,rgba(255,255,255,.12));background:linear-gradient(135deg,rgba(255,255,255,.045),rgba(11,16,24,.8));display:flex;flex-direction:column;gap:6px}
  .prompt-card .lbl{display:flex;justify-content:space-between;gap:8px;font-family:ui-monospace,Consolas,monospace;font-size:9px;letter-spacing:.08em;color:var(--accent)}
  .prompt-card p{margin:0;font-size:12px;line-height:1.75;color:#e2e9f6}
  .copy{align-self:flex-start;padding:5px 10px;border-radius:999px;border:1px solid color-mix(in srgb,var(--accent) 50%,rgba(255,255,255,.15));background:color-mix(in srgb,var(--accent) 16%,transparent);color:#fff;font:inherit;font-size:10.5px;cursor:pointer}
  .copy:hover{background:color-mix(in srgb,var(--accent) 26%,transparent)}
  .wrong{padding:11px 13px;border-radius:12px;border:1px solid rgba(255,90,110,.35);background:rgba(120,20,36,.16);font-size:11px;color:#f3c6cd;line-height:1.65}
  .wrong b{display:block;font-family:ui-monospace,Consolas,monospace;font-size:9px;letter-spacing:.08em;color:#ff8fa2;margin-bottom:4px}
  .wrong em{display:block;font-style:normal;color:#fff;font-weight:650;margin-bottom:2px}
  .foot{margin:0;font-size:10px;color:#7688a5;line-height:1.6}
  .mini-btn{padding:5px 10px;border-radius:999px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.05);color:#cbd8f2;font:inherit;font-size:10px;cursor:pointer}
  .mini-btn:hover{border-color:rgba(255,255,255,.35)}
  .post-photo{height:118px;border-radius:12px;background:linear-gradient(180deg,#f3b47a 0%,#f7d6ad 34%,#4f6fa8 35%,#273a5d 100%);position:relative;overflow:hidden}
  .post-photo::after{content:"";position:absolute;left:0;right:0;bottom:0;height:42%;background:radial-gradient(ellipse at 50% 100%,#f7efe6 0 48%,transparent 52%)}
  .post-author{display:flex;align-items:center;gap:7px;font-size:10.5px}
  .post-author .avatar{width:24px;height:24px;border-radius:50%;background:linear-gradient(135deg,#ff9a6b,#ff5a6e);flex:none}
  .post-author small{display:block;color:#8fa3c2;font-size:9px}
  .post-author .follow{margin-left:auto;padding:2px 7px;border-radius:999px;background:rgba(255,255,255,.08);font-size:9px;color:#cbd8f2}
  .post-text{margin:0;font-size:11px;color:#c7d3e6;line-height:1.55}
  .post-actions{display:flex;align-items:center;gap:10px;font-size:10px;color:#8fa3c2;margin-top:2px}
  .like-wrap{position:relative;width:34px;height:34px;border-radius:50%;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.05);display:grid;place-items:center;cursor:pointer;padding:0}
  .like-wrap .heart{font-size:18px;color:#8b8f9a;display:block;line-height:1}
  .like-wrap .heart.liked{color:#ff4d6d}
  .like-wrap .heart.burst{animation:heartBurst 600ms cubic-bezier(.34,1.56,.64,1)}
  @keyframes heartBurst{0%{transform:scale(1)}20%{transform:scale(.8);color:#ff4d6d}45%{transform:scale(1.2);color:#ff4d6d}100%{transform:scale(1);color:#ff4d6d}}
  .particles{position:absolute;left:50%;top:50%;width:0;height:0;pointer-events:none}
  .particles i{position:absolute;left:-3px;top:-3px;width:6px;height:6px;border-radius:50%;display:block;animation:fly 600ms ease-out forwards}
  @keyframes fly{0%{transform:translate(0,0) scale(1);opacity:1}100%{transform:translate(var(--dx),var(--dy)) scale(.2);opacity:0}}
  .like-count{font-size:11.5px;color:#f4f7ff;font-weight:650;font-variant-numeric:tabular-nums;display:inline-block}
  .like-count.roll{animation:countRoll 420ms cubic-bezier(.16,1,.3,1)}
  @keyframes countRoll{0%{transform:translateY(55%);opacity:.2}100%{transform:none;opacity:1}}
  .booking-card{padding:11px;border-radius:12px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.035);display:flex;flex-direction:column;gap:7px;font-size:10.5px}
  .booking-card .row{display:flex;justify-content:space-between;gap:8px;color:#aebbd4}
  .booking-card .row b{color:#eef3fb;font-weight:600}
  .submit-btn{position:relative;width:100%;height:42px;border:0;border-radius:999px;background:#4f7cff;color:#fff;font:inherit;font-size:12px;font-weight:700;cursor:pointer;display:flex;align-items:center;justify-content:center;overflow:hidden;transition:width 300ms ease-in-out,background 260ms ease;align-self:center}
  .submit-btn .btn-text{transition:opacity 160ms ease}
  .submit-btn.loading,.submit-btn.success{width:72px}
  .submit-btn.loading .btn-text,.submit-btn.success .btn-text{opacity:0}
  .submit-btn .spinner{display:none;width:18px;height:18px;border-radius:50%;border:2px solid rgba(255,255,255,.35);border-top-color:#fff;position:absolute;animation:spin 800ms linear infinite}
  .submit-btn.loading .spinner{display:block}
  .submit-btn.success{background:#22c55e}
  .submit-btn .check{display:none;width:22px;height:22px;position:absolute;stroke:#fff;stroke-width:2.4;fill:none;stroke-linecap:round;stroke-linejoin:round;stroke-dasharray:32;stroke-dashoffset:32}
  .submit-btn.success .check{display:block;animation:draw 300ms ease forwards}
  @keyframes spin{to{transform:rotate(360deg)}}
  @keyframes draw{to{stroke-dashoffset:0}}
  .toggle-list{display:flex;flex-direction:column;gap:6px}
  .t-row{display:flex;align-items:center;gap:9px;padding:8px 9px;border-radius:11px;border:1px solid rgba(255,255,255,.08);background:rgba(255,255,255,.03)}
  .t-icon{width:26px;height:26px;border-radius:8px;display:grid;place-items:center;font-size:12px;flex:none;background:rgba(255,255,255,.08)}
  .t-text{flex:1;min-width:0}
  .t-text b{display:block;font-size:10.5px;color:#eef3fb}
  .t-text span{display:block;font-size:9px;color:#8fa3c2;margin-top:1px}
  .toggle{position:relative;width:54px;height:30px;border-radius:999px;border:0;padding:0;background:#3a3d46;cursor:pointer;flex:none;transition:background 350ms ease}
  .toggle.on{background:#3dd68c}
  .toggle .knob{position:absolute;left:3px;top:3px;width:24px;height:24px;border-radius:999px;background:#fff;display:block;transform:translateX(0);will-change:transform;box-shadow:0 2px 5px rgba(0,0,0,.25)}
  .toggle.on .knob{transform:translateX(24px)}
  .stage-hint{margin:0;font-size:10px;color:#8fa3c2;line-height:1.6}
  .album-cover{position:relative;height:112px;border-radius:12px;overflow:hidden;background:linear-gradient(180deg,#9cc7d8 0%,#d7e5ea 42%,#5d7a52 43%,#2c3e2a 100%);display:flex;flex-direction:column;justify-content:flex-end;padding:10px;gap:2px}
  .album-cover::after{content:"";position:absolute;inset:0;background:linear-gradient(180deg,transparent 35%,rgba(8,14,10,.72));pointer-events:none}
  .album-cover b{position:relative;z-index:1;font-size:12px;color:#fff}
  .album-cover small{position:relative;z-index:1;font-size:9px;color:#dbe7dd}
  .album-cover .album-saved{position:absolute;left:9px;top:9px;z-index:2;padding:2px 7px;border-radius:999px;background:#3dd68c;color:#062a18;font-size:9px;font-weight:700;opacity:0;transform:translateY(-4px);transition:opacity 220ms ease,transform 220ms ease}
  .album-cover.saved .album-saved{opacity:1;transform:none}
  .hold-area{display:flex;flex-direction:column;align-items:center;gap:6px;padding:8px 0 2px}
  .hold-wrap{position:relative;width:68px;height:68px;display:grid;place-items:center}
  .ring{position:absolute;inset:0;width:68px;height:68px;transform:rotate(-90deg)}
  .ring circle{fill:none;stroke-width:4}
  .ring-bg{stroke:rgba(255,255,255,.12)}
  .ring-fg{stroke:#ff9a4d;stroke-linecap:round;stroke-dasharray:169.65;stroke-dashoffset:169.65;transition:stroke 220ms ease}
  .hold-btn{position:relative;width:46px;height:46px;border-radius:50%;border:1px solid rgba(255,255,255,.14);background:#1b2230;color:#ffb36b;font-size:16px;display:grid;place-items:center;cursor:pointer;touch-action:none;user-select:none;-webkit-user-select:none;padding:0}
  .hold-btn.done{background:#166534;border-color:#3dd68c;color:#3dd68c}
  .hold-btn .hold-check{display:none;width:22px;height:22px;stroke:#3dd68c;stroke-width:2.6;fill:none;stroke-linecap:round;stroke-linejoin:round}
  .hold-btn.done .trash{display:none}
  .hold-btn.done .hold-check{display:block}
  .hold-btn.shake{animation:shake 300ms ease}
  @keyframes shake{25%{transform:translateX(-4px)}50%{transform:translateX(4px)}75%{transform:translateX(-2px)}100%{transform:none}}
  .hold-label{margin:0;font-size:11px;font-weight:650;color:#f2f6ff}
  .hold-label.done{color:#3dd68c}
  @media (max-width:820px){
    .main{grid-template-columns:1fr}
  }
  @media (prefers-reduced-motion:reduce){
    .like-wrap .heart.burst{animation:none}
    .particles i{animation:none;display:none}
    .submit-btn{transition-duration:120ms}
    .submit-btn .spinner{animation:none}
    .toggle{transition:none}
    .hold-btn.shake{animation:none}
  }
`;

function curveBlock(effect) {
  return `<div class="curve"><svg viewBox="0 0 150 84" preserveAspectRatio="none" aria-hidden="true"><path d="${effect.curvePath}" fill="none" stroke="${effect.accent}" stroke-width="1.6" stroke-linecap="round"/></svg><span>${effect.curveLabel}</span></div>`;
}

function readoutHtml(effect, extraId) {
  const rows = effect.readoutRows
    .map(
      row =>
        `<div class="metric"><span>${row.label}</span><b id="${extraId}-${row.key}">${row.value.replace(/^([\d.,]+)\s*(.*)$/, '$1<small>$2</small>')}</b></div>`
    )
    .join('');
  return `<aside class="readout"><div class="rh"><span>● LIVE READOUT</span><span>CASE ${effect.no}</span></div><div class="metrics">${rows}</div>${curveBlock(effect)}</aside>`;
}

function promptAndWrong(effect) {
  return `
  <div class="panel">
    <div class="prompt-card">
      <div class="lbl"><span>AI 描述词 · 正确写法 · 复制即用</span><span>PROMPT ${effect.no}</span></div>
      <p>${effect.prompt}</p>
      <button type="button" class="copy" id="copyPrompt">复制提示词</button>
    </div>
    <div class="wrong">
      <b>常见写法 · 效果平平</b>
      <em>「${effect.wrongQuote}」</em>
      <span>→ ${effect.wrongResult}。${effect.wrongDetail}</span>
    </div>
  </div>`;
}

function buildLikeBurst() {
  const e = EFFECTS['like-burst'];
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><title>点赞爆粒子 Like Burst · 交互演示</title><style>${SHARED_CSS}
  :root{--accent:${e.accent}}
  </style></head><body>
  <div class="app" style="--accent:${e.accent}">
    <header class="top"><div><div class="kicker">APP · MINI PROGRAM / PROMPT SERIES</div><h1>${e.slug} <em>${e.en}</em></h1><p class="sub">${e.summary}</p></div><div class="case">${e.no}/04</div></header>
    <div class="main">
      <section class="phone">
        <div class="phone-head"><b>发现</b><span class="pill">✓ 按提示词</span></div>
        <div class="post-photo" aria-hidden="true"></div>
        <div class="post-author"><span class="avatar"></span><div><b>林间旅人</b><small>2 小时前 · 阿尔卑斯山</small></div><span class="follow">+ 关注</span></div>
        <p class="post-text">清晨五点爬上山顶，云海刚好铺满整个山谷，值了。</p>
        <div class="post-actions">
          <button type="button" class="like-wrap" id="likeBtn" aria-label="点赞" aria-pressed="false"><span class="heart" id="heart">♥</span><span class="particles" id="particles" aria-hidden="true"></span></button>
          <span class="like-count" id="likeCount">1,286</span>
          <span>💬 86</span><span>↗ 分享</span>
          <button type="button" class="mini-btn" id="resetLike" style="margin-left:auto">重置</button>
        </div>
      </section>
      ${readoutHtml(e, 'r')}
    </div>
    ${promptAndWrong(e)}
    <p class="foot">${VIDEO_NOTE} · 提示词按视频画面原文整理；交互演示为本地实现。</p>
  </div>
  <script>
    var PROMPT = ${JSON.stringify(e.prompt)};
    var $ = function (id) { return document.getElementById(id); };
    var count = 1286, liked = false;
    var colors = ['#ff5a6e', '#ffb347', '#4fd1ff', '#3dd68c', '#c084fc', '#f472b6', '#facc15', '#34d399'];
    var timers = [];
    function clearTimers() { timers.forEach(clearTimeout); timers = []; }
    function setReadout(scale, particles) {
      $('r-scale').innerHTML = scale + '<small>×</small>';
      $('r-particles').innerHTML = particles + '<small>个</small>';
      $('r-count').textContent = count.toLocaleString('en-US');
    }
    function burstParticles() {
      var box = $('particles');
      box.innerHTML = '';
      for (var i = 0; i < 8; i++) {
        var dot = document.createElement('i');
        var angle = (Math.PI * 2 * i) / 8 - Math.PI / 2;
        var dist = 26 + Math.random() * 12;
        dot.style.setProperty('--dx', (Math.cos(angle) * dist).toFixed(1) + 'px');
        dot.style.setProperty('--dy', (Math.sin(angle) * dist).toFixed(1) + 'px');
        dot.style.background = colors[i % colors.length];
        box.appendChild(dot);
      }
    }
    $('likeBtn').addEventListener('click', function () {
      clearTimers();
      liked = true;
      $('likeBtn').setAttribute('aria-pressed', 'true');
      var heart = $('heart');
      heart.classList.add('liked');
      heart.classList.remove('burst');
      void heart.offsetWidth;
      heart.classList.add('burst');
      burstParticles();
      count += 1;
      var c = $('likeCount');
      c.textContent = count.toLocaleString('en-US');
      c.classList.remove('roll');
      void c.offsetWidth;
      c.classList.add('roll');
      $('r-count').textContent = count.toLocaleString('en-US');
      $('r-scale').innerHTML = '0.80<small>×</small>';
      $('r-particles').innerHTML = '8<small>个</small>';
      timers.push(setTimeout(function () { $('r-scale').innerHTML = '1.20<small>×</small>'; }, 170));
      timers.push(setTimeout(function () { $('r-scale').innerHTML = '1.00<small>×</small>'; }, 420));
      timers.push(setTimeout(function () { $('r-particles').innerHTML = '0<small>个</small>'; heart.classList.remove('burst'); }, 680));
    });
    $('resetLike').addEventListener('click', function () {
      clearTimers();
      count = 1286; liked = false;
      $('likeBtn').setAttribute('aria-pressed', 'false');
      $('heart').classList.remove('liked', 'burst');
      $('particles').innerHTML = '';
      $('likeCount').textContent = '1,286';
      $('likeCount').classList.remove('roll');
      setReadout('1.00', '0');
    });
    $('copyPrompt').addEventListener('click', function () {
      var btn = this;
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(PROMPT).catch(function () {});
      btn.textContent = '已复制'; setTimeout(function () { btn.textContent = '复制提示词'; }, 1200);
    });
    setReadout('1.00', '0');
  </script></body></html>`;
}

function buildSubmitMorph() {
  const e = EFFECTS['submit-morph'];
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><title>提交按钮三连变 Submit Morph · 交互演示</title><style>${SHARED_CSS}</style></head><body>
  <div class="app" style="--accent:${e.accent}">
    <header class="top"><div><div class="kicker">APP · MINI PROGRAM / PROMPT SERIES</div><h1>${e.slug} <em>${e.en}</em></h1><p class="sub">${e.summary}</p></div><div class="case">${e.no}/04</div></header>
    <div class="main">
      <section class="phone">
        <div class="phone-head"><b>确认预约</b><span class="pill">✓ 按提示词</span></div>
        <div class="booking-card">
          <div class="row"><span>林间露营 · 山谷营地</span><b>¥680 / 人</b></div>
          <div class="row"><span>联系人</span><b>王小明</b></div>
          <div class="row"><span>手机号</span><b>138 **** 2046</b></div>
          <div class="row"><span>入住日期</span><b>10/12 – 10/14</b></div>
          <div class="row"><span>人数</span><b>2 人</b></div>
          <div class="row"><span>合计 · 2 人 · 2 晚</span><b>¥1,360</b></div>
        </div>
        <button type="button" class="submit-btn" id="submitBtn" aria-live="polite"><span class="btn-text">提交预约</span><span class="spinner" aria-hidden="true"></span><svg class="check" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></button>
        <div style="display:flex;justify-content:center"><button type="button" class="mini-btn" id="resetSubmit">重播</button></div>
      </section>
      ${readoutHtml(e, 'r')}
    </div>
    ${promptAndWrong(e)}
    <p class="foot">${VIDEO_NOTE} · 提示词按视频画面原文整理；交互演示为本地实现。</p>
  </div>
  <script>
    var PROMPT = ${JSON.stringify(e.prompt)};
    var $ = function (id) { return document.getElementById(id); };
    var timers = [];
    var raf = 0;
    var busy = false;
    function clearAll() {
      timers.forEach(clearTimeout); timers = [];
      if (raf) cancelAnimationFrame(raf); raf = 0;
      busy = false;
    }
    function setState(text, color) {
      var el = $('r-state');
      el.textContent = text;
      el.style.color = color || '#f4f7ff';
    }
    function reset() {
      clearAll();
      var btn = $('submitBtn');
      btn.classList.remove('loading', 'success');
      btn.disabled = false;
      $('r-width').innerHTML = Math.round(btn.getBoundingClientRect().width) + '<small>px</small>';
      setState('默认');
      $('r-elapsed').innerHTML = '0.0<small>s</small>';
    }
    function run() {
      if (busy) return;
      busy = true;
      var btn = $('submitBtn');
      var start = performance.now();
      var loadingAt = 0;
      btn.classList.remove('loading', 'success');
      void btn.offsetWidth;
      btn.classList.add('loading');
      btn.disabled = true;
      setState('加载中', '#4fd1ff');
      timers.push(setTimeout(function () { loadingAt = performance.now() - start; }, 340));
      function tick(now) {
        var elapsed = (now - start) / 1000;
        $('r-width').innerHTML = Math.round(btn.getBoundingClientRect().width) + '<small>px</small>';
        $('r-elapsed').innerHTML = elapsed.toFixed(1) + '<small>s</small>';
        raf = requestAnimationFrame(tick);
      }
      raf = requestAnimationFrame(tick);
      timers.push(setTimeout(function () {
        btn.classList.remove('loading');
        btn.classList.add('success');
        setState('成功', '#3dd68c');
      }, 1500));
      timers.push(setTimeout(function () {
        reset();
      }, 2500));
    }
    $('submitBtn').addEventListener('click', run);
    $('resetSubmit').addEventListener('click', reset);
    $('copyPrompt').addEventListener('click', function () {
      var btn = this;
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(PROMPT).catch(function () {});
      btn.textContent = '已复制'; setTimeout(function () { btn.textContent = '复制提示词'; }, 1200);
    });
    requestAnimationFrame(function () {
      $('r-width').innerHTML = Math.round($('submitBtn').getBoundingClientRect().width) + '<small>px</small>';
    });
  </script></body></html>`;
}

function buildJellyToggle() {
  const e = EFFECTS['jelly-toggle'];
  const rows = [
    ['🔔', '消息推送', '新消息第一时间提醒', true],
    ['☾', '免打扰时段', '22:00 – 07:00 静音', true],
    ['🔊', '声音与振动', '提示音 · 轻震动', true],
    ['▶', '自动播放视频', '仅在 Wi-Fi 下', false],
    ['🍃', '省流模式', '图片降低清晰度', false]
  ]
    .map(
      ([icon, title, desc, on]) =>
        `<div class="t-row"><span class="t-icon" aria-hidden="true">${icon}</span><div class="t-text"><b>${title}</b><span>${desc}</span></div><button type="button" class="toggle${on ? ' on' : ''}" role="switch" aria-checked="${on ? 'true' : 'false'}" aria-label="${title}"><span class="knob"></span></button></div>`
    )
    .join('');
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><title>果冻开关 Jelly Toggle · 交互演示</title><style>${SHARED_CSS}</style></head><body>
  <div class="app" style="--accent:${e.accent}">
    <header class="top"><div><div class="kicker">APP · MINI PROGRAM / PROMPT SERIES</div><h1>${e.slug} <em>${e.en}</em></h1><p class="sub">${e.summary}</p></div><div class="case">${e.no}/04</div></header>
    <div class="main">
      <section class="phone">
        <div class="phone-head"><b>通知设置</b><span class="pill">✓ 按提示词</span></div>
        <div class="toggle-list">${rows}</div>
        <p class="stage-hint">点任意开关：圆点滑动途中横向拉长成胶囊形，到达终点回弹恢复圆形；底色从灰色渐变为绿色（约 350ms）。</p>
      </section>
      ${readoutHtml(e, 'r')}
    </div>
    ${promptAndWrong(e)}
    <p class="foot">${VIDEO_NOTE} · 提示词按视频画面原文整理；交互演示为本地实现。</p>
  </div>
  <script>
    var PROMPT = ${JSON.stringify(e.prompt)};
    var $ = function (id) { return document.getElementById(id); };
    var toggles = Array.prototype.slice.call(document.querySelectorAll('.toggle'));
    function setReadout(offset, color) {
      $('r-offset').innerHTML = offset + '<small>px</small>';
      $('r-track').textContent = color;
    }
    toggles.forEach(function (btn) {
      var knob = btn.querySelector('.knob');
      btn.addEventListener('click', function () {
        var next = !btn.classList.contains('on');
        var from = next ? 0 : 24;
        var to = next ? 24 : 0;
        btn.classList.toggle('on', next);
        btn.setAttribute('aria-checked', next ? 'true' : 'false');
        if (knob.getAnimations) knob.getAnimations().forEach(function (a) { a.cancel(); });
        try {
          knob.animate([
            { transform: 'translateX(' + from + 'px) scale(1,1)' },
            { transform: 'translateX(' + ((from + to) / 2) + 'px) scale(1.35,.85)  ', offset: 0.55 },
            { transform: 'translateX(' + to + 'px) scale(1,1)' }
          ], { duration: 350, easing: 'cubic-bezier(.34,1.56,.64,1)' });
        } catch (err) {}
        setReadout(to, next ? '#3DD68C' : '#3A3D46');
        $('r-knob').innerHTML = (next ? '56' : '56') + '<small>px</small>';
      });
    });
    $('r-knob').innerHTML = '56<small>px</small>';
    setReadout(0, '#3A3D46');
    $('copyPrompt').addEventListener('click', function () {
      var btn = this;
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(PROMPT).catch(function () {});
      btn.textContent = '已复制'; setTimeout(function () { btn.textContent = '复制提示词'; }, 1200);
    });
  </script></body></html>`;
}

function buildHoldToConfirm() {
  const e = EFFECTS['hold-to-confirm'];
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><title>长按确认 Hold to Confirm · 交互演示</title><style>${SHARED_CSS}</style></head><body>
  <div class="app" style="--accent:${e.accent}">
    <header class="top"><div><div class="kicker">APP · MINI PROGRAM / PROMPT SERIES</div><h1>${e.slug} <em>${e.en}</em></h1><p class="sub">${e.summary}</p></div><div class="case">${e.no}/04</div></header>
    <div class="main">
      <section class="phone">
        <div class="phone-head"><b>相册管理</b><span class="pill">✓ 按提示词</span></div>
        <div class="album-cover" id="albumCover"><span class="album-saved" id="albumSaved">已移到「最近删除」</span><b>湖边木屋 · 2024 秋</b><small id="albumMeta">128 张照片 · 1.2 GB · 3 人共享</small></div>
        <div class="hold-area">
          <div class="hold-wrap">
            <svg class="ring" viewBox="0 0 68 68" aria-hidden="true"><circle class="ring-bg" cx="34" cy="34" r="27"/><circle class="ring-fg" id="ringFg" cx="34" cy="34" r="27"/></svg>
            <button type="button" class="hold-btn" id="holdBtn" aria-label="长按删除"><span class="trash" aria-hidden="true">⌫</span><svg class="hold-check" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></button>
          </div>
          <p class="hold-label" id="holdLabel">按住删除</p>
          <p class="stage-hint" style="text-align:center">按住 1.5 秒走满进度环；中途松手或移开会退回。</p>
          <button type="button" class="mini-btn" id="resetHold">还原</button>
        </div>
      </section>
      ${readoutHtml(e, 'r')}
    </div>
    ${promptAndWrong(e)}
    <p class="foot">${VIDEO_NOTE} · 提示词按视频画面原文整理；交互演示为本地实现。</p>
  </div>
  <script>
    var PROMPT = ${JSON.stringify(e.prompt)};
    var $ = function (id) { return document.getElementById(id); };
    var C = 2 * Math.PI * 27;
    var ring = $('ringFg');
    ring.style.strokeDasharray = C.toFixed(2);
    ring.style.strokeDashoffset = C.toFixed(2);
    var HOLD_MS = 1500, REWIND_MS = 400;
    var holding = false, progress = 0, raf = 0, startAt = 0, rewinding = false, done = false;
    function setReadout(p) {
      $('r-progress').innerHTML = Math.round(p * 100) + '<small>%</small>';
      $('r-hold').innerHTML = ((p * HOLD_MS) / 1000).toFixed(2) + '<small>s</small>';
    }
    function setState(text, color) {
      var el = $('r-state'); el.textContent = text; el.style.color = color || '#f4f7ff';
    }
    function paint(p) {
      progress = Math.max(0, Math.min(1, p));
      ring.style.strokeDashoffset = (C * (1 - progress)).toFixed(2);
      setReadout(progress);
    }
    function complete() {
      holding = false; done = true; cancelAnimationFrame(raf);
      paint(1);
      $('holdBtn').classList.add('done', 'shake');
      $('holdBtn').disabled = true;
      $('holdBtn').setAttribute('aria-label', '已删除');
      $('holdLabel').textContent = '已删除';
      $('holdLabel').classList.add('done');
      $('albumCover').classList.add('saved');
      $('albumMeta').textContent = '已移到最近删除 · 可随时恢复';
      setState('已删除', '#3dd68c');
    }
    function rewind() {
      if (rewinding || done) return;
      rewinding = true;
      var from = progress, t0 = performance.now();
      function step(now) {
        var k = Math.min(1, (now - t0) / REWIND_MS);
        paint(from * (1 - k));
        if (k < 1) requestAnimationFrame(step);
        else { rewinding = false; setState('待命'); }
      }
      requestAnimationFrame(step);
    }
    function startHold(e) {
      if (done || holding) return;
      e.preventDefault();
      cancelAnimationFrame(raf);
      rewinding = false;
      holding = true;
      startAt = performance.now() - progress * HOLD_MS;
      setState('按住中', '#ffb36b');
      function step(now) {
        if (!holding) return;
        var p = (now - startAt) / HOLD_MS;
        paint(p);
        if (p >= 1) { complete(); return; }
        raf = requestAnimationFrame(step);
      }
      raf = requestAnimationFrame(step);
    }
    function endHold() {
      if (!holding || done) return;
      holding = false;
      cancelAnimationFrame(raf);
      rewind();
    }
    var btn = $('holdBtn');
    btn.addEventListener('pointerdown', startHold);
    btn.addEventListener('pointerup', endHold);
    btn.addEventListener('pointercancel', endHold);
    btn.addEventListener('pointerleave', endHold);
    btn.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    $('resetHold').addEventListener('click', function () {
      holding = false; rewinding = false; done = false;
      cancelAnimationFrame(raf);
      btn.classList.remove('done', 'shake');
      btn.disabled = false;
      btn.setAttribute('aria-label', '长按删除');
      $('holdLabel').textContent = '按住删除';
      $('holdLabel').classList.remove('done');
      $('albumCover').classList.remove('saved');
      $('albumMeta').textContent = '128 张照片 · 1.2 GB · 3 人共享';
      paint(0);
      setState('待命');
    });
    $('copyPrompt').addEventListener('click', function () {
      var b = this;
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(PROMPT).catch(function () {});
      b.textContent = '已复制'; setTimeout(function () { b.textContent = '复制提示词'; }, 1200);
    });
    paint(0);
  </script></body></html>`;
}

function buildButtonDemo(key) {
  if (key === 'like-burst') return buildLikeBurst();
  if (key === 'submit-morph') return buildSubmitMorph();
  if (key === 'jelly-toggle') return buildJellyToggle();
  if (key === 'hold-to-confirm') return buildHoldToConfirm();
  throw new Error(`未知按钮动效：${key}`);
}

export { EFFECTS, SOURCE_URL, VIDEO_NOTE, getShots, buildCover, buildButtonDemo };

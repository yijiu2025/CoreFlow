/**
 * 「6 种底部导航动效」的数据（拆成 6 个独立条目，放进同一个集合）
 *
 * 来源视频：抖音 @林逸AIGC《6种底部导航动效，附AI提示词》（2026-12-13）
 *   https://www.douyin.com/jingxuan?modal_id=7718749525297281531
 * 6 种动效：弹球落槽 / 伸缩展签 / 双线合框 / 机械翻牌 / 滑动放大 / 再点回顶。
 * 每段视频末尾的完整提示词已按画面原文录入；enhancedPrompt 为补充无障碍与降级的增强版。
 *
 * @author yijiu2025
 * @since 2026-12-22
 */
const SOURCE_URL = 'https://www.douyin.com/jingxuan?modal_id=7718749525297281531';
const VIDEO_NOTE = '来源：抖音 @林逸AIGC · 2026-12-13 · 视频 04:27';

function baseLinks(extra = []) {
  return [
    {
      title: '原视频：6种底部导航动效，附AI提示词（@林逸AIGC）',
      url: SOURCE_URL,
      description: '2026-12-13 · 本条目来源视频',
      tag: '来源视频'
    },
    ...extra
  ];
}

const EFFECTS = {
  'ball-drop': {
    key: 'ball-drop',
    no: '01',
    slug: '弹球落槽',
    en: 'Ball Drop',
    title: '弹球落槽（Ball Drop）',
    accent: '#ff7a1a',
    summary:
      '球从首页起跳，越过发现，落进收藏凹槽；球压扁回弹，落地时新凹槽下沉接住，页面随落点切换。连续点击从当前位置改飞，点当前项不跳。',
    prompt:
      '做一个四项底部导航。点击另一项，旧选中圆球带着图标沿抛物线跃向目标，旧凹槽同步回平，飞到最高点换成目标图标。落地时新凹槽下沉接住圆球，圆球压扁回弹，页面随落点切换。连点从当前位置改飞，点当前项不跳。',
    enhancedPrompt:
      '做一个四项底部导航（弹球落槽 Ball Drop）：点击另一项，旧选中圆球带着图标沿抛物线跃向目标，旧凹槽同步回平，最高点换成目标图标；落地时新凹槽下沉接住、圆球压扁回弹，页面随落点切换。要求：连点从当前位置改飞，点击当前项不触发；支持键盘左右键切换；导航有 aria-current="page"；prefers-reduced-motion 时取消抛物线，仅做淡入/下划线切换。',
    wrongQuote: '点一下切换选中项',
    wrongResult: 'AI 多半给你：图标直接换成高亮色，页面硬切，没有「落下接住」的过程',
    wrongDetail: '弹球落槽用手势一样的抛物线 + 凹槽下沉 + 压扁回弹，把「切换」变成一个看得见的落点，手感更强。',
    motion: {
      name: '弹球落槽 Ball Drop',
      duration: '约 480ms',
      delay: '0ms',
      easing: 'cubic-bezier(.34,1.56,.64,1)（落地回弹）',
      trigger: '点击底部导航另一项',
      transform: '圆球沿抛物线跃向目标；旧凹槽回平、新凹槽下沉；圆球落地压扁回弹；页面随落点切换',
      reducedMotion: 'prefers-reduced-motion: reduce 时取消抛物线跃动与回弹，直接切换选中态与页面。',
      note: '连续点击从圆球当前位置重新计算抛物线；点击当前项不跳；最高点换目标图标。'
    },
    compareRows: [
      { label: '提示词', cell1: '点一下切换选中项', cell2: '写清抛物线、最高点换图标、凹槽下沉、压扁回弹与连点规则' },
      { label: '切换方式', cell1: '图标直接换高亮色，页面硬切', cell2: '圆球带图标跃向目标，落地时才切页' },
      { label: '手感来源', cell1: '没有过程，像开关', cell2: '抛物线 + 凹槽接住 + 压扁回弹' },
      { label: '边界情况', cell1: '连点可能乱跳 / 重复触发', cell2: '连点从当前位置改飞，点当前项不跳' }
    ],
    checklist: {
      title: '弹球落槽 Ball Drop 验收清单',
      groups: [
        {
          title: '动效',
          items:
            '[ ] 点击另一项，旧选中圆球带图标沿抛物线跃向目标\n[ ] 旧凹槽同步回平，飞到最高点图标换成目标图标\n[ ] 落地时新凹槽下沉接住圆球，圆球压扁回弹\n[ ] 页面在落点时刻切换，连点从当前位置改飞，点当前项不跳'
        },
        {
          title: '交互与无障碍',
          items:
            '[ ] 圆球与凹槽用 transform 驱动，不触发页面布局抖动\n[ ] 支持键盘左右键切换并同步 aria-current="page"\n[ ] 连点不堆积多个动画实例\n[ ] prefers-reduced-motion 时取消抛物线，直接切换'
        }
      ]
    },
    screenshots: [
      {
        file: 'ball-drop-demo.jpg',
        uploadName: 'nav-ball-drop-demo.jpg',
        name: '弹球落槽 · 圆球跃向目标',
        detail: '圆球带图标从上一项沿抛物线跃向目标，最高点换图标，落地时凹槽下沉接住。'
      },
      {
        file: 'ball-drop-prompt.jpg',
        uploadName: 'nav-ball-drop-prompt.jpg',
        name: '视频提示词 · 弹球落槽',
        detail: '视频末尾完整提示词：抛物线、最高点换图标、凹槽下沉、压扁回弹与连点规则。'
      }
    ],
    links: baseLinks([
      {
        title: 'MDN · Keyframe animations',
        url: 'https://developer.mozilla.org/en-US/docs/Web/CSS/CSS_animations/Using_CSS_animations',
        description: '关键帧动画与 cubic-bezier 参考',
        tag: '参考文档'
      }
    ])
  },
  'expanding-tab': {
    key: 'expanding-tab',
    no: '02',
    slug: '伸缩展签',
    en: 'Expanding Tab',
    title: '伸缩展签（Expanding Tab）',
    accent: '#3dd68c',
    summary:
      '点击收藏，名字和图标展开，指南针位置变化；旧项收窄多少新项就展开多少，中间图标连续让位；新项展开过半再显字，文字始终不换行。',
    prompt:
      '做一个四项底部导航，总宽固定。选中项显示彩色圆角底、图标和文字，其余只留图标。点击另一项，旧文字先淡出，旧项收窄多少新项就展开多少，中间图标连续让位。新项展开过半再显字，连点从当前宽度续接，文字始终不换行。',
    enhancedPrompt:
      '做一个四项底部导航（伸缩展签 Expanding Tab）：总宽固定；选中项显示彩色圆角底、图标与文字，其余只留图标。点击另一项，旧文字先淡出，旧项收窄多少新项就展开多少，中间图标连续让位；新项展开过半再显字，文字始终不换行；连点从当前宽度续接。要求：图标与文字用 max-width 过渡，不改变导航总宽；支持键盘左右键与 aria-current；prefers-reduced-motion 时直接切换宽度与文字。',
    wrongQuote: '导航放四个图标加文字',
    wrongResult: 'AI 多半给你：四项都挤着图标和文字，窄屏换行或溢出',
    wrongDetail:
      '总宽固定、选中项展开文字、其余只留图标，既省空间又能在切换时看清当前页；关键是收窄与展开同步进行、文字过半才出现。',
    motion: {
      name: '伸缩展签 Expanding Tab',
      duration: '约 380ms',
      delay: '文字延迟约 160ms',
      easing: 'cubic-bezier(.16,1,.3,1)',
      trigger: '点击底部导航另一项',
      transform: '旧文字淡出 → 旧项收窄、新项等量展开 → 中间项连续让位 → 过半显字（不换行）',
      reducedMotion: 'prefers-reduced-motion: reduce 时取消宽度过渡，直接切换选中态与文字。',
      note: '导航总宽固定；连点从当前宽度续接；文字容器 white-space: nowrap 且 overflow hidden。'
    },
    compareRows: [
      {
        label: '提示词',
        cell1: '导航放四个图标加文字',
        cell2: '写清总宽固定、选中项展开、旧项收窄多少新项展开多少、过半显字'
      },
      {
        label: '布局',
        cell1: '四项都显示文字，窄屏换行或溢出',
        cell2: '仅选中项显示彩色底 + 图标 + 文字，其余只留图标'
      },
      { label: '过渡', cell1: '所有项一起缩放，文字突然出现', cell2: '旧文字先淡出，宽度等量转移，中间图标连续让位' },
      { label: '边界情况', cell1: '连点导致宽度卡住或文字折行', cell2: '连点从当前宽度续接，文字始终不换行' }
    ],
    checklist: {
      title: '伸缩展签 Expanding Tab 验收清单',
      groups: [
        {
          title: '动效',
          items:
            '[ ] 选中项显示彩色圆角底、图标和文字，其余只留图标\n[ ] 点击另一项，旧文字先淡出，旧项收窄多少新项就展开多少\n[ ] 中间图标连续让位，导航总宽保持不变\n[ ] 新项展开过半再显字，文字始终不换行'
        },
        {
          title: '交互与无障碍',
          items:
            '[ ] 连点从当前宽度续接，不跳到终点\n[ ] 支持键盘左右键切换与 aria-current="page"\n[ ] 窄屏下文字不溢出、不挤压图标\n[ ] prefers-reduced-motion 时直接切换宽度与文字'
        }
      ]
    },
    screenshots: [
      {
        file: 'expanding-tab-demo.jpg',
        uploadName: 'nav-expanding-tab-demo.jpg',
        name: '伸缩展签 · 选中项展开',
        detail: '总宽固定，选中项展开彩色底与文字，其余只留图标；点击时旧项收窄、新项等量展开。'
      },
      {
        file: 'expanding-tab-prompt.jpg',
        uploadName: 'nav-expanding-tab-prompt.jpg',
        name: '视频提示词 · 伸缩展签',
        detail: '视频末尾完整提示词：总宽固定、旧文字先淡出、等量转移、过半显字、连点续接。'
      }
    ],
    links: baseLinks([
      {
        title: 'MDN · max-width',
        url: 'https://developer.mozilla.org/en-US/docs/Web/CSS/max-width',
        description: '用 max-width 过渡实现文字展开而不换行',
        tag: '参考文档'
      }
    ])
  },
  'split-frame': {
    key: 'split-frame',
    no: '03',
    slug: '双线合框',
    en: 'Split Frame',
    title: '双线合框（Split Frame）',
    accent: '#a78bfa',
    summary:
      '点击另一项，旧图标外的圆角方框从左右两侧断开，上下两条线分别沿导航上沿和下沿滑向目标；先到的线停住等另一条，两端弯向中线拼成新框，合拢时目标图标填色。',
    prompt:
      '做一个四项底部导航。点击另一项，旧图标外的圆角方框从左右两侧断开，上下两条线分别沿导航上沿和下沿滑向目标。先到的线停住等另一条，两端再弯向中线拼成新框，合拢时目标图标填色。跨项经过的图标保持原样。',
    enhancedPrompt:
      '做一个四项底部导航（双线合框 Split Frame）：点击另一项，旧图标外的圆角方框从左右两侧断开，上下两条线分别沿导航上沿和下沿滑向目标；先到的线停住等另一条，两端弯向中线拼成新框，合拢时目标图标填色，跨项经过的图标保持原样。要求：两条线用独立元素平移/缩放，避免整页重排；支持键盘切换与 aria-current；prefers-reduced-motion 时直接显示新框。',
    wrongQuote: '点击后把选中框移到新图标',
    wrongResult: 'AI 多半给你：选中框直接淡入新位置，没有断开、滑行、等齐、合拢的过程',
    wrongDetail: '双线合框把「切换」拆成断开 → 上下两条线滑行 → 等齐 → 合拢四拍，像两条线替你把新方框框起来。',
    motion: {
      name: '双线合框 Split Frame',
      duration: '约 460ms',
      delay: '下线约延迟 90ms 等齐',
      easing: 'cubic-bezier(.16,1,.3,1)',
      trigger: '点击底部导航另一项',
      transform: '旧方框左右断开；上下两条线沿导航上/下沿滑向目标；先到等后到；两端弯向中线合成新框；目标图标填色',
      reducedMotion: 'prefers-reduced-motion: reduce 时跳过滑行与合拢，直接显示目标选中框与填色图标。',
      note: '跨项经过的图标保持原样；两条线到齐后再合拢，避免一条线先到就换框。'
    },
    compareRows: [
      {
        label: '提示词',
        cell1: '点击后把选中框移到新图标',
        cell2: '写清断开、上下两条线分别滑行、等齐、拼成新框、目标填色'
      },
      { label: '过渡方式', cell1: '选中框直接淡入新位置', cell2: '旧框断开，上下两条线沿上下沿滑向目标' },
      { label: '节奏', cell1: '一步到位，没有停顿', cell2: '先到的线停住等另一条，两条到齐才合拢' },
      { label: '边界情况', cell1: '线扫过中间项时把中间图标也带上', cell2: '跨项经过的图标保持原样' }
    ],
    checklist: {
      title: '双线合框 Split Frame 验收清单',
      groups: [
        {
          title: '动效',
          items:
            '[ ] 点击另一项，旧圆角方框从左右两侧断开\n[ ] 上下两条线分别沿导航上/下沿滑向目标\n[ ] 先到的线停住等另一条，两端弯向中线拼成新框\n[ ] 合拢时目标图标填色，跨项经过的图标保持原样'
        },
        {
          title: '交互与无障碍',
          items:
            '[ ] 两条线用 transform 驱动，不引起导航重排\n[ ] 连点从当前位置续接或忽略进行中的动画\n[ ] 支持键盘切换与 aria-current="page"\n[ ] prefers-reduced-motion 时直接显示新框'
        }
      ]
    },
    screenshots: [
      {
        file: 'split-frame-demo.jpg',
        uploadName: 'nav-split-frame-demo.jpg',
        name: '双线合框 · 两条线滑向目标',
        detail: '旧方框左右断开，上下两条线沿导航上下沿滑向目标，到齐后合拢成新框。'
      },
      {
        file: 'split-frame-prompt.jpg',
        uploadName: 'nav-split-frame-prompt.jpg',
        name: '视频提示词 · 双线合框',
        detail: '视频末尾完整提示词：断开、滑行、等齐、合拢、目标填色，经过项保持原样。'
      }
    ],
    links: baseLinks([
      {
        title: 'MDN · transform-origin',
        url: 'https://developer.mozilla.org/en-US/docs/Web/CSS/transform-origin',
        description: '两条线绕端点弯折与平移的参考',
        tag: '参考文档'
      }
    ])
  },
  'flip-tab': {
    key: 'flip-tab',
    no: '04',
    slug: '机械翻牌',
    en: 'Flip Tab',
    title: '机械翻牌（Flip Tab）',
    accent: '#ffb020',
    summary:
      '每项是一块上下对半的翻牌：未选中显示图标，选中显示彩色底和文字。点击另一项，目标上半片绕水平中缝向下翻，侧面最薄时换面，下半片接住新文字；旧项反向翻回图标，阴影跟着折角变化。',
    prompt:
      '做一个四项底部导航，每项是一块上下对半的翻牌，未选中显示图标，选中显示彩色底和文字。点击另一项，目标上半片绕水平中缝向下翻，侧面最薄时换面，下半片接住新文字。旧项反向翻回图标，翻动时阴影跟着折角变化。',
    enhancedPrompt:
      '做一个四项底部导航（机械翻牌 Flip Tab）：每项是上下对半的翻牌，未选中显示图标，选中显示彩色底和文字。点击另一项，目标上半片绕水平中缝向下翻，侧面最薄（约 rotateX(90deg)）时换面，下半片接住新文字；旧项反向翻回图标，翻动时阴影随折角变化。要求：3D 变换用 transform 与 transform-style: preserve-3d；支持键盘与 aria-current；prefers-reduced-motion 时改为直接翻面/淡入。',
    wrongQuote: '选中项换个颜色和图标',
    wrongResult: 'AI 多半给你：图标直接切换或简单淡入，没有翻牌的厚度',
    wrongDetail:
      '机械翻牌把图标和文字放在牌的两面，绕水平中缝翻转；最薄的一刻换面，再加随折角变化的阴影，才有实体翻牌的厚度。',
    motion: {
      name: '机械翻牌 Flip Tab',
      duration: '约 420ms',
      delay: '0ms',
      easing: 'cubic-bezier(.16,1,.3,1)',
      trigger: '点击底部导航另一项',
      transform: '目标上半片绕水平中缝向下翻，rotateX 90° 换面，下半片接住新文字；旧项反向翻回；阴影随折角变化',
      reducedMotion: 'prefers-reduced-motion: reduce 时取消 3D 翻转，直接切换图标 / 文字与底色。',
      note: '翻到最薄（约 90°）时换面；背面隐藏；阴影跟折角变化；旧项反向翻回。'
    },
    compareRows: [
      {
        label: '提示词',
        cell1: '选中项换个颜色和图标',
        cell2: '写清上下对半翻牌、绕水平中缝翻转、最薄时换面、阴影随折角变化'
      },
      { label: '切换方式', cell1: '图标直接切换或淡入', cell2: '上半片翻下、最薄时换面、下半片接住新文字' },
      { label: '手感来源', cell1: '平面变色，没有厚度', cell2: '3D 翻转 + 折角阴影 + 旧项反向翻回' },
      { label: '边界情况', cell1: '文字和图标叠在一起，翻面穿帮', cell2: '两面独立、背面隐藏，翻到 90° 才换面' }
    ],
    checklist: {
      title: '机械翻牌 Flip Tab 验收清单',
      groups: [
        {
          title: '动效',
          items:
            '[ ] 每项是上下对半的翻牌，未选中显示图标，选中显示彩色底与文字\n[ ] 点击另一项，目标上半片绕水平中缝向下翻\n[ ] 侧面最薄时换面，下半片接住新文字\n[ ] 旧项反向翻回图标，阴影跟着折角变化'
        },
        {
          title: '交互与无障碍',
          items:
            '[ ] 使用 preserve-3d 与 backface-visibility: hidden\n[ ] 翻动期间图标与文字不穿帮、不重叠闪烁\n[ ] 支持键盘切换与 aria-current="page"\n[ ] prefers-reduced-motion 时取消 3D 翻转'
        }
      ]
    },
    screenshots: [
      {
        file: 'flip-tab-demo.jpg',
        uploadName: 'nav-flip-tab-demo.jpg',
        name: '机械翻牌 · 翻到最薄时换面',
        detail: '每项是上下对半的翻牌，点击后目标翻向文字，旧项反向翻回图标，阴影随折角变化。'
      },
      {
        file: 'flip-tab-prompt.jpg',
        uploadName: 'nav-flip-tab-prompt.jpg',
        name: '视频提示词 · 机械翻牌',
        detail: '视频末尾完整提示词：上下对半翻牌、绕水平中缝翻转、最薄时换面、阴影跟折角。'
      }
    ],
    links: baseLinks([
      {
        title: 'MDN · rotateX()',
        url: 'https://developer.mozilla.org/en-US/docs/Web/CSS/transform-function/rotateX',
        description: '绕水平轴 3D 翻转与 perspective 参考',
        tag: '参考文档'
      }
    ])
  },
  'swipe-zoom': {
    key: 'swipe-zoom',
    no: '05',
    slug: '滑动放大',
    en: 'Swipe Zoom',
    title: '滑动放大（Swipe Zoom）',
    accent: '#4fd1ff',
    summary:
      '长按后左右拖动：离手指最近的图标上浮放大，两侧图标按距离逐渐缩小，上方气泡跟着手指显示最近项名称；拖动只预览，松手才切页；拖出导航再松手取消，图标恢复原大小并保留原选中项。',
    prompt:
      '做一个四项底部导航。长按后左右拖动，离手指最近的图标上浮放大，两侧图标按距离逐渐缩小，上方气泡跟着手指显示最近项名称。拖动只预览，松手才切页。拖出导航再松手则取消，图标恢复原大小，保留原来的选中项。',
    enhancedPrompt:
      '做一个四项底部导航（滑动放大 Swipe Zoom）：长按后左右拖动，离手指最近的图标上浮放大，两侧图标按距离逐渐缩小，上方气泡跟着手指显示最近项名称；拖动只预览，松手才切页；拖出导航再松手则取消，图标恢复原大小并保留原选中项。要求：使用 Pointer Events 同时支持鼠标与触摸，touch-action: none；提供键盘左右键切换兜底；拖动中 aria-live 提示预览项；prefers-reduced-motion 时取消缩放与气泡跟随动画。',
    wrongQuote: '点击图标切换页面',
    wrongResult: 'AI 多半给你：只能点一下切换，没有拖动预览，也不能中途取消',
    wrongDetail: '滑动放大让导航像可拖动的控件：按住左右滑，最近项上浮放大，气泡跟随显示名称，松手才切页，拖出可取消。',
    motion: {
      name: '滑动放大 Swipe Zoom',
      duration: '拖动实时 · 松手 220ms',
      delay: '0ms',
      easing: 'cubic-bezier(.16,1,.3,1)',
      trigger: '长按后左右拖动 / 松手',
      transform: '最近项上浮放大（约 1.3 倍），两侧按距离缩小；气泡跟随手指显示名称；松手切页，拖出取消并恢复',
      reducedMotion: 'prefers-reduced-motion: reduce 时取消缩放与气泡跟随动画，只保留松手切换。',
      note: '拖动中只预览不切页；松手时在导航内才切换；拖出导航再松手取消并保留原选中项。'
    },
    compareRows: [
      {
        label: '提示词',
        cell1: '点击图标切换页面',
        cell2: '写清长按拖动、最近项上浮放大、两侧按距离缩小、气泡跟随、松手切页、拖出取消'
      },
      { label: '交互方式', cell1: '只能点击，没有预览', cell2: '按住拖动实时预览，松手才切页' },
      { label: '反馈', cell1: '点下之后才知道结果', cell2: '最近项放大 + 气泡显示名称，拖出导航可取消' },
      { label: '边界情况', cell1: '误触即切页且无法撤回', cell2: '拖出导航松手取消，保留原选中项并恢复大小' }
    ],
    checklist: {
      title: '滑动放大 Swipe Zoom 验收清单',
      groups: [
        {
          title: '拖动与预览',
          items:
            '[ ] 长按后左右拖动，最近项上浮放大\n[ ] 两侧图标按与手指距离逐渐缩小\n[ ] 上方气泡跟随手指显示最近项名称\n[ ] 拖动只预览，松手才切页；拖出导航松手取消并恢复原选中项'
        },
        {
          title: '多端与无障碍',
          items:
            '[ ] 使用 Pointer Events 同时支持鼠标与触摸，touch-action: none\n[ ] 松手后清理 pointer capture 与拖动状态\n[ ] 提供键盘左右键切换兜底\n[ ] prefers-reduced-motion 时取消缩放与气泡动画'
        }
      ]
    },
    screenshots: [
      {
        file: 'swipe-zoom-demo.jpg',
        uploadName: 'nav-swipe-zoom-demo.jpg',
        name: '滑动放大 · 拖动预览',
        detail: '长按左右拖动：最近项上浮放大，两侧按距离缩小，气泡跟随显示最近项名称。'
      },
      {
        file: 'swipe-zoom-prompt.jpg',
        uploadName: 'nav-swipe-zoom-prompt.jpg',
        name: '视频提示词 · 滑动放大',
        detail: '视频末尾完整提示词：长按拖动、最近项放大、两侧缩小、气泡跟随、松手切页、拖出取消。'
      }
    ],
    links: baseLinks([
      {
        title: 'MDN · Pointer events',
        url: 'https://developer.mozilla.org/en-US/docs/Web/API/Pointer_events',
        description: 'pointerdown / pointermove / pointerup / pointercancel 参考',
        tag: '参考文档'
      }
    ])
  },
  'back-to-top': {
    key: 'back-to-top',
    no: '06',
    slug: '再点回顶',
    en: 'Back to Top',
    title: '再点回顶（Back to Top）',
    accent: '#ff5c7a',
    summary:
      '列表向下浏览超过一屏，当前项图标向上滑出，原位升起向上箭头；再点当前项，列表平滑回顶，箭头外的进度环随实际回滚距离画满，到顶后换回原图标；中途手动滑动立即打断，停在当前位置并清除进度环。',
    prompt:
      '做一个四项底部导航。列表向下浏览超过一屏，当前项图标向上滑出，原位升起向上箭头。再点当前项，列表平滑回顶，箭头外的进度环随实际回滚距离画满，到顶后换回原图标。中途手动滑动立即打断，停在当前位置并清除进度环。',
    enhancedPrompt:
      '做一个四项底部导航（再点回顶 Back to Top）：列表向下浏览超过一屏时，当前项图标向上滑出，原位升起向上箭头；再点当前项，列表平滑回顶，箭头外进度环随实际回滚距离画满，到顶后换回原图标；中途手动滑动立即打断，停在当前位置并清除进度环。要求：滚动容器独立，监听 wheel / touchstart / pointerdown 打断；箭头与进度环用 SVG stroke-dashoffset；当前项 aria-label 切换为「回到顶部」；prefers-reduced-motion 时直接跳回顶部，不播放进度环动画。',
    wrongQuote: '页面加个回到顶部按钮',
    wrongResult: 'AI 多半给你：右下角一个悬浮「↑」按钮，和底部导航各玩各的',
    wrongDetail:
      '再点回顶把回顶能力放进当前导航项：滚动超过一屏后图标变箭头，点击后进度环随真实回滚画满；手动滑动立即打断，不抢用户控制。',
    motion: {
      name: '再点回顶 Back to Top',
      duration: '回顶约 650ms',
      delay: '0ms',
      easing: 'cubic-bezier(.16,1,.3,1)',
      trigger: '列表滚动超过一屏 / 再次点击当前导航项',
      transform: '当前项图标上滑、箭头升起；进度环随实际回滚距离画满；到顶换回原图标；手动滑动立即打断',
      reducedMotion: 'prefers-reduced-motion: reduce 时直接跳回顶部，不播放进度环动画。',
      note: '滚动容器独立；箭头与进度环用 SVG stroke-dashoffset；打断时停在当前位置并清除进度环。'
    },
    compareRows: [
      {
        label: '提示词',
        cell1: '页面加个回到顶部按钮',
        cell2: '写清滚动超过一屏、当前项图标变箭头、再点回顶、进度环随实际回滚、手动滑动打断'
      },
      {
        label: '入口位置',
        cell1: '右下角独立悬浮按钮，与底部导航割裂',
        cell2: '集成在当前导航项：图标上滑变成向上箭头'
      },
      { label: '进度反馈', cell1: '只有箭头或假进度', cell2: '进度环随实际回滚距离画满，到顶换回原图标' },
      { label: '边界情况', cell1: '自动回顶时用户一滑就被拽回', cell2: '手动滑动立即打断，停在当前位置并清除进度环' }
    ],
    checklist: {
      title: '再点回顶 Back to Top 验收清单',
      groups: [
        {
          title: '滚动与回顶',
          items:
            '[ ] 列表向下浏览超过一屏后，当前项图标向上滑出、原位升起向上箭头\n[ ] 再点当前项，列表平滑回顶\n[ ] 箭头外进度环随实际回滚距离画满，到顶后换回原图标\n[ ] 中途手动滑动立即打断，停在当前位置并清除进度环'
        },
        {
          title: '交互与无障碍',
          items:
            '[ ] 滚动容器独立，不依赖 window 滚动\n[ ] 手动 wheel / touchstart / pointerdown 都能打断回顶\n[ ] 当前项 aria-label 在「当前页」与「回到顶部」间切换\n[ ] prefers-reduced-motion 时直接跳回顶部'
        }
      ]
    },
    screenshots: [
      {
        file: 'back-to-top-demo.jpg',
        uploadName: 'nav-back-to-top-demo.jpg',
        name: '再点回顶 · 当前项变向上箭头',
        detail: '列表向下浏览超过一屏，当前导航项图标向上滑出，原位升起向上箭头。'
      },
      {
        file: 'back-to-top-prompt.jpg',
        uploadName: 'nav-back-to-top-prompt.jpg',
        name: '视频提示词 · 再点回顶',
        detail: '视频末尾完整提示词：滚动超过一屏变箭头、再点回顶、进度环随实际回滚、手动滑动打断。'
      }
    ],
    links: baseLinks([
      {
        title: 'MDN · stroke-dashoffset',
        url: 'https://developer.mozilla.org/en-US/docs/Web/SVG/Attribute/stroke-dashoffset',
        description: '用 SVG 进度环表示实际回滚距离',
        tag: '参考文档'
      }
    ])
  }
};

const EFFECT_KEYS = ['ball-drop', 'expanding-tab', 'split-frame', 'flip-tab', 'swipe-zoom', 'back-to-top'];

export { EFFECTS, EFFECT_KEYS, SOURCE_URL, VIDEO_NOTE };

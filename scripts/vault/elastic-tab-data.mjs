/**
 * 底部导航自定义扩展：弹性标签（Elastic Tab）
 * 自研扩展（非原视频 6 种模式），落库到「底部导航动效」集合。
 */
const ELASTIC_TAB = {
  key: 'elastic-tab',
  no: '07',
  slug: '弹性标签',
  en: 'Elastic Tab',
  title: '弹性标签（Elastic Tab）',
  accent: '#ff9d3c',
  summary:
    '选中项是一枚带弹簧物理的胶囊指示器：点击另一项时胶囊追赶目标，途中横向拉伸、落地压扁回弹；选中项展开图标 + 文字，其余只留图标；支持按住左右拖动预览、松手吸附与拖出取消。',
  prompt:
    '做一个四项底部导航（弹性标签 Elastic Tab）：选中项是一枚弹性胶囊，点击另一项时胶囊以弹簧效果移向目标，途中横向拉伸、落地压扁回弹；选中项展开图标 + 文字，其余只留图标；支持按住左右拖动预览（最近项显示气泡，松手吸附，拖出导航取消），点击当前项不重复触发；支持键盘左右键、aria-current="page" 与 prefers-reduced-motion 降级。',
  enhancedPrompt:
    '做一个四项底部导航（弹性标签 Elastic Tab）：选中项为弹性胶囊指示器，点击另一项时用 spring（stiffness 320 / damping 22 / mass 1）追赶目标，位移途中横向拉伸、落地压扁回弹；选中项展开图标与文字，其余只留图标。支持 Pointer Events 按住拖动预览：最近项显示气泡，松手吸附，拖出导航取消并回原项；点击当前项不重复触发；支持键盘左右键切换、aria-current="page"、focus-visible，以及 prefers-reduced-motion 时直接切换不播放弹簧动画。单文件 HTML、无外部依赖。',
  wrongQuote: '点一下换个高亮色',
  wrongResult: 'AI 多半给你：静态高亮块直接跳变，没有弹性跟随、拉伸回弹与拖动预览',
  wrongDetail:
    '弹性标签把「切换」做成有物理感的追赶：弹簧位移 + 横向拉伸 + 落地压扁回弹，再配拖动预览与松手吸附，手感更接近真实开关。',
  motion: {
    name: '弹性标签 Elastic Tab',
    duration: '约 520ms（弹簧收敛）',
    delay: '0ms',
    easing: 'spring：stiffness 320 / damping 22 / mass 1',
    trigger: '点击底部导航另一项 / 按住左右拖动',
    transform:
      '胶囊指示器以弹簧追赶目标：位移 + 横向拉伸（最多约 34px）+ 落地压扁回弹；选中项标签弹性展开',
    reducedMotion: 'prefers-reduced-motion: reduce 时直接切换选中态与页面，不播放弹簧 / 拉伸 / 缩放。',
    note: '连点从当前弹簧状态续接；拖动只预览，松手吸附最近项，拖出导航取消；点击当前项不重复触发。'
  },
  compareRows: [
    {
      label: '提示词',
      cell1: '点一下换个高亮色',
      cell2: '写清弹簧参数、横向拉伸、落地压扁回弹、拖动预览与松手吸附'
    },
    {
      label: '切换方式',
      cell1: '高亮块直接跳变，没有过程',
      cell2: '弹性胶囊追赶目标，途中拉伸、落地回弹'
    },
    {
      label: '手感来源',
      cell1: '静态色块，像开关',
      cell2: '弹簧物理 + 拉伸 / 压扁 + 标签弹性展开'
    },
    {
      label: '边界情况',
      cell1: '连点跳帧 / 拖动无法取消',
      cell2: '连点从当前状态续接；拖动预览、松手吸附、拖出取消'
    }
  ],
  checklist: {
    title: '弹性标签 Elastic Tab 验收清单',
    groups: [
      {
        title: '动效',
        items:
          '[ ] 点击另一项，胶囊以弹簧效果移向目标，并有轻微过冲\n[ ] 移动途中横向拉伸，落地时压扁回弹\n[ ] 选中项展开图标 + 文字，其余只留图标\n[ ] 点击当前项不重复触发'
      },
      {
        title: '拖动与无障碍',
        items:
          '[ ] 按住左右拖动显示最近项气泡，松手吸附；拖出导航取消并回原项\n[ ] 支持键盘左右键与 aria-current="page"\n[ ] 连点从当前弹簧状态续接，不堆积动画实例\n[ ] prefers-reduced-motion 时直接切换，不播放弹簧动画'
      }
    ]
  },
  screenshots: [
    {
      file: 'elastic-tab-demo.jpg',
      uploadName: 'nav-elastic-tab-demo.jpg',
      name: '弹性标签 · 选中首页',
      detail: '选中项为带弹簧物理的胶囊指示器，展开图标 + 文字；点击 / 拖动切换时横向拉伸、落地回弹。'
    },
    {
      file: 'elastic-tab-state2.jpg',
      uploadName: 'nav-elastic-tab-state2.jpg',
      name: '弹性标签 · 切换到发现',
      detail: '点击另一项后，弹性胶囊以弹簧效果追赶目标并展开新项标签。'
    }
  ],
  links: [
    {
      title: 'MDN · requestAnimationFrame',
      url: 'https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame',
      description: '弹簧动画逐帧更新位移 / 宽度与拉伸',
      tag: '参考文档'
    },
    {
      title: 'MDN · Pointer events',
      url: 'https://developer.mozilla.org/en-US/docs/Web/API/Pointer_events',
      description: 'pointerdown / pointermove / pointerup / pointercancel 拖动预览',
      tag: '参考文档'
    },
    {
      title: 'MDN · prefers-reduced-motion',
      url: 'https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-reduced-motion',
      description: '用户要求减少动态效果时直接切换',
      tag: '无障碍'
    }
  ]
};

export { ELASTIC_TAB };

/**
 * 「多种弹窗交互」8 种浮层模式的数据（拆成 8 个独立条目，放进同一个集合）
 *
 * 来源视频：抖音 @阿甘探AI《VibeCoding一语成谶，让AI弹个窗》（2026-10-24）
 *   https://www.douyin.com/jingxuan?modal_id=7700200413844229427
 * 8 种模式：轻提示 Toast / 悬停卡片 Hover Card / 抽屉面板 Drawer / 气泡确认框 Popconfirm /
 * 气泡提示 Tooltip / 警告框 Alert Dialog / 模态窗口 Modal / 漫游式引导 Onboarding Tour。
 *
 * 说明：视频为案例讲解，未逐条给出提示词；prompt 为按视频要点整理的参考写法。
 *
 * @author yijiu2025
 * @since 2026-12-21
 */
const SOURCE_URL = 'https://www.douyin.com/jingxuan?modal_id=7700200413844229427';
const VIDEO_NOTE = '来源：抖音 @阿甘探AI · 2026-10-24 · 视频 01:51';

function baseLinks(extra = []) {
  return [
    {
      title: '原视频：VibeCoding一语成谶，让AI弹个窗（@阿甘探AI）',
      url: SOURCE_URL,
      description: '2026-10-24 · 本条目来源视频',
      tag: '来源视频'
    },
    ...extra
  ];
}

const PATTERNS = {
  toast: {
    key: 'toast',
    no: '01',
    slug: '轻提示',
    en: 'Toast',
    title: '轻提示（Toast）',
    accent: '#22c55e',
    summary:
      '页面顶部居中的轻提示：操作完成后出现，2 秒后自动消失，不打断当前操作。适合保存成功、已复制、操作失败等轻量反馈；可带一个「撤销」动作。',
    prompt:
      '做一个轻提示（Toast）：操作完成后在页面顶部居中滑入一条提示，显示「已完成」和绿色对勾图标；2 秒后自动淡出消失；不阻挡页面点击，不打断当前操作；连续触发时替换旧提示并重置计时。',
    enhancedPrompt:
      '做一个轻提示（Toast）：操作完成后在页面顶部居中滑入，显示图标与「已完成」；停留 2 秒后自动淡出；不阻挡页面点击、不抢焦点；连续触发替换旧提示并重置计时。要求：容器 role="status" aria-live="polite"；position 固定顶部居中且不遮挡导航；prefers-reduced-motion 时取消位移只保留透明度变化；可选「撤销」按钮，但不要放复杂表单。',
    wrongQuote: '弹个窗提示一下',
    wrongResult: 'AI 多半给你：window.alert 或居中确认框，必须点确定才能继续',
    wrongDetail: '轻量反馈不需要打断操作；Toast 2 秒后自动消失，页面其他区域仍可点击。',
    motion: {
      name: '轻提示 Toast',
      duration: '220ms / 2s / 200ms',
      delay: '0ms',
      easing: 'cubic-bezier(.16,1,.3,1)',
      trigger: '保存成功 / 操作失败 / 已复制等轻量操作完成',
      transform: '顶部居中提示：translateY(-12px)→0 + opacity 0→1；2s 后淡出',
      reducedMotion: 'prefers-reduced-motion: reduce 时取消位移，仅保留短暂透明度变化。',
      note: '不抢焦点、不阻塞页面；连续触发重置计时；最多 1–2 行短文案。'
    },
    compareRows: [
      { label: '提示词', cell1: '弹个窗提示一下', cell2: '做一个轻提示（Toast）：顶部居中、2 秒自动消失、不阻断操作' },
      {
        label: 'AI 常见输出',
        cell1: 'window.alert 或居中确认框，必须点确定',
        cell2: '顶部 Toast，2 秒自动消失，页面仍可操作'
      },
      {
        label: '适用场景',
        cell1: '错误地用于保存成功等日常反馈',
        cell2: '保存成功 / 已复制 / 操作失败等不需要用户决策的轻量反馈'
      },
      { label: '关闭方式', cell1: '必须点击「确定」', cell2: '自动消失；可手动关闭或提供撤销动作' }
    ],
    checklist: {
      title: '轻提示 Toast 验收清单',
      groups: [
        {
          title: '位置与节奏',
          items:
            '[ ] 出现在页面顶部居中，不遮挡标题栏关键操作\n[ ] 进入约 200–250ms，停留约 2 秒后自动消失\n[ ] 连续触发时替换旧提示并重置计时\n[ ] 文案短（1–2 行），有明确图标与结果'
        },
        {
          title: '交互与无障碍',
          items:
            '[ ] 不阻挡页面点击、不抢焦点\n[ ] 容器使用 role="status" 与 aria-live="polite"\n[ ] 提供「撤销」时按钮可键盘操作\n[ ] prefers-reduced-motion 时取消位移动画'
        }
      ]
    },
    screenshot: {
      file: 'overlay-toast.jpg',
      uploadName: 'overlay-toast.jpg',
      name: '轻提示 · 顶部 2 秒后自动消失',
      detail: '操作完成后在页面顶部居中显示「已完成」，2 秒后自动消失，不打断列表操作。'
    },
    links: baseLinks([
      {
        title: 'MDN · ARIA live regions',
        url: 'https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/ARIA_Live_Regions',
        description: 'role="status" / aria-live 让读屏用户感知轻提示',
        tag: '无障碍'
      }
    ])
  },
  'hover-card': {
    key: 'hover-card',
    no: '02',
    slug: '悬停卡片',
    en: 'Hover Card',
    title: '悬停卡片（Hover Card）',
    accent: '#4f7cff',
    summary:
      '鼠标移入用户名或头像时，在下方浮出信息预览卡片；移出后消失。适合用户资料、任务摘要等快速预览；需支持键盘聚焦与触屏点击替代。',
    prompt:
      '做一个悬停卡片（Hover Card）：鼠标移入任务执行人姓名或头像时，在其下方浮出资料卡，显示头像、姓名、职位、邮箱和关联任务数；鼠标移入卡片本身时保持显示，移出后延迟 150ms 消失；不要遮住触发元素。',
    enhancedPrompt:
      '做一个悬停卡片（Hover Card）：鼠标移入或键盘聚焦任务执行人时，在下方浮出资料卡（头像、姓名、职位、邮箱、关联任务数）；移入卡片保持显示，移出延迟 150ms 关闭；触屏点击可切换显示，按 Esc 关闭。要求：触发器可聚焦，带 aria-expanded / aria-controls；卡片为 role="dialog" 或 tooltip 语义；不要放关键操作；prefers-reduced-motion 时取消位移动画。',
    wrongQuote: '做个用户信息提示',
    wrongResult: 'AI 多半给你：title 属性或一坨常驻信息，不能按需预览',
    wrongDetail: 'Hover Card 按需浮出、移出消失，既保留列表整洁，又能预览头像、职位、邮箱等信息。',
    motion: {
      name: '悬停卡片 Hover Card',
      duration: '180ms · 延迟 150ms',
      delay: '0ms',
      easing: 'ease-out',
      trigger: '鼠标移入 / 键盘聚焦 / 触屏点击',
      transform: '卡片 opacity 0→1 + translateY(-4px)→0，出现在触发元素下方',
      reducedMotion: 'prefers-reduced-motion: reduce 时取消位移，仅保留透明度切换。',
      note: '触发器与卡片之间留桥接区域或延迟关闭；不要遮住触发元素；关键操作不要只放在悬停卡片里。'
    },
    compareRows: [
      {
        label: '提示词',
        cell1: '做个用户信息提示',
        cell2: '做一个悬停卡片（Hover Card）：移入用户名下方浮出资料卡，移出延迟关闭'
      },
      {
        label: 'AI 常见输出',
        cell1: 'title 属性或常驻信息块，无法按需预览',
        cell2: '悬停 / 聚焦显示头像、职位、邮箱与关联任务数'
      },
      { label: '适用场景', cell1: '列表被常驻信息挤满', cell2: '用户资料预览、任务摘要等辅助信息' },
      { label: '关闭方式', cell1: '鼠标移走才消失，触屏不可用', cell2: '移出延迟关闭；键盘 Esc、触屏点击外部关闭' }
    ],
    checklist: {
      title: '悬停卡片 Hover Card 验收清单',
      groups: [
        {
          title: '显示与关闭',
          items:
            '[ ] 鼠标移入或键盘聚焦时在下方浮出资料卡\n[ ] 移入卡片本身保持显示，移出延迟约 150ms 关闭\n[ ] 按 Esc 可关闭，触屏点击可切换\n[ ] 卡片不遮挡触发行，内容为只读预览'
        },
        {
          title: '无障碍与降级',
          items:
            '[ ] 触发器可 Tab 聚焦，并带 aria-expanded / aria-controls\n[ ] 卡片语义明确（role 与 aria-label）\n[ ] 关键操作不依赖 hover 才能使用\n[ ] prefers-reduced-motion 时取消位移动画'
        }
      ]
    },
    screenshot: {
      file: 'overlay-hover-card.jpg',
      uploadName: 'overlay-hover-card.jpg',
      name: '悬停卡片 · 用户信息预览',
      detail: '鼠标移入执行人 Erik Møller 时，在下方浮出头像、职位、邮箱与关联任务数。'
    },
    links: baseLinks([
      {
        title: 'MDN · :focus-within',
        url: 'https://developer.mozilla.org/en-US/docs/Web/CSS/:focus-within',
        description: '键盘聚焦时保持悬停卡片显示',
        tag: '参考文档'
      }
    ])
  },
  drawer: {
    key: 'drawer',
    no: '03',
    slug: '抽屉面板',
    en: 'Drawer',
    title: '抽屉面板（Drawer）',
    accent: '#ff7a1a',
    summary:
      '从屏幕右侧（或左侧）滑出的面板，保留原页面上下文。适合查看任务详情、编辑资料、购物车等；带遮罩、关闭按钮、ESC 关闭与焦点管理。',
    prompt:
      '做一个抽屉面板（Drawer）：点击任务「详情」后从屏幕右侧滑出 360px 面板，保留背后的任务列表；带半透明遮罩，面板内显示任务标题、描述、负责人、截止时间与进度；右上角关闭按钮，点击遮罩或按 Esc 关闭，关闭后焦点回到触发按钮。',
    enhancedPrompt:
      '做一个抽屉面板（Drawer）：点击「详情」从右侧滑出 360px 面板，保留背景列表并加半透明遮罩；内容含标题、描述、负责人、截止时间、里程碑进度与履历日志；右上角关闭按钮，支持 ESC / 点遮罩关闭；要求 role="dialog" aria-modal="true"，打开时焦点移入面板并做焦点陷阱，关闭后焦点回到触发按钮；锁定背景滚动；prefers-reduced-motion 时取消滑入位移。',
    wrongQuote: '点详情弹出个框',
    wrongResult: 'AI 多半给你：居中模态框，把整页遮住，丢失列表上下文',
    wrongDetail: '抽屉从边缘滑出、保留原页面，用户看完详情可以立即回到列表继续操作；购物车、编辑资料都适合用它。',
    motion: {
      name: '抽屉面板 Drawer',
      duration: '300–400ms',
      delay: '0ms',
      easing: 'cubic-bezier(.16,1,.3,1)',
      trigger: '点击详情 / 编辑 / 购物车入口',
      transform: '面板 translateX(100%)→0 从右侧滑入；遮罩 opacity 0→1',
      reducedMotion: 'prefers-reduced-motion: reduce 时取消滑入位移，只保留透明度切换。',
      note: '宽度约 360–420px；关闭按钮在右上角；焦点移入并在关闭后恢复到触发按钮。'
    },
    compareRows: [
      {
        label: '提示词',
        cell1: '点详情弹出个框',
        cell2: '做一个抽屉面板（Drawer）：右侧滑出、保留原页面、遮罩与 Esc 关闭'
      },
      { label: 'AI 常见输出', cell1: '居中模态框，整页被遮住', cell2: '右边缘滑出的抽屉，背景列表仍可见' },
      {
        label: '适用场景',
        cell1: '简单短内容，或需要强制专注时',
        cell2: '查看详情、编辑资料、购物车等需要保留上下文的操作'
      },
      { label: '关闭方式', cell1: '仅关闭按钮', cell2: '关闭按钮 / 点击遮罩 / Esc，焦点回到触发按钮' }
    ],
    checklist: {
      title: '抽屉面板 Drawer 验收清单',
      groups: [
        {
          title: '打开与关闭',
          items:
            '[ ] 从右侧（或左侧）边缘滑出，保留原页面与遮罩\n[ ] 右上角关闭按钮可点击，支持 Esc 与点击遮罩关闭\n[ ] 关闭后焦点回到触发按钮\n[ ] 背景页面滚动被锁定'
        },
        {
          title: '无障碍与体验',
          items:
            '[ ] role="dialog" 且 aria-modal="true"\n[ ] 打开时焦点移入抽屉并限制在内部循环\n[ ] 面板宽度适配移动端（接近全宽）\n[ ] prefers-reduced-motion 时取消滑入位移动画'
        }
      ]
    },
    screenshot: {
      file: 'overlay-drawer.jpg',
      uploadName: 'overlay-drawer.jpg',
      name: '抽屉面板 · 从右侧滑出',
      detail: '任务详情抽屉从右侧滑出，保留左侧任务列表；购物车、编辑资料等都可以用它。'
    },
    links: baseLinks([
      {
        title: 'MDN · dialog 元素',
        url: 'https://developer.mozilla.org/en-US/docs/Web/HTML/Element/dialog',
        description: '原生 dialog 的焦点管理与 Esc 关闭',
        tag: '参考文档'
      }
    ])
  },
  'popover-confirm': {
    key: 'popover-confirm',
    no: '04',
    slug: '气泡确认框',
    en: 'Popconfirm',
    title: '气泡确认框（Popconfirm）',
    accent: '#e5484d',
    summary:
      '紧贴触发按钮弹出的轻量确认气泡，用于重要操作前的二次确认，防止误操作；适合删除单条任务、清空已选等中等风险操作。',
    prompt:
      '做一个气泡确认框（Popconfirm）：点击任务「删除」按钮后，在按钮下方弹出小气泡「确认要删除该任务？」，带取消与确认删除两个按钮；点击取消、外部区域或按 Esc 关闭；点击确认删除后移除该任务并给出轻提示。',
    enhancedPrompt:
      '做一个气泡确认框（Popconfirm）：点击任务「删除」按钮时，在按钮锚点附近弹出小气泡，标题「确认要删除该任务？」，带取消与确认删除；默认焦点在取消，按 Esc / 点击外部关闭并回到触发按钮；确认后移除卡片并显示 Toast。要求：role="alertdialog"（非模态），aria-labelledby/aria-describedby 关联；箭头指向触发按钮；气泡不超出视口；prefers-reduced-motion 时仅保留透明度切换。',
    wrongQuote: '删除前确认一下',
    wrongResult: 'AI 多半给你：window.confirm 或全屏大弹窗，太重了',
    wrongDetail: '中等风险操作只需要在按钮旁问一句；气泡确认框保留上下文，不打断整页操作。',
    motion: {
      name: '气泡确认框 Popconfirm',
      duration: '180–220ms',
      delay: '0ms',
      easing: 'ease-out',
      trigger: '点击删除 / 清空已选等操作按钮',
      transform: '气泡 opacity 0→1 + translateY(-4px)→0，锚定在触发按钮旁',
      reducedMotion: 'prefers-reduced-motion: reduce 时只保留透明度变化，不做位移。',
      note: '默认焦点在「取消」；点击外部或 Esc 关闭；确认按钮可用危险色，但不要在全页弹大遮罩。'
    },
    compareRows: [
      {
        label: '提示词',
        cell1: '删除前确认一下',
        cell2: '做一个气泡确认框（Popconfirm）：按钮旁确认删除该任务，取消 / 确认两个按钮'
      },
      { label: 'AI 常见输出', cell1: 'window.confirm 或全屏大弹窗', cell2: '紧贴按钮的小气泡，带取消 / 确认删除' },
      {
        label: '适用场景',
        cell1: '所有确认都做成大弹窗',
        cell2: '删除单条任务、清空已选等中等风险、需要二次确认的操作'
      },
      { label: '关闭方式', cell1: '浏览器原生确认框样式不可控', cell2: '取消 / 点击外部 / Esc，焦点回到触发按钮' }
    ],
    checklist: {
      title: '气泡确认框 Popconfirm 验收清单',
      groups: [
        {
          title: '定位与交互',
          items:
            '[ ] 气泡锚定在触发按钮旁，不超出视口\n[ ] 带取消与确认按钮，默认焦点在取消\n[ ] 点击取消 / 外部区域 / Esc 关闭\n[ ] 确认后执行操作并给出轻提示'
        },
        {
          title: '无障碍与降级',
          items:
            '[ ] 使用 role="alertdialog"，标题与说明关联\n[ ] 关闭后焦点回到触发按钮\n[ ] 气泡不超出屏幕且不被父级 overflow 裁剪\n[ ] prefers-reduced-motion 时只保留透明度切换'
        }
      ]
    },
    screenshot: {
      file: 'overlay-popconfirm.jpg',
      uploadName: 'overlay-popconfirm.jpg',
      name: '气泡确认框 · 删除任务二次确认',
      detail: '点击删除按钮后紧贴按钮弹出「确认要删除该任务？」，取消 / 确认删除两个按钮。'
    },
    links: baseLinks([
      {
        title: 'MDN · ARIA alertdialog role',
        url: 'https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Roles/alertdialog_role',
        description: '非模态 / 模态确认对话框的语义参考',
        tag: '无障碍'
      }
    ])
  },
  tooltip: {
    key: 'tooltip',
    no: '05',
    slug: '气泡提示',
    en: 'Tooltip',
    title: '气泡提示（Tooltip）',
    accent: '#f59e0b',
    summary:
      '鼠标悬停或键盘聚焦在图标 / 术语上时，出现简短说明气泡，用于解释陌生图标或表单字段含义；不能放关键操作或长文。',
    prompt:
      '做一个气泡提示（Tooltip）：鼠标移入或键盘聚焦右上角图标时，延迟 150ms 在图标下方显示提示「点击启动 4 步交互漫游导览，快速了解关键功能。」；移出或失焦后消失；按 Esc 可关闭；气泡不能拦截鼠标点击。',
    enhancedPrompt:
      '做一个气泡提示（Tooltip）：鼠标移入或键盘聚焦信息图标时，延迟 150ms 在下方显示说明，移出 / 失焦立即消失，Esc 可关闭。要求：触发器使用 aria-describedby 关联气泡，气泡 role="tooltip" 且 pointer-events:none；触屏设备点击图标也可查看；不要放链接或按钮；prefers-reduced-motion 时取消位移动画。',
    wrongQuote: '图标加个说明',
    wrongResult: 'AI 多半给你：原生 title 属性，延迟长、样式丑、键盘不可控',
    wrongDetail: '自定义 tooltip 可以控制延迟、位置、键盘聚焦和 Esc 关闭，但只适合一句话说明，不要塞入操作按钮。',
    motion: {
      name: '气泡提示 Tooltip',
      duration: '150ms + 160ms',
      delay: '150ms',
      easing: 'ease-out',
      trigger: 'hover / 键盘 focus',
      transform: '气泡 opacity 0→1 + translateY(4px)→0，显示在图标下方',
      reducedMotion: 'prefers-reduced-motion: reduce 时取消位移，只保留透明度切换。',
      note: '只放一句简短说明；不要放交互控件；气泡 pointer-events:none；离开/失焦/ESC 关闭。'
    },
    compareRows: [
      {
        label: '提示词',
        cell1: '图标加个说明',
        cell2: '做一个气泡提示（Tooltip）：hover / focus 延迟 150ms 显示一句说明，Esc 关闭'
      },
      {
        label: 'AI 常见输出',
        cell1: '原生 title 属性，延迟长、样式不可控',
        cell2: '自定义气泡，支持 hover / focus / touch / Esc'
      },
      { label: '适用场景', cell1: '把重要操作藏进 title 里', cell2: '解释陌生图标、说明表单字段含义等一句话提示' },
      { label: '关闭方式', cell1: '移出即消失，触屏看不到', cell2: '移出 / 失焦 / Esc / 触屏点击外部关闭' }
    ],
    checklist: {
      title: '气泡提示 Tooltip 验收清单',
      groups: [
        {
          title: '显示与关闭',
          items:
            '[ ] 鼠标移入或键盘聚焦后延迟约 150ms 显示\n[ ] 移出或失焦立即消失，ESC 可关闭\n[ ] 气泡不拦截鼠标点击、不超出视口\n[ ] 只放简短说明文字，不放链接与按钮'
        },
        {
          title: '无障碍与触屏',
          items:
            '[ ] 触发器带 aria-describedby，气泡 role="tooltip"\n[ ] 触屏设备点击图标也能查看\n[ ] 不把关键信息只放在 tooltip 里\n[ ] prefers-reduced-motion 时取消位移'
        }
      ]
    },
    screenshot: {
      file: 'overlay-tooltip.jpg',
      uploadName: 'overlay-tooltip.jpg',
      name: '气泡提示 · 解释图标用途',
      detail: '鼠标移到右上角图标上，出现气泡「点击启动 4 步交互漫游导览，快速了解关键功能。」'
    },
    links: baseLinks([
      {
        title: 'MDN · ARIA tooltip role',
        url: 'https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Roles/tooltip_role',
        description: 'tooltip 语义与 aria-describedby 用法',
        tag: '无障碍'
      }
    ])
  },
  'alert-dialog': {
    key: 'alert-dialog',
    no: '06',
    slug: '警告框',
    en: 'Alert Dialog',
    title: '警告框（Alert Dialog）',
    accent: '#e5484d',
    summary:
      '用于高风险或不可逆操作前的强制确认（如清空全部数据）；居中模态、遮罩、警告图标与破坏性红色按钮，必须明确说明后果。',
    prompt:
      '做一个警告框（Alert Dialog）：点击「清空」按钮后居中弹出警告框，标题「清空所有任务？」，副标题「高风险操作 · 数据无法恢复」，说明文字写明清空后未完成与已完成数据都将被抹除；底部两个按钮：取消（灰）与确认清空（红）；默认焦点在取消，按 Esc 或点遮罩关闭，确认后清空列表。',
    enhancedPrompt:
      '做一个警告框（Alert Dialog）：点击「清空」按钮后居中弹出警告框，包含红色警告图标、标题「清空所有任务？」、风险标签「高风险操作 · 数据无法恢复」、明确后果说明，以及「取消」与红色破坏性「确认清空」按钮。要求：role="alertdialog" aria-modal="true"，默认焦点在取消，焦点陷阱，ESC / 取消 / 点击遮罩关闭并恢复焦点；确认后清空列表并显示结果；prefers-reduced-motion 时取消缩放位移动画。',
    wrongQuote: '清空前提示一下',
    wrongResult: 'AI 多半给你：普通确认框，没有风险说明，确认按钮还是主色',
    wrongDetail:
      '不可逆操作要明确写后果、用红色破坏性按钮、默认焦点停在取消；警告框比气泡确认框更严肃，适合清空全部数据这类高风险操作。',
    motion: {
      name: '警告框 Alert Dialog',
      duration: '200–250ms',
      delay: '0ms',
      easing: 'ease-out',
      trigger: '点击高风险 / 不可逆操作，如清空全部数据',
      transform: '遮罩淡入 + 对话框 opacity 0→1、scale(.96)→1',
      reducedMotion: 'prefers-reduced-motion: reduce 时只保留透明度切换，取消缩放。',
      note: '写清不可逆后果；默认焦点在取消；确认按钮用红色；确认后才能执行破坏性操作。'
    },
    compareRows: [
      {
        label: '提示词',
        cell1: '清空前提示一下',
        cell2: '做一个警告框（Alert Dialog）：写清风险与不可恢复，红色确认按钮，默认焦点在取消'
      },
      {
        label: 'AI 常见输出',
        cell1: '普通确认框，没有风险说明，确认按钮是主色',
        cell2: '红色警告图标 + 风险标签 + 后果说明 + 红色确认按钮'
      },
      { label: '适用场景', cell1: '删除单条任务（偏重）', cell2: '清空全部数据、删除账号、不可逆批量操作' },
      { label: '关闭方式', cell1: '只有确定 / 取消', cell2: '取消 / Esc / 点击遮罩；默认焦点在取消' }
    ],
    checklist: {
      title: '警告框 Alert Dialog 验收清单',
      groups: [
        {
          title: '内容与风险表达',
          items:
            '[ ] 有警告图标、明确标题与不可逆后果说明\n[ ] 有风险标签（如「高风险操作 · 数据无法恢复」）\n[ ] 确认按钮使用破坏性红色，取消按钮弱化\n[ ] 默认焦点在「取消」而不是「确认」'
        },
        {
          title: '交互与无障碍',
          items:
            '[ ] role="alertdialog" 且 aria-modal="true"\n[ ] 焦点陷阱在对话框内循环\n[ ] Esc / 取消 / 点击遮罩可关闭并恢复焦点\n[ ] prefers-reduced-motion 时取消缩放与位移动画'
        }
      ]
    },
    screenshot: {
      file: 'overlay-alert.jpg',
      uploadName: 'overlay-alert.jpg',
      name: '警告框 · 清空所有任务确认',
      detail: '不可逆操作前居中弹出警告框：红色警告图标、风险标签、后果说明与红色「确认清空」按钮。'
    },
    links: baseLinks([
      {
        title: 'MDN · ARIA alertdialog role',
        url: 'https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Roles/alertdialog_role',
        description: 'alertdialog 语义与焦点要求',
        tag: '无障碍'
      }
    ])
  },
  modal: {
    key: 'modal',
    no: '07',
    slug: '模态窗口',
    en: 'Modal',
    title: '模态窗口（Modal）',
    accent: '#ff7a1a',
    summary:
      '居中模态窗口，打开时阻止当前页面交互，适合登录、注册、新建任务等需要专注填写的操作；需有焦点陷阱、关闭按钮、ESC 关闭与提交反馈。',
    prompt:
      '做一个模态窗口（Modal）：点击「新建任务」后居中弹出表单弹窗，包含任务名称（必填）、任务描述、优先级下拉与执行人输入框；底部取消与保存提交按钮；打开时阻止背景页面交互并聚焦第一个输入框；点击 X、取消、遮罩或按 Esc 关闭；提交后把新任务加入列表并关闭弹窗。',
    enhancedPrompt:
      '做一个模态窗口（Modal）：点击「新建任务」打开居中表单弹窗，包含任务名称（必填）、任务描述、优先级、执行人，以及取消 / 保存提交；打开时锁定背景、聚焦第一个输入框、焦点陷阱、支持 Esc / 遮罩 / X 关闭并恢复焦点；提交前做必填校验，成功后把新任务插入列表并显示 Toast。要求 role="dialog" aria-modal="true"；prefers-reduced-motion 时取消缩放动画。',
    wrongQuote: '做个新建弹窗',
    wrongResult: 'AI 多半给你：一个没有焦点管理的 div 浮层，背景还能滚动，Esc 也关不掉',
    wrongDetail: '模态窗口会阻止当前页面交互，必须把焦点限制在弹窗内、锁定背景滚动，并提供明确的关闭与提交流程。',
    motion: {
      name: '模态窗口 Modal',
      duration: '200–300ms',
      delay: '0ms',
      easing: 'cubic-bezier(.16,1,.3,1)',
      trigger: '点击新建任务 / 登录 / 注册',
      transform: '遮罩淡入 + 弹窗 opacity 0→1、scale(.96)→1',
      reducedMotion: 'prefers-reduced-motion: reduce 时只保留透明度切换，取消缩放。',
      note: '必须阻止背景交互与滚动；焦点移入并循环；Esc / X / 取消关闭并恢复焦点；提交后给反馈。'
    },
    compareRows: [
      {
        label: '提示词',
        cell1: '做个新建弹窗',
        cell2: '做一个模态窗口（Modal）：表单字段 + 阻止背景交互 + 焦点管理 + Esc/遮罩关闭'
      },
      {
        label: 'AI 常见输出',
        cell1: '没有焦点管理的 div 浮层，背景可滚动，Esc 关不掉',
        cell2: 'role="dialog" 模态 + 焦点陷阱 + 提交校验与反馈'
      },
      { label: '适用场景', cell1: '所有操作都塞进弹窗', cell2: '登录、注册、新建任务等需要专注填写的短表单' },
      {
        label: '关闭方式',
        cell1: '只能点关闭按钮，或根本关不掉',
        cell2: 'X / 取消 / 遮罩 / Esc，关闭后焦点回到触发按钮'
      }
    ],
    checklist: {
      title: '模态窗口 Modal 验收清单',
      groups: [
        {
          title: '打开与提交',
          items:
            '[ ] 点击触发按钮后居中打开弹窗并阻止背景交互\n[ ] 打开时聚焦第一个输入框，关闭后焦点回到触发按钮\n[ ] 支持 X / 取消 / 点击遮罩 / Esc 关闭\n[ ] 必填校验与提交反馈完整，提交后加入列表'
        },
        {
          title: '无障碍与降级',
          items:
            '[ ] role="dialog" 且 aria-modal="true"\n[ ] 焦点陷阱在弹窗内循环\n[ ] 打开期间锁定背景滚动\n[ ] prefers-reduced-motion 时取消缩放与位移动画'
        }
      ]
    },
    screenshot: {
      file: 'overlay-modal.jpg',
      uploadName: 'overlay-modal.jpg',
      name: '模态窗口 · 新建任务表单',
      detail: '居中模态弹窗表单：任务名称、描述、优先级、执行人；打开时阻止背景页面交互。'
    },
    links: baseLinks([
      {
        title: 'MDN · dialog 元素',
        url: 'https://developer.mozilla.org/en-US/docs/Web/HTML/Element/dialog',
        description: 'showModal / 焦点管理 / ::backdrop 参考',
        tag: '参考文档'
      }
    ])
  },
  'onboarding-tour': {
    key: 'onboarding-tour',
    no: '08',
    slug: '漫游式引导',
    en: 'Onboarding Tour',
    title: '漫游式引导（Onboarding Tour）',
    accent: '#4f7cff',
    summary:
      '新用户新手引导：用聚光灯逐步高亮关键功能（漫游按钮 → 新建任务 → 分类视图 → 任务列表），配「跳过导览 / 上一步 / 下一步」与进度，让用户边看边学。',
    prompt:
      '做一个漫游式引导（Onboarding Tour）：点击右上角橙色图标启动 4 步引导，依次高亮「漫游引导按钮」「新建任务」「分类视图」「任务列表」，每步在目标旁边显示步骤编号、标题、说明与「跳过导览 / 上一步 / 下一步」按钮；最后一步显示「完成」；按 Esc 或点跳过关闭，关闭后不阻塞页面。',
    enhancedPrompt:
      '做一个漫游式引导（Onboarding Tour）：启动 4 步引导，依次高亮「漫游按钮」「新建任务」「分类视图」「任务列表」；每步在目标旁显示步骤编号 / 标题 / 说明与「跳过导览 / 上一步 / 下一步 / 完成」；支持键盘左右方向键切换、Esc 关闭；高亮框随目标位置变化，不遮盖目标元素；prefers-reduced-motion 时取消位移动画；完成后可记住已引导状态。',
    wrongQuote: '给新用户做个引导',
    wrongResult: 'AI 多半给你：一页长文字说明，用户不看直接跳过',
    wrongDetail:
      '漫游式引导把说明拆成 4 步，直接高亮真实界面元素，配合「跳过 / 上一步 / 下一步」，新用户边看边学会关键操作。',
    motion: {
      name: '漫游式引导 Onboarding Tour',
      duration: '每步切换 250ms',
      delay: '0ms',
      easing: 'ease-out',
      trigger: '点击漫游按钮 / 首次进入',
      transform: '聚光框移动到目标 + 提示卡淡入；步骤进度 1/4 → 4/4',
      reducedMotion: 'prefers-reduced-motion: reduce 时直接切换高亮位置，不做位移动画。',
      note: '可跳过、可上一步；高亮框与目标留出内边距；最后一步给「完成」；关闭后不阻塞页面。'
    },
    compareRows: [
      {
        label: '提示词',
        cell1: '给新用户做个引导',
        cell2: '做一个漫游式引导（Onboarding Tour）：4 步聚光高亮 + 步骤说明 + 跳过 / 上一步 / 下一步'
      },
      { label: 'AI 常见输出', cell1: '一页长文字说明或纯静态截图', cell2: '直接高亮真实界面元素，逐步讲解关键功能' },
      { label: '适用场景', cell1: '功能很多、用户找不到入口时', cell2: '新用户首次进入或上线新功能时' },
      { label: '关闭方式', cell1: '只能看完或直接关页面', cell2: '任意步骤可跳过导览，也可按 Esc 关闭' }
    ],
    checklist: {
      title: '漫游式引导 Onboarding Tour 验收清单',
      groups: [
        {
          title: '步骤与内容',
          items:
            '[ ] 4 步依次高亮正确目标，高亮框不遮挡目标\n[ ] 每步有步骤编号、标题与说明\n[ ] 有跳过导览 / 上一步 / 下一步，最后一步显示完成\n[ ] 可随时关闭，关闭后不阻塞页面'
        },
        {
          title: '无障碍与体验',
          items:
            '[ ] 支持 Esc 关闭与键盘方向键切换步骤\n[ ] 高亮框随窗口尺寸 / 滚动重新定位\n[ ] 完成后可记住已引导状态，避免反复打扰\n[ ] prefers-reduced-motion 时直接切换高亮位置'
        }
      ]
    },
    screenshot: {
      file: 'overlay-tour.jpg',
      uploadName: 'overlay-tour.jpg',
      name: '漫游式引导 · 步骤 1/4',
      detail: '聚光灯高亮右上角漫游按钮，旁边提示卡显示步骤 1/4、说明与跳过 / 上一步 / 下一步。'
    },
    links: baseLinks([
      {
        title: 'MDN · ARIA dialog role',
        url: 'https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Roles/dialog_role',
        description: '引导浮层的对话框语义与焦点管理',
        tag: '无障碍'
      }
    ])
  }
};

const PATTERN_KEYS = [
  'toast',
  'hover-card',
  'drawer',
  'popover-confirm',
  'tooltip',
  'alert-dialog',
  'modal',
  'onboarding-tour'
];

export { PATTERNS, PATTERN_KEYS, SOURCE_URL, VIDEO_NOTE };

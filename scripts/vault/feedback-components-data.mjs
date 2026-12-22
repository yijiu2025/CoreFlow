/**
 * 「通知 & 反馈组件」9 种 UI 组件的数据（拆成 9 个独立条目，放进同一个集合）
 *
 * 来源视频：抖音 @Clip设计夹《Vibe Coding专用术语 通知&反馈组件》（2026-12-01）
 *   https://www.douyin.com/jingxuan?modal_id=7714202506591805851
 * 9 种组件：吐司提示 Toast / 底部提示条 Snackbar / 通告栏 Notice Bar / 模态对话框 Modal Dialog /
 * 底部操作面板 Bottom Sheet / 行内错误提示 Inline Error / 文字提示 Tooltip / 新手引导 Coach Mark / 徽标 Badge。
 *
 * 视频逐条给出「这样告诉AI」提示词；prompt 按视频原文录入，enhancedPrompt 为补上无障碍后的增强版。
 *
 * @author yijiu2025
 * @since 2026-12-22
 */
const SOURCE_URL = 'https://www.douyin.com/jingxuan?modal_id=7714202506591805851';
const VIDEO_NOTE = '来源：抖音 @Clip设计夹 · 2026-12-01 · 视频 00:51';

function baseLinks(extra = []) {
  return [
    {
      title: '原视频：Vibe Coding专用术语 通知&反馈组件（@Clip设计夹）',
      url: SOURCE_URL,
      description: '2026-12-01 · 本条目来源视频',
      tag: '来源视频'
    },
    ...extra
  ];
}

const COMPONENTS = {
  toast: {
    key: 'toast',
    no: '01',
    slug: '吐司提示',
    en: 'Toast',
    title: '吐司提示（Toast）',
    accent: '#22c55e',
    summary:
      '屏幕底部短暂出现、自动消失的轻量提示：适合保存成功、已复制、操作失败等不需要用户决策的反馈；不打断当前操作，2 秒左右自动消失。',
    prompt: '点击 “操作按钮”，在屏幕的底部显示一条Toast，内容为 “xxxx”，持续2秒',
    enhancedPrompt:
      '做一个吐司提示（Toast）：点击操作按钮后，在屏幕底部浮出一条 Toast，内容为「已保存」，持续 2 秒后自动消失；不阻挡页面点击、不抢焦点；连续触发时替换旧提示并重置计时。要求：容器 role="status" aria-live="polite"；prefers-reduced-motion 时取消位移只保留透明度变化。',
    wrongQuote: '弹个提示告诉用户保存好了',
    wrongResult: 'AI 多半给你 window.alert 或居中确认框，必须点确定才能继续',
    wrongDetail: '轻量反馈不需要打断操作；Toast 出现在屏幕底部，2 秒自动消失，页面仍可点击。',
    motion: {
      name: '吐司提示 Toast',
      duration: '200ms / 2s / 180ms',
      delay: '0ms',
      easing: 'cubic-bezier(.16,1,.3,1)',
      trigger: '保存成功 / 已复制 / 操作失败等轻量操作完成',
      transform: '屏幕底部浮出：translateY(12px)→0 + opacity 0→1；停留 2s 后淡出',
      reducedMotion: 'prefers-reduced-motion: reduce 时取消位移，仅保留短暂透明度变化。',
      note: '不抢焦点、不阻塞页面；连续触发替换旧提示并重置计时；文案 1–2 行。'
    },
    compareRows: [
      { label: '提示词', cell1: '弹个提示告诉用户保存好了', cell2: '点击按钮，在屏幕底部显示 Toast「已保存」，持续 2 秒' },
      { label: 'AI 常见输出', cell1: 'window.alert / 居中确认框，必须点确定', cell2: '底部 Toast，2 秒后自动消失，页面仍可操作' },
      { label: '适用场景', cell1: '保存成功 / 已复制等日常反馈也弹窗', cell2: '保存成功、已复制、操作失败等无需用户决策的轻量反馈' },
      { label: '关闭方式', cell1: '必须点击「确定」', cell2: '自动消失；连续触发替换旧提示并重置计时' }
    ],
    checklist: {
      title: '吐司提示 Toast 验收清单',
      groups: [
        {
          title: '位置与节奏',
          items:
            '[ ] 出现在屏幕底部，不遮挡关键操作\n[ ] 进入约 200ms，停留约 2 秒后自动消失\n[ ] 连续触发替换旧提示并重置计时\n[ ] 文案短（1–2 行），明确结果'
        },
        {
          title: '交互与无障碍',
          items:
            '[ ] 不阻挡页面点击、不抢焦点\n[ ] 容器使用 role="status" 与 aria-live="polite"\n[ ] prefers-reduced-motion 时取消位移动画\n[ ] 多条提示排队或替换策略明确'
        }
      ]
    },
    screenshots: [
      { file: 'toast-demo.jpg', uploadName: 'feedback-toast-demo.jpg', name: '吐司提示 · 屏幕底部 2 秒后消失', detail: '点击保存后在屏幕底部浮出「已加入心愿单」，2 秒后自动消失。' },
      { file: 'toast-prompt.jpg', uploadName: 'feedback-toast-prompt.jpg', name: '这样告诉AI · Toast 参考提示词', detail: '视频原文提示词：点击操作按钮，在屏幕底部显示一条 Toast，持续 2 秒。' }
    ],
    links: baseLinks([
      { title: 'MDN · ARIA live regions', url: 'https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/ARIA_Live_Regions', description: 'role="status" / aria-live 让读屏用户感知 Toast', tag: '无障碍' }
    ])
  },
  snackbar: {
    key: 'snackbar',
    no: '02',
    slug: '底部提示条',
    en: 'Snackbar',
    title: '底部提示条（Snackbar）',
    accent: '#f59e0b',
    summary:
      '出现在屏幕底部、停留几秒后自动消失的轻量操作条：比 Toast 多一个可操作按钮（如「撤销」），适合删除后反悔、批量操作后的快捷操作。',
    prompt: '点击"xx"后，在屏幕底部浮出一条Snackbar，文字为"xx"，右侧跟一个"撤销"文字按钮',
    enhancedPrompt:
      '做一个底部提示条（Snackbar）：点击「删除行程」后，在屏幕底部浮出一条 Snackbar，文字为「已删除行程」，右侧跟一个「撤销」文字按钮；停留 4 秒后自动消失，点击撤销恢复内容。要求：role="status" aria-live="polite"；按钮可键盘聚焦；不遮挡底部导航；prefers-reduced-motion 时取消位移动画。',
    wrongQuote: '删完给个提示',
    wrongResult: 'AI 多半只弹一个静态 Toast，或者用 confirm 让用户提前确认',
    wrongDetail: 'Snackbar 在操作后出现并带「撤销」按钮，既轻量又给用户反悔机会。',
    motion: {
      name: '底部提示条 Snackbar',
      duration: '220ms / 4s / 180ms',
      delay: '0ms',
      easing: 'cubic-bezier(.16,1,.3,1)',
      trigger: '删除 / 批量操作完成后',
      transform: '屏幕底部滑入：translateY(100%)→0；4s 后自动淡出',
      reducedMotion: 'prefers-reduced-motion: reduce 时取消位移，仅保留透明度变化。',
      note: '右侧动作按钮用文字按钮（如「撤销」）；不要放超过 1 个动作；自动消失时间足够阅读。'
    },
    compareRows: [
      { label: '提示词', cell1: '删完给个提示', cell2: '点击删除后，底部浮出 Snackbar「已删除行程」，右侧带「撤销」文字按钮' },
      { label: 'AI 常见输出', cell1: '静态 Toast 或提前 confirm 确认', cell2: '底部 Snackbar + 撤销按钮，4 秒后自动消失' },
      { label: '适用场景', cell1: '删除后没有反悔入口', cell2: '删除 / 批量操作后的轻量操作条，支持撤销' },
      { label: '关闭方式', cell1: '只能等消失', cell2: '自动消失；可点「撤销」恢复，或手动关闭' }
    ],
    checklist: {
      title: '底部提示条 Snackbar 验收清单',
      groups: [
        {
          title: '展示与动作',
          items:
            '[ ] 出现在屏幕底部，不遮挡底部导航 / 输入框\n[ ] 左侧文字说明发生了什么，右侧最多 1 个文字按钮\n[ ] 停留约 4 秒后自动消失，点击「撤销」可恢复\n[ ] 连续操作时替换旧 Snackbar 并重置计时'
        },
        {
          title: '无障碍',
          items:
            '[ ] 容器使用 role="status" 与 aria-live="polite"\n[ ] 「撤销」按钮可 Tab 聚焦并用 Enter / Space 触发\n[ ] prefers-reduced-motion 时取消位移动画\n[ ] 读屏能读出提示文案与动作按钮'
        }
      ]
    },
    screenshots: [
      { file: 'snackbar-demo.jpg', uploadName: 'feedback-snackbar-demo.jpg', name: '底部提示条 · 已删除行程 + 撤销', detail: '删除行程后底部浮出 Snackbar，右侧带「撤销」文字按钮。' },
      { file: 'snackbar-prompt.jpg', uploadName: 'feedback-snackbar-prompt.jpg', name: '这样告诉AI · Snackbar 参考提示词', detail: '视频原文提示词：点击后底部浮出 Snackbar，右侧跟一个「撤销」文字按钮。' }
    ],
    links: baseLinks([
      { title: 'MDN · ARIA live regions', url: 'https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/ARIA_Live_Regions', description: '让读屏用户感知 Snackbar 提示与操作', tag: '无障碍' }
    ])
  },
  'notice-bar': {
    key: 'notice-bar',
    no: '03',
    slug: '通告栏',
    en: 'Notice Bar',
    title: '通告栏（Notice Bar）',
    accent: '#3b82f6',
    summary:
      '嵌在页面顶部或内容流里的一条常驻提示横条：左侧喇叭图标、提示文字，右侧「查看详情」链接与关闭图标；适合活动、优惠券到期、系统公告等需要持续可见但不打断操作的信息。',
    prompt: '在导航栏下方加一条NoticeBar，左侧喇叭图标，文字"xx"，右侧"查看详情"链接和关闭图标',
    enhancedPrompt:
      '在导航栏下方加一条通告栏（Notice Bar）：左侧喇叭图标，文字「优惠券将在 3 天后截止」，右侧「查看详情」链接与关闭图标；点击关闭后隐藏并记住状态。要求：容器使用 role="region" aria-label="公告"；关闭按钮有 aria-label；链接可键盘聚焦；不要用闪烁动画抢注意力。',
    wrongQuote: '页面顶部加个公告',
    wrongResult: 'AI 多半给你一个普通段落或弹窗，每次刷新都出现',
    wrongDetail: 'Notice Bar 是嵌在页面顶部 / 内容流的常驻横条，可关闭、可带详情链接，不遮挡操作。',
    motion: {
      name: '通告栏 Notice Bar',
      duration: '180ms',
      delay: '0ms',
      easing: 'ease-out',
      trigger: '页面进入 / 活动公告常驻展示',
      transform: '嵌入页面顶部或内容流；关闭时 opacity 1→0 + height 折叠',
      reducedMotion: 'prefers-reduced-motion: reduce 时直接显示 / 隐藏，不做折叠动画。',
      note: '左侧图标 + 单行文案 + 右侧操作；关闭状态可持久化；不要让横条闪烁或滚动过快。'
    },
    compareRows: [
      { label: '提示词', cell1: '页面顶部加个公告', cell2: '导航栏下方加一条 NoticeBar，左侧喇叭图标、文字、右侧「查看详情」与关闭' },
      { label: 'AI 常见输出', cell1: '普通段落或每次刷新都弹的弹窗', cell2: '顶部常驻横条，可关闭并记住状态' },
      { label: '适用场景', cell1: '重要公告被埋在页面底部', cell2: '活动、优惠券到期、系统公告等持续可见但不打断操作的信息' },
      { label: '关闭方式', cell1: '无法关闭或刷新又出现', cell2: '右侧关闭图标隐藏；可持久化关闭状态' }
    ],
    checklist: {
      title: '通告栏 Notice Bar 验收清单',
      groups: [
        {
          title: '位置与内容',
          items:
            '[ ] 嵌在导航栏下方或内容流顶部，不遮挡关键操作\n[ ] 左侧喇叭图标 + 单行文案 + 右侧操作\n[ ] 文案简洁，长文本可换行但不超过 2 行\n[ ] 关闭后隐藏并记住状态（按需）'
        },
        {
          title: '无障碍与体验',
          items:
            '[ ] 容器有明确 role / aria-label（如 role="region"）\n[ ] 关闭按钮有 aria-label，可键盘操作\n[ ] 「查看详情」链接可键盘聚焦\n[ ] 不使用闪烁 / 快速滚动动画，reduced-motion 下无动画'
        }
      ]
    },
    screenshots: [
      { file: 'notice-bar-demo.jpg', uploadName: 'feedback-notice-bar-demo.jpg', name: '通告栏 · 导航栏下方常驻提示', detail: '左侧喇叭图标，文字「优惠券将在 3 天后截止」，右侧「查看详情」与关闭图标。' },
      { file: 'notice-bar-prompt.jpg', uploadName: 'feedback-notice-bar-prompt.jpg', name: '这样告诉AI · Notice Bar 参考提示词', detail: '视频原文提示词：导航栏下方加 NoticeBar，左侧喇叭图标，右侧查看详情与关闭图标。' }
    ],
    links: baseLinks([
      { title: 'MDN · ARIA status role', url: 'https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Roles/status_role', description: '公告 / 状态提示语义参考', tag: '无障碍' }
    ])
  },
  'modal-dialog': {
    key: 'modal-dialog',
    no: '04',
    slug: '模态对话框',
    en: 'Modal Dialog',
    title: '模态对话框（Modal Dialog）',
    accent: '#8b5cf6',
    summary:
      '浮在页面中央、背景加遮罩的模态对话框：处理完之前无法回到原页面；适合支付确认、删除确认、重要表单等需要用户明确决策的场景。',
    prompt: '点击xx后弹出模态对话框，背景加遮罩；标题xx，正文为xx，底部放“取消”和“删除”按钮或点遮罩关闭',
    enhancedPrompt:
      '点击「支付」后弹出模态对话框，背景加遮罩；标题「要支付吗？」，正文「支付后取消将收取手续费」，底部放「取消」和「支付」按钮；点遮罩或按 Esc 关闭。要求：role="dialog" aria-modal="true"；打开时焦点移入对话框并限制在内部；关闭后焦点回到触发按钮；关闭按钮有 aria-label。',
    wrongQuote: '点按钮弹个确认框',
    wrongResult: 'AI 多半用 window.confirm，样式不可控且无法放标题 / 正文层级',
    wrongDetail: 'Modal Dialog 浮在页面中央 + 遮罩，标题 / 正文 / 底部按钮层级清晰；处理完之前无法回到原页面。',
    motion: {
      name: '模态对话框 Modal Dialog',
      duration: '200ms / 160ms',
      delay: '0ms',
      easing: 'cubic-bezier(.16,1,.3,1)',
      trigger: '点击支付 / 删除等高影响操作',
      transform: '遮罩 opacity 0→1；对话框 scale(0.96)→1 + opacity 0→1',
      reducedMotion: 'prefers-reduced-motion: reduce 时取消缩放，仅保留透明度变化。',
      note: '打开时焦点移入并限制在对话框内；Esc / 点遮罩关闭；关闭后焦点回到触发按钮；处理完之前不可操作背景。'
    },
    compareRows: [
      { label: '提示词', cell1: '点按钮弹个确认框', cell2: '点击后弹出 Modal：背景遮罩、标题、正文、取消 / 删除按钮，点遮罩关闭' },
      { label: 'AI 常见输出', cell1: 'window.confirm，无法自定义样式与层级', cell2: '居中 Modal + 遮罩，标题 / 正文 / 按钮完整' },
      { label: '适用场景', cell1: '支付、删除等重要决策也草率处理', cell2: '支付确认、删除确认、重要表单等需要明确决策的场景' },
      { label: '关闭方式', cell1: '只能点确定 / 取消', cell2: '取消 / 确认按钮、点遮罩、Esc 关闭；焦点受控' }
    ],
    checklist: {
      title: '模态对话框 Modal Dialog 验收清单',
      groups: [
        {
          title: '结构',
          items:
            '[ ] 浮在页面中央，背景有遮罩，处理完前无法回到原页面\n[ ] 有标题、正文与底部按钮（取消 / 确认）\n[ ] 点遮罩或按 Esc 可关闭\n[ ] 关闭后焦点回到触发按钮'
        },
        {
          title: '无障碍与降级',
          items:
            '[ ] 使用 role="dialog" aria-modal="true" 并关联标题\n[ ] 打开时焦点移入并限制在对话框内部\n[ ] 关闭按钮有 aria-label\n[ ] prefers-reduced-motion 时取消缩放动画'
        }
      ]
    },
    screenshots: [
      { file: 'modal-dialog-demo.jpg', uploadName: 'feedback-modal-dialog-demo.jpg', name: '模态对话框 · 要支付吗？', detail: '居中 Modal + 遮罩，标题「要支付吗？」，正文说明手续费，底部取消 / 支付。' },
      { file: 'modal-dialog-prompt.jpg', uploadName: 'feedback-modal-dialog-prompt.jpg', name: '这样告诉AI · Modal Dialog 参考提示词', detail: '视频原文提示词：点击后弹出模态对话框，背景加遮罩，底部取消 / 删除或点遮罩关闭。' }
    ],
    links: baseLinks([
      { title: 'MDN · <dialog> element', url: 'https://developer.mozilla.org/en-US/docs/Web/HTML/Element/dialog', description: '原生 dialog 元素与模态行为', tag: '文档' },
      { title: 'WAI-ARIA APG · Dialog (Modal) Pattern', url: 'https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/', description: '焦点管理、键盘与 aria-modal 规范', tag: '无障碍' }
    ])
  },
  'bottom-sheet': {
    key: 'bottom-sheet',
    no: '05',
    slug: '底部操作面板',
    en: 'Bottom Sheet',
    title: '底部操作面板（Bottom Sheet）',
    accent: '#06b6d4',
    summary:
      '从屏幕下方滑出的操作面板：顶部有拖动条，支持点击外部区域关闭；适合移动端选项菜单、分享 / 重命名 / 删除等操作列表。',
    prompt: '点击“选项”后，让底部操作面板从屏幕下方滑出。面板顶部加一个拖动条，并支持点击外部区域关闭',
    enhancedPrompt:
      '点击「选项」后，让底部操作面板（Bottom Sheet）从屏幕下方滑出；面板顶部加一个拖动条，并支持点击外部区域关闭。要求：role="dialog" aria-modal="true"；打开时焦点移入面板，Esc 关闭；遮罩不透明度 40%；prefers-reduced-motion 时取消滑入动画。',
    wrongQuote: '点选项弹个菜单',
    wrongResult: 'AI 多半给你一个居中下拉菜单或浏览器原生 select，不像移动端操作面板',
    wrongDetail: 'Bottom Sheet 从屏幕下方滑出，顶部带拖动条，支持点击外部关闭；菜单项更符合移动端手势习惯。',
    motion: {
      name: '底部操作面板 Bottom Sheet',
      duration: '260ms / 200ms',
      delay: '0ms',
      easing: 'cubic-bezier(.22,1,.36,1)',
      trigger: '点击「选项」/ 更多操作',
      transform: '面板 translateY(100%)→0；遮罩 opacity 0→1；关闭反向',
      reducedMotion: 'prefers-reduced-motion: reduce 时直接显示 / 隐藏，不做滑入动画。',
      note: '顶部拖动条提示可拖拽；点击遮罩 / Esc 关闭；菜单项至少 44px 触控高度；删除项用危险色。'
    },
    compareRows: [
      { label: '提示词', cell1: '点选项弹个菜单', cell2: '点击选项后底部面板从屏幕下方滑出，顶部拖动条，支持点击外部关闭' },
      { label: 'AI 常见输出', cell1: '居中下拉菜单 / 原生 select', cell2: '底部 Bottom Sheet + 拖动条 + 外部点击关闭' },
      { label: '适用场景', cell1: '移动端操作列表挤在页面中间', cell2: '移动端分享、重命名、删除等操作列表' },
      { label: '关闭方式', cell1: '点空白处不关，找不到关闭入口', cell2: '点击外部区域、Esc 或选择操作后关闭' }
    ],
    checklist: {
      title: '底部操作面板 Bottom Sheet 验收清单',
      groups: [
        {
          title: '交互',
          items:
            '[ ] 从屏幕下方滑出，顶部有拖动条\n[ ] 点击外部遮罩可关闭，Esc 可关闭\n[ ] 菜单项触控区域 ≥ 44px，删除项用危险色\n[ ] 打开时背景不可滚动 / 不可操作'
        },
        {
          title: '无障碍与降级',
          items:
            '[ ] role="dialog" aria-modal="true"，并有可读标题\n[ ] 打开时焦点移入面板，关闭后回到触发按钮\n[ ] prefers-reduced-motion 时取消滑入动画\n[ ] 不依赖拖拽才能关闭（保留点击外部关闭）'
        }
      ]
    },
    screenshots: [
      { file: 'bottom-sheet-demo.jpg', uploadName: 'feedback-bottom-sheet-demo.jpg', name: '底部操作面板 · 分享 / 重命名 / 删除', detail: '点击选项后底部面板滑出，顶部拖动条，菜单项分享 / 重命名 / 删除。' },
      { file: 'bottom-sheet-prompt.jpg', uploadName: 'feedback-bottom-sheet-prompt.jpg', name: '这样告诉AI · Bottom Sheet 参考提示词', detail: '视频原文提示词：点击选项后底部面板从屏幕下方滑出，顶部加拖动条，支持点击外部关闭。' }
    ],
    links: baseLinks([
      { title: 'WAI-ARIA APG · Dialog (Modal) Pattern', url: 'https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/', description: 'Bottom Sheet 作为模态对话框的焦点与键盘规范', tag: '无障碍' }
    ])
  },
  'inline-error': {
    key: 'inline-error',
    no: '06',
    slug: '行内错误提示',
    en: 'Inline Error',
    title: '行内错误提示（Inline Error）',
    accent: '#ef4444',
    summary:
      '紧贴出错字段下方的一行说明文字：提交表单时给错误输入框加红色描边，下方紧跟一行红字；不弹窗、不加遮罩，其余字段保持原样，让用户直接知道哪里错了。',
    prompt: '提交表单时，给xx输入框加红色描边，下方紧跟一行红字xxx；不弹窗不加遮罩，其余字段保持原样',
    enhancedPrompt:
      '提交表单时，校验电子邮箱输入框；格式错误时给该输入框加红色描边，下方紧跟一行红字「请检查邮箱格式」；不弹窗、不加遮罩，其余字段保持原样。要求：输入框 aria-invalid="true" 并用 aria-describedby 关联错误文案；错误文案 role="alert" 或 aria-live="assertive"；修正后即时清除错误状态。',
    wrongQuote: '表单填错了给个提示',
    wrongResult: 'AI 多半给你一个 alert 弹窗或顶部 Toast，用户不知道是哪个字段错了',
    wrongDetail: 'Inline Error 紧贴出错字段，红框 + 红字直接指出问题，不打断其他字段填写。',
    motion: {
      name: '行内错误提示 Inline Error',
      duration: '120ms',
      delay: '0ms',
      easing: 'ease-out',
      trigger: '提交表单校验失败 / 失焦校验',
      transform: '输入框边框变红，错误文案淡入（opacity 0→1）',
      reducedMotion: 'prefers-reduced-motion: reduce 时直接显示错误，不做淡入。',
      note: '不弹窗不加遮罩；错误文案紧贴字段下方；只标出错字段，其余字段保持原样；修正后清除错误。'
    },
    compareRows: [
      { label: '提示词', cell1: '表单填错了给个提示', cell2: '提交时给错误输入框加红色描边，下方紧跟一行红字；不弹窗不加遮罩' },
      { label: 'AI 常见输出', cell1: 'alert / 顶部 Toast，不知道哪个字段错', cell2: '字段红框 + 下方红字说明，其余字段保持原样' },
      { label: '适用场景', cell1: '表单校验失败用弹窗打断填写', cell2: '表单字段校验、格式错误等就地提示' },
      { label: '关闭方式', cell1: '手动关掉弹窗后才能继续', cell2: '修正字段后自动清除错误状态' }
    ],
    checklist: {
      title: '行内错误提示 Inline Error 验收清单',
      groups: [
        {
          title: '提示与布局',
          items:
            '[ ] 错误字段加红色描边，下方紧跟一行红字\n[ ] 不弹窗、不加遮罩，其余字段保持原样\n[ ] 错误文案说明具体原因（如「请检查邮箱格式」）\n[ ] 修正输入后错误状态即时清除'
        },
        {
          title: '无障碍',
          items:
            '[ ] 输入框设置 aria-invalid="true" 与 aria-describedby\n[ ] 错误文案使用 role="alert" 或 aria-live="assertive"\n[ ] 颜色不是唯一提示（同时有文字说明）\n[ ] 键盘提交后焦点定位到第一个错误字段'
        }
      ]
    },
    screenshots: [
      { file: 'inline-error-demo.jpg', uploadName: 'feedback-inline-error-demo.jpg', name: '行内错误提示 · 邮箱输入框红框 + 红字', detail: '输入框红色描边，下方紧跟红字「请检查邮箱格式」，不弹窗不加遮罩。' },
      { file: 'inline-error-prompt.jpg', uploadName: 'feedback-inline-error-prompt.jpg', name: '这样告诉AI · Inline Error 参考提示词', detail: '视频原文提示词：提交表单时给 xx 输入框加红色描边，下方紧跟一行红字；不弹窗不加遮罩。' }
    ],
    links: baseLinks([
      { title: 'MDN · aria-invalid', url: 'https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Attributes/aria-invalid', description: '标记无效输入框并与错误说明关联', tag: '无障碍' }
    ])
  },
  tooltip: {
    key: 'tooltip',
    no: '07',
    slug: '文字提示',
    en: 'Tooltip',
    title: '文字提示（Tooltip）',
    accent: '#14b8a6',
    summary:
      '悬停在图标或控件旁浮出的小气泡：悬停约 300ms 后出现，鼠标移开即消失；移动端改为点击触发。适合解释陌生图标、字段含义或计算口径。',
    prompt: '给xx图标按钮加Tooltip，悬停300ms后浮出小气泡文字xx，鼠标移开即消失，移动端改为点击触发',
    enhancedPrompt:
      '给信息图标按钮加 Tooltip，悬停 300ms 后浮出小气泡文字「按最近 3 个月支出计算」，鼠标移开即消失；移动端改为点击触发，点击外部关闭。要求：触发器可键盘聚焦，aria-describedby 关联气泡；气泡 role="tooltip"；按 Esc 关闭；气泡不遮挡主体且可被读屏读出。',
    wrongQuote: '图标旁边加个说明',
    wrongResult: 'AI 多半用 title 属性或常驻一行小字，触屏不可见且样式不可控',
    wrongDetail: 'Tooltip 悬停 300ms 后浮出小气泡，移开消失；移动端点击触发；既能解释含义又不占版面。',
    motion: {
      name: '文字提示 Tooltip',
      duration: '160ms · 延迟 300ms',
      delay: '300ms',
      easing: 'ease-out',
      trigger: '鼠标悬停 / 键盘聚焦 / 移动端点击',
      transform: '气泡 opacity 0→1 + translateY(4px)→0',
      reducedMotion: 'prefers-reduced-motion: reduce 时取消位移，仅保留透明度切换。',
      note: '悬停 300ms 后再出现，避免扫过时乱闪；鼠标移开即消失；移动端点击触发；不要放可交互内容。'
    },
    compareRows: [
      { label: '提示词', cell1: '图标旁边加个说明', cell2: '给图标按钮加 Tooltip，悬停 300ms 浮出小气泡，移开消失，移动端点击触发' },
      { label: 'AI 常见输出', cell1: 'title 属性或常驻文字，触屏不可用', cell2: '悬停 / 聚焦 / 点击触发的小气泡' },
      { label: '适用场景', cell1: '解释文字挤占页面空间', cell2: '陌生图标、字段含义、计算口径等一句话解释' },
      { label: '关闭方式', cell1: '鼠标移走才消失，移动端无反馈', cell2: '鼠标移开 / 失焦 / 点击外部 / Esc 关闭' }
    ],
    checklist: {
      title: '文字提示 Tooltip 验收清单',
      groups: [
        {
          title: '触发与位置',
          items:
            '[ ] 悬停约 300ms 后浮出，避免扫过乱闪\n[ ] 鼠标移开即消失；移动端点击触发，点击外部关闭\n[ ] 气泡出现在触发元素旁，不遮挡主体\n[ ] 文案一句话，不放按钮或链接'
        },
        {
          title: '无障碍',
          items:
            '[ ] 触发器可键盘聚焦，并用 aria-describedby 关联气泡\n[ ] 气泡使用 role="tooltip"\n[ ] Esc 可关闭，读屏能读出提示文字\n[ ] prefers-reduced-motion 时取消位移动画'
        }
      ]
    },
    screenshots: [
      { file: 'tooltip-demo.jpg', uploadName: 'feedback-tooltip-demo.jpg', name: '文字提示 · 悬停浮出计算口径气泡', detail: '悬停信息图标后浮出「按最近 3 个月支出计算」，鼠标移开即消失。' },
      { file: 'tooltip-prompt.jpg', uploadName: 'feedback-tooltip-prompt.jpg', name: '这样告诉AI · Tooltip 参考提示词', detail: '视频原文提示词：图标按钮加 Tooltip，悬停 300ms 浮出气泡，移开消失，移动端点击触发。' }
    ],
    links: baseLinks([
      { title: 'WAI-ARIA APG · Tooltip Pattern', url: 'https://www.w3.org/WAI/ARIA/apg/patterns/tooltip/', description: 'Tooltip 的键盘、焦点与 aria-describedby 规范', tag: '无障碍' }
    ])
  },
  'coach-mark': {
    key: 'coach-mark',
    no: '08',
    slug: '新手引导',
    en: 'Coach Mark',
    title: '新手引导（Coach Mark）',
    accent: '#f97316',
    summary:
      '首次进入页面时说明用法的引导层：半透明遮罩覆盖全页，把需要介绍的按钮挖空高亮，搭配气泡说明；点「跳过 / 知道了」后关闭，不再出现。',
    prompt: '首次进入项目页时半透明遮罩覆盖全页，把+按钮挖空高亮，搭配气泡xx；点跳过后关闭不再出现',
    enhancedPrompt:
      '首次进入项目页时，用半透明遮罩覆盖全页，把 + 按钮挖空高亮，搭配气泡「在这里连接账户」与「知道了」按钮；点跳过或知道了后关闭，不再出现（可用 localStorage 记录）。要求：高亮元素带 aria-describedby；气泡可键盘操作；Esc 可关闭；prefers-reduced-motion 时取消动画。',
    wrongQuote: '第一次进来给个新手提示',
    wrongResult: 'AI 多半给你一个居中欢迎弹窗，用户不知道要操作哪里',
    wrongDetail: 'Coach Mark 用遮罩把目标按钮挖空高亮 + 气泡说明，直接指向要操作的位置。',
    motion: {
      name: '新手引导 Coach Mark',
      duration: '240ms',
      delay: '0ms',
      easing: 'cubic-bezier(.16,1,.3,1)',
      trigger: '首次进入页面 / 新功能上线首次曝光',
      transform: '遮罩 opacity 0→1；气泡 scale(0.96)→1 + opacity 0→1',
      reducedMotion: 'prefers-reduced-motion: reduce 时取消缩放，仅保留透明度变化。',
      note: '只高亮一个目标；提供跳过；关闭后不再出现；不要把关键操作只放在引导里。'
    },
    compareRows: [
      { label: '提示词', cell1: '第一次进来给个新手提示', cell2: '首次进入时遮罩覆盖全页，把 + 按钮挖空高亮，搭配气泡与跳过' },
      { label: 'AI 常见输出', cell1: '居中欢迎弹窗，和目标按钮没关系', cell2: '遮罩 + 目标挖空高亮 + 气泡指向' },
      { label: '适用场景', cell1: '新功能找不到入口', cell2: '首次进入页面介绍关键按钮 / 新功能入口' },
      { label: '关闭方式', cell1: '点完关闭后下次还出现', cell2: '点跳过 / 知道了关闭，记住状态不再出现' }
    ],
    checklist: {
      title: '新手引导 Coach Mark 验收清单',
      groups: [
        {
          title: '引导与关闭',
          items:
            '[ ] 首次进入时半透明遮罩覆盖全页，目标按钮挖空高亮\n[ ] 气泡文案说明该按钮做什么，提供「跳过 / 知道了」\n[ ] 点击后关闭并记住状态，不再重复出现\n[ ] 一次只高亮一个目标，不遮挡目标本身'
        },
        {
          title: '无障碍',
          items:
            '[ ] 高亮目标可聚焦，并用 aria-describedby 关联气泡\n[ ] 气泡可键盘操作，Esc 可关闭\n[ ] 关闭后焦点回到页面合理位置\n[ ] prefers-reduced-motion 时取消缩放动画'
        }
      ]
    },
    screenshots: [
      { file: 'coach-mark-demo.jpg', uploadName: 'feedback-coach-mark-demo.jpg', name: '新手引导 · 遮罩挖空高亮 + 按钮', detail: '半透明遮罩覆盖全页，把 + 按钮挖空高亮，气泡提示「在这里连接账户」。' },
      { file: 'coach-mark-prompt.jpg', uploadName: 'feedback-coach-mark-prompt.jpg', name: '这样告诉AI · Coach Mark 参考提示词', detail: '视频原文提示词：首次进入项目页时遮罩覆盖全页，把 + 按钮挖空高亮，搭配气泡；点跳过后关闭。' }
    ],
    links: baseLinks([
      { title: 'WAI-ARIA APG · Dialog (Modal) Pattern', url: 'https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/', description: '引导层的焦点管理与键盘关闭参考', tag: '无障碍' }
    ])
  },
  badge: {
    key: 'badge',
    no: '09',
    slug: '徽标',
    en: 'Badge',
    title: '徽标（Badge）',
    accent: '#e11d48',
    summary:
      '贴在图标或文字右上角的小红点或小数字：有未读时显示红色圆形数字，超过 99 显示「99+」，为 0 时隐藏；适合消息 / 通知 / 购物车数量提醒。',
    prompt: '在xx图标右上角加一个Badge，有未读时显示红色圆形数字，超过99显示“99+”、为0时隐藏',
    enhancedPrompt:
      '在通知图标右上角加一个 Badge：有未读时显示红色圆形数字，超过 99 显示「99+」，为 0 时隐藏。要求：图标按钮 aria-label 包含未读数（如「通知，3 条未读」）；Badge 不抢焦点，仅作视觉提示；数量更新时通过 aria-live="polite" 播报；颜色对比度足够。',
    wrongQuote: '图标右上角加个红点',
    wrongResult: 'AI 多半给你一个常驻红点，0 条也显示、99 条也不截断',
    wrongDetail: 'Badge 有未读时显示红色圆形数字，超过 99 显示 99+，为 0 时隐藏；数量一目了然。',
    motion: {
      name: '徽标 Badge',
      duration: '140ms',
      delay: '0ms',
      easing: 'ease-out',
      trigger: '未读数量从 0→1 或数字变化时',
      transform: 'Badge scale(0.8)→1 + opacity 0→1；0 时隐藏',
      reducedMotion: 'prefers-reduced-motion: reduce 时直接显示 / 隐藏。',
      note: '超过 99 显示 99+；为 0 时隐藏；右上角定位不遮图标主体；不要把未读数只放在颜色里。'
    },
    compareRows: [
      { label: '提示词', cell1: '图标右上角加个红点', cell2: '图标右上角加 Badge，有未读显示红色圆形数字，超过 99 显示 99+，为 0 隐藏' },
      { label: 'AI 常见输出', cell1: '常驻红点，0 也显示、99 不截断', cell2: '数字 Badge，0 隐藏、>99 显示 99+' },
      { label: '适用场景', cell1: '用户不知道有多少未读', cell2: '消息 / 通知 / 购物车等未读数量提醒' },
      { label: '关闭方式', cell1: '无法清除或状态不同步', cell2: '未读清零后自动隐藏' }
    ],
    checklist: {
      title: '徽标 Badge 验收清单',
      groups: [
        {
          title: '显示规则',
          items:
            '[ ] 贴在图标或文字右上角，不遮住主体\n[ ] 未读 > 0 显示红色圆形数字，超过 99 显示「99+」\n[ ] 未读为 0 时隐藏\n[ ] 数量变化时即时更新'
        },
        {
          title: '无障碍',
          items:
            '[ ] 图标按钮 aria-label 包含未读数量\n[ ] Badge 不抢焦点，仅作视觉提示\n[ ] 数字变化可用 aria-live 播报\n[ ] 红底白字对比度足够'
        }
      ]
    },
    screenshots: [
      { file: 'badge-demo.jpg', uploadName: 'feedback-badge-demo.jpg', name: '徽标 · 图标右上角红色数字', detail: '通知图标右上角显示红色圆形数字，超过 99 显示 99+，为 0 时隐藏。' },
      { file: 'badge-prompt.jpg', uploadName: 'feedback-badge-prompt.jpg', name: '这样告诉AI · Badge 参考提示词', detail: '视频原文提示词：图标右上角加 Badge，有未读显示红色圆形数字，超过 99 显示 99+，为 0 隐藏。' }
    ],
    links: baseLinks([
      { title: 'MDN · ARIA status role', url: 'https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Roles/status_role', description: '未读数变化播报参考', tag: '无障碍' }
    ])
  }
};

const COMPONENT_KEYS = Object.keys(COMPONENTS);

export { SOURCE_URL, VIDEO_NOTE, COMPONENTS, COMPONENT_KEYS, baseLinks };

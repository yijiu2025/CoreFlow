/**
 * 「鼠标交互 26 个网页动效名字」的截图资源、动效词典数据、HTML 交互预览与封面
 *
 * 截图位于 `scripts/vault/assets/motion-atlas/motion-26-*.jpg`（视频关键帧）。
 * `GLOSSARY_ITEMS` 被 seed-motion-mouse-26.mjs 用作 motion-glossary 数据源；
 * `buildHtmlDemo()` 生成可交互的 Cobalt 75 风格演示页（26 个效果都能在页面里体验）+ 速查列表。
 *
 * 来源视频：https://www.douyin.com/jingxuan?modal_id=7709126118539873587
 *
 * @author yijiu2025
 * @since 2026-12-21
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ASSET_DIR = fileURLToPath(new URL('./assets/motion-atlas/', import.meta.url));

/** 截图清单（顺序即展示顺序） */
const SCREENSHOTS = [
  {
    file: 'motion-26-overview.jpg',
    uploadName: 'motion-26-overview.jpg',
    name: '26 个名字总览',
    detail: '按 7 组拆开：鼠标一碰 / 指针 / 卖点卡片 / 挑版本 / 看详情 / 加购物袋 / 页尾和结账。'
  },
  {
    file: 'motion-26-hover.jpg',
    uploadName: 'motion-26-hover-dropdown.jpg',
    name: '鼠标一碰：下拉菜单与指针',
    detail: '导航悬停下划线、下拉菜单依次展开；指针响应背景的圆点被推开变蓝再弹回。'
  },
  {
    file: 'motion-26-card.jpg',
    uploadName: 'motion-26-tilt-card.jpg',
    name: '卖点卡片：倾斜与悬停显现',
    detail: '鼠标移到卡片角落，对应角下沉，表面反光跟着鼠标走；悬停底色从鼠标进入的边铺开。'
  },
  {
    file: 'motion-26-spotlight.jpg',
    uploadName: 'motion-26-spotlight-shared.jpg',
    name: '挑版本：聚光灯与共享元素转场',
    detail: '光标聚光灯在卡面亮起柔光与点阵；点击卡片，整张铺满屏幕变成详情页，图和标题从卡片飞入。'
  },
  {
    file: 'motion-26-cart.jpg',
    uploadName: 'motion-26-cart-drawer.jpg',
    name: '加购物袋：抽屉与结账',
    detail: '点击涟漪、成功反馈、数字滚动、轻提示与抽屉：加入购物袋后右侧滑出购物袋面板。'
  }
];

/** 动效词典 26 项（顺序与视频总览一致） */
const GLOSSARY_ITEMS = [
  {
    group: '01 鼠标一碰',
    name: '悬停',
    en: 'Hover effect',
    desc: '鼠标移到导航或链接上，下面的下划线从左边长出来，移开时往右边收走；按钮同时给出色彩或位移反馈。',
    say: '给导航链接加悬停效果：下划线用 ::after 从左侧展开（scaleX 0→1，origin 切换），移开时从右侧收走，过渡 200ms ease-out。',
    params: '150–250ms · ease-out',
    keywords: ':hover / ::after / transform: scaleX'
  },
  {
    group: '01 鼠标一碰',
    name: '下拉菜单',
    en: 'Dropdown menu',
    desc: '鼠标停在导航项上，下面展开一个面板，里面的选项一个接一个出现；通常配键盘可访问与点击外部关闭。',
    say: '导航加下拉菜单：悬停或聚焦时面板展开，高度 / clip-path 过渡 250ms，子项按 40ms 交错出现，支持 Esc 关闭与 aria-expanded。',
    params: '200–300ms · 子项交错 40ms',
    keywords: 'dropdown / :focus-within / aria-expanded'
  },
  {
    group: '01 鼠标一碰',
    name: '磁吸按钮',
    en: 'Magnetic button',
    desc: '鼠标还没碰到按钮，按钮就朝鼠标方向微微吸过去，离开后回弹复位；让 CTA 更想被点。',
    say: '立即选购按钮做磁吸：监听 pointermove，按鼠标与按钮中心的距离把按钮位移到 20–30% 的方向偏移（最多 10px），离开后弹性复位。',
    params: '最大偏移 8–14px · 弹性复位',
    keywords: 'pointermove / translate3d / lerp'
  },
  {
    group: '01 鼠标一碰',
    name: '跟随鼠标转动',
    en: 'Pointer tilt / follow',
    desc: '产品图或主视觉跟随鼠标位置轻微旋转、倾斜，像被鼠标牵着转动；离开后回正。',
    say: '产品图跟随鼠标转动：根据指针在容器内的相对位置计算 rotateX / rotateY（±8°），外层加 perspective 与缓动过渡，离开后复位。',
    params: '±6–10° · perspective 800–1200px',
    keywords: 'perspective / rotateX / rotateY / pointermove'
  },
  {
    group: '02 指针',
    name: '自定义光标',
    en: 'Custom cursor',
    desc: '鼠标变成一个小点加一个慢半拍跟过来的圆圈；移到按钮上圆圈变大，移到卡片上变成带「了解」的实心圆。',
    say: '做一个自定义光标：小圆点即时跟随，外圈用缓动慢半拍跟上；悬停按钮时放大，悬停卡片时变成带「了解」文字的实心圆，触屏设备禁用。',
    params: '跟随 lerp 0.15–0.25 · 外圈 300ms',
    keywords: 'cursor: none / pointermove / mix-blend-mode / lerp'
  },
  {
    group: '02 指针',
    name: '指针响应背景',
    en: 'Pointer-responsive background',
    desc: '鼠标划过背景，附近的小圆点被推开变成蓝色，离开后再弹回原位，像网格在回应指针。',
    say: '区块背景加指针响应：生成一组网格圆点，pointermove 时靠近指针的圆点按距离向外位移并变蓝，离开后弹性回到原位。',
    params: '影响半径 80–140px · 弹性回位',
    keywords: 'pointermove / distance / transform / cubic-bezier'
  },
  {
    group: '02 指针',
    name: '光标拖尾',
    en: 'Cursor trail',
    desc: '鼠标移动时留下渐隐的小点或残影轨迹，随指针速度散开并淡出。',
    say: '给舞台加轻量光标拖尾：pointermove 时生成小圆点，300–600ms 内缩小淡出，限制生成频率与数量，避免影响性能。',
    params: '残影 300–600ms · 池化对象',
    keywords: 'trail / pointermove / requestAnimationFrame / opacity'
  },
  {
    group: '03 卖点卡片',
    name: '倾斜卡片',
    en: '3D tilt card',
    desc: '鼠标放到卡片某个角，那个角就往下沉，表面还有一道反光跟着鼠标走；离开后回正。',
    say: '卖点卡片做 3D 倾斜：按指针位置设置 rotateX / rotateY（±8°），叠一层跟随鼠标的高光渐变，离开时平滑回正。',
    params: '±8° · perspective 900px · 高光 120ms',
    keywords: 'rotateX / rotateY / radial-gradient highlight'
  },
  {
    group: '03 卖点卡片',
    name: '悬停显现',
    en: 'Hover reveal',
    desc: '鼠标放上去，卡片底色从鼠标进入的那一边铺开，文字变白，右上角还冒出来原本隐藏的描述或标签。',
    say: '卡片悬停显现：用 ::before 从鼠标进入的一侧展开背景色（记录进入坐标设 transform-origin），文字变白，隐藏信息在右上角淡入。',
    params: '300–450ms · clip-path / scaleX',
    keywords: '--ox / ::before / clip-path / hover'
  },
  {
    group: '03 卖点卡片',
    name: '提示气泡',
    en: 'Tooltip',
    desc: '鼠标停在某个术语上，上方弹出一个带小三角的说明框，告诉你这个词是什么意思。',
    say: '给术语加提示气泡：hover / focus 显示带小箭头的说明框，支持键盘聚焦与 aria-describedby，200ms 淡入并延迟 150ms 出现。',
    params: '150–250ms · delay 200ms',
    keywords: 'tooltip / aria-describedby / popover / triangle'
  },
  {
    group: '04 挑版本',
    name: '光标聚光灯',
    en: 'Cursor spotlight',
    desc: '鼠标在卡片上移动，卡面跟着亮起一圈柔光，光圈里浮出一层点阵，靠近鼠标的那段边框也变亮。',
    say: '卡片加光标聚光灯：用 CSS 变量记录鼠标坐标，radial-gradient 光斑跟随，mask 点阵只在光圈里可见，边框用渐变高亮靠近鼠标的一段。',
    params: '光斑半径 160–240px · 跟随 pointermove',
    keywords: 'radial-gradient / mask / --mx --my / conic-gradient'
  },
  {
    group: '04 挑版本',
    name: '共享元素转场',
    en: 'Shared element transition',
    desc: '点一下卡片，整张铺满屏幕变成详情页，键盘图和名字从卡片里一路飞过来再放大到位；关掉时飞回去。',
    say: '点击卡片进入详情页用共享元素转场：用 View Transitions API（或 FLIP）让卡片图片与标题平滑飞到详情页对应位置，关闭时飞回；不支持时用淡入缩放兜底。',
    params: '350–500ms · view-transition-name / FLIP',
    keywords: 'View Transitions / view-transition-name / FLIP'
  },
  {
    group: '05 看详情',
    name: '轮播',
    en: 'Carousel',
    desc: '商品图可以左右翻，点箭头或拖动下面的小圆点切换，当前圆点跟着高亮。',
    say: '详情页图片做轮播：左右箭头 + 下方圆点切换，支持鼠标拖拽与触摸滑动，滚动吸附停到整张，当前圆点高亮跟随。',
    params: '300–450ms · scroll-snap + 拖拽',
    keywords: 'carousel / scroll-snap / drag / transform'
  },
  {
    group: '05 看详情',
    name: '标签切换',
    en: 'Tabs',
    desc: '参数分成规格、手感、包装清单三个标签，点哪个下面这条线就滑到哪个下面，内容也跟着滑过来。',
    say: '参数区做标签切换：下划线用独立元素平移 / 缩放跟随当前标签，内容用短位移淡入切换，支持键盘左右键与 aria-selected。',
    params: '250–350ms ease-out',
    keywords: 'tabs / aria-selected / transform / sliding indicator'
  },
  {
    group: '05 看详情',
    name: '图标形变',
    en: 'Icon morph',
    desc: '空心的爱心缩下去，再弹出一个实心的，周围还蹦出一圈小点；图标状态之间形变而不是硬切。',
    say: '点赞图标做形变：空心爱心缩小，实心爱心弹入，周围粒子扩散一圈；用 SVG 两层叠加或 View Transitions 做位移动画。',
    params: '250–400ms · 弹性 1.2',
    keywords: 'SVG morph / scale keyframes / particles'
  },
  {
    group: '06 加购物袋',
    name: '点击涟漪',
    en: 'Click ripple',
    desc: '点下去按钮先被压一下，从点击位置扩散出一圈波纹，再快速淡出。',
    say: '按钮加点击涟漪：pointerdown 记录点击坐标，生成一个从该点扩散并淡出的圆环，按钮同时 scale(.96) 再回弹。',
    params: '450–600ms · 扩散到覆盖按钮',
    keywords: 'ripple / pointerdown / scale / keyframes'
  },
  {
    group: '06 加购物袋',
    name: '成功反馈',
    en: 'Success feedback',
    desc: '按钮转一圈，然后变成一个对勾，明确告诉用户操作成功了。',
    say: '提交按钮加成功反馈：点击后短暂进入加载态，再切换成对勾并轻弹，同时用 aria-live 通知成功结果。',
    params: '600–900ms · 状态切换',
    keywords: 'loading → success / SVG check / aria-live'
  },
  {
    group: '06 加购物袋',
    name: '数字滚动',
    en: 'Number roll',
    desc: '购物袋数量从 0 滚到 1，像老式计数器一样一位一位滚过去，比数字直接跳变更有反馈。',
    say: '购物袋数字做滚动：数字从当前值滚到目标值，一位一位滚动 400ms，用 tabular-nums 固定宽度，减少动态效果时直接显示最终数字。',
    params: '350–500ms · 逐位滚轮',
    keywords: 'number roll / translateY / tabular-nums / rAF'
  },
  {
    group: '06 加购物袋',
    name: '轻提示',
    en: 'Toast',
    desc: '旁边划出一条小提示「已加入购物袋」，底下一条细线在走，走完它自己就收走了。',
    say: '加购成功弹一个轻提示：右侧滑入，底部细线走 2.5 秒倒计时后自动收起，aria-live="polite"，不阻断用户操作。',
    params: '进入 250ms · 停留 2.5s · 退出 200ms',
    keywords: 'toast / aria-live / progress line / setTimeout'
  },
  {
    group: '06 加购物袋',
    name: '抽屉',
    en: 'Drawer',
    desc: '点击购物袋，从屏幕侧边滑出一个面板，背景出现遮罩，里面是已加入的商品与结账按钮。',
    say: '购物袋用侧边抽屉：点击从右侧滑入 360px 面板，背景遮罩淡入，打开时焦点移入、Esc 或点遮罩关闭。',
    params: '300–400ms ease-out · 遮罩淡入',
    keywords: 'drawer / dialog / focus trap / translateX'
  },
  {
    group: '06 加购物袋',
    name: '布局过渡',
    en: 'Layout transition',
    desc: '卡片从网格变成列表时，不从旧位置瞬间跳到新位置，而是平滑挪过去。',
    say: '列表 / 网格切换用布局过渡：用 FLIP 或 View Transitions 记录旧位置与新位置，让元素从旧布局平滑移动到新布局，不瞬间跳动。',
    params: '300–450ms ease-out',
    keywords: 'FLIP / View Transitions / transform / layout animation'
  },
  {
    group: '07 页尾和结账',
    name: '折叠展开',
    en: 'Accordion',
    desc: '点击常见问题的一行，答案区域平滑展开或收起，右侧箭头跟着旋转。',
    say: 'FAQ 用折叠展开：点击标题行展开答案，高度从 0 过渡到 auto（grid-template-rows 0fr→1fr 或测量高度），箭头旋转，aria-expanded 同步。',
    params: '250–350ms ease-out · 单开 / 多开',
    keywords: 'accordion / grid-template-rows / aria-expanded'
  },
  {
    group: '07 页尾和结账',
    name: '骨架屏',
    en: 'Skeleton',
    desc: '内容未加载时显示灰色占位和扫光，加载完成后替换成真实内容。',
    say: '页面加载时显示骨架屏：按真实内容布局画灰色占位并加扫光，加载完成后淡出替换为真实内容，避免布局跳动。',
    params: '1.2–1.6s shimmer · 替换 200ms',
    keywords: 'skeleton / shimmer / placeholder / loading'
  },
  {
    group: '07 页尾和结账',
    name: '弹窗',
    en: 'Modal / Dialog',
    desc: '点击打开一个带遮罩的对话框，背景压暗，内容从 0.96 缩放到 1；按 Esc 或点遮罩关闭。',
    say: '打开规格对比用弹窗：使用原生 <dialog>（showModal）获得焦点管理与 Esc 关闭，背景遮罩淡入，内容从 scale(.96) 淡入到 1。',
    params: '200–300ms · scale .96→1',
    keywords: '<dialog> / showModal / ::backdrop / focus'
  },
  {
    group: '07 页尾和结账',
    name: '错误反馈',
    en: 'Error feedback',
    desc: '输入格式不对时输入框变红并左右轻抖，同时提示明确的修正方法。',
    say: '结账表单校验失败时给错误反馈：输入框红色描边 + 左右轻抖 0.4s，提示文案说明怎么修，aria-invalid 与 aria-describedby 同步。',
    params: '300–450ms · shake ±4px',
    keywords: 'aria-invalid / shake keyframes / validation'
  },
  {
    group: '07 页尾和结账',
    name: '页面转场',
    en: 'Page transition',
    desc: '从首页切到另一个页面时，旧内容淡出或滑走，新内容进入并接上位置，而不是硬刷新。',
    say: '路由切换加页面转场：用 View Transitions API 让旧页面淡出、新页面滑入或共享元素飞入，时长 350ms ease-out，reduced-motion 时直接切换。',
    params: '300–500ms ease-out',
    keywords: 'View Transitions / opacity / translateY / router'
  }
];

function readShot(shot) {
  return fs.readFileSync(path.join(ASSET_DIR, shot.file));
}

const SHOTS = SCREENSHOTS.map(shot => ({ ...shot, buffer: readShot(shot) }));

/**
 * 构建自包含 HTML 交互预览
 * @returns {string} HTML 文本
 */
function buildHtmlDemo() {
  const items = GLOSSARY_ITEMS;
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>26 个鼠标交互动效名字 · 动效图鉴</title>
<style>
  *{box-sizing:border-box}
  html,body{margin:0;background:#101010;color:#f2f0ea;font-family:"PingFang SC","Microsoft YaHei",system-ui,sans-serif}
  body{padding:14px;line-height:1.5}
  .app{max-width:1100px;margin:0 auto;display:flex;flex-direction:column;gap:12px}
  header.top{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:10px;padding:14px 16px;border:1px solid #2a2a28;border-radius:16px;background:linear-gradient(135deg,#1a1a18,#101010)}
  .kicker{font-family:ui-monospace,Consolas,monospace;font-size:10px;letter-spacing:.14em;color:#8d8b82;font-weight:700}
  h1{margin:4px 0 2px;font-size:clamp(22px,3.4vw,32px);line-height:1.1;letter-spacing:-.025em}
  h1 em{font-style:normal;color:#d7ff3f}
  .sub{margin:0;font-size:12px;color:#a6a39a}
  .chips{display:flex;flex-wrap:wrap;gap:6px}
  .chip{font-size:10px;padding:4px 8px;border-radius:999px;border:1px solid #33322e;background:#1a1a18;color:#c9c6bc;white-space:nowrap}
  .tabs{display:flex;flex-wrap:wrap;gap:6px}
  .tab{padding:8px 13px;border-radius:10px;border:1px solid #33322e;background:#1a1a18;color:#c9c6bc;font:inherit;font-size:12px;cursor:pointer}
  .tab:hover{background:#232320}
  .tab.on{border-color:#d7ff3f;background:#d7ff3f;color:#101010;font-weight:700}
  .panel{display:none;padding:14px;border:1px solid #2a2a28;border-radius:16px;background:#191917}
  .panel.on{display:block}
  .head-row{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;margin-bottom:10px}
  .ptitle{margin:0;font-size:14px}
  .psub{margin:2px 0 0;font-size:11px;color:#8d8b82}
  .btn{padding:7px 13px;border-radius:999px;border:1px solid #d5d0c3;background:#fbf9f3;color:#161512;font:inherit;font-size:11.5px;font-weight:650;cursor:pointer}
  .btn:hover{border-color:#101010}
  .btn.dark{background:#161512;color:#f7f4ec;border-color:#161512}
  .btn.lime{background:#d7ff3f;color:#101010;border-color:#c2e83a}
  .btn.blue{background:#3a5bff;color:#fff;border-color:#2747e8}
  /* 舞台与自定义光标 */
  .stage{position:relative;border:1px solid #35342f;border-radius:14px;overflow:hidden;background:#f2efe7;color:#141414;cursor:none;touch-action:manipulation}
  .stage.no-cursor{cursor:auto}
  .stage-bar{display:flex;align-items:center;gap:6px;padding:7px 10px;background:#1b1b18;border-bottom:1px solid #2c2b27;color:#8d8b82;font-family:ui-monospace,Consolas,monospace;font-size:9px}
  .stage-bar i{width:7px;height:7px;border-radius:50%;background:#5b5a55;display:inline-block}
  .stage-bar span{flex:1;text-align:center}
  .page{position:relative;padding:18px 22px 26px;display:flex;flex-direction:column;gap:16px;overflow:hidden}
  .page.hidden{display:none}
  .dot-bg{position:absolute;inset:0;pointer-events:none;opacity:.55}
  .dot-bg i{position:absolute;width:4px;height:4px;border-radius:50%;background:#c9c4b6;transform:translate(var(--x),var(--y));transition:transform 320ms cubic-bezier(.34,1.56,.64,1),background-color 180ms ease;display:block}
  .dot-bg i.blue{background:#3a5bff}
  .page > *:not(.dot-bg){position:relative;z-index:1}
  .nav{display:flex;align-items:center;justify-content:space-between;gap:12px;font-size:11.5px}
  .brand{font-weight:800;letter-spacing:.02em;font-size:12px}
  .nav-links{display:flex;align-items:center;gap:16px;color:#4a463f}
  .nav-link{position:relative;padding:4px 0;cursor:pointer;background:none;border:0;color:inherit;font:inherit}
  .nav-link::after{content:"";position:absolute;left:0;right:0;bottom:0;height:1.5px;background:#161512;transform:scaleX(0);transform-origin:right;transition:transform 200ms ease-out}
  .nav-link:hover::after{transform:scaleX(1);transform-origin:left}
  .dropdown-wrap{position:relative}
  .dropdown{position:absolute;left:50%;top:100%;transform:translate(-50%,4px);min-width:150px;padding:8px;border:1px solid #d5d0c3;border-radius:10px;background:#fffdf8;box-shadow:0 16px 32px -20px rgba(20,18,12,.45);opacity:0;visibility:hidden;transition:opacity 180ms ease,transform 180ms ease,visibility 180ms}
  .dropdown-wrap:hover .dropdown,.dropdown-wrap:focus-within .dropdown{opacity:1;visibility:visible;transform:translate(-50%,8px)}
  .dropdown b{display:block;padding:5px 7px;border-radius:6px;font-size:10.5px;font-weight:500;opacity:0;transform:translateY(-4px);transition:opacity 200ms ease,transform 200ms ease,background 150ms}
  .dropdown-wrap:hover .dropdown b,.dropdown-wrap:focus-within .dropdown b{opacity:1;transform:none}
  .dropdown b:nth-child(2){transition-delay:40ms}.dropdown b:nth-child(3){transition-delay:80ms}.dropdown b:nth-child(4){transition-delay:120ms}
  .dropdown b:hover{background:#f0ede4}
  .cart-btn{position:relative;padding:5px 10px;border-radius:999px;border:1px solid #cfc9bb;background:#fbf9f3;font:inherit;font-size:10.5px;cursor:pointer;color:#161512}
  .cart-badge{display:inline-flex;align-items:center;justify-content:center;min-width:17px;height:17px;padding:0 4px;margin-left:4px;border-radius:999px;background:#d7ff3f;color:#101010;font-size:9.5px;font-weight:800;font-variant-numeric:tabular-nums}
  .hero{display:grid;grid-template-columns:minmax(0,1.05fr) minmax(0,.95fr);gap:14px;align-items:center;padding:6px 0 4px}
  .eyebrow{display:inline-flex;align-items:center;gap:5px;width:fit-content;padding:2px 8px;border-radius:999px;border:1px solid #b7b2a5;font-size:9px;color:#5c594f;background:rgba(255,255,255,.5)}
  .eyebrow b{color:#3a5bff}
  .hero h2{margin:7px 0 5px;font-size:clamp(26px,4vw,38px);line-height:1.06;letter-spacing:-.045em;font-family:"Songti SC","SimSun",serif;font-weight:800}
  .hero p{margin:0 0 10px;font-size:11px;line-height:1.7;color:#5c594f;max-width:330px}
  .hero-actions{display:flex;flex-wrap:wrap;align-items:center;gap:9px}
  .tooltip-wrap{position:relative;display:inline-block}
  .tip-term{position:relative;border-bottom:1px dashed #7a766b;cursor:help;font-size:10.5px;color:#4a463f}
  .tooltip{position:absolute;left:50%;bottom:calc(100% + 8px);transform:translate(-50%,4px);white-space:nowrap;padding:5px 8px;border-radius:7px;background:#161512;color:#f7f4ec;font-size:10px;opacity:0;visibility:hidden;transition:opacity 180ms ease,transform 180ms ease,visibility 180ms;pointer-events:none;z-index:5}
  .tooltip::after{content:"";position:absolute;left:50%;top:100%;transform:translateX(-50%);border:5px solid transparent;border-top-color:#161512}
  .tooltip-wrap:hover .tooltip,.tooltip-wrap:focus-within .tooltip{opacity:1;visibility:visible;transform:translate(-50%,0)}
  .product-persp{perspective:900px;display:grid;place-items:center;min-height:170px}
  .product-card{position:relative;width:min(100%,270px);padding:20px 16px;border-radius:16px;border:1px solid #cbbba5;background:linear-gradient(145deg,#eee7db,#d8c7b2);box-shadow:0 26px 42px -26px rgba(30,22,12,.55);transition:transform 140ms ease-out;transform-style:preserve-3d}
  .product-title{font-size:11px;font-weight:800;letter-spacing:.12em;color:#3d3428;margin-bottom:10px;display:flex;justify-content:space-between}
  .keys{display:grid;grid-template-columns:repeat(8,1fr);gap:4px}
  .keys i{height:14px;border-radius:3px;background:#fbf8f2;box-shadow:0 1px 0 #c7b7a2;display:block}
  .keys i.blue{background:#3a5bff}
  .keys i.wide{grid-column:span 2}
  .cards{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
  .card{position:relative;min-height:112px;padding:12px;border-radius:12px;border:1px solid #d5d0c3;background:#fbf9f3;overflow:hidden;cursor:none;transition:transform 180ms ease,box-shadow 180ms ease}
  .card b{position:relative;z-index:2;display:block;font-size:11.5px;margin-bottom:3px}
  .card span{position:relative;z-index:2;display:block;font-size:10px;color:#6f6a60;line-height:1.55}
  .card .card-extra{position:absolute;right:9px;top:9px;z-index:2;padding:2px 6px;border-radius:999px;background:#161512;color:#f7f4ec;font-size:8.5px;opacity:0;transform:translateY(-4px);transition:opacity 220ms ease,transform 220ms ease}
  /* 悬停显现 */
  .card.reveal::before{content:"";position:absolute;inset:0;background:#3a5bff;transform:scaleX(0);transform-origin:var(--ox,left);transition:transform 380ms cubic-bezier(.16,1,.3,1)}
  .card.reveal:hover::before{transform:scaleX(1)}
  .card.reveal:hover b,.card.reveal:hover span{color:#fff}
  .card.reveal:hover .card-extra{opacity:1;transform:none;background:#fff;color:#3a5bff}
  /* 倾斜卡片 */
  .card.tilt{transform:perspective(800px) rotateX(var(--rx,0deg)) rotateY(var(--ry,0deg));transition:transform 120ms ease-out}
  .card.tilt::after{content:"";position:absolute;inset:0;background:radial-gradient(circle at var(--mx,50%) var(--my,50%),rgba(255,255,255,.75),transparent 55%);opacity:0;transition:opacity 160ms;pointer-events:none}
  .card.tilt:hover::after{opacity:1}
  /* 光标聚光灯 */
  .card.spotlight{background:#171715;color:#f2f0ea;border-color:#2c2b27}
  .card.spotlight span{color:#a6a39a}
  .card.spotlight::before{content:"";position:absolute;inset:0;background:radial-gradient(circle 130px at var(--mx,50%) var(--my,50%),rgba(215,255,63,.28),transparent 72%);opacity:0;transition:opacity 180ms;pointer-events:none}
  .card.spotlight::after{content:"";position:absolute;inset:0;background-image:radial-gradient(rgba(215,255,63,.75) 1px,transparent 1px);background-size:10px 10px;-webkit-mask-image:radial-gradient(circle 90px at var(--mx,50%) var(--my,50%),#000 10%,transparent 72%);mask-image:radial-gradient(circle 90px at var(--mx,50%) var(--my,50%),#000 10%,transparent 72%);opacity:0;transition:opacity 180ms;pointer-events:none}
  .card.spotlight:hover::before,.card.spotlight:hover::after{opacity:1}
  .card .variant-tag{display:inline-block;margin-top:6px;font-size:9px;color:#3a5bff;font-weight:700}
  .bag-row{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
  .add-btn{position:relative;overflow:hidden;display:inline-flex;align-items:center;justify-content:center;gap:6px;min-width:170px;height:38px;border-radius:999px;border:0;background:#d7ff3f;color:#101010;font:inherit;font-size:11.5px;font-weight:750;cursor:none;transition:transform 120ms ease,background 200ms}
  .add-btn:active{transform:scale(.96)}
  .add-btn.success{background:#161512;color:#fff}
  .add-btn .ripple{position:absolute;border-radius:50%;background:rgba(16,16,16,.25);transform:scale(0);animation:ripple 560ms ease-out forwards;pointer-events:none}
  .add-btn .check{display:none}
  .add-btn.success .check{display:inline}
  .add-btn.success .label{display:none}
  .overlay.on{animation:overlayIn 360ms cubic-bezier(.16,1,.3,1)}
  .section-title{margin:0 0 6px;font-size:12px}
  .subblock{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:12px}
  .panelbox{padding:12px;border:1px solid #d5d0c3;border-radius:12px;background:#fbf9f3}
  .panelbox h4{margin:0 0 8px;font-size:11px;display:flex;align-items:center;justify-content:space-between;gap:8px}
  .panelbox h4 span{font-size:9px;color:#8a867c;font-weight:500}
  /* 布局过渡 */
  .layout-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:8px}
  .layout-grid.list{grid-template-columns:1fr}
  .layout-grid .mini{padding:9px;border-radius:9px;border:1px solid #d5d0c3;background:#fff;font-size:10px;color:#4a463f;display:flex;justify-content:space-between;gap:8px}
  .layout-grid .mini b{font-size:10.5px}
  /* 折叠展开 */
  .acc-item{border-bottom:1px solid #ddd8cc}
  .acc-item:last-child{border-bottom:0}
  .acc-btn{width:100%;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:9px 0;border:0;background:none;font:inherit;font-size:10.5px;font-weight:600;color:#25241f;cursor:pointer;text-align:left}
  .acc-btn i{transition:transform 220ms ease;font-style:normal;color:#8a867c;font-size:12px}
  .acc-item.open .acc-btn i{transform:rotate(45deg)}
  .acc-body{display:grid;grid-template-rows:0fr;transition:grid-template-rows 260ms ease-out}
  .acc-item.open .acc-body{grid-template-rows:1fr}
  .acc-body > p{overflow:hidden;margin:0;font-size:10px;color:#6f6a60;line-height:1.55}
  .acc-item.open .acc-body > p{padding-bottom:9px}
  /* 骨架屏 */
  .sk-card{display:flex;gap:9px;align-items:center;margin:8px 0}
  .sk-thumb{width:54px;height:42px;border-radius:8px;flex:none;background:#e6e2d8}
  .sk-lines{flex:1;display:flex;flex-direction:column;gap:6px}
  .sk-lines span{display:block;height:7px;border-radius:4px;background:#e6e2d8}
  .shimmer{background:linear-gradient(100deg,#e6e2d8 20%,#f8f6f0 36%,#e6e2d8 52%);background-size:260% 100%;animation:shimmer 1.5s linear infinite}
  .sk-real{display:none;margin:8px 0;font-size:10px;color:#4a463f;line-height:1.55}
  .sk-card.is-loading .sk-only{opacity:1}
  .sk-card:not(.is-loading) .sk-only{display:none}
  .sk-card:not(.is-loading) + .sk-real{display:block}
  /* 错误反馈 */
  .form-row{display:flex;gap:6px;margin-top:8px}
  .form-row input{flex:1;min-width:0;height:30px;padding:0 9px;border-radius:8px;border:1px solid #d5d0c3;background:#fff;font:inherit;font-size:10.5px;outline:none}
  .form-row input:focus{border-color:#3a5bff}
  .field.is-error input{border-color:#d9432f;box-shadow:0 0 0 2px rgba(217,67,47,.12);animation:shake 380ms ease}
  .form-msg{min-height:15px;margin:5px 0 0;font-size:9.5px;color:#6f6a60}
  .field.is-error .form-msg{color:#d9432f}
  .field.is-ok .form-msg{color:#2f8a3c}
  /* 浮层 / 抽屉 / 弹窗 */
  .overlay{position:absolute;inset:0;z-index:20;background:#141412;color:#f2f0ea;padding:16px 18px;overflow:auto;display:none}
  .overlay.on{display:block}
  .overlay-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:10px}
  .overlay-head b{font-size:12px}
  .close-x{width:26px;height:26px;border-radius:50%;border:1px solid #3a3935;background:#22221f;color:#f2f0ea;font:inherit;font-size:13px;cursor:pointer;display:grid;place-items:center}
  .detail-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:14px}
  .carousel{position:relative;border:1px solid #2f2e2a;border-radius:12px;overflow:hidden;background:#1b1b18}
  .carousel-track{display:flex;overflow-x:auto;scroll-snap-type:x mandatory;scrollbar-width:none;cursor:grab}
  .carousel-track::-webkit-scrollbar{display:none}
  .slide{flex:none;width:100%;aspect-ratio:4/3;scroll-snap-align:start;display:grid;place-items:center;font-size:12px;font-weight:700;color:#101010;user-select:none}
  .slide.a{background:linear-gradient(145deg,#e8f4d4,#9be000)}
  .slide.b{background:linear-gradient(145deg,#dfe6ff,#3a5bff);color:#fff}
  .slide.c{background:linear-gradient(145deg,#f2e8da,#b79876)}
  .slide.d{background:linear-gradient(145deg,#262624,#4c4c46);color:#f2f0ea}
  .carousel-nav{position:absolute;inset:0;display:flex;align-items:center;justify-content:space-between;padding:0 8px;pointer-events:none}
  .carousel-nav button{pointer-events:auto;width:26px;height:26px;border-radius:50%;border:1px solid rgba(255,255,255,.35);background:rgba(16,16,16,.55);color:#fff;cursor:pointer;font-size:12px}
  .carousel-dots{display:flex;justify-content:center;gap:5px;margin-top:7px}
  .carousel-dots button{width:6px;height:6px;padding:0;border:0;border-radius:50%;background:#4b4a44;cursor:pointer;transition:width 200ms,background 200ms}
  .carousel-dots button.on{width:16px;border-radius:999px;background:#d7ff3f}
  .tabs-bar{position:relative;display:flex;gap:12px;border-bottom:1px solid #2f2e2a;margin-bottom:9px}
  .tabs-bar button{position:relative;padding:6px 0 8px;border:0;background:none;color:#8d8b82;font:inherit;font-size:10.5px;cursor:pointer}
  .tabs-bar button.on{color:#f2f0ea;font-weight:650}
  .tab-indicator{position:absolute;left:0;bottom:-1px;height:2px;width:24px;background:#d7ff3f;transition:transform 240ms cubic-bezier(.16,1,.3,1),width 240ms cubic-bezier(.16,1,.3,1)}
  .tab-panel{font-size:10.5px;color:#a6a39a;line-height:1.65;min-height:56px}
  .tab-panel.hidden{display:none}
  .detail-actions{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:10px}
  .heart{position:relative;width:32px;height:32px;border-radius:50%;border:1px solid #3a3935;background:#22221f;color:#f2f0ea;cursor:pointer;display:grid;place-items:center;font-size:14px;line-height:1}
  .heart .hollow,.heart .filled{position:absolute;transition:transform 220ms cubic-bezier(.34,1.56,.64,1),opacity 180ms}
  .heart .filled{opacity:0;transform:scale(.4);color:#ff5a7a}
  .heart.liked .hollow{opacity:0;transform:scale(.4)}
  .heart.liked .filled{opacity:1;transform:scale(1.1)}
  .heart .spark{position:absolute;width:4px;height:4px;border-radius:50%;background:#ff5a7a;pointer-events:none;animation:spark 450ms ease-out forwards}
  .cart-count{font-variant-numeric:tabular-nums}
  .toast{position:absolute;right:16px;top:14px;z-index:30;display:flex;flex-direction:column;gap:0;min-width:200px;overflow:hidden;border-radius:10px;border:1px solid #2f2e2a;background:#161512;color:#f2f0ea;font-size:10.5px;box-shadow:0 16px 32px -18px rgba(0,0,0,.7);opacity:0;transform:translateX(16px);transition:opacity 220ms ease,transform 220ms ease;pointer-events:none}
  .toast.show{opacity:1;transform:none}
  .toast-body{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:9px 11px}
  .toast-body b{color:#d7ff3f}
  .toast-line{display:block;height:2px;width:100%;background:#d7ff3f;transform-origin:left;transform:scaleX(0)}
  .toast.show .toast-line{animation:toastLine 2.5s linear forwards}
  .drawer-mask{position:absolute;inset:0;z-index:25;background:rgba(10,10,9,.55);opacity:0;visibility:hidden;transition:opacity 240ms ease,visibility 240ms}
  .drawer-mask.on{opacity:1;visibility:visible}
  .drawer{position:absolute;top:0;right:0;bottom:0;z-index:26;width:min(78%,290px);padding:16px;background:#161512;color:#f2f0ea;border-left:1px solid #2f2e2a;transform:translateX(104%);transition:transform 340ms cubic-bezier(.16,1,.3,1);display:flex;flex-direction:column;gap:10px;overflow:auto}
  .drawer.on{transform:none}
  .drawer-head{display:flex;justify-content:space-between;align-items:center}
  .drawer-item{display:flex;justify-content:space-between;gap:8px;padding:9px 0;border-bottom:1px solid #2c2b27;font-size:10.5px;color:#c9c6bc}
  .drawer-item b{color:#d7ff3f;font-weight:600;white-space:nowrap}
  .drawer-total{display:flex;justify-content:space-between;font-size:11.5px;margin-top:auto;padding-top:8px;border-top:1px solid #2c2b27}
  .drawer-total b{color:#d7ff3f}
  dialog#specDialog{border:0;border-radius:14px;padding:0;background:transparent;color:#f2f0ea;max-width:min(92vw,420px)}
  dialog#specDialog::backdrop{background:rgba(8,8,7,.62);backdrop-filter:blur(3px)}
  .dialog-card{padding:16px 18px;border-radius:14px;border:1px solid #34332e;background:#191917;box-shadow:0 24px 60px -20px rgba(0,0,0,.8)}
  .dialog-card h3{margin:0 0 6px;font-size:13px}
  .dialog-card p{margin:0 0 8px;font-size:10.5px;color:#a6a39a;line-height:1.6}
  .dialog-card ul{margin:0 0 12px;padding-left:16px;font-size:10.5px;color:#c9c6bc;line-height:1.7}
  .dialog-actions{display:flex;justify-content:flex-end}
  /* 光标 */
  .cursor-dot,.cursor-ring{position:absolute;left:0;top:0;z-index:60;pointer-events:none;border-radius:50%;opacity:0;will-change:transform}
  .cursor-dot{width:6px;height:6px;margin:-3px 0 0 -3px;background:#161512}
  .cursor-ring{width:28px;height:28px;margin:-14px 0 0 -14px;border:1px solid #161512;display:grid;place-items:center;font-size:8px;font-weight:700;color:#f7f4ec;transition:width 180ms ease,height 180ms ease,margin 180ms ease,background 180ms ease,border-color 180ms ease,opacity 150ms;mix-blend-mode:difference;border-color:#fff}
  .stage:hover .cursor-dot,.stage:hover .cursor-ring{opacity:1}
  .cursor-ring.is-hover{width:44px;height:44px;margin:-22px 0 0 -22px;border-color:#fff}
  .cursor-ring.is-label{width:48px;height:48px;margin:-24px 0 0 -24px;background:#fff;border-color:#fff;mix-blend-mode:normal;color:#161512}
  .trail-dot{position:absolute;z-index:55;width:5px;height:5px;margin:-2.5px 0 0 -2.5px;border-radius:50%;background:#3a5bff;pointer-events:none;animation:trailFade 480ms ease-out forwards}
  .fx-legend{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}
  .fx-legend span{font-size:9.5px;padding:3px 8px;border-radius:999px;border:1px solid #33322e;background:#1f1f1c;color:#a6a39a}
  /* 速查 */
  .names-toolbar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;margin-bottom:12px}
  .names-search{height:30px;min-width:200px;flex:1;max-width:300px;padding:0 10px;border:1px solid #34332e;border-radius:8px;background:#111;color:#f2f0ea;font:inherit;font-size:11.5px;outline:none}
  .names-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:9px}
  .name-card{padding:11px;border:1px solid #2d2c28;border-radius:10px;background:#1c1c19;display:flex;flex-direction:column;gap:5px}
  .name-card header{display:flex;justify-content:space-between;align-items:flex-start;gap:6px}
  .name-card b{font-size:12px;display:block}
  .name-card em{font-style:normal;font-size:9.5px;color:#8d8b82;display:block}
  .name-card p{margin:0;font-size:10.5px;color:#a6a39a;line-height:1.55}
  .name-card code{font-size:9.5px;color:#8d8b82;font-family:ui-monospace,Consolas,monospace;word-break:break-word}
  .name-card button{flex:none;padding:3px 7px;border-radius:7px;border:1px solid #3a3935;background:#232320;color:#c9c6bc;font:inherit;font-size:9.5px;cursor:pointer}
  .name-card button:hover{border-color:#d7ff3f;color:#d7ff3f}
  .foot{margin:0;font-size:10px;color:#7d7a71;line-height:1.6}
  @keyframes shimmer{from{background-position:120% 0}to{background-position:-120% 0}}
  @keyframes overlayIn{from{opacity:.5;transform:scale(.96) translateY(8px)}to{opacity:1;transform:none}}
  @keyframes ripple{to{transform:scale(1);opacity:0}}
  @keyframes shake{20%{transform:translateX(-4px)}40%{transform:translateX(4px)}60%{transform:translateX(-3px)}80%{transform:translateX(2px)}}
  @keyframes spark{from{transform:translate(0,0) scale(1);opacity:1}to{transform:translate(var(--dx),var(--dy)) scale(0);opacity:0}}
  @keyframes trailFade{from{transform:scale(1);opacity:.75}to{transform:scale(.2);opacity:0}}
  @keyframes toastLine{from{transform:scaleX(1)}to{transform:scaleX(0)}}
  @media (max-width:820px){
    .hero,.detail-grid,.subblock{grid-template-columns:1fr}
    .cards{grid-template-columns:1fr}
    .stage{cursor:auto}
    .cursor-dot,.cursor-ring{display:none}
  }
  @media (prefers-reduced-motion:reduce){
    .shimmer{animation:none}
    .dropdown,.dropdown b,.tooltip,.toast,.drawer,.drawer-mask{transition:none}
    .card.reveal::before,.card.tilt,.card.spotlight::before,.card.spotlight::after{transition:none}
  }
</style>
</head>
<body>
<div class="app">
  <header class="top">
    <div>
      <div class="kicker">MOTION ATLAS · 03 · POINTER &amp; CLICK</div>
      <h1>鼠标一碰一按，<em>26 个</em> 名字</h1>
      <p class="sub">看完能叫出网页上鼠标一碰、手一点就有反应的 26 个动效名字，跟 AI 说一句就能做出来</p>
    </div>
    <div class="chips">
      <span class="chip">7 组分类</span>
      <span class="chip">26 个中英文名字</span>
      <span class="chip">页面试玩 + 可复制说法</span>
    </div>
  </header>

  <nav class="tabs" id="tabs">
    <button type="button" class="tab on" data-panel="playPanel">交互演示</button>
    <button type="button" class="tab" data-panel="namesPanel">26 个名字速查</button>
  </nav>

  <section class="panel on" id="playPanel">
    <div class="head-row">
      <div>
        <h2 class="ptitle">在页面上直接试：把鼠标移上去、点一点</h2>
        <p class="psub">悬停 / 下拉菜单 / 磁吸按钮 / 跟随鼠标 / 自定义光标 / 指针背景 / 光标拖尾 / 倾斜卡片 / 悬停显现 / 气泡 / 聚光灯 / 共享元素 / 轮播 / 标签 / 图标形变 / 涟漪 / 成功 / 数字滚动 / 轻提示 / 抽屉 / 布局过渡 / 折叠 / 骨架屏 / 弹窗 / 错误反馈 / 页面转场</p>
      </div>
    </div>

    <div class="stage" id="stage">
      <div class="stage-bar"><i></i><i></i><i></i><span>cobalt75.com · 交互演示舞台</span></div>

      <div class="page" id="homePage">
        <div class="dot-bg" id="dotBg" aria-hidden="true"></div>
        <div class="nav">
          <b class="brand">COBALT 75</b>
          <div class="nav-links">
            <button type="button" class="nav-link">键盘</button>
            <div class="dropdown-wrap">
              <button type="button" class="nav-link" aria-haspopup="true">键帽 ▾</button>
              <div class="dropdown" role="menu">
                <b>陶土 Terracotta</b><b>夜航 Midnight</b><b>雪白 Snow</b><b>钴蓝 Cobalt</b>
              </div>
            </div>
            <button type="button" class="nav-link">配件</button>
          </div>
          <button type="button" class="cart-btn" id="openDrawerBtn">购物袋 <span class="cart-badge cart-count" id="cartCount">0</span></button>
        </div>

        <div class="hero">
          <div>
            <span class="eyebrow"><b>限量首发</b> 七十五配列 · 机械键盘</span>
            <h2>少一点，刚刚好。</h2>
            <p>81 键 75% 配列，CNC 铝合金机身。去掉用不上的，留下每天都在敲的。</p>
            <div class="hero-actions">
              <button type="button" class="btn lime" id="magneticBtn">立即选购 ¥899</button>
              <span class="tooltip-wrap">
                <span class="tip-term" tabindex="0">Gasket 结构</span>
                <span class="tooltip" role="tooltip">硅胶垫片夹持，按键手感更软弹、声音更干净</span>
              </span>
            </div>
          </div>
          <div class="product-persp">
            <div class="product-card" id="productCard" aria-label="COBALT 75 键盘">
              <div class="product-title"><span>COBALT 75</span><span>75%</span></div>
              <div class="keys" aria-hidden="true">
                <i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i>
                <i></i><i></i><i></i><i class="blue"></i><i></i><i></i><i></i><i></i>
                <i></i><i></i><i class="blue"></i><i class="wide"></i><i></i><i></i><i></i><i></i>
                <i class="wide"></i><i></i><i></i><i></i><i></i><i></i><i></i><i class="blue"></i>
              </div>
            </div>
          </div>
        </div>

        <div class="cards">
          <article class="card reveal" data-cursor="了解" data-variant="terracotta">
            <b>陶土 Terracotta</b>
            <span>暖色铝壳，骨白键帽。鼠标放上来，底色从进入的那边铺开。</span>
            <em class="card-extra">¥899 · 了解 →</em>
          </article>
          <article class="card tilt" data-cursor="了解" data-variant="midnight">
            <b>夜航 Midnight</b>
            <span>黑铝外壳，荧光点缀。移到卡片角落，那个角会往下沉。</span>
            <em class="variant-tag">点击看详情 →</em>
          </article>
          <article class="card spotlight" data-cursor="了解" data-variant="cobalt">
            <b>钴蓝 Cobalt</b>
            <span>光标聚光灯：卡面柔光、点阵与边框高亮跟着鼠标走。</span>
            <em class="variant-tag">点击看详情 →</em>
          </article>
        </div>

        <div class="bag-row">
          <button type="button" class="btn lime add-btn" id="addBtn"><span class="label">加入购物袋 · ¥899</span><span class="check">✓ 已加入</span></button>
          <span class="psub" style="color:#7a766b">点按钮：点击涟漪 → 成功反馈 → 数字滚动 → 轻提示</span>
        </div>

        <div class="subblock">
          <div class="panelbox">
            <h4>布局过渡 <span>切换网格 / 列表</span></h4>
            <button type="button" class="btn" id="layoutToggle">切换布局（FLIP）</button>
            <div class="layout-grid" id="layoutGrid">
              <div class="mini"><b>A</b><span>键盘本体</span></div>
              <div class="mini"><b>B</b><span>键帽套装</span></div>
              <div class="mini"><b>C</b><span>航插线</span></div>
            </div>
          </div>
          <div class="panelbox">
            <h4>骨架屏 <span>加载占位 → 真内容</span></h4>
            <div class="sk-card" id="skCard">
              <span class="sk-thumb sk-only shimmer"></span>
              <div class="sk-lines sk-only"><span class="shimmer" style="width:70%"></span><span class="shimmer" style="width:48%"></span></div>
              <div class="sk-real">真实内容已加载：陶土 Terracotta · 81 键 · ¥899</div>
            </div>
            <button type="button" class="btn" id="skReplay">重新加载</button>
          </div>
        </div>

        <div class="subblock">
          <div class="panelbox">
            <h4>折叠展开 <span>点击常见问题</span></h4>
            <div id="accordion">
              <div class="acc-item"><button type="button" class="acc-btn">能自己换轴吗？<i>＋</i></button><div class="acc-body"><p>支持热插拔轴座，兼容三脚 / 五脚机械轴；拔轴前请先断电。</p></div></div>
              <div class="acc-item"><button type="button" class="acc-btn">Mac 能用吗？<i>＋</i></button><div class="acc-body"><p>支持 macOS / Windows / Linux 三模连接，键位可随系统切换。</p></div></div>
              <div class="acc-item"><button type="button" class="acc-btn">保修多久？<i>＋</i></button><div class="acc-body"><p>整机一年保修，键帽与线材三个月；人为损坏不在保修范围。</p></div></div>
            </div>
          </div>
          <div class="panelbox">
            <h4>弹窗 / 错误反馈 / 页面转场</h4>
            <div class="bag-row" style="margin-bottom:8px">
              <button type="button" class="btn dark" id="openSpecBtn">打开弹窗：三种轴怎么选</button>
              <button type="button" class="btn" id="pageSwitchBtn">页面转场 →</button>
            </div>
            <form class="field" id="errorForm" novalidate>
              <label for="emailInput" style="font-size:10px;color:#4a463f">结账邮箱（留空或输错试试错误反馈）</label>
              <div class="form-row">
                <input id="emailInput" type="text" placeholder="you@example.com" autocomplete="off" />
                <button type="submit" class="btn">提交</button>
              </div>
              <p class="form-msg" id="formMsg">演示：格式错误时输入框会红框 + 轻抖，并提示怎么改。</p>
            </form>
          </div>
        </div>
        <div class="fx-legend">
          <span>悬停</span><span>下拉菜单</span><span>磁吸按钮</span><span>跟随鼠标转动</span><span>自定义光标</span><span>指针响应背景</span><span>光标拖尾</span><span>倾斜卡片</span><span>悬停显现</span><span>提示气泡</span><span>光标聚光灯</span><span>共享元素转场</span><span>轮播</span><span>标签切换</span><span>图标形变</span><span>点击涟漪</span><span>成功反馈</span><span>数字滚动</span><span>轻提示</span><span>抽屉</span><span>布局过渡</span><span>折叠展开</span><span>骨架屏</span><span>弹窗</span><span>错误反馈</span><span>页面转场</span>
        </div>
      </div>

      <div class="page hidden" id="aboutPage">
        <div class="nav"><b class="brand">COBALT 75</b><button type="button" class="btn" id="pageBackBtn">← 返回首页</button></div>
        <div style="padding:26px 0">
          <div class="eyebrow">PAGE TRANSITION</div>
          <h2 style="margin:8px 0 6px;font-size:26px;letter-spacing:-.04em">这一页就是页面转场</h2>
          <p style="margin:0;font-size:11px;line-height:1.7;color:#5c594f;max-width:420px">切换时用 View Transitions API 让旧页淡出、新页滑入，时长 350ms ease-out；不支持该 API 时用 CSS 淡入兜底。</p>
        </div>
      </div>

      <div class="overlay" id="detailOverlay">
        <div class="overlay-head">
          <b id="detailTitle">夜航 Midnight · 详情</b>
          <button type="button" class="close-x" id="closeDetail" aria-label="关闭详情">×</button>
        </div>
        <div class="detail-grid">
          <div>
            <div class="carousel">
              <div class="carousel-track" id="carouselTrack">
                <div class="slide a" style="view-transition-name:variantVisual">整机俯视</div>
                <div class="slide b">旋钮侧面</div>
                <div class="slide c">键帽细节</div>
                <div class="slide d">背面接口</div>
              </div>
              <div class="carousel-nav"><button type="button" id="carPrev" aria-label="上一张">‹</button><button type="button" id="carNext" aria-label="下一张">›</button></div>
            </div>
            <div class="carousel-dots" id="carDots"></div>
            <p class="psub" style="margin-top:6px;color:#8d8b82;font-size:10px">轮播：箭头 / 圆点 / 鼠标左右拖拽</p>
          </div>
          <div>
            <div class="tabs-bar" id="infoTabs">
              <button type="button" class="on" data-tab="spec">规格</button>
              <button type="button" data-tab="feel">手感</button>
              <button type="button" data-tab="pack">包装清单</button>
              <span class="tab-indicator" id="tabIndicator"></span>
            </div>
            <div class="tab-panel" data-panel="spec">外壳：阳极氧化铝<br />键帽：PBT 热升华<br />轴体：线性轴 / 段落轴可选<br />重量：1.86 kg</div>
            <div class="tab-panel hidden" data-panel="feel">Gasket 硅胶垫片结构，敲击回弹柔和；内置消音棉，声音干净不空洞。</div>
            <div class="tab-panel hidden" data-panel="pack">键盘本体 ×1、USB-C 航插线 ×1、拔轴拔键器 ×1、收纳布袋 ×1、说明书 ×1。</div>
            <div class="detail-actions">
              <button type="button" class="heart" id="heartBtn" aria-label="收藏"><span class="hollow">♡</span><span class="filled">♥</span></button>
              <button type="button" class="btn lime add-btn" id="detailAddBtn"><span class="label">加入购物袋</span><span class="check">✓ 已加入</span></button>
              <span class="psub" style="color:#8d8b82;font-size:10px">图标形变 / 点击涟漪 / 成功反馈</span>
            </div>
            <div style="margin-top:12px;padding-top:10px;border-top:1px solid #2f2e2a">
              <p class="psub" style="color:#8d8b82;font-size:10px">共享元素转场：点击背后卡片打开详情，图与标题从卡片飞入；关闭飞回。</p>
            </div>
          </div>
        </div>
      </div>

      <div class="drawer-mask" id="drawerMask"></div>
      <aside class="drawer" id="drawer" aria-label="购物袋">
        <div class="drawer-head"><b>购物袋</b><button type="button" class="close-x" id="closeDrawer" aria-label="关闭购物袋">×</button></div>
        <div class="drawer-item"><span>COBALT 75 · 夜航</span><b>¥899</b></div>
        <div class="drawer-item" id="drawerExtra" style="display:none"><span>COBALT 75 · 陶土</span><b>¥899</b></div>
        <p class="psub" style="color:#8d8b82;font-size:10px">抽屉：从右侧滑入，遮罩淡入，Esc / 点遮罩关闭。</p>
        <div class="drawer-total"><span>合计</span><b id="drawerTotal">¥899</b></div>
        <button type="button" class="btn lime">去结账</button>
      </aside>

      <div class="toast" id="toast" role="status" aria-live="polite"><div class="toast-body"><span>已加入购物袋 · 夜航</span><b>去看看 →</b></div><i class="toast-line" id="toastLine"></i></div>

      <div class="cursor-dot" id="cursorDot" aria-hidden="true"></div>
      <div class="cursor-ring" id="cursorRing" aria-hidden="true">了解</div>
    </div>

    <div class="fx-legend">
      <span>提示：自定义光标只在桌面端显示；触屏 / 窄屏自动回退系统光标。</span>
      <span>所有演示都只用本地 CSS / JS，无外部请求。</span>
    </div>
  </section>

  <section class="panel" id="namesPanel">
    <div class="names-toolbar">
      <div><h2 class="ptitle">26 个名字速查</h2><p class="psub">点「复制说法」把提示语发给 AI；数据与条目「动效词典」积木同源</p></div>
      <input class="names-search" id="namesSearch" type="search" placeholder="搜索中文名 / 英文 / 描述…" />
    </div>
    <div class="names-grid" id="namesGrid"></div>
  </section>

  <p class="foot">内容依据泊舟的AI思考《零基础AI编程必修课》第 10 集（2026-11-18）整理；交互只在浏览器本地运行，参数按页面节奏微调，并为触屏与 prefers-reduced-motion 做降级。</p>
</div>
<dialog id="specDialog">
  <div class="dialog-card">
    <h3>三种轴，怎么选？</h3>
    <p>按你每天主要做的事来选，不用一次买齐三种。</p>
    <ul>
      <li><b>线性轴</b>：直上直下，顺滑轻快，码字和游戏都稳。</li>
      <li><b>段落轴</b>：中途有轻微「咯噔」，确认感强，打字更有节奏。</li>
      <li><b>静音轴</b>：轴心有缓冲垫，办公室 / 合租不扰人。</li>
    </ul>
    <div class="dialog-actions"><button type="button" class="btn dark" id="closeSpecBtn">知道了</button></div>
  </div>
</dialog>
<script>
  var ITEMS = ${JSON.stringify(items)};
  var stage = document.getElementById('stage');
  var tabs = document.getElementById('tabs');
  tabs.addEventListener('click', function (e) {
    var btn = e.target.closest('.tab');
    if (!btn) return;
    var id = btn.getAttribute('data-panel');
    Array.prototype.forEach.call(tabs.querySelectorAll('.tab'), function (x) { x.classList.toggle('on', x === btn); });
    Array.prototype.forEach.call(document.querySelectorAll('.panel'), function (p) { p.classList.toggle('on', p.id === id); });
  });

  // ── 自定义光标 + 光标拖尾 + 指针响应背景 + 跟随鼠标 / 磁吸 ──
  var dot = document.getElementById('cursorDot');
  var ring = document.getElementById('cursorRing');
  var dotBg = document.getElementById('dotBg');
  var dotEls = [];
  var pointer = { x: -100, y: -100 };
  var ringPos = { x: -100, y: -100 };
  var lastTrail = 0;
  function buildDots() {
    dotBg.innerHTML = '';
    dotEls = [];
    var w = dotBg.clientWidth, h = dotBg.clientHeight;
    if (!w || !h) return;
    var cols = Math.floor(w / 34), rows = Math.floor(h / 34);
    for (var r = 0; r < rows; r++) {
      for (var c = 0; c < cols; c++) {
        var el = document.createElement('i');
        var x = 20 + c * 34 + (r % 2 ? 10 : 0);
        var y = 24 + r * 34;
        el.style.left = x + 'px';
        el.style.top = y + 'px';
        dotBg.appendChild(el);
        dotEls.push({ el: el, x: x, y: y });
      }
    }
  }
  buildDots();
  window.addEventListener('resize', buildDots);
  function updateCursor(e) {
    var rect = stage.getBoundingClientRect();
    pointer.x = e.clientX - rect.left;
    pointer.y = e.clientY - rect.top;
    dot.style.transform = 'translate(' + pointer.x + 'px,' + pointer.y + 'px)';
    // 指针响应背景：推开附近圆点
    for (var i = 0; i < dotEls.length; i++) {
      var d = dotEls[i];
      var dx = d.x - pointer.x, dy = d.y - pointer.y;
      var dist = Math.sqrt(dx * dx + dy * dy);
      if (dist < 90 && dist > 0.1) {
        var push = (1 - dist / 90) * 16;
        d.el.style.setProperty('--x', (-(dx / dist) * push).toFixed(1) + 'px');
        d.el.style.setProperty('--y', (-(dy / dist) * push).toFixed(1) + 'px');
        d.el.classList.add('blue');
      } else {
        d.el.style.setProperty('--x', '0px');
        d.el.style.setProperty('--y', '0px');
        d.el.classList.remove('blue');
      }
    }
    // 光标拖尾
    var now = performance.now();
    if (now - lastTrail > 32) {
      lastTrail = now;
      var trail = document.createElement('span');
      trail.className = 'trail-dot';
      trail.style.left = pointer.x + 'px';
      trail.style.top = pointer.y + 'px';
      stage.appendChild(trail);
      setTimeout(function () { trail.remove(); }, 500);
    }
    // 跟随鼠标转动产品图
    var pc = document.getElementById('productCard');
    var pr = pc.getBoundingClientRect();
    if (pointer.x > pr.left - rect.left - 80 && pointer.x < pr.right - rect.left + 80 && pointer.y > pr.top - rect.top - 60 && pointer.y < pr.bottom - rect.top + 60) {
      var nx = (pointer.x - (pr.left - rect.left + pr.width / 2)) / (pr.width / 2);
      var ny = (pointer.y - (pr.top - rect.top + pr.height / 2)) / (pr.height / 2);
      nx = Math.max(-1, Math.min(1, nx));
      ny = Math.max(-1, Math.min(1, ny));
      pc.style.transform = 'rotateX(' + (-ny * 8).toFixed(1) + 'deg) rotateY(' + (nx * 8).toFixed(1) + 'deg)';
    } else {
      pc.style.transform = 'rotateX(0deg) rotateY(0deg)';
    }
    // 磁吸按钮
    var mb = document.getElementById('magneticBtn');
    var mr = mb.getBoundingClientRect();
    var cx = mr.left - rect.left + mr.width / 2, cy = mr.top - rect.top + mr.height / 2;
    var mdx = pointer.x - cx, mdy = pointer.y - cy;
    var mdist = Math.sqrt(mdx * mdx + mdy * mdy);
    if (mdist < 95) {
      mb.style.transform = 'translate(' + (mdx * 0.28).toFixed(1) + 'px,' + (mdy * 0.28).toFixed(1) + 'px)';
    } else {
      mb.style.transform = 'translate(0,0)';
    }
  }
  stage.addEventListener('pointermove', updateCursor);
  stage.addEventListener('pointerleave', function () {
    dot.style.opacity = '0'; ring.style.opacity = '0';
    dotEls.forEach(function (d) { d.el.style.setProperty('--x','0px'); d.el.style.setProperty('--y','0px'); d.el.classList.remove('blue'); });
  });
  function tickRing() {
    ringPos.x += (pointer.x - ringPos.x) * 0.18;
    ringPos.y += (pointer.y - ringPos.y) * 0.18;
    ring.style.transform = 'translate(' + ringPos.x + 'px,' + ringPos.y + 'px)';
    requestAnimationFrame(tickRing);
  }
  tickRing();
  stage.addEventListener('pointerover', function (e) {
    var label = e.target.closest && e.target.closest('[data-cursor="了解"]');
    var hover = e.target.closest && e.target.closest('button,.nav-link,.card');
    ring.classList.toggle('is-label', Boolean(label));
    ring.classList.toggle('is-hover', !label && Boolean(hover));
  });

  // ── 卡片交互：悬停显现起点 / 倾斜 / 聚光灯 / 共享元素转场 ──
  document.querySelectorAll('.card').forEach(function (card) {
    card.addEventListener('mouseenter', function (e) {
      var r = card.getBoundingClientRect();
      var ox = ((e.clientX - r.left) / r.width) * 100;
      card.style.setProperty('--ox', ox < 50 ? 'left' : 'right');
    });
    card.addEventListener('pointermove', function (e) {
      var r = card.getBoundingClientRect();
      var x = e.clientX - r.left, y = e.clientY - r.top;
      card.style.setProperty('--mx', ((x / r.width) * 100).toFixed(1) + '%');
      card.style.setProperty('--my', ((y / r.height) * 100).toFixed(1) + '%');
      if (card.classList.contains('tilt')) {
        var nx = (x / r.width - 0.5) * 2, ny = (y / r.height - 0.5) * 2;
        card.style.setProperty('--rx', (-ny * 8).toFixed(1) + 'deg');
        card.style.setProperty('--ry', (nx * 8).toFixed(1) + 'deg');
      }
    });
    card.addEventListener('pointerleave', function () {
      card.style.setProperty('--rx', '0deg');
      card.style.setProperty('--ry', '0deg');
    });
  });

  // 共享元素转场
  var detailOverlay = document.getElementById('detailOverlay');
  var detailTitle = document.getElementById('detailTitle');
  var lastCard = null;
  function setOverlay(on, card) {
    if (on) {
      var name = { terracotta: '陶土 Terracotta', midnight: '夜航 Midnight', cobalt: '钴蓝 Cobalt' }[card && card.getAttribute('data-variant')] || '夜航 Midnight';
      detailTitle.textContent = name + ' · 详情';
      if (lastCard) lastCard.style.viewTransitionName = '';
      if (card) card.style.viewTransitionName = 'variantCard';
      var slide = detailOverlay.querySelector('.slide.a');
      if (slide) slide.style.viewTransitionName = 'variantVisual';
      detailOverlay.classList.add('on');
      requestAnimationFrame(function () { var first = infoTabs.querySelector('button.on'); if (first) moveIndicator(first); });
    } else {
      detailOverlay.classList.remove('on');
      if (lastCard) lastCard.style.viewTransitionName = '';
      var slide2 = detailOverlay.querySelector('.slide.a');
      if (slide2) slide2.style.viewTransitionName = '';
    }
  }
  function withTransition(update) {
    if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      try { document.startViewTransition(update); return; } catch (err) {}
    }
    update();
  }
  document.querySelectorAll('.card[data-variant]').forEach(function (card) {
    card.addEventListener('click', function () {
      lastCard = card;
      card.style.viewTransitionName = 'variantCard';
      withTransition(function () { setOverlay(true, card); });
    });
  });
  document.getElementById('closeDetail').addEventListener('click', function () {
    withTransition(function () { setOverlay(false); });
  });

  // ── 轮播 ──
  var carTrack = document.getElementById('carouselTrack');
  var carDots = document.getElementById('carDots');
  var slides = Array.prototype.slice.call(carTrack.children);
  slides.forEach(function (_, i) {
    var b = document.createElement('button'); b.type = 'button';
    if (i === 0) b.className = 'on';
    b.setAttribute('aria-label', '第 ' + (i + 1) + ' 张');
    b.addEventListener('click', function () { carTrack.scrollTo({ left: i * carTrack.clientWidth, behavior: 'smooth' }); });
    carDots.appendChild(b);
  });
  function syncDots() {
    var idx = Math.round(carTrack.scrollLeft / Math.max(1, carTrack.clientWidth));
    Array.prototype.forEach.call(carDots.children, function (d, i) { d.classList.toggle('on', i === idx); });
  }
  carTrack.addEventListener('scroll', function () { requestAnimationFrame(syncDots); });
  document.getElementById('carPrev').addEventListener('click', function () { carTrack.scrollBy({ left: -carTrack.clientWidth, behavior: 'smooth' }); });
  document.getElementById('carNext').addEventListener('click', function () { carTrack.scrollBy({ left: carTrack.clientWidth, behavior: 'smooth' }); });
  var drag = { on: false, x: 0, left: 0 };
  carTrack.addEventListener('pointerdown', function (e) { drag.on = true; drag.x = e.clientX; drag.left = carTrack.scrollLeft; carTrack.setPointerCapture && carTrack.setPointerCapture(e.pointerId); });
  carTrack.addEventListener('pointermove', function (e) { if (!drag.on) return; carTrack.scrollLeft = drag.left - (e.clientX - drag.x); });
  carTrack.addEventListener('pointerup', function () { drag.on = false; syncDots(); });
  carTrack.addEventListener('pointercancel', function () { drag.on = false; });

  // ── 标签切换 ──
  var infoTabs = document.getElementById('infoTabs');
  var tabIndicator = document.getElementById('tabIndicator');
  function moveIndicator(btn) {
    var bar = infoTabs.getBoundingClientRect();
    var r = btn.getBoundingClientRect();
    tabIndicator.style.width = r.width + 'px';
    tabIndicator.style.transform = 'translateX(' + (r.left - bar.left) + 'px)';
  }
  infoTabs.addEventListener('click', function (e) {
    var btn = e.target.closest('button[data-tab]');
    if (!btn) return;
    Array.prototype.forEach.call(infoTabs.querySelectorAll('button[data-tab]'), function (b) { b.classList.toggle('on', b === btn); });
    moveIndicator(btn);
    var tab = btn.getAttribute('data-tab');
    Array.prototype.forEach.call(detailOverlay.querySelectorAll('.tab-panel'), function (p) { p.classList.toggle('hidden', p.getAttribute('data-panel') !== tab); });
  });

  // ── 图标形变 ──
  var heartBtn = document.getElementById('heartBtn');
  heartBtn.addEventListener('click', function () {
    var liked = heartBtn.classList.toggle('liked');
    if (!liked) return;
    for (var i = 0; i < 6; i++) {
      var s = document.createElement('span');
      s.className = 'spark';
      var a = (Math.PI * 2 * i) / 6;
      s.style.setProperty('--dx', (Math.cos(a) * 15).toFixed(1) + 'px');
      s.style.setProperty('--dy', (Math.sin(a) * 15).toFixed(1) + 'px');
      heartBtn.appendChild(s);
      s.addEventListener('animationend', function () { this.remove(); });
    }
  });

  // ── 点击涟漪 / 成功反馈 / 数字滚动 / 轻提示 / 抽屉 ──
  var cartCount = document.getElementById('cartCount');
  var cartValue = 0;
  var toast = document.getElementById('toast');
  var toastTimer = null;
  function rollNumber(el, from, to) {
    var start = performance.now();
    function step(now) {
      var p = Math.min(1, (now - start) / 420);
      var v = Math.round(from + (to - from) * (1 - Math.pow(1 - p, 3)));
      el.textContent = String(v);
      if (p < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }
  function showToast() {
    if (toastTimer) clearTimeout(toastTimer);
    toast.classList.remove('show');
    void toast.offsetWidth;
    toast.classList.add('show');
    var line = document.getElementById('toastLine');
    line.style.animation = 'none';
    void line.offsetWidth;
    toastTimer = setTimeout(function () { toast.classList.remove('show'); }, 2500);
  }
  function addToCart(btn) {
    if (btn.classList.contains('success')) return;
    // 涟漪
    var r = btn.getBoundingClientRect();
    var rip = document.createElement('span');
    rip.className = 'ripple';
    var size = Math.max(r.width, r.height) * 2;
    rip.style.width = rip.style.height = size + 'px';
    rip.style.left = (r.width / 2 - size / 2) + 'px';
    rip.style.top = (r.height / 2 - size / 2) + 'px';
    btn.appendChild(rip);
    rip.addEventListener('animationend', function () { rip.remove(); });
    btn.classList.add('success');
    btn.disabled = true;
    var prev = cartValue;
    cartValue += 1;
    rollNumber(cartCount, prev, cartValue);
    var extra = document.getElementById('drawerExtra');
    if (cartValue >= 2) extra.style.display = 'flex';
    document.getElementById('drawerTotal').textContent = '¥' + (899 * Math.max(1, cartValue));
    showToast();
    setTimeout(function () { btn.disabled = false; }, 900);
  }
  document.getElementById('addBtn').addEventListener('click', function () { addToCart(this); });
  document.getElementById('detailAddBtn').addEventListener('click', function () { addToCart(this); });
  var drawer = document.getElementById('drawer');
  var drawerMask = document.getElementById('drawerMask');
  function openDrawer(on) {
    drawer.classList.toggle('on', on);
    drawerMask.classList.toggle('on', on);
  }
  document.getElementById('openDrawerBtn').addEventListener('click', function () { openDrawer(true); });
  document.getElementById('closeDrawer').addEventListener('click', function () { openDrawer(false); });
  drawerMask.addEventListener('click', function () { openDrawer(false); });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && drawer.classList.contains('on')) openDrawer(false);
  });

  // ── 布局过渡（FLIP）──
  var layoutGrid = document.getElementById('layoutGrid');
  document.getElementById('layoutToggle').addEventListener('click', function () {
    var first = Array.prototype.map.call(layoutGrid.children, function (el) { return el.getBoundingClientRect(); });
    layoutGrid.classList.toggle('list');
    var last = Array.prototype.map.call(layoutGrid.children, function (el) { return el.getBoundingClientRect(); });
    Array.prototype.forEach.call(layoutGrid.children, function (el, i) {
      var dx = first[i].left - last[i].left, dy = first[i].top - last[i].top;
      if (!dx && !dy) return;
      el.animate([{ transform: 'translate(' + dx + 'px,' + dy + 'px)' }, { transform: 'none' }], { duration: 360, easing: 'cubic-bezier(.16,1,.3,1)' });
    });
  });

  // ── 折叠展开 ──
  document.querySelectorAll('.acc-btn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var item = btn.parentElement;
      var open = item.classList.toggle('open');
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
  });

  // ── 骨架屏 ──
  var skCard = document.getElementById('skCard');
  var skTimer = null;
  function skReplay() {
    if (skTimer) clearTimeout(skTimer);
    skCard.classList.add('is-loading');
    skTimer = setTimeout(function () { skCard.classList.remove('is-loading'); }, 1400);
  }
  document.getElementById('skReplay').addEventListener('click', skReplay);
  skReplay();

  // ── 弹窗 ──
  var specDialog = document.getElementById('specDialog');
  document.getElementById('openSpecBtn').addEventListener('click', function () {
    if (specDialog.showModal) specDialog.showModal(); else specDialog.setAttribute('open', '');
  });
  document.getElementById('closeSpecBtn').addEventListener('click', function () {
    if (specDialog.close) specDialog.close(); else specDialog.removeAttribute('open');
  });
  specDialog.addEventListener('click', function (e) { if (e.target === specDialog && specDialog.close) specDialog.close(); });

  // ── 错误反馈 ──
  var errorForm = document.getElementById('errorForm');
  var emailInput = document.getElementById('emailInput');
  var formMsg = document.getElementById('formMsg');
  errorForm.addEventListener('submit', function (e) {
    e.preventDefault();
    var v = emailInput.value.trim();
    var ok = /^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(v);
    errorForm.classList.remove('is-error', 'is-ok');
    void errorForm.offsetWidth;
    if (!ok) {
      errorForm.classList.add('is-error');
      formMsg.textContent = v ? '邮箱格式不对，请按 name@example.com 的格式填写。' : '请先填写邮箱，例如 name@example.com。';
      emailInput.focus();
      return;
    }
    errorForm.classList.add('is-ok');
    formMsg.textContent = '已提交订阅 ✓（演示：错误消失，红色描边与抖动停止）';
  });
  emailInput.addEventListener('input', function () {
    if (emailForm.classList.contains('is-error')) {
      errorForm.classList.remove('is-error');
      formMsg.textContent = '格式错误已修正，可以重新提交。';
    }
  });

  // ── 页面转场 ──
  var homePage = document.getElementById('homePage');
  var aboutPage = document.getElementById('aboutPage');
  function switchPage(showAbout) {
    homePage.classList.toggle('hidden', showAbout);
    aboutPage.classList.toggle('hidden', !showAbout);
    if (!showAbout) {
      // 保证首页重新计算尺寸与光标坐标
      buildDots();
    }
  }
  document.getElementById('pageSwitchBtn').addEventListener('click', function () {
    withTransition(function () { switchPage(true); });
  });
  document.getElementById('pageBackBtn').addEventListener('click', function () {
    withTransition(function () { switchPage(false); });
  });
  // 标签指示器初始位置
  requestAnimationFrame(function () {
    var first = infoTabs.querySelector('button.on');
    if (first) moveIndicator(first);
  });

  // ── 26 个名字速查 ──
  var namesGrid = document.getElementById('namesGrid');
  var namesSearch = document.getElementById('namesSearch');
  function renderNames() {
    var q = namesSearch.value.trim().toLowerCase();
    namesGrid.innerHTML = '';
    ITEMS.filter(function (it) {
      if (!q) return true;
      return [it.name, it.en, it.desc, it.say, it.params, it.keywords].join(' ').toLowerCase().indexOf(q) >= 0;
    }).forEach(function (it) {
      var card = document.createElement('article');
      card.className = 'name-card';
      var head = document.createElement('header');
      var box = document.createElement('div');
      var b = document.createElement('b'); b.textContent = it.name;
      var em = document.createElement('em'); em.textContent = it.en + ' · ' + it.group;
      box.appendChild(b); box.appendChild(em);
      var btn = document.createElement('button'); btn.type = 'button'; btn.textContent = '复制说法';
      btn.addEventListener('click', function () {
        var text = it.say || it.name;
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).catch(function () {});
        btn.textContent = '已复制';
        setTimeout(function () { btn.textContent = '复制说法'; }, 1200);
      });
      head.appendChild(box); head.appendChild(btn);
      var p = document.createElement('p'); p.textContent = it.desc;
      var code = document.createElement('code'); code.textContent = it.params + ' · ' + it.keywords;
      card.appendChild(head); card.appendChild(p); card.appendChild(code);
      namesGrid.appendChild(card);
    });
  }
  namesSearch.addEventListener('input', renderNames);
  renderNames();
</script>
</body>
</html>`;
}

/** 自包含 HTML 封面 */
const COVER_HTML = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><style>
html,body{margin:0;height:100%;overflow:hidden;background:#0d0d0c;font-family:"PingFang SC","Microsoft YaHei",system-ui,sans-serif;color:#f2f0ea}
.bg{position:fixed;inset:0;background:radial-gradient(circle at 18% 24%,rgba(215,255,63,.16),transparent 42%),radial-gradient(circle at 82% 78%,rgba(58,91,255,.2),transparent 44%)}
.wrap{position:relative;height:100%;display:grid;place-items:center;padding:5%}
.card{width:min(92%,640px);height:min(84%,470px);border-radius:26px;border:1px solid #2f2e2a;background:linear-gradient(150deg,#1c1c19,#0b0b0a);box-shadow:0 30px 70px -30px rgba(0,0,0,.9);padding:5.8% 6.4%;display:flex;flex-direction:column;justify-content:center;gap:2vmin;position:relative;overflow:hidden}
.card::before{content:"";position:absolute;left:-10%;right:-10%;top:38%;height:26vmin;background:linear-gradient(90deg,transparent,rgba(215,255,63,.06),transparent);transform:rotate(-8deg);pointer-events:none}
.kicker{font-family:ui-monospace,Consolas,monospace;font-size:1.45vmin;letter-spacing:.14em;color:#8d8b82;font-weight:700}
h1{margin:0;font-size:6vmin;line-height:1.05;letter-spacing:-.04em}
h1 em{font-style:normal;color:#d7ff3f}
.sub{margin:0;font-size:1.95vmin;line-height:1.5;color:#b3b0a6}
.groups{display:flex;flex-wrap:wrap;gap:1vmin;margin-top:.6vmin}
.groups span{font-size:1.35vmin;padding:.5vmin 1vmin;border:1px solid #35342f;border-radius:999px;background:#1c1c19;color:#c9c6bc}
.groups b{color:#d7ff3f;font-weight:600;margin-right:.4vmin}
.demo-strip{display:grid;grid-template-columns:repeat(3,1fr);gap:1.2vmin;margin-top:.8vmin}
.demo{height:8vmin;border-radius:1.4vmin;border:1px solid #34332e;background:#181816;display:grid;place-items:center;position:relative;overflow:hidden;font-size:1.35vmin;color:#c9c6bc}
.demo i{position:absolute;width:2.2vmin;height:2.2vmin;border-radius:50%;border:1px solid #d7ff3f;animation:ring 2.2s ease-out infinite}
.demo.c2 i{width:1vmin;height:1vmin;background:#3a5bff;border:0;animation:ripple 1.6s ease-out infinite}
.demo.c3 i{border-radius:4px;width:2.8vmin;height:2.8vmin;border:0;background:#d7ff3f;animation:drop 2s cubic-bezier(.34,1.56,.64,1) infinite}
.foot{display:flex;justify-content:space-between;font-family:ui-monospace,Consolas,monospace;font-size:1.25vmin;color:#7d7a71}
@keyframes ring{0%{transform:scale(.4);opacity:1}100%{transform:scale(2.2);opacity:0}}
@keyframes ripple{0%{transform:scale(.3);opacity:.9}100%{transform:scale(5);opacity:0}}
@keyframes drop{0%,100%{transform:translateY(-1.4vmin)}50%{transform:translateY(1.4vmin)}}
@media (prefers-reduced-motion:reduce){.demo i{animation:none}}
</style></head><body><div class="bg"></div><div class="wrap"><div class="card"><div class="kicker">MOTION ATLAS · 03 · POINTER &amp; CLICK</div><h1>鼠标一碰一按，<br><em>26 个</em> 网页动效名字</h1><p class="sub">看完能叫出网页上鼠标一碰、手一点就有反应的 26 个动效名字，跟 AI 说一句就能做出来。</p><div class="groups"><span><b>01</b>鼠标一碰</span><span><b>02</b>指针</span><span><b>03</b>卖点卡片</span><span><b>04</b>挑版本</span><span><b>05</b>看详情</span><span><b>06</b>加购物袋</span><span><b>07</b>页尾和结账</span></div><div class="demo-strip"><div class="demo c1"><i></i>光标 / 涟漪</div><div class="demo c2"><i></i>指针响应</div><div class="demo c3"><i></i>弹簧反馈</div></div><div class="foot"><span>26 NAMES · 7 GROUPS</span><span>泊舟的AI思考 · 第 10 集</span></div></div></div></body></html>`;

export { SCREENSHOTS, SHOTS, GLOSSARY_ITEMS, readShot, buildHtmlDemo, COVER_HTML };

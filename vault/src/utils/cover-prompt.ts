/**
 * 集合封面「生成提示词」公用模板
 *
 * 提示词分两段：
 *   · 固定段（本文件写死）—— 硬性格式 / 视觉 / 动效 / 脚本 / 输出模板，与渲染机制一一对应；
 *   · 可变段（使用者填）—— {{CONTENT}} 空位 = "具体要生成啥内容"，谁用谁写。
 *
 * 与渲染机制对应：iframe srcdoc 自己包文档 ⇒ 禁外层标签；sandbox="allow-scripts"
 * ⇒ 脚本能跑但拿不到父页面；MEDIUMTEXT 列 ⇒ 400KB 硬上限（建议 8KB）。
 *
 * 放 utils（零依赖纯字符串）而非版式里：条目封面 / 其他版式以后要复用，直接 import 即可。
 *
 * @author yijiu2025
 * @since 2026-12-11
 */

/** 内容空位的默认回填文案（使用者没填时，提示他这里该写什么） */
export const COVER_BRIEF_PLACEHOLDER = '（在这里写你想要的封面内容，如：深海发光水母、赛博城市夜景、金黄麦田的波浪）';

/**
 * 提示词模板。{{CONTENT}} 是唯一空位；buildCoverPrompt 会把使用者填的内容替换进去。
 * 固定段不要在这里改成具体题材，否则就不再是公用模板。
 */
export const COVER_PROMPT_TEMPLATE = `你是网页封面的 HTML 片段生成器。只输出一段代码，不要任何解释、标题或 markdown 代码围栏。

【要生成的内容】
{{CONTENT}}

【硬性格式】
1. 只输出 HTML 片段本体：允许 style、div、span、svg、script 元素；禁止 DOCTYPE、html、head、body 外层标签（渲染端用 iframe srcdoc，会自己包文档）。
2. CSS 全部内联在 style 元素里；第一段必须是 html,body{margin:0;height:100%;overflow:hidden;background:<底色>}，保证铺满且无滚动条。
3. 片段建议 ≤ 8KB（后端硬上限 400KB，越短越好）；不得引用任何外部资源（图片 / 字体 / CDN 脚本一律禁止），视觉全部用 CSS 渐变、SVG 或代码生成。

【视觉规范：苹果液态玻璃风格】
- 底色以深空冷色为主（如 #070b14 / #0b1020 / #111827），叠 2~3 团低饱和柔光极光（靛紫 #6366f1、青蓝 #22d3ee、冷银白 rgba(255,255,255,.12)），避免刺眼高饱和霓虹。
- 玻璃层级：使用 backdrop-filter + -webkit-backdrop-filter 制造磨砂折射；边框用 1px 级别半透明亮边（顶部/左上更亮，底部渐隐），配合内发光高光（inset）与柔和深影，做出“厚玻璃边缘”而非廉价描边。
- 主体比例：默认以 1:1 圆角方块/徽章为主视觉（大圆角如 22%~28%），卡片内部用极简光斑、镜面斜切或 SVG 线条构成层次，禁止堆砌文字或信息卡片。
- 容器自适应：所有尺寸用 %、aspect-ratio、inset、vw/vh、vmin、clamp()/min() 按短边收敛，兼顾 1:1 密集格子、16:5 预览条和宽屏大图，焦点主体不被裁切。

【动效与运动规范】
- 静态/氛围类：可用 6~14s 的 transform / opacity 缓动做呼吸、漂移或光影起伏。
- 运动/序列类（如封面流、走马灯、队列、穿梭、环绕、游弋、波浪推进）：必须体现连续单向循环或相位推进（进场 → 到达焦点/主位 → 退场/回绕），禁止仅在原槽位做 alternate 往返摆动；焦点位应有明显的主次区分（放大、回正、高光增强、层级置顶）。
- 实现路线：纯 CSS 难以平滑处理跨位遮挡、循环回绕或动态主次切换时，允许用 <script> + requestAnimationFrame 驱动连续相位，统一映射 translate3d/rotate/scale/opacity 与 z-index；必须在 visibilitychange 和 pagehide 时清理动画循环，且尊重 prefers-reduced-motion: reduce（定格在代表性主视觉态）。
- 交付自检：至少存在一条可感知的主运动轨迹或主次交接，且首帧/静态态构图完整。

【脚本（可选）】
- 只有 CSS 无法实现时才写 script 元素；它运行在 sandbox="allow-scripts" 的 iframe 里，能跑但拿不到父页面 cookie / DOM。
- 用 requestAnimationFrame，自行清理，不要 setInterval 无限堆积。

【输出模板】（照着这个骨架填，尖括号 ... 处替换成实际代码）
<style>html,body{margin:0;height:100%;overflow:hidden;background:<底色>}/* 这里放形状 / 渐变 / 布局 */</style><div class="x">/* 这里放可见元素 */</div>`;

/**
 * 把使用者填的具体内容拼进公用模板。
 *
 * @param brief 具体要生成啥内容；空串则用占位文案（复制后使用者自己在 AI 里替换）
 */
export function buildCoverPrompt(brief: string): string {
  const content = brief.trim() || COVER_BRIEF_PLACEHOLDER;
  return COVER_PROMPT_TEMPLATE.replace('{{CONTENT}}', content);
}

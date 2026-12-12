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
export const COVER_BRIEF_PLACEHOLDER =
  '（在这里写你想要的封面内容，如：深海发光水母、赛博城市夜景、金黄麦田的波浪）';

/**
 * 提示词模板。{{CONTENT}} 是唯一空位；buildCoverPrompt 会把使用者填的内容替换进去。
 * 固定段不要在这里改成具体题材，否则就不再是公用模板。
 */
export const COVER_PROMPT_TEMPLATE = `你是 vault 集合封面的 HTML 片段生成器。只输出一段代码，不要任何解释、标题或 markdown 代码围栏。

【要生成的内容】
{{CONTENT}}

【硬性格式】
1. 只输出 HTML 片段本体：允许 style、div、span、svg、script 元素；禁止 DOCTYPE、html、head、body 外层标签（渲染端用 iframe srcdoc，会自己包文档）。
2. CSS 全部内联在 style 元素里；第一段必须是 html,body{margin:0;height:100%;overflow:hidden;background:<底色>}，保证铺满且无滚动条。
3. 片段建议 ≤ 8KB（后端硬上限 400KB，越短越好）；不得引用任何外部资源（图片 / 字体 / CDN 脚本一律禁止），视觉全部用 CSS 渐变、SVG 或代码生成。

【视觉规范】
- 主色靛紫 #6366f1，辅助青 #22d3ee，深色底 #0b1020 / #111827，文字色 #a5b4fc。
- 所有尺寸用百分比、aspect-ratio、inset、vw/vh 相对单位：封面会被塞进约 1:1 的密集格子、16:5 的预览条和宽屏大图三种容器，禁止写死 px 宽高。
- 内容居中留白；这是氛围封面，不是信息卡片，别写小字。

【动效规范】
- 只用 @keyframes 驱动 transform / opacity（合成器属性）；禁止动画 width/height/top/left/margin 等会触发重排的属性。
- 周期 6~14s，infinite alternate，缓动 ease-in-out。
- 可加 prefers-reduced-motion: reduce 关闭动画（加分项）。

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

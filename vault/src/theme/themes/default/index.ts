/**
 * 默认主题包：珍珠玻璃 —— **包定义**
 *
 * 一个包 = 一种版式（2026-09-26 定案）。藏宝阁只交付这一套设计：
 *   · `standard/` 桌面端：四个页面的版式
 *   · `mobile/`   手机端：转发 standard 的实现（版式只靠 CSS 断点适配窄屏，
 *                 复制一份 DOM 只会多一个漂移点 —— 与 oauth21 的 mini 转发同法）
 *
 * [!] 包名与后台（`scaffold/src/theme/themes/default`，meta.name 也是「珍珠玻璃」）
 *    刻意同名：这不是巧合也不是撞名 —— 同一套产品里两个前端必须是一套视觉语言。
 *    配色 token 逐项对齐后台 `default/standard/admin/colors/{white,black}`，
 *    版式仍归藏宝阁自己（列表 + 卡片，不是后台的侧栏 + 表格）。
 *
 * [!] 配色只声明在**壳页** `library` 下：四个页面共用一个配色作用域
 *    （内容页 `<ThemeView scope="inherit">`）。这是本仓既有约定（scaffold 的
 *    `admin` 页同款）：给每个内容页都造一份 colors，等于四份重复的 token 表。
 *
 * @author yijiu2025
 * @since 2026-12-07
 */
import type { MauthThemePackage } from 'skinsuite';

export default {
  meta: {
    id: 'default',
    name: '珍珠玻璃',
    // [!] 这里曾经写「蓝色作主操作」+ `#236de9`，是主色改成靛紫（`#6366f1`）之前的残留。
    //    包级 meta 只影响主题选择器上的预览色块，不会让页面出错，所以最容易一直错下去。
    description: '柔和灰白底 + 克制的玻璃浮层 + 细边线，靛紫作主操作',
    preview: { primary: '#6366f1', accent: '#58a021' }
  }
} satisfies MauthThemePackage;

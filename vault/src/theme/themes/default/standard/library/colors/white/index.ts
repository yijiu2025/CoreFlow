/**
 * 「珍珠白」配色 —— 桌面端 · 壳页（library）
 *
 * 浅底 + 深字，自带底色（不借明暗档）。本套是默认配色（`DEFAULT_THEME_COLOR`）。
 *
 * [!] **主色是靛紫（indigo），不再与后台同色。** 这一版按设计稿改的：
 *    三张稿（顶栏 / 品类行 / 侧栏）的主色实心块采样都是 `#6366f1`，CTA 渐变
 *    `#6665f1 → #875cf5`，顶栏按钮 `#4f46e5`。上一版跟后台「珍珠玻璃」共用蓝色
 *    `#236de9`，那是我自己的对齐决定，不是需求 —— 设计稿的色相才是判据。
 *
 *    但**中性色（canvas / surface / text / border）仍与后台逐项对齐**
 *    （`scaffold/src/theme/themes/default/standard/admin/colors/white`）：
 *    挨着看两个前端时，底色差一档比主色差一个色相更容易被察觉。只换主色，
 *    不动底子。
 *
 * token 只写**颜色与几何**，不写 `--mauth-pad-*` / `--mauth-control-h` 这类会被
 * 断点下调的值（tokens 是 html 上的 inline style，优先级高于媒体查询，写死会废掉
 * 矮屏适配）。
 *
 * 三个新增 token 的用途，别拿去做别的事：
 *   · `--mauth-primary-2` —— **只给渐变第二端**（侧栏底部「新建入库」按钮、
 *     顶栏与登录页的品牌标记）。
 *     单独给一个 token 而不是在 CSS 里 `color-mix(主色, 某个紫)`：写死色值就废了
 *     深色配色（深底要提亮，见 `colors/black`）。
 *   · `--mauth-warn` —— 会员等级徽章（设计稿那个橙色 `Lv.50`）。浅色下用深琥珀
 *     保证对比度，深色下用浅琥珀。
 *   · `--mauth-primary-weak` —— **不要新增**。需要主色淡底一律
 *     `color-mix(in srgb, var(--mauth-primary) N%, transparent)`。
 *
 * @author yijiu2025
 * @since 2026-12-07
 */
import type { MauthThemeColor } from 'skinsuite';

export default {
  meta: {
    id: 'white',
    name: '珍珠白',
    description: '浅色底 + 深色字：柔和灰白画布 + 白表面，靛紫作主操作',
    preview: { primary: '#6366f1', accent: '#58a021' },
    author: 'vault'
  },
  tone: 'light',
  tokens: {
    '--mauth-canvas': '#f6f8f7',
    '--mauth-bg': '#f6f8f7',
    '--mauth-surface': '#ffffff',
    '--mauth-surface-2': '#fbfcfc',
    '--mauth-surface-3': '#f2f5f4',
    '--mauth-text': '#101418',
    '--mauth-text-mid': '#596368',
    '--mauth-text-faint': '#99a2a5',
    '--mauth-border': 'rgba(46, 58, 62, 0.09)',
    '--mauth-border-strong': 'rgba(46, 58, 62, 0.13)',
    '--mauth-primary': '#6366f1',
    '--mauth-primary-fg': '#ffffff',
    '--mauth-primary-2': '#875cf5',
    '--mauth-accent': '#58a021',
    '--mauth-danger': '#e0443b',
    '--mauth-warn': '#b45309',
    /* 圆角刻度对齐后台的 sm / md（12 / 16）：vault 只用这两档 */
    '--mauth-radius': '16px',
    '--mauth-radius-sm': '12px',
    '--mauth-shadow-color': 'rgba(16, 20, 24, 0.10)'
  }
} satisfies MauthThemeColor;

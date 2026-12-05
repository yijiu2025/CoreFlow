/**
 * 珍珠玻璃 · 星空（star） —— 手机端 / 后台壳（侧栏 / 顶栏 / 内容区）
 *
 * 路径 `themes/default/mobile/admin/colors/star/` 是**配色**：只换颜色 / 圆角 / 背景图，不动 DOM。
 *
 * === 这份表是**本配色专属**的，不引用任何共享色表（与 oauth21 同构）===
 * 改这里只影响「这个包 × 这个设备 × 这个页面 × 这个配色」；要另一种版式才新建包，
 * 只换颜色就加一个配色目录（`colors/<id>/`）—— 两者不要混（包 = 布局，配色 = 搭配）。
 *
 * 分两层：
 *   · **基础层**（底色 / 文字四档 / 语义色 / 描边 / 圆角）
 *   · **组件层**（`--mauth-nav-*` / `--mauth-panel-bg` / `--mauth-tag-*` …）
 *     想只改侧栏、只改标签、只改弹窗底色，动组件层那一行，别去动基础层。
 *
 * 🔴 值只能是单值（hex / rgb(a) / hsl(a) / px / % / var(--mauth-*) / 少数关键字）——
 *    skinsuite 注入前有白名单校验。**背景图不属于 token**，写在同目录的 `theme.scss`。
 *
 * @author yijiu2025
 * @since 2026-11-15
 */
import type { MauthThemeColor } from 'skinsuite';

export default {
  meta: {
    id: 'star',
    name: '星空',
    description: '深蓝夜空 + 壁纸背景，半透明面板浮在星野上',
    author: 'console'
  },
  tone: 'dark',
  tokens: {
    /*
     * 🔴 表面类键必须是**不透明实色**。
     *
     * glass 组件会在 `bridge.css` 里再叠一层 `color-mix(in srgb, var(--mauth-surface) 62%/86%,
     * transparent)`。若 surface 本身带 alpha，两者相乘：0.72 × 0.62 ≈ **0.45** —— 背景（壁纸 /
     * 下层内容）透出来，卡片上文字的对比度就不可控了。写成实色后，半透明只由 bridge 那一层
     * 决定（62% / 86%），既保住玻璃通透感，又让对比度可算。
     *
     * 仍保留半透明的只有三类：**玻璃镀铬层**（nav / topbar / tabbar —— 它们配 backdrop-filter
     * 做折射，刻意要透）、**遮罩与叠加层**（overlay / hover / press / row-hover）、**柔色块与描边**
     * （*-soft / tag-*-bg / border*）。Toast 的 plate-bg 保持 0.9（四套配色一致，够高）。
     */
    '--mauth-bg': '#0a1020',
    '--mauth-surface': '#141c30',
    '--mauth-surface-2': '#1c263e',
    '--mauth-hover': 'rgba(140, 170, 255, 0.1)',
    '--mauth-press': 'rgba(140, 170, 255, 0.16)',
    '--mauth-overlay': 'rgba(4, 8, 18, 0.72)',
    '--mauth-plate-bg': 'rgba(21, 24, 26, 0.9)',
    '--mauth-plate-ink': '#f2f5f4',
    '--mauth-text': '#eef3ff',
    '--mauth-text-mid': '#aab8d8',
    '--mauth-text-soft': '#8b99bb',
    '--mauth-text-faint': '#71809f',
    '--mauth-primary': '#7fb0ff',
    '--mauth-primary-hover': '#a1c6ff',
    '--mauth-primary-soft': 'rgba(127, 176, 255, 0.18)',
    '--mauth-tint': '#7fb0ff',
    '--mauth-on-primary': '#101418',
    '--mauth-success': '#8fd45a',
    '--mauth-success-soft': 'rgba(143, 212, 90, 0.16)',
    '--mauth-danger': '#ff7a70',
    '--mauth-danger-soft': 'rgba(255, 122, 112, 0.16)',
    /* 提醒色：此前三个弹窗写死 #f59e0b，深色下偏刺眼且不跟配色 */
    '--mauth-warning': '#f0b453',
    '--mauth-warning-soft': 'rgba(240, 180, 83, 0.16)',
    '--mauth-focus': 'rgba(127, 176, 255, 0.9)',
    '--mauth-border': 'rgba(150, 180, 255, 0.16)',
    '--mauth-border-strong': 'rgba(150, 180, 255, 0.26)',
    '--mauth-radius-xs': '8px',
    '--mauth-radius-sm': '12px',
    '--mauth-radius-md': '14px',
    '--mauth-radius-lg': '18px',
    '--mauth-radius-xl': '24px',
    '--mauth-fs-display-m': '24px',
    '--mauth-track-eyebrow': '0.14em',
    '--mauth-cat-1-bg': 'rgba(246, 231, 196, 0.16)',
    '--mauth-cat-1-ink': '#e6cf94',
    '--mauth-cat-2-bg': 'rgba(215, 231, 251, 0.16)',
    '--mauth-cat-2-ink': '#a8caf5',
    '--mauth-cat-3-bg': 'rgba(228, 220, 247, 0.16)',
    '--mauth-cat-3-ink': '#c6b6ee',
    '--mauth-cat-4-bg': 'rgba(247, 220, 225, 0.16)',
    '--mauth-cat-4-ink': '#efb3bf',
    '--mauth-cat-5-bg': 'rgba(216, 240, 220, 0.16)',
    '--mauth-cat-5-ink': '#a9ddb6',
    '--mauth-nav-bg': 'rgba(10, 16, 32, 0.52)',
    '--mauth-nav-ink': '#aab8d8',
    '--mauth-nav-active-bg': 'rgba(127, 176, 255, 0.2)',
    '--mauth-topbar-bg': 'rgba(10, 16, 32, 0.4)',
    '--mauth-panel-bg': '#121a2e',
    '--mauth-table-head-bg': '#1a243c',
    '--mauth-table-row-hover': 'rgba(140, 170, 255, 0.1)',
    /* 工作台：只作用于后台工作台（脉搏卡 / 成功率 / 最近登录 / 常用入口），默认跟着主色走 */
    '--mauth-dash-rate': 'var(--mauth-primary)',
    '--mauth-dash-ring': 'var(--mauth-primary)',
    '--mauth-dash-chip-bg': 'var(--mauth-primary-soft)',
    '--mauth-dash-chip-ink': 'var(--mauth-primary)',
    '--mauth-dash-today': 'var(--mauth-primary)',

    '--mauth-btn-bg': '#161e34',
    '--mauth-input-bg': '#0e1526',
    '--mauth-modal-bg': '#121a2e',
    '--mauth-tabbar-bg': 'rgba(26, 36, 60, 0.6)',
    '--mauth-tab-active-bg': '#283654',
    '--mauth-tag-bg': 'rgba(255, 255, 255, 0.06)',
    '--mauth-tag-ink': '#a8b3b1',
    '--mauth-tag-ok-bg': 'rgba(143, 212, 90, 0.16)',
    '--mauth-tag-ok-ink': '#8fd45a',
    '--mauth-tag-off-bg': 'rgba(255, 122, 112, 0.16)',
    '--mauth-tag-off-ink': '#ff7a70',
    '--mauth-tag-info-bg': 'rgba(110, 168, 255, 0.16)',
    '--mauth-tag-info-ink': '#6ea8ff',
    /* 开关：轨道 / 开态 / 滑块分开，便于单独调（此前开态写死成成功色，不跟主题） */
    /*
     * 滑块必须不透明：半透明会透出轨道色，开关看起来像"没选中"。
     */
    '--mauth-switch-track': 'rgba(238, 243, 255, 0.16)',
    '--mauth-switch-on': '#8fd45a',
    '--mauth-switch-knob': '#141c30'
  }
} satisfies MauthThemeColor;

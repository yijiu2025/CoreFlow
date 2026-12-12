/**
 * 「石墨夜」配色 —— 桌面端 · 壳页（library）
 *
 * 深底 + 浅字，自带底色。选黑就是黑底，与系统明暗偏好无关（每套配色自带完整外观）。
 *
 * [!] 主色跟着 `colors/white` 走同一个色相（靛紫），**不是**把浅色主色直接搬过来：
 *    `#6366f1` 在近黑底上会糊成一团、正文对比度掉到 4:1 以下。这里提亮到
 *    `#818cf8`（indigo-400 档），渐变第二端 `#a78bfa`。
 *    中性色仍与后台 `scaffold/.../admin/colors/black`（「石墨夜」）对齐 —— 只换主色。
 *
 * [!] `--mauth-primary-fg` 是**主色块上的字**：主色提亮后必须用深字，
 *    浅色主色 + 白字在深色配色里会变成一团看不清的亮斑。
 *
 * @author yijiu2025
 * @since 2026-12-07
 */
import type { MauthThemeColor } from 'skinsuite';

export default {
  meta: {
    id: 'black',
    name: '石墨夜',
    description: '深色底 + 浅色字：近黑画布 + 石墨表面，靛紫提亮作主操作',
    preview: { primary: '#818cf8', accent: '#8fd45a' },
    author: 'vault'
  },
  tone: 'dark',
  tokens: {
    '--mauth-canvas': '#0f1214',
    '--mauth-bg': '#0f1214',
    '--mauth-surface': '#161a1d',
    '--mauth-surface-2': '#1b2024',
    '--mauth-surface-3': '#212830',
    '--mauth-text': '#eef2f1',
    '--mauth-text-mid': '#a8b3b1',
    '--mauth-text-faint': '#6f7b79',
    '--mauth-border': 'rgba(255, 255, 255, 0.1)',
    '--mauth-border-strong': 'rgba(255, 255, 255, 0.16)',
    '--mauth-primary': '#818cf8',
    '--mauth-primary-fg': '#101418',
    '--mauth-primary-2': '#a78bfa',
    '--mauth-accent': '#8fd45a',
    '--mauth-danger': '#ff7a70',
    '--mauth-warn': '#fbbf24',
    /* 圆角刻度对齐后台的 sm / md（12 / 16）：vault 只用这两档 */
    '--mauth-radius': '16px',
    '--mauth-radius-sm': '12px',
    '--mauth-shadow-color': 'rgba(0, 0, 0, 0.5)'
  }
} satisfies MauthThemeColor;

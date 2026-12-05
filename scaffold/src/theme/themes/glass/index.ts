/**
 * 苹果玻璃主题包（glass）—— 包定义
 *
 * === 定位 ===
 * 手机端「苹果 Liquid Glass」统一版式：半透明玻璃卡 + 高光描边 + 固定彩色光斑底。
 * 与口袋版（pocket，微信 cell 风格）并存、互不干扰 —— 换包即换整套 DOM 语言；
 * 只换颜色不换布局的属于同包下的配色（`colors/<id>/`），不要混。
 *
 * === 目录 ===
 *   `mobile/admin/index.vue`        玻璃壳：吸顶玻璃导航 + 悬浮胶囊 TabBar + 光斑舞台
 *   `mobile/admin/glass/*.css`      **统一组件样式层**（全站唯一真相）：
 *                                    页头 / 搜索栏 / 玻璃卡 / 列表 / 表格 / 按钮 / 标签 / 分段 / 空态
 *                                    所有手机业务页共用同一套，位置、间距、圆角不再各写各的
 *   `mobile/admin/pages/*`          本包专属三根页（首页 / 发现 / 我），TabBar 带过来
 *   `mobile/<页面>/index.vue`       其余业务页**转发到 default 版式**，由统一样式层换皮；
 *                                    业务 DOM 不复制（复制 = 两份事实必漂移）
 *   `mobile/<壳页>/colors/*`        配色：白 / 黑 / 星夜 / 岛屿米
 *
 * 🔴 内容页用 `scope="inherit"`：配色继承 admin 壳，故本包只在 admin / login 两个壳页
 *    声明配色；`<页面>/colors/` 空目录是故意的，不要给内容页补配色（会开新作用域把壳 token 顶掉）。
 *
 * 🔴 `pages/` 必须放在 `<设备>/<页面>/` 之下（构建期按 包/设备/页面 三段下降）。
 *
 * 切换：`?th=glass`，或「我 → 界面风格」（落本地，下次启动恢复）。
 *
 * @author yijiu2025
 * @since 2026-12-04
 */
import type { MauthThemePackage } from 'skinsuite';

export default {
  meta: {
    id: 'glass',
    name: '苹果玻璃',
    description: '手机端统一玻璃版式：光斑舞台 + 半透明卡片 + 吸顶导航 + 悬浮胶囊 TabBar',
    preview: { primary: '#0a84ff', accent: '#0a84ff' }
  },
  coverage: {
    devices: ['mobile'],
    pages: ['admin', 'login']
  }
} satisfies MauthThemePackage;

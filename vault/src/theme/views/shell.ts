/**
 * 应用外壳「版式契约」（page: shell）—— 宿主 ⇄ 壳版式之间的唯一接口
 *
 * === 职责划分（改壳前必读）===
 * ```
 * AppShell.vue（路由父布局）  宿主：判设备 / 拉会话 / 备 ctx / 提供子路由出口
 *        │ ctx（= 本文件的 ShellViewContext）
 *        ▼
 * theme/themes/<包>/<设备>/shell/index.vue
 *                                      版式：桌面顶栏 / 手机导航（形态由版式自定）
 * ```
 *
 * 宿主里**不出现**顶栏 / 导航 / 账号卡的 DOM 与样式 —— 那些是版式，住在主题包里。
 * 桌面与手机是两套版式（`standard` 顶栏 / `mobile` 导航），由 `<ThemeView :device>` 自动选。
 * 宿主只回答"数据从哪来、点了去哪"，版式只回答"长什么样、哪些纯展示开关"。
 *
 * 🔴 **导航形态不进契约**：宿主只给通用数据（`routeName` / `title` / `nav` / 跳转回调），
 *    不预设"手机有几档 tab、什么算 tab 根页、谁高亮"——那些是手机版式自己的设计，
 *    写进宿主就等于把手机版式焊死在公共代码里，重新设计必然要动 AppShell。
 *
 * === 配色作用域为什么不在这里 ===
 * 藏宝阁的 token 只声明在 `library` 页下（壳页）。宿主用 `<ThemeScope page="library">`
 * 锚定配色，壳版式与所有内容页都用 `scope="inherit"` 沿用这套 token —— 给壳单开
 * colors 会让全站 token 被清空（见 library.ts / ThemeView 的 scope 注释）。
 *
 * @author yijiu2025
 * @since 2026-12-12
 */
import { defineThemePage } from 'skinsuite/vue';
import type { Component } from 'vue';

/** 导航项（顶栏 / TabBar 通用的平级入口） */
export interface ShellNavItem {
  name: string;
  label: string;
  to: string;
}

/** 明暗意图的一档（跟随系统 / 明 / 暗） */
export interface ShellModeOption {
  value: string;
  label: string;
}

/**
 * 壳版式上下文（版式只读它）
 *
 * 所有字段都是"宿主算好的结论"或"宿主交给版式的回调"，版式不做二次判断。
 * `reactive` 包装后 getter 保持响应性（同 login.ts 的 getter 形态约定）。
 */
export interface ShellViewContext {
  /** 当前路由 name（页面身份；版式据此自行决定导航形态，宿主不预设任何 tab 结构） */
  routeName: string;
  /** 当前页标题（手机标题栏中间显示） */
  title: string;
  /** 四个平级导航入口（桌面顶栏用） */
  nav: readonly ShellNavItem[];
  /** 当前路由归属的导航项 name（详情页归到 library；上传页不点亮） */
  activeName: string;
  /** 明暗三档 */
  modes: readonly ShellModeOption[];
  /** 当前明暗意图 */
  mode: string;
  /** 账号显示名（浮层里） */
  displayName: string;
  /** 账号名（与昵称不同才显示 @账号名） */
  accountName: string;
  /** 头像地址（空或裂图时版式回落首字） */
  avatar: string;
  /** 无头像时的首字 */
  initial: string;
  /** 邮箱（浮层展示，可空） */
  email: string;
  /** 会员等级名（可空，空则不渲染徽章） */
  memberLevelName: string;
  /** 其余本应用角色名（等级之外） */
  otherRoleNames: string[];
  /** 库归属文案（正常为「藏宝阁」） */
  ownerLabel: string;
  /** 正在退出（退出按钮防连点） */
  loggingOut: boolean;
  /** 跳转导航（版式不 import vue-router，品牌/导航都走这个回调） */
  navigate: (to: string) => void;
  /** 返回上一屏（手机二级页；深链时回填列表页） */
  back: () => void;
  /** 去上传页（顶栏唯一主操作 / 手机悬浮按钮） */
  goCreate: () => void;
  /** 去个人中心（tab=devices 时把设备卡提到第一块） */
  goMe: (tab?: 'devices') => void;
  /** 退出登录（服务端销毁会话后再跳登录） */
  goLogout: () => void;
  /** 切换明暗意图 */
  setMode: (mode: string) => void;
  /** 路由内容组件（版式在 <main> 里渲染它） */
  content: Component;
}

/** 版式组件收到的 props */
export interface ShellViewProps {
  ctx: ShellViewContext;
}

/** 页面域声明（`<ThemeView page="shell">` 依赖它） */
defineThemePage({ page: 'shell' });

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

/**
 * 导航项（顶栏 / TabBar 通用的平级入口）
 *
 * `permission` 可选：标了就按该权限码显隐（/permissions 下发的码表，宿主用
 * `hasPermission` 判定）。未标注的入口对所有登录用户可见。
 *
 * `permissions` 可选：多个权限码任一命中即可见（OR，如集合树 = collection:write 或
 * 创作者 item:write）；与 `permission` 同时声明时任一命中即通过。
 */
export interface ShellNavItem {
  name: string;
  label: string;
  to: string;
  permission?: string;
  permissions?: readonly string[];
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
/**
 * 设置弹窗「账号详情」里的一台设备
 *
 * 只有打码值 maskedId（完整设备码不下发）；id 是行主键，用于下线指令。
 */
export interface ShellAccountDevice {
  id: number;
  maskedId: string;
  ip: string;
  lastActive: string;
  isCurrent: boolean;
}

/**
 * 设置弹窗「个人中心 / 登录设备」二级面板的数据与动作
 *
 * 版式只读它、只调回调；真实的资料读写 / 设备下线都由宿主（AppShell）经 API 完成，
 * 版式不 import 业务 API —— 与整份契约「宿主算数据、版式只渲染」的分层一致。
 */
export interface ShellAccountPanel {
  /** 资料加载中 */
  profileLoading: boolean;
  /** 设备列表加载中 */
  devicesLoading: boolean;
  /** 保存/上传/下线等写操作进行中 */
  busy: boolean;
  /** 错误提示（空串不显示） */
  error: string;
  /** 一次性成功提示（空串不显示） */
  notice: string;
  /** 账号唯一标识（显示用，如豆包号） */
  uid: string;
  /** 昵称草稿（版式 v-model 到输入框） */
  name: string;
  /** 草稿与服务端是否不一致（决定保存按钮是否可用） */
  dirty: boolean;
  /** 头像地址（空 ⇒ 版式画首字） */
  avatarUrl: string;
  /** 无头像时的首字 */
  avatarInitial: string;
  /** 邮箱（只读展示；空则不渲染） */
  email: string;
  /** 本应用登录设备 */
  devices: readonly ShellAccountDevice[];
  /** 进入面板时按需加载资料（幂等，宿主内部去重） */
  loadProfile: () => Promise<void>;
  /** 进入面板时按需加载设备（幂等） */
  loadDevices: () => Promise<void>;
  /** 改昵称草稿（版式输入框 onChange 调它） */
  setName: (value: string) => void;
  /** 保存昵称 */
  saveProfile: () => Promise<void>;
  /** 换头像 */
  pickAvatar: (file: File) => Promise<void>;
  /** 下线一台（行 id） */
  kickDevice: (id: number) => Promise<void>;
  /** 下线除本机外全部 */
  kickOthers: () => Promise<void>;
  /** 清掉一次性提示 */
  clearNotice: () => void;
}

export interface ShellViewContext {
  /** 当前路由 name（页面身份；版式据此自行决定导航形态，宿主不预设任何 tab 结构） */
  routeName: string;
  /** 当前页标题（手机标题栏中间显示） */
  title: string;
  /** 四个平级导航入口（桌面顶栏用） */
  nav: readonly ShellNavItem[];
  /** 当前路由归属的导航项 name（详情页归到 library；上传页不点亮） */
  activeName: string;
  /**
   * 权限判定：按 /permissions 下发的码表匹配（支持 `*` / `xxx:*` 通配）。
   * 版式用它决定入口/按钮显隐；真判定在后端 service 层，显隐不是安全边界。
   */
  hasPermission(code: string): boolean;
  /**
   * 多个权限码任一命中（OR）
   *
   * 入口/按钮按「管理员或对应写码或创作者」显隐时用它；空数组视为无要求。
   */
  hasAnyPermission(codes: readonly string[]): boolean;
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
  /** 会员等级名（后端 /permissions 下发，空则不渲染徽章） */
  memberLevelName: string;
  /** vault 自有会员等级序号（1 普通 / 2 高级 / 3 管理员），不是 IAM rank_level(0-99) */
  memberLevelLv: number;
  /** 徽章色调（后端 memberLevel.tone：warn / secondary / neutral；创作者另用 creator），版式据此上色 */
  memberBadgeTone: string;
  /** 创作者附加身份（持条目写码），与等级正交，可叠加展示 */
  isCreator: boolean;
  /** 会员剩余天数（IAM expire_at 推导）；null=永久/未知，UI 显示「永久」 */
  memberDaysLeft: number | null;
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
  /** 设置弹窗「个人中心 / 登录设备」二级面板的数据与动作 */
  account: ShellAccountPanel;
  /** 路由内容组件（版式在 <main> 里渲染它） */
  content: Component;
}

/** 版式组件收到的 props */
export interface ShellViewProps {
  ctx: ShellViewContext;
}

/** 页面域声明（`<ThemeView page="shell">` 依赖它） */
defineThemePage({ page: 'shell' });

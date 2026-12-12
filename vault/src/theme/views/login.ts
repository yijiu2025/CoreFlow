/**
 * 登录页「版式契约」—— 业务容器 ⇄ 版式之间的唯一接口（**纯类型 + 页面域声明**）
 *
 * === 职责划分（改版式前必读）===
 * ```
 * views/auth/Login.vue                业务容器：SSO 握手 / 绑定会话 / 路由跳转 / 错误分类
 *        │ 传 ctx（= 本文件定义的 LoginViewContext）
 *        ▼
 * theme/themes/<包>/<设备>/login/index.vue
 *                                     版式：只渲染 ctx、只调 ctx 上的回调
 * ```
 *
 * **版式里禁止出现**（违反即等于把登录逻辑复制了一份，两份必然漂移）：
 *   • 任何 `@/api/*` 请求、`useSsoLogin`、`router.replace`、pinia 读写
 *   • 判断"这次失败是不是没权限"（`denied` 已由容器算好）
 *   • iframe 的 `src` 拼接（`loginUrl` 由容器算好，含 client_id、主题参数与随机数）
 * 允许出现：布局、样式、装饰、纯展示用局部状态。
 *
 * === 配色为什么不用自己开一套 ===
 * 外壳 `AppShell.vue` 用 `<ThemeScope page="library">` 锚定配色作用域，登录页与
 * 四个内容页一样用 `scope="inherit"` 沿用这套 token（见 `library.ts` 的文件头）。
 * 给登录页单开 `colors/` 目录只会多一份要与壳页逐项对齐的 token 表。
 *
 * @author yijiu2025
 * @since 2026-12-08
 */
import { defineThemePage } from 'skinsuite/vue';

/**
 * 登录页上下文（版式只读它）
 *
 * 所有字段都是"容器算好的结论"，版式不再做二次判断。
 *
 * [!] 字段全部是 **getter 形态**（容器用 `reactive` + `get`），不是快照：
 *    `loading` 从 true 变 false 时版式必须跟着重绘。传 `{ loading: loading.value }`
 *    会把初值钉死，表现为"骨架永远在"或"错误提示永远不出现"。
 */
export interface LoginViewContext {
  /** iframe 尚未握手完成（`SSO_READY` 未到） */
  loading: boolean;
  /** 已收到 `LOGIN_SUCCESS`、正在换 Cookie / 拉账号 */
  busy: boolean;
  /** 失败文案（空串 = 无错误） */
  errorMessage: string;
  /** 失败是否属于「已认证但没有本应用权限」（403）；决定语气与可用动作 */
  denied: boolean;
  /** iframe 的 src（含 `appName`、可选主题参数、随机数） */
  loginUrl: string;
  /** 是否开发环境（页脚标出来，避免把测试实例当生产） */
  isDev: boolean;
  /**
   * 绑定 iframe 元素
   *
   * 元素在版式里渲染、逻辑在容器里（要拿 `event.source` 与它比对），
   * 所以必须由版式把 ref 交回容器：`<iframe :ref="ctx.bindIframe" … />`。
   */
  bindIframe: (el: unknown) => void;
  /** iframe `load` 回调（启动握手兜底超时） */
  onIframeLoad: () => void;
  /** 重建 iframe（换账号 / 重试） */
  reload: () => void;
}

/** 版式组件收到的 props（与 oauth21 / scaffold 同形：只有 ctx 一个） */
export interface LoginViewProps {
  ctx: LoginViewContext;
}

/** 页面域声明（`<ThemeView page="login">` 依赖它） */
defineThemePage({ page: 'login' });

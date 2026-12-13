/**
 * 设备判定（宿主职责）—— 薄封装
 *
 * 对齐 oauth21 `useRenderDevice` 的形态：路由 query + 视口信号喂给判定纯函数，
 * 词汇合法性由设备模块实例收口（非法值落清单末条）。判定口径保持 vault 现状不变：
 *   1. `?device=mobile|std` 显式锁定；
 *   2. 否则视口宽度 <= 820px（或宽屏 UA 命中手机）→ 手机端；
 *   3. 其余 → 桌面端。
 *
 * 🔴 阈值有两个消费方：`device/resolve/viewport.ts` 的 `MOBILE_MAX_WIDTH` 与
 *    `assets/styles/main.css` 的 `@media (max-width: 820px)`；改一处必须同步另一处。
 *
 * @author yijiu2025
 * @since 2026-12-13（按 oauth21 架构重设计；原 2026-12-07）
 */
import { readonly, type Ref } from 'vue';
import { device } from './devices';

/**
 * 当前渲染设备
 *
 * 依赖设备模块实例内部的 `useRoute()`（调用方须在 setup 上下文）。
 * 返回只读 ref：跨断点翻转 / 换路由自动重判。
 */
export function useRenderDevice(): Readonly<Ref<string>> {
  return readonly(device.useRenderDevice());
}

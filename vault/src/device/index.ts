/**
 * `src/device/` —— 设备模块桶（**机制层**：纯机制，零宿主事实）
 *
 * 结构：
 *   · `types.ts`    契约（HostDeviceVocab / HostDeviceDef / DeviceContainerLoader）
 *   · `tools.ts`    纯工具（ID_RE / pageContainers / lookupContainer）
 *   · `runtime.ts`  装配工厂 `createDeviceModule({ devices })`（词汇校验 + 页面装配）
 *   · `resolve/`    判定纯函数（viewport.ts 视口口径 + render-device.ts 组合判定）
 *
 * 与主题库唯一相遇点：stores/theme.ts 的 `createThemeState({ devices })`（词汇投影）。
 * 宿主事实住 `views/device/devices.ts`（DEVICES + 布线 + 模块实例装配）。
 *
 * @author yijiu2025
 * @since 2026-12-13
 */
export { createDeviceModule } from './runtime';
export type { DeviceModule, DeviceModuleOptions } from './runtime';
export { resolveRenderDevice, fromDeviceQuery } from './resolve/render-device';
export {
  MOBILE_MAX_WIDTH,
  isMobileViewport,
  resolveViewportDevice,
  watchViewport,
  viewportDevice
} from './resolve/viewport';
export type { ViewportDevice } from './resolve/viewport';
export { ID_RE, pageContainers, lookupContainer } from './tools';
export type { DeviceContainerLoader, HostDeviceVocab, HostDeviceInput, HostDeviceDef } from './types';

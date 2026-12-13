/**
 * 「本次访问渲染哪台设备」—— vault 宿主判定纯函数（device 模块 · resolve 层）
 *
 * 对齐 oauth21 `src/device/resolve/render-device.ts` 的优先级结构，vault 的口径保持现状不变：
 *   1. `?device=mobile` / `?device=std` / `?device=standard` 显式锁定（压过一切）；
 *   2. 视口（调用方传 `baseViewportDevice`，口径见同目录 viewport.ts）；
 *   3. 兜底：返回 `'standard'`（vault 的设备清单末条 = 桌面端；判定永远返回具体 id）。
 *
 * 纯函数：所有输入显式传入，无闭包状态、无 import。返回永远是具体设备 id。
 *
 * @author yijiu2025
 * @since 2026-12-13
 */

/** 从 query 取字符串值；非字符串（数组 / 数字 / 缺失）一律当空串 */
function text(query: Record<string, unknown>, key: string): string {
  const value = query[key];
  return typeof value === 'string' ? value : '';
}

/**
 * 解析 URL 里的设备锁定值
 *
 * @param raw `?device=` 的原始值
 * @returns 命中的设备 id（词汇归一：`std` → `standard`），未命中返回 null
 */
export function fromDeviceQuery(raw: unknown): string | null {
  if (raw === 'mobile') return 'mobile';
  if (raw === 'std' || raw === 'standard') return 'standard';
  return null;
}

/**
 * 判定「本次访问渲染哪台设备」
 *
 * @param query 当前路由 query（`route.query`）
 * @param baseViewportDevice 视口底层算出的设备代码（`viewportDevice().value`）
 */
export function resolveRenderDevice(query: Record<string, unknown>, baseViewportDevice: string): string {
  // 1) 一次性锁定（宿主 URL 词汇）：归一后返回，未知 id 由分发器 Map 兜底
  const locked = fromDeviceQuery(text(query, 'device'));
  if (locked) return locked;

  // 2) 视口（viewportDevice 信号已含 ≤820 与 UA 兜底口径）
  if (baseViewportDevice) return baseViewportDevice;

  // 3) 兜底：显式落标准页（不 null、不由库兜底）
  return 'standard';
}

/**
 * 设备判定（宿主业务口径）—— 底层视口信号
 *
 * 对齐 oauth21 `src/device/resolve/viewport.ts` 的分层。vault 的判定口径保持现状不变
 * （单断点、纯宽度判定）：视口宽度 <= 820px → 手机端，其余 → 桌面端。不加 UA 兜底 ——
 * 那会改变「宽窗 + 手机 UA」这一档的既有结果，属于判定行为变更，不在这次架构对齐范围内。
 *
 * 🔴 阈值 `MOBILE_MAX_WIDTH` 有三处消费方，改一处必须同步：
 *   · 本文件（设备判定）
 *   · `assets/styles/main.css` 的 `@media (max-width: 820px)`
 *   · theme 各页版式注释里标注的断点（文档口径）
 *
 * 库不订阅 matchMedia —— 「什么算变了」也是宿主口径。本模块把视口做成模块级响应式信号，
 * 判定纯函数读它，依赖由 computed 自动收集（跨断点翻转即重判）。
 *
 * @author yijiu2025
 * @since 2026-12-13
 */
import { ref } from 'vue';
import type { Ref } from 'vue';

/** 手机端最大宽度（px），与 main.css 的断点一致 */
export const MOBILE_MAX_WIDTH = 820;

/** 视口底层能算出的设备代码 */
export type ViewportDevice = 'standard' | 'mobile';

/** 当前是否应按移动端处理（一次性判定；SSR / 无 window 环境返回 false = 桌面默认） */
export function isMobileViewport(): boolean {
  if (typeof window === 'undefined') return false;
  return window.innerWidth <= MOBILE_MAX_WIDTH;
}

/** 核心视口判定：返回基础视口对应的设备代码 */
export function resolveViewportDevice(): ViewportDevice {
  return isMobileViewport() ? 'mobile' : 'standard';
}

/**
 * 订阅「视口形态可能变了」，返回解绑函数
 *
 * 挂在两个断点上（≤820 与 ≥821）跨断点才回调，无需 resize 节流；不支持 matchMedia 的
 * 老 WebView / SSR 降级为 resize 监听。
 */
export function watchViewport(onChange: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const mqs: MediaQueryList[] = [];
  if (typeof window.matchMedia === 'function') {
    mqs.push(window.matchMedia(`(max-width: ${MOBILE_MAX_WIDTH}px)`));
    mqs.push(window.matchMedia(`(min-width: ${MOBILE_MAX_WIDTH + 1}px)`));
  }
  if (mqs.length === 0) {
    window.addEventListener('resize', onChange);
    return () => window.removeEventListener('resize', onChange);
  }
  for (const mq of mqs) {
    if (typeof mq.addEventListener === 'function') mq.addEventListener('change', onChange);
    else (mq as unknown as { addListener: (cb: () => void) => void }).addListener(onChange);
  }
  return () => {
    for (const mq of mqs) {
      if (typeof mq.removeEventListener === 'function') mq.removeEventListener('change', onChange);
      else (mq as unknown as { removeListener: (cb: () => void) => void }).removeListener(onChange);
    }
  };
}

/* 模块级响应式信号：首次读取时惰性绑定 watchViewport（跨断点翻转才更新） */
const viewportDeviceRef = ref<ViewportDevice>('standard');
let viewportWatchBound = false;

function ensureViewportWatch(): void {
  if (viewportWatchBound || typeof window === 'undefined') return;
  viewportWatchBound = true;
  const updateState = () => {
    viewportDeviceRef.value = resolveViewportDevice();
  };
  updateState();
  watchViewport(updateState);
}

/** 响应式「当前视口判定的设备代码」 */
export function viewportDevice(): Readonly<Ref<ViewportDevice>> {
  ensureViewportWatch();
  return viewportDeviceRef;
}

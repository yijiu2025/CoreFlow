/**
 * 路由 chunk 预取（把网络往返挪到用户点击之前）
 *
 * 生产环境部署在公网高抖动链路上，每个 chunk 的 TTFB 可能 0.07~3s：
 * 若等用户点菜单才开始下载，切页必然"转一下"。本模块利用路由表已有的
 * 懒加载 loader 提前触发模块加载（并连带 Vite 的 CSS/modulepreload 依赖），
 * 浏览器 ES Module 缓存会接管随后的真实导航，不额外改路由声明。
 *
 * 预取只触发 loader，**不执行组件 setup、不挂载页面、不发业务 API**。
 *
 * @author yijiu2025
 * @since 2027-01-01
 */
import type { RouteRecordRaw, Router } from 'vue-router';

type RouteComponent = RouteRecordRaw['component'];

/** 已触发过的路径（含失败重试标记） */
const requested = new Set<string>();

/** 识别 `() => import(...)` 形式的懒加载 loader */
function isLazyLoader(component: RouteComponent): component is () => Promise<unknown> {
  if (typeof component !== 'function') return false;
  // vue-router 的 `loadRouteComponents()` 用 `typeof fn === 'function' && !('displayName' in fn)`
  // 判定懒加载函数；函数式组件必须声明 displayName，照同一判据即可不误伤。
  return !('displayName' in component);
}

/** 触发一个路由记录的组件 loader */
function loadRecordComponent(component: RouteComponent): void {
  if (!isLazyLoader(component)) return;
  let result: unknown;
  try {
    result = component();
  } catch {
    return;
  }
  if (!(result instanceof Promise)) return;
  void result.catch(() => {
    /* 预取失败不打扰用户：真正导航时会重试 */
  });
}

/**
 * 预取一条路径对应的全部懒加载 chunk
 *
 * @param router 路由器实例
 * @param path 目标路径（如 `/system/user`）
 */
export function prefetchRoute(router: Router, path: string): void {
  if (requested.has(path)) return;
  requested.add(path);
  try {
    const matched = router.resolve(path).matched;
    for (const record of matched) {
      const components = record.components as Record<string, RouteComponent> | undefined;
      if (!components) continue;
      for (const component of Object.values(components)) loadRecordComponent(component);
    }
  } catch {
    /* 无效路径直接忽略 */
  }
}

/** 空闲时调度（Safari / 老 WebView 无 requestIdleCallback 时回落 setTimeout） */
function onIdle(fn: () => void, timeoutMs: number): void {
  const ric = (window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number })
    .requestIdleCallback;
  if (typeof ric === 'function') ric(fn, { timeout: timeoutMs });
  else window.setTimeout(fn, 120);
}

/**
 * 渐进预热常用路由
 *
 * 不用一次性全量预取（那等于重演"一次加载一堆文件"），而是：
 *   · 首屏稳定后先取 2 个最常点的页面；
 *   · 之后每次空闲取 1 个，直到清单走完；
 *   · 已访问过的路径由 `requested` 去重，不重复下载。
 *
 * @param router 路由器实例
 * @param paths 预取路径清单（按优先级从高到低）
 * @param startDelayMs 首次启动延迟，避开首屏主 chunk 与 session/me
 */
export function warmRouteChunks(router: Router, paths: readonly string[], startDelayMs = 1500): void {
  let cursor = 0;
  const step = (): void => {
    if (document.hidden) {
      onIdle(step, 3000);
      return;
    }
    const batch = Math.min(2, paths.length - cursor);
    for (let i = 0; i < batch; i += 1) prefetchRoute(router, paths[cursor + i]);
    cursor += batch;
    if (cursor < paths.length) onIdle(step, 3000);
  };
  window.setTimeout(() => onIdle(step, 3000), startDelayMs);
}

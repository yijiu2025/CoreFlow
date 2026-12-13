/**
 * 设备模块纯工具 —— 零主题知识、零状态的通用函数（库级别）
 *
 * 与 oauth21 `src/device/tools.ts` 同口径维护（改一处查另一处）。vault 的主题包
 * 按 `<设备>/<页面>/index.vue` 分目录（无 mini/standard 文件名前缀家族），所以
 * `pageContainers` 只取「页面名 = 文件上一级目录名」这一段通用约定。
 *
 * @author yijiu2025
 * @since 2026-12-13
 */
import type { DeviceContainerLoader } from './types';

/** 目录名 / id 白名单（与 skinsuite THEME_ID_RE 同一规则，改一处查另一处） */
export const ID_RE = /^[a-z0-9-]+$/;

/**
 * glob 结果 →「页面 → 加载器」表
 *
 * 位置约定：页面名 = 容器文件的**上一级目录名**；目录名不过白名单静默跳过。
 */
export function pageContainers(
  mods: Record<string, DeviceContainerLoader>,
  fileRe?: RegExp
): ReadonlyMap<string, DeviceContainerLoader> {
  const map = new Map<string, DeviceContainerLoader>();
  for (const [key, loader] of Object.entries(mods)) {
    const parts = key.split('/');
    const file = parts[parts.length - 1];
    const page = parts[parts.length - 2];
    if (!page || !file || (fileRe && !fileRe.test(file)) || !ID_RE.test(page)) continue;
    if (!map.has(page)) map.set(page, loader);
  }
  return map;
}

/** 容器解析：精确命中 → 末条设备兜底 → 都没有则返回拒绝的加载器（响亮失败） */
export function lookupContainer(
  defs: readonly { id: string; containers: ReadonlyMap<string, DeviceContainerLoader> }[],
  id: string,
  page: string
): DeviceContainerLoader {
  const byId = (deviceId: string) => defs.find(d => d.id === deviceId)?.containers.get(page);
  const fallbackId = defs[defs.length - 1]?.id;
  return (
    byId(id) ??
    (fallbackId === undefined ? undefined : byId(fallbackId)) ??
    (() => Promise.reject(new Error(`[devices] 设备「${id}」在页面「${page}」没有容器，也没有兜底设备`)))
  );
}

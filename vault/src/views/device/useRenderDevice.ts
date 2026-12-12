/**
 * 设备判定（宿主职责）
 *
 * 口径（与 scaffold 完全一致，换前端不换断点）：
 *   1. `?device=mobile|std` 显式锁定（真机排障 / 视觉走查）；
 *   2. 否则视口宽度 <= 820px 视为手机端。
 *
 * [!] 阈值有两个消费方：本文件与 `assets/styles/main.css` 的 `@media (max-width: 820px)`
 *    —— CSS 读不到 JS 状态，改一处必须同步另一处。
 *
 * @author yijiu2025
 * @since 2026-12-07
 */
import { onMounted, onUnmounted, ref, type Ref } from 'vue';
import { useRoute } from 'vue-router';

/** 手机端最大宽度（px），与 main.css 的断点一致 */
const MOBILE_MAX_WIDTH = 820;

/**
 * 解析 URL 里的设备锁定值
 *
 * @param raw `?device=` 的原始值
 * @returns 命中的设备 id，未命中返回 null
 */
function fromQuery(raw: unknown): string | null {
  if (raw === 'mobile') return 'mobile';
  if (raw === 'std' || raw === 'standard') return 'standard';
  return null;
}

/**
 * 当前渲染设备
 *
 * @returns 设备 id 的响应式引用（`'mobile' | 'standard'`）
 */
export function useRenderDevice(): Ref<string> {
  const route = useRoute();
  const locked = fromQuery(route.query.device);
  const device = ref<string>(locked ?? (window.innerWidth <= MOBILE_MAX_WIDTH ? 'mobile' : 'standard'));

  /**
   * 视口变化时重算（URL 锁定优先，不受视口影响）
   *
   * @returns 无
   */
  function sync(): void {
    if (locked) {
      device.value = locked;
      return;
    }
    device.value = window.innerWidth <= MOBILE_MAX_WIDTH ? 'mobile' : 'standard';
  }

  onMounted(() => {
    sync();
    window.addEventListener('resize', sync, { passive: true });
  });
  onUnmounted(() => window.removeEventListener('resize', sync));

  return device;
}

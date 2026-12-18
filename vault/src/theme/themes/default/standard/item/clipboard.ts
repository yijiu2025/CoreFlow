/**
 * 剪贴板复制与定时反馈状态（共享工具）
 *
 * `navigator.clipboard` 仅在安全上下文可用，内网 IP（http）下为 undefined；
 * 统一封装 Clipboard API + 隐藏 textarea `execCommand('copy')` 降级，
 * 并自动在组件卸载时清理反馈定时器，避免重复实现与内存泄漏。
 *
 * @author yijiu2025
 * @since 2026-12-17
 */
import { onBeforeUnmount, ref } from 'vue';
import { createLogger } from 'wb-logkit';

const log = createLogger('vault:theme-item-clipboard');

/** 复制文本到剪贴板；失败时返回 false，由调用方决定是否降级为手动复制提示 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false;

  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (err) {
      log.warn('clipboard 写入失败，降级到 execCommand', { err });
    }
  }

  const area = document.createElement('textarea');
  area.value = text;
  area.style.position = 'fixed';
  area.style.top = '0';
  area.style.opacity = '0';
  document.body.appendChild(area);

  let ok = false;
  try {
    area.select();
    ok = document.execCommand('copy');
  } catch (err) {
    log.warn('execCommand 复制失败', { err });
    ok = false;
  } finally {
    document.body.removeChild(area);
  }
  return ok;
}

/** 带自动复位与卸载清理的复制状态 Hook */
export function useTimedCopy(durationMs = 1800) {
  const copied = ref(false);
  let timer: ReturnType<typeof setTimeout> | null = null;

  function clearTimer(): void {
    if (!timer) return;
    clearTimeout(timer);
    timer = null;
  }

  function markCopied(): void {
    copied.value = true;
    clearTimer();
    timer = setTimeout(() => {
      copied.value = false;
      timer = null;
    }, durationMs);
  }

  async function copy(text: string): Promise<boolean> {
    const ok = await copyTextToClipboard(text);
    if (ok) markCopied();
    return ok;
  }

  onBeforeUnmount(clearTimer);

  return { copied, copy };
}

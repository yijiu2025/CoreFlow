/**
 * 展示格式化（纯函数，无依赖）
 *
 * @author yijiu2025
 * @since 2026-12-07
 */
import { createLogger } from 'wb-logkit';

const log = createLogger('vault:utils-format-ts');

/**
 * 字节数转可读体积
 *
 * @param bytes 字节
 * @returns 形如 `1.2 MB`
 */
export function formatBytes(bytes: number | null | undefined): string {
  const value = Number(bytes) || 0;
  if (value <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let index = 0;
  let rest = value;
  while (rest >= 1024 && index < units.length - 1) {
    rest /= 1024;
    index += 1;
  }
  return `${rest >= 100 || index === 0 ? Math.round(rest) : rest.toFixed(1)} ${units[index]}`;
}

/**
 * ISO 时间 → `2026-12-07 21:30`
 *
 * @param iso 后端时间串
 * @returns 本地时间文案（无法解析时 `—`）
 */
export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(
    date.getMinutes()
  )}`;
}

/**
 * ISO 时间 → 相对时间（列表卡片用）
 *
 * @param iso 后端时间串
 * @returns `刚刚` / `3 分钟前` / `2 天前`
 */
export function relativeTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const time = new Date(iso).getTime();
  if (Number.isNaN(time)) return '—';
  const diff = Date.now() - time;
  if (diff < 60_000) return '刚刚';
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小时前`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} 天前`;
  return formatDateTime(iso).slice(0, 10);
}

/**
 * 图片类型的 mime 判断（决定详情页能不能用 `<img>` 大图，而不是给下载链接）
 *
 * @param mime 服务端嗅探出的 mime
 * @returns 是否可直接当图片渲染
 */
export function isImageMime(mime: string | null | undefined): boolean {
  return Boolean(mime && mime.startsWith('image/'));
}

/**
 * 复制文本到剪贴板（带降级）
 *
 * `navigator.clipboard` 只在安全上下文可用；内网 http 部署时会 undefined，
 * 退回到 `execCommand('copy')`，否则「一键复制 publicId」在真实环境里静默失效。
 *
 * @param text 要复制的文本
 * @returns 是否成功
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (err) {
    log.warn('剪贴板 API 写入失败，降级到 execCommand', { err });
    /* 走降级分支 */
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch (err) {
    log.warn('execCommand 复制失败', { err });
    return false;
  }
}

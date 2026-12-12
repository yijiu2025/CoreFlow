/**
 * 条目详情页 · 编辑表单纯逻辑
 *
 * 从 ItemDetail.vue 拆出：meta 文本序列化/校验、标签拆分。
 * parseMetaText 通过 onError 回调回传错误文案，保持函数无组件状态依赖。
 *
 * @author yijiu2025
 * @since 2026-12-12
 */
import { createLogger } from 'wb-logkit';

const log = createLogger('vault:item-edit-utils');

export function metaToText(value: unknown): string {
  try {
    return JSON.stringify(value ?? {}, null, 2);
  } catch (err) {
    log.warn('meta 序列化失败，返回空对象', { err });
    return '{}';
  }
}

/**
 * 校验编辑区里的 meta JSON；错误通过 onError 回传，不写组件状态。
 * 报错指到行列：JSON.parse 的 message 只有偏移量，这里换成行列号。
 */
export function parseMetaText(text: string, onError: (message: string) => void): Record<string, unknown> | null {
  const raw = String(text ?? '').trim();
  if (!raw) return {};
  try {
    const value = JSON.parse(raw) as unknown;
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      onError('meta 必须是一个对象（顶层用 { } 包住）');
      return null;
    }
    return value as Record<string, unknown>;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'JSON 无效';
    /*
     * 行列号两个来源：新版 V8 的 message 里直接带 `(line 12 column 5)`；
     * 老版只有 `at position 4812`，得自己按偏移数一遍。两种都要兜住，
     * 否则报错只给一个字符偏移量，手改一百多行结构化字段的人没法定位。
     */
    const native = /line (\d+) column (\d+)/i.exec(message);
    let where = '';
    if (native) {
      where = `（第 ${native[1]} 行第 ${native[2]} 列）`;
    } else {
      const at = /position (\d+)/i.exec(message);
      if (at) {
        const offset = Number(at[1]);
        const before = raw.slice(0, offset);
        const line = before.split('\n').length;
        const column = offset - before.lastIndexOf('\n');
        where = `（第 ${line} 行第 ${column} 列）`;
      }
    }
    const clean = message
      .replace(/\s*\(line \d+ column \d+\)\s*$/i, '')
      .replace(/\s*at position \d+.*$/i, '')
      .replace(/\s+in JSON at position.*$/i, '');
    onError(`meta 不是合法 JSON${where}：${clean}`);
    return null;
  }
}

/** 标签拆分：按逗号/顿号/空白切，去空去重，单个 ≤40 字、最多 30 个 */
export function parseTags(text: string): string[] {
  const out: string[] = [];
  for (const raw of String(text ?? '').split(/[,，、\s]+/)) {
    const tag = raw.trim().slice(0, 40);
    if (!tag || out.includes(tag)) continue;
    out.push(tag);
    if (out.length >= 30) break;
  }
  return out;
}

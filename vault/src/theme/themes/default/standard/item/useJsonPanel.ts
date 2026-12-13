/**
 * 条目详情 · meta JSON 面板逻辑
 *
 * 从 standard/item/index.vue 拆出：JSON 语法高亮 token 与复制反馈。
 * JSON 是用户数据，不拼 HTML，用正则切成 token 列表交给 Vue 文本插值转义。
 * 模板与样式仍留在主文件，保持 scoped 样式不变。
 *
 * @author yijiu2025
 * @since 2026-12-12
 */
import { computed, onBeforeUnmount, ref, type Ref } from 'vue';
import { createLogger } from 'wb-logkit';

const log = createLogger('vault:theme-item-jsonpanel');

const JSON_TOKEN_RE =
  /("(?:\\.|[^"\\])*")(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|\b(true|false|null)\b|([{}[\],:])/g;

export interface JsonPanelOptions {
  metaJson: Ref<string>;
}

export function useJsonPanel(options: JsonPanelOptions) {
  const { metaJson } = options;

  const jsonTokens = computed<{ text: string; cls: string }[]>(() => {
    const raw = metaJson.value || '';
    const out: { text: string; cls: string }[] = [];
    if (!raw) return out;

    let last = 0;
    let match: RegExpExecArray | null;
    JSON_TOKEN_RE.lastIndex = 0;
    while ((match = JSON_TOKEN_RE.exec(raw)) !== null) {
      if (match.index > last) out.push({ text: raw.slice(last, match.index), cls: '' });
      if (match[1] !== undefined) {
        out.push({ text: match[1], cls: match[2] ? 'j-key' : 'j-str' });
        if (match[2]) out.push({ text: match[2], cls: '' });
      } else if (match[3] !== undefined) {
        out.push({ text: match[3], cls: 'j-num' });
      } else if (match[4] !== undefined) {
        out.push({ text: match[4], cls: 'j-num' });
      } else {
        out.push({ text: match[5] ?? match[0], cls: '' });
      }
      last = JSON_TOKEN_RE.lastIndex;
      if (match[0] === '') JSON_TOKEN_RE.lastIndex += 1;
    }
    if (last < raw.length) out.push({ text: raw.slice(last), cls: '' });
    return out;
  });

  const jsonCopied = ref(false);
  let jsonTimer: ReturnType<typeof setTimeout> | null = null;

  async function copyMetaJson(): Promise<void> {
    const text = metaJson.value || '';
    if (!text) return;

    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        ok = true;
      }
    } catch (err) {
      log.warn('复制操作失败', { err });
      ok = false;
    }

    if (!ok) {
      const area = document.createElement('textarea');
      area.value = text;
      area.style.position = 'fixed';
      area.style.top = '0';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      try {
        ok = document.execCommand('copy');
      } catch (err) {
        log.warn('execCommand 复制失败', { err });
        ok = false;
      }
      document.body.removeChild(area);
    }

    if (!ok) return;
    jsonCopied.value = true;
    if (jsonTimer) clearTimeout(jsonTimer);
    jsonTimer = setTimeout(() => {
      jsonCopied.value = false;
    }, 2000);
  }

  onBeforeUnmount(() => {
    if (jsonTimer) clearTimeout(jsonTimer);
  });

  return { jsonTokens, jsonCopied, copyMetaJson };
}

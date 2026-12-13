/**
 * 积木沙箱通信协议（editor / display 双入口共用）
 *
 * [!] 设计目标：代码片段积木跑在 `sandbox="allow-scripts"` 的 srcdoc iframe 里，
 *    没有 allow-same-origin —— 拿不到父页 cookie / DOM，只能通过 postMessage 通信。
 *    本模块把「消息信封 + 版本 + 类型白名单 + token + 数据 shape」收敛成单一来源，
 *    父页校验通过后才回写表单/详情，避免任意脚本伪造消息污染业务状态。
 *
 * 协议信封：{ __vault: 1, type, version, payload, token?, blockCode? }
 *   - __vault：协议魔数，固定 1
 *   - version：协议版本，与 manifest.protocol 对齐
 *   - type：消息类型（editor 入站 slot/meta/ready/error/destroy；display 入站 ready/error/navigate）
 *   - payload：结构化数据（对象，非数组）
 *   - token：一次性随机 token，防止跨 iframe 伪造
 *
 * @author yijiu2025
 * @since 2026-12-11
 */

export const VAULT_PROTOCOL_MAGIC = 1;
export const BLOCK_PROTOCOL_VERSION = 1;

/**
 * 生成一次性随机 token（16 字节 hex）。
 * [!] 必须用 crypto.getRandomValues：`Math.random()` 熵弱，可被同窗口脚本预测，
 *    伪造 postMessage 绕过沙箱消息校验。
 */
export function randomToken(): string {
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    // 极端兜底（无 crypto 环境）：仍优于 Math.random，混合时间熵
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256) ^ (Date.now() >> (i % 8));
    }
  }
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

/** editor 方向允许回写的消息类型 */
export const EDITOR_MESSAGE_TYPES = ['slot', 'meta', 'ready', 'error', 'destroy'] as const;
/** display 方向允许回写的消息类型 */
export const DISPLAY_MESSAGE_TYPES = ['ready', 'error', 'navigate'] as const;

export type EditorMessageType = (typeof EDITOR_MESSAGE_TYPES)[number];
export type DisplayMessageType = (typeof DISPLAY_MESSAGE_TYPES)[number];

export interface VaultBlockMessage {
  __vault: number;
  type: string;
  version: number;
  payload: Record<string, unknown>;
  token?: string;
  blockCode?: string;
}

/**
 * 父页校验消息：魔数 / 协议版本 / 类型白名单 / payload shape / 一次性 token 全部通过才返回消息。
 * 任何一个不满足都返回 null（静默丢弃，不写业务状态）。
 */
export function parseVaultMessage(
  data: unknown,
  token: string,
  allowedTypes: readonly string[]
): VaultBlockMessage | null {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const raw = data as Record<string, unknown>;
  if (raw.__vault !== VAULT_PROTOCOL_MAGIC) return null;
  if (raw.version !== BLOCK_PROTOCOL_VERSION) return null;
  if (typeof raw.type !== 'string' || !allowedTypes.includes(raw.type)) return null;
  if (!raw.payload || typeof raw.payload !== 'object' || Array.isArray(raw.payload)) return null;
  if (token && raw.token !== token) return null;
  return raw as unknown as VaultBlockMessage;
}

/** 危险协议黑名单；http(s)/相对路径/blob/data:image 等资源放行 */
const BLOCKED_URL_PROTOCOL = /^(javascript|vbscript|data:text\/html|data:application\/javascript):/i;

/** URL 守卫：拦截 javascript: 等可执行协议，避免积木把外链当脚本跑 */
export function isAllowedResourceUrl(raw: unknown): boolean {
  if (typeof raw !== 'string' || !raw.trim()) return false;
  const value = raw.trim();
  if (BLOCKED_URL_PROTOCOL.test(value)) return false;
  if (/^(https?:)?\/\//i.test(value)) {
    try {
      const normalized = value.startsWith('//') ? `${location.protocol}${value}` : value;
      const url = new URL(normalized, location.href);
      return url.protocol === 'http:' || url.protocol === 'https:';
    } catch (err) {
      log.warn('URL 白名单校验解析失败，按不安全处理', { err });
      return false;
    }
  }
  // 相对路径 / 根路径 / blob / data:image 等静态资源
  return /^(\/|\.\/|\.\.\/|blob:|data:image\/|data:font\/|data:application\/json)/i.test(value);
}

/** 需要在 iframe 内可用的主题 token 白名单（缺一个就按空串注入，不报错） */
const THEME_TOKENS = [
  '--mauth-primary',
  '--mauth-primary-2',
  '--mauth-warn',
  '--mauth-accent',
  '--mauth-text-mid',
  '--mauth-text-faint',
  '--mauth-border',
  '--mauth-surface-1',
  '--mauth-surface-2',
  '--mauth-radius-sm'
];

/** 读取 documentElement 上的主题变量，生成注入 iframe 的 :root CSS */
export function collectThemeCss(): string {
  if (typeof document === 'undefined') return '';
  const style = getComputedStyle(document.documentElement);
  const decls = THEME_TOKENS.map(name => {
    const value = style.getPropertyValue(name).trim();
    return value ? `${name}:${value};` : '';
  }).filter(Boolean);
  return decls.length ? `:root{${decls.join('')}}` : '';
}

export interface SandboxBootstrapOptions {
  /** 注入 __VAULT_DATA__ 的数据对象 */
  data: Record<string, unknown>;
  /** 一次性 token */
  token: string;
  /** 积木编码（消息回传，便于定位） */
  blockCode: string;
  /** 积木版本 */
  blockVersion?: number;
  /** editor / display 模式 */
  mode: 'editor' | 'display';
}

/**
 * 生成沙箱 bootstrap 脚本字符串（拼在 codeHtml 前面）。
 * 注入主题 CSS、数据、一次性 token 与标准 API；iframe 内错误统一 postMessage 给父页。
 *
 * [!] 在 SFC 里调用本函数时，`</script>` 由函数内部返回，不会提前闭合 <script setup>。
 */
export function buildSandboxBootstrap(options: SandboxBootstrapOptions): string {
  const { data, token, blockCode, blockVersion = 1, mode } = options;
  // [!] JSON.stringify 不转义 `<`：meta/slotContents 里的 `</script>` 会提前闭合脚本标签，
  //    在 sandbox="allow-scripts" 的 iframe 里执行任意脚本（还能从 DOM 残文抠出 token 伪造消息）。
  //    把 `<` 编成 JSON 转义序列（反斜杠 u003c，JSON 字符串字面量里合法），语义不变、标签闭合被阻断。
  const seed = JSON.stringify(data).replace(/</g, '\\u003c');
  const themeCss = collectThemeCss();
  const themeTag = themeCss ? `<style>${themeCss}</style>` : '';

  const helpers =
    'window.vaultEmit=(type,payload)=>parent.postMessage(' +
    `{__vault:${VAULT_PROTOCOL_MAGIC},version:${BLOCK_PROTOCOL_VERSION},type:String(type),` +
    `payload:payload||{},token:${JSON.stringify(token)},blockCode:${JSON.stringify(blockCode)}},'*');` +
    'window.vaultReady=()=>window.vaultEmit("ready",{blockCode:' +
    JSON.stringify(blockCode) +
    ',version:' +
    blockVersion +
    '});' +
    'window.vaultGuardUrl=(u)=>' +
    `(${isAllowedResourceUrl.toString()})(u);` +
    'window.onerror=(msg,src,line,col,err)=>{window.vaultEmit("error",' +
    '{message:String(msg||""),source:String(src||""),line:line||0,column:col||0,stack:err&&err.stack?String(err.stack):""});return false;};';

  const editorApi =
    mode === 'editor'
      ? 'window.vaultSetSlot=(key,value)=>window.vaultEmit("slot",{key:String(key),value:String(value)});' +
        'window.vaultSetMeta=(patch)=>window.vaultEmit("meta",patch||{});'
      : '';

  const bootstrap =
    themeTag +
    '<script>' +
    `window.__VAULT_DATA__=${seed};` +
    `window.__VAULT_TOKEN__=${JSON.stringify(token)};` +
    `window.__VAULT_BLOCK__=${JSON.stringify({ code: blockCode, version: blockVersion, protocol: BLOCK_PROTOCOL_VERSION, mode })};` +
    helpers +
    editorApi +
    '<\/script>';

  return bootstrap;
}

import { createLogger } from 'wb-logkit';

const log = createLogger('vault:utils-block-protocol-ts');

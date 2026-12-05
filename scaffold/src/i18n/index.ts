/**
 * i18n 实例（全站唯一）
 *
 * 初始化优先级（高 → 低）：
 *   1. URL `?lang=en-US` —— 本次会话的一次性覆盖（像 `?th=` 一样不写偏好，便于分享链接）
 *   2. localStorage `mauth:locale` —— 用户显式选择，跨会话保留
 *   3. 浏览器 `navigator.language` —— 首访按系统语言，只认 zh / en 两大语种，其余回落中文
 *
 * 🔴 必须在 `createApp` **之前** import 本模块完成初始化：语言是首屏渲染的一部分，
 *    晚一步会先渲染中文再闪成英文。`bootstrap.ts` 顶部静态 import 即满足。
 *
 * 🔴 `legacy: false`：全站用 Composition API 的 `useI18n()` / `t()`；模板里不依赖 `$t` 全局。
 *
 * @author yijiu2025
 * @since 2026-12-03
 */
import { createI18n } from 'vue-i18n';
import zhCN from './locales/zh-CN';
import enUS from './locales/en-US';

/** 支持的语言（顺序即 UI 展示顺序） */
export const SUPPORTED_LOCALES = ['zh-CN', 'en-US'] as const;
export type AppLocale = (typeof SUPPORTED_LOCALES)[number];

/** localStorage 键（与主题 `mauth:*` 前缀一致） */
export const LOCALE_STORAGE_KEY = 'mauth:locale';

/** 语言包映射（新增语种只在这里 + locales/ 加一行） */
const messages = {
  'zh-CN': zhCN,
  'en-US': enUS
};

/**
 * 从任意语言标签归一到支持的语言
 *
 * `en` → `en-US`、`zh_CN` → `zh-CN`、`en-GB` → `en-US`；认不出的返回 null。
 * 只做"大语种"归一，不 invent 未提供翻译的方言。
 */
export function normalizeLocale(input: string | null | undefined): AppLocale | null {
  if (!input) return null;
  const tag = input.trim().toLowerCase().replace(/_/g, '-');
  if (tag.startsWith('zh')) return 'zh-CN';
  if (tag.startsWith('en')) return 'en-US';
  return null;
}

/**
 * 计算初始语言
 *
 * URL 意图只覆盖本次、不落盘；localStorage 是用户偏好；都没有才看系统。
 * 三处都读不到时默认中文（基准语言，永远有完整翻译）。
 */
function detectInitialLocale(): AppLocale {
  if (typeof window === 'undefined') return 'zh-CN';

  // 1. URL 一次性覆盖
  try {
    const fromUrl = new URLSearchParams(window.location.search).get('lang');
    const normalized = normalizeLocale(fromUrl);
    if (normalized) return normalized;
  } catch {
    /* 隐私模式 / URL 解析失败：继续往下 */
  }

  // 2. 用户显式偏好
  try {
    const saved = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    const normalized = normalizeLocale(saved);
    if (normalized) return normalized;
  } catch {
    /* localStorage 不可用（隐私模式）：跳过 */
  }

  // 3. 系统语言
  try {
    const normalized = normalizeLocale(navigator.language);
    if (normalized) return normalized;
  } catch {
    /* 无 navigator：跳过 */
  }

  return 'zh-CN';
}

const initialLocale = detectInitialLocale();

export const i18n = createI18n({
  legacy: false,
  locale: initialLocale,
  fallbackLocale: 'zh-CN',
  messages,
  // 迁移期：未翻译的 key 静默回退中文，不在控制台刷 missing 警告
  missingWarn: false,
  fallbackWarn: false
});

/**
 * 立即把 `<html lang>` 同步到初始语言
 *
 * 首屏就要正确（影响字体回退、屏幕阅读器发音、浏览器自动翻译），
 * 不等组件挂载。切换语言时由 `setAppLocale` 再更新。
 */
function applyHtmlLang(locale: AppLocale): void {
  if (typeof document !== 'undefined') document.documentElement.lang = locale;
}
applyHtmlLang(initialLocale);

/**
 * 切换语言（写 localStorage + 同步 `<html lang>`）
 *
 * 框架层只做状态与持久化；UI 入口（顶栏 / 设置页）调用本函数即可，
 * 不要各处自己写 localStorage，否则键名/格式会漂移。
 */
export function setAppLocale(locale: AppLocale): void {
  i18n.global.locale.value = locale;
  applyHtmlLang(locale);
  try {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    /* localStorage 不可用：本次会话内仍然生效 */
  }
}

/** 读取当前语言 */
export function currentLocale(): AppLocale {
  return i18n.global.locale.value as AppLocale;
}

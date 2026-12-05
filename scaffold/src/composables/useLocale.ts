/**
 * 语言切换 composable（组件唯一入口）
 *
 * 组件里这样用：
 * ```ts
 * const { t, locale, setLocale } = useLocale();
 * const label = t('common.save');
 * setLocale('en-US');
 * ```
 *
 * 把 `vue-i18n` 的 `useI18n` 与本项目 `setAppLocale` 收拢到一处：
 * 组件不直接碰 localStorage、不直接改 `i18n.global`，避免多处漂移。
 *
 * @author yijiu2025
 * @since 2026-12-03
 */
import { computed, type ComputedRef } from 'vue';
import { useI18n } from 'vue-i18n';
import { currentLocale, setAppLocale, type AppLocale } from '@/i18n';

export interface LocaleApi {
  /** 翻译函数 */
  t: ReturnType<typeof useI18n>['t'];
  /** 当前语言（响应式、只读） */
  locale: ComputedRef<AppLocale>;
  /** 切换语言 */
  setLocale: (locale: AppLocale) => void;
  /** 在支持的语言间轮换（顶栏按钮用） */
  toggle: () => void;
}

export function useLocale(): LocaleApi {
  const { t } = useI18n();
  // locale 用 computed 包一层：读的是 i18n 的响应式 ref，组件模板里可直接用
  const locale = computed<AppLocale>(() => currentLocale());

  function setLocale(next: AppLocale): void {
    setAppLocale(next);
  }

  function toggle(): void {
    setLocale(locale.value === 'zh-CN' ? 'en-US' : 'zh-CN');
  }

  return { t, locale, setLocale, toggle };
}

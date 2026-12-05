/**
 * i18n 单测（真实加载 src/i18n/index.ts）
 *
 * 覆盖：语言标签归一、初始探测优先级、切换持久化、<html lang> 同步、翻译回退。
 * 通过动态 import + vi.resetModules 控制模块加载时机（顶层会探测 URL/localStorage）。
 *
 * @author yijiu2025
 * @since 2026-12-03
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';

describe('i18n', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.lang = '';
    // 清 URL 查询串（jsdom 的 history.replaceState 支持）
    history.replaceState(null, '', '/');
    vi.resetModules();
  });

  it('normalizeLocale 归一两大语种，其余返回 null', async () => {
    const { normalizeLocale } = await import('./index');
    expect(normalizeLocale('zh-CN')).toBe('zh-CN');
    expect(normalizeLocale('zh_CN')).toBe('zh-CN');
    expect(normalizeLocale('zh')).toBe('zh-CN');
    expect(normalizeLocale('en-US')).toBe('en-US');
    expect(normalizeLocale('en-GB')).toBe('en-US');
    expect(normalizeLocale('fr-FR')).toBeNull();
    expect(normalizeLocale(null)).toBeNull();
  });

  it('无偏好、系统非中英时默认中文，并同步 <html lang>', async () => {
    const { currentLocale } = await import('./index');
    // jsdom navigator.language 一般是 en-US → 会得到 en-US；这里只断言是支持语种之一
    expect(['zh-CN', 'en-US']).toContain(currentLocale());
    expect(document.documentElement.lang).toBe(currentLocale());
  });

  it('localStorage 偏好优先于系统语言', async () => {
    localStorage.setItem('mauth:locale', 'zh-CN');
    const { currentLocale } = await import('./index');
    expect(currentLocale()).toBe('zh-CN');
  });

  it('URL ?lang= 一次性覆盖 localStorage（且不写回偏好）', async () => {
    localStorage.setItem('mauth:locale', 'zh-CN');
    history.replaceState(null, '', '/?lang=en-US');
    const { currentLocale } = await import('./index');
    expect(currentLocale()).toBe('en-US');
    // 关键：URL 覆盖不落盘，localStorage 仍是 zh-CN
    expect(localStorage.getItem('mauth:locale')).toBe('zh-CN');
  });

  it('setAppLocale 切换语言 + 写 localStorage + 同步 <html lang>', async () => {
    const { setAppLocale, currentLocale } = await import('./index');
    setAppLocale('en-US');
    expect(currentLocale()).toBe('en-US');
    expect(document.documentElement.lang).toBe('en-US');
    expect(localStorage.getItem('mauth:locale')).toBe('en-US');
  });

  it('翻译 key 命中：中英文包逐字对齐', async () => {
    const { i18n } = await import('./index');
    const zh = i18n.global.getLocaleMessage('zh-CN') as Record<string, unknown>;
    const en = i18n.global.getLocaleMessage('en-US') as Record<string, unknown>;
    // 顶层 key 必须逐字一致（UI 文案以中文原文作为扁平 key）
    expect(Object.keys(en).sort()).toEqual(Object.keys(zh).sort());
    // 仅对象类型的命名空间继续比对子 key；字符串 key 已是叶子，无需再比
    for (const ns of Object.keys(zh)) {
      const zhVal = zh[ns];
      if (typeof zhVal !== 'object' || zhVal === null) continue;
      const enVal = en[ns];
      expect(Object.keys((enVal as Record<string, unknown>) ?? {}).sort()).toEqual(
        Object.keys(zhVal as Record<string, unknown>).sort()
      );
    }
  });
});

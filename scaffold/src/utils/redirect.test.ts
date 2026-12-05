/**
 * 登录页回跳目标测试
 *
 * 钉住两件踩过的事：
 *   ① `?redirect=` 是外部输入，开放重定向必须挡住；
 *   ② 已登录访问 `/login` 自动回跳时，`?redirect=/login` 会跳回自己 → 守卫反复执行，
 *      所以自指目标必须回落到工作台。
 *
 * @author yijiu2025
 * @since 2026-12-05
 */
import { describe, expect, it } from 'vitest';
import { resolveAuthedLoginTarget, sanitizeLocalRedirect } from './redirect';

describe('sanitizeLocalRedirect', () => {
  it('放行站内相对路径（含 query / hash）', () => {
    expect(sanitizeLocalRedirect('/system/user')).toBe('/system/user');
    expect(sanitizeLocalRedirect('/dashboard?tab=1#top')).toBe('/dashboard?tab=1#top');
  });

  it('拒绝协议相对 URL、反斜线归一化、绝对 URL 与非字符串', () => {
    expect(sanitizeLocalRedirect('//evil.com')).toBeNull();
    expect(sanitizeLocalRedirect('/\\evil.com')).toBeNull();
    expect(sanitizeLocalRedirect('https://evil.com/path')).toBeNull();
    expect(sanitizeLocalRedirect('javascript:alert(1)')).toBeNull();
    expect(sanitizeLocalRedirect('')).toBeNull();
    expect(sanitizeLocalRedirect(undefined)).toBeNull();
    expect(sanitizeLocalRedirect(123)).toBeNull();
  });
});

describe('resolveAuthedLoginTarget', () => {
  it('无 redirect → 工作台', () => {
    expect(resolveAuthedLoginTarget(undefined)).toBe('/dashboard');
    expect(resolveAuthedLoginTarget('')).toBe('/dashboard');
  });

  it('合法 redirect → 原目标', () => {
    expect(resolveAuthedLoginTarget('/system/user')).toBe('/system/user');
    expect(resolveAuthedLoginTarget('/monitor/login-log?device=mobile')).toBe('/monitor/login-log?device=mobile');
  });

  it('自指登录页 → 工作台（防自动回跳无限循环）', () => {
    expect(resolveAuthedLoginTarget('/login')).toBe('/dashboard');
    expect(resolveAuthedLoginTarget('/login?redirect=/dashboard')).toBe('/dashboard');
    expect(resolveAuthedLoginTarget('/m/login')).toBe('/m/login'); // 非本路由，不误判
  });

  it('外域 / scheme → 工作台', () => {
    expect(resolveAuthedLoginTarget('//evil.com')).toBe('/dashboard');
    expect(resolveAuthedLoginTarget('https://evil.com')).toBe('/dashboard');
  });
});

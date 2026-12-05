/**
 * 权限码匹配单测（真实加载 utils/permission.ts）
 *
 * 判据与后端 wildcard-match.js 对齐：* 匹配一切、xxx:* 前缀、其余字面量；空值不通过。
 *
 * @author yijiu2025
 * @since 2026-12-03
 */
import { describe, it, expect } from 'vitest';
import { matchPermission } from './permission';

describe('matchPermission', () => {
  it('空值与非法输入一律不通过（不抛异常）', () => {
    expect(matchPermission(null, 'admin:user:read')).toBe(false);
    expect(matchPermission(undefined, 'admin:user:read')).toBe(false);
    expect(matchPermission([], 'admin:user:read')).toBe(false);
    expect(matchPermission(['admin:user:read'], '')).toBe(false);
    expect(matchPermission(['admin:user:read'], null)).toBe(false);
    expect(matchPermission([null as unknown as string], 'admin:user:read')).toBe(false);
  });

  it('字面量精确匹配', () => {
    expect(matchPermission(['admin:user:read'], 'admin:user:read')).toBe(true);
    expect(matchPermission(['admin:user:read'], 'admin:user:write')).toBe(false);
  });

  it('* 匹配一切', () => {
    expect(matchPermission(['*'], 'anything')).toBe(true);
    expect(matchPermission(['*'], 'admin:user:purge')).toBe(true);
  });

  it('admin:* 前缀通配（含冒号边界）', () => {
    expect(matchPermission(['admin:*'], 'admin:user:read')).toBe(true);
    expect(matchPermission(['admin:*'], 'admin:firewall:wall')).toBe(true);
    expect(matchPermission(['admin:*'], 'user:profile')).toBe(false);
    expect(matchPermission(['admin:user:*'], 'admin:user:delete')).toBe(true);
    expect(matchPermission(['admin:user:*'], 'admin:role:read')).toBe(false);
  });

  it('多个模式任一命中即通过', () => {
    expect(matchPermission(['notice:read', 'admin:*'], 'admin:log:read')).toBe(true);
    expect(matchPermission(['notice:read', 'user:*'], 'admin:log:read')).toBe(false);
  });

  it('尾随星号以外的位置不做中段通配', () => {
    // 前端 nowhere 不支持中段通配，pattern 里的 * 只认结尾
    expect(matchPermission(['admin:*:read'], 'admin:user:read')).toBe(false);
  });
});

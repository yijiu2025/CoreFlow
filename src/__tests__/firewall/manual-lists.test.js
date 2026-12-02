/**
 * manual-lists 纯函数契约测试
 *
 * 名单的增删看着简单，但两处出错会直接变成线上事故：
 *   1. add 不去重 ⇒ 配置文件里同一 IP 几十行，越积越大
 *   2. remove 用 index 删 ⇒ 批量删除时后面的元素跳过，用户以为删了其实没删
 * 这里直接加载被测模块，只用真实配置形状做输入输出，不复制被测逻辑。
 *
 * @author yijiu2025
 * @since 2026-12-02
 */
import { describe, test, expect } from '@jest/globals';
import { applyListChange, cleanValues, isValidValue } from '../../framework/ingress/firewall/config/manual-lists.js';

describe('防火墙手动名单变更', () => {
  test('add 去重：重复值只写一次，且不修改原 defense', () => {
    const defense = { manualBlacklistIps: ['1.2.3.4'], other: 1 };
    const result = applyListChange(defense, 'blackIps', 'add', ['1.2.3.4', '5.6.7.8', '5.6.7.8']);
    expect(result.applied).toEqual(['5.6.7.8']);
    expect(result.defense.manualBlacklistIps).toEqual(['1.2.3.4', '5.6.7.8']);
    expect(result.defense.other).toBe(1);
    expect(defense.manualBlacklistIps).toEqual(['1.2.3.4']);
  });

  test('remove 批量删除不跳元素', () => {
    const defense = { manualBlacklistIps: ['1.1.1.1', '2.2.2.2', '3.3.3.3', '4.4.4.4'] };
    const result = applyListChange(defense, 'blackIps', 'remove', ['1.1.1.1', '3.3.3.3']);
    expect(result.applied).toEqual(['1.1.1.1', '3.3.3.3']);
    expect(result.defense.manualBlacklistIps).toEqual(['2.2.2.2', '4.4.4.4']);
    expect(result.total).toBe(2);
  });

  test('非法值过滤：中文 / 空串 / 超长不进 IP 名单，用户名单只做非空校验', () => {
    expect(isValidValue('blackIps', '1.2.3.4')).toBe(true);
    expect(isValidValue('blackIps', '10.0.0.0/8')).toBe(true);
    expect(isValidValue('blackIps', '2001:db8::/32')).toBe(true);
    expect(isValidValue('blackIps', '不是 IP')).toBe(false);
    expect(isValidValue('blackUsers', 'zhangsan@example.com')).toBe(true);

    const result = applyListChange({ manualBlacklistIps: [] }, 'blackIps', 'add', ['1.2.3.4', '中文', '']);
    expect(result.applied).toEqual(['1.2.3.4']);
    expect(result.invalid).toContain('中文');
  });

  test('白名单走自己的键，不串到黑名单', () => {
    const defense = { manualBlacklistIps: ['1.1.1.1'], manualWhitelistIps: [] };
    const result = applyListChange(defense, 'whiteIps', 'add', ['9.9.9.9']);
    expect(result.defense.manualBlacklistIps).toEqual(['1.1.1.1']);
    expect(result.defense.manualWhitelistIps).toEqual(['9.9.9.9']);
  });

  test('不存在的名单类型直接抛错，不静默写入 defense', () => {
    expect(() => applyListChange({}, 'unknown', 'add', ['x'])).toThrow(/不支持的名单类型/);
    expect(() => applyListChange({}, 'blackIps', 'explode', ['x'])).toThrow(/不支持的操作/);
    expect(cleanValues('blackIps', null)).toEqual({ values: [], invalid: [] });
  });
});

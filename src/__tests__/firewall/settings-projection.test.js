/**
 * 安全策略按区拉取：字段投影测试
 *
 * 真正加载被测模块，不手写常量自测。重点钉住两件事：
 *   1. 投影只给请求键，且嵌套对象只保留请求的叶子（前端 baseline 才能干净做 diff）
 *   2. `__proto__` 之类的路径必须被挡住 —— 投影结果会进 JSON 响应，原型污染很隐蔽
 *
 * @author yijiu2025
 * @since 2026-12-02
 */
import { describe, test, expect } from '@jest/globals';
import { parseKeys, pickDefensePaths } from '../../framework/ingress/firewall/config/projection.js';
import { readFileSync } from 'node:fs';

const defense = {
  enableFirewall: true,
  manualBlacklistIps: ['1.2.3.4'],
  manualBlacklistUsers: ['zhangsan'],
  geoRules: { sensitivePaths: ['/admin'], overseasLimit: 10, internalPrefixes: ['/internal'] },
  alert: { enabled: true, email: 'ops@example.com' }
};

describe('parseKeys', () => {
  test('逗号分隔、去重、去空', () => {
    expect(parseKeys(' enableFirewall, geoRules.overseasLimit ,,enableFirewall ')).toEqual([
      'enableFirewall',
      'geoRules.overseasLimit'
    ]);
    expect(parseKeys(undefined)).toEqual([]);
  });
});

describe('pickDefensePaths', () => {
  test('只返回请求的顶层键，不改原对象', () => {
    const result = pickDefensePaths(defense, ['enableFirewall', 'manualBlacklistIps']);
    expect(result).toEqual({ enableFirewall: true, manualBlacklistIps: ['1.2.3.4'] });
    expect(defense).toHaveProperty('geoRules');
    expect(Object.keys(result)).toHaveLength(2);
  });

  test('嵌套路径只保留请求的叶子，兄弟键不跟出来', () => {
    const result = pickDefensePaths(defense, ['geoRules.sensitivePaths', 'alert.enabled']);
    expect(result).toEqual({ geoRules: { sensitivePaths: ['/admin'] }, alert: { enabled: true } });
  });

  test('不存在的键不发明默认值；非法深度直接忽略', () => {
    expect(pickDefensePaths(defense, ['notExist'])).toEqual({});
    expect(pickDefensePaths(defense, ['geoRules.a.b.c'])).toEqual({});
  });

  test('原型污染路径必须被拒绝', () => {
    const result = pickDefensePaths(defense, ['__proto__.polluted', 'constructor.prototype.x', 'geoRules.__proto__.x']);
    expect(result).toEqual({});
    expect({}.polluted).toBeUndefined();
  });
});

describe('settings 路由契约', () => {
  test('GET settings 声明了 keys 参数且仍走只读权限', () => {
    const source = readFileSync(new URL('../../api/admin/v1/firewall.js', import.meta.url), 'utf8');
    const block = source
      .split('registerSecureRoute(fastify, {')
      .slice(1)
      .find(b => b.includes("name: 'adminFirewallSettings'"));
    expect(block).toContain("method: 'GET'");
    expect(block).toContain('ADMIN_PERMISSIONS.FIREWALL.READ');
    expect(block).toContain("keys: { type: 'string', maxLength: 1000 }");
    expect(block).toContain('pickDefensePaths(');
    // 权限口径不变：不能因为支持按区读取就放宽
    expect(block).not.toContain('FIREWALL.WRITE');
  });
});

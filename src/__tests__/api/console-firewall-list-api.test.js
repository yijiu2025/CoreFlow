/**
 * 防火墙名单与审计 API 契约
 *
 * 沿用 console-firewall-telemetry-api.test.js 的源码块判据：真实加载被测模块，
 * 按 registerSecureRoute 切块断言权限/方法/schema，不手写一份"看起来对"的常量自测。
 *
 * @author yijiu2025
 * @since 2026-12-02
 */
import { describe, test, expect } from '@jest/globals';
import registerConsoleFirewallRoutes from '../../api/admin/v1/firewall.js';
import {
  MANUAL_LIST_KEYS,
  DYNAMIC_LISTS,
  applyListChange
} from '../../framework/ingress/firewall/config/manual-lists.js';
import { readFileSync } from 'node:fs';

const SOURCE = readFileSync(new URL('../../api/admin/v1/firewall.js', import.meta.url), 'utf8');
const blocks = SOURCE.split('registerSecureRoute(fastify, {').slice(1);
const blockOf = name => blocks.find(block => block.includes(`name: '${name}'`)) || '';

describe('防火墙名单管理 API 契约', () => {
  test('模块可真实加载，注册函数是函数', () => {
    expect(typeof registerConsoleFirewallRoutes).toBe('function');
  });

  test('名单增删是高危写接口：只认 WRITE，不认 READ/WALL', () => {
    const block = blockOf('adminFirewallListChange');
    expect(block).toContain("method: 'POST'");
    expect(block).toContain("url: '/firewall/list'");
    expect(block).toContain('ADMIN_PERMISSIONS.FIREWALL.WRITE');
    expect(block).not.toContain('FIREWALL.READ');
    expect(block).not.toContain('FIREWALL.WALL');
  });

  test('list 枚举由真实名单表生成，五类都覆盖且没有遗漏', () => {
    const block = blockOf('adminFirewallListChange');
    expect(block).toContain('[...Object.keys(MANUAL_LIST_KEYS), ...DYNAMIC_LISTS]');
    expect(Object.keys(MANUAL_LIST_KEYS)).toEqual(['blackIps', 'blackUsers', 'whiteIps']);
    expect(DYNAMIC_LISTS).toEqual(['blocked', 'activeWhitelist']);
    // 所有名单都会记审计，没有"改了不留痕"的分支
    expect(SOURCE.match(/type: 'FIREWALL_LIST_CHANGE'/g)).toHaveLength(2);
  });

  test('节点自动探测不落盘：接口返回探测结果，写库仍走 node PATCH', () => {
    const detect = blockOf('adminFirewallNodeDetect');
    expect(detect).toContain("method: 'POST'");
    expect(detect).toContain("url: '/firewall/node/detect'");
    expect(detect).toContain('ADMIN_PERMISSIONS.FIREWALL.WRITE');
    expect(detect).toContain('detectPublicNode(requested)');
    expect(detect).toContain("type: 'FIREWALL_NODE_DETECT'");
    // 探测接口不能自己调 updateServerNodeMetadata（保存必须经人工确认）
    expect(detect).not.toContain('updateServerNodeMetadata');
    expect(blockOf('adminFirewallNodeUpdate')).toContain('updateServerNodeMetadata(request.body)');
  });

  test('审计接口用防火墙读权限，不越域要求 admin:log:read', () => {
    const block = blockOf('adminFirewallAudit');
    expect(block).toContain("url: '/firewall/audit'");
    expect(block).toContain('ADMIN_PERMISSIONS.FIREWALL.READ');
    expect(block).not.toContain('ADMIN_PERMISSIONS.LOG.READ');
    expect(block).toContain('listFirewallAudit(');
  });

  test('名单变更的纯逻辑与 API 分派一致：三类手动名单各自落正确键', () => {
    for (const [list, key] of Object.entries(MANUAL_LIST_KEYS)) {
      const result = applyListChange({}, list, 'add', ['1.2.3.4']);
      expect(result.defense[key]).toEqual(['1.2.3.4']);
    }
  });
});

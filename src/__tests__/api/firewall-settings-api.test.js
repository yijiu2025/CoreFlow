/**
 * 防火墙配置 API 契约测试
 *
 * 钉住两点：配置写入有**独立**权限码（不能复用只读权限）；PATCH body schema
 * 由同一份 spec 生成（数值上下界 / 枚举 / 嵌套对象都在），避免手写 schema 与清洗规则漂移。
 *
 * @author yijiu2025
 * @since 2026-12-02
 */
import { describe, it, expect } from '@jest/globals';
import { ADMIN_PERMISSIONS } from '../../app/admin/permission/index.js';
import { actionMetaRegistry } from '../../framework/security/pbac/index.js';
import { isWildcardMatch } from '../../framework/security/auth/permission/wildcard-match.js';
import { toSettingsJsonProperties } from '../../framework/ingress/firewall/config/schema.js';

describe('防火墙配置 API 契约', () => {
  it('配置写入有独立权限码，不与只读权限混用', () => {
    expect(ADMIN_PERMISSIONS.FIREWALL.READ).toBe('admin:firewall:read');
    expect(ADMIN_PERMISSIONS.FIREWALL.WRITE).toBe('admin:firewall:write');
    expect(ADMIN_PERMISSIONS.FIREWALL.WALL).toBe('admin:firewall:wall');
  });

  it('body schema 由 spec 生成：关键数值 / 枚举 / 嵌套对象都有约束', () => {
    const props = toSettingsJsonProperties();
    const defense = props.defense.properties;

    // toJsonProperties 把 int 统一映射成 number + minimum/maximum
    expect(defense.maxConn).toMatchObject({ type: 'number', minimum: 1 });
    expect(defense.challengeDifficulty).toMatchObject({ type: 'number', minimum: 1, maximum: 5 });
    expect(defense.challengeProvider).toMatchObject({
      type: 'string',
      enum: expect.arrayContaining(['pow', 'turnstile', 'hcaptcha', 'google'])
    });
    // 嵌套对象由子 spec 生成，不能只剩一个空 object
    expect(defense.geoRules.properties.overseasLimit).toMatchObject({ type: 'number', minimum: 1 });
    expect(defense.alert.properties.cooldownMs).toMatchObject({ type: 'number', minimum: 0 });
    // 面板展示层两个键也在 schema 里
    expect(props.activeIpApi).toBeDefined();
    expect(props.showTrajectory).toBeDefined();
  });
});

describe('防火墙权限码契约', () => {
  it('读 / 写 / 大屏 / 通配四码齐备且互不相等', () => {
    const { READ, WRITE, WALL, ALL } = ADMIN_PERMISSIONS.FIREWALL;
    expect(READ).toBe('admin:firewall:read');
    expect(WRITE).toBe('admin:firewall:write');
    expect(WALL).toBe('admin:firewall:wall');
    expect(ALL).toBe('admin:firewall:*');
    expect(new Set([READ, WRITE, WALL, ALL]).size).toBe(4);
  });

  it('大屏码是独立只读码：不与监控读码混用，通配覆盖它', () => {
    const { READ, WRITE, WALL, ALL } = ADMIN_PERMISSIONS.FIREWALL;
    const adminMeta = actionMetaRegistry.find(meta => meta.domain === 'admin');
    const byCode = Object.fromEntries((adminMeta?.actions || []).map(action => [action.code, action]));
    expect(WALL).not.toBe(READ);
    expect(byCode['admin:firewall:wall']?.type).toBe('read');
    // 大屏只读，写权限不能由它顶替；通配/admin 通配都能覆盖
    expect(isWildcardMatch(ALL, WALL)).toBe(true);
    expect(isWildcardMatch(ADMIN_PERMISSIONS.ADMIN.ALL, WALL)).toBe(true);
    expect(isWildcardMatch(READ, WALL)).toBe(false);
    expect(isWildcardMatch(WALL, WRITE)).toBe(false);
  });

  it('权限元数据语义正确：写入按高危、通配单独标注', () => {
    const adminMeta = actionMetaRegistry.find(meta => meta.domain === 'admin');
    const byCode = Object.fromEntries((adminMeta?.actions || []).map(action => [action.code, action]));
    expect(byCode['admin:firewall:read']?.type).toBe('read');
    expect(byCode['admin:firewall:write']?.type).toBe('high_risk');
    expect(byCode['admin:firewall:*']?.type).toBe('wildcard');
  });

  it('通配码覆盖读写两码，但不越域匹配其它模块', () => {
    const { READ, WRITE, ALL } = ADMIN_PERMISSIONS.FIREWALL;
    expect(isWildcardMatch(ALL, READ)).toBe(true);
    expect(isWildcardMatch(ALL, WRITE)).toBe(true);
    expect(isWildcardMatch(ALL, ADMIN_PERMISSIONS.USER.READ)).toBe(false);
    expect(isWildcardMatch(ADMIN_PERMISSIONS.ADMIN.ALL, WRITE)).toBe(true);
  });
});

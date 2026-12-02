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
import { toSettingsJsonProperties } from '../../framework/ingress/firewall/config/schema.js';

describe('防火墙配置 API 契约', () => {
  it('配置写入有独立权限码，不与只读权限混用', () => {
    expect(ADMIN_PERMISSIONS.FIREWALL.READ).toBe('admin:firewall:read');
    expect(ADMIN_PERMISSIONS.FIREWALL.WRITE).toBe('admin:firewall:write');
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

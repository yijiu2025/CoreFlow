/**
 * 藏宝阁会员权益单测
 *
 * 覆盖：
 *   1. tierOf 与 access.service#viewerTier 同口径（admin > vip > public）；
 *   2. 默认配额全 0（不限）—— 新功能不得默认给存量用户上枷锁；
 *   3. 会员等级是 vault 自有 lv（1/2/3），与 IAM rank_level(0-99) 无关；
 *   4. 权益快照结构完整，前端可直接消费；
 *   5. 坏配置回落默认值，不炸。
 */
import { describe, expect, it } from '@jest/globals';
import {
  MEMBER_LEVELS,
  DEFAULT_ENTITLEMENTS,
  tierOf,
  entitlementOf,
  entitlementSnapshot,
  canPublishVisibility
} from '../../app/vault/services/entitlements.service.js';

describe('tierOf · 与角色判据同源', () => {
  it('管理员角色 → admin', () => {
    expect(tierOf(['vault_admin'])).toBe('admin');
    expect(tierOf(['superadmin'])).toBe('admin');
  });
  it('vip 角色 → vip，缺省 → public', () => {
    expect(tierOf(['vault_vip'])).toBe('vip');
    expect(tierOf(['vault_member'])).toBe('public');
    expect(tierOf([])).toBe('public');
  });
});

describe('MEMBER_LEVELS · vault 自有会员等级', () => {
  it('lv 用 1/2/3 自有区间，不含 0-99 的 rank 数值', () => {
    expect(MEMBER_LEVELS.public.lv).toBe(1);
    expect(MEMBER_LEVELS.vip.lv).toBe(2);
    expect(MEMBER_LEVELS.admin.lv).toBe(3);
    expect(MEMBER_LEVELS.public).not.toHaveProperty('rank');
  });
  it('三档都有中文名与 tone', () => {
    expect(MEMBER_LEVELS.admin.name).toBe('藏宝阁管理员');
    expect(MEMBER_LEVELS.vip.name).toBe('高级会员');
    expect(MEMBER_LEVELS.public.tone).toBe('neutral');
  });
});

describe('entitlementOf · 默认值安全', () => {
  it('三档默认配额均为 0（不限），可发布可见性递增', () => {
    expect(DEFAULT_ENTITLEMENTS.tiers.public.maxItems).toBe(0);
    expect(DEFAULT_ENTITLEMENTS.tiers.vip.maxItems).toBe(0);
    expect(entitlementOf('public').maxVisibility).toBe('public');
    expect(entitlementOf('vip').maxVisibility).toBe('vip_only');
    expect(entitlementOf('admin').maxVisibility).toBe('admin_only');
  });
  it('未知档回落 public，不返回 undefined', () => {
    const ent = entitlementOf('unknown');
    expect(ent.memberLevel.lv).toBe(1);
    expect(ent.maxItems).toBe(0);
  });
});

describe('entitlementSnapshot', () => {
  it('结构与 tier 一致，下发 vault 自有 memberLevel', () => {
    const snap = entitlementSnapshot({ roles: ['vault_vip'] });
    expect(snap.tier).toBe('vip');
    expect(snap.memberLevel).toEqual({ lv: 2, name: '高级会员', tone: 'secondary' });
    expect(snap).toHaveProperty('maxItems');
    expect(snap).toHaveProperty('maxVisibility');
    expect(snap).not.toHaveProperty('badge');
  });
  it('管理员档下发最高等级 lv=3', () => {
    const snap = entitlementSnapshot({ roles: ['vault_admin'] });
    expect(snap.memberLevel.lv).toBe(3);
    expect(snap.memberLevel.tone).toBe('warn');
  });
});

describe('canPublishVisibility · maxVisibility 真实校验', () => {
  it('普通会员只能发 public，发 vip_only / admin_only 被拒', () => {
    expect(canPublishVisibility({ roles: ['vault_member'] }, 'public')).toBe(true);
    expect(canPublishVisibility({ roles: [] }, 'public')).toBe(true);
    expect(canPublishVisibility({ roles: ['vault_member'] }, 'vip_only')).toBe(false);
    expect(canPublishVisibility({ roles: ['vault_member'] }, 'admin_only')).toBe(false);
  });
  it('vip 最多发 vip_only，不能发 admin_only', () => {
    expect(canPublishVisibility({ roles: ['vault_vip'] }, 'public')).toBe(true);
    expect(canPublishVisibility({ roles: ['vault_vip'] }, 'vip_only')).toBe(true);
    expect(canPublishVisibility({ roles: ['vault_vip'] }, 'admin_only')).toBe(false);
  });
  it('管理员可发全部可见性（含 admin_only）', () => {
    for (const v of ['public', 'vip_only', 'admin_only']) {
      expect(canPublishVisibility({ roles: ['vault_admin'] }, v)).toBe(true);
      expect(canPublishVisibility({ roles: ['superadmin'] }, v)).toBe(true);
    }
  });
  it('未知可见性 fail-closed', () => {
    expect(canPublishVisibility({ roles: ['vault_admin'] }, 'private')).toBe(false);
    expect(canPublishVisibility({ roles: [] }, undefined)).toBe(false);
  });
});

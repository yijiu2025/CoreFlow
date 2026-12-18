/**
 * 藏宝阁 service 层权限判据契约
 *
 * 钉死两件事（防回归）：
 *   1. hasCode 的通配语义必须与框架 isWildcardMatch / 路由 guard / 前端一致 ——
 *      中段通配 `vault:item:*` 必须命中 `vault:item:write`（历史 bug：旧 hasCode 只认
 *      `*`/`vault:*`/字面量，导致前端亮按钮、service 拒绝）；
 *   2. denies 优先（与 guard#matchSingle 同语义），permissionSnapshot 下发的是
 *      "逐码跑过 hasCode 的有效集"，不含被拒码、不含未展开通配。
 *
 * 🔴 直接加载被测真实函数，不手写副本自测。
 */
import { describe, expect, it } from '@jest/globals';
import {
  hasCode,
  permissionSnapshot,
  isAdmin,
  canWrite,
  canDelete,
  loadAccess,
  membershipExpiresAt
} from '../../app/vault/services/access.service.js';

describe('hasCode · 通配语义与框架同源', () => {
  it('中段通配 vault:item:* 命中 item 下所有码', () => {
    const ctx = { roles: [], permissions: { allows: ['vault:item:*'], denies: [] } };
    expect(hasCode(ctx, 'vault:item:write')).toBe(true);
    expect(hasCode(ctx, 'vault:item:delete')).toBe(true);
  });

  it('中段通配不外溢到其它资源域', () => {
    const ctx = { roles: [], permissions: { allows: ['vault:item:*'], denies: [] } };
    expect(hasCode(ctx, 'vault:template:write')).toBe(false);
  });

  it('vault:* 覆盖全部 vault 码，但不覆盖 app 外的码', () => {
    const ctx = { roles: [], permissions: { allows: ['vault:*'], denies: [] } };
    expect(hasCode(ctx, 'vault:collection:write')).toBe(true);
    expect(hasCode(ctx, 'admin:user:delete')).toBe(false);
  });

  it('denies 压过 allows（含通配 deny）', () => {
    const ctx = {
      roles: [],
      permissions: { allows: ['vault:*'], denies: ['vault:item:delete'] }
    };
    expect(hasCode(ctx, 'vault:item:delete')).toBe(false);
    expect(hasCode(ctx, 'vault:item:write')).toBe(true);
  });

  it('空码 / 非字符串一律 false，不炸', () => {
    const ctx = { roles: [], permissions: { allows: ['*'] } };
    expect(hasCode(ctx, '')).toBe(false);
    expect(hasCode(ctx, null)).toBe(false);
    expect(hasCode(ctx, undefined)).toBe(false);
  });
});

describe('permissionSnapshot · 下发有效权限集', () => {
  it('展开通配为具体码，逐码应用 denies', () => {
    const ctx = {
      roles: ['vault_member'],
      permissions: { allows: ['vault:*'], denies: ['vault:item:delete'] }
    };
    const snap = permissionSnapshot(ctx);
    expect(snap.roles).toEqual(['vault_member']);
    expect(snap.permissions).not.toContain('vault:item:delete');
    expect(snap.permissions).toContain('vault:item:write');
    expect(snap.permissions).toContain('vault:admin:config');
    expect(snap.permissions.every(code => !code.includes('*'))).toBe(true);
  });

  it('管理员展开全部 vault 码（isAdmin 放行）', () => {
    const ctx = { roles: ['vault_admin'], permissions: { allows: [], denies: [] } };
    const snap = permissionSnapshot(ctx);
    expect(isAdmin(ctx)).toBe(true);
    expect(snap.permissions.length).toBeGreaterThan(0);
    expect(snap.permissions).toContain('vault:item:write');
  });

  it('无 allows 的会员拿到空权限集（只读兜底）', () => {
    const snap = permissionSnapshot({ roles: ['vault_member'], permissions: { allows: [], denies: [] } });
    expect(snap.permissions).toEqual([]);
  });
});

describe('canWrite · 沿用 hasCode 判据', () => {
  const creatorCtx = viewerId => ({
    viewerId,
    roles: ['vault_member'],
    permissions: { allows: ['vault:item:write'], denies: [] }
  });

  it('持中段写通配的创作者可新建', () => {
    const ctx = { roles: [], permissions: { allows: ['vault:item:*'], denies: [] } };
    expect(canWrite(ctx)).toBe(true);
  });

  it('写码被 deny 时不可新建', () => {
    const ctx = { roles: [], permissions: { allows: ['vault:*'], denies: ['vault:item:write'] } };
    expect(canWrite(ctx)).toBe(false);
  });

  it('创作者只能改自己创建的条目', () => {
    expect(canWrite(creatorCtx(7), { creatorId: 7 })).toBe(true);
    expect(canWrite(creatorCtx(7), { creatorId: 8 })).toBe(false);
  });

  it('无 creator 的资产仅管理员可改，普通创作者一律拒绝', () => {
    for (const orphan of [{ creatorId: 0 }, { creatorId: null }, { creatorId: undefined }]) {
      expect(canWrite(creatorCtx(7), orphan)).toBe(false);
    }
    expect(canWrite(creatorCtx(7), {})).toBe(false);
  });

  it('管理员可改任意条目（含无 creator 资产）', () => {
    const admin = { viewerId: 7, roles: ['vault_admin'], permissions: { allows: [], denies: [] } };
    expect(canWrite(admin, { creatorId: 8 })).toBe(true);
    expect(canWrite(admin, { creatorId: 0 })).toBe(true);
    expect(canWrite(admin, {})).toBe(true);
  });
});

describe('canDelete · 删除权限码 + 归属（方案 C）', () => {
  const viewer = (userId, allows, roles = ['vault_member']) => ({
    viewerId: userId,
    roles,
    permissions: { allows, denies: [] }
  });
  const both = ['vault:item:write', 'vault:item:delete'];

  it('持 delete 码且为本人条目才可删', () => {
    expect(canDelete(viewer(7, both), { creatorId: 7 })).toBe(true);
    expect(canDelete(viewer(7, both), { creatorId: 8 })).toBe(false);
  });

  it('只有 write 码（无 delete）不可删，写与删分开判', () => {
    const ctx = viewer(7, ['vault:item:write']);
    expect(canWrite(ctx, { creatorId: 7 })).toBe(true);
    expect(canDelete(ctx, { creatorId: 7 })).toBe(false);
  });

  it('delete 被 deny 时即使有 vault:* 也不可删', () => {
    const ctx = { viewerId: 7, roles: [], permissions: { allows: ['vault:*'], denies: ['vault:item:delete'] } };
    expect(canDelete(ctx, { creatorId: 7 })).toBe(false);
  });

  it('管理员放行任意条目（含无 creator 资产）', () => {
    const admin = { viewerId: 7, roles: ['vault_admin'], permissions: { allows: [], denies: [] } };
    expect(canDelete(admin, { creatorId: 8 })).toBe(true);
    expect(canDelete(admin, { creatorId: 0 })).toBe(true);
    expect(canDelete(admin, null)).toBe(true);
  });

  it('无 creator 的资产普通创作者不可删', () => {
    expect(canDelete(viewer(7, both), { creatorId: 0 })).toBe(false);
    expect(canDelete(viewer(7, both), {})).toBe(false);
  });
});

describe('loadAccess · 只下发最小对象归属判据 owned', () => {
  it('本人（有 creator 且等于 viewerId）owned=true，否则 false', () => {
    const ctx = { viewerId: 7, roles: ['vault_member'], permissions: { allows: [], denies: [] } };
    expect(loadAccess(ctx, { creatorId: 7 })).toEqual({ owned: true });
    expect(loadAccess(ctx, { creatorId: 8 })).toEqual({ owned: false });
    expect(loadAccess(ctx, { creatorId: 0 })).toEqual({ owned: false });
  });

  it('管理员 owned=true；不再下发 canEdit / canDelete 合死布尔', () => {
    const admin = { viewerId: 7, roles: ['vault_admin'], permissions: { allows: [], denies: [] } };
    const access = loadAccess(admin, { creatorId: 8 });
    expect(access).toEqual({ owned: true });
    expect('canEdit' in access).toBe(false);
    expect('canDelete' in access).toBe(false);
  });
});

describe('membershipExpiresAt · 到期透出的降级路径', () => {
  it('无有效 userId 返回 null（不查库）', async () => {
    expect(await membershipExpiresAt({ userId: 0, roles: ['vault_vip'] })).toBeNull();
    expect(await membershipExpiresAt({})).toBeNull();
    expect(await membershipExpiresAt(null)).toBeNull();
  });

  it('非会员角色返回 null（不查库）', async () => {
    expect(await membershipExpiresAt({ userId: 7, roles: ['vault_member'] })).toBeNull();
    expect(await membershipExpiresAt({ userId: 7, roles: [] })).toBeNull();
  });
});

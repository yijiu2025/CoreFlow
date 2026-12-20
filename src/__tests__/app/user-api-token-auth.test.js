/**
 * 个人令牌认证装配（api-token-auth.js 真身）
 *
 * 锁定令牌作用域 + 具体权限的接线：
 *   · 按令牌 app_id 调用 getPermissions，且携带 permissionFilter；
 *   · 返回的 user 带 tokenPermissions（供 guard freshPermission 回源沿用）与 appId 作用域；
 *   · 账号被禁用 / 权限加载失败一律拒绝。
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';

const state = {
  hit: null,
  user: null,
  permResult: { roles: [], permissions: { allows: [], denies: [] } },
  permCalls: []
};

jest.unstable_mockModule('../../app/user/services/token.service.js', () => ({
  default: {
    verify: async () => state.hit
  }
}));

jest.unstable_mockModule('../../app/user/dao/user.js', () => ({
  default: {
    findAuthById: async () => state.user
  }
}));

jest.unstable_mockModule('../../framework/security/auth/index.js', () => ({
  getPermissions: async (userId, appId, opts) => {
    state.permCalls.push({ userId, appId, opts });
    return state.permResult;
  }
}));

const { default: authenticateByApiToken } = await import('../../app/user/services/api-token-auth.js');

beforeEach(() => {
  state.hit = {
    id: 11,
    userId: 7,
    name: 'AI 入库',
    appId: 'vault',
    permissions: ['vault:item:read'],
    scopes: ['profile']
  };
  state.user = { id: 7, uid: 'uid-7', username: 'alice', email: 'a@example.com', avatar: null, status: 1 };
  state.permResult = {
    roles: ['vault_vip'],
    permissions: { allows: ['vault:item:read'], denies: [] }
  };
  state.permCalls = [];
});

describe('authenticateByApiToken：作用域与权限过滤', () => {
  it('按令牌 app_id 加载该应用权限，并传入令牌权限白名单', async () => {
    const user = await authenticateByApiToken('plain');

    expect(state.permCalls).toEqual([
      {
        userId: 7,
        appId: 'vault',
        opts: { scopedCredential: true, permissionFilter: ['vault:item:read'] }
      }
    ]);
    expect(user).toMatchObject({
      userId: 7,
      appId: 'vault',
      tokenType: 'api_token',
      tokenId: 11,
      tokenPermissions: ['vault:item:read'],
      tokenScopes: ['profile'],
      roles: ['vault_vip'],
      permissions: { allows: ['vault:item:read'], denies: [] }
    });
  });

  it('历史令牌 permissions=null → 不传 permissionFilter（继承账号在该应用下的权限）', async () => {
    state.hit = { ...state.hit, permissions: null };

    const user = await authenticateByApiToken('plain');

    expect(state.permCalls[0].opts).toEqual({ scopedCredential: true, permissionFilter: null });
    expect(user.tokenPermissions).toBeNull();
  });

  it('令牌缺少 app_id → 回落到 admin 作用域', async () => {
    state.hit = { ...state.hit, appId: undefined };

    const user = await authenticateByApiToken('plain');

    expect(state.permCalls[0].appId).toBe('admin');
    expect(user.appId).toBe('admin');
  });

  it('账号禁用 / 权限加载失败 → 返回 null（fail-closed）', async () => {
    state.user = { ...state.user, status: 0 };
    await expect(authenticateByApiToken('plain')).resolves.toBeNull();

    state.user = { id: 7, uid: 'uid-7', username: 'alice', status: 1 };
    state.permCalls = [];
    // 通过让 mock 抛错模拟库抖动
    const original = state.permResult;
    state.permResult = Promise.reject(new Error('db down'));
    await expect(authenticateByApiToken('plain')).resolves.toBeNull();
    state.permResult = original;
  });
});

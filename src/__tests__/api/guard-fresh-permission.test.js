/**
 * 第 4 层（敏感操作回源校验）的行为验证
 *
 * 直接调用真实的 `applyGuardLogic`（不是内联副本），用假 request/reply 驱动。
 * 覆盖三条关键分支：
 * 1. freshPermission=true → 调用 getPermissions({ fresh: true })
 * 2. 回源失败 → **拒绝**（fail-closed），不是放行
 * 3. 回源成功 → 用回源权限覆盖 request.state.user，后续 requirePermission 读到新值
 * 4. freshPermission 未声明 → 不产生额外查询
 */
import { jest } from '@jest/globals';

const calls = [];
jest.unstable_mockModule('../../framework/security/auth/permission/perm-cache.js', async () => ({
  // 2026-11-01 auth 拆子目录后走 index.js 门面，门面 re-export 需要完整导出面，
  // 展开真身只覆盖 getPermissions 意图桩
  ...(await jest.requireActual('../../framework/security/auth/permission/perm-cache.js')),
  getPermissions: jest.fn(async (userId, appId, opts) => {
    calls.push({ userId, appId, opts });
    if (appId === '__boom__') throw new Error('DB 不可达');
    return { roles: ['r_fresh'], permissions: { allows: ['iam:role:assign'], denies: [] } };
  })
}));

// guard.js 还依赖 guard-config / ip / log，用真实模块即可（无副作用）
const { __test__applyGuardLogic } = await import('../../api/guard.js');

const makeReply = () => {
  const r = {
    sent: false,
    statusCode: 200,
    body: null,
    result: {
      forbidden: msg => {
        r.sent = true;
        r.statusCode = 403;
        r.body = { forbidden: msg };
        return r;
      },
      unauth: msg => {
        r.sent = true;
        r.statusCode = 401;
        r.body = { unauth: msg };
        return r;
      }
    },
    code(c) {
      r.statusCode = c;
      return r;
    },
    send(b) {
      r.sent = true;
      r.body = b;
      return r;
    }
  };
  return r;
};

// 真实 state.user 形状（plugin.js/bearer-auth.js 装配契约）：sub/uid = 对外 UUID 字符串，
// userId = 数字主键。🔴 这里必须保持该形状——曾因夹具写 sub: 7（数值当主键）掩盖了
// guard 把 user.sub（实为 UUID）传给 getPermissions 的 P1 缺陷（查空 → fresh 路由必 403）。
const makeRequest = (
  user = {
    sub: 'uid-uuid-string',
    userId: 7,
    appId: 'app1',
    roles: ['r_old'],
    permissions: { allows: [], denies: [] }
  }
) => ({
  ip: '127.0.0.1',
  state: { user },
  headers: {}
});

describe('敏感操作回源校验（第 4 层）', () => {
  beforeEach(() => {
    calls.length = 0;
  });

  test('freshPermission=true → 以 fresh:true 回源', async () => {
    const req = makeRequest();
    const reply = makeReply();
    await __test__applyGuardLogic({ enabled: true, freshPermission: true }, req, reply);
    expect(calls).toHaveLength(1);
    /* 会话凭证：scopedCredential=false（GLOBAL 的 `*` 照常生效） */
    expect(calls[0].opts).toEqual({ fresh: true, scopedCredential: false });
    // 🔴 必须传数字主键 userId，不能传 sub（UUID）：UserRole.user_id 是数字列，
    // 传 uid 会静默查空 → fresh 恒为空权限 → 敏感操作路由必 403
    expect(calls[0].userId).toBe(7);
    expect(calls[0].userId).not.toBe(req.state.user.sub);
    expect(calls[0].appId).toBe('app1');
  });

  test('Bearer token → 回源时声明 scopedCredential（GLOBAL 的 `*` 要收窄）', async () => {
    /*
     * 🔴 这条是最容易被漏掉的地方：第 4 层是"最该收紧"的一层，若这里不带凭证类型，
     *    超管用别家应用的 token 打敏感接口时，回源会把 `*` 重新读回来 —— 前一道闸白关。
     */
    const req = makeRequest({
      sub: 'uid-uuid-string',
      userId: 7,
      appId: 'admin',
      roles: ['superadmin'],
      permissions: { allows: ['admin:*'], denies: [] },
      tokenType: 'bearer'
    });
    const reply = makeReply();
    await __test__applyGuardLogic({ enabled: true, freshPermission: true }, req, reply);
    expect(calls).toHaveLength(1);
    expect(calls[0].opts).toEqual({ fresh: true, scopedCredential: true });
  });

  test('个人令牌（api_token）→ 回源沿用令牌作用域与权限白名单', async () => {
    const req = makeRequest({
      sub: 'uid-uuid-string',
      userId: 7,
      appId: 'vault',
      roles: ['vault_member'],
      permissions: { allows: ['vault:item:read'], denies: [] },
      tokenType: 'api_token',
      tokenPermissions: ['vault:item:read']
    });
    const reply = makeReply();
    await __test__applyGuardLogic({ enabled: true, freshPermission: true }, req, reply);
    expect(calls).toHaveLength(1);
    expect(calls[0].appId).toBe('vault');
    expect(calls[0].opts).toEqual({
      fresh: true,
      scopedCredential: true,
      permissionFilter: ['vault:item:read']
    });
  });

  test('个人令牌未设权限白名单（继承账号权限）→ 回源不带 permissionFilter', async () => {
    const req = makeRequest({
      sub: 'uid-uuid-string',
      userId: 7,
      appId: 'admin',
      roles: ['admin_viewer'],
      permissions: { allows: ['admin:user:read'], denies: [] },
      tokenType: 'api_token',
      tokenPermissions: null
    });
    const reply = makeReply();
    await __test__applyGuardLogic({ enabled: true, freshPermission: true }, req, reply);
    expect(calls).toHaveLength(1);
    expect(calls[0].opts).toEqual({ fresh: true, scopedCredential: true });
  });

  test('client_token（无数字主键）→ 403 拒绝，不发起回源', async () => {
    const req = makeRequest({
      sub: 'client-id',
      userId: null,
      roles: [],
      permissions: { allows: [], denies: [] },
      tokenType: 'client_token'
    });
    const reply = makeReply();
    await __test__applyGuardLogic({ enabled: true, freshPermission: true }, req, reply);
    expect(calls).toHaveLength(0);
    expect(reply.statusCode).toBe(403);
    expect(reply.body.forbidden).toContain('无用户级权限语义');
  });

  test('回源结果覆盖 request.state.user（后续 requirePermission 读新值）', async () => {
    const req = makeRequest();
    const reply = makeReply();
    await __test__applyGuardLogic(
      { enabled: true, freshPermission: true, requirePermission: 'iam:role:assign' },
      req,
      reply
    );
    expect(req.state.user.roles).toEqual(['r_fresh']);
    expect(req.state.user.permissions.allows).toEqual(['iam:role:assign']);
    expect(reply.sent).toBe(false); // 新权限允许该操作 → 放行
  });

  test('回源失败 → 拒绝（fail-closed），不是放行', async () => {
    const req = makeRequest({
      sub: 'uid-uuid-string',
      userId: 7,
      appId: '__boom__',
      roles: [],
      permissions: { allows: [], denies: [] }
    });
    const reply = makeReply();
    await __test__applyGuardLogic({ enabled: true, freshPermission: true }, req, reply);
    expect(reply.sent).toBe(true);
    expect(reply.statusCode).toBe(403);
    expect(reply.body.forbidden).toContain('权限校验服务不可用');
  });

  test('未登录 + freshPermission → 401', async () => {
    const req = makeRequest();
    req.state.user = null;
    const reply = makeReply();
    await __test__applyGuardLogic({ enabled: true, freshPermission: true }, req, reply);
    expect(reply.statusCode).toBe(401);
  });

  test('未声明 freshPermission → 零额外查询（普通读接口不付这个成本）', async () => {
    const req = makeRequest();
    const reply = makeReply();
    await __test__applyGuardLogic({ enabled: true, requireLogin: true }, req, reply);
    expect(calls).toHaveLength(0);
    expect(reply.sent).toBe(false);
  });

  test('缺 appId 时回退 GLOBAL（与 perm-cache 的全局语义一致）', async () => {
    const req = makeRequest({ sub: 'uid-uuid-string', userId: 7, roles: [], permissions: { allows: [], denies: [] } });
    const reply = makeReply();
    await __test__applyGuardLogic({ enabled: true, freshPermission: true }, req, reply);
    expect(calls[0].appId).toBe('GLOBAL');
  });

  test('回源后权限不足 → 403（回源不是为了放行，而是为了拿到真值）', async () => {
    const req = makeRequest();
    const reply = makeReply();
    await __test__applyGuardLogic(
      { enabled: true, freshPermission: true, requirePermission: 'iam:policy:delete' },
      req,
      reply
    );
    expect(reply.statusCode).toBe(403);
    expect(reply.body.forbidden).toContain('权限不足');
  });
});

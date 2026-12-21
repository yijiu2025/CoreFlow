/**
 * 个人 API 令牌服务（token.service.js 真身）：签发 / 默认有效期 / 校验 / 吊销
 *
 * 覆盖本次安全加固点：
 *   1. 未传 expiresInDays 时默认 90 天（不再默认永不过期）；
 *   2. 库里只落 sha256 与前 12 位 prefix，明文只出现在 create 返回值一次；
 *   3. 已吊销 / 已过期的令牌 verify 返回 null；
 *   4. 吊销只能操作自己的令牌（别人的 id → 404）。
 *
 * DAO 用内存模型替换（不碰 DB）；被测试的是 token.service 的真实策略与计算。
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';

const db = {
  rows: [],
  nextId: 1,
  touchCalls: 0,
  accountPermissions: { allows: ['admin:user:read', 'vault:item:read'], denies: [] }
};

jest.unstable_mockModule('../../framework/security/auth/index.js', () => ({
  getPermissions: async () => ({
    roles: [],
    permissions: {
      allows: [...db.accountPermissions.allows],
      denies: [...db.accountPermissions.denies]
    }
  })
}));

jest.unstable_mockModule('../../app/user/dao/api-token.js', () => ({
  listActiveByUser: async userId =>
    db.rows.filter(r => r.user_id === userId && !r.revoked_at && (!r.expires_at || r.expires_at > new Date())),
  countActiveByUser: async userId =>
    db.rows.filter(r => r.user_id === userId && !r.revoked_at && (!r.expires_at || r.expires_at > new Date())).length,
  createRow: async payload => {
    const row = { id: db.nextId++, ...payload, createdAt: new Date() };
    db.rows.push(row);
    return row;
  },
  findActiveByHash: async tokenHash => db.rows.find(r => r.token_hash === tokenHash && !r.revoked_at) || null,
  revokeById: async ({ userId, id }) => {
    const row = db.rows.find(r => r.id === id && r.user_id === userId && !r.revoked_at);
    if (!row) return 0;
    row.revoked_at = new Date();
    return 1;
  },
  touchLastUsed: async (row, at) => {
    db.touchCalls += 1;
    row.last_used_at = at;
  }
}));

const { default: tokenService, hashToken } = await import('../../app/user/services/token.service.js');

const DAY = 24 * 60 * 60 * 1000;

beforeEach(() => {
  db.rows = [];
  db.nextId = 1;
  db.touchCalls = 0;
  db.accountPermissions = { allows: ['admin:user:read', 'vault:item:read'], denies: [] };
});

describe('token.service 签发与默认有效期', () => {
  it('未传 expiresInDays → 默认 90 天后过期（不是永不过期）', async () => {
    const before = Date.now();
    const created = await tokenService.create({ userId: 7, name: '脚本' });
    const exp = new Date(created.expiresAt).getTime();
    expect(exp).toBeGreaterThanOrEqual(before + 89 * DAY);
    expect(exp).toBeLessThanOrEqual(Date.now() + 91 * DAY);
    expect(created.expired).toBe(false);
  });

  it('明文只回一次：库里只存 sha256 与前 12 位 prefix，默认 scopes=[profile]', async () => {
    const created = await tokenService.create({ userId: 7, name: '脚本' });
    const row = db.rows[0];
    expect(row.token_hash).toBe(hashToken(created.token));
    expect(row.token_hash).not.toBe(created.token);
    expect(row.prefix).toBe(created.token.slice(0, 12));
    expect(row.scopes).toEqual(['profile']);
    expect(created.token.length).toBeGreaterThanOrEqual(40);
  });

  it('显式 expiresInDays=7 → 按 7 天计算', async () => {
    const created = await tokenService.create({ userId: 7, name: 'AI', expiresInDays: 7 });
    const exp = new Date(created.expiresAt).getTime();
    expect(exp).toBeLessThanOrEqual(Date.now() + 8 * DAY);
  });

  it('默认作用域 admin、permissions=null（继承账号权限）', async () => {
    const created = await tokenService.create({ userId: 7, name: '脚本' });
    expect(created.appId).toBe('admin');
    expect(created.permissions).toBeNull();
    expect(db.rows[0].app_id).toBe('admin');
    expect(db.rows[0].permissions).toBeNull();
  });

  it('支持指定应用作用域与具体权限（须在账号当前权限内）', async () => {
    const created = await tokenService.create({
      userId: 7,
      name: 'AI 入库',
      appId: 'vault',
      permissions: ['vault:item:read']
    });
    expect(created.appId).toBe('vault');
    expect(created.permissions).toEqual(['vault:item:read']);
    expect(db.rows[0].app_id).toBe('vault');
    expect(db.rows[0].permissions).toEqual(['vault:item:read']);
  });

  it('越权权限（账号当前没有）→ 拒绝签发', async () => {
    await expect(
      tokenService.create({ userId: 7, name: 'AI', appId: 'vault', permissions: ['vault:item:write'] })
    ).rejects.toThrow('无权授予权限');
  });

  it('被 deny 的权限 → 拒绝签发', async () => {
    db.accountPermissions = { allows: ['vault:item:read'], denies: ['vault:item:read'] };
    await expect(
      tokenService.create({ userId: 7, name: 'AI', appId: 'vault', permissions: ['vault:item:read'] })
    ).rejects.toThrow('无权授予权限');
  });

  it('不能把具体权限扩大成通配（vault:item:read → vault:item:*）', async () => {
    db.accountPermissions = { allows: ['vault:item:read'], denies: [] };
    await expect(
      tokenService.create({ userId: 7, name: 'AI', appId: 'vault', permissions: ['vault:item:*'] })
    ).rejects.toThrow('无权授予权限');
  });

  it('请求通配与 deny 有交集（vault:item:* vs deny vault:item:write）→ 拒绝签发', async () => {
    db.accountPermissions = { allows: ['vault:*'], denies: ['vault:item:write'] };
    await expect(
      tokenService.create({ userId: 7, name: 'AI', appId: 'vault', permissions: ['vault:item:*'] })
    ).rejects.toThrow('无权授予权限');
    // 未被 deny 覆盖的具体权限仍可授予
    await expect(
      tokenService.create({ userId: 7, name: 'AI', appId: 'vault', permissions: ['vault:item:read'] })
    ).resolves.toMatchObject({ permissions: ['vault:item:read'] });
  });

  it('不能跨命名空间授权（vault 作用域令牌不能授 admin 权限）', async () => {
    db.accountPermissions = { allows: ['vault:*'], denies: [] };
    await expect(
      tokenService.create({ userId: 7, name: 'AI', appId: 'vault', permissions: ['admin:user:read'] })
    ).rejects.toThrow('无权授予权限');
  });

  it('显式空权限数组 / 全量通配 * / GLOBAL 作用域 → 拒绝', async () => {
    await expect(tokenService.create({ userId: 7, name: 'x', permissions: [] })).rejects.toThrow('至少选择一个权限');
    await expect(tokenService.create({ userId: 7, name: 'x', permissions: ['*'] })).rejects.toThrow('全量通配');
    await expect(tokenService.create({ userId: 7, name: 'x', appId: 'GLOBAL' })).rejects.toThrow('不能是 GLOBAL');
  });

  it('list：返回作用域候选与当前应用下账号可授予的权限候选', async () => {
    db.accountPermissions = { allows: ['vault:item:read', 'vault:template:read'], denies: [] };

    const data = await tokenService.list(7, 'vault');

    expect(data.selectedAppId).toBe('vault');
    expect(data.tokens).toEqual([]);
    expect(data.defaultExpiresDays).toBe(90);
    expect(data.availableApps.map(item => item.id)).toContain('admin');
    expect(data.availablePermissions.map(item => item.code)).toEqual(['vault:item:read', 'vault:template:read']);
  });
});

describe('token.service 校验与吊销', () => {
  it('有效令牌 verify 命中并写 last_used_at；吊销后返回 null', async () => {
    const created = await tokenService.create({
      userId: 7,
      name: '脚本',
      appId: 'vault',
      permissions: ['vault:item:read'],
      expiresInDays: 7
    });
    const hit = await tokenService.verify(created.token);
    expect(hit).toMatchObject({
      id: created.id,
      userId: 7,
      appId: 'vault',
      permissions: ['vault:item:read']
    });
    expect(db.rows[0].last_used_at).toBeInstanceOf(Date);

    await tokenService.revoke({ userId: 7, id: created.id });
    await expect(tokenService.verify(created.token)).resolves.toBeNull();
  });

  it('last_used_at 写库节流：60 秒内重复校验不重复写库', async () => {
    const created = await tokenService.create({ userId: 7, name: '脚本', expiresInDays: 7 });
    await tokenService.verify(created.token);
    await tokenService.verify(created.token);
    expect(db.touchCalls).toBe(1);

    // 超过 60 秒后再校验会更新
    db.rows[0].last_used_at = new Date(Date.now() - 61 * 1000);
    await tokenService.verify(created.token);
    expect(db.touchCalls).toBe(2);
  });

  it('已过期令牌 verify 返回 null', async () => {
    const created = await tokenService.create({ userId: 7, name: '脚本', expiresInDays: 1 });
    db.rows[0].expires_at = new Date(Date.now() - 1000);
    await expect(tokenService.verify(created.token)).resolves.toBeNull();
  });

  it('DB 读回的 permissions / scopes 是 JSON 字符串（MySQL LONGTEXT）时仍正确解析', async () => {
    const created = await tokenService.create({
      userId: 7,
      name: 'AI',
      appId: 'vault',
      permissions: ['vault:item:read']
    });
    // 模拟 Sequelize 从 LONGTEXT 读回：数组变成了 JSON 字符串
    db.rows[0].permissions = JSON.stringify(['vault:item:read']);
    db.rows[0].scopes = JSON.stringify(['profile', 'email']);

    const hit = await tokenService.verify(created.token);
    expect(hit.permissions).toEqual(['vault:item:read']);
    expect(hit.scopes).toEqual(['profile', 'email']);

    const listed = await tokenService.list(7, 'vault');
    expect(listed.tokens[0].permissions).toEqual(['vault:item:read']);
    expect(listed.tokens[0].scopes).toEqual(['profile', 'email']);
  });

  it('permissions 非空但 JSON 损坏 → fail-closed 拒绝令牌（不退化成继承全部权限）', async () => {
    const created = await tokenService.create({
      userId: 7,
      name: 'AI',
      appId: 'vault',
      permissions: ['vault:item:read']
    });
    db.rows[0].permissions = '{broken';
    await expect(tokenService.verify(created.token)).resolves.toBeNull();
  });

  it('吊销别人的令牌：按 404 拒绝', async () => {
    const created = await tokenService.create({ userId: 7, name: '脚本' });
    await expect(tokenService.revoke({ userId: 8, id: created.id })).rejects.toThrow('令牌不存在或已删除');
    await expect(tokenService.revoke({ userId: 8, id: created.id })).rejects.toMatchObject({ statusCode: 404 });
  });
});

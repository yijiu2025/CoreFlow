/**
 * 会话存活判定（session-liveness.js 真身）
 *
 * 覆盖设备管理页的两个关键口径：
 *   1. Redis 里仍活着的会话能被读出来（过期的 sid 跳过）；
 *   2. DB session_tokens 缺失对应行时，用 Redis 活跃会话补合成行，
 *      避免账号明明在线、设备页却显示「设备（0）」。
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';

const redis = { sessions: new Map(), index: new Map() };

jest.unstable_mockModule('../../../../framework/security/auth/session/session-store.js', () => ({
  sessionStore: {
    get: async sid => redis.sessions.get(sid) ?? null
  },
  userSessionsStore: {
    zRangeByScore: async uid => redis.index.get(String(uid)) ?? []
  },
  sidHash: sid => `hash:${sid}`
}));

const { listLiveSessions, listLiveTokenHashes, mergeLiveSessionRows } =
  await import('../../../../framework/security/auth/session/session-liveness.js');

beforeEach(() => {
  redis.sessions.clear();
  redis.index.clear();
});

describe('listLiveSessions / listLiveTokenHashes', () => {
  it('返回仍存在的 Redis 会话并跳过索引里的过期 sid', async () => {
    redis.index.set('1', ['sid-a', 'sid-gone']);
    redis.sessions.set('sid-a', {
      userId: 1,
      appId: 'admin',
      deviceId: 'WEB-1',
      ip: '127.0.0.1',
      userAgent: 'UA',
      lastActiveAt: 1797779037
    });

    const live = await listLiveSessions(1);
    expect(live).toHaveLength(1);
    expect(live[0]).toMatchObject({ sid: 'sid-a', token: 'hash:sid-a' });

    const hashes = await listLiveTokenHashes(1);
    expect(hashes).toEqual(new Set(['hash:sid-a']));
  });

  it('Redis 读取失败返回 null（不能当成空集合）', async () => {
    const original = redis.index.get;
    redis.index.get = () => {
      throw new Error('redis down');
    };
    await expect(listLiveSessions(1)).resolves.toBeNull();
    await expect(listLiveTokenHashes(1)).resolves.toBeNull();
    redis.index.get = original;
  });
});

describe('mergeLiveSessionRows', () => {
  it('DB 没有对应 token 时补合成行，并生成负数 id', () => {
    const live = [
      {
        token: 'hash:sid-a',
        session: {
          appId: 'admin',
          deviceId: 'WEB-1',
          ip: '127.0.0.1',
          userAgent: 'UA',
          deviceFingerprint: 'fp',
          lastActiveAt: 1797779037
        }
      }
    ];

    const rows = mergeLiveSessionRows([], 1, live);

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: -1,
      user_id: 1,
      app_id: 'admin',
      device_id: 'WEB-1',
      ip: '127.0.0.1',
      user_agent: 'UA',
      device_fingerprint: 'fp',
      revoked: false,
      token: 'hash:sid-a'
    });
    expect(rows[0].last_active).toBeInstanceOf(Date);
  });

  it('DB 已有同 token 行时不重复补行', () => {
    const dbRows = [{ id: 9, user_id: 1, app_id: 'admin', device_id: 'WEB-1', token: 'hash:sid-a' }];
    const live = [{ token: 'hash:sid-a', session: { appId: 'admin', deviceId: 'WEB-1' } }];

    const rows = mergeLiveSessionRows(dbRows, 1, live);
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe(9);
  });

  it('Redis 不可用（liveSessions=null）时原样返回 DB 行', () => {
    const dbRows = [{ id: 1, token: 'x' }];
    expect(mergeLiveSessionRows(dbRows, 1, null)).toEqual(dbRows);
  });
});

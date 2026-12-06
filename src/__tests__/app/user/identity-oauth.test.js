/**
 * 第三方账号绑定：OAuth2 授权码引擎
 *
 * 守四条边界（任意一条破了都能"把别人的账号绑到自己名下"或"绑不上还以为绑上了"）：
 *   1. `available` 完全由配置派生 —— 没填 clientId/secret 的平台既不能列成可绑定，也不能发起；
 *   2. state 一次性 + 与 provider 绑定 + TTL 由服务端持有，回调缺 state 一律拒；
 *   3. `userId` 只来自 state（发起授权时写进去的），回调参数里的任何 userId 都不参与；
 *   4. `client_secret` 不进 URL、不进日志、不进错误信息。
 *
 * DAO 与 fetch 都是替身：本文件测的是"编排与判据"，SQL 与网络不该进单测。
 * 🔴 mock 路径必须与业务代码 import 的是**同一个文件**（`app/user/dao/identity-binding.js`），
 *    否则替身不生效、用例会真去连库。
 *
 * @author yijiu2025
 * @since 2026-11-22
 */
import { describe, test, expect, beforeEach, afterEach, beforeAll, jest } from '@jest/globals';

/** DAO 替身：必须导出真实模块的**全部**名字（窄替身会在加载期就炸） */
const daoMock = {
  listByUser: jest.fn(),
  findByIdAndUser: jest.fn(),
  findByProviderUid: jest.fn(),
  createRow: jest.fn(),
  removeRow: jest.fn(),
  countByUser: jest.fn(),
  countActiveCredentials: jest.fn()
};

jest.unstable_mockModule('../../../app/user/dao/identity-binding.js', () => daoMock);

/** 被测模块与配置模块（动态 import：必须晚于上面的 mock 注册） */
let oauth;
let identityConfigModule;

beforeAll(async () => {
  oauth = await import('../../../app/user/services/identity-oauth.service.js');
  identityConfigModule = await import('../../../app/user/config/identity.js');
});

/**
 * 内存版 KV（替代 Redis / MapStore）
 *
 * ⚠️ 默认 `parseOnGet: true` = **RedisStore 的真实行为**：它在 `get` 内部已经
 * `safeParse` 过，拿到的是对象而不是字符串。MapStore 则原样返回字符串。
 * 两个后端形态不同，这正是"接了 Redis 才复现"那类 bug 的温床，所以默认按 Redis 走，
 * 另一个形态单独用一个用例覆盖。
 *
 * 方法名也照生产实现：`set / get / delete`（不是 `del`）。
 *
 * @param {object} [options] 选项
 * @param {boolean} [options.parseOnGet=true] get 时是否返回已解析对象
 * @returns {object} 存储替身
 */
function createMemoryStore({ parseOnGet = true } = {}) {
  const map = new Map();
  return {
    map,
    async set(key, value) {
      map.set(key, value);
    },
    async get(key) {
      if (!map.has(key)) return null;
      const value = map.get(key);
      return parseOnGet ? JSON.parse(value) : value;
    },
    async delete(key) {
      map.delete(key);
    }
  };
}

/**
 * 构造 fetch 响应替身
 *
 * @param {object} params 参数
 * @param {boolean} [params.ok=true] 是否 2xx
 * @param {number} [params.status=200] 状态码
 * @param {object} [params.json] JSON 响应体（走 .json()）
 * @param {string} [params.text] 文本响应体（走 .text()）
 * @param {string} [params.contentType='application/json'] Content-Type
 * @returns {object} 响应替身
 */
function jsonResponse({ ok = true, status = 200, json, text, contentType = 'application/json' }) {
  const body = text !== undefined ? text : JSON.stringify(json ?? {});
  return {
    ok,
    status,
    headers: { get: () => contentType },
    text: async () => body,
    json: async () => (json !== undefined ? json : JSON.parse(body))
  };
}

/** 测试用 provider 表：一个已配置、一个已配置+PKCE、一个未填密钥、一个不支持 */
const TEST_CATALOG = {
  gh: {
    label: 'GitHub',
    supported: true,
    clientId: 'cid-gh',
    clientSecret: 'secret-gh',
    authorizeUrl: 'https://gh.test/authorize',
    tokenUrl: 'https://gh.test/token',
    userInfoUrl: 'https://gh.test/user',
    scope: 'read:user',
    usePkce: false,
    uidField: 'id',
    nameField: 'login'
  },
  gg: {
    label: 'Google',
    supported: true,
    clientId: 'cid-gg',
    clientSecret: 'secret-gg',
    authorizeUrl: 'https://gg.test/authorize',
    tokenUrl: 'https://gg.test/token',
    userInfoUrl: 'https://gg.test/userinfo',
    scope: 'openid email',
    usePkce: true,
    uidField: 'sub',
    nameField: 'name'
  },
  nokey: {
    label: '未配置平台',
    supported: true,
    clientId: '',
    clientSecret: '',
    authorizeUrl: 'https://nokey.test/authorize',
    tokenUrl: 'https://nokey.test/token',
    userInfoUrl: 'https://nokey.test/user'
  },
  legacy: {
    label: '老平台',
    supported: false,
    reason: '协议不是标准 OAuth2'
  }
};

/** 发起授权用的假请求 */
const fakeRequest = {
  url: '/api/user/v1/identities/gh/authorize',
  protocol: 'https',
  headers: { host: 'api.test' }
};

let store;

beforeEach(() => {
  store = createMemoryStore();
  oauth.setStateStoreForTesting(store);
  identityConfigModule.setProviderCatalogForTesting(TEST_CATALOG);
  daoMock.findByProviderUid.mockReset().mockResolvedValue(null);
  daoMock.createRow.mockReset().mockResolvedValue({ id: 1 });
});

afterEach(() => {
  oauth.setStateStoreForTesting(null);
  identityConfigModule.setProviderCatalogForTesting(null);
  delete globalThis.fetch;
});

describe('provider 可用性：完全由配置派生', () => {
  test('未登记的平台不可绑定', () => {
    expect(identityConfigModule.resolveProvider('nope').available).toBe(false);
  });

  test('填了 clientId / clientSecret 才算可绑定', () => {
    expect(identityConfigModule.resolveProvider('gh').available).toBe(true);
    expect(identityConfigModule.resolveProvider('nokey').available).toBe(false);
    expect(identityConfigModule.resolveProvider('nokey').reason).toContain('clientId');
  });

  test('supported=false 的平台即使填了密钥也不可用（并给出自身原因）', () => {
    const resolved = identityConfigModule.resolveProvider('legacy');
    expect(resolved.available).toBe(false);
    expect(resolved.reason).toBe('协议不是标准 OAuth2');
  });

  test('清单接口与 authorize 读同一个判据', () => {
    const listed = identityConfigModule.listProviders();
    expect(listed.map(item => item.provider)).toEqual(['gh', 'gg', 'nokey', 'legacy']);
    expect(listed.find(item => item.provider === 'gh').available).toBe(true);
    // 清单里不带内部 config（避免把 clientSecret 顺着接口漏出去）
    expect(listed.every(item => item.config === undefined)).toBe(true);
  });
});

describe('发起授权', () => {
  test('未配置的平台不能发起（按钮与后端同源）', async () => {
    await expect(oauth.authorize({ userId: 7, provider: 'nokey', request: fakeRequest })).rejects.toThrow(/clientId/);
    await expect(oauth.authorize({ userId: 7, provider: 'nope', request: fakeRequest })).rejects.toThrow();
  });

  test('授权地址含必要参数，且不含 clientSecret', async () => {
    const { authorizeUrl, expiresIn } = await oauth.authorize({ userId: 7, provider: 'gh', request: fakeRequest });
    const url = new URL(authorizeUrl);

    expect(url.origin + url.pathname).toBe('https://gh.test/authorize');
    expect(url.searchParams.get('client_id')).toBe('cid-gh');
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('scope')).toBe('read:user');
    expect(url.searchParams.get('state')).toMatch(/^[\w-]{20,}$/);
    expect(expiresIn).toBeGreaterThan(0);

    // 🔴 密钥绝不能出现在浏览器可见的 URL 里
    expect(authorizeUrl).not.toContain('secret-gh');
    expect(url.searchParams.get('client_secret')).toBeNull();
  });

  test('回调地址按请求推导，且与路由前缀一致', async () => {
    const { authorizeUrl } = await oauth.authorize({ userId: 7, provider: 'gh', request: fakeRequest });
    expect(new URL(authorizeUrl).searchParams.get('redirect_uri')).toBe(
      'https://api.test/api/user/v1/identities/gh/callback'
    );
  });

  test('usePkce=false 的平台不带 code_challenge，true 的带 S256', async () => {
    const plain = new URL((await oauth.authorize({ userId: 7, provider: 'gh', request: fakeRequest })).authorizeUrl);
    expect(plain.searchParams.get('code_challenge')).toBeNull();

    const pkce = new URL((await oauth.authorize({ userId: 7, provider: 'gg', request: fakeRequest })).authorizeUrl);
    expect(pkce.searchParams.get('code_challenge')).toMatch(/^[\w-]{20,}$/);
    expect(pkce.searchParams.get('code_challenge_method')).toBe('S256');
  });

  test('state 存在服务端，且带上了发起人的 userId', async () => {
    const { authorizeUrl } = await oauth.authorize({ userId: 42, provider: 'gh', request: fakeRequest });
    const state = new URL(authorizeUrl).searchParams.get('state');

    const payload = JSON.parse(store.map.get(`${oauth.STATE_KEY_PREFIX}${state}`));
    expect(payload.userId).toBe(42);
    expect(payload.provider).toBe('gh');
    expect(payload.redirectUri).toContain('/callback');
  });

  test('MapStore 形态（get 返回原始字符串）同样能消费 state', async () => {
    // 覆盖另一个后端的行为：不 parseOnGet 时 get 拿到的是我们写进去的 JSON 字符串
    store = createMemoryStore({ parseOnGet: false });
    oauth.setStateStoreForTesting(store);

    const state = await (async () => {
      const { authorizeUrl } = await oauth.authorize({ userId: 7, provider: 'gh', request: fakeRequest });
      return new URL(authorizeUrl).searchParams.get('state');
    })();

    globalThis.fetch = jest
      .fn()
      .mockResolvedValueOnce(jsonResponse({ json: { access_token: 'at' } }))
      .mockResolvedValueOnce(jsonResponse({ json: { id: 1, login: 'x' } }));

    await expect(oauth.complete({ provider: 'gh', code: 'c1', state })).resolves.toMatchObject({
      provider: 'gh'
    });
  });
});

describe('授权回调', () => {
  /** 走一遍发起授权，拿回 state（模拟浏览器带着 code+state 回来） */
  async function issueState(provider = 'gh', userId = 7) {
    const { authorizeUrl } = await oauth.authorize({ userId, provider, request: fakeRequest });
    return new URL(authorizeUrl).searchParams.get('state');
  }

  test('缺 state 一律拒（CSRF 边界）', async () => {
    await expect(oauth.complete({ provider: 'gh', code: 'c1', state: '' })).rejects.toThrow(/state/);
  });

  test('state 只能用一次', async () => {
    const state = await issueState();
    globalThis.fetch = jest.fn(async () => jsonResponse({ json: { access_token: 'at' } }));

    // 第一次换令牌失败（用户信息接口没准备好）不影响 state 已被消费
    await expect(oauth.complete({ provider: 'gh', code: 'c1', state })).rejects.toThrow();

    await expect(oauth.complete({ provider: 'gh', code: 'c1', state })).rejects.toThrow(/超时|已使用/);
  });

  test('state 与 provider 不匹配时作废（不能拿 A 平台的 state 走 B 平台）', async () => {
    const state = await issueState('gh');
    await expect(oauth.complete({ provider: 'gg', code: 'c1', state })).rejects.toThrow(/不匹配/);
  });

  test('用户在对方页面点了取消', async () => {
    await expect(oauth.complete({ provider: 'gh', code: '', state: 'x', error: 'access_denied' })).rejects.toThrow(
      /取消/
    );
  });

  test('换令牌失败时不写绑定', async () => {
    const state = await issueState();
    globalThis.fetch = jest.fn(async () =>
      jsonResponse({ ok: false, status: 400, json: { error: 'bad_verification_code' } })
    );

    await expect(oauth.complete({ provider: 'gh', code: 'c1', state })).rejects.toThrow(/失效|使用/);
    expect(daoMock.createRow).not.toHaveBeenCalled();
  });

  test('成功：uid 取自 uidField、显示名取自 nameField，写入的是 state 里的 userId', async () => {
    const state = await issueState('gh', 99);
    globalThis.fetch = jest
      .fn()
      .mockResolvedValueOnce(jsonResponse({ json: { access_token: 'at-1' } }))
      .mockResolvedValueOnce(jsonResponse({ json: { id: 12345, login: 'octocat' } }));

    const result = await oauth.complete({ provider: 'gh', code: 'c1', state });

    expect(result).toMatchObject({ provider: 'gh', label: 'GitHub', alreadyBound: false });
    expect(daoMock.createRow).toHaveBeenCalledWith({
      userId: 99,
      provider: 'gh',
      providerUid: '12345',
      displayName: 'octocat'
    });
  });

  test('PKCE：换令牌时带上服务端保存的 code_verifier', async () => {
    const state = await issueState('gg');
    const calls = [];
    globalThis.fetch = jest.fn(async (url, init) => {
      calls.push({ url, body: init?.body });
      return calls.length === 1
        ? jsonResponse({ json: { access_token: 'at' } })
        : jsonResponse({ json: { sub: 'u-1', name: '张三' } });
    });

    await oauth.complete({ provider: 'gg', code: 'c1', state });

    const tokenBody = calls[0].body;
    expect(tokenBody.get('code_verifier')).toMatch(/^[\w-]{20,}$/);
    expect(tokenBody.get('redirect_uri')).toBe('https://api.test/api/user/v1/identities/gg/callback');
  });

  test('不含 PKCE 的平台不传 code_verifier', async () => {
    const state = await issueState('gh');
    const calls = [];
    globalThis.fetch = jest.fn(async (url, init) => {
      calls.push({ url, body: init?.body });
      return calls.length === 1
        ? jsonResponse({ json: { access_token: 'at' } })
        : jsonResponse({ json: { id: 1, login: 'x' } });
    });

    await oauth.complete({ provider: 'gh', code: 'c1', state });
    expect(calls[0].body.get('code_verifier')).toBeNull();
  });

  test('该第三方账号已绑到别的用户 → 409，且不覆盖', async () => {
    const state = await issueState('gh', 99);
    daoMock.findByProviderUid.mockResolvedValue({ id: 5, user_id: 1 });
    globalThis.fetch = jest
      .fn()
      .mockResolvedValueOnce(jsonResponse({ json: { access_token: 'at' } }))
      .mockResolvedValueOnce(jsonResponse({ json: { id: 12345, login: 'octocat' } }));

    await expect(oauth.complete({ provider: 'gh', code: 'c1', state })).rejects.toThrow(/其他用户/);
    expect(daoMock.createRow).not.toHaveBeenCalled();
  });

  test('重复绑定同一个第三方账号到自己 → 幂等，不重复写行', async () => {
    const state = await issueState('gh', 99);
    daoMock.findByProviderUid.mockResolvedValue({ id: 5, user_id: 99 });
    globalThis.fetch = jest
      .fn()
      .mockResolvedValueOnce(jsonResponse({ json: { access_token: 'at' } }))
      .mockResolvedValueOnce(jsonResponse({ json: { id: 12345, login: 'octocat' } }));

    const result = await oauth.complete({ provider: 'gh', code: 'c1', state });
    expect(result.alreadyBound).toBe(true);
    expect(daoMock.createRow).not.toHaveBeenCalled();
  });

  test('用户信息里没有 uidField → 502，不写脏行', async () => {
    const state = await issueState('gh');
    globalThis.fetch = jest
      .fn()
      .mockResolvedValueOnce(jsonResponse({ json: { access_token: 'at' } }))
      .mockResolvedValueOnce(jsonResponse({ json: { login: 'octocat' } }));

    await expect(oauth.complete({ provider: 'gh', code: 'c1', state })).rejects.toThrow(/无法识别/);
    expect(daoMock.createRow).not.toHaveBeenCalled();
  });

  test('令牌端点返回 querystring 时也能取到 access_token（非 JSON 兼容）', async () => {
    const state = await issueState('gh');
    globalThis.fetch = jest
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({ text: 'access_token=at-q&scope=read%3Auser&token_type=bearer', contentType: 'text/plain' })
      )
      .mockResolvedValueOnce(jsonResponse({ json: { id: 777, login: 'qs' } }));

    await oauth.complete({ provider: 'gh', code: 'c1', state });
    expect(daoMock.createRow).toHaveBeenCalledWith(expect.objectContaining({ providerUid: '777', displayName: 'qs' }));
  });

  test('client_secret 不出现在任何错误信息里', async () => {
    const state = await issueState('gh');
    globalThis.fetch = jest.fn(async () =>
      jsonResponse({ ok: false, status: 401, json: { error: 'invalid_client', error_description: 'bad secret' } })
    );

    const err = await oauth.complete({ provider: 'gh', code: 'c1', state }).catch(e => e);
    expect(err.message).not.toContain('secret-gh');
    expect(err.message).not.toContain('invalid_client');
  });
});

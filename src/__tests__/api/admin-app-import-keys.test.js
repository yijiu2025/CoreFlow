/**
 * 应用验签密钥接口：权限码 / 二次验证闸门 / 响应形状
 *
 * ── 为什么用"捕获路由 + 直接调 handler"而不是起真服务 ──
 * 与 `admin-app-lifecycle.test.js` 同模式。这里要守的是**约定**而不是实现细节：
 *
 *   1. 每个端点声明的权限码（读 vs. 生命周期）不能混 —— 混了的后果是
 *      "能看密钥的人顺手把密钥撤销了"。
 *   2. `generate / retire / revoke` 必须先消费 stepup 票据，且票据要与
 *      「动作 + 目标 keyId」绑定。少这一步就等于任何人都能换掉平台信任根。
 *   3. 私钥只出现在 generate 的响应里；其它出参一律不含。
 *   4. `/apps/import/public-key` 这条老接口必须**不存在**了 ——
 *      它一旦回来，导入页就可能又去展示公钥，产品要求（不向导入者显示公钥）就破了。
 *
 * 服务层全部替身：本文件测的是"路由有没有按约定接线"，密钥库本身的行为
 * 由 `framework/security/app-import/key-store.test.js` 用真文件验证。
 *
 * @author yijiu2025
 * @since 2026-12-06
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';

/** 捕获的路由定义：name → options */
const routes = new Map();
jest.unstable_mockModule('../../api/guard.js', () => ({
  registerGroupMetadata: () => undefined,
  registerSecureRoute: (_fastify, options) => {
    routes.set(options.name, options);
    return options;
  }
}));

jest.unstable_mockModule('../../api/guard-config.js', () => ({
  syncGuardConfigFromDb: async () => undefined
}));

jest.unstable_mockModule('../../app/admin/services/app-overview.service.js', () => ({
  listAppsOverview: async () => [],
  listAppCandidates: async () => [],
  getAppDetail: async () => null,
  canManageApp: () => true
}));

jest.unstable_mockModule('../../app/admin/services/app-lifecycle.service.js', () => ({
  setAppStatus: async () => ({}),
  installApp: async () => ({}),
  uninstallApp: async () => ({}),
  updateAppOverrides: async () => ({}),
  requestAppRestart: async () => ({})
}));

jest.unstable_mockModule('../../framework/config/app-lifecycle.js', () => ({
  listAppStates: () => [],
  isRestartRequested: () => false
}));

jest.unstable_mockModule('../../app/guard/services/app-api.service.js', () => ({
  listAppSystems: async () => [],
  toggleAppNode: async () => ({}),
  updateAppNode: async () => ({}),
  countAppApis: () => ({ total: 0 }),
  togglePatchOf: () => ({})
}));

jest.unstable_mockModule('../../app/guard/services/app-switch-policy.service.js', () => ({
  getApiSwitchPolicy: async () => ({}),
  setApiSwitchPolicy: async () => ({})
}));

/** 二次验证：默认放行，个别用例改成失败 */
let consumeResult = { ok: true };
const consumeCalls = [];
jest.unstable_mockModule('../../app/guard/services/stepup.service.js', () => ({
  createChallenge: async () => ({
    ok: true,
    challengeId: 'ch-1',
    method: 'email',
    maskedTarget: 'ad***@x.com',
    expiresIn: 600
  }),
  verifyChallenge: async () => ({ ok: true, ticket: 'tk-1', expiresIn: 300, method: 'email' }),
  consumeTicket: async params => {
    consumeCalls.push(params);
    return consumeResult;
  }
}));

jest.unstable_mockModule('../../app/guard/services/authority.js', () => ({
  isSuperAdmin: () => true
}));

jest.unstable_mockModule('../../app/admin/services/app-import.service.js', () => ({
  validateImport: async () => ({}),
  applyImport: async () => ({}),
  uninstallImportedApp: async () => ({})
}));

/** 密钥服务替身：记录调用参数，返回可辨认的结果 */
const keyCalls = [];
/* 出参形状必须与 `getKeyStatus()` 的真实出参一致 —— 多一个字段就说明替身在描述一个不存在的接口
   （`managed` 曾经在这里，手工配置公钥那条路删掉后它从全栈消失，替身也得跟着删）。 */
const KEY_STATUS = {
  ready: true,
  reason: null,
  activeKeyId: 'abc123',
  fingerprint: 'SHA256:xxxx',
  createdAt: '2026-12-06T00:00:00.000Z',
  privateKeyConfirmed: false,
  total: 1,
  warnings: ['private-key-unconfirmed']
};
jest.unstable_mockModule('../../app/admin/services/app-key.service.js', () => ({
  getImportKeyStatus: () => KEY_STATUS,
  listKeys: () => ({ activeKeyId: 'abc123', keys: [], status: KEY_STATUS }),
  generate: async params => {
    keyCalls.push(['generate', params]);
    return {
      key: {
        keyId: 'abc123',
        algorithm: 'Ed25519',
        publicKeyPem: '-----PUBLIC-----',
        fingerprint: 'SHA256:xxxx',
        status: 'active',
        createdAt: '2026-12-06T00:00:00.000Z'
      },
      privateKeyPem: '-----PRIVATE-----',
      retiredKeyId: null,
      notified: { mailed: 2, total: 2 }
    };
  },
  confirm: async params => {
    keyCalls.push(['confirm', params]);
    return { keyId: params.keyId, confirmedAt: '2026-12-06T01:00:00.000Z' };
  },
  retire: async params => {
    keyCalls.push(['retire', params]);
    return { keyId: params.keyId, status: 'retired', retiredAt: '2026-12-06T02:00:00.000Z' };
  },
  revoke: async params => {
    keyCalls.push(['revoke', params]);
    return { keyId: params.keyId, status: 'revoked', revokedAt: '2026-12-06T03:00:00.000Z' };
  }
}));

/** 工具包：返回一个可辨认的 buffer，验证二进制直出不套信封 */
const KIT = {
  buffer: Buffer.from('PK\u0003\u0004fake-zip'),
  filename: 'app-dev-kit-2026-12-06.zip',
  files: [],
  bytes: 16
};
jest.unstable_mockModule('../../app/admin/services/app-devkit.service.js', () => ({
  buildDevKit: () => KIT
}));

jest.unstable_mockModule('../../framework/security/auth/index.js', () => ({
  grantAppSession: async () => ({}),
  logAuditEvent: async () => undefined
}));

const { default: registerAppRoutes } = await import('../../api/admin/v1/apps.js');
const { ADMIN_PERMISSIONS } = await import('../../app/admin/permission/index.js');

/**
 * 造一个能记录调用的 reply
 *
 * `withFail` 正常路径只用到 `reply.result.success`，二进制路径用到
 * `header/send`，失败路径用到 `code/send` —— 三种都实现。
 *
 * @returns {object} reply 替身与其捕获的产物
 */
function makeReply() {
  const out = { status: 200, body: null, headers: {}, success: null };
  return {
    out,
    result: {
      success: (message, data) => {
        out.success = { message, data };
        return out;
      }
    },
    code(status) {
      out.status = status;
      return this;
    },
    send(body) {
      out.body = body;
      return out;
    },
    header(key, value) {
      out.headers[key] = value;
      return this;
    }
  };
}

/**
 * 造请求
 *
 * @param {object} [body] 请求体
 * @param {object} [params] 路径参数
 * @returns {object} request 替身
 */
function makeRequest({ body = {}, params = {} } = {}) {
  return {
    body,
    params,
    ip: '127.0.0.1',
    headers: {},
    state: { user: { userId: 1, username: 'admin', email: 'admin@example.com' } }
  };
}

beforeEach(() => {
  consumeResult = { ok: true };
  consumeCalls.length = 0;
  keyCalls.length = 0;
  routes.clear();
  registerAppRoutes({});
});

describe('路由声明', () => {
  it('读接口用读权限，写接口用生命周期权限', () => {
    expect(routes.get('adminAppImportKeyStatus').requirePermission).toBe(ADMIN_PERMISSIONS.APP.READ);
    expect(routes.get('adminAppImportKeyList').requirePermission).toBe(ADMIN_PERMISSIONS.APP.READ);

    for (const name of [
      'adminAppImportKeyStepupChallenge',
      'adminAppImportKeyStepupVerify',
      'adminAppImportKeyGenerate',
      'adminAppImportKeyAck',
      'adminAppImportKeyRetire',
      'adminAppImportKeyRevoke'
    ]) {
      expect(routes.get(name)).toBeTruthy();
      expect(routes.get(name).requirePermission).toBe(ADMIN_PERMISSIONS.APP.LIFECYCLE);
    }
  });

  it('密钥清单与三个高危动作都是 critical（不能让误配把入口关死）', () => {
    for (const name of [
      'adminAppImportKeyList',
      'adminAppImportKeyStepupChallenge',
      'adminAppImportKeyStepupVerify',
      'adminAppImportKeyGenerate',
      'adminAppImportKeyRetire',
      'adminAppImportKeyRevoke'
    ]) {
      expect(routes.get(name).critical).toBe(true);
    }
    // 前置检查与交付确认不是 critical：它们不影响"能不能进这个页面"
    expect(routes.get('adminAppImportKeyStatus').critical).toBeUndefined();
    expect(routes.get('adminAppImportKeyAck').critical).toBeUndefined();
  });

  it('🔴 老的「展示当前公钥」接口已经不存在', () => {
    const urls = [...routes.values()].map(item => item.url);
    expect(urls).not.toContain('/apps/import/public-key');
    expect(routes.has('adminAppImportPublicKey')).toBe(false);
    // 目录里也不该再有任何"把公钥给导入者看"的端点
    expect(urls.filter(url => url.includes('/apps/import/') && url.includes('public'))).toEqual([]);
  });

  it('路径参数只收 keyId，生成与检查不带参数', () => {
    expect(routes.get('adminAppImportKeyStatus').url).toBe('/apps/import/keys/status');
    expect(routes.get('adminAppImportKeyGenerate').url).toBe('/apps/import/keys/generate');
    expect(routes.get('adminAppImportKeyAck').url).toBe('/apps/import/keys/:keyId/ack');
    expect(routes.get('adminAppImportKeyRetire').url).toBe('/apps/import/keys/:keyId/retire');
    expect(routes.get('adminAppImportKeyRevoke').url).toBe('/apps/import/keys/:keyId/revoke');
  });
});

describe('前置检查', () => {
  it('原样下发服务端算好的 ready / reason / warnings', async () => {
    const reply = makeReply();
    await routes.get('adminAppImportKeyStatus').handler(makeRequest(), reply);
    expect(reply.out.success.data).toEqual(KEY_STATUS);
  });
});

describe('生成密钥', () => {
  it('票据无效时 428，且**不会**调用服务层（事不能半做）', async () => {
    consumeResult = { ok: false, statusCode: 428, message: '需要二次验证' };
    const reply = makeReply();

    await routes
      .get('adminAppImportKeyGenerate')
      .handler(makeRequest({ body: { ticket: 'bad-ticket-value', reason: '例行轮换' } }), reply);

    expect(reply.out.status).toBe(428);
    expect(keyCalls).toHaveLength(0);
  });

  it('票据消费绑定了动作 generate（换了动作就验不过）', async () => {
    const reply = makeReply();
    await routes
      .get('adminAppImportKeyGenerate')
      .handler(makeRequest({ body: { ticket: 'tk-ok-1234567890', reason: '例行轮换' } }), reply);

    expect(consumeCalls).toHaveLength(1);
    const patch = consumeCalls[0].patch;
    expect(patch.allowRoles).toEqual(['generate']);
    // 生成没有目标密钥，用占位符让票据之间不互相通用
    expect(patch.allowIps).toEqual(['-']);
    expect(patch.requireLogin).toBe(true);
    expect(patch.enabled).toBe(true);
  });

  it('成功时把私钥放进响应（全系统唯一一次），并带上通知结果', async () => {
    const reply = makeReply();
    await routes
      .get('adminAppImportKeyGenerate')
      .handler(makeRequest({ body: { ticket: 'tk-ok-1234567890', reason: '例行轮换', note: '备注' } }), reply);

    expect(keyCalls).toHaveLength(1);
    expect(keyCalls[0][1]).toMatchObject({ reason: '例行轮换', note: '备注' });
    expect(reply.out.success.data.privateKeyPem).toBe('-----PRIVATE-----');
    expect(reply.out.success.data.notified).toEqual({ mailed: 2, total: 2 });
    // 提示语必须提醒"立即保存"，否则用户会直接关掉弹窗
    expect(reply.out.success.message).toContain('保存');
  });
});

describe('退休与撤销', () => {
  it('票据绑定「动作 + 目标 keyId」：撤销 A 的票据不能拿去撤销 B', async () => {
    const reply = makeReply();
    await routes
      .get('adminAppImportKeyRevoke')
      .handler(
        makeRequest({ params: { keyId: 'key-a' }, body: { ticket: 'tk-ok-1234567890', reason: '私钥泄露' } }),
        reply
      );

    const patch = consumeCalls[0].patch;
    expect(patch.allowRoles).toEqual(['revoke']);
    expect(patch.allowIps).toEqual(['key-a']);
    // 撤销 = 关掉（enabled:false），这是它与退休在票据指纹上的唯一区别
    expect(patch.enabled).toBe(false);
    expect(keyCalls[0][0]).toBe('revoke');
    expect(keyCalls[0][1].keyId).toBe('key-a');
  });

  it('退休保持 enabled:true（它不是"关闭"，只是停止签发）', async () => {
    const reply = makeReply();
    await routes
      .get('adminAppImportKeyRetire')
      .handler(
        makeRequest({ params: { keyId: 'key-b' }, body: { ticket: 'tk-ok-1234567890', reason: '换新密钥' } }),
        reply
      );

    const patch = consumeCalls[0].patch;
    expect(patch.allowRoles).toEqual(['retire']);
    expect(patch.allowIps).toEqual(['key-b']);
    expect(patch.enabled).toBe(true);
    expect(reply.out.success.data.status).toBe('retired');
  });

  it('票据无效时 409/428 不透传成 200，且服务层没被调用', async () => {
    consumeResult = { ok: false, statusCode: 409, message: '票据已被使用' };
    const reply = makeReply();
    await routes
      .get('adminAppImportKeyRetire')
      .handler(
        makeRequest({ params: { keyId: 'key-c' }, body: { ticket: 'tk-ok-1234567890', reason: '换新密钥' } }),
        reply
      );

    expect(reply.out.status).toBe(409);
    expect(keyCalls).toHaveLength(0);
  });
});

describe('交付确认', () => {
  it('只记时间戳，不返回任何密钥材料', async () => {
    const reply = makeReply();
    await routes.get('adminAppImportKeyAck').handler(makeRequest({ params: { keyId: 'abc123' } }), reply);

    expect(keyCalls[0][0]).toBe('confirm');
    expect(JSON.stringify(reply.out.success)).not.toContain('PRIVATE');
    expect(reply.out.success.data.keyId).toBe('abc123');
  });
});

describe('开发工具包下载', () => {
  it('二进制直出：设置 attachment 与长度，不套 { code, message, data } 信封', async () => {
    const reply = makeReply();
    await routes.get('adminAppImportDevKit').handler(makeRequest(), reply);

    expect(reply.out.headers['Content-Type']).toBe('application/zip');
    expect(reply.out.headers['Content-Disposition']).toContain('attachment');
    expect(reply.out.headers['Content-Disposition']).toContain(KIT.filename);
    expect(reply.out.headers['Content-Length']).toBe(String(KIT.buffer.length));
    // body 就是原始 buffer —— 套信封会让浏览器收到损坏的压缩包
    expect(Buffer.isBuffer(reply.out.body)).toBe(true);
    expect(reply.out.body.equals(KIT.buffer)).toBe(true);
  });
});

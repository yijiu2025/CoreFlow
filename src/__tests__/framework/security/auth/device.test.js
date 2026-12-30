/**
 * 设备识别模块测试（device.js）
 *
 * 重点覆盖 cookie 兜底恢复：localStorage 被清（手动清除 / Safari ITP 7 天清除）
 * 时前端会立即生成"刚出生"的新 ID 且请求头优先于 cookie，若不恢复，
 * httpOnly cookie 里的旧设备身份将永久丢失（Safari 用户最多每 7 天换一次身份）。
 *
 * @author yijiu2025
 * @since 2026-09-05
 */

import { describe, test, expect } from '@jest/globals';
import {
  getDeviceId,
  resolveLoginClient,
  resolveLoginDeviceCode
} from '../../../../framework/security/auth/device/device.js';
import { generateServerSideDeviceId } from '../../../../framework/security/auth/device/device-id-service.js';
import { encodeTimestamp as feEncode } from '../../../../../packages/shared-device/src/base62-timestamp.js';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';
const DAY = 24 * 60 * 60 * 1000;

/** 生成合法结构化 ID，ageMs 为距今年龄（负数为未来） */
function makeId(ageMs = 0) {
  return `WEB-${feEncode(Date.now() - ageMs)}-Ab3dE9`;
}

/** 构造 mock request */
function mockRequest({ header, cookie } = {}) {
  return {
    headers: { 'user-agent': UA, ...(header ? { 'x-device-id': header } : {}) },
    cookies: cookie ? { device_id: cookie } : {}
  };
}

describe('getDeviceId：cookie 兜底恢复', () => {
  test('header 刚出生（<10s）+ cookie 存有合法不同 ID → 恢复 cookie 身份', async () => {
    const freshId = makeId(); // 模拟 localStorage 被清后前端刚生成
    const cookieId = makeId(100 * DAY); // 100 天前登录时服务端写入的旧身份

    const deviceId = await getDeviceId(mockRequest({ header: freshId, cookie: cookieId }));
    expect(deviceId).toBe(cookieId);
  });

  test('header 不可解析（老格式 UUID）+ cookie 合法 → 恢复 cookie 身份', async () => {
    const legacyUuid = '550e8400-e29b-41d4-a716-446655440000';
    const cookieId = makeId(50 * DAY);

    const deviceId = await getDeviceId(mockRequest({ header: legacyUuid, cookie: cookieId }));
    expect(deviceId).toBe(cookieId);
  });

  test('header 较旧（>10s，正常复用中）→ 不触发恢复，采用 header', async () => {
    const stableId = makeId(60 * 1000); // 60 秒前生成，正常持久复用中
    const cookieId = makeId(100 * DAY);

    const deviceId = await getDeviceId(mockRequest({ header: stableId, cookie: cookieId }));
    expect(deviceId).toBe(stableId);
  });

  test('header 刚出生但无 cookie（新设备）→ 采用 header', async () => {
    const freshId = makeId();

    const deviceId = await getDeviceId(mockRequest({ header: freshId }));
    expect(deviceId).toBe(freshId);
  });

  test('header 刚出生但 cookie 为超 365 天的老 ID → 仍恢复 cookie（永久有效，过期重生反致指纹突变）', async () => {
    const freshId = makeId();
    const oldCookie = makeId(400 * DAY); // 超 1 年的老 cookie ID

    const deviceId = await getDeviceId(mockRequest({ header: freshId, cookie: oldCookie }));
    // device_id 永久有效：老 cookie 仍合法，优先恢复 cookie 身份防指纹突变
    expect(deviceId).toBe(oldCookie);
  });

  test('header 与 cookie 一致（正常状态）→ 直接采用，不触发恢复', async () => {
    const sameId = makeId(30 * DAY);

    const deviceId = await getDeviceId(mockRequest({ header: sameId, cookie: sameId }));
    expect(deviceId).toBe(sameId);
  });

  test('无 header 无 cookie（旧客户端兜底）→ 服务端生成', async () => {
    const deviceId = await getDeviceId(mockRequest({}));
    expect(deviceId).toMatch(/^(WEB|IOS|ANDROID)-[0-9A-Za-z]{11}-[0-9A-Za-z]{6}$/);
  });

  test('恢复路径产出的 ID 与服务端生成器格式一致（防回归）', async () => {
    const cookieId = generateServerSideDeviceId(UA);
    const freshId = makeId();

    const deviceId = await getDeviceId(mockRequest({ header: freshId, cookie: cookieId }));
    expect(deviceId).toBe(cookieId);
  });
});

describe('getDeviceId：登录态恢复（session → DB 兜底）', () => {
  test('无 header 无 cookie + sessionDeviceId 合法 → 从登录链恢复（不服务端生成）', async () => {
    const loginId = makeId(90 * DAY); // 登录时写入的设备身份

    const deviceId = await getDeviceId(mockRequest({}), {
      sessionDeviceId: loginId,
      sessionUserAgent: UA
    });
    expect(deviceId).toBe(loginId);
  });

  test('sessionDeviceId 缺失（旧会话）→ loadFromDb 兜底（device_id 优先）', async () => {
    const dbCurrentId = makeId(80 * DAY);

    const deviceId = await getDeviceId(mockRequest({}), {
      sessionDeviceId: '',
      sessionUserAgent: UA,
      loadFromDb: async () => ({ deviceId: dbCurrentId, originalDeviceId: makeId(200 * DAY), userAgent: UA })
    });
    expect(deviceId).toBe(dbCurrentId);
  });

  test('DB device_id 为空 → 退回 device_id_original', async () => {
    const originalId = makeId(200 * DAY);

    const deviceId = await getDeviceId(mockRequest({}), {
      loadFromDb: async () => ({ deviceId: '', originalDeviceId: originalId, userAgent: UA })
    });
    expect(deviceId).toBe(originalId);
  });

  test('sessionDeviceId 无效（老格式 UUID）→ 退回 DB 恢复', async () => {
    const dbCurrentId = makeId(80 * DAY);

    const deviceId = await getDeviceId(mockRequest({}), {
      sessionDeviceId: '550e8400-e29b-41d4-a716-446655440000',
      sessionUserAgent: UA,
      loadFromDb: async () => ({ deviceId: dbCurrentId, originalDeviceId: '', userAgent: UA })
    });
    expect(deviceId).toBe(dbCurrentId);
  });

  test('UA 设备类型不兼容（登录是浏览器，当前是 App）→ 拒绝恢复，服务端生成', async () => {
    const loginId = makeId(90 * DAY);

    const req = {
      headers: { 'user-agent': 'okhttp/4.9.0 Android' }, // App UA，与浏览器登录环境不同
      cookies: {}
    };
    const deviceId = await getDeviceId(req, {
      sessionDeviceId: loginId,
      sessionUserAgent: UA
    });
    expect(deviceId).not.toBe(loginId);
    expect(deviceId).toMatch(/^ANDROID-[0-9A-Za-z]{11}-[0-9A-Za-z]{6}$/);
  });

  test('UA 仅大版本变化（仍是浏览器）→ 正常恢复', async () => {
    const loginId = makeId(90 * DAY);
    const upgradedUa = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0.0.0';

    const deviceId = await getDeviceId(mockRequest({}), {
      sessionDeviceId: loginId,
      sessionUserAgent: UA
    });
    // 直接用升级后的 UA 请求
    const deviceId2 = await getDeviceId(
      { headers: { 'user-agent': upgradedUa }, cookies: {} },
      { sessionDeviceId: loginId, sessionUserAgent: UA }
    );
    expect(deviceId).toBe(loginId);
    expect(deviceId2).toBe(loginId);
  });

  test('客户端有有效 header → 不进入恢复分支，采用 header', async () => {
    const stableId = makeId(60 * 1000);
    const loginId = makeId(90 * DAY);

    const deviceId = await getDeviceId(mockRequest({ header: stableId }), {
      sessionDeviceId: loginId,
      sessionUserAgent: UA
    });
    expect(deviceId).toBe(stableId);
  });

  test('未登录（不传 opts）→ 行为不变，服务端生成', async () => {
    const deviceId = await getDeviceId(mockRequest({}));
    expect(deviceId).toMatch(/^(WEB|IOS|ANDROID)-[0-9A-Za-z]{11}-[0-9A-Za-z]{6}$/);
  });

  test('loadFromDb 抛异常 → 不影响主流程，服务端生成', async () => {
    const deviceId = await getDeviceId(mockRequest({}), {
      loadFromDb: async () => {
        throw new Error('db down');
      }
    });
    expect(deviceId).toMatch(/^(WEB|IOS|ANDROID)-[0-9A-Za-z]{11}-[0-9A-Za-z]{6}$/);
  });
});

describe('resolveLoginClient / resolveLoginDeviceCode：登录来源解析', () => {
  test('无任何标记 → 默认 web', () => {
    expect(resolveLoginClient({ headers: {} })).toBe('web');
    expect(resolveLoginClient({})).toBe('web');
    expect(resolveLoginClient(null)).toBe('web');
  });

  test('显式标记优先：X-RetroSyn-Client 与 body.client 均可，非法值退回兜底', () => {
    expect(resolveLoginClient({ headers: { 'x-retrosyn-client': 'model-service' } })).toBe('model-service');
    expect(resolveLoginClient({ headers: { 'x-retrosyn-client': 'MODEL-SERVICE' } })).toBe('model-service');
    expect(resolveLoginClient({ headers: {}, body: { client: 'model-service' } })).toBe('model-service');
    expect(resolveLoginClient({ headers: {}, body: { client: 'web' } })).toBe('web');
    expect(resolveLoginClient({ headers: { 'x-retrosyn-client': 'unknown' } })).toBe('web');
  });

  test('只带合法 RS 设备码（旧版模型服务）→ 识别为 model-service', () => {
    const req = { headers: { 'x-retrosyn-device-code': 'RS-26C9-1818-7F78' } };
    expect(resolveLoginClient(req)).toBe('model-service');
    expect(resolveLoginDeviceCode(req)).toBe('RS-26C9-1818-7F78');
    expect(
      resolveLoginClient({ headers: { 'x-retrosyn-client': 'web', 'x-retrosyn-device-code': 'RS-26C9-1818-7F78' } })
    ).toBe('web');
  });

  test('非法设备码不采用（不作为来源兜底，也不写入详情）', () => {
    const req = { headers: { 'x-retrosyn-device-code': 'RS-ZZZZ' } };
    expect(resolveLoginClient(req)).toBe('web');
    expect(resolveLoginDeviceCode(req)).toBe('');
    expect(resolveLoginDeviceCode({ headers: {}, body: { device_code: 'rs-26c9-1818-7f78' } })).toBe(
      'RS-26C9-1818-7F78'
    );
  });
});

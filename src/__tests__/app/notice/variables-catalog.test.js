/**
 * 可用变量表接口测试
 *
 * 钉住两件事：
 *   1. GET /variables 真的把「用户资料自动补齐」和「事件参数手填」分开返回；
 *   2. 全局清单与变量引擎实际补齐的字段一一对应 —— 前端展示的变量不能是空的。
 *
 * @author yijiu2025
 * @since 2026-11-24
 */
import { describe, it, expect, jest } from '@jest/globals';

const routes = [];
jest.unstable_mockModule('../../../api/guard.js', () => ({
  registerGroupMetadata: () => {},
  registerSecureRoute: (_fastify, options) => routes.push(options)
}));

const registerVariableRoutes = (await import('../../../api/notice/v1/variables.js')).default;
const { NOTICE_GLOBAL_VARIABLES, NOTICE_VARIABLE_SOURCES } = await import('../../../app/notice/constants.js');

async function fetchCatalog() {
  await registerVariableRoutes({});
  const route = routes.find(item => item.method === 'GET' && item.url === '/variables');
  expect(route).toBeDefined();
  expect(route.requirePermission).toBeTruthy();
  let payload = null;
  await route.handler({}, { result: { success: (_message, data) => (payload = data) } });
  return payload;
}

describe('GET /api/notice/v1/variables', () => {
  it('返回用户资料类全局变量，全部标记为自动补齐', async () => {
    const payload = await fetchCatalog();
    expect(Array.isArray(payload.global)).toBe(true);
    expect(payload.global.length).toBeGreaterThan(0);
    expect(payload.global.every(item => item.source === 'user' && item.autoFilled === true)).toBe(true);
    expect(payload.sources).toEqual(NOTICE_VARIABLE_SOURCES);

    for (const key of ['userId', 'uid', 'username', 'email', 'phone', 'createdAt', 'dept', 'appId', 'app']) {
      expect(payload.global.some(item => item.key === key)).toBe(true);
    }
    // 每条都要有展示所需的最小字段，否则前端表格会出现 undefined
    for (const item of payload.global) {
      expect(item).toEqual(
        expect.objectContaining({ key: expect.any(String), label: expect.any(String), example: expect.any(String) })
      );
    }
  });

  it('事件变量与全局变量分开，且不会误导管理员去手填', async () => {
    const payload = await fetchCatalog();
    expect(Array.isArray(payload.events)).toBe(true);
    const created = payload.events.find(item => item.code === 'user.created');
    expect(created).toBeDefined();
    expect(created.variables.some(item => item.key === 'email')).toBe(true);
    expect(created.variables.every(item => item.source === 'event' && item.autoFilled === false)).toBe(true);
    // 全局变量里同名的 email 必须是 autoFilled，两条渠道语义不能混
    expect(payload.global.find(item => item.key === 'email').autoFilled).toBe(true);
    expect(payload.note).toContain('自动补齐');
  });

  it('清单是常量的直接投影，不存在第二份硬编码', async () => {
    const payload = await fetchCatalog();
    expect(payload.global).toEqual(NOTICE_GLOBAL_VARIABLES);
  });
});

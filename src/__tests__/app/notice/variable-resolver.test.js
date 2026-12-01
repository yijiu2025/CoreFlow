/**
 * 通知变量自动填充引擎回归
 *
 * 钉住三件事：
 * 1. 用户资料行能补全 username/email/uid/创建时间等内置变量；
 * 2. 调用方显式传入优先，库值只填空缺（业务特殊值不能被覆盖）；
 * 3. 任一模型/查询缺失都降级，不抛出，不把主投递链路搞崩。
 *
 * @author yijiu2025
 * @since 2026-11-24
 */
process.env.NODE_ENV = 'test';

import { describe, it, expect, beforeEach, jest } from '@jest/globals';

const state = {
  enriched: null,
  shouldThrow: false
};

jest.unstable_mockModule('../../../app/notice/dao/notice-center.dao.js', () => ({
  default: {
    findUserForVariables: async () => {
      if (state.shouldThrow) throw new Error('DB 挂了');
      return state.enriched;
    }
  }
}));

const { resolveUserVariables, mergeVariables, resolveVariablesForUser } =
  await import('../../../app/notice/services/variable-resolver.service.js');

const baseRow = {
  id: 7,
  uid: 'uid-abc',
  username: '张三',
  email: 'zhangsan@example.com',
  phone: '13800138000',
  dept_id: 3,
  createdAt: new Date('2026-11-23T10:00:00Z')
};

beforeEach(() => {
  state.enriched = { ...baseRow, dept: '研发部', appId: 'GLOBAL' };
  state.shouldThrow = false;
});

describe('resolveUserVariables', () => {
  it('按 userId 查库补齐内置变量', async () => {
    const vars = await resolveUserVariables(7);
    expect(vars).toMatchObject({
      username: '张三',
      email: 'zhangsan@example.com',
      phone: '13800138000',
      uid: 'uid-abc',
      userId: 7,
      dept: '研发部',
      deptId: 3,
      appId: 'GLOBAL',
      app: '全局'
    });
    expect(vars.createdAt).toContain('2026-11-23');
  });

  it('传了已查到的用户行就不再查 DAO 补充能力', async () => {
    state.shouldThrow = true; // DAO 若被调用会抛错
    const vars = await resolveUserVariables(7, { username: '李四', email: 'lisi@example.com' });
    expect(vars.username).toBe('李四');
    expect(vars.email).toBe('lisi@example.com');
  });

  it('用户不存在返回空对象', async () => {
    state.enriched = null;
    expect(await resolveUserVariables(7)).toEqual({});
  });

  it('DAO 缺失 / 查询抛错都降级，不抛出', async () => {
    state.shouldThrow = true;
    expect(await resolveUserVariables(7)).toEqual({});

    state.shouldThrow = false;
    state.enriched = { ...baseRow };
    const vars = await resolveUserVariables(7);
    expect(vars.username).toBe('张三');
    expect(vars.dept).toBeUndefined();
    // 无具体 app 授权时也必须兜底，否则 {{app}} 渲染抛错、欢迎邮件发不出去
    expect(vars.appId).toBe('GLOBAL');
    expect(vars.app).toBe('全局');
  });

  it('无具体 app 授权（无 UserRole）时兜底 app/appId，{{app}} 渲染不抛错', async () => {
    state.shouldThrow = false;
    state.enriched = { ...baseRow }; // 模拟注册到系统本身：没有 appId
    const vars = await resolveUserVariables(7);
    expect(vars.appId).toBe('GLOBAL');
    expect(vars.app).toBe('全局');

    // 用真实渲染层验证：缺失变量会抛错，兜底后应正常渲染
    const { renderTemplate } = await import('../../../app/notice/services/template.service.js');
    expect(renderTemplate('欢迎加入 {{app}}，{{username}}！', vars)).toBe('欢迎加入 全局，张三！');
  });

  it('多应用用户：appIds 全量透传，appId 仍确定性兜底 GLOBAL', async () => {
    state.enriched = { ...baseRow, appId: 'GLOBAL', appIds: ['admin', 'retroweb'] };
    const vars = await resolveUserVariables(7);
    expect(vars.appId).toBe('GLOBAL');
    expect(vars.app).toBe('全局');
    expect(vars.appIds).toEqual(['admin', 'retroweb']);
  });
});

describe('mergeVariables / resolveVariablesForUser', () => {
  it('显式传入优先，库值只填空缺', () => {
    expect(mergeVariables({ username: '管理员改的名字' }, { username: '张三', email: 'a@b.com' })).toEqual({
      username: '管理员改的名字',
      email: 'a@b.com'
    });
  });

  it('一步到位：库值补变量且不覆盖显式 payload', async () => {
    const payload = await resolveVariablesForUser(7, { reason: '系统维护' });
    expect(payload).toMatchObject({
      username: '张三',
      email: 'zhangsan@example.com',
      reason: '系统维护'
    });
  });

  it('OAuth 授权场景：显式 appId/app 覆盖 GLOBAL 兜底，appIds 保留全量', async () => {
    state.enriched = { ...baseRow, appId: 'GLOBAL', appIds: ['admin', 'retroweb'] };
    const payload = await resolveVariablesForUser(7, { appId: 'retroweb', app: 'retroweb' });
    expect(payload.appId).toBe('retroweb');
    expect(payload.app).toBe('retroweb');
    // appIds 是库里的全量事实，不被单次事件的显式值覆盖，模板仍可消费
    expect(payload.appIds).toEqual(['admin', 'retroweb']);
  });
});

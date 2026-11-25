/**
 * 注册欢迎 / 应用授权欢迎触发桥回归
 *
 * 钉住四件事：
 * 1. 没有已发布模板时静默不发（不发兜底空话）；
 * 2. user.created 不带任何 payload（系统注册欢迎不含 {{app}}）；
 * 3. user.app_authorized 显式携带 appId/app，且按 uid 反查数字 userId；
 * 4. 通知链路任何异常都被吞掉，绝不改变注册/授权主流程结果。
 *
 * @author yijiu2025
 * @since 2026-11-25
 */
process.env.NODE_ENV = 'test';

import { describe, it, expect, beforeEach, jest } from '@jest/globals';

const state = {
  template: null,
  send: jest.fn(async () => ({})),
  findById: jest.fn(async uid => ({ id: 42, uid })),
  findForEvent: jest.fn(async () => state.template),
  warnings: []
};

jest.unstable_mockModule('../../app/notice/services/template.service.js', () => ({
  findForEvent: (...args) => state.findForEvent(...args)
}));

jest.unstable_mockModule('../../app/notice/services/delivery.service.js', () => ({
  send: (...args) => state.send(...args)
}));

jest.unstable_mockModule('../../app/user/dao/user.js', () => ({
  default: {
    findById: (...args) => state.findById(...args)
  }
}));

jest.unstable_mockModule('../../framework/support/log/index.js', () => ({
  createLogger: () => ({ warn: (...args) => state.warnings.push(args) })
}));

const { triggerWelcomeNotice, triggerAppAuthorizationNotice } = await import('../../api/notice/v1/triggers.js');
const { NOTICE_EVENTS } = await import('../../app/notice/constants.js');

beforeEach(() => {
  state.template = null;
  state.warnings = [];
  state.findForEvent.mockClear();
  state.send.mockClear();
  state.findById.mockClear();
  state.send.mockImplementation(async () => ({}));
  state.findById.mockImplementation(async uid => ({ id: 42, uid }));
});

describe('系统注册欢迎（user.created）', () => {
  it('没有匹配模板时不发送', async () => {
    await triggerWelcomeNotice({ id: 9, uid: 'u-9' });
    expect(state.findForEvent).toHaveBeenCalledWith('user.created', 'email');
    expect(state.send).not.toHaveBeenCalled();
  });

  it('有模板时按 userId 发送，且不带 app 变量', async () => {
    state.template = { id: 5, name: '用户注册欢迎邮件（中文）' };
    await triggerWelcomeNotice({ id: 9, uid: 'u-9' });
    expect(state.send).toHaveBeenCalledWith({
      eventCode: 'user.created',
      userIds: [9],
      payload: {},
      source: 'auto'
    });
  });

  it('发送失败只记日志，不抛出', async () => {
    state.template = { id: 5 };
    state.send.mockImplementation(async () => {
      throw new Error('SMTP 挂了');
    });
    await expect(triggerWelcomeNotice({ id: 9 })).resolves.toBeUndefined();
    expect(state.warnings.length).toBe(1);
  });
});

describe('应用授权欢迎（user.app_authorized）', () => {
  it('缺 uid 或 appId 时直接返回，不查模板', async () => {
    await triggerAppAuthorizationNotice({ uid: '', appId: 'admin' });
    await triggerAppAuthorizationNotice({ uid: 'u-1', appId: '' });
    expect(state.findForEvent).not.toHaveBeenCalled();
  });

  it('没有匹配模板时不发送，也不反查用户', async () => {
    await triggerAppAuthorizationNotice({ uid: 'u-1', appId: 'admin' });
    expect(state.findForEvent).toHaveBeenCalledWith('user.app_authorized', 'email');
    expect(state.findById).not.toHaveBeenCalled();
    expect(state.send).not.toHaveBeenCalled();
  });

  it('显式传 app 展示名时按原值投递，不被库里的 GLOBAL 覆盖', async () => {
    state.template = { id: 6, name: '用户授权应用欢迎邮件（中文）' };
    await triggerAppAuthorizationNotice({ uid: 'u-1', appId: 'admin', app: '管理后台' });
    expect(state.findById).toHaveBeenCalledWith('u-1');
    expect(state.send).toHaveBeenCalledWith({
      eventCode: 'user.app_authorized',
      userIds: [42],
      payload: { appId: 'admin', app: '管理后台' },
      source: 'auto'
    });
  });

  it('未传展示名时回落为 client_id，邮件不会出现空变量', async () => {
    state.template = { id: 6 };
    await triggerAppAuthorizationNotice({ uid: 'u-1', appId: 'retroweb' });
    expect(state.send).toHaveBeenCalledWith(
      expect.objectContaining({ payload: { appId: 'retroweb', app: 'retroweb' } })
    );
  });

  it('查用户或发送失败都只记日志，不影响授权结果', async () => {
    state.template = { id: 6 };
    state.findById.mockImplementation(async () => {
      throw new Error('用户表不可达');
    });
    await expect(triggerAppAuthorizationNotice({ uid: 'u-1', appId: 'admin' })).resolves.toBeUndefined();
    expect(state.send).not.toHaveBeenCalled();
    expect(state.warnings.length).toBe(1);
  });
});

describe('事件契约', () => {
  it('两个欢迎事件独立存在，授权事件锁定邮件且不允许个人改渠道', () => {
    const created = NOTICE_EVENTS.find(e => e.code === 'user.created');
    const authorized = NOTICE_EVENTS.find(e => e.code === 'user.app_authorized');
    expect(created).toBeTruthy();
    expect(authorized).toMatchObject({
      trigger: 'auto',
      category: '用户个人类',
      tier: 'critical',
      defaultChannels: ['email'],
      userConfigurable: false,
      personalChannelsAllowed: false
    });
    expect(created.variables.map(v => v.key)).not.toContain('app');
    expect(authorized.variables.map(v => v.key)).toContain('app');
  });
});

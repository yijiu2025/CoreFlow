/**
 * 通知域事件订阅回归
 *
 * 钉住按编码挂钩子的投递口径：
 * - user.created 只按 userId 发系统欢迎，payload 不带 app；
 * - user.app_authorized 在通知域内把 uid 解析为数字 userId，并显式带上 app/appId；
 * - 没有已发布路由模板时静默不发。
 *
 * @author yijiu2025
 * @since 2026-11-25
 */
process.env.NODE_ENV = 'test';

import { describe, it, expect, beforeEach, jest } from '@jest/globals';

const state = {
  subscriptions: new Map(),
  template: null,
  resolvedUserId: 42,
  findForEvent: jest.fn(async () => state.template),
  send: jest.fn(async () => ({})),
  findUserIdByUid: jest.fn(async () => state.resolvedUserId)
};

jest.unstable_mockModule('../../../framework/support/events/index.js', () => ({
  on: (code, handler) => {
    state.subscriptions.set(code, handler);
    return () => state.subscriptions.delete(code);
  }
}));

jest.unstable_mockModule('../../../app/notice/dao/notice-center.dao.js', () => ({
  default: { findUserIdByUid: (...args) => state.findUserIdByUid(...args) }
}));

jest.unstable_mockModule('../../../app/notice/services/template.service.js', () => ({
  findForEvent: (...args) => state.findForEvent(...args)
}));

jest.unstable_mockModule('../../../app/notice/services/delivery.service.js', () => ({
  send: (...args) => state.send(...args)
}));

const { registerNoticeEventHandlers, NOTICE_AUTO_HANDLERS } =
  await import('../../../app/notice/services/event-bus.service.js');

beforeEach(() => {
  state.subscriptions.clear();
  state.template = null;
  state.resolvedUserId = 42;
  state.findForEvent.mockClear();
  state.send.mockClear();
  state.findUserIdByUid.mockClear();
  registerNoticeEventHandlers();
});

describe('订阅注册', () => {
  it('按两个事件编码各挂一个钩子', () => {
    expect([...state.subscriptions.keys()]).toEqual(['user.created', 'user.app_authorized']);
    expect(state.subscriptions.get('user.created')).toBe(NOTICE_AUTO_HANDLERS.userCreated);
  });
});

describe('user.created 系统欢迎', () => {
  it('缺 userId 时直接返回，不查模板', async () => {
    await state.subscriptions.get('user.created')({});
    expect(state.findForEvent).not.toHaveBeenCalled();
  });

  it('没有模板时不发送', async () => {
    await state.subscriptions.get('user.created')({ userId: 9 });
    expect(state.findForEvent).toHaveBeenCalledWith('user.created', 'email');
    expect(state.send).not.toHaveBeenCalled();
  });

  it('有模板时按 userId 投递，payload 为空', async () => {
    state.template = { id: 5 };
    await state.subscriptions.get('user.created')({ userId: 9, uid: 'u-9' });
    expect(state.send).toHaveBeenCalledWith({
      eventCode: 'user.created',
      userIds: [9],
      payload: {},
      source: 'auto'
    });
  });
});

describe('user.app_authorized 应用欢迎', () => {
  it('缺 appId 时不查模板', async () => {
    await state.subscriptions.get('user.app_authorized')({ uid: 'u-1' });
    expect(state.findForEvent).not.toHaveBeenCalled();
  });

  it('没有模板时不反查用户、不发送', async () => {
    await state.subscriptions.get('user.app_authorized')({ uid: 'u-1', appId: 'admin' });
    expect(state.findUserIdByUid).not.toHaveBeenCalled();
    expect(state.send).not.toHaveBeenCalled();
  });

  it('只有 uid 时在通知域解析数字 userId，并显式携带 app/appId', async () => {
    state.template = { id: 6 };
    await state.subscriptions.get('user.app_authorized')({
      uid: 'u-1',
      appId: 'admin',
      app: '管理后台'
    });
    expect(state.findUserIdByUid).toHaveBeenCalledWith('u-1');
    expect(state.send).toHaveBeenCalledWith({
      eventCode: 'user.app_authorized',
      userIds: [42],
      payload: { appId: 'admin', app: '管理后台' },
      source: 'auto'
    });
  });

  it('已有 userId 时不重复查用户；未传展示名时回落 client_id', async () => {
    state.template = { id: 6 };
    await state.subscriptions.get('user.app_authorized')({
      uid: 'u-1',
      userId: 7,
      appId: 'retroweb'
    });
    expect(state.findUserIdByUid).not.toHaveBeenCalled();
    expect(state.send).toHaveBeenCalledWith(
      expect.objectContaining({
        userIds: [7],
        payload: { appId: 'retroweb', app: 'retroweb' }
      })
    );
  });

  it('uid 解析不到用户时静默不发', async () => {
    state.template = { id: 6 };
    state.resolvedUserId = null;
    await state.subscriptions.get('user.app_authorized')({ uid: 'nope', appId: 'admin' });
    expect(state.send).not.toHaveBeenCalled();
  });
});

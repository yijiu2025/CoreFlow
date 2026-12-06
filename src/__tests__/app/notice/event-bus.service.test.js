/**
 * 通知域事件订阅回归
 *
 * 钉住按编码挂钩子的投递口径：
 * - user.created 只按 userId 发系统欢迎，payload 不带 app；
 * - user.app_authorized 在通知域内把 uid 解析为数字 userId，并显式带上 app/appId；
 * - user.deactivated 带上 username / reason，reason 缺失时回落固定文案；
 * - 没有可自动投递的路由时静默不发。
 *
 * 🔴 预检看的是「路由」而不是某个固定渠道：路由表一行是「事件 × 一组渠道 × 一组语言」，
 *    管理员可能只配站内信不配邮件。所以这里 mock 的是 DAO 的 `hasDeliverableRoute`，
 *    不再是 `template.service.findForEvent(code, 'email')`（2026-12-06 修）。
 *
 * @author yijiu2025
 * @since 2026-11-25
 */
process.env.NODE_ENV = 'test';

import { describe, it, expect, beforeEach, jest } from '@jest/globals';

const state = {
  subscriptions: new Map(),
  /** 该事件是否存在可自动投递的路由（enabled + autoExecute + 已发布模板） */
  deliverable: false,
  resolvedUserId: 42,
  hasDeliverableRoute: jest.fn(async () => state.deliverable),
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
  default: {
    hasDeliverableRoute: (...args) => state.hasDeliverableRoute(...args),
    findUserIdByUid: (...args) => state.findUserIdByUid(...args)
  }
}));

jest.unstable_mockModule('../../../app/notice/services/delivery.service.js', () => ({
  send: (...args) => state.send(...args)
}));

const { registerNoticeEventHandlers, NOTICE_AUTO_HANDLERS } =
  await import('../../../app/notice/services/event-bus.service.js');

beforeEach(() => {
  state.subscriptions.clear();
  state.deliverable = false;
  state.resolvedUserId = 42;
  state.hasDeliverableRoute.mockClear();
  state.send.mockClear();
  state.findUserIdByUid.mockClear();
  registerNoticeEventHandlers();
});

describe('订阅注册', () => {
  it('按三个事件编码各挂一个钩子', () => {
    expect([...state.subscriptions.keys()]).toEqual([
      'user.created',
      'user.app_authorized',
      'user.deactivated'
    ]);
    expect(state.subscriptions.get('user.created')).toBe(NOTICE_AUTO_HANDLERS.userCreated);
  });
});

describe('user.created 系统欢迎', () => {
  it('缺 userId 时直接返回，不查路由', async () => {
    await state.subscriptions.get('user.created')({});
    expect(state.hasDeliverableRoute).not.toHaveBeenCalled();
  });

  it('没有可投递路由时不发送', async () => {
    await state.subscriptions.get('user.created')({ userId: 9 });
    expect(state.hasDeliverableRoute).toHaveBeenCalledWith('user.created');
    expect(state.send).not.toHaveBeenCalled();
  });

  it('有可投递路由时按 userId 投递，payload 为空', async () => {
    state.deliverable = true;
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
  it('缺 appId 时不查路由', async () => {
    await state.subscriptions.get('user.app_authorized')({ uid: 'u-1' });
    expect(state.hasDeliverableRoute).not.toHaveBeenCalled();
  });

  it('没有可投递路由时不反查用户、不发送', async () => {
    await state.subscriptions.get('user.app_authorized')({ uid: 'u-1', appId: 'admin' });
    expect(state.hasDeliverableRoute).toHaveBeenCalledWith('user.app_authorized');
    expect(state.findUserIdByUid).not.toHaveBeenCalled();
    expect(state.send).not.toHaveBeenCalled();
  });

  it('只有 uid 时在通知域解析数字 userId，并显式携带 app/appId', async () => {
    state.deliverable = true;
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
    state.deliverable = true;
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
    state.deliverable = true;
    state.resolvedUserId = null;
    await state.subscriptions.get('user.app_authorized')({ uid: 'nope', appId: 'admin' });
    expect(state.send).not.toHaveBeenCalled();
  });
});

describe('user.deactivated 账号停用/注销', () => {
  it('缺 userId 时不查路由', async () => {
    await state.subscriptions.get('user.deactivated')({});
    expect(state.hasDeliverableRoute).not.toHaveBeenCalled();
  });

  it('没有可投递路由时不发送', async () => {
    await state.subscriptions.get('user.deactivated')({ userId: 9, username: '张三' });
    expect(state.hasDeliverableRoute).toHaveBeenCalledWith('user.deactivated');
    expect(state.send).not.toHaveBeenCalled();
  });

  it('有可投递路由时带上 username / reason 投递', async () => {
    state.deliverable = true;
    await state.subscriptions.get('user.deactivated')({
      userId: 9,
      username: '张三',
      reason: '用户主动申请注销'
    });
    expect(state.send).toHaveBeenCalledWith({
      eventCode: 'user.deactivated',
      userIds: [9],
      payload: { username: '张三', reason: '用户主动申请注销' },
      source: 'auto'
    });
  });

  it('reason 缺失时回落固定文案，避免模板渲染出空句子', async () => {
    state.deliverable = true;
    await state.subscriptions.get('user.deactivated')({ userId: 9 });
    expect(state.send).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: { username: '', reason: '账号状态变更' }
      })
    );
  });
});

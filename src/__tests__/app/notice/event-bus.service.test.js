/**
 * 通知域事件订阅回归 —— 全自动装配
 *
 * 钉住的核心事实：**本域只挂一个通配订阅，一个事件码都不写死**。
 * 后台建了 `aaa.bbb`、配好路由，业务侧 emit 一次就该发；后台删了事件就该不发，
 * 而且代码里没有任何针对具体码的分支要跟着改。
 *
 * 覆盖面：
 * - 注册后精确订阅数必须为 0（回归钉子：谁再补一行 `on('xxx', …)` 就红）；
 * - 收件人推导三种写法（userId / userIds / uid 反查）；
 * - 收件人字段不参与模板渲染（`uid`/`userId`/`userIds` 被剔除，避免兜底正文里漏内部 id）；
 * - `app` 缺省用 `appId`；
 * - 没有可自动投递的路由、推导不出收件人时一律静默不发（绝不群发）。
 *
 * 🔴 预检看的是「路由」而不是某个固定渠道：路由表一行是「事件 × 一组渠道 × 一组语言」，
 *    管理员可能只配站内信不配邮件。所以这里 mock 的是 DAO 的 `hasDeliverableRoute`。
 *
 * @author yijiu2025
 * @since 2026-11-25
 */
process.env.NODE_ENV = 'test';

import { describe, it, expect, beforeEach, jest } from '@jest/globals';

const state = {
  /** 精确订阅（on）—— 必须始终为空 */
  subscriptions: new Map(),
  /** 通配订阅者（onAny 注册的，签名为 (payload, code)） */
  anyHandler: null,
  /** 该事件是否存在可自动投递的路由（enabled + autoExecute + 渠道非空 + 未被删除） */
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
  },
  onAny: handler => {
    state.anyHandler = handler;
    return () => {
      state.anyHandler = null;
    };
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

const { registerNoticeEventHandlers, handleAnyAutoEvent } =
  await import('../../../app/notice/services/event-bus.service.js');

beforeEach(() => {
  state.subscriptions.clear();
  state.anyHandler = null;
  state.deliverable = false;
  state.resolvedUserId = 42;
  state.hasDeliverableRoute.mockClear();
  state.send.mockClear();
  state.findUserIdByUid.mockClear();
  registerNoticeEventHandlers();
});

describe('注册：全自动装配', () => {
  it('只挂一个通配订阅，精确订阅必须为 0（代码里不许出现事件码字面量）', () => {
    expect([...state.subscriptions.keys()]).toEqual([]);
    expect(state.anyHandler).toBe(handleAnyAutoEvent);
  });

  it('重复注册幂等（不会叠出多个订阅）', () => {
    registerNoticeEventHandlers();
    registerNoticeEventHandlers();
    expect([...state.subscriptions.keys()]).toEqual([]);
    expect(state.anyHandler).toBe(handleAnyAutoEvent);
  });
});

describe('内置事件同样走通配，没有任何专用分支', () => {
  it('user.created：按 userId 投递，收件人字段不进模板', async () => {
    state.deliverable = true;
    await state.anyHandler({ userId: 7, uid: 'u-7' }, 'user.created');
    expect(state.hasDeliverableRoute).toHaveBeenCalledWith('user.created');
    expect(state.send).toHaveBeenCalledWith({
      eventCode: 'user.created',
      userIds: [7],
      payload: {},
      source: 'auto'
    });
  });

  it('user.app_authorized：只有 uid 时反查数字 id，app 缺省用 appId', async () => {
    state.deliverable = true;
    await state.anyHandler({ uid: 'u-1', appId: 'retroweb' }, 'user.app_authorized');
    expect(state.findUserIdByUid).toHaveBeenCalledWith('u-1');
    expect(state.send).toHaveBeenCalledWith({
      eventCode: 'user.app_authorized',
      userIds: [42],
      payload: { appId: 'retroweb', app: 'retroweb' },
      source: 'auto'
    });
  });

  it('user.app_authorized：已有 userId 时不重复查用户，展示名不被覆盖', async () => {
    state.deliverable = true;
    await state.anyHandler({ uid: 'u-1', userId: 7, appId: 'admin', app: '管理后台' }, 'user.app_authorized');
    expect(state.findUserIdByUid).not.toHaveBeenCalled();
    expect(state.send).toHaveBeenCalledWith(
      expect.objectContaining({ userIds: [7], payload: { appId: 'admin', app: '管理后台' } })
    );
  });

  it('user.deactivated：username / reason 原样透传，userId 不进模板', async () => {
    state.deliverable = true;
    await state.anyHandler({ userId: 9, username: '张三', reason: '用户主动申请注销' }, 'user.deactivated');
    expect(state.send).toHaveBeenCalledWith({
      eventCode: 'user.deactivated',
      userIds: [9],
      payload: { username: '张三', reason: '用户主动申请注销' },
      source: 'auto'
    });
  });
});

describe('后台新建的事件码：配好路由就生效', () => {
  it('自定义事件按 userId 投递，内容变量原样透传', async () => {
    state.deliverable = true;
    await state.anyHandler({ userId: 9, orderNo: 'A-1' }, 'aaa.bbb');
    expect(state.hasDeliverableRoute).toHaveBeenCalledWith('aaa.bbb');
    expect(state.send).toHaveBeenCalledWith({
      eventCode: 'aaa.bbb',
      userIds: [9],
      payload: { orderNo: 'A-1' },
      source: 'auto'
    });
  });

  it('支持 userIds 批量，并去重', async () => {
    state.deliverable = true;
    await state.anyHandler({ userIds: [3, 4, 4] }, 'aaa.bbb');
    expect(state.send).toHaveBeenCalledWith(expect.objectContaining({ userIds: [3, 4], payload: {} }));
  });

  it('未在后台定义过的事件码也不会报错，只是没有路由就不发', async () => {
    await state.anyHandler({ userId: 9 }, 'never.defined');
    expect(state.hasDeliverableRoute).toHaveBeenCalledWith('never.defined');
    expect(state.send).not.toHaveBeenCalled();
  });
});

describe('静默不发的边界', () => {
  it('没有可投递路由时不发送', async () => {
    await state.anyHandler({ userId: 9 }, 'aaa.bbb');
    expect(state.send).not.toHaveBeenCalled();
  });

  it('推导不出收件人时不发送，绝不扩大成全员广播', async () => {
    state.deliverable = true;
    await state.anyHandler({ orderNo: 'A-1' }, 'aaa.bbb');
    expect(state.send).not.toHaveBeenCalled();
  });

  it('uid 解析不到用户时不发送', async () => {
    state.deliverable = true;
    state.resolvedUserId = null;
    await state.anyHandler({ uid: 'nope' }, 'aaa.bbb');
    expect(state.send).not.toHaveBeenCalled();
  });

  it('缺事件编码时直接返回，不查路由', async () => {
    await state.anyHandler({ userId: 9 }, '');
    expect(state.hasDeliverableRoute).not.toHaveBeenCalled();
  });
});

/**
 * 通知域事件订阅：把事件编码挂到投递动作
 *
 * 业务侧（注册 / OAuth 授权）只管 `emit(code, payload)`，本模块按编码接住并投递；
 * 两边互不 import —— 这是替代跨应用"触发桥"的关键（app-isolation 约定下
 * oauth21 不能 import notice，API 层也不该知道模板和投递细节）。
 *
 * 🔴 两个约束：
 *   1. 没有「可自动投递的路由」就静默不发，不发兜底空话；
 *   2. 异常只记日志（由事件总线统一兜底），绝不改变业务主流程结果。
 *
 * 🔴 预检看的是**路由**（`noticeCenterDao.hasDeliverableRoute`），不是某个固定渠道。
 *    路由表的一行是「事件 × 一组渠道 × 一组语言」，管理员完全可以只配站内信不配邮件；
 *    早先这里写的是 `findForEvent(code, 'email')`，于是只配站内信的事件被判成
 *    "没有模板"直接 return —— 连站内信也不发，而且不报错（2026-12-06 修）。
 *
 * @author yijiu2025
 * @since 2026-11-25
 */
import { on } from '../../../framework/support/events/index.js';
import noticeCenterDao from '../dao/notice-center.dao.js';

/** 自动事件的投递口径：事件编码 → 处理函数 */
const NOTICE_AUTO_HANDLERS = {
  /**
   * 系统注册欢迎：没有具体 app，payload 里不放 app 变量
   */
  async userCreated({ userId }) {
    if (!userId) return;
    if (!(await noticeCenterDao.hasDeliverableRoute('user.created'))) return;
    const { send } = await import('./delivery.service.js');
    await send({
      eventCode: 'user.created',
      userIds: [Number(userId)],
      payload: {},
      source: 'auto'
    });
  },

  /**
   * 应用授权欢迎：app/appId 必须由事件方显式传入
   *
   * 发布方只有 OAuth 的 uid，这里在通知域内反查数字 userId；
   * 不能拿 UserRole 的 appId 兜底 —— 那是 GLOBAL，会把具体 app 欢迎写成"全局"。
   */
  async userAppAuthorized({ uid, userId, appId, app }) {
    if (!appId) return;
    if (!(await noticeCenterDao.hasDeliverableRoute('user.app_authorized'))) return;

    const resolvedUserId = Number(userId) || (await noticeCenterDao.findUserIdByUid(uid));
    if (!resolvedUserId) return;
    const { send } = await import('./delivery.service.js');
    await send({
      eventCode: 'user.app_authorized',
      userIds: [resolvedUserId],
      payload: { appId, app: app || appId },
      source: 'auto'
    });
  }
};

/** 注册订阅（Set 去重，重复调用安全） */
function registerNoticeEventHandlers() {
  on('user.created', NOTICE_AUTO_HANDLERS.userCreated);
  on('user.app_authorized', NOTICE_AUTO_HANDLERS.userAppAuthorized);
}

export { registerNoticeEventHandlers, NOTICE_AUTO_HANDLERS };

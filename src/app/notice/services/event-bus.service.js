/**
 * 通知域事件订阅：把事件编码挂到投递动作
 *
 * 业务侧（注册 / OAuth 授权 / 注销申请）只管 `emit(code, payload)`，本模块按编码接住并投递；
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
 * 🔴 三层职责边界（管理员最容易误解的地方）：
 *    ① 事件定义（`notice_event_defs`）——后台可新建任意 `aaa.bbb`；
 *    ② 路由表（`notice_event_subscriptions`）——后台可配渠道/语言/模板/自动执行/优先级；
 *    ③ **触发源**——必须有人在事件真的发生时喊一声 `emit('aaa.bbb', payload)`。
 *    ①② 全在后台，③ 只能在代码里或由外部系统调用通用触发端点。
 *    所以本文件用「一个精确订阅（内置码，要整理 payload）+ 一个通配订阅（其余全部）」
 *    的分工：管理员以后新增事件码 **不需要再改本文件**，只要业务侧 emit 一次。
 *
 * @author yijiu2025
 * @since 2026-11-25
 */
import { on, onAny } from '../../../framework/support/events/index.js';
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
  },

  /**
   * 账号停用 / 注销：告知本人留档
   *
   * 🔴 唯一可靠的发信时机是「提交注销申请」那一刻，不是执行注销之后：
   *    `executeAllDeactivation` 会把 username 改成「已注销用户#id」、
   *    email/phone/avatar 清空（deactivation.service.js:502-508），
   *    执行完之后这个账号已经没有收件地址，邮件根本投不出去。
   *    所以触发点放在 `DeactivationService.applyDeactivation`（scope=all）。
   */
  async userDeactivated({ userId, username, reason }) {
    if (!userId) return;
    if (!(await noticeCenterDao.hasDeliverableRoute('user.deactivated'))) return;
    const { send } = await import('./delivery.service.js');
    await send({
      eventCode: 'user.deactivated',
      userIds: [Number(userId)],
      // 变量契约见 constants.js：username / reason
      payload: { username: username || '', reason: reason || '账号状态变更' },
      source: 'auto'
    });
  }
};

/**
 * 已有精确订阅的事件码：通配订阅必须跳过，否则同一个事件会被发两遍
 *
 * 加新内置事件时：要么在这里登记 + 写一个专用 handler（需要整理 payload 时），
 * 要么什么都不做，让它走通配订阅（payload 里给 `userId` / `userIds` / `uid` 即可）。
 */
const PRECISE_EVENT_CODES = new Set(['user.created', 'user.app_authorized', 'user.deactivated']);

/**
 * 从任意 payload 推导收件人
 *
 * 通配订阅的 payload 契约（写进后台事件定义的「变量说明」里给业务方看）：
 * - `userId`  单个数字用户 id（推荐）
 * - `userIds` 数字用户 id 数组（批量）
 * - `uid`     OAuth 的 sub/uid，通知域内反查数字 id（业务方手上只有 uid 时用）
 *
 * 三个都给时优先用显式的数字 id，`uid` 只在完全没有数字 id 时才查库
 * —— 反查是多余的一次 DB 往返。
 *
 * @param {object} payload 事件数据
 * @returns {Promise<number[]>} 去重后的收件人 id（空数组 = 没有收件人）
 */
async function resolveAutoRecipients(payload) {
  const direct = [...(Array.isArray(payload.userIds) ? payload.userIds : []), payload.userId]
    .map(Number)
    .filter(id => Number.isInteger(id) && id > 0);
  if (direct.length > 0) return [...new Set(direct)];

  if (payload.uid) {
    const resolved = Number(await noticeCenterDao.findUserIdByUid(payload.uid));
    if (Number.isInteger(resolved) && resolved > 0) return [resolved];
  }
  return [];
}

/**
 * 通配投递：**任意**在后台配了「启用 + 自动执行 + 渠道非空」路由的事件码，一律自动发
 *
 * 这是「后台新建事件码不用改代码」的落点：管理员在通知设置里新建 `aaa.bbb`、
 * 配好渠道与模板后，业务侧只要 `emit('aaa.bbb', { userId })`，本函数就会接住。
 * 通知域此后**不需要任何改动**。
 *
 * 三条自我约束，与精确订阅保持一致：
 * 1. 没有可自动投递的路由就静默不发（预检在任何 DB 操作之前，避免白建批次与 skipped 日志）；
 * 2. 推导不出收件人就静默不发 —— 宁可漏发也不要把通知群发给"所有人"；
 * 3. 异常由事件总线统一吞掉，绝不影响业务主流程。
 *
 * @param {object} payload 事件数据
 * @param {string} code 事件编码（通配订阅的第二个入参）
 * @returns {Promise<void>}
 */
async function handleAnyAutoEvent(payload, code) {
  const eventCode = String(code || '');
  if (!eventCode) return;
  // 内置码有专用 handler（要整理 payload / 校验必填字段），这里跳过避免重复投递
  if (PRECISE_EVENT_CODES.has(eventCode)) return;

  const data = payload && typeof payload === 'object' ? payload : {};
  if (!(await noticeCenterDao.hasDeliverableRoute(eventCode))) return;

  const userIds = await resolveAutoRecipients(data);
  if (userIds.length === 0) return;

  const { send } = await import('./delivery.service.js');
  // payload 原样透传给模板变量；事件定义里没声明的键不会报错，只是用不上
  await send({ eventCode, userIds, payload: data, source: 'auto' });
}

/** 注册订阅（Set 去重，重复调用安全） */
function registerNoticeEventHandlers() {
  on('user.created', NOTICE_AUTO_HANDLERS.userCreated);
  on('user.app_authorized', NOTICE_AUTO_HANDLERS.userAppAuthorized);
  on('user.deactivated', NOTICE_AUTO_HANDLERS.userDeactivated);
  // 兜底：后台新建的任何事件码都走这里，不需要再改本文件
  onAny(handleAnyAutoEvent);
}

export { registerNoticeEventHandlers, NOTICE_AUTO_HANDLERS, handleAnyAutoEvent };

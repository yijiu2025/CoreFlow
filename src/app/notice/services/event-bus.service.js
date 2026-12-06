/**
 * 通知域事件订阅：**全自动装配**，一个事件码都不写死
 *
 * 业务侧（注册 / OAuth 授权 / 注销申请）只管 `emit(code, payload)`，本模块用**一个通配订阅**
 * 接住所有事件码并按后台路由投递；两边互不 import —— 这是替代跨应用"触发桥"的关键
 * （app-isolation 约定下 oauth21 不能 import notice，API 层也不该知道模板和投递细节）。
 *
 * 🔴 本文件里**不允许出现任何事件码字面量**（没有 `on('xxx', …)`、没有 `Set(['xxx'])`）。
 *    原因：事件定义与路由完全在管理后台维护，管理员随时可能新建一个自定义事件、
 *    也可能删掉某个内置事件。只要代码里还写死一个码，后台的增删就会和代码脱节 ——
 *    删了要回来删代码，加了要回来加代码。全自动装配后，后台增删事件**不需要动代码**。
 *    唯一的约定退化成一句：**后台事件码 === 业务侧 emit 的字符串**。
 *
 * 🔴 三条自我约束：
 *   1. 没有「可自动投递的路由」就静默不发（预检在任何 DB 写之前，避免白建批次与 skipped 日志）；
 *   2. 推导不出收件人就静默不发 —— 宁可漏发，也绝不把通知群发给"所有人"；
 *   3. 异常只记日志（由事件总线统一兜底），绝不改变业务主流程结果。
 *
 * 🔴 预检看的是**路由**（`noticeCenterDao.hasDeliverableRoute`），不是某个固定渠道。
 *    路由表的一行是「事件 × 一组渠道 × 一组语言」，管理员完全可以只配站内信不配邮件；
 *    早先这里写的是 `findForEvent(code, 'email')`，于是只配站内信的事件被判成
 *    "没有模板"直接 return —— 连站内信也不发，而且不报错（2026-12-06 修）。
 *
 * 🔴 三层职责边界（管理员最容易误解的地方）：
 *    ① 事件定义（`notice_event_defs`）——后台可新建任意事件码；
 *    ② 路由表（`notice_event_subscriptions`）——后台可配渠道/语言/模板/自动执行/优先级；
 *    ③ **触发源**——必须有人在事件真的发生时喊一声 `emit(code, payload)`。
 *    ①② 全在后台，③ 只能在业务代码里（或由外部系统调用通用触发端点）。
 *    触发时机选错是这类功能最常见的失效原因，例如账号注销必须发在
 *    「提交申请」那一刻 —— 执行注销会把 email 清空，之后就再也发不出去了。
 *
 * @author yijiu2025
 * @since 2026-11-25
 */
import { onAny } from '../../../framework/support/events/index.js';
import noticeCenterDao from '../dao/notice-center.dao.js';

/**
 * 投递控制字段：只用来算收件人，**不参与模板渲染**
 *
 * 业务侧 emit 的 payload 里必然混着"发给谁"和"内容变量"两类东西。把它们分开，
 * 模板就只能看到内容变量 —— 否则模板作者会看到 `{{userId}}` 这种没有意义的东西，
 * 兜底正文（把 payload 塞进 `<pre>`）里也会多出一串内部 id。
 */
const RECIPIENT_KEYS = ['uid', 'userId', 'userIds'];

/**
 * 从任意 payload 推导收件人
 *
 * payload 契约（写进后台事件定义的「变量说明」里给业务方看）：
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
 * 把 payload 收敛成模板变量：剔除收件人字段，并补一条通用缺省
 *
 * `app` 缺省用 `appId`：业务方往往只拿得到应用 id，展示名要查一次库，
 * 与其让每个触发点各查一遍，不如在这里统一回落 —— 模板写 `{{app}}` 至少不会渲染成空。
 *
 * @param {object} payload 事件数据
 * @returns {object} 只含内容变量的 payload
 */
function toTemplatePayload(payload) {
  const data = {};
  for (const [key, value] of Object.entries(payload)) {
    if (!RECIPIENT_KEYS.includes(key)) data[key] = value;
  }
  if (data.appId && !data.app) data.app = data.appId;
  return data;
}

/**
 * 通配投递：**任意**在后台配了「启用 + 自动执行 + 渠道非空」路由的事件码，一律自动发
 *
 * 这是「后台配好就生效」的唯一落点：管理员在通知设置里新建事件、配好渠道与模板后，
 * 业务侧只要 `emit(code, { userId })`，本函数就会接住。通知域此后**不需要任何改动**，
 * 后台删掉事件也**不需要回来删代码** —— 这里根本没有针对具体码的分支。
 *
 * @param {object} payload 事件数据
 * @param {string} code 事件编码（通配订阅的第二个入参）
 * @returns {Promise<void>}
 */
async function handleAnyAutoEvent(payload, code) {
  const eventCode = String(code || '');
  if (!eventCode) return;

  const data = payload && typeof payload === 'object' ? payload : {};
  // 预检：后台没有可自动投递的路由（或事件已被管理员删除）就直接返回，一个 DB 写都不做
  if (!(await noticeCenterDao.hasDeliverableRoute(eventCode))) return;

  const userIds = await resolveAutoRecipients(data);
  if (userIds.length === 0) return;

  const { send } = await import('./delivery.service.js');
  await send({ eventCode, userIds, payload: toTemplatePayload(data), source: 'auto' });
}

/**
 * 注册自动投递（幂等，可重复调用）
 *
 * 🔴 只有这一行。加新事件时**不要**在这里补 `on(...)` —— 后台建好事件、配好路由，
 *    业务侧 emit 一次就够了；代码里一旦多出一个码，就又变成"后台改、代码跟"。
 */
function registerNoticeEventHandlers() {
  onAny(handleAnyAutoEvent);
}

export { registerNoticeEventHandlers, handleAnyAutoEvent };

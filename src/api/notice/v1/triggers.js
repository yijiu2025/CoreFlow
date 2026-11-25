/**
 * 通知触发桥（API 层）
 *
 * 为什么放在 src/api 而不是 src/app/<x>：`app-isolation` 约定禁止 oauth21 直接 import
 * notice，而"注册成功/授权成功"是 API 编排层的横切动作 —— 由这里调用两个应用，
 * 依赖方向保持单向（api → app），通知失败也不会污染主流程。
 *
 * 🔴 两条硬约束（与最初的注册欢迎触发一致）：
 *   1. 通知失败绝不影响主流程 —— 账号/授权已经落库，不能因为 SMTP 抖动回滚响应；
 *   2. 没有「已发布」模板就不发 —— 不发兜底空话，也不误用别的事件模板。
 *
 * @author yijiu2025
 * @since 2026-11-25
 */
import userDao from '../../../app/user/dao/user.js';
import { createLogger } from '../../../framework/support/log/index.js';

const log = createLogger('api.notice.v1.triggers');

/**
 * 注册成功 → 系统欢迎（user.created）
 *
 * 注意：这封模板不含 {{app}}。用户注册到系统本身时没有具体 app，
 * 具体 app 的欢迎由 triggerAppAuthorizationNotice 负责。
 *
 * @param {object} user 刚创建的 User 实例
 */
async function triggerWelcomeNotice(user) {
  try {
    const { findForEvent } = await import('../../../app/notice/services/template.service.js');
    const template = await findForEvent('user.created', 'email');
    if (!template) return;
    const { send } = await import('../../../app/notice/services/delivery.service.js');
    await send({ eventCode: 'user.created', userIds: [user.id], payload: {}, source: 'auto' });
  } catch (err) {
    // 通知是注册后的附加动作，任何异常都只记日志
    log.warn('[WelcomeNotice] 注册欢迎通知发送失败:', err);
  }
}

/**
 * 用户授权具体 app 成功 → 该应用的欢迎（user.app_authorized）
 *
 * 🔴 app/appId 由事件方显式传入，不走变量引擎的 UserRole 反查：
 *    - 授权记录与默认角色虽在同一事务里写入，但反查只拿到 appId，展示名仍是裸 id；
 *    - 显式 payload 优先于库值，OAuth 侧的 client_name 才是用户看到的"应用名"。
 *
 * @param {object} params
 * @param {string} params.uid 用户 UUID（对外 userId）
 * @param {string} params.appId 被授权应用的 client_id
 * @param {string} [params.app] 应用展示名（client_name）
 */
async function triggerAppAuthorizationNotice({ uid, appId, app } = {}) {
  if (!uid || !appId) return;
  try {
    const { findForEvent } = await import('../../../app/notice/services/template.service.js');
    const template = await findForEvent('user.app_authorized', 'email');
    if (!template) return;

    const user = await userDao.findById(uid);
    if (!user?.id) return;

    const { send } = await import('../../../app/notice/services/delivery.service.js');
    await send({
      eventCode: 'user.app_authorized',
      userIds: [user.id],
      // 显式传入：{{app}}/{{appId}} 必须是这次授权的应用，不能被库里的 GLOBAL 兜底覆盖
      payload: { appId, app: app || appId },
      source: 'auto'
    });
  } catch (err) {
    // 通知是授权后的附加动作，任何异常都只记日志，绝不改变授权结果
    log.warn('[AppAuthorizedNotice] 应用授权欢迎通知发送失败:', err);
  }
}

export { triggerWelcomeNotice, triggerAppAuthorizationNotice };

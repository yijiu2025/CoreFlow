/**
 * 服务间发送接口
 *
 * POST /notice/v1/send  body: { eventCode, userIds, payload, templateId?, allUsers?, forcePopup? }
 *
 * 手动发送的两种模式：不传 templateId = 自动（事件码匹配模板 + 订阅/偏好选渠道）；
 * 传 templateId = 指定某封启用的模板（任意编码皆可），只发该模板的渠道。
 *
 * 权限码 `notice:send`，不要求管理角色 —— 调用方通常是其他业务服务。
 * 返回值是**汇总**而不是逐条结果：调用方只需要知道"发出去几条、失败几条"，
 * 逐条原因在管理页的发送记录里查（那里有 target 与 error）。
 *
 * 🔴 本接口永远返回 200 + 汇总（未知事件除外）：投递是副作用，失败不该让
 * 调用方把已经成功的业务回滚。真正的失败落在 notice_delivery_logs。
 *
 * @author yijiu2025
 * @since 2026-11-22
 */
import { registerGroupMetadata, registerSecureRoute } from '../../guard.js';
import { NOTICE_PERMISSIONS } from '../../../app/notice/permission/index.js';
import * as deliveryService from '../../../app/notice/services/delivery.service.js';
import { isForcePopupEvent } from '../../../app/notice/constants.js';
import noticeCenterDao from '../../../app/notice/dao/notice-center.dao.js';

async function registerSendRoutes(fastify) {
  registerGroupMetadata({
    name: 'noticeSend',
    alias: '通知发送',
    description: '服务间触发通知投递',
    prefix: '/v1',
    enabled: true,
    requireLogin: true
  });

  registerSecureRoute(fastify, {
    name: 'noticeSendMessage',
    alias: '发送通知',
    method: 'POST',
    url: '/send',
    requirePermission: NOTICE_PERMISSIONS.SEND.EXECUTE,
    schema: {
      body: {
        type: 'object',
        required: ['eventCode'],
        properties: {
          eventCode: { type: 'string', minLength: 1, maxLength: 64 },
          userIds: {
            type: 'array',
            maxItems: deliveryService.MAX_RECIPIENTS,
            items: { type: 'integer', minimum: 1 }
          },
          payload: { type: 'object' },
          forcePopup: { type: 'boolean' },
          allUsers: { type: 'boolean' },
          templateId: { type: 'integer', minimum: 1 }
        }
      }
    },
    handler: async (request, reply) => {
      const {
        eventCode,
        userIds = [],
        payload = {},
        forcePopup = false,
        allUsers = false,
        templateId = null
      } = request.body;

      // 强弹是高打扰动作：白名单外的事件带了这个标记，明确报错而不是静默降级 ——
      // 静默降级会让管理员以为弹了，实际用户根本没被打扰。
      if (forcePopup && !isForcePopupEvent(eventCode)) {
        return reply.result.fail(`事件 ${eventCode} 不允许强制弹窗（白名单见 FORCE_POPUP_EVENT_CODES）`);
      }
      const summary = await deliveryService.send({ eventCode, userIds, payload, forcePopup, allUsers, templateId });
      if (summary.error && summary.total === 0) {
        return reply.result.fail(summary.error, summary);
      }
      return reply.result.success('已受理', summary);
    }
  });
  registerSecureRoute(fastify, {
    name: 'noticeSendRecipients',
    alias: '候选接收人',
    method: 'GET',
    url: '/send/recipients',
    requirePermission: NOTICE_PERMISSIONS.SEND.EXECUTE,
    schema: {
      querystring: {
        type: 'object',
        properties: {
          keyword: { type: 'string', maxLength: 64 },
          pageNum: { type: 'integer', minimum: 1, default: 1 },
          pageSize: { type: 'integer', minimum: 1, maximum: 50, default: 20 }
        }
      }
    },
    handler: async (request, reply) => {
      const { keyword = '', pageNum = 1, pageSize = 20 } = request.query;
      const data = await noticeCenterDao.listRecipientCandidates({ keyword, pageNum, pageSize });
      return reply.result.success('获取成功', data);
    }
  });
}

export default registerSendRoutes;

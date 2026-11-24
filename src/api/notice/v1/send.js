/**
 * 服务间发送接口
 *
 * POST /notice/v1/send  body: { eventCode, userIds, payload, templateId?, allUsers?, forcePopup?, channels?, images?, origin? }
 *
 * 手动发送的两种模式：不传 templateId = 自动（事件码匹配模板 + 订阅/偏好选渠道）；
 * 传 templateId = 指定某封启用的模板（任意编码皆可），所有选中渠道都发这封。
 * `channels` 是可选的显式渠道白名单：传了就只往这些渠道发、绕过订阅/开关；
 * 与手选模板正交（模板决定内容、渠道决定发到哪）。
 * `images` 是上传接口产出的站内 URL：站内消息以附件展示，邮件正文内嵌绝对地址
 * （由 origin 拼出，投递层校验只接受 http(s)）。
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
import { ensureLoaded } from '../../../app/notice/services/event-registry.service.js';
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
          templateId: { type: 'integer', minimum: 1 },
          channels: {
            type: 'array',
            maxItems: 16,
            uniqueItems: true,
            items: { type: 'string', minLength: 1, maxLength: 32 }
          },
          images: {
            type: 'array',
            maxItems: 6,
            uniqueItems: true,
            items: { type: 'string', minLength: 1, maxLength: 200 }
          },
          cardActions: {
            type: 'array',
            maxItems: 8,
            items: {
              type: 'object',
              required: ['label'],
              properties: {
                label: { type: 'string', minLength: 1, maxLength: 24 },
                action: { type: 'string', minLength: 1, maxLength: 40 },
                url: { type: 'string', minLength: 1, maxLength: 500 }
              }
            }
          },
          origin: { type: 'string', maxLength: 200 },
          /** 模板语言：未命中时由 DAO 回落 zh-CN */
          language: { type: 'string', minLength: 1, maxLength: 32 },
          /** 通知有效期（分钟）：正数=到期后各查询入口不再返回；不传=永不过期 */
          ttlMinutes: { type: 'integer', minimum: 1, maximum: 525600 },
          /** 发送来源：manual=手动 / auto=自动事件 / module=业务模块 */
          source: { type: 'string', enum: ['manual', 'auto', 'module'] }
        }
      }
    },
    handler: async (request, reply) => {
      await ensureLoaded();
      const {
        eventCode,
        userIds = [],
        payload = {},
        forcePopup = false,
        allUsers = false,
        templateId = null,
        channels = null,
        images = [],
        cardActions = [],
        language = '',
        ttlMinutes = null,
        source = 'manual'
      } = request.body;
      /*
       * 邮件正文里的图片要绝对地址。优先用请求头推导 origin（部署在反代后能拿到外网域名），
       * 调用方也可以显式传 origin 覆盖；投递层只接受 http(s) origin，其余一律不带图。
       */
      const origin = request.body.origin || `${request.protocol || 'http'}://${request.headers.host || ''}`;

      /*
       * 强弹是高打扰动作：白名单外的事件带了这个标记，先明确报错而不是静默降级 ——
       * 静默降级会让管理员以为弹了，实际用户根本没被打扰。
       * 校验顺序要在"必须审批"之前，否则下面那句会把这条更具体的错误永远吞掉。
       */
      if (forcePopup && !isForcePopupEvent(eventCode)) {
        return reply.result.fail(`事件 ${eventCode} 不允许强制弹窗`);
      }

      /*
       * 敏感发送（全员 / 强弹）必须走"草稿 → 审批 → 发送"，不能一步到位。
       * 这里先于投递拦住，避免有人新开调用路径绕过审批。
       */
      if (allUsers || forcePopup) {
        return reply.result.fail('全员发送与强制弹窗必须先保存为草稿并通过审批，不能直接发送');
      }
      const summary = await deliveryService.send({
        eventCode,
        userIds,
        payload,
        forcePopup,
        allUsers,
        templateId,
        channels,
        images,
        cardActions,
        origin,
        language,
        ttlMinutes,
        source
      });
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
          deptId: { type: 'integer', minimum: 1 },
          roleId: { type: 'integer', minimum: 1 },
          pageNum: { type: 'integer', minimum: 1, default: 1 },
          pageSize: { type: 'integer', minimum: 1, maximum: 50, default: 20 }
        }
      }
    },
    handler: async (request, reply) => {
      const { keyword = '', deptId = null, roleId = null, pageNum = 1, pageSize = 20 } = request.query;
      const data = await noticeCenterDao.listRecipientCandidates({ keyword, deptId, roleId, pageNum, pageSize });
      return reply.result.success('获取成功', data);
    }
  });
}

export default registerSendRoutes;

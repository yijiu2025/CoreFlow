/**
 * 站内消息接口（自助）
 *
 * GET  /notice/v1/messages           —— 我的消息（分页，可只看未读）
 * GET  /notice/v1/messages/unread    —— 未读数（顶栏角标）
 * POST /notice/v1/messages/read      —— 标记已读（传 ids 或 all）
 *
 * 🔴 用户身份**只**取 `request.state.user.userId`。所有 DAO 方法都带 `user_id` 条件，
 *    标记已读也一样 —— 只按消息 id 更新的话，猜一个别人的 id 就能替对方清角标。
 *
 * 接口只要求登录：站内信是"发给我的东西"，不是管理能力。
 *
 * @author yijiu2025
 * @since 2026-11-22
 */
import { registerGroupMetadata, registerSecureRoute } from '../../guard.js';
import noticeCenterDao from '../../../app/notice/dao/notice-center.dao.js';

/**
 * 取当前登录用户的数字主键
 *
 * @param {import('fastify').FastifyRequest} request 请求
 * @returns {number|null} 用户主键；客户端凭证（无用户上下文）为 null
 */
function currentUserId(request) {
  const userId = request.state?.user?.userId;
  if (userId === null || userId === undefined) return null;
  const numeric = Number(userId);
  return Number.isInteger(numeric) && numeric > 0 ? numeric : null;
}

async function registerMessageRoutes(fastify) {
  registerGroupMetadata({
    name: 'noticeMessages',
    alias: '站内消息',
    description: '本人站内消息的读取与已读标记',
    prefix: '/v1',
    enabled: true,
    requireLogin: true
  });

  registerSecureRoute(fastify, {
    name: 'noticeListMessages',
    alias: '我的站内消息',
    method: 'GET',
    url: '/messages',
    requireLogin: true,
    schema: {
      querystring: {
        type: 'object',
        properties: {
          pageNum: { type: 'integer', minimum: 1, default: 1 },
          pageSize: { type: 'integer', minimum: 1, maximum: 100, default: 20 },
          unreadOnly: { type: 'boolean', default: false }
        }
      }
    },
    handler: async (request, reply) => {
      const userId = currentUserId(request);
      if (userId === null) return reply.result.unauth('当前凭证没有用户身份');

      const pageNum = request.query.pageNum || 1;
      const pageSize = request.query.pageSize || 20;
      const unreadOnly = Boolean(request.query.unreadOnly);
      const { rows, total } = await noticeCenterDao.listMessages(userId, { pageNum, pageSize, unreadOnly });
      return reply.result.success('获取成功', { rows, total, pageNum, pageSize });
    }
  });

  registerSecureRoute(fastify, {
    name: 'noticeMessageUnread',
    alias: '站内消息未读数',
    method: 'GET',
    url: '/messages/unread',
    requireLogin: true,
    handler: async (request, reply) => {
      const userId = currentUserId(request);
      if (userId === null) return reply.result.unauth('当前凭证没有用户身份');

      const unread = await noticeCenterDao.countUnreadMessages(userId);
      return reply.result.success('获取成功', { unread });
    }
  });

  registerSecureRoute(fastify, {
    name: 'noticeMarkMessagesRead',
    alias: '标记站内消息已读',
    method: 'POST',
    url: '/messages/read',
    requireLogin: true,
    schema: {
      body: {
        type: 'object',
        properties: {
          ids: {
            type: 'array',
            maxItems: 200,
            items: { type: 'integer', minimum: 1 }
          },
          all: { type: 'boolean', default: false }
        }
      }
    },
    handler: async (request, reply) => {
      const userId = currentUserId(request);
      if (userId === null) return reply.result.unauth('当前凭证没有用户身份');

      /*
       * 语义只有两种：`all: true` 清空未读，或给一批 id。
       * 两者都没给时按"没有可标记的"返回 0，而不是退化成"全部已读" ——
       * 空请求体就把角标清掉，会让人以为消息被删了。
       */
      const ids = request.body?.all ? [] : request.body?.ids || [];
      if (!request.body?.all && ids.length === 0) {
        return reply.result.success('没有需要标记的消息', { updated: 0 });
      }

      const updated = await noticeCenterDao.markMessagesRead(userId, ids);
      return reply.result.success('已标记', { updated });
    }
  });
  registerSecureRoute(fastify, {
    name: 'noticeMessagePopup',
    alias: '待弹出的强制通知',
    method: 'GET',
    url: '/messages/popup',
    requireLogin: true,
    schema: { querystring: { type: 'object', properties: {} } },
    handler: async (request, reply) => {
      const userId = currentUserId(request);
      if (userId === null) return reply.result.unauth('当前凭证没有用户身份');

      const rows = await noticeCenterDao.listPopupMessages(userId);
      return reply.result.success('获取成功', { rows });
    }
  });

  registerSecureRoute(fastify, {
    name: 'noticeMessagePopupConfirm',
    alias: '确认强制弹窗',
    method: 'POST',
    url: '/messages/popup-confirm',
    requireLogin: true,
    schema: {
      body: {
        type: 'object',
        required: ['ids'],
        properties: {
          ids: { type: 'array', minItems: 1, maxItems: 10, items: { type: 'integer', minimum: 1 } }
        }
      }
    },
    handler: async (request, reply) => {
      const userId = currentUserId(request);
      if (userId === null) return reply.result.unauth('当前凭证没有用户身份');

      const { ids } = request.body;
      const updated = await noticeCenterDao.confirmPopupMessages(userId, ids);
      return reply.result.success('已确认', { updated });
    }
  });
}

export default registerMessageRoutes;

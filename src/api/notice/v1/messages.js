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
import { listEventCategories } from '../../../app/notice/constants.js';
import { ensureLoaded, listVisibleEvents } from '../../../app/notice/services/event-registry.service.js';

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
          unreadOnly: { type: 'boolean', default: false },
          category: { type: 'string', maxLength: 64 },
          eventCode: { type: 'string', minLength: 1, maxLength: 64 },
          keyword: { type: 'string', maxLength: 100 },
          savedOnly: { type: 'boolean', default: false },
          dateFrom: { type: 'string', maxLength: 32 },
          dateTo: { type: 'string', maxLength: 32 },
          conversationId: { type: 'string', maxLength: 80 }
        }
      }
    },
    handler: async (request, reply) => {
      const userId = currentUserId(request);
      if (userId === null) return reply.result.unauth('当前凭证没有用户身份');

      const {
        pageNum = 1,
        pageSize = 20,
        unreadOnly = false,
        category = '',
        eventCode = '',
        keyword = '',
        savedOnly = false,
        dateFrom = '',
        dateTo = '',
        conversationId = ''
      } = request.query;
      const { rows, total } = await noticeCenterDao.listMessages(userId, {
        pageNum,
        pageSize,
        unreadOnly,
        category,
        eventCode,
        keyword,
        savedOnly,
        dateFrom,
        dateTo,
        conversationId
      });
      return reply.result.success('获取成功', { rows, total, pageNum, pageSize });
    }
  });

  registerSecureRoute(fastify, {
    name: 'noticeMessageCatalog',
    alias: '消息分类与事件目录',
    method: 'GET',
    url: '/messages/catalog',
    requireLogin: true,
    schema: { querystring: { type: 'object', properties: {} } },
    handler: async (request, reply) => {
      // 只要求登录：这是"我的收件箱"的筛选项，不是管理配置
      await ensureLoaded();
      return reply.result.success('获取成功', {
        categories: listEventCategories(),
        events: listVisibleEvents().map(event => ({
          code: event.code,
          label: event.label,
          category: event.category || '其他'
        }))
      });
    }
  });

  registerSecureRoute(fastify, {
    name: 'noticeListConversations',
    alias: '消息会话列表',
    method: 'GET',
    url: '/messages/conversations',
    requireLogin: true,
    schema: {
      querystring: {
        type: 'object',
        properties: {
          pageNum: { type: 'integer', minimum: 1, default: 1 },
          pageSize: { type: 'integer', minimum: 1, maximum: 100, default: 20 },
          unreadOnly: { type: 'boolean', default: false },
          keyword: { type: 'string', maxLength: 100 },
          savedOnly: { type: 'boolean', default: false }
        }
      }
    },
    handler: async (request, reply) => {
      const userId = currentUserId(request);
      if (userId === null) return reply.result.unauth('当前凭证没有用户身份');
      const { pageNum = 1, pageSize = 20, unreadOnly = false, keyword = '', savedOnly = false } = request.query;
      const result = await noticeCenterDao.listConversations(userId, {
        pageNum,
        pageSize,
        unreadOnly,
        keyword,
        savedOnly
      });
      return reply.result.success('获取成功', { ...result, pageNum, pageSize });
    }
  });

  registerSecureRoute(fastify, {
    name: 'noticeSaveMessages',
    alias: '收藏消息',
    method: 'POST',
    url: '/messages/save',
    requireLogin: true,
    schema: {
      body: {
        type: 'object',
        required: ['ids'],
        properties: {
          ids: { type: 'array', minItems: 1, maxItems: 200, items: { type: 'integer', minimum: 1 } },
          saved: { type: 'boolean', default: true }
        }
      }
    },
    handler: async (request, reply) => {
      const userId = currentUserId(request);
      if (userId === null) return reply.result.unauth('当前凭证没有用户身份');
      const updated = await noticeCenterDao.saveMessages(userId, request.body.ids, request.body.saved !== false);
      return reply.result.success(request.body.saved === false ? '已取消收藏' : '已收藏', { updated });
    }
  });

  registerSecureRoute(fastify, {
    name: 'noticeDeleteMessages',
    alias: '删除站内消息',
    method: 'POST',
    url: '/messages/delete',
    requireLogin: true,
    schema: {
      body: {
        type: 'object',
        required: ['ids'],
        properties: {
          ids: { type: 'array', minItems: 1, maxItems: 200, items: { type: 'integer', minimum: 1 } }
        }
      }
    },
    handler: async (request, reply) => {
      const userId = currentUserId(request);
      if (userId === null) return reply.result.unauth('当前凭证没有用户身份');

      const updated = await noticeCenterDao.deleteMessages(userId, request.body.ids);
      return reply.result.success('已删除', { updated });
    }
  });

  registerSecureRoute(fastify, {
    name: 'noticeSnoozePopup',
    alias: '稍后再说（延后强弹）',
    method: 'POST',
    url: '/messages/popup-snooze',
    requireLogin: true,
    schema: {
      body: {
        type: 'object',
        required: ['id', 'minutes'],
        properties: {
          id: { type: 'integer', minimum: 1 },
          minutes: { type: 'integer', minimum: 1, maximum: 1440 }
        }
      }
    },
    handler: async (request, reply) => {
      const userId = currentUserId(request);
      if (userId === null) return reply.result.unauth('当前凭证没有用户身份');

      const { id, minutes } = request.body;
      const until = new Date(Date.now() + minutes * 60 * 1000);
      const updated = await noticeCenterDao.snoozePopupMessage(userId, id, until);
      if (updated === 0) return reply.result.fail('消息不存在或不是可延后的强弹消息');
      return reply.result.success('已延后', { updated, until: until.toISOString() });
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

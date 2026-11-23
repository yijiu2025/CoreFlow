/**
 * 个人渠道绑定接口
 *
 * GET    /notice/v1/user-channels            —— 我的绑定（target 只回掩码）
 * POST   /notice/v1/user-channels            —— 保存/更新绑定（仅 feishu / webhook）
 * DELETE /notice/v1/user-channels/:channel   —— 删除我的绑定
 * POST   /notice/v1/user-channels/:channel/test —— 给自己的绑定发测试消息
 *
 * 🔴 用户身份只取 request.state.user.userId，请求体/路径里的 userId 一律不认 ——
 * 否则"替别人改投递地址"就是一个参数的事。接口只要求登录。
 *
 * @author yijiu2025
 * @since 2026-11-23
 */
import { registerGroupMetadata, registerSecureRoute } from '../../guard.js';
import * as userChannelService from '../../../app/notice/services/user-channel.service.js';

/**
 * 取当前登录用户的数字主键
 *
 * @param {import('fastify').FastifyRequest} request 请求
 * @returns {number|null} 用户主键；客户端凭证（无用户上下文）为 null
 */
function currentUserId(request) {
  const userId = request.state?.user?.userId;
  return userId === null || userId === undefined ? null : Number(userId);
}

async function registerUserChannelRoutes(fastify) {
  registerGroupMetadata({
    name: 'noticeUserChannels',
    alias: '通知个人渠道绑定',
    description: '本人飞书/Webhook 机器人地址（加密存储、掩码回显）',
    prefix: '/v1',
    enabled: true,
    requireLogin: true
  });

  registerSecureRoute(fastify, {
    name: 'noticeListUserChannels',
    alias: '获取个人渠道绑定',
    method: 'GET',
    url: '/user-channels',
    requireLogin: true,
    handler: async (request, reply) => {
      const userId = currentUserId(request);
      if (userId === null) return reply.result.unauth('当前凭证没有用户身份');
      try {
        return reply.result.success('获取成功', await userChannelService.listBindings(userId));
      } catch (err) {
        return reply.result.fail(err.message || '获取失败');
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'noticeSaveUserChannel',
    alias: '保存个人渠道绑定',
    method: 'POST',
    url: '/user-channels',
    requireLogin: true,
    schema: {
      body: {
        type: 'object',
        required: ['channel', 'label', 'target'],
        properties: {
          channel: { type: 'string', minLength: 1, maxLength: 32 },
          label: { type: 'string', minLength: 1, maxLength: 64 },
          target: { type: 'string', minLength: 1, maxLength: 1000 }
        }
      }
    },
    handler: async (request, reply) => {
      const userId = currentUserId(request);
      if (userId === null) return reply.result.unauth('当前凭证没有用户身份');
      try {
        const row = await userChannelService.saveBinding(userId, request.body);
        return reply.result.success('已保存', row);
      } catch (err) {
        return reply.result.fail(err.message || '保存失败');
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'noticeToggleUserChannel',
    alias: '启用/停用个人渠道绑定',
    method: 'PUT',
    url: '/user-channels/:channel',
    requireLogin: true,
    schema: {
      params: {
        type: 'object',
        required: ['channel'],
        properties: { channel: { type: 'string', minLength: 1, maxLength: 32 } }
      },
      body: {
        type: 'object',
        required: ['enabled'],
        properties: { enabled: { type: 'boolean' } }
      }
    },
    handler: async (request, reply) => {
      const userId = currentUserId(request);
      if (userId === null) return reply.result.unauth('当前凭证没有用户身份');
      try {
        const row = await userChannelService.setEnabled(userId, request.params.channel, request.body?.enabled);
        return reply.result.success(request.body.enabled ? '已启用' : '已停用', row);
      } catch (err) {
        return reply.result.fail(err.message || '操作失败');
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'noticeDeleteUserChannel',
    alias: '删除个人渠道绑定',
    method: 'DELETE',
    url: '/user-channels/:channel',
    requireLogin: true,
    schema: {
      params: {
        type: 'object',
        required: ['channel'],
        properties: { channel: { type: 'string', minLength: 1, maxLength: 32 } }
      }
    },
    handler: async (request, reply) => {
      const userId = currentUserId(request);
      if (userId === null) return reply.result.unauth('当前凭证没有用户身份');
      try {
        const count = await userChannelService.deleteBinding(userId, request.params.channel);
        return reply.result.success('已删除', { count });
      } catch (err) {
        return reply.result.fail(err.message || '删除失败');
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'noticeTestUserChannel',
    alias: '测试个人渠道绑定',
    method: 'POST',
    url: '/user-channels/:channel/test',
    requireLogin: true,
    schema: {
      params: {
        type: 'object',
        required: ['channel'],
        properties: { channel: { type: 'string', minLength: 1, maxLength: 32 } }
      }
    },
    handler: async (request, reply) => {
      const userId = currentUserId(request);
      if (userId === null) return reply.result.unauth('当前凭证没有用户身份');
      try {
        await userChannelService.sendTestMessage(userId, request.params.channel);
        return reply.result.success('测试消息已发出');
      } catch (err) {
        return reply.result.fail(err.message || '测试消息发送失败');
      }
    }
  });
}

export default registerUserChannelRoutes;

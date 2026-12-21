/**
 * 藏宝阁分享链接管理（登录态）
 *
 *   POST   /api/vault/v1/items/:publicId/shares             创建只读分享链接（token 只返回一次）
 *   GET    /api/vault/v1/items/:publicId/shares             列出该条目的分享链接
 *   DELETE /api/vault/v1/items/:publicId/shares/:shareId    撤销分享链接
 *
 * 仅条目可写者（创作者本人 / 管理员）可管理；仅 `visibility='public'` 的条目可创建分享。
 * 匿名读取走独立系统 `/api/vault-share/v1/shares/:token`（见 src/api/vault-share/）。
 *
 * @author yijiu2025
 * @since 2026-12-21
 */
import { registerGroupMetadata, registerSecureRoute } from '../../guard.js';
import itemService from '../../../app/vault/services/item.service.js';
import shareService from '../../../app/vault/services/share.service.js';

const PUBLIC_ID_SCHEMA = { type: 'string', minLength: 6, maxLength: 32, pattern: '^[A-Za-z0-9_-]+$' };
const SHARE_ID_SCHEMA = { type: 'integer', minimum: 1 };

/**
 * 从会话取分享操作上下文
 * @param {import('fastify').FastifyRequest} request 请求
 * @returns {{viewerId: number, roles: string[], permissions: object}} 上下文
 */
function actorOf(request) {
  return {
    viewerId: itemService.requireUserId(request.state?.user),
    roles: request.state?.user?.roles || [],
    permissions: request.state?.user?.permissions || {}
  };
}

async function registerVaultShareRoutes(fastify) {
  registerGroupMetadata({
    name: 'vaultShares',
    alias: '藏宝阁分享链接',
    description: '为公开条目创建 / 查看 / 撤销匿名只读分享链接',
    prefix: '/v1',
    enabled: true,
    requireLogin: true,
    rateLimit: { max: 60, timeWindow: '1 minute' }
  });

  registerSecureRoute(fastify, {
    name: 'vaultCreateShare',
    alias: '创建分享链接',
    method: 'POST',
    url: '/items/:publicId/shares',
    requireLogin: true,
    schema: {
      params: { type: 'object', required: ['publicId'], properties: { publicId: PUBLIC_ID_SCHEMA } },
      body: {
        type: 'object',
        additionalProperties: false,
        properties: {
          expiresInDays: { type: 'integer', minimum: 0, maximum: 365 },
          label: { type: 'string', maxLength: 100 }
        }
      }
    },
    handler: async (request, reply) => {
      try {
        const result = await shareService.createShare({
          ...actorOf(request),
          publicId: request.params.publicId,
          input: request.body || {}
        });
        return reply.result.success('已创建分享链接', result);
      } catch (err) {
        return itemService.mapServiceError(reply, err, '创建分享链接失败');
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'vaultListShares',
    alias: '分享链接列表',
    method: 'GET',
    url: '/items/:publicId/shares',
    requireLogin: true,
    schema: { params: { type: 'object', required: ['publicId'], properties: { publicId: PUBLIC_ID_SCHEMA } } },
    handler: async (request, reply) => {
      try {
        const result = await shareService.listShares({
          ...actorOf(request),
          publicId: request.params.publicId
        });
        return reply.result.success('获取成功', result);
      } catch (err) {
        return itemService.mapServiceError(reply, err, '获取分享链接失败');
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'vaultRevokeShare',
    alias: '撤销分享链接',
    method: 'DELETE',
    url: '/items/:publicId/shares/:shareId',
    requireLogin: true,
    schema: {
      params: {
        type: 'object',
        required: ['publicId', 'shareId'],
        properties: { publicId: PUBLIC_ID_SCHEMA, shareId: SHARE_ID_SCHEMA }
      }
    },
    handler: async (request, reply) => {
      try {
        const result = await shareService.revokeShare({
          ...actorOf(request),
          publicId: request.params.publicId,
          shareId: request.params.shareId
        });
        return reply.result.success('已撤销', result);
      } catch (err) {
        return itemService.mapServiceError(reply, err, '撤销分享链接失败');
      }
    }
  });
}

export default registerVaultShareRoutes;

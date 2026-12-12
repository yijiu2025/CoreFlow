/**
 * 藏宝阁条目（元数据面）
 *
 *   POST   /api/vault/v1/items                     建元数据，返回 publicId
 *   GET    /api/vault/v1/items/:publicId           详情（含 files 列表）
 *   PATCH  /api/vault/v1/items/:publicId           改元数据（kind 不可改）
 *   POST   /api/vault/v1/items/:publicId/publish   置 public（跨用户可读，不落文件副本）
 *   DELETE /api/vault/v1/items/:publicId           软删 + 清盘
 *
 * 归属判据在 service 层（`loadOwned`）：路由只取 `request.state.user.userId` 与翻译错误。
 * 管理员（`vault_admin`）同样可写 —— 角色随 `roles` 一起传进 service，判据仍只有一份。
 * 读详情例外 —— 允许跨用户读 `visibility='public'` 的条目（`loadReadable`）。
 *
 * @author yijiu2025
 * @since 2026-12-10
 */
import { registerGroupMetadata, registerSecureRoute } from '../../guard.js';
import itemService from '../../../app/vault/services/item.service.js';

/** publicId 路径参数（12 位 base64url；放宽到 6~16 是为了兼容将来换生成策略） */
const PUBLIC_ID_SCHEMA = { type: 'string', minLength: 6, maxLength: 32, pattern: '^[A-Za-z0-9_-]+$' };

/** 元数据写入体的共同字段（PATCH 只带其中一部分，故不设 required） */
const META_BODY = {
  type: 'object',
  additionalProperties: false,
  properties: {
    kind: { type: 'string', maxLength: 24 },
    templateCode: { type: ['string', 'null'], maxLength: 64 },
    title: { type: 'string', maxLength: 200 },
    summary: { type: 'string', maxLength: 4000 },
    collectionId: { type: ['integer', 'null'], minimum: 1 },
    tags: { type: 'array', items: { type: 'string', maxLength: 40 }, maxItems: 30 },
    // 结构化字段：键数量设上限防爆库；内部契约（声明字段的类型/枚举/必填）在 item.service 按模板校验
    meta: { type: 'object', maxProperties: 200 },
    // Markdown 槽位：值必须字符串、有长度上限；键必须属于模板声明的 Markdown 槽位（service 层校验）
    slotContents: {
      type: 'object',
      maxProperties: 64,
      propertyNames: { type: 'string', minLength: 1, maxLength: 64 },
      additionalProperties: { type: 'string', maxLength: 204800 }
    },
    visibility: { type: 'string', enum: ['private', 'public'] },
    status: { type: 'string', enum: ['draft', 'ready', 'archived'] }
  }
};

async function registerItemRoutes(fastify) {
  registerGroupMetadata({
    name: 'vaultItems',
    alias: '藏宝阁条目',
    description: '资源元数据的建立、查询、修改、发布与删除',
    prefix: '/v1',
    enabled: true,
    requireLogin: true
  });

  registerSecureRoute(fastify, {
    name: 'vaultCreateItem',
    alias: '新建资源',
    method: 'POST',
    url: '/items',
    requireLogin: true,
    schema: { body: { ...META_BODY, required: ['kind', 'title'] } },
    handler: async (request, reply) => {
      try {
        const ownerId = itemService.requireUserId(request.state?.user);
        const item = await itemService.createItem({ ownerId, input: request.body || {} });
        return reply.result.success('已创建', { publicId: item.publicId, item });
      } catch (err) {
        return itemService.mapServiceError(reply, err, '新建资源失败');
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'vaultGetItem',
    alias: '资源详情',
    method: 'GET',
    url: '/items/:publicId',
    requireLogin: true,
    schema: { params: { type: 'object', required: ['publicId'], properties: { publicId: PUBLIC_ID_SCHEMA } } },
    handler: async (request, reply) => {
      try {
        const viewerId = Number(request.state?.user?.userId) || 0;
        const roles = request.state?.user?.roles || [];
        const detail = await itemService.getByPublicId({ viewerId, roles, publicId: request.params.publicId });
        return reply.result.success('获取成功', detail);
      } catch (err) {
        return itemService.mapServiceError(reply, err, '获取资源失败');
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'vaultUpdateItem',
    alias: '修改资源元数据',
    method: 'PATCH',
    url: '/items/:publicId',
    requireLogin: true,
    schema: {
      params: { type: 'object', required: ['publicId'], properties: { publicId: PUBLIC_ID_SCHEMA } },
      body: META_BODY
    },
    handler: async (request, reply) => {
      try {
        const ownerId = itemService.requireUserId(request.state?.user);
        const roles = request.state?.user?.roles || [];
        const item = await itemService.updateItem({
          ownerId,
          roles,
          publicId: request.params.publicId,
          input: request.body || {}
        });
        return reply.result.success('已更新', { item });
      } catch (err) {
        return itemService.mapServiceError(reply, err, '修改资源失败');
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'vaultPublishItem',
    alias: '发布资源',
    method: 'POST',
    url: '/items/:publicId/publish',
    requireLogin: true,
    schema: { params: { type: 'object', required: ['publicId'], properties: { publicId: PUBLIC_ID_SCHEMA } } },
    handler: async (request, reply) => {
      try {
        const ownerId = itemService.requireUserId(request.state?.user);
        const roles = request.state?.user?.roles || [];
        const result = await itemService.publish({ ownerId, roles, publicId: request.params.publicId });
        return reply.result.success('已发布', result);
      } catch (err) {
        return itemService.mapServiceError(reply, err, '发布资源失败');
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'vaultRemoveItem',
    alias: '删除资源',
    method: 'DELETE',
    url: '/items/:publicId',
    requireLogin: true,
    schema: { params: { type: 'object', required: ['publicId'], properties: { publicId: PUBLIC_ID_SCHEMA } } },
    handler: async (request, reply) => {
      try {
        const ownerId = itemService.requireUserId(request.state?.user);
        const roles = request.state?.user?.roles || [];
        const result = await itemService.remove({ ownerId, roles, publicId: request.params.publicId });
        return reply.result.success('已删除', result);
      } catch (err) {
        return itemService.mapServiceError(reply, err, '删除资源失败');
      }
    }
  });
}

export default registerItemRoutes;

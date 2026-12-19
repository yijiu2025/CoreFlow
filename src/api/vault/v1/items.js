/**
 * 藏宝阁条目（新 DB 契约：template_id + block_values）
 *
 *   POST   /api/vault/v1/items                     建条目（templateCode + blocks），返回 { item }
 *   GET    /api/vault/v1/items/:publicId           详情（含 files + blocks 列表）
 *   GET    /api/vault/v1/items/:publicId/ai-prompt 资源消费提示词（含 publicId / API 形态 / 积木说明）
 *   PATCH  /api/vault/v1/items/:publicId           改元数据 + 积木位局部更新
 *   POST   /api/vault/v1/items/:publicId/publish   置 public（跨用户可读，不落文件副本）
 *   DELETE /api/vault/v1/items/:publicId           软删 + 清盘
 *
 * 类别唯一来源 = templateCode（"模板即类别"）；积木数据走 blocks[]（other 按 field_schema 校验）。
 * 归属判据在 service 层（`loadOwned`）：路由只取会话与翻译错误。
 *
 * @author yijiu2025
 * @since 2026-12-13（新契约）
 */
import { registerGroupMetadata, registerSecureRoute } from '../../guard.js';
import itemService from '../../../app/vault/services/item.service.js';

/** publicId 路径参数（12 位 base64url；放宽到 6~16 是为了兼容将来换生成策略） */
const PUBLIC_ID_SCHEMA = { type: 'string', minLength: 6, maxLength: 32, pattern: '^[A-Za-z0-9_-]+$' };

/** 单个积木数据块：blockCode 定位模板积木位，other 按 field_schema 校验，files 只存引用 */
const BLOCK_INPUT = {
  type: 'object',
  additionalProperties: false,
  required: ['blockCode'],
  properties: {
    blockCode: { type: 'string', minLength: 1, maxLength: 64 },
    other: { type: 'object', maxProperties: 200 },
    files: {
      type: 'array',
      maxItems: 200,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['role'],
        properties: {
          slot: { type: 'string', maxLength: 64 },
          role: { type: 'string', minLength: 1, maxLength: 32 },
          index: { type: 'integer', minimum: 0 },
          name: { type: 'string', maxLength: 200 },
          mime: { type: 'string', maxLength: 100 },
          size: { type: 'integer', minimum: 0 },
          sha256: { type: 'string', pattern: '^[a-fA-F0-9]{64}$' }
          // url 由服务端生成，不接收客户端传值
        }
      }
    }
  }
};

/** 条目写入体的共同字段（PATCH 只带其中一部分，故不设 required） */
const ITEM_BODY = {
  type: 'object',
  additionalProperties: false,
  properties: {
    templateCode: { type: 'string', minLength: 1, maxLength: 64 },
    title: { type: 'string', maxLength: 200 },
    summary: { type: 'string', maxLength: 4000 },
    collectionId: { type: ['integer', 'null'], minimum: 1 },
    tags: { type: 'array', items: { type: 'string', maxLength: 40 }, maxItems: 30 },
    coverPosition: { type: 'string', maxLength: 32 },
    blocks: { type: 'array', maxItems: 200, items: BLOCK_INPUT },
    visibility: { type: 'string', enum: ['public', 'vip_only', 'admin_only'] }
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
    schema: { body: { ...ITEM_BODY, required: ['templateCode', 'title'] } },
    handler: async (request, reply) => {
      try {
        const ownerId = itemService.requireUserId(request.state?.user);
        const roles = request.state?.user?.roles || [];
        const permissions = request.state?.user?.permissions || {};
        const created = await itemService.createItem({ ownerId, roles, permissions, input: request.body || {} });
        return reply.result.success('已创建', created);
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
        const permissions = request.state?.user?.permissions || {};
        const detail = await itemService.getByPublicId({
          viewerId,
          roles,
          permissions,
          publicId: request.params.publicId
        });
        return reply.result.success('获取成功', detail);
      } catch (err) {
        return itemService.mapServiceError(reply, err, '获取资源失败');
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'vaultGetItemAiPrompt',
    alias: '获取资源 AI 提示词',
    method: 'GET',
    url: '/items/:publicId/ai-prompt',
    requireLogin: true,
    schema: { params: { type: 'object', required: ['publicId'], properties: { publicId: PUBLIC_ID_SCHEMA } } },
    handler: async (request, reply) => {
      try {
        const viewerId = Number(request.state?.user?.userId) || 0;
        const roles = request.state?.user?.roles || [];
        // 接口根：协议 + Host + /api/vault/v1（与 guide.js#resolveBaseUrl 同口径）
        const protocol = request.protocol || 'http';
        const host = request.headers?.host || 'localhost';
        const baseUrl = `${protocol}://${host}/api/vault/v1`;
        const result = await itemService.buildAiPrompt({
          baseUrl,
          viewerId,
          roles,
          publicId: request.params.publicId
        });
        return reply.result.success('获取成功', result);
      } catch (err) {
        return itemService.mapServiceError(reply, err, '获取 AI 提示词失败');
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
      body: ITEM_BODY
    },
    handler: async (request, reply) => {
      try {
        const ownerId = itemService.requireUserId(request.state?.user);
        const roles = request.state?.user?.roles || [];
        const permissions = request.state?.user?.permissions || {};
        const result = await itemService.updateItem({
          ownerId,
          roles,
          permissions,
          publicId: request.params.publicId,
          input: request.body || {}
        });
        return reply.result.success('已更新', result);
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
        const permissions = request.state?.user?.permissions || {};
        const result = await itemService.publish({ ownerId, roles, permissions, publicId: request.params.publicId });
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
        const permissions = request.state?.user?.permissions || {};
        const result = await itemService.remove({ ownerId, roles, permissions, publicId: request.params.publicId });
        return reply.result.success('已删除', result);
      } catch (err) {
        return itemService.mapServiceError(reply, err, '删除资源失败');
      }
    }
  });
}

export default registerItemRoutes;

/**
 * 藏宝阁集合树
 *
 *   GET    /api/vault/v1/collections          整棵树（含每节点当前会话可见的条目计数）
 *   POST   /api/vault/v1/collections          建节点（层级不限，同级不重名）
 *   PATCH  /api/vault/v1/collections/:id      改名 / 改说明 / 排序 / 挪动
 *   DELETE /api/vault/v1/collections/:id      删（有子节点或有条目时拒删，409）
 *
 * `depth` 由 service 按父节点推导，**不接受前端直传** —— 见
 * `services/collection.service.js` 文件头注释。
 *
 * @author yijiu2025
 * @since 2026-12-10
 */
import { registerGroupMetadata, registerSecureRoute } from '../../guard.js';
import collectionService from '../../../app/vault/services/collection.service.js';
import itemService from '../../../app/vault/services/item.service.js';
import { VAULT_PERMISSIONS } from '../../../app/vault/permission/index.js';

/** 集合 id 路径参数 */
const ID_SCHEMA = { type: 'integer', minimum: 1 };

/** 写接口的会话上下文（读接口不需要） */
function writerCtx(request) {
  return {
    roles: request.state?.user?.roles || [],
    permissions: request.state?.user?.permissions || {}
  };
}

async function registerCollectionRoutes(fastify) {
  registerGroupMetadata({
    name: 'vaultCollections',
    alias: '藏宝阁集合',
    description: '集合树的建立、改名、挪动与删除',
    prefix: '/v1',
    enabled: true,
    requireLogin: true
  });

  registerSecureRoute(fastify, {
    name: 'vaultListCollections',
    alias: '集合树',
    method: 'GET',
    url: '/collections',
    requireLogin: true,
    handler: async (request, reply) => {
      try {
        const ownerId = itemService.requireUserId(request.state?.user);
        const roles = request.state?.user?.roles || [];
        const tree = await collectionService.tree({ ownerId, roles });
        return reply.result.success('获取成功', { tree });
      } catch (err) {
        return itemService.mapServiceError(reply, err, '获取集合失败');
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'vaultCreateCollection',
    alias: '新建集合',
    method: 'POST',
    url: '/collections',
    requireLogin: true,
    requirePermission: VAULT_PERMISSIONS.COLLECTION.WRITE,
    schema: {
      body: {
        type: 'object',
        additionalProperties: false,
        required: ['name'],
        properties: {
          name: { type: 'string', maxLength: 100 },
          parentId: { type: ['integer', 'null'], minimum: 1 },
          description: { type: 'string', maxLength: 500 },
          cover: { type: 'string', maxLength: 400000 },
          coverPosition: { type: 'string', maxLength: 32 },
          docMd: { type: 'string', maxLength: 400000 },
          sortOrder: { type: 'integer' }
        }
      }
    },
    handler: async (request, reply) => {
      try {
        const ownerId = itemService.requireUserId(request.state?.user);
        const collection = await collectionService.create({
          ownerId,
          ...writerCtx(request),
          input: request.body || {}
        });
        return reply.result.success('已创建', { collection });
      } catch (err) {
        return itemService.mapServiceError(reply, err, '新建集合失败');
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'vaultUpdateCollection',
    alias: '修改集合',
    method: 'PATCH',
    url: '/collections/:id',
    requireLogin: true,
    requirePermission: VAULT_PERMISSIONS.COLLECTION.WRITE,
    schema: {
      params: { type: 'object', required: ['id'], properties: { id: ID_SCHEMA } },
      body: {
        type: 'object',
        additionalProperties: false,
        properties: {
          name: { type: 'string', maxLength: 100 },
          parentId: { type: ['integer', 'null'], minimum: 1 },
          description: { type: 'string', maxLength: 500 },
          cover: { type: 'string', maxLength: 400000 },
          coverPosition: { type: 'string', maxLength: 32 },
          docMd: { type: 'string', maxLength: 400000 },
          sortOrder: { type: 'integer' }
        }
      }
    },
    handler: async (request, reply) => {
      try {
        const ownerId = itemService.requireUserId(request.state?.user);
        const collection = await collectionService.update({
          ownerId,
          ...writerCtx(request),
          id: request.params.id,
          input: request.body || {}
        });
        return reply.result.success('已更新', { collection });
      } catch (err) {
        return itemService.mapServiceError(reply, err, '修改集合失败');
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'vaultRemoveCollection',
    alias: '删除集合',
    method: 'DELETE',
    url: '/collections/:id',
    requireLogin: true,
    requirePermission: VAULT_PERMISSIONS.COLLECTION.WRITE,
    schema: { params: { type: 'object', required: ['id'], properties: { id: ID_SCHEMA } } },
    handler: async (request, reply) => {
      try {
        const ownerId = itemService.requireUserId(request.state?.user);
        const result = await collectionService.remove({ ownerId, ...writerCtx(request), id: request.params.id });
        return reply.result.success('已删除', result);
      } catch (err) {
        return itemService.mapServiceError(reply, err, '删除集合失败');
      }
    }
  });
}

export default registerCollectionRoutes;

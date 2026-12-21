/**
 * 藏宝阁集合树
 *
 *   GET    /api/vault/v1/collections                  整棵树（含每节点当前会话可见的条目计数）
 *   POST   /api/vault/v1/collections                  建节点（层级不限，同级不重名）
 *   PATCH  /api/vault/v1/collections/:id              改名 / 改说明 / 封面(URL/HTML) / 排序 / 挪动
 *   DELETE /api/vault/v1/collections/:id              删（有子节点或有条目时拒删，409）
 *   POST   /api/vault/v1/collections/:id/cover        multipart 上传封面图片（≤2MB，覆盖旧文件）
 *   GET    /api/vault/v1/collections/:id/cover        流式下发上传的封面图片（coverType=image 才有）
 *
 * 写接口需 `vault:collection:write`（管理员/集合管理）或 `vault:item:write`（创作者）；
 * 创作者只能改/删自己创建的节点，归属与权限码复核在 collectionService 内完成。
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

/** 集合写路由权限：集合写码（管理员/授权）或创作者写码（仅能写自己创建的节点） */
const WRITE_PERMISSION = {
  any: [VAULT_PERMISSIONS.COLLECTION.WRITE, VAULT_PERMISSIONS.ITEM.WRITE]
};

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
        // permissions 一并透传：tree 节点要按会话算 owned（按行显隐编辑/删除/拖拽）
        const tree = await collectionService.tree({
          ownerId,
          roles: request.state?.user?.roles || [],
          permissions: request.state?.user?.permissions || {}
        });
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
    requirePermission: WRITE_PERMISSION,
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
          /** 显式封面类型（'' = 未设置 | image | url | html），与 cover 成对落库 */
          coverType: { type: 'string', maxLength: 16, enum: ['', 'image', 'url', 'html'] },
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
    requirePermission: WRITE_PERMISSION,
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
          /** 显式封面类型（'' = 未设置 | image | url | html），与 cover 成对落库 */
          coverType: { type: 'string', maxLength: 16, enum: ['', 'image', 'url', 'html'] },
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
    requirePermission: WRITE_PERMISSION,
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

  registerSecureRoute(fastify, {
    name: 'vaultUploadCollectionCover',
    alias: '上传集合封面图片',
    method: 'POST',
    url: '/collections/:id/cover',
    requireLogin: true,
    requirePermission: WRITE_PERMISSION,
    schema: {
      params: { type: 'object', required: ['id'], properties: { id: ID_SCHEMA } },
      querystring: {
        type: 'object',
        properties: {
          /** 封面显示位置（CSS object-position；可选，空 = 居中） */
          position: { type: 'string', maxLength: 32 }
        }
      }
    },
    handler: async (request, reply) => {
      try {
        const ownerId = itemService.requireUserId(request.state?.user);
        // 先判写权限再收文件体：无权时不该白白吃掉 multipart 带宽（service 里会复核 created_by）
        await collectionService.assertCanUploadCover({
          ownerId,
          ...writerCtx(request),
          id: request.params.id
        });
        const file = await request.file();
        if (!file) return reply.result.fail('没有收到文件（multipart 字段名应为 file）');
        const buffer = await file.toBuffer();
        const collection = await collectionService.updateCoverFile({
          ownerId,
          ...writerCtx(request),
          id: request.params.id,
          buffer,
          clientMime: file.mimetype,
          coverPosition: request.query?.position
        });
        return reply.result.success('封面上传成功', { collection });
      } catch (err) {
        if (err?.code === 'FST_REQ_FILE_TOO_LARGE' || err?.code === 'FST_FILES_LIMIT') {
          return reply.result.fail('文件超过上传上限或一次传了多个文件', null, 413);
        }
        return itemService.mapServiceError(reply, err, '上传集合封面失败');
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'vaultDownloadCollectionCover',
    alias: '获取集合封面图片',
    method: 'GET',
    url: '/collections/:id/cover',
    requireLogin: true,
    schema: {
      params: { type: 'object', required: ['id'], properties: { id: ID_SCHEMA } },
      /**
       * 版本戳（tree 下发的 `?v=<updatedAt>`）：只声明以免 AJV 严格模式拒绝未知参数，
       * 后端不解释它 —— 换封面后行更新时间变化，URL 自变逼浏览器重取。
       */
      querystring: { type: 'object', properties: { v: { type: 'string' } } }
    },
    handler: async (request, reply) => {
      try {
        const stream = await collectionService.coverFileStream(request.params.id);
        if (!stream) return reply.result.fail('该集合没有上传的封面图片', null, 404);
        reply.header('X-Content-Type-Options', 'nosniff');
        reply.header('Cache-Control', 'private, max-age=60');
        return reply.type(stream.mime).send(stream.stream);
      } catch (err) {
        return itemService.mapServiceError(reply, err, '获取集合封面失败');
      }
    }
  });
}

export default registerCollectionRoutes;

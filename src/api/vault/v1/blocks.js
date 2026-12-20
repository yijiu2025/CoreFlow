/**
 * 藏宝阁积木接口
 *
 *   GET    /api/vault/v1/blocks               积木列表（只读 vault_blocks 表）
 *   GET    /api/vault/v1/blocks/:code         积木详情
 *   POST   /api/vault/v1/blocks               新建自定义积木（需 vault:template:write 或 vault:item:write）
 *   POST   /api/vault/v1/blocks/:code/install 恢复软删的内置积木（兼容旧 API，同上；内置积木仅管理员/模板写码可管）
 *   PATCH  /api/vault/v1/blocks/:code         更新积木（同上；创作者仅能改自己创建的自定义积木）
 *   DELETE /api/vault/v1/blocks/:code         软删积木（同上；创作者仅能删自己创建的自定义积木）
 *
 * 🔴 2026-12-13 DB 驱动：内置积木启动时由 app/vault/config.js#init 同步入库，
 *    不再有"未安装内置积木"概念；UI/renderer 归前端注册表，不在 DB/API 落库。
 *
 * 权限判据：路由层 `requirePermission` 先过一道，归属与权限码复核在 `blockService` 内部。
 *
 * @author yijiu2025
 * @since 2026-12-11
 */
import { registerGroupMetadata, registerSecureRoute } from '../../guard.js';
import blockService from '../../../app/vault/services/block.service.js';
import itemService from '../../../app/vault/services/item.service.js';
import { VAULT_PERMISSIONS } from '../../../app/vault/permission/index.js';

/** 积木写路由权限：模板写码（管理员/授权）或创作者写码（仅能写自己创建的自定义积木） */
const WRITE_PERMISSION = {
  any: [VAULT_PERMISSIONS.TEMPLATE.WRITE, VAULT_PERMISSIONS.ITEM.WRITE]
};

/** 写接口透传给 service 的权限上下文 */
function writerCtx(request) {
  return {
    roles: request.state?.user?.roles || [],
    permissions: request.state?.user?.permissions || {}
  };
}

const CODE_PARAM_SCHEMA = {
  type: 'object',
  required: ['code'],
  properties: {
    code: { type: 'string', minLength: 2, maxLength: 64, pattern: '^[a-z0-9][a-z0-9_-]*$' }
  }
};

/**
 * 积木写入体 schema（2026-12-13 新数据契约）
 * 🔴 积木定义全部入 DB；UI/renderer/display/codeHtml 属于前端注册表，不再通过 API 落库。
 */
const BLOCK_BODY_PROPS = {
  code: { type: 'string', minLength: 2, maxLength: 64, pattern: '^[a-z0-9][a-z0-9_-]*$' },
  name: { type: 'string', minLength: 1, maxLength: 80 },
  description: { type: 'string', maxLength: 500 },
  groupId: { type: 'string', minLength: 1, maxLength: 32 },
  fieldSchema: { type: 'array', items: { type: 'object' } },
  fileSlots: { type: 'array', items: { type: 'object' } },
  specPrompt: { type: 'string', maxLength: 16000 },
  sampleValues: { type: ['object', 'null'] },
  version: { type: 'integer', minimum: 1 },
  protocol: { type: 'integer', minimum: 1 },
  enabled: { type: 'boolean' },
  sortOrder: { type: 'integer' }
};

async function registerBlockRoutes(fastify) {
  registerGroupMetadata({
    name: 'vaultBlocks',
    alias: '藏宝阁积木库',
    description: '可独立安装、编辑的内容组件注册表（格式 / 控件 / 渲染器 / 排版 / 代码片段）',
    prefix: '/v1',
    enabled: true,
    requireLogin: true
  });

  registerSecureRoute(fastify, {
    name: 'vaultListBlocks',
    alias: '获取积木列表',
    method: 'GET',
    url: '/blocks',
    requireLogin: true,
    schema: {
      querystring: {
        type: 'object',
        properties: {
          includeDisabled: { type: 'string' }
        }
      }
    },
    handler: async (request, reply) => {
      try {
        const includeDisabled = request.query?.includeDisabled === '1' || request.query?.includeDisabled === 'true';
        const blocks = await blockService.listBlocks({ includeDisabled, viewer: request.state?.user || {} });
        return reply.result.success('获取成功', {
          blocks,
          canManage: blockService.canManageBlocks(request.state?.user || {})
        });
      } catch (err) {
        return itemService.mapServiceError(reply, err, '获取积木列表失败');
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'vaultGetBlock',
    alias: '获取积木详情',
    method: 'GET',
    url: '/blocks/:code',
    requireLogin: true,
    schema: { params: CODE_PARAM_SCHEMA },
    handler: async (request, reply) => {
      try {
        const block = await blockService.getBlock(request.params.code);
        return reply.result.success('获取成功', { block });
      } catch (err) {
        return itemService.mapServiceError(reply, err, '获取积木失败');
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'vaultCreateBlock',
    alias: '新建积木',
    method: 'POST',
    url: '/blocks',
    requireLogin: true,
    requirePermission: WRITE_PERMISSION,
    schema: {
      body: {
        type: 'object',
        additionalProperties: false,
        required: ['code', 'name'],
        properties: BLOCK_BODY_PROPS
      }
    },
    handler: async (request, reply) => {
      try {
        const actorId = itemService.requireUserId(request.state?.user);
        const block = await blockService.createBlock({ actorId, ...writerCtx(request), input: request.body || {} });
        return reply.result.success('积木已创建', { block });
      } catch (err) {
        return itemService.mapServiceError(reply, err, '新建积木失败');
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'vaultInstallBlock',
    alias: '安装内置积木',
    method: 'POST',
    url: '/blocks/:code/install',
    requireLogin: true,
    requirePermission: WRITE_PERMISSION,
    schema: { params: CODE_PARAM_SCHEMA },
    handler: async (request, reply) => {
      try {
        const actorId = itemService.requireUserId(request.state?.user);
        const block = await blockService.installBuiltin({ actorId, ...writerCtx(request), code: request.params.code });
        return reply.result.success('积木已安装', { block });
      } catch (err) {
        return itemService.mapServiceError(reply, err, '安装积木失败');
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'vaultUpdateBlock',
    alias: '更新积木',
    method: 'PATCH',
    url: '/blocks/:code',
    requireLogin: true,
    requirePermission: WRITE_PERMISSION,
    schema: {
      params: CODE_PARAM_SCHEMA,
      body: {
        type: 'object',
        additionalProperties: false,
        properties: BLOCK_BODY_PROPS
      }
    },
    handler: async (request, reply) => {
      try {
        const actorId = itemService.requireUserId(request.state?.user);
        const block = await blockService.updateBlock({
          actorId,
          ...writerCtx(request),
          code: request.params.code,
          input: request.body || {}
        });
        return reply.result.success('积木已更新', { block });
      } catch (err) {
        return itemService.mapServiceError(reply, err, '更新积木失败');
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'vaultDeleteBlock',
    alias: '删除或还原积木',
    method: 'DELETE',
    url: '/blocks/:code',
    requireLogin: true,
    requirePermission: WRITE_PERMISSION,
    schema: { params: CODE_PARAM_SCHEMA },
    handler: async (request, reply) => {
      try {
        const actorId = itemService.requireUserId(request.state?.user);
        const result = await blockService.deleteBlock({ actorId, ...writerCtx(request), code: request.params.code });
        return reply.result.success('积木已删除', result);
      } catch (err) {
        return itemService.mapServiceError(reply, err, '删除积木失败');
      }
    }
  });
}

export default registerBlockRoutes;

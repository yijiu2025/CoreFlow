/**
 * 藏宝阁积木接口
 *
 *   GET    /api/vault/v1/blocks               积木列表（只读 vault_blocks 表）
 *   GET    /api/vault/v1/blocks/:code         积木详情
 *   POST   /api/vault/v1/blocks               新建自定义积木（需 vault_admin）
 *   POST   /api/vault/v1/blocks/:code/install 恢复软删的内置积木（兼容旧 API，需 vault_admin）
 *   PATCH  /api/vault/v1/blocks/:code         更新积木（需 vault_admin）
 *   DELETE /api/vault/v1/blocks/:code         软删积木（需 vault_admin）
 *
 * 🔴 2026-12-13 DB 驱动：内置积木启动时由 app/vault/config.js#init 同步入库，
 *    不再有"未安装内置积木"概念；UI/renderer 归前端注册表，不在 DB/API 落库。
 *
 * 权限判据在 blockService 内部（vault_admin）；路由只做参数校验、取会话与错误翻译。
 *
 * @author yijiu2025
 * @since 2026-12-11
 */
import { registerGroupMetadata, registerSecureRoute } from '../../guard.js';
import blockService from '../../../app/vault/services/block.service.js';
import itemService from '../../../app/vault/services/item.service.js';
import { VAULT_PERMISSIONS } from '../../../app/vault/permission/index.js';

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
        const roles = request.state?.user?.roles || [];
        const includeDisabled = request.query?.includeDisabled === '1' || request.query?.includeDisabled === 'true';
        const blocks = await blockService.listBlocks({ includeDisabled });
        return reply.result.success('获取成功', {
          blocks,
          canManage: blockService.canManageBlocks(roles)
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
    requirePermission: VAULT_PERMISSIONS.TEMPLATE.WRITE,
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
        const roles = request.state?.user?.roles || [];
        const block = await blockService.createBlock({ actorId, roles, input: request.body || {} });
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
    requirePermission: VAULT_PERMISSIONS.TEMPLATE.WRITE,
    schema: { params: CODE_PARAM_SCHEMA },
    handler: async (request, reply) => {
      try {
        const actorId = itemService.requireUserId(request.state?.user);
        const roles = request.state?.user?.roles || [];
        const block = await blockService.installBuiltin({ actorId, roles, code: request.params.code });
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
    requirePermission: VAULT_PERMISSIONS.TEMPLATE.WRITE,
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
        const roles = request.state?.user?.roles || [];
        const block = await blockService.updateBlock({
          actorId,
          roles,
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
    requirePermission: VAULT_PERMISSIONS.TEMPLATE.WRITE,
    schema: { params: CODE_PARAM_SCHEMA },
    handler: async (request, reply) => {
      try {
        const actorId = itemService.requireUserId(request.state?.user);
        const roles = request.state?.user?.roles || [];
        const result = await blockService.deleteBlock({ actorId, roles, code: request.params.code });
        return reply.result.success('积木已删除', result);
      } catch (err) {
        return itemService.mapServiceError(reply, err, '删除积木失败');
      }
    }
  });
}

export default registerBlockRoutes;

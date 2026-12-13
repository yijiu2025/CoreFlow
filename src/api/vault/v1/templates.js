/**
 * 藏宝阁内容模板接口
 *
 *   GET    /api/vault/v1/templates          模板列表（所有登录用户可读；带 ?includeDisabled=1 看停用项）
 *   GET    /api/vault/v1/templates/:code    单模板详情
 *   POST   /api/vault/v1/templates          新建模板（需 vault_admin）
 *   POST   /api/vault/v1/templates/import   导入单个 .template.json 模板文件（需 vault_admin）
 *   PATCH  /api/vault/v1/templates/:code    更新 / 启停 / 覆写模板（需 vault_admin）
 *   DELETE /api/vault/v1/templates/:code    删除自定义模板或还原内置覆写（需 vault_admin）
 *
 * 权限判据完全在 `templateService` 内部（`vault_admin`），路由只做参数校验、提取会话与错误翻译。
 *
 * @author yijiu2025
 * @since 2026-12-11
 */
import { registerGroupMetadata, registerSecureRoute } from '../../guard.js';
import templateService from '../../../app/vault/services/template.service.js';
import itemService from '../../../app/vault/services/item.service.js';
import { VAULT_PERMISSIONS } from '../../../app/vault/permission/index.js';

const CODE_PARAM_SCHEMA = {
  type: 'object',
  required: ['code'],
  properties: {
    code: { type: 'string', minLength: 2, maxLength: 64, pattern: '^[a-z0-9][a-z0-9_-]*$' }
  }
};

const TEMPLATE_BODY_PROPS = {
  code: { type: 'string', minLength: 2, maxLength: 64 },
  category: { type: 'string', minLength: 1, maxLength: 64 },
  name: { type: 'string', maxLength: 80 },
  description: { type: 'string', maxLength: 500 },
  tags: { type: 'array', items: { type: 'string', maxLength: 40 }, maxItems: 20 },
  version: { type: 'string', maxLength: 32 },
  visibility: { type: 'string', enum: ['private', 'unlisted', 'public'] },
  aiPrompt: { type: 'string', maxLength: 16000 },
  // 绑定的积木位：[{blockCode, sortOrder, enabled, config}]（写库映射到 vault_template_blocks）
  blocks: { type: 'array' },
  enabled: { type: 'boolean' },
  sortOrder: { type: 'integer' }
};

async function registerTemplateRoutes(fastify) {
  registerGroupMetadata({
    name: 'vaultTemplates',
    alias: '藏宝阁内容模板',
    description: '声明式内容模板的查询、导入、编排与启停管理',
    prefix: '/v1',
    enabled: true,
    requireLogin: true
  });

  registerSecureRoute(fastify, {
    name: 'vaultListTemplates',
    alias: '获取模板列表',
    method: 'GET',
    url: '/templates',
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
        const templates = await templateService.listTemplates({ includeDisabled });
        return reply.result.success('获取成功', {
          templates,
          canManage: templateService.canManageTemplates(roles)
        });
      } catch (err) {
        return itemService.mapServiceError(reply, err, '获取模板列表失败');
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'vaultGetTemplate',
    alias: '获取模板详情',
    method: 'GET',
    url: '/templates/:code',
    requireLogin: true,
    schema: { params: CODE_PARAM_SCHEMA },
    handler: async (request, reply) => {
      try {
        const template = await templateService.getTemplate(request.params.code);
        return reply.result.success('获取成功', { template });
      } catch (err) {
        return itemService.mapServiceError(reply, err, '获取模板失败');
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'vaultCreateTemplate',
    alias: '新建模板',
    method: 'POST',
    url: '/templates',
    requireLogin: true,
    requirePermission: VAULT_PERMISSIONS.TEMPLATE.WRITE,
    schema: {
      body: {
        type: 'object',
        additionalProperties: false,
        required: ['code', 'category', 'name'],
        properties: TEMPLATE_BODY_PROPS
      }
    },
    handler: async (request, reply) => {
      try {
        const actorId = itemService.requireUserId(request.state?.user);
        const roles = request.state?.user?.roles || [];
        const template = await templateService.createTemplate({ actorId, roles, input: request.body || {} });
        return reply.result.success('模板已创建', { template });
      } catch (err) {
        return itemService.mapServiceError(reply, err, '新建模板失败');
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'vaultImportTemplate',
    alias: '导入单文件模板',
    method: 'POST',
    url: '/templates/import',
    requireLogin: true,
    requirePermission: VAULT_PERMISSIONS.TEMPLATE.WRITE,
    schema: {
      body: {
        type: 'object',
        required: ['template'],
        properties: {
          template: { type: 'object' },
          allowOverwrite: { type: 'boolean' }
        }
      }
    },
    handler: async (request, reply) => {
      try {
        const actorId = itemService.requireUserId(request.state?.user);
        const roles = request.state?.user?.roles || [];
        const body = request.body || {};
        const result = await templateService.importTemplateSpec({
          actorId,
          roles,
          input: body.template,
          allowOverwrite: Boolean(body.allowOverwrite)
        });
        return reply.result.success(result.action === 'updated' ? '模板已覆写更新' : '模板已导入', result);
      } catch (err) {
        return itemService.mapServiceError(reply, err, '导入模板失败');
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'vaultUpdateTemplate',
    alias: '更新模板',
    method: 'PATCH',
    url: '/templates/:code',
    requireLogin: true,
    requirePermission: VAULT_PERMISSIONS.TEMPLATE.WRITE,
    schema: {
      params: CODE_PARAM_SCHEMA,
      body: {
        type: 'object',
        additionalProperties: false,
        properties: TEMPLATE_BODY_PROPS
      }
    },
    handler: async (request, reply) => {
      try {
        const actorId = itemService.requireUserId(request.state?.user);
        const roles = request.state?.user?.roles || [];
        const template = await templateService.updateTemplate({
          actorId,
          roles,
          code: request.params.code,
          input: request.body || {}
        });
        return reply.result.success('模板已更新', { template });
      } catch (err) {
        return itemService.mapServiceError(reply, err, '更新模板失败');
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'vaultDeleteTemplate',
    alias: '删除或还原模板',
    method: 'DELETE',
    url: '/templates/:code',
    requireLogin: true,
    requirePermission: VAULT_PERMISSIONS.TEMPLATE.WRITE,
    schema: { params: CODE_PARAM_SCHEMA },
    handler: async (request, reply) => {
      try {
        const actorId = itemService.requireUserId(request.state?.user);
        const roles = request.state?.user?.roles || [];
        const result = await templateService.deleteTemplate({ actorId, roles, code: request.params.code });
        return reply.result.success(result.action === 'reverted' ? '已还原为内置模板' : '模板已删除', result);
      } catch (err) {
        return itemService.mapServiceError(reply, err, '删除模板失败');
      }
    }
  });
}

export default registerTemplateRoutes;

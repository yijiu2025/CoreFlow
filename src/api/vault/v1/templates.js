/**
 * 藏宝阁内容模板接口
 *
 *   GET    /api/vault/v1/templates          模板列表（所有登录用户可读；带 ?includeDisabled=1 看停用项）
 *   GET    /api/vault/v1/templates/:code    单模板详情
 *   POST   /api/vault/v1/templates          新建模板（需 vault:template:write 或 vault:item:write）
 *   POST   /api/vault/v1/templates/import   导入单个 .template.json 模板文件（同上）
 *   PATCH  /api/vault/v1/templates/:code    更新 / 启停模板（同上；创作者仅能改自己创建的模板）
 *   DELETE /api/vault/v1/templates/:code    删除自定义模板（同上；创作者仅能删自己创建的模板）
 *
 * 权限判据：路由层 `requirePermission` 先过一道，归属与权限码复核在 `templateService` 内部
 * （管理员 / 持 vault:template:write / 创作者 vault:item:write 且模板 createdBy 为本人）。
 *
 * @author yijiu2025
 * @since 2026-12-11
 */
import { registerGroupMetadata, registerSecureRoute } from '../../guard.js';
import templateService from '../../../app/vault/services/template.service.js';
import itemService from '../../../app/vault/services/item.service.js';
import { VAULT_PERMISSIONS } from '../../../app/vault/permission/index.js';

/** 模板写路由权限：模板写码（管理员/授权）或创作者写码（仅能写自己创建的模板） */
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

const TEMPLATE_BODY_PROPS = {
  code: { type: 'string', minLength: 2, maxLength: 64 },
  category: { type: 'string', minLength: 1, maxLength: 64 },
  name: { type: 'string', maxLength: 80 },
  description: { type: 'string', maxLength: 500 },
  tags: { type: 'array', items: { type: 'string', maxLength: 40 }, maxItems: 20 },
  version: { type: 'string', maxLength: 32 },
  visibility: { type: 'string', enum: ['public', 'vip_only', 'admin_only'] },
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
          includeDisabled: { type: 'string' },
          // 客户端上次拿到的版本指纹：一致则只回 unchanged，不回模板数组（增量更新）
          rev: { type: 'string', maxLength: 64 },
          // 分页：数量多时按需取，避免一次下发整包
          page: { type: 'integer', minimum: 1, default: 1 },
          pageSize: { type: 'integer', minimum: 1, maximum: 200, default: 20 },
          // 搜索词下推：与分页配合，保证「搜索结果」的分页总数准确
          keyword: { type: 'string', maxLength: 200 }
        }
      }
    },
    handler: async (request, reply) => {
      try {
        const includeDisabled = request.query?.includeDisabled === '1' || request.query?.includeDisabled === 'true';
        const rev = typeof request.query?.rev === 'string' ? request.query.rev : undefined;
        const page = Number.isInteger(request.query?.page) && request.query.page >= 1 ? request.query.page : 1;
        const pageSize =
          Number.isInteger(request.query?.pageSize) && request.query.pageSize >= 1
            ? Math.min(request.query.pageSize, 200)
            : 20;
        const keyword = typeof request.query?.keyword === 'string' ? request.query.keyword : '';
        const result = await templateService.listTemplatesWithRevision({
          includeDisabled,
          rev,
          keyword,
          viewer: request.state?.user || {}
        });
        /*
         * [!] 分页与增量的兼容：rev 代表「整包模板的指纹」，只有请求第 1 页时才有意义——
         *     客户端用第 1 页的响应建立缓存；翻到第 2/3 页时若仍带 rev，服务端不能回
         *     unchanged（否则那一页永远拿不到数据）。所以只有 page === 1 才判 unchanged，
         *     其余页强制走全量构造 + 切片。
         */
        const canUseRev = page === 1;
        const unchanged = canUseRev && result.unchanged;
        const total = result.templates.length;
        const start = (page - 1) * pageSize;
        const paged = unchanged ? [] : result.templates.slice(start, start + pageSize);
        return reply.result.success('获取成功', {
          rev: result.rev,
          unchanged,
          templates: paged,
          canManage: templateService.canManageTemplates(request.state?.user || {}),
          pagination: { total, page, pageSize, totalPages: Math.ceil(total / pageSize) }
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
    requirePermission: WRITE_PERMISSION,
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
        const template = await templateService.createTemplate({
          actorId,
          ...writerCtx(request),
          input: request.body || {}
        });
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
    requirePermission: WRITE_PERMISSION,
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
        const body = request.body || {};
        const result = await templateService.importTemplateSpec({
          actorId,
          ...writerCtx(request),
          input: body.template,
          allowOverwrite: Boolean(body.allowOverwrite)
        });
        return reply.result.success(result.action === 'updated' ? '模板已覆盖更新' : '模板已导入', result);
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
    requirePermission: WRITE_PERMISSION,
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
        const template = await templateService.updateTemplate({
          actorId,
          ...writerCtx(request),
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
    alias: '删除模板',
    method: 'DELETE',
    url: '/templates/:code',
    requireLogin: true,
    requirePermission: WRITE_PERMISSION,
    schema: { params: CODE_PARAM_SCHEMA },
    handler: async (request, reply) => {
      try {
        const actorId = itemService.requireUserId(request.state?.user);
        const result = await templateService.deleteTemplate({
          actorId,
          ...writerCtx(request),
          code: request.params.code
        });
        return reply.result.success('模板已删除', result);
      } catch (err) {
        return itemService.mapServiceError(reply, err, '删除模板失败');
      }
    }
  });
}

export default registerTemplateRoutes;

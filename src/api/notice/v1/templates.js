/**
 * 通知模板管理接口
 *
 * GET    /notice/v1/templates      —— 模板列表（可按渠道过滤）
 * POST   /notice/v1/templates      —— 新建
 * PUT    /notice/v1/templates/:id  —— 编辑
 * DELETE /notice/v1/templates/:id  —— 删除
 *
 * 写操作要求 `notice:template:write`；读要求 `notice:template:read`。
 * 变量校验在 service 里做（正文 `{{name}}` 必须出现在 variables 声明里），
 * 返回 400 时消息会直接列出未声明的变量名。
 *
 * @author yijiu2025
 * @since 2026-11-22
 */
import { registerGroupMetadata, registerSecureRoute } from '../../guard.js';
import { NOTICE_PERMISSIONS } from '../../../app/notice/permission/index.js';
import * as templateService from '../../../app/notice/services/template.service.js';
import { toPublicUserIds } from '../../../app/notice/dao/user-identity.dao.js';

/** 写入字段 schema（变量校验在 service，schema 只管类型与上限） */
const templateBodySchema = {
  type: 'object',
  properties: {
    // 模板是纯内容：无 code / 无 channel。事件→渠道→模板的映射在订阅路由表
    name: { type: 'string', minLength: 1, maxLength: 64 },
    subject: { type: ['string', 'null'], maxLength: 200 },
    body: { type: 'string', minLength: 1 },
    format: { type: 'string', enum: ['text', 'markdown', 'html'] },
    variableDefs: {
      type: ['array', 'null'],
      maxItems: 50,
      items: {
        type: 'object',
        required: ['key'],
        properties: {
          key: { type: 'string', minLength: 1, maxLength: 64 },
          label: { type: 'string', maxLength: 64 },
          description: { type: 'string', maxLength: 200 },
          defaultValue: { type: 'string', maxLength: 200 },
          required: { type: 'boolean' },
          example: { type: 'string', maxLength: 200 }
        }
      }
    },
    variables: {
      type: ['array', 'null'],
      maxItems: 50,
      items: { type: 'string', minLength: 1, maxLength: 64 }
    },
    language: { type: 'string', minLength: 1, maxLength: 16 },
    enabled: { type: 'boolean' }
  }
};

/** 当前操作人（审批留痕用；客户端凭证没有用户上下文时为 null） */
function operatorId(request) {
  const value = request.state?.user?.userId;
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

/** 只用会话内全局角色判断模板审批自审豁免。 */
function isSuperadmin(request) {
  return Array.isArray(request.state?.user?.roles) && request.state.user.roles.includes('superadmin');
}

async function registerTemplateRoutes(fastify) {
  registerGroupMetadata({
    name: 'noticeTemplates',
    alias: '通知模板',
    description: '通知内容模板（纯内容；事件/渠道映射见订阅路由表）',
    prefix: '/v1',
    enabled: true,
    requireLogin: true
  });

  registerSecureRoute(fastify, {
    name: 'noticeListTemplates',
    alias: '模板列表',
    method: 'GET',
    url: '/templates',
    requireLogin: true,
    requirePermission: {
      any: [NOTICE_PERMISSIONS.TEMPLATE.READ, NOTICE_PERMISSIONS.TEMPLATE.WRITE, NOTICE_PERMISSIONS.SEND.EXECUTE]
    },
    schema: {
      querystring: {
        type: 'object',
        properties: {
          language: { type: 'string', maxLength: 16 },
          status: { type: 'string', enum: ['draft', 'pending', 'published', 'rejected'] },
          keyword: { type: 'string', maxLength: 64 }
        }
      }
    },
    handler: async (request, reply) => {
      const rows = await templateService.list({
        language: request.query.language,
        status: request.query.status,
        keyword: request.query.keyword
      });
      return ok(reply, '获取成功', { rows });
    }
  });

  registerSecureRoute(fastify, {
    name: 'noticeCreateTemplate',
    alias: '新建模板',
    method: 'POST',
    url: '/templates',
    requireLogin: true,
    requirePermission: NOTICE_PERMISSIONS.TEMPLATE.WRITE,
    schema: { body: { ...templateBodySchema, required: ['name', 'body'] } },
    handler: async (request, reply) => {
      try {
        // 版本快照的 createdBy 由服务端注入，不能信客户端 —— 审计链记录真实操作人
        const template = await templateService.create({ ...request.body, createdBy: operatorId(request) });
        return ok(reply, '创建成功', template);
      } catch (err) {
        return reply.result.fail(err.message || '创建失败');
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'noticeUpdateTemplate',
    alias: '编辑模板',
    method: 'PUT',
    url: '/templates/:id',
    requireLogin: true,
    requirePermission: NOTICE_PERMISSIONS.TEMPLATE.WRITE,
    schema: {
      params: { type: 'object', required: ['id'], properties: { id: { type: 'integer', minimum: 1 } } },
      body: templateBodySchema
    },
    handler: async (request, reply) => {
      try {
        const template = await templateService.update(request.params.id, {
          ...request.body,
          createdBy: operatorId(request)
        });
        return ok(reply, '保存成功', template);
      } catch (err) {
        return reply.result.fail(err.message || '保存失败');
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'noticeRemoveTemplate',
    alias: '删除模板',
    method: 'DELETE',
    url: '/templates/:id',
    requireLogin: true,
    requirePermission: NOTICE_PERMISSIONS.TEMPLATE.WRITE,
    schema: {
      params: { type: 'object', required: ['id'], properties: { id: { type: 'integer', minimum: 1 } } }
    },
    handler: async (request, reply) => {
      try {
        await templateService.remove(request.params.id);
        return ok(reply, '删除成功', null);
      } catch (err) {
        return reply.result.fail(err.message || '删除失败');
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'noticeTemplateVersions',
    alias: '模板版本历史',
    method: 'GET',
    url: '/templates/:id/versions',
    requireLogin: true,
    requirePermission: NOTICE_PERMISSIONS.TEMPLATE.READ,
    schema: {
      params: { type: 'object', required: ['id'], properties: { id: { type: 'integer', minimum: 1 } } }
    },
    handler: async (request, reply) => {
      const rows = await templateService.listVersions(request.params.id);
      return ok(reply, '获取成功', { rows });
    }
  });

  /* 提交由模板编辑权限控制；发布与驳回属于审批，使用独立的审批权限。 */
  registerSecureRoute(fastify, {
    name: 'noticeTemplateSubmit',
    alias: '提交模板审批',
    method: 'POST',
    url: '/templates/:id/submit',
    requireLogin: true,
    requirePermission: NOTICE_PERMISSIONS.TEMPLATE.WRITE,
    schema: {
      params: {
        type: 'object',
        required: ['id'],
        properties: { id: { type: 'integer', minimum: 1 } }
      },
      body: { type: 'object' }
    },
    handler: async (request, reply) => {
      try {
        return ok(
          reply,
          '已提交审批',
          await templateService.submit(request.params.id, {
            submittedBy: operatorId(request)
          })
        );
      } catch (err) {
        return reply.result.fail(err.message || '操作失败');
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'noticeTemplateReview',
    alias: '审批模板',
    method: 'POST',
    url: '/templates/:id/:action',
    requireLogin: true,
    requirePermission: NOTICE_PERMISSIONS.APPROVE.EXECUTE,
    schema: {
      params: {
        type: 'object',
        required: ['id', 'action'],
        properties: {
          id: { type: 'integer', minimum: 1 },
          action: { type: 'string', enum: ['publish', 'reject'] }
        }
      },
      body: { type: 'object', properties: { note: { type: 'string', maxLength: 500 } } }
    },
    handler: async (request, reply) => {
      try {
        const { id, action } = request.params;
        const options = {
          reviewedBy: operatorId(request),
          note: request.body?.note || '',
          allowSelfApproval: isSuperadmin(request)
        };
        if (action === 'publish') {
          return ok(reply, '已发布', await templateService.publish(id, options));
        }
        return ok(reply, '已驳回', await templateService.reject(id, options));
      } catch (err) {
        return reply.result.fail(err.message || '操作失败');
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'noticeTemplateRollback',
    alias: '模板版本回滚',
    method: 'POST',
    url: '/templates/:id/rollback/:version',
    requireLogin: true,
    requirePermission: NOTICE_PERMISSIONS.TEMPLATE.WRITE,
    schema: {
      params: {
        type: 'object',
        required: ['id', 'version'],
        properties: {
          id: { type: 'integer', minimum: 1 },
          version: { type: 'integer', minimum: 1 }
        }
      }
    },
    handler: async (request, reply) => {
      try {
        const template = await templateService.rollback(request.params.id, request.params.version, {
          createdBy: operatorId(request)
        });
        return ok(reply, '已回滚到指定版本，请重新审批发布', template);
      } catch (err) {
        return reply.result.fail(err.message || '回滚失败');
      }
    }
  });
}

/** 统一出参：数字用户主键 → uid + 姓名，绝不把 User.id 送到前端 */
async function ok(reply, message, data) {
  return reply.result.success(message, await toPublicUserIds(data));
}

export default registerTemplateRoutes;

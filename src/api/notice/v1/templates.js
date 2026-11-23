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

/** 写入字段 schema（变量校验在 service，schema 只管类型与上限） */
const templateBodySchema = {
  type: 'object',
  properties: {
    code: { type: 'string', minLength: 1, maxLength: 64 },
    name: { type: 'string', minLength: 1, maxLength: 64 },
    // 策略 A：一个模板绑多渠道，channel 存 JSON 数组字符串；兼容旧的单值字符串
    channel: {
      type: ['string', 'array'],
      minLength: 1,
      maxLength: 255,
      items: { type: 'string', minLength: 1, maxLength: 32 },
      maxItems: 10,
      uniqueItems: true
    },
    subject: { type: ['string', 'null'], maxLength: 200 },
    body: { type: 'string', minLength: 1 },
    format: { type: 'string', enum: ['text', 'markdown'] },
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

async function registerTemplateRoutes(fastify) {
  registerGroupMetadata({
    name: 'noticeTemplates',
    alias: '通知模板',
    description: '通知内容模板（按事件 × 渠道）',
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
    requirePermission: NOTICE_PERMISSIONS.TEMPLATE.READ,
    schema: {
      querystring: {
        type: 'object',
        properties: {
          channel: { type: 'string', maxLength: 32 },
          language: { type: 'string', maxLength: 16 },
          status: { type: 'string', enum: ['draft', 'pending', 'published', 'rejected'] }
        }
      }
    },
    handler: async (request, reply) => {
      const rows = await templateService.list({
        channel: request.query.channel,
        language: request.query.language,
        status: request.query.status
      });
      return reply.result.success('获取成功', { rows });
    }
  });

  registerSecureRoute(fastify, {
    name: 'noticeCreateTemplate',
    alias: '新建模板',
    method: 'POST',
    url: '/templates',
    requireLogin: true,
    requirePermission: NOTICE_PERMISSIONS.TEMPLATE.WRITE,
    schema: { body: { ...templateBodySchema, required: ['code', 'name', 'channel', 'body'] } },
    handler: async (request, reply) => {
      try {
        // 版本快照的 createdBy 由服务端注入，不能信客户端 —— 审计链记录真实操作人
        const template = await templateService.create({ ...request.body, createdBy: operatorId(request) });
        return reply.result.success('创建成功', template);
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
        return reply.result.success('保存成功', template);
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
        return reply.result.success('删除成功', null);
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
      return reply.result.success('获取成功', { rows });
    }
  });

  /* 审批动作：提交 / 发布 / 驳回共用一条路由，动作名走枚举白名单 */
  registerSecureRoute(fastify, {
    name: 'noticeTemplateReview',
    alias: '模板审批',
    method: 'POST',
    url: '/templates/:id/:action',
    requireLogin: true,
    requirePermission: NOTICE_PERMISSIONS.TEMPLATE.WRITE,
    schema: {
      params: {
        type: 'object',
        required: ['id', 'action'],
        properties: {
          id: { type: 'integer', minimum: 1 },
          action: { type: 'string', enum: ['submit', 'publish', 'reject'] }
        }
      },
      body: { type: 'object', properties: { note: { type: 'string', maxLength: 500 } } }
    },
    handler: async (request, reply) => {
      try {
        const { id, action } = request.params;
        const options = { reviewedBy: operatorId(request), note: request.body?.note || '' };
        if (action === 'submit') {
          return reply.result.success('已提交审批', await templateService.submit(id));
        }
        if (action === 'publish') {
          return reply.result.success('已发布', await templateService.publish(id, options));
        }
        return reply.result.success('已驳回', await templateService.reject(id, options));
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
        return reply.result.success('已回滚到指定版本，请重新审批发布', template);
      } catch (err) {
        return reply.result.fail(err.message || '回滚失败');
      }
    }
  });
}

export default registerTemplateRoutes;

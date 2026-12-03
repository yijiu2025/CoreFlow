/**
 * 人群包接口：保存可复用的收件人筛选条件，按当前用户状态解析成 id 列表
 *
 * 只存条件不存名单快照 —— 用户离职后重新解析不会再命中。
 *
 * @author yijiu2025
 * @since 2026-11-23
 */
import { registerGroupMetadata, registerSecureRoute } from '../../guard.js';
import { NOTICE_PERMISSIONS } from '../../../app/notice/permission/index.js';
import * as audienceService from '../../../app/notice/services/audience.service.js';
import { toPublicUserIds } from '../../../app/notice/dao/user-identity.dao.js';

/** 筛选条件形状（与发送页的部门/角色/关键词筛选一致） */
const filterSchema = {
  type: 'object',
  properties: {
    keyword: { type: 'string', maxLength: 100 },
    deptId: { type: ['integer', 'null'] },
    roleId: { type: ['integer', 'null'] },
    userIds: { type: 'array', maxItems: 200, items: { type: 'integer', minimum: 1 } },
    allUsers: { type: 'boolean' }
  }
};

/** 当前操作人 */
function operatorId(request) {
  const id = Number(request.state?.user?.userId);
  return Number.isInteger(id) && id > 0 ? id : null;
}

async function registerAudienceRoutes(fastify) {
  registerGroupMetadata({
    name: 'noticeAudiences',
    alias: '通知人群包',
    description: '可复用的收件人筛选条件',
    prefix: '/v1',
    enabled: true,
    requireLogin: true
  });

  registerSecureRoute(fastify, {
    name: 'noticeListAudiences',
    alias: '人群包列表',
    method: 'GET',
    url: '/audiences',
    requireLogin: true,
    requirePermission: NOTICE_PERMISSIONS.CONFIG.READ,
    handler: async (request, reply) => {
      try {
        const rows = await audienceService.list();
        return ok(reply, '获取成功', { rows });
      } catch (err) {
        // 治理表未迁移时给空清单 + 明确原因，别让整个管理页 500
        return reply.result.fail(err?.message || '人群包加载失败', { rows: [] });
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'noticeSaveAudience',
    alias: '保存人群包',
    method: 'POST',
    url: '/audiences',
    requireLogin: true,
    requirePermission: NOTICE_PERMISSIONS.CONFIG.UPDATE,
    schema: {
      body: {
        type: 'object',
        required: ['name'],
        properties: {
          name: { type: 'string', minLength: 1, maxLength: 64 },
          description: { type: 'string', maxLength: 500 },
          filter: filterSchema
        }
      }
    },
    handler: async (request, reply) => {
      try {
        const row = await audienceService.save({ ...request.body, createdBy: operatorId(request) });
        return ok(reply, '已保存', row);
      } catch (err) {
        return reply.result.fail(err.message || '保存失败');
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'noticeUpdateAudience',
    alias: '编辑人群包',
    method: 'PUT',
    url: '/audiences/:id',
    requireLogin: true,
    requirePermission: NOTICE_PERMISSIONS.CONFIG.UPDATE,
    schema: {
      params: { type: 'object', required: ['id'], properties: { id: { type: 'integer', minimum: 1 } } },
      body: {
        type: 'object',
        properties: {
          name: { type: 'string', minLength: 1, maxLength: 64 },
          description: { type: 'string', maxLength: 500 },
          filter: filterSchema
        }
      }
    },
    handler: async (request, reply) => {
      try {
        const row = await audienceService.save({ ...request.body, id: request.params.id });
        return ok(reply, '已保存', row);
      } catch (err) {
        return reply.result.fail(err.message || '保存失败');
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'noticeRemoveAudience',
    alias: '删除人群包',
    method: 'DELETE',
    url: '/audiences/:id',
    requireLogin: true,
    requirePermission: NOTICE_PERMISSIONS.CONFIG.UPDATE,
    schema: {
      params: { type: 'object', required: ['id'], properties: { id: { type: 'integer', minimum: 1 } } }
    },
    handler: async (request, reply) => {
      const removed = await audienceService.remove(request.params.id);
      return ok(reply, removed ? '已删除' : '人群包不存在', { removed });
    }
  });

  registerSecureRoute(fastify, {
    name: 'noticeResolveAudience',
    alias: '解析人群包',
    // 纯读：只按当前用户状态解析筛选条件，无 DB 写 / 发信副作用，故用 GET（可缓存、可安全重试）
    method: 'GET',
    url: '/audiences/:id/resolve',
    requireLogin: true,
    requirePermission: NOTICE_PERMISSIONS.CONFIG.READ,
    schema: {
      params: { type: 'object', required: ['id'], properties: { id: { type: 'integer', minimum: 1 } } }
    },
    handler: async (request, reply) => {
      try {
        const rows = await audienceService.list();
        const audience = rows.find(row => Number(row.id) === Number(request.params.id));
        if (!audience) return reply.result.fail('人群包不存在');
        const userIds = await audienceService.resolveRecipients(audience.filter);
        return ok(reply, '解析成功', { userIds, total: userIds.length });
      } catch (err) {
        return reply.result.fail(err.message || '解析失败');
      }
    }
  });
}

/** 统一出参：数字用户主键 → uid + 姓名，绝不把 User.id 送到前端 */
async function ok(reply, message, data) {
  return reply.result.success(message, await toPublicUserIds(data));
}

export default registerAudienceRoutes;

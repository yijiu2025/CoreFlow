/**
 * 发送治理接口
 *
 * POST /send/drafts                  —— 保存草稿批次
 * POST /send/schedule                —— 创建定时批次（未来 1 年内）
 * GET  /send/batches                 —— 批次分页
 * POST /send/batches/:id/send        —— 立即发送草稿
 * POST /send/batches/:id/retry       —— 只重发该批次失败的 (用户, 渠道)
 * POST /send/batches/:id/recall      —— 软删站内消息 + 取消未发的定时批次
 * GET  /send/batches/:id/receipts    —— 批次回执
 * GET  /send/approvals               —— 审批记录（批次审批单 + 模板审批）
 * GET  /send/stats                   —— 汇总统计
 *
 * 权限复用 `notice:send`：能发通知的人才能编排发送。所有 service 异常在这里转成
 * 400 响应，不把堆栈/DB 错误抛给调用方。
 *
 * @author yijiu2025
 * @since 2026-11-23
 */
import { registerGroupMetadata, registerSecureRoute } from '../../guard.js';
import { NOTICE_PERMISSIONS } from '../../../app/notice/permission/index.js';
import * as sendGovernanceService from '../../../app/notice/services/send-governance.service.js';
import * as scheduleService from '../../../app/notice/services/schedule.service.js';
import { toPublicUserIds } from '../../../app/notice/dao/user-identity.dao.js';

/** 发送配置形状（与 delivery.service.send 对齐） */
const batchConfigSchema = {
  type: 'object',
  required: ['eventCode'],
  properties: {
    eventCode: { type: 'string', minLength: 1, maxLength: 64 },
    userIds: { type: 'array', maxItems: 200, items: { type: 'integer', minimum: 1 } },
    payload: { type: 'object' },
    forcePopup: { type: 'boolean' },
    allUsers: { type: 'boolean' },
    templateId: { type: 'integer', minimum: 1 },
    channels: {
      type: 'array',
      maxItems: 16,
      uniqueItems: true,
      items: { type: 'string', minLength: 1, maxLength: 32 }
    },
    images: { type: 'array', maxItems: 6, uniqueItems: true, items: { type: 'string', maxLength: 200 } },
    cardActions: {
      type: 'array',
      maxItems: 8,
      items: {
        type: 'object',
        required: ['label'],
        properties: {
          label: { type: 'string', minLength: 1, maxLength: 24 },
          action: { type: 'string', minLength: 1, maxLength: 40 },
          url: { type: 'string', minLength: 1, maxLength: 500 }
        }
      }
    },
    origin: { type: 'string', maxLength: 200 },
    language: { type: 'string', minLength: 1, maxLength: 32 }
  }
};

/** 循环计划创建/更新请求体：config 复用批次形状，重复规则单独一层 */
const scheduleBodySchema = {
  type: 'object',
  required: ['name', 'config'],
  properties: {
    name: { type: 'string', minLength: 1, maxLength: 64 },
    config: batchConfigSchema,
    repeatType: { type: 'string', enum: ['once', 'daily', 'weekly', 'interval'], default: 'once' },
    repeatRule: {
      type: 'object',
      properties: {
        timezoneOffset: { type: 'integer', minimum: -840, maximum: 840 },
        times: { type: 'array', maxItems: 10, items: { type: 'string', minLength: 4, maxLength: 5 } },
        weekdays: { type: 'array', maxItems: 7, items: { type: 'integer', minimum: 0, maximum: 6 } },
        everyMinutes: { type: 'integer', minimum: 1, maximum: 525600 }
      }
    },
    scheduledAt: { type: 'string', maxLength: 40 },
    maxRuns: { type: 'integer', minimum: 1, maximum: 100000 },
    endAt: { type: 'string', maxLength: 40 }
  }
};

/**
 * 当前操作人（服务间凭证没有用户上下文时为 null）
 *
 * @param {import('fastify').FastifyRequest} request 请求
 * @returns {number|null}
 */
function operatorId(request) {
  const value = Number(request.state?.user?.userId);
  return Number.isInteger(value) && value > 0 ? value : null;
}

/** 只有会话内服务端加载出的全局角色可绕过高影响通知审批。 */
function isSuperadmin(request) {
  return Array.isArray(request.state?.user?.roles) && request.state.user.roles.includes('superadmin');
}

/**
 * 把 service 异常转成接口错误响应
 *
 * @param {object} reply Fastify reply
 * @param {Error} err 异常
 * @returns {object}
 */
function fail(reply, err) {
  return reply.result.fail(err?.message || '操作失败');
}

async function registerSendGovernanceRoutes(fastify) {
  registerGroupMetadata({
    name: 'noticeSendGovernance',
    alias: '通知发送治理',
    description: '草稿、定时发送、批次回执与统计',
    prefix: '/v1',
    enabled: true,
    requireLogin: true
  });

  registerSecureRoute(fastify, {
    name: 'noticeCreateDraft',
    alias: '保存发送草稿',
    method: 'POST',
    url: '/send/drafts',
    requireLogin: true,
    requirePermission: NOTICE_PERMISSIONS.SEND.EXECUTE,
    schema: {
      body: {
        type: 'object',
        required: ['config'],
        properties: { config: batchConfigSchema, forceApproval: { type: 'boolean' } }
      }
    },
    handler: async (request, reply) => {
      try {
        const batch = await sendGovernanceService.createDraft(request.body.config, operatorId(request), {
          bypassApproval: isSuperadmin(request),
          forceApproval: request.body.forceApproval === true
        });
        return ok(reply, '已保存草稿', { batch });
      } catch (err) {
        return fail(reply, err);
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'noticeUpdateDraft',
    alias: '更新发送草稿',
    method: 'PUT',
    url: '/send/batches/:id',
    requireLogin: true,
    requirePermission: NOTICE_PERMISSIONS.SEND.EXECUTE,
    schema: {
      params: { type: 'object', required: ['id'], properties: { id: { type: 'integer', minimum: 1 } } },
      body: {
        type: 'object',
        required: ['config'],
        properties: { config: batchConfigSchema, forceApproval: { type: 'boolean' } }
      }
    },
    handler: async (request, reply) => {
      try {
        const batch = await sendGovernanceService.updateDraft(request.params.id, request.body.config, {
          bypassApproval: isSuperadmin(request),
          forceApproval: request.body.forceApproval === true
        });
        return ok(reply, '草稿已更新', { batch });
      } catch (err) {
        return fail(reply, err);
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'noticeCreateSchedule',
    alias: '创建定时发送',
    method: 'POST',
    url: '/send/schedule',
    requireLogin: true,
    requirePermission: NOTICE_PERMISSIONS.SEND.EXECUTE,
    schema: {
      body: {
        type: 'object',
        required: ['config', 'scheduledAt'],
        properties: {
          config: batchConfigSchema,
          scheduledAt: { type: 'string', minLength: 1, maxLength: 40 }
        }
      }
    },
    handler: async (request, reply) => {
      try {
        const batch = await sendGovernanceService.createSchedule(
          request.body.config,
          request.body.scheduledAt,
          operatorId(request),
          { bypassApproval: isSuperadmin(request) }
        );
        return ok(reply, '已创建定时任务', { batch });
      } catch (err) {
        return fail(reply, err);
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'noticeListBatches',
    alias: '发送批次列表',
    method: 'GET',
    url: '/send/batches',
    requireLogin: true,
    requirePermission: NOTICE_PERMISSIONS.SEND.EXECUTE,
    schema: {
      querystring: {
        type: 'object',
        properties: {
          status: {
            type: 'string',
            enum: [
              'draft',
              'pending_approval',
              'scheduled',
              'processing',
              'sent',
              'failed',
              'rejected',
              'cancelled',
              'recalled'
            ]
          },
          sortBy: { type: 'string', enum: ['createdAt', 'id', 'status', 'scheduledAt'], default: 'createdAt' },
          sortOrder: { type: 'string', enum: ['asc', 'desc'], default: 'desc' },
          pageNum: { type: 'integer', minimum: 1, default: 1 },
          pageSize: { type: 'integer', minimum: 1, maximum: 200, default: 20 }
        }
      }
    },
    handler: async (request, reply) => {
      const { status, sortBy = 'createdAt', sortOrder = 'desc', pageNum = 1, pageSize = 20 } = request.query;
      const data = await sendGovernanceService.listBatches({ status, sortBy, sortOrder, pageNum, pageSize });
      return ok(reply, '获取成功', data);
    }
  });

  registerSecureRoute(fastify, {
    name: 'noticeSendBatchNow',
    alias: '立即发送草稿',
    method: 'POST',
    url: '/send/batches/:id/send',
    requireLogin: true,
    requirePermission: NOTICE_PERMISSIONS.SEND.EXECUTE,
    schema: {
      params: { type: 'object', required: ['id'], properties: { id: { type: 'integer', minimum: 1 } } }
    },
    handler: async (request, reply) => {
      try {
        const origin = `${request.protocol || 'http'}://${request.headers.host || ''}`;
        const batch = await sendGovernanceService.sendBatch(request.params.id, { origin });
        return ok(reply, '已发送', { batch });
      } catch (err) {
        return fail(reply, err);
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'noticeRetryBatch',
    alias: '重发失败投递',
    method: 'POST',
    url: '/send/batches/:id/retry',
    requireLogin: true,
    requirePermission: NOTICE_PERMISSIONS.SEND.EXECUTE,
    schema: {
      params: { type: 'object', required: ['id'], properties: { id: { type: 'integer', minimum: 1 } } }
    },
    handler: async (request, reply) => {
      try {
        const origin = `${request.protocol || 'http'}://${request.headers.host || ''}`;
        const batch = await sendGovernanceService.retryBatch(request.params.id, { origin });
        return ok(reply, '已重发', { batch });
      } catch (err) {
        return fail(reply, err);
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'noticeRecallBatch',
    alias: '撤回批次',
    method: 'POST',
    url: '/send/batches/:id/recall',
    requireLogin: true,
    requirePermission: NOTICE_PERMISSIONS.SEND.EXECUTE,
    schema: {
      params: { type: 'object', required: ['id'], properties: { id: { type: 'integer', minimum: 1 } } }
    },
    handler: async (request, reply) => {
      try {
        const batch = await sendGovernanceService.recallBatch(request.params.id);
        return ok(reply, '已撤回', { batch });
      } catch (err) {
        return fail(reply, err);
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'noticeApproveBatch',
    alias: '审批发送批次',
    method: 'POST',
    url: '/send/batches/:id/approve',
    requireLogin: true,
    // 审批需独立权限：提交草稿用 notice:send，放行需 notice:approve，避免自审自发
    requirePermission: NOTICE_PERMISSIONS.APPROVE.EXECUTE,
    schema: {
      params: { type: 'object', required: ['id'], properties: { id: { type: 'integer', minimum: 1 } } },
      body: {
        type: 'object',
        properties: {
          approved: { type: 'boolean' },
          note: { type: 'string', maxLength: 500 }
        }
      }
    },
    handler: async (request, reply) => {
      try {
        const batch = await sendGovernanceService.approveBatch(request.params.id, {
          approved: request.body?.approved !== false,
          note: request.body?.note || '',
          reviewedBy: operatorId(request),
          allowSelfApproval: isSuperadmin(request)
        });
        return ok(reply, request.body?.approved === false ? '已驳回' : '已审批通过', { batch });
      } catch (err) {
        return fail(reply, err);
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'noticeListApprovals',
    alias: '审批记录',
    method: 'GET',
    url: '/send/approvals',
    requireLogin: true,
    // 审计视图与审批动作同权：有 notice:approve 才能看全量审批结论
    requirePermission: NOTICE_PERMISSIONS.APPROVE.EXECUTE,
    schema: {
      querystring: {
        type: 'object',
        properties: {
          status: { type: 'string', enum: ['pending', 'approved', 'rejected'] },
          templateStatus: { type: 'string', enum: ['draft', 'pending', 'published', 'rejected'] },
          eventCode: { type: 'string', minLength: 1, maxLength: 64 },
          from: { type: 'string', maxLength: 40 },
          to: { type: 'string', maxLength: 40 },
          pageNum: { type: 'integer', minimum: 1, default: 1 },
          pageSize: { type: 'integer', minimum: 1, maximum: 200, default: 20 },
          templatePageNum: { type: 'integer', minimum: 1, default: 1 },
          templatePageSize: { type: 'integer', minimum: 1, maximum: 200, default: 20 }
        }
      }
    },
    handler: async (request, reply) => {
      try {
        const data = await sendGovernanceService.listApprovals(request.query);
        return ok(reply, '获取成功', data);
      } catch (err) {
        return fail(reply, err);
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'noticeBatchReceipts',
    alias: '批次回执',
    method: 'GET',
    url: '/send/batches/:id/receipts',
    requireLogin: true,
    requirePermission: NOTICE_PERMISSIONS.SEND.EXECUTE,
    schema: {
      params: { type: 'object', required: ['id'], properties: { id: { type: 'integer', minimum: 1 } } }
    },
    handler: async (request, reply) => {
      try {
        const data = await sendGovernanceService.getReceipts(request.params.id);
        return ok(reply, '获取成功', data);
      } catch (err) {
        return fail(reply, err);
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'noticeSendStats',
    alias: '发送统计',
    method: 'GET',
    url: '/send/stats',
    requireLogin: true,
    requirePermission: NOTICE_PERMISSIONS.SEND.EXECUTE,
    schema: {
      querystring: {
        type: 'object',
        properties: {
          from: { type: 'string', maxLength: 40 },
          to: { type: 'string', maxLength: 40 }
        }
      }
    },
    handler: async (request, reply) => {
      try {
        const data = await sendGovernanceService.getStats(request.query);
        return ok(reply, '获取成功', data);
      } catch (err) {
        return fail(reply, err);
      }
    }
  });

  /* ── 循环定时计划（计划 + 实例分离；实例仍是普通批次） ────── */

  registerSecureRoute(fastify, {
    name: 'noticeListSchedules',
    alias: '定时任务列表',
    method: 'GET',
    url: '/send/schedules',
    requireLogin: true,
    requirePermission: NOTICE_PERMISSIONS.SEND.EXECUTE,
    schema: {
      querystring: {
        type: 'object',
        properties: {
          status: { type: 'string', enum: ['active', 'paused', 'ended', 'pending_approval'] },
          repeatType: { type: 'string', enum: ['once', 'daily', 'weekly', 'interval'] },
          approvalStatus: { type: 'string', enum: ['none', 'pending', 'approved', 'rejected'] },
          sortBy: { type: 'string', enum: ['nextRunAt', 'createdAt', 'runCount'], default: 'nextRunAt' },
          sortOrder: { type: 'string', enum: ['asc', 'desc'], default: 'asc' },
          pageNum: { type: 'integer', minimum: 1, default: 1 },
          pageSize: { type: 'integer', minimum: 1, maximum: 200, default: 20 }
        }
      }
    },
    handler: async (request, reply) => {
      const data = await scheduleService.list(request.query);
      return ok(reply, '获取成功', data);
    }
  });

  registerSecureRoute(fastify, {
    name: 'noticeCreateSchedule',
    alias: '创建定时任务',
    method: 'POST',
    url: '/send/schedules',
    requireLogin: true,
    requirePermission: NOTICE_PERMISSIONS.SEND.EXECUTE,
    schema: { body: scheduleBodySchema },
    handler: async (request, reply) => {
      try {
        const schedule = await scheduleService.create(request.body, operatorId(request), {
          bypassApproval: isSuperadmin(request)
        });
        return ok(reply, '已创建定时任务', { schedule });
      } catch (err) {
        return fail(reply, err);
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'noticeGetSchedule',
    alias: '定时任务详情',
    method: 'GET',
    url: '/send/schedules/:id',
    requireLogin: true,
    requirePermission: NOTICE_PERMISSIONS.SEND.EXECUTE,
    schema: {
      params: { type: 'object', required: ['id'], properties: { id: { type: 'integer', minimum: 1 } } },
      querystring: {
        type: 'object',
        properties: {
          pageNum: { type: 'integer', minimum: 1, default: 1 },
          pageSize: { type: 'integer', minimum: 1, maximum: 200, default: 20 }
        }
      }
    },
    handler: async (request, reply) => {
      try {
        const data = await scheduleService.detail(request.params.id, request.query || {});
        return ok(reply, '获取成功', data);
      } catch (err) {
        return fail(reply, err);
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'noticeUpdateSchedule',
    alias: '编辑定时任务',
    method: 'PUT',
    url: '/send/schedules/:id',
    requireLogin: true,
    requirePermission: NOTICE_PERMISSIONS.SEND.EXECUTE,
    schema: {
      params: { type: 'object', required: ['id'], properties: { id: { type: 'integer', minimum: 1 } } },
      // 编辑只改调度规则，不碰 config；复用创建 schema 的属性形状但去掉必填
      body: { ...scheduleBodySchema, required: [] }
    },
    handler: async (request, reply) => {
      try {
        const schedule = await scheduleService.update(request.params.id, request.body || {});
        return ok(reply, '已更新定时任务', { schedule });
      } catch (err) {
        return fail(reply, err);
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'noticeRestartSchedule',
    alias: '再次开启定时任务',
    method: 'POST',
    url: '/send/schedules/:id/restart',
    requireLogin: true,
    requirePermission: NOTICE_PERMISSIONS.SEND.EXECUTE,
    schema: {
      params: { type: 'object', required: ['id'], properties: { id: { type: 'integer', minimum: 1 } } }
    },
    handler: async (request, reply) => {
      try {
        const schedule = await scheduleService.restart(request.params.id, {
          bypassApproval: isSuperadmin(request)
        });
        return ok(reply, '已再次开启定时任务', { schedule });
      } catch (err) {
        return fail(reply, err);
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'noticeApproveSchedule',
    alias: '审批定时任务',
    method: 'POST',
    url: '/send/schedules/:id/approve',
    requireLogin: true,
    // 与批次审批同权：提交用 notice:send，放行用 notice:approve，避免自审自发
    requirePermission: NOTICE_PERMISSIONS.APPROVE.EXECUTE,
    schema: {
      params: { type: 'object', required: ['id'], properties: { id: { type: 'integer', minimum: 1 } } },
      body: { type: 'object', properties: { approved: { type: 'boolean' }, note: { type: 'string', maxLength: 500 } } }
    },
    handler: async (request, reply) => {
      try {
        const schedule = await scheduleService.approve(request.params.id, {
          approved: request.body?.approved !== false,
          note: request.body?.note || '',
          reviewedBy: operatorId(request),
          allowSelfApproval: isSuperadmin(request)
        });
        return ok(reply, request.body?.approved === false ? '已驳回定时任务' : '已审批通过', { schedule });
      } catch (err) {
        return fail(reply, err);
      }
    }
  });

  for (const [action, label] of [
    ['pause', '暂停'],
    ['resume', '恢复'],
    ['end', '结束']
  ]) {
    registerSecureRoute(fastify, {
      name: `noticeSchedule${action[0].toUpperCase()}${action.slice(1)}`,
      alias: `${label}定时任务`,
      method: 'POST',
      url: `/send/schedules/:id/${action}`,
      requireLogin: true,
      requirePermission: NOTICE_PERMISSIONS.SEND.EXECUTE,
      schema: {
        params: { type: 'object', required: ['id'], properties: { id: { type: 'integer', minimum: 1 } } }
      },
      handler: async (request, reply) => {
        try {
          const schedule = await scheduleService[action](request.params.id);
          return ok(reply, `已${label}定时任务`, { schedule });
        } catch (err) {
          return fail(reply, err);
        }
      }
    });
  }
}

/** 统一出参：数字用户主键 → uid + 姓名，绝不把 User.id 送到前端 */
async function ok(reply, message, data) {
  return reply.result.success(message, await toPublicUserIds(data));
}

export default registerSendGovernanceRoutes;

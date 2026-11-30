/**
 * 通知发送记录接口
 *
 * GET /notice/v1/logs?status=&pageNum=&pageSize= —— 按时间倒序分页
 *
 * 记录里只有"结果"，没有正文：正文可能含验证码/邮箱等内容，落库等于多一处泄漏面。
 * 事件与渠道显示名由常量在**读时**补上，日志表不冗余存 label —— 改名后历史记录
 * 也会跟着显示新名字，不会出现两套叫法。
 *
 * @author yijiu2025
 * @since 2026-11-22
 */
import { registerGroupMetadata, registerSecureRoute } from '../../guard.js';
import { NOTICE_PERMISSIONS } from '../../../app/notice/permission/index.js';
import noticeCenterDao from '../../../app/notice/dao/notice-center.dao.js';
import { getChannel, getEvent } from '../../../app/notice/constants.js';
import { ensureLoaded } from '../../../app/notice/services/event-registry.service.js';
import { toPublicUserIds } from '../../../app/notice/dao/user-identity.dao.js';

/** 允许筛选的投递状态（与模型注释一致） */
const LOG_STATUSES = ['sent', 'failed'];

async function registerLogRoutes(fastify) {
  registerGroupMetadata({
    name: 'noticeLogs',
    alias: '通知发送记录',
    description: '投递结果审计',
    prefix: '/v1',
    enabled: true,
    requireLogin: true
  });

  registerSecureRoute(fastify, {
    name: 'noticeListLogs',
    alias: '发送记录列表',
    method: 'GET',
    url: '/logs',
    requireLogin: true,
    requirePermission: NOTICE_PERMISSIONS.CONFIG.READ,
    schema: {
      querystring: {
        type: 'object',
        properties: {
          status: { type: 'string', enum: LOG_STATUSES },
          source: { type: 'string', enum: ['manual', 'auto', 'module'] },
          channel: { type: 'string', maxLength: 32 },
          eventCode: { type: 'string', maxLength: 64 },
          batchId: { type: 'integer', minimum: 1 },
          dateFrom: { type: 'string', maxLength: 40 },
          dateTo: { type: 'string', maxLength: 40 },
          sortBy: { type: 'string', enum: ['createdAt', 'eventCode', 'channel', 'status'], default: 'createdAt' },
          sortOrder: { type: 'string', enum: ['asc', 'desc'], default: 'desc' },
          pageNum: { type: 'integer', minimum: 1, default: 1 },
          pageSize: { type: 'integer', minimum: 1, maximum: 200, default: 20 }
        }
      }
    },
    handler: async (request, reply) => {
      await ensureLoaded();
      const {
        status,
        source = '',
        channel = '',
        eventCode = '',
        batchId = 0,
        dateFrom = '',
        dateTo = '',
        sortBy = 'createdAt',
        sortOrder = 'desc',
        pageNum = 1,
        pageSize = 20
      } = request.query;
      const { rows, total } = await noticeCenterDao.pageDeliveryLogs({
        status,
        source,
        channel,
        eventCode,
        batchId,
        dateFrom,
        dateTo,
        sortBy,
        sortOrder,
        pageNum,
        pageSize
      });

      const data = rows.map(row => {
        const plain = row.get({ plain: true });
        return {
          id: plain.id,
          eventCode: plain.eventCode,
          eventLabel: getEvent(plain.eventCode)?.label || plain.eventCode,
          channel: plain.channel,
          channelLabel: getChannel(plain.channel)?.label || plain.channel,
          source: plain.source || 'manual',
          userId: plain.userId,
          target: plain.target,
          status: plain.status,
          error: plain.error,
          /** 同一批发送共享；直接发送也会落批次号，便于从记录跳到回执 */
          batchId: plain.batchId === undefined || plain.batchId === null ? null : Number(plain.batchId),
          createdAt: plain.createdAt
        };
      });

      // 投递明细的「发送人」取批次创建人：一次批量关联，出参层再转成 senderUid/senderName
      if (data.length && typeof noticeCenterDao.findBatchSenders === 'function') {
        const senderMap = await noticeCenterDao.findBatchSenders(data.map(row => row.batchId));
        for (const row of data) {
          if (row.batchId != null && senderMap.has(row.batchId)) {
            row.sender = senderMap.get(row.batchId);
          }
        }
      }

      return ok(reply, '获取成功', { rows: data, total, pageNum, pageSize });
    }
  });
}

/** 统一出参：数字用户主键 → uid + 姓名，绝不把 User.id 送到前端 */
async function ok(reply, message, data) {
  return reply.result.success(message, await toPublicUserIds(data));
}

export default registerLogRoutes;

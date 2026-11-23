/**
 * 通知频率上限接口：每人每日每事件最多收几条
 *
 * 规则是可选的；没配或 maxPerDay=0 即不限。
 *
 * @author yijiu2025
 * @since 2026-11-23
 */
import { registerGroupMetadata, registerSecureRoute } from '../../guard.js';
import { NOTICE_PERMISSIONS } from '../../../app/notice/permission/index.js';
import * as rateLimitService from '../../../app/notice/services/rate-limit.service.js';

async function registerRateRuleRoutes(fastify) {
  registerGroupMetadata({
    name: 'noticeRateRules',
    alias: '通知频率上限',
    description: '按事件设置每人每日投递上限',
    prefix: '/v1',
    enabled: true,
    requireLogin: true
  });

  registerSecureRoute(fastify, {
    name: 'noticeListRateRules',
    alias: '频率规则列表',
    method: 'GET',
    url: '/rate-rules',
    requireLogin: true,
    requirePermission: NOTICE_PERMISSIONS.CONFIG.READ,
    handler: async (request, reply) => {
      try {
        const rows = await rateLimitService.listRules();
        return reply.result.success('获取成功', { rows });
      } catch (err) {
        return reply.result.fail(err?.message || '频率规则加载失败', { rows: [] });
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'noticeSaveRateRule',
    alias: '保存频率规则',
    method: 'POST',
    url: '/rate-rules',
    requireLogin: true,
    requirePermission: NOTICE_PERMISSIONS.CONFIG.UPDATE,
    schema: {
      body: {
        type: 'object',
        required: ['eventCode', 'maxPerDay'],
        properties: {
          eventCode: { type: 'string', minLength: 1, maxLength: 64 },
          maxPerDay: { type: 'integer', minimum: 0, maximum: 10000 },
          enabled: { type: 'boolean' }
        }
      }
    },
    handler: async (request, reply) => {
      try {
        const row = await rateLimitService.saveRule(request.body);
        return reply.result.success('已保存', row);
      } catch (err) {
        return reply.result.fail(err.message || '保存失败');
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'noticeRemoveRateRule',
    alias: '删除频率规则',
    method: 'DELETE',
    url: '/rate-rules/:code',
    requireLogin: true,
    requirePermission: NOTICE_PERMISSIONS.CONFIG.UPDATE,
    schema: {
      params: { type: 'object', required: ['code'], properties: { code: { type: 'string', maxLength: 64 } } }
    },
    handler: async (request, reply) => {
      const removed = await rateLimitService.removeRule(request.params.code);
      return reply.result.success(removed ? '已删除' : '规则不存在', { removed });
    }
  });
}

export default registerRateRuleRoutes;

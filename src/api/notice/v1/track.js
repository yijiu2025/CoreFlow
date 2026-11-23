/**
 * 邮件追踪端点（匿名可访问）
 *
 * 邮件客户端和收件人浏览器不会带本站登录态，所以这两个端点刻意不要求登录；
 * 防滥用靠 HMAC 签名令牌 + 7 天过期，而不是会话。
 *
 * GET /notice/v1/track/open?t=<token>  → 1x1 GIF，记录首次打开
 * GET /notice/v1/track/click?t=<token> → 302 到白名单 URL，记录点击
 *
 * @author yijiu2025
 * @since 2026-11-23
 */
import { registerGroupMetadata, registerSecureRoute } from '../../guard.js';
import * as trackingService from '../../../app/notice/services/tracking.service.js';

/** 1x1 透明 GIF */
const PIXEL = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');

// 实际令牌约 250 字符；给到 512 足够兼容字段扩展，又不能让人拿 2000 字符刷 HMAC
const tokenQuery = {
  type: 'object',
  required: ['t'],
  properties: { t: { type: 'string', minLength: 1, maxLength: 512 } }
};

async function registerTrackRoutes(fastify) {
  registerGroupMetadata({
    name: 'noticeTrack',
    alias: '邮件追踪',
    description: '匿名追踪像素与跳转',
    prefix: '/v1',
    enabled: true,
    requireLogin: false,
    // 匿名端点：按 IP 限频，别让伪造 token 变成低成本 CPU / 带宽消耗
    rateLimit: { max: 300, timeWindow: '1 minute' }
  });

  registerSecureRoute(fastify, {
    name: 'noticeTrackOpen',
    alias: '记录邮件打开',
    method: 'GET',
    url: '/track/open',
    requireLogin: false,
    schema: { querystring: tokenQuery },
    handler: async (request, reply) => {
      // 追踪失败也要回像素：邮件客户端不该因为统计表不可用而显示破图
      await trackingService.recordOpen(request.query.t).catch(() => {});
      reply.header('Content-Type', 'image/gif');
      reply.header('Cache-Control', 'no-store, no-cache, must-revalidate');
      return reply.send(PIXEL);
    }
  });

  registerSecureRoute(fastify, {
    name: 'noticeTrackClick',
    alias: '记录链接点击并跳转',
    method: 'GET',
    url: '/track/click',
    requireLogin: false,
    schema: { querystring: tokenQuery },
    handler: async (request, reply) => {
      const url = await trackingService.recordClick(request.query.t).catch(() => null);
      if (!url) return reply.code(400).send('Invalid tracking link');
      reply.header('Cache-Control', 'no-store, no-cache, must-revalidate');
      return reply.code(302).header('Location', url).send();
    }
  });
}

export default registerTrackRoutes;

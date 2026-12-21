/**
 * 藏宝阁条目导出（Markdown / JSON）
 *
 *   GET /api/vault/v1/items/:publicId/export?format=md|json&embedImages=1|0
 *
 * 登录后按当前会话的读权限判据（`loadReadable`）导出完整内容，供分享给其他人或 AI。
 * 默认 `embedImages=1`：图片以 base64 data URI 内嵌进 Markdown / JSON；
 * 视频等大文件只给出可访问链接。
 *
 * @author yijiu2025
 * @since 2026-12-21
 */
import { registerGroupMetadata, registerSecureRoute } from '../../guard.js';
import itemService from '../../../app/vault/services/item.service.js';
import exportService from '../../../app/vault/services/export.service.js';

const PUBLIC_ID_SCHEMA = { type: 'string', minLength: 6, maxLength: 32, pattern: '^[A-Za-z0-9_-]+$' };

async function registerVaultExportRoutes(fastify) {
  registerGroupMetadata({
    name: 'vaultExport',
    alias: '藏宝阁导出',
    description: '导出条目为 Markdown / JSON（可内嵌图片）',
    prefix: '/v1',
    enabled: true,
    requireLogin: true,
    rateLimit: { max: 60, timeWindow: '1 minute' }
  });

  registerSecureRoute(fastify, {
    name: 'vaultExportItem',
    alias: '导出资源',
    method: 'GET',
    url: '/items/:publicId/export',
    requireLogin: true,
    schema: {
      params: { type: 'object', required: ['publicId'], properties: { publicId: PUBLIC_ID_SCHEMA } },
      querystring: {
        type: 'object',
        properties: {
          format: { type: 'string', enum: ['md', 'json'], default: 'md' },
          embedImages: { type: 'string', enum: ['0', '1'], default: '1' }
        }
      }
    },
    handler: async (request, reply) => {
      try {
        const viewerId = itemService.requireUserId(request.state?.user);
        const roles = request.state?.user?.roles || [];
        const permissions = request.state?.user?.permissions || {};
        const protocol = request.protocol || 'http';
        const host = request.headers?.host || 'localhost';
        const baseUrl = `${protocol}://${host}`;
        const result = await exportService.exportItem({
          viewerId,
          roles,
          permissions,
          publicId: request.params.publicId,
          format: request.query?.format || 'md',
          embedImages: request.query?.embedImages !== '0',
          baseUrl
        });
        return reply.result.success('导出成功', result);
      } catch (err) {
        return itemService.mapServiceError(reply, err, '导出资源失败');
      }
    }
  });
}

export default registerVaultExportRoutes;

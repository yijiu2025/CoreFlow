/**
 * 藏宝阁内容审核接口（应用自带控制台使用）
 *
 *   GET  /api/vault/v1/review/items                        审核列表（pending / rejected / approved / all）
 *   GET  /api/vault/v1/review/items/:publicId              审核详情（含积木内容与文件预览 URL）
 *   GET  /api/vault/v1/review/items/:publicId/export       导出 Markdown / JSON（图片默认内嵌）
 *   GET  /api/vault/v1/review/items/:publicId/files/:role  文件预览（按 vault:item:review 鉴权）
 *   POST /api/vault/v1/review/items/:publicId/approve      通过并公开
 *   POST /api/vault/v1/review/items/:publicId/reject       驳回（保持 admin_only，必须填写意见）
 *   POST /api/vault/v1/review/items/:publicId/reopen       重新待审（撤回公开 / 复审）
 *
 * 归属与入口：本接口属于应用自带控制台（`web.console`，规范见
 * docs/standards/app-console-integration.md）。平台应用管理页自动发现入口，进入时换签
 * `sid_vault`；管理后台（admin）不新增菜单、路由或 admin 权限码。
 *
 * @author yijiu2025
 * @since 2026-12-21
 */
import path from 'node:path';
import { registerGroupMetadata, registerSecureRoute } from '../../guard.js';
import { VAULT_PERMISSIONS } from '../../../app/vault/permission/index.js';
import { logAuditEvent } from '../../../framework/security/auth/index.js';
import itemService from '../../../app/vault/services/item.service.js';
import reviewService from '../../../app/vault/services/review.service.js';
import { contentTypeOf } from '../../../app/vault/utils/mime.js';

const PUBLIC_ID_SCHEMA = { type: 'string', minLength: 6, maxLength: 32, pattern: '^[A-Za-z0-9_-]+$' };
const ROLE_SCHEMA = { type: 'string', minLength: 1, maxLength: 32, pattern: '^[\\u4e00-\\u9fa5A-Za-z0-9_-]+$' };

/** 可内联展示类型（与文件路由一致；排除 svg） */
const INLINE_MIME = /^(image\/(png|jpeg|webp|gif|avif)|video\/|audio\/|application\/pdf$|text\/plain$)/;

/** HTML 预览 CSP：与前端 iframe sandbox="allow-scripts" 对齐（不透明源） */
const PREVIEW_HTML_CSP = 'sandbox allow-scripts';

/**
 * 记录审核审计
 * @param {import('fastify').FastifyRequest} request 请求
 * @param {string} type 事件类型
 * @param {object} details 详情
 * @returns {Promise<void>}
 */
async function audit(request, type, details) {
  await logAuditEvent({
    type,
    userId: request.state?.user?.userId ? Number(request.state.user.userId) : null,
    ip: request.ip,
    userAgent: request.headers['user-agent'] || '',
    appId: 'vault',
    details
  });
}

async function registerVaultReviewRoutes(fastify) {
  registerGroupMetadata({
    name: 'vaultReview',
    alias: '藏宝阁内容审核',
    description: '审核待公开条目：查看内容、通过公开、驳回或重新待审',
    prefix: '/v1',
    enabled: true,
    requireLogin: true,
    rateLimit: { max: 60, timeWindow: '1 minute' }
  });

  registerSecureRoute(fastify, {
    name: 'vaultReviewList',
    alias: '藏宝阁审核列表',
    method: 'GET',
    url: '/review/items',
    requireLogin: true,
    requirePermission: VAULT_PERMISSIONS.ITEM.REVIEW,
    schema: {
      querystring: {
        type: 'object',
        properties: {
          status: { type: 'string', enum: ['pending', 'approved', 'rejected', 'all'], default: 'pending' },
          page: { type: 'integer', minimum: 1, default: 1 },
          pageSize: { type: 'integer', minimum: 1, maximum: 50, default: 20 }
        }
      }
    },
    handler: async (request, reply) => {
      try {
        const result = await reviewService.listReviewItems({
          status: request.query?.status || 'pending',
          page: request.query?.page || 1,
          pageSize: request.query?.pageSize || 20
        });
        return reply.result.success('获取成功', result);
      } catch (err) {
        return itemService.mapServiceError(reply, err, '读取审核列表失败');
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'vaultReviewDetail',
    alias: '藏宝阁审核详情',
    method: 'GET',
    url: '/review/items/:publicId',
    requireLogin: true,
    requirePermission: VAULT_PERMISSIONS.ITEM.REVIEW,
    schema: { params: { type: 'object', required: ['publicId'], properties: { publicId: PUBLIC_ID_SCHEMA } } },
    handler: async (request, reply) => {
      try {
        const detail = await reviewService.getReviewDetail(request.params.publicId);
        return reply.result.success('获取成功', detail);
      } catch (err) {
        return itemService.mapServiceError(reply, err, '读取审核详情失败');
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'vaultReviewExport',
    alias: '藏宝阁审核导出',
    method: 'GET',
    url: '/review/items/:publicId/export',
    requireLogin: true,
    requirePermission: VAULT_PERMISSIONS.ITEM.REVIEW,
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
        const protocol = request.protocol || 'http';
        const host = request.headers?.host || 'localhost';
        const result = await reviewService.exportReviewItem({
          publicId: request.params.publicId,
          format: request.query?.format || 'md',
          embedImages: request.query?.embedImages !== '0',
          baseUrl: `${protocol}://${host}`
        });
        return reply.result.success('导出成功', result);
      } catch (err) {
        return itemService.mapServiceError(reply, err, '导出审核内容失败');
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'vaultReviewFile',
    alias: '藏宝阁审核文件预览',
    method: 'GET',
    url: '/review/items/:publicId/files/:role',
    requireLogin: true,
    requirePermission: VAULT_PERMISSIONS.ITEM.REVIEW,
    schema: {
      params: {
        type: 'object',
        required: ['publicId', 'role'],
        properties: { publicId: PUBLIC_ID_SCHEMA, role: ROLE_SCHEMA }
      },
      querystring: {
        type: 'object',
        properties: {
          i: { type: 'integer', minimum: 0, default: 0 },
          inline: { type: 'string', enum: ['1'] }
        }
      }
    },
    handler: async (request, reply) => {
      try {
        const { file, stream } = await reviewService.readReviewFile({
          publicId: request.params.publicId,
          role: request.params.role,
          index: request.query?.i ?? 0
        });
        const filename = file.name || path.basename(file.storagePath);
        const previewInline = request.query?.inline === '1' && file.mime === 'text/html';
        const inline = previewInline || INLINE_MIME.test(file.mime);
        reply.header('X-Content-Type-Options', 'nosniff');
        if (previewInline) reply.header('Content-Security-Policy', PREVIEW_HTML_CSP);
        reply.header('Cache-Control', 'private, no-store');
        reply.header(
          'Content-Disposition',
          `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(filename)}`
        );
        return reply.type(contentTypeOf(file.mime)).send(stream);
      } catch (err) {
        return itemService.mapServiceError(reply, err, '读取审核文件失败');
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'vaultReviewApprove',
    alias: '藏宝阁审核通过',
    method: 'POST',
    url: '/review/items/:publicId/approve',
    requireLogin: true,
    requirePermission: VAULT_PERMISSIONS.ITEM.REVIEW,
    schema: {
      params: { type: 'object', required: ['publicId'], properties: { publicId: PUBLIC_ID_SCHEMA } },
      body: {
        type: 'object',
        additionalProperties: false,
        properties: { note: { type: 'string', maxLength: 500 } }
      }
    },
    handler: async (request, reply) => {
      try {
        const result = await reviewService.approveItem({
          publicId: request.params.publicId,
          reviewerId: Number(request.state?.user?.userId) || null,
          note: request.body?.note || ''
        });
        await audit(request, 'VAULT_REVIEW_APPROVE', {
          publicId: request.params.publicId,
          title: result?.item?.title || '',
          note: request.body?.note || ''
        });
        return reply.result.success('已通过并公开', result);
      } catch (err) {
        return itemService.mapServiceError(reply, err, '审核通过失败');
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'vaultReviewReject',
    alias: '藏宝阁审核驳回',
    method: 'POST',
    url: '/review/items/:publicId/reject',
    requireLogin: true,
    requirePermission: VAULT_PERMISSIONS.ITEM.REVIEW,
    schema: {
      params: { type: 'object', required: ['publicId'], properties: { publicId: PUBLIC_ID_SCHEMA } },
      body: {
        type: 'object',
        additionalProperties: false,
        required: ['note'],
        properties: { note: { type: 'string', minLength: 1, maxLength: 500 } }
      }
    },
    handler: async (request, reply) => {
      try {
        const result = await reviewService.rejectItem({
          publicId: request.params.publicId,
          reviewerId: Number(request.state?.user?.userId) || null,
          note: request.body?.note || ''
        });
        await audit(request, 'VAULT_REVIEW_REJECT', {
          publicId: request.params.publicId,
          title: result?.item?.title || '',
          note: request.body?.note || ''
        });
        return reply.result.success('已驳回', result);
      } catch (err) {
        return itemService.mapServiceError(reply, err, '驳回失败');
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'vaultReviewReopen',
    alias: '藏宝阁重新待审',
    method: 'POST',
    url: '/review/items/:publicId/reopen',
    requireLogin: true,
    requirePermission: VAULT_PERMISSIONS.ITEM.REVIEW,
    schema: { params: { type: 'object', required: ['publicId'], properties: { publicId: PUBLIC_ID_SCHEMA } } },
    handler: async (request, reply) => {
      try {
        const result = await reviewService.reopenItem({
          publicId: request.params.publicId,
          reviewerId: Number(request.state?.user?.userId) || null
        });
        await audit(request, 'VAULT_REVIEW_REOPEN', {
          publicId: request.params.publicId,
          title: result?.item?.title || ''
        });
        return reply.result.success('已置为待审核', result);
      } catch (err) {
        return itemService.mapServiceError(reply, err, '重新待审失败');
      }
    }
  });
}

export default registerVaultReviewRoutes;

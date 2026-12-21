/**
 * 藏宝阁匿名只读分享（公开端点，无需登录）
 *
 *   GET /api/vault-share/v1/shares/:token                         分享条目只读详情
 *   GET /api/vault-share/v1/shares/:token/files/:role             分享条目文件流（?i= 取第 N 个）
 *   GET /api/vault-share/v1/shares/:token/export?format=md|json   导出 Markdown / JSON（图片默认内嵌）
 *
 * 安全边界：
 *   · 授权能力仅来自高熵 token（32 字节 base64url），DB 只存 sha256；过期/撤销/条目下架即失效；
 *   · 只读，不暴露任何写接口；文件下发沿用 nosniff / 非白名单附件 / HTML 仅显式 `inline=1` + CSP sandbox；
 *   · 响应带 `Referrer-Policy: no-referrer` 与 `X-Robots-Tag: noindex, nofollow`，避免 token 外泄与收录；
 *   · 组级限频降低被枚举/滥用的风险。
 *
 * @author yijiu2025
 * @since 2026-12-21
 */
import path from 'node:path';
import { registerGroupMetadata, registerSecureRoute } from '../../guard.js';
import itemService from '../../../app/vault/services/item.service.js';
import shareService from '../../../app/vault/services/share.service.js';
import { contentTypeOf } from '../../../app/vault/utils/mime.js';

const TOKEN_SCHEMA = { type: 'string', minLength: 20, maxLength: 64, pattern: '^[A-Za-z0-9_-]+$' };
const ROLE_SCHEMA = { type: 'string', minLength: 1, maxLength: 32, pattern: '^[\\u4e00-\\u9fa5A-Za-z0-9_-]+$' };
const FILE_INDEX_SCHEMA = { type: 'integer', minimum: 0, default: 0 };

/** 可内联展示的类型（与 vault 文件路由同一口径；排除 svg） */
const INLINE_MIME = /^(image\/(png|jpeg|webp|gif|avif)|video\/|audio\/|application\/pdf$|text\/plain$)/;

/** HTML 预览 CSP：与前端 iframe sandbox="allow-scripts" 对齐（不透明源） */
const PREVIEW_HTML_CSP = 'sandbox allow-scripts';

/**
 * 统一的分享响应安全头
 * @param {import('fastify').FastifyReply} reply 响应
 * @returns {void}
 */
function setShareHeaders(reply) {
  reply.header('Referrer-Policy', 'no-referrer');
  reply.header('X-Robots-Tag', 'noindex, nofollow');
}

async function registerPublicShareRoutes(fastify) {
  registerGroupMetadata({
    name: 'vaultSharePublic',
    alias: '藏宝阁只读分享（匿名）',
    description: '按分享 token 匿名只读访问公开条目、文件与导出',
    prefix: '/v1',
    enabled: true,
    requireLogin: false,
    rateLimit: { max: 120, timeWindow: '1 minute' }
  });

  registerSecureRoute(fastify, {
    name: 'vaultShareGetDetail',
    alias: '读取分享内容',
    method: 'GET',
    url: '/shares/:token',
    requireLogin: false,
    schema: { params: { type: 'object', required: ['token'], properties: { token: TOKEN_SCHEMA } } },
    handler: async (request, reply) => {
      try {
        setShareHeaders(reply);
        const result = await shareService.getSharedDetail(request.params.token);
        return reply.result.success('获取成功', result);
      } catch (err) {
        return itemService.mapServiceError(reply, err, '读取分享内容失败');
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'vaultShareExport',
    alias: '导出分享内容',
    method: 'GET',
    url: '/shares/:token/export',
    requireLogin: false,
    schema: {
      params: { type: 'object', required: ['token'], properties: { token: TOKEN_SCHEMA } },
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
        setShareHeaders(reply);
        const protocol = request.protocol || 'http';
        const host = request.headers?.host || 'localhost';
        const result = await shareService.exportShared({
          token: request.params.token,
          format: request.query?.format || 'md',
          embedImages: request.query?.embedImages !== '0',
          baseUrl: `${protocol}://${host}`
        });
        return reply.result.success('导出成功', result);
      } catch (err) {
        return itemService.mapServiceError(reply, err, '导出分享内容失败');
      }
    }
  });

  registerSecureRoute(fastify, {
    name: 'vaultShareGetFile',
    alias: '读取分享文件',
    method: 'GET',
    url: '/shares/:token/files/:role',
    requireLogin: false,
    schema: {
      params: {
        type: 'object',
        required: ['token', 'role'],
        properties: { token: TOKEN_SCHEMA, role: ROLE_SCHEMA }
      },
      querystring: {
        type: 'object',
        properties: {
          i: FILE_INDEX_SCHEMA,
          inline: { type: 'string', enum: ['1'] }
        }
      }
    },
    handler: async (request, reply) => {
      try {
        const { file, stream } = await shareService.readSharedFile({
          token: request.params.token,
          role: request.params.role,
          index: request.query?.i ?? 0
        });
        const filename = file.name || path.basename(file.storagePath);
        const previewInline = request.query?.inline === '1' && file.mime === 'text/html';
        const inline = previewInline || INLINE_MIME.test(file.mime);
        setShareHeaders(reply);
        reply.header('X-Content-Type-Options', 'nosniff');
        if (previewInline) reply.header('Content-Security-Policy', PREVIEW_HTML_CSP);
        reply.header('Cache-Control', 'private, no-store');
        reply.header(
          'Content-Disposition',
          `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(filename)}`
        );
        return reply.type(contentTypeOf(file.mime)).send(stream);
      } catch (err) {
        return itemService.mapServiceError(reply, err, '读取分享文件失败');
      }
    }
  });
}

export default registerPublicShareRoutes;

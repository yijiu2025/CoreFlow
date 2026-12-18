/**
 * 藏宝阁入库规范原文
 *
 * `GET /api/vault/v1/ingest-guide` —— 把「怎么整理素材、怎么调 API 上传」的说明书
 * 原样吐出来，方便用户整段粘给任意 AI。
 *
 * 正文由 `vault/docs/ingest-guide.js` 的 `buildIngestGuide({ baseUrl })` 生成
 * （**唯一来源**，本文件不复制正文：文档一旦两处维护，必然一处过期）。
 * 该文件在前端目录（2026-12-13 重构时 `app/vault/docs` 原样迁到 `vault/docs`），
 * 因此从 `src/api/vault/v1/` 出发要回到仓库根再进 `vault/docs/`。
 *
 * 🔴 用**动态** import 而不是静态 import：文档模块与路由并行开发，
 *    若尚未落地，静态 import 会让整个 API 系统加载失败（08-api 直接抛错）。
 *    动态 import + 503 只影响这一个端点。
 *
 * @author yijiu2025
 * @since 2026-12-10
 */
import { registerGroupMetadata, registerSecureRoute } from '../../guard.js';

/**
 * 接口根地址（协议 + Host + `/api/vault/v1`）
 *
 * 🔴 `baseUrl` 的语义是**接口根**，不是站点根：规范正文里全是 `{baseUrl}/items`
 * 这种拼法（见 `vault/docs/ingest-guide.js` 的 `buildIngestGuide`）。传站点根会得到
 * `http://host/items` —— 一份 URL 全错的说明书比没有更糟。
 *
 * @param {import('fastify').FastifyRequest} request 请求
 * @returns {string} 形如 `https://host/api/vault/v1`
 */
function resolveBaseUrl(request) {
  const protocol = request.protocol || 'http';
  const host = request.headers?.host || 'localhost';
  return `${protocol}://${host}/api/vault/v1`;
}

/**
 * 取文档生成器（未落地时返回 null）
 * @returns {Promise<Function|null>} `buildIngestGuide`
 */
async function loadGuideBuilder() {
  try {
    const mod = await import('../../../../vault/docs/ingest-guide.js');
    const build = mod?.buildIngestGuide || mod?.default?.buildIngestGuide;
    return typeof build === 'function' ? build : null;
  } catch {
    return null;
  }
}

async function registerGuideRoutes(fastify) {
  registerGroupMetadata({
    name: 'vaultGuide',
    alias: '藏宝阁入库规范',
    description: '自包含的入库说明书原文（可整段复制给任意 AI）',
    prefix: '/v1',
    enabled: true,
    requireLogin: true
  });

  registerSecureRoute(fastify, {
    name: 'vaultGetIngestGuide',
    alias: '获取入库规范',
    method: 'GET',
    url: '/ingest-guide',
    requireLogin: true,
    schema: {
      querystring: {
        type: 'object',
        properties: {
          /** `text` 直接下发 markdown（方便 curl 存文件），默认 JSON 包裹 */
          format: { type: 'string', enum: ['json', 'text'], default: 'json' }
        }
      }
    },
    handler: async (request, reply) => {
      const build = await loadGuideBuilder();
      if (!build) {
        return reply.result.fail('入库规范尚未就绪（vault/docs/ingest-guide.js 未落地）', null, 503);
      }
      const baseUrl = resolveBaseUrl(request);
      const content = String(build({ baseUrl }) || '');
      if (request.query?.format === 'text') {
        return reply.type('text/markdown; charset=utf-8').send(content);
      }
      return reply.result.success('获取成功', {
        baseUrl,
        content,
        note: 'content 是自包含的 markdown，可整段复制给任意 AI；加 ?format=text 直接取纯文本'
      });
    }
  });
}

export default registerGuideRoutes;

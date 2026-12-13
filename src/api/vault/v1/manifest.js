/**
 * 藏宝阁整库索引
 *
 * `GET /api/vault/v1/manifest` —— 给 AI 一次性摸底：每条资源只要
 * `publicId / templateId / title / summary / tags / roles`，几百条也只有几十 KB。
 *
 * 为什么不复用 `/search`：`/search` 是"找人用的筛选器"（带分页、带 LIKE），
 * manifest 是"让 AI 建立全库心智模型"的快照 —— 分页会逼它反复翻页，
 * 而它的第一轮决策恰恰需要「全都有什么」。
 *
 * 条数上限 `MANIFEST_LIMIT`（2000）；`truncated=true` 时请改用 `/search` 分页。
 *
 * @author yijiu2025
 * @since 2026-12-10
 */
import { registerGroupMetadata, registerSecureRoute } from '../../guard.js';
import itemService from '../../../app/vault/services/item.service.js';

async function registerManifestRoutes(fastify) {
  registerGroupMetadata({
    name: 'vaultManifest',
    alias: '藏宝阁索引',
    description: '整库轻量索引（publicId / templateId / title / summary / tags / roles）',
    prefix: '/v1',
    enabled: true,
    requireLogin: true
  });

  registerSecureRoute(fastify, {
    name: 'vaultGetManifest',
    alias: '获取整库索引',
    method: 'GET',
    url: '/manifest',
    requireLogin: true,
    handler: async (request, reply) => {
      try {
        const viewerId = itemService.requireUserId(request.state?.user);
        const roles = request.state?.user?.roles || [];
        const result = await itemService.manifest({ viewerId, roles });
        return reply.result.success('获取成功', {
          ...result,
          limit: itemService.MANIFEST_LIMIT,
          note: result.truncated
            ? '条目数已达上限，请改用 GET /api/vault/v1/search 分页拉取'
            : '每条资源的取文件入口在 url 上，按 roles 里的 role 拼 /files/{role}'
        });
      } catch (err) {
        return itemService.mapServiceError(reply, err, '获取索引失败');
      }
    }
  });
}

export default registerManifestRoutes;

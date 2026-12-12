/**
 * 藏宝阁库概览
 *
 * `GET /api/vault/v1/catalog` —— 回答「库里有什么」：9 个 kind 的计数（含 0）、
 * 总量（条目 / 文件 / 字节 / 草稿数）、最近更新、集合树。
 *
 * 首页宫格与集合页共用这一个端点：两处各查一次会得到两个不同的"总数"，
 * 而用户只信他看到的那一个。
 *
 * 范围：自己的条目 + 别人的 public 条目（`public` 是唯一的跨用户读通道）。
 *
 * @author yijiu2025
 * @since 2026-12-10
 */
import { registerGroupMetadata, registerSecureRoute } from '../../guard.js';
import { KIND_META, KINDS } from '../../../app/vault/utils/kind.js';
import itemService from '../../../app/vault/services/item.service.js';
import collectionService from '../../../app/vault/services/collection.service.js';

async function registerCatalogRoutes(fastify) {
  registerGroupMetadata({
    name: 'vaultCatalog',
    alias: '藏宝阁库概览',
    description: '品类计数、总量、最近更新与集合树',
    prefix: '/v1',
    enabled: true,
    requireLogin: true
  });

  registerSecureRoute(fastify, {
    name: 'vaultGetCatalog',
    alias: '获取库概览',
    method: 'GET',
    url: '/catalog',
    requireLogin: true,
    schema: {
      querystring: {
        type: 'object',
        properties: {
          recentLimit: { type: 'integer', minimum: 1, maximum: 30, default: 8 }
        }
      }
    },
    handler: async (request, reply) => {
      try {
        const ownerId = itemService.requireUserId(request.state?.user);
        const recentLimit = Number(request.query?.recentLimit) || 8;
        const catalog = await itemService.catalog({ ownerId, recentLimit });
        const collections = await collectionService.tree({ ownerId });

        // 9 个 kind 全列（计数 0 也要出现：首页宫格是固定九宫格，少一格会让人以为缺功能）
        const kinds = KINDS.map(key => ({
          key,
          label: KIND_META[key]?.label || key,
          description: KIND_META[key]?.description || '',
          count: catalog.kindCounts[key] || 0
        }));

        return reply.result.success('获取成功', {
          kinds,
          totals: catalog.totals,
          recent: catalog.recent,
          // 标签云：按使用次数倒序。库页的标签筛选全靠它，不发就是整块消失
          tags: catalog.tags || [],
          collections
        });
      } catch (err) {
        return itemService.mapServiceError(reply, err, '获取库概览失败');
      }
    }
  });
}

export default registerCatalogRoutes;

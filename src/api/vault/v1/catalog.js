/**
 * 藏宝阁库概览
 *
 * `GET /api/vault/v1/catalog` —— 回答「库里有什么」：按 template 的计数（模板即类别）、
 * 总量（条目 / 文件 / 字节）、最近更新、集合树。
 *
 * 首页宫格与集合页共用这一个端点：两处各查一次会得到两个不同的"总数"，
 * 而用户只信他看到的那一个。
 *
 * 范围（§11）：按 visibility + IAM 会员角色分层，统计的是当前用户可见的那些条目。
 *
 * @author yijiu2025
 * @since 2026-12-13（模板即类别）
 */
import { registerGroupMetadata, registerSecureRoute } from '../../guard.js';
import itemService from '../../../app/vault/services/item.service.js';
import collectionService from '../../../app/vault/services/collection.service.js';
import templateDao from '../../../app/vault/dao/template.dao.js';

async function registerCatalogRoutes(fastify) {
  registerGroupMetadata({
    name: 'vaultCatalog',
    alias: '藏宝阁库概览',
    description: '模板计数、总量、最近更新与集合树',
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
        const viewerId = itemService.requireUserId(request.state?.user);
        const roles = request.state?.user?.roles || [];
        const recentLimit = Number(request.query?.recentLimit) || 8;
        const catalog = await itemService.catalog({ viewerId, roles, recentLimit });
        const collections = await collectionService.tree({ ownerId: viewerId });

        // 模板即类别：对每个启用的模板给出计数（含 0），供首页宫格 / 分类筛选展示。
        // templateCounts 的 key 是模板数字 id，需 join 模板表拿 code/name/category。
        let templateRows = [];
        try {
          templateRows = (await templateDao.listAll()).filter(t => t.enabled !== false && !t.deletedAt);
        } catch {
          // 模板表未迁移时降级为空：计数块消失但不拖垮库页
        }
        const templates = templateRows.map(t => ({
          id: Number(t.id),
          code: t.code,
          category: t.category,
          name: t.name,
          count: Number(catalog.templateCounts?.[Number(t.id)] || 0)
        }));

        return reply.result.success('获取成功', {
          templates,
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

/**
 * 藏宝阁库概览状态
 *
 * `GET /api/vault/v1/catalog` —— 只返回「库里有多少」的状态统计条 `totals`。
 * 集合树走独立 `GET /collections`；模板清单走 `GET /templates`（前端模板 store）。
 *
 * 🔴 上亿条目下的性能契约：本端点**不扫 vault_items 全表**。统计数字来自后台预聚合的
 *    `vault_catalog_snapshot`（单行），请求期只读这一行，O(1)。快照由 scheduler 每小时重算。
 *
 * 🔴 可见性分层不退化：快照按 public/vip/admin 三档各存一份，这里按当前会话角色
 *    选一档返回（复用 access.service#viewerTier 的同一套角色语义）。
 *
 * @author yijiu2025
 * @since 2026-12-14（快照驱动）
 */
import { registerGroupMetadata, registerSecureRoute } from '../../guard.js';
import itemService from '../../../app/vault/services/item.service.js';
import catalogSnapshot from '../../../app/vault/services/catalog-snapshot.service.js';
import { viewerTier } from '../../../app/vault/services/access.service.js';

async function registerCatalogRoutes(fastify) {
  registerGroupMetadata({
    name: 'vaultCatalog',
    alias: '藏宝阁库概览',
    description: '库状态统计条（读预聚合快照）',
    prefix: '/v1',
    enabled: true,
    requireLogin: true
  });

  registerSecureRoute(fastify, {
    name: 'vaultGetCatalog',
    alias: '获取库状态',
    method: 'GET',
    url: '/catalog',
    requireLogin: true,
    handler: async (request, reply) => {
      try {
        const roles = request.state?.user?.roles || [];
        const tier = viewerTier(roles);
        const snapshot = (await catalogSnapshot.read()) || {};
        return reply.result.success('获取成功', {
          totals: snapshot.totals?.[tier] || { items: 0, unfiled: 0 }
        });
      } catch (err) {
        return itemService.mapServiceError(reply, err, '获取库状态失败');
      }
    }
  });
}

export default registerCatalogRoutes;

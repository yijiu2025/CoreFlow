/**
 * 藏宝阁权威枚举
 *
 * `GET /api/vault/v1/taxonomy` —— **AI 的第一步**：拿到可用 role（由积木 file_slots 聚合）、
 * vars 参数契约、写入流程与限制（§6：kind / axes.kind 已删除，类别改由 /templates 承载；
 * role 也不再有固定闭集，而是 DB 积木定义）。
 *
 * @author yijiu2025
 * @since 2026-12-13（去 kind）
 */
import { registerGroupMetadata, registerSecureRoute } from '../../guard.js';
import taxonomyService from '../../../app/vault/services/taxonomy.service.js';

async function registerTaxonomyRoutes(fastify) {
  registerGroupMetadata({
    name: 'vaultTaxonomy',
    alias: '藏宝阁枚举',
    description: 'role 契约（由积木 file_slots 定义）、vars 契约、写入流程与限制（类别见 /templates）',
    prefix: '/v1',
    enabled: true,
    requireLogin: true
  });

  registerSecureRoute(fastify, {
    name: 'vaultGetTaxonomy',
    alias: '获取角色与写入契约枚举',
    method: 'GET',
    url: '/taxonomy',
    requireLogin: true,
    handler: async (request, reply) => {
      return reply.result.success('获取成功', await taxonomyService.buildTaxonomy());
    }
  });
}

export default registerTaxonomyRoutes;

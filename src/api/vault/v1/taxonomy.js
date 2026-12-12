/**
 * 藏宝阁权威枚举
 *
 * `GET /api/vault/v1/taxonomy` —— **AI 的第一步**：拿到 kind / role 两套闭集、
 * 每个 kind 的必需 role 分组、meta 专属字段与 vars 参数契约，再决定怎么检索、怎么入库。
 *
 * 本端点只读、无参、对每个登录用户返回同一份内容（枚举是代码常量，不随用户变化），
 * 所以不做任何归属判据 —— 它不接触任何库数据。
 *
 * @author yijiu2025
 * @since 2026-12-10
 */
import { registerGroupMetadata, registerSecureRoute } from '../../guard.js';
import taxonomyService from '../../../app/vault/services/taxonomy.service.js';

async function registerTaxonomyRoutes(fastify) {
  registerGroupMetadata({
    name: 'vaultTaxonomy',
    alias: '藏宝阁枚举',
    description: 'kind / role 闭集、必需 role 分组、meta 字段与 vars 契约、写入流程',
    prefix: '/v1',
    enabled: true,
    requireLogin: true
  });

  registerSecureRoute(fastify, {
    name: 'vaultGetTaxonomy',
    alias: '获取品类与角色枚举',
    method: 'GET',
    url: '/taxonomy',
    requireLogin: true,
    handler: async (request, reply) => {
      return reply.result.success('获取成功', taxonomyService.buildTaxonomy());
    }
  });
}

export default registerTaxonomyRoutes;

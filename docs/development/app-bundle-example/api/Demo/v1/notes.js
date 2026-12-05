/**
 * 示例路由（最小骨架）
 *
 * 真实项目按 docs/development/api-routes.md 补 DAO / service，
 * 路由层不直接碰模型（app.db 只在 loader 期可用）。
 *
 * 🔴 顶层目录名 Demo 必须等于 manifest.apiSystems 里的值，否则校验拒包。
 *
 * @author yijiu2025
 * @since 2026-12-04
 */
import { registerGroupMetadata, registerSecureRoute } from '../../guard.js';

async function registerDemoRoutes(fastify) {
  registerGroupMetadata({
    name: 'note',
    description: '示例笔记',
    prefix: '/v1',
    requireLogin: true
  });

  registerSecureRoute(fastify, {
    name: 'listDemoNotes',
    alias: '获取示例笔记',
    method: 'GET',
    url: '/notes',
    requireLogin: true,
    handler: async (request, reply) => reply.result.success('获取成功', [])
  });
}

export default registerDemoRoutes;

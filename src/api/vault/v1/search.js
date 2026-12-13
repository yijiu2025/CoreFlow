/**
 * 藏宝阁检索
 *
 * `GET /api/vault/v1/search?q=&templateId=&collection=&tags=&visibility=&page=&pageSize=&mine=`
 *
 * 检索靠 `search_text`（title + summary + tags + 积木文本字段白名单扁平化）做 LIKE。
 * 类别过滤用 `templateId`（模板即类别，逗号分隔多选），不再是 kind 闭集。
 *
 * 范围（§11）：按 `visibility` + IAM 会员角色分层；`mine=1` 只看自己创建的条目。
 *
 * @author yijiu2025
 * @since 2026-12-13（模板即类别）
 */
import { registerGroupMetadata, registerSecureRoute } from '../../guard.js';
import itemService from '../../../app/vault/services/item.service.js';

async function registerSearchRoutes(fastify) {
  registerGroupMetadata({
    name: 'vaultSearch',
    alias: '藏宝阁检索',
    description: '按关键词 / 模板 / 集合 / 标签 / 可见性检索资源',
    prefix: '/v1',
    enabled: true,
    requireLogin: true
  });

  registerSecureRoute(fastify, {
    name: 'vaultSearchItems',
    alias: '检索资源',
    method: 'GET',
    url: '/search',
    requireLogin: true,
    schema: {
      querystring: {
        type: 'object',
        properties: {
          q: { type: 'string', maxLength: 200 },
          /*
           * 模板 id（模板即类别），单个或逗号分隔的多个（item.service 侧按 Op.in 处理）。
           * 上限按"每个 id 12 字符 × 20 个"留余量，真正的合法性由服务层校验。
           */
          templateId: { type: 'string', maxLength: 256 },
          /*
           * 单个集合 id、`none`，或**逗号分隔的多个 id**（前端选中一级分类时会把整棵子树
           * 展开成一串传过来，`item.service` 侧按 `Op.in` 处理，上限 200 个）。
           * 🔴 别按"单个 id"卡 24：6 个 3 位 id 就已经 23 字符，第七个直接 400，
           *    而 400 发生在 schema 校验阶段 —— 服务层的分片逻辑一行都跑不到。
           */
          collection: { type: 'string', maxLength: 4096 },
          /*
           * 逗号分隔（`a,b`）；也接受重复的同名参数。
           *
           * 🔴 条数上限是**防**的，不是限制功能：库页的标签云最多也就几十个标签，
           *    20 个足够正常筛选。不设上限等于把「N 次 LIKE」的 N 交给调用方决定 ——
           *    传几千个标签，服务层就展开成几千个 LIKE，一个请求能把库打满。
           *    数组形态按 `maxItems: 20` 卡条数；字符串形态（逗号分隔）没有 items 语义，
           *    按 20 个 × 41 字符（单个 40 + 逗号）留余量，卡到 1024。
           */
          tags: {
            type: ['string', 'array'],
            items: { type: 'string', maxLength: 40 },
            maxItems: 20,
            maxLength: 1024
          },
          visibility: { type: 'string', enum: ['public', 'vip_only', 'admin_only'] },
          mine: { type: 'string', enum: ['1', '0'] },
          /**
           * 排序：`featured` = 精选（按访问量降序，同热度按更新时间）；缺省按更新时间。
           * 侧栏「精选」菜单走 featured，不再有「全部资源」这个顶层菜单。
           */
          sort: { type: 'string', enum: ['featured', 'recent'] },
          page: { type: 'integer', minimum: 1, default: 1 },
          pageSize: { type: 'integer', minimum: 1, maximum: 100, default: 20 }
        }
      }
    },
    handler: async (request, reply) => {
      try {
        const viewerId = itemService.requireUserId(request.state?.user);
        const roles = request.state?.user?.roles || [];
        const filter = { ...request.query, mine: request.query?.mine === '1' };
        const result = await itemService.search({ viewerId, roles, filter });
        return reply.result.paginated(result.rows, result.total, result.page, result.pageSize);
      } catch (err) {
        return itemService.mapServiceError(reply, err, '检索失败');
      }
    }
  });
}

export default registerSearchRoutes;

/**
 * 藏宝阁检索
 *
 * `GET /api/vault/v1/search?q=&kind=&collection=&tags=&visibility=&status=&page=&pageSize=&mine=`
 *
 * 检索靠 `search_text`（title + summary + tags + meta 扁平化）做 LIKE ——
 * 见 `services/item.service.js` 的 `buildSearchText` 注释：不分词、不建全文索引，
 * 因此 **summary 写得好不好直接决定搜不搜得到**，这也是 `/taxonomy` 反复强调它的原因。
 *
 * 范围：自己的全部 + 别人的 public；`visibility=private` 只看自己的私有条目。
 *
 * @author yijiu2025
 * @since 2026-12-10
 */
import { registerGroupMetadata, registerSecureRoute } from '../../guard.js';
import itemService from '../../../app/vault/services/item.service.js';

async function registerSearchRoutes(fastify) {
  registerGroupMetadata({
    name: 'vaultSearch',
    alias: '藏宝阁检索',
    description: '按关键词 / 品类 / 集合 / 标签 / 可见性检索资源',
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
           * 单个品类，或**逗号分隔的多个品类**（库页的品类胶囊是多选，`item.service`
           * 侧按 `Op.in` 处理）。
           *
           * 🔴 别按"单个品类"卡 24（那是 `vault_item.kind` 的列宽，不是这个参数的宽度）：
           *    9 个品类拼起来 64 字符，卡 24 会让"选两个以上品类"直接 400，而 400 发生在
           *    schema 校验阶段 —— 服务层一行都跑不到，前端只看到
           *    `must not have more than 24 characters` 这么一句与品类毫无关系的话。
           *    上限按"每个品类 16 字符 × 16 个"留足余量，真正的合法性由服务层校验。
           */
          kind: { type: 'string', maxLength: 256 },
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
          visibility: { type: 'string', enum: ['private', 'public'] },
          status: { type: 'string', enum: ['draft', 'ready', 'archived'] },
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
        const ownerId = itemService.requireUserId(request.state?.user);
        const filter = { ...request.query, mine: request.query?.mine === '1' };
        const result = await itemService.search({ ownerId, filter });
        return reply.result.paginated(result.rows, result.total, result.page, result.pageSize);
      } catch (err) {
        return itemService.mapServiceError(reply, err, '检索失败');
      }
    }
  });
}

export default registerSearchRoutes;

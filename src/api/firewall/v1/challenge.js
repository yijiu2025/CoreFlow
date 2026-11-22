/**
 * 人机挑战路由
 *
 * POST /api/firewall/v1/challenge/issue  — 为 Vue 挑战页签发一份挑战（JSON）
 * POST /api/firewall/v1/challenge/verify — 提交验证结果
 *
 * 业务逻辑在框架层：framework/ingress/firewall/challenge/service.js（issueChallenge / verifyChallenge）。
 * 2026-11-22：firewall 应用目录已移除，但框架防火墙仍在发 428 挑战 —— 这两个端点缺失
 * 会让挑战永远解不开（404 = 死锁），因此路由作为薄壳保留在这里，只做 HTTP 编排。
 *
 * @author yijiu2025
 * @since 2026-08-17
 * @since 2026-11-03 新增 issue：前端 Vue 挑战页需要的 JSON 签发入口（内置 HTML 模板仍保留）
 */
import { registerGroupMetadata, registerSecureRoute } from '../../guard.js';
import { issueChallenge, verifyChallenge } from '../../../framework/ingress/firewall/challenge/index.js';

async function registerChallengeRoutes(fastify) {
  registerGroupMetadata({
    name: 'challenge',
    alias: '人机验证模块',
    description: '负责浏览器挑战（Bot Challenge）的签发与验证，防止自动化脚本攻击。',
    prefix: '/v1/challenge',
    enabled: true,
    requireLogin: false, // 挑战验证本身不需要登录
    allowIps: [],
    allowRoles: []
  });

  /**
   * POST /api/firewall/v1/challenge/issue — 为 Vue 挑战页签发挑战
   *
   * 免登录、独立限频：每签一次都是一次 Redis 写入（载荷 TTL 300s），
   * 必须自己成桶，否则被刷就把 Redis 当写放大用。10 次/分钟对正常用户绰绰有余
   * （一次验证只需要 1 份载荷，失败重试也远低于这个量）。
   */
  registerSecureRoute(fastify, {
    name: 'issue',
    alias: '签发挑战',
    method: 'POST',
    url: '/issue',
    config: {
      rateLimit: { max: 10, timeWindow: '1 minute', groupId: 'challenge-issue' },
      // 本端点的 403 是**正常业务语义**（非挑战态 / 载荷过期 / 上下文不匹配），
      // 页面失败会自动重试 → 不该被扫描陷阱当成「路径爆破」累计。
      // 与 defense.safePaths 的 /api/firewall/ 前缀是两层：前缀管「没有路由的 404」，
      // 这条声明随路由走（改名 / 换前缀都不会漏）。
      //
      // `challengeSurface`：声明「本路由属于挑战接口」。防火墙据此让它在**任何状态下**
      // 都无条件可达（否则挑战态下的请求连"签发"都拿不到 → 挑战永远解不开 = 死锁）。
      // 这两个字段在同一个对象里，URL 和声明物理上无法漂移。
      firewall: { skipScanTrap: true, challengeSurface: true }
    },
    requireLogin: false,
    schema: {
      // 无入参：绑定上下文一律由服务端从请求本身取（IP / 指纹 / 设备 ID），
      // 绝不能让客户端"指定"绑定维度，否则挑战可以跨上下文复用。
      body: { type: 'object', properties: {}, additionalProperties: true }
    },
    handler: async (request, reply) => {
      const result = await issueChallenge(request);
      if (!result.ok) {
        return reply.code(result.statusCode).send({ ok: false, reason: result.reason });
      }
      return result;
    }
  });

  /**
   * POST /api/firewall/v1/challenge/verify — 提交验证结果
   */
  registerSecureRoute(fastify, {
    name: 'verify',
    alias: '提交验证结果',
    method: 'POST',
    url: '/verify',
    // 防滥用：该端点公开且会消耗凭证/CPU，按 IP+用户维度独立计数（groupId 与其它端点隔离）
    config: {
      rateLimit: { max: 20, timeWindow: '1 minute', groupId: 'challenge-verify' },
      // 同 issue：验签失败的 403 属正常语义（Expired / Mismatch / Invalid Proof），
      // 且本路由必须无条件可达（`challengeSurface`，见 issue 处注释）。
      firewall: { skipScanTrap: true, challengeSurface: true }
    },
    // 本组必须保持免登录：被挑战的请求正是**尚未通过验证**的请求，
    // 若这里要求登录，挑战就永远解不开（见 docs/AUDIT-REPORT-2026-09-15.md 🔴-1）。
    // system 级 requireLogin 已改为 false，本组的声明因此才真正生效。
    requireLogin: false,
    schema: {
      body: {
        type: 'object',
        // 两种形状二选一，取决于**后端配的 provider**：
        //   · pow（默认）            → { challengeId, answer }
        //   · turnstile/hcaptcha/google → { token }
        // 用 anyOf 而不是 required 列表：同一份契约要同时容纳两种 provider，
        // 而"到底该是哪种"由服务端配置决定，路由层无从预知。
        anyOf: [{ required: ['challengeId', 'answer'] }, { required: ['token'] }],
        properties: {
          challengeId: { type: 'string', pattern: '^[0-9a-f]{32}$' },
          answer: { type: 'string', minLength: 1, maxLength: 10 },
          // 第三方 provider 的验证 token（Turnstile 约 2KB，给 4KB 余量）
          token: { type: 'string', minLength: 1, maxLength: 4096 },
          // 客户端上报的本机求解耗时（毫秒）：**只进统计**，不参与任何判定。
          // 上限 10 分钟只是防脏数据把分位数拉爆（难度 5 在低端机上也不过几秒）。
          solveMs: { type: 'integer', minimum: 0, maximum: 600000 }
        }
      }
    },
    handler: async (request, reply) => {
      const result = await verifyChallenge(request, reply);
      if (!result.ok) {
        return reply.code(result.statusCode).send({ ok: false, reason: result.reason });
      }
      // 原样返回服务结果，不做字段白名单：之前手写成 `{ ok: true }` 把
      // `passTtlSec` / `scope` 吞掉了（匿名 120s / 登录 1800s 的档位前端拿不到，
      // 卡片只能显示"正在返回"而说不出几分钟有效）。单测直接调 service ，
      // 因此没抓到这条"服务对、线上不对"的链路断裂 —— 现在有 route 级用例覆盖。
      return result;
    }
  });
}

export default registerChallengeRoutes;

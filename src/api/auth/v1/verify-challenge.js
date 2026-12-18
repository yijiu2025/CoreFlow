/**
 * 风险验证 API
 *
 * POST /api/auth/v1/verify-challenge — 完成人机验证，确认 verify token
 *   header: x-verify-token: <风险响应里返回的 verifyToken>
 *   body:   { captchaKey?: string }  可选叠加图形验证码（更严格场景）
 *
 * 验证通过后写 Redis 已验证标记（30 分钟免验），前端可重发原被拦请求。
 *
 * @author yijiu2025
 * @since 2026-08-23
 */
import { registerGroupMetadata, registerSecureRoute } from '../../guard.js';
import {
  getSession,
  confirmVerifyToken,
  updateSessionBaseline,
  getSessionTokenDevice,
  getDeviceId,
  computeDeviceFingerprint,
  registerRiskVerifyUrl
} from '../../../framework/security/auth/index.js';
import { createLogger } from '../../../framework/support/log/index.js';

const log = createLogger('api.auth.v1.verify-challenge');

async function registerVerifyChallengeRoutes(fastify) {
  registerGroupMetadata({
    name: 'authVerify',
    alias: '风险验证',
    description: '设备指纹变更后的人机验证',
    prefix: '/v1',
    enabled: true,
    requireLogin: false // 验证端点不强制登录（但需 verify token）
  });

  const verifyRoute = registerSecureRoute(fastify, {
    name: 'verifyChallenge',
    alias: '完成风险验证',
    method: 'POST',
    url: '/verify-challenge',
    requireLogin: true, // 需登录态（verify token 绑定 userId）
    riskExempt: true, // 人机验证端点自身不能被风险拦截（拦了自己就永远验不完）
    config: {
      rateLimit: { max: 10, timeWindow: '1 minute' },
      // 🔴 防火墙也要放行：挑战态下本端点是「403+__risk__ 解套」的唯一出口，
      // 自己被 428 拦掉的话，issue 会一直 403，挑战页永远过不去（2026-12-04 死锁）。
      // 判据见 pipeline.js 的 isRiskVerifyApiUrl；无条件可达只跳过启发式检测，
      // 一次性 token + 登录态 + 归属校验仍是硬要求。
      firewall: { skipScanTrap: true, riskVerifySurface: true }
    },
    handler: async (request, reply) => {
      const verifyToken = request.headers['x-verify-token'];
      if (!verifyToken) {
        return reply.result.fail('缺少 x-verify-token 头', null, 400);
      }

      /*
       * 会话归属（与 logout 同口径）：
       *
       * `/api/auth` 是共享系统（system.json 不声明 `app_id`），插件按候选表
       * 「裸 sid + 请求里实际存在的所有 sid_*（按名字排序）」取第一个签名有效的。
       * 浏览器同时握着 `sid_admin` 与 `sid_vault` 时，字典序靠前的 `sid_admin` 先命中 ——
       * 于是 vault 弹出验证后，确认的是 admin 会话、更新的是 admin 基准，
       * 续期还写回 `Set-Cookie: sid_admin=...`。
       *
       * 调用方带 `app`（body 或 query）时，按该应用精确取会话（只认 `sid_<app>` + 裸 sid）；
       * 不带时回落插件已解出的 `request.state.user`（兼容旧调用）。
       */
      const appHint = String(request.body?.app ?? request.query?.app ?? '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_-]/g, '');

      let user = request.state?.user || null;
      if (appHint) {
        const scoped = await getSession({ cookies: request.cookies, reply, appId: appHint });
        user = scoped
          ? {
              userId: scoped.userId,
              uid: scoped.uid,
              sessionId: scoped.sessionId,
              appId: scoped.appId || appHint
            }
          : null;
      }

      if (!user?.userId) {
        return reply.result.fail('登录态缺失，请重新登录', null, 401);
      }

      // 归属校验：token 必须签发自当前用户 + 当前会话/应用，防跨用户、跨会话消费
      const ok = await confirmVerifyToken(String(verifyToken), {
        userId: user.userId,
        sessionId: user.sessionId,
        appId: user.appId || appHint || null
      });
      if (!ok) {
        return reply.result.fail('验证令牌无效或已过期，请重新触发验证', null, 400);
      }

      // 验证通过后：把当前请求的新环境（device_id/IP/UA/指纹）更新成基准
      // 这样后续请求不再报"指纹变了"，Redis session + DB session_tokens 同步更新
      const sessionId = user.sessionId;
      if (sessionId) {
        try {
          // 必须与认证钩子同参恢复登录链身份：客户端 ID 丢失时（触发本次验证的典型场景）
          // 若此处退化为服务端随机生成，基准会漂移到一次性随机 ID——免验标记按该 ID 记，
          // 下次请求恢复回链上真实身份后标记必然失配 → 反复弹验证死循环
          const deviceId = await getDeviceId(request, {
            loadFromDb: () => getSessionTokenDevice(sessionId)
          });
          const fingerprint = computeDeviceFingerprint({
            deviceId,
            userAgent: request.headers['user-agent'] || '',
            uid: user.uid
          });
          await updateSessionBaseline(sessionId, {
            deviceId,
            deviceFingerprint: fingerprint,
            ip: request.ip,
            userAgent: request.headers['user-agent'] || ''
          });
        } catch (err) {
          // 基准更新失败不影响验证通过本身（已写免验标记 30 分钟）
          log.warn('[verify-challenge] 更新基准失败:', err);
        }
      }

      return reply.result.success('验证通过，30 分钟内免验', { verified: true });
    }
  });

  // 🔴 把解析后的真实完整 URL（system.json.prefix + /v1 + /verify-challenge）回填给
  // 风险模块：detectSessionRisk 的 verify.url 兜底由此而来，前缀怎么改都不失联。
  // 此前硬编码 '/api/auth/v1/verify-challenge'，system 前缀一变前端就会拿到 404 的验证地址。
  registerRiskVerifyUrl(verifyRoute.fullUrl);
}

export default registerVerifyChallengeRoutes;

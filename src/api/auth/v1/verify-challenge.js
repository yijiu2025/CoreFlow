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
import { confirmVerifyToken } from '../../../framework/security/auth/index.js';
import { updateSessionBaseline, getSessionTokenDevice } from '../../../framework/security/auth/index.js';
import { getDeviceId, computeDeviceFingerprint } from '../../../framework/security/auth/index.js';
import { registerRiskVerifyUrl } from '../../../framework/security/auth/index.js';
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

      const user = request.state?.user;
      if (!user?.userId) {
        return reply.result.fail('登录态缺失，请重新登录', null, 401);
      }

      // 归属校验：token 必须签发自当前用户，防止跨用户消费他人验证 token
      const ok = await confirmVerifyToken(String(verifyToken), { userId: user.userId });
      if (!ok) {
        return reply.result.fail('验证令牌无效或已过期，请重新触发验证', null, 400);
      }

      // 验证通过后：把当前请求的新环境（device_id/IP/UA/指纹）更新成基准
      // 这样后续请求不再报"指纹变了"，Redis session + DB session_tokens 同步更新
      const sessionId = user?.sessionId;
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

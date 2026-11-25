/**
 * 授权路由
 *
 * GET  /authorize         — 授权请求入口
 * POST /authorize/login   — 用户登录验证
 * POST /authorize/consent — 用户授权确认
 *
 * 业务逻辑见 app/oauth21/services/authorization.service.js
 * （handleAuthorize / handleAuthorizeLogin / handleAuthorizeConsent）。
 *
 * @author yijiu2025
 * @since 2026-08-17
 */
import { registerSecureRoute } from '../../../guard.js';
import { AuthorizationService } from '../../../../app/oauth21/services/authorization.service.js';
import { authorizeLoginSchema, authorizeConsentSchema } from '../schemas/authorize.js';
import { triggerAppAuthorizationNotice } from '../../../notice/v1/triggers.js';

const authService = new AuthorizationService();

/**
 * 注册授权路由
 */
function registerAuthorizeRoutes(fastify, sessionStore) {
  // GET /authorize — 授权请求入口
  registerSecureRoute(fastify, {
    name: 'authorize',
    alias: '授权请求入口',
    method: 'GET',
    url: '/authorize',
    handler: (request, reply) => authService.handleAuthorize(request, reply, sessionStore)
  });

  // POST /authorize/login — 用户登录验证
  //
  // `credentialRoute: true` 不能少：这条路由校验 username/password（失败返 401），
  // 与 `/login` 是同一类「消费凭证」的端点。旧版靠路径正则的 `$` 后缀匹配侥幸覆盖到了它，
  // 但那是巧合 —— 改成路由声明后这里是显式的（见 `login.js` 头注释）。
  registerSecureRoute(fastify, {
    name: 'authorizeLogin',
    alias: '授权登录验证',
    method: 'POST',
    url: '/authorize/login',
    schema: authorizeLoginSchema,
    // 🔴 `rateLimit` 不能省（2026-11-08）：本端点**不要求图形验证码**，
    // 而全局限流默认关闭（defense.enableRateLimit=false），端点级声明是唯一的计数入口。
    // 没有它 + 不查账号锁定 = 一条不限速的密码爆破通道（见 service 侧的 isAccountLocked）。
    config: {
      firewall: { credentialRoute: true },
      rateLimit: { max: 10, timeWindow: '1 minute', groupId: 'authorize-login' }
    },
    handler: (request, reply) => authService.handleAuthorizeLogin(request, reply, sessionStore)
  });

  // POST /authorize/consent — 用户授权确认
  //
  // 先取 session（service 成功后会删掉它），成功后按被授权 app 发一封欢迎邮件。
  // 这一步只属于 API 编排层：oauth21 app 不得 import notice app（app-isolation 约定）。
  registerSecureRoute(fastify, {
    name: 'authorizeConsent',
    alias: '授权确认',
    method: 'POST',
    url: '/authorize/consent',
    schema: authorizeConsentSchema,
    handler: async (request, reply) => {
      let session = null;
      if (request.body?.action === 'approve') {
        try {
          session = await sessionStore.get(request.body.sessionId);
        } catch {
          /* 取 session 只为附加通知；失败交给 service 正常处理，不在这里改变授权结果 */
        }
      }
      const result = await authService.handleAuthorizeConsent(request, reply, sessionStore);
      if (session?.uid && session.client?.client_id) {
        await triggerAppAuthorizationNotice({
          uid: session.uid,
          appId: session.client.client_id,
          app: session.client.client_name || session.client.client_id
        });
      }
      return result;
    }
  });
}

export default registerAuthorizeRoutes;

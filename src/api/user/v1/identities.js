/**
 * 个人第三方账号绑定路由（**除回调外全部要求登录**）
 *
 * GET    /user/v1/identities                       — 我的绑定列表 + 可绑定 provider 清单
 * POST   /user/v1/identities/:provider/authorize    — 发起绑定（返回对方授权地址）
 * DELETE /user/v1/identities/:id                    — 解绑（只能解绑自己的；唯一登录方式会被拒绝）
 *
 * 个人数据按 `request.state.user.userId` 过滤，不接受参数里的 userId。
 *
 * 🔴 回调不在本文件：它必须**公开**（浏览器 302 过来没有 Authorization 头），
 *    而本分组声明了 `requireLogin: true` —— 守卫是三级独立判定、只收紧不放松，
 *    同组内写 `requireLogin: false` 松不开。公开端点只能在独立分组里，
 *    见 `identity-callback.js` 的头注释。
 *
 * @author yijiu2025
 * @since 2026-11-22
 */
import { registerGroupMetadata, registerSecureRoute } from '../../guard.js';
import identityService, { IdentityServiceError } from '../../../app/user/services/identity.service.js';
import identityOAuthService from '../../../app/user/services/identity-oauth.service.js';
import { isInteractiveSessionUser } from '../../../framework/security/auth/index.js';

/**
 * 当前登录用户的数字主键
 *
 * @param {object} request Fastify 请求
 * @returns {number|null} 用户 ID
 */
function currentUserId(request) {
  const user = request.state?.user;
  if (!user?.sub) return null;
  const id = Number(user.userId);
  return Number.isInteger(id) && id > 0 ? id : null;
}

async function registerIdentityRoutes(fastify) {
  registerGroupMetadata({
    name: 'userIdentities',
    alias: '第三方账号',
    description: '第三方账号绑定：查看、发起绑定、解绑',
    prefix: '/v1',
    enabled: true,
    requireLogin: true
  });

  /**
   * GET /user/v1/identities
   * 我的绑定列表 + 可绑定 provider（未接入/未配置的带原因）
   */
  registerSecureRoute(fastify, {
    name: 'listMyIdentities',
    alias: '获取我的第三方绑定',
    method: 'GET',
    url: '/identities',
    requireLogin: true,
    handler: async (request, reply) => {
      if (!isInteractiveSessionUser(request.state?.user)) {
        return reply.code(403).send({ code: 403, message: '该接口仅支持浏览器登录会话，请登录后操作', data: null });
      }
      const userId = currentUserId(request);
      if (!userId) {
        return reply.code(401).send({ code: 401, message: '当前凭证没有用户身份，请用账号登录后操作', data: null });
      }

      const data = await identityService.list(userId);
      return reply.result.success('获取成功', data);
    }
  });

  /**
   * POST /user/v1/identities/:provider/authorize
   * 发起绑定：返回第三方授权地址（前端弹窗打开它）
   *
   * provider 未接入或未配置客户端时返回 400 + 原因 —— 与清单接口的 `available` 同源，
   * 页面置灰和后端拒绝不会出现"一个说能一个说不能"。
   */
  registerSecureRoute(fastify, {
    name: 'authorizeIdentityBind',
    alias: '发起第三方账号绑定',
    method: 'POST',
    url: '/identities/:provider/authorize',
    requireLogin: true,
    config: {
      // 每次点"绑定"写一条 state，限频防刷（正常用户远到不了这个量）
      rateLimit: { max: 20, timeWindow: '1 minute' }
    },
    handler: async (request, reply) => {
      if (!isInteractiveSessionUser(request.state?.user)) {
        return reply.code(403).send({ code: 403, message: '该接口仅支持浏览器登录会话，请登录后操作', data: null });
      }
      const userId = currentUserId(request);
      if (!userId) {
        return reply.code(401).send({ code: 401, message: '当前凭证没有用户身份，请用账号登录后操作', data: null });
      }

      try {
        const data = await identityOAuthService.authorize({
          userId,
          provider: String(request.params?.provider || ''),
          request
        });
        return reply.result.success('正在跳转授权', data);
      } catch (err) {
        if (err instanceof IdentityServiceError) {
          return reply.code(err.statusCode).send({ code: err.statusCode, message: err.message, data: null });
        }
        throw err;
      }
    }
  });

  /**
   * DELETE /user/v1/identities/:id
   * 解绑第三方账号
   */
  registerSecureRoute(fastify, {
    name: 'unbindMyIdentity',
    alias: '解绑我的第三方账号',
    method: 'DELETE',
    url: '/identities/:id',
    requireLogin: true,
    handler: async (request, reply) => {
      if (!isInteractiveSessionUser(request.state?.user)) {
        return reply.code(403).send({ code: 403, message: '该接口仅支持浏览器登录会话，请登录后操作', data: null });
      }
      const userId = currentUserId(request);
      if (!userId) {
        return reply.code(401).send({ code: 401, message: '当前凭证没有用户身份，请用账号登录后操作', data: null });
      }

      const id = Number(request.params?.id);
      if (!Number.isInteger(id) || id <= 0) {
        return reply.code(400).send({ code: 400, message: '绑定 ID 不合法', data: null });
      }

      try {
        await identityService.unbind({ userId, id });
        return reply.result.success('已解绑', { id });
      } catch (err) {
        if (err instanceof IdentityServiceError) {
          return reply.code(err.statusCode).send({ code: err.statusCode, message: err.message, data: null });
        }
        throw err;
      }
    }
  });
}

export default registerIdentityRoutes;

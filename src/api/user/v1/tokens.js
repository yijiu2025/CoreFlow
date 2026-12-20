/**
 * 个人 API 令牌路由
 *
 * GET    /user/v1/tokens      — 我的令牌列表（只回 prefix，永不回哈希/明文；可选 ?appId= 取权限候选）
 * POST   /user/v1/tokens      — 新建令牌（{ name, appId?, permissions?, scopes?, expiresInDays? }）
 * DELETE /user/v1/tokens/:id  — 吊销我的令牌（软删除，只能吊销自己的）
 *
 * 令牌带应用作用域（appId）与具体权限白名单（permissions），决策见 token.service.js。
 * 全部只要求登录会话：每个登录用户都能管自己的令牌，不需要额外权限码；
 * 用户维度只从 `request.state.user.userId` 取，**不接受**参数里的 userId。
 *
 * 🔴 仅限交互式登录会话：个人访问令牌（api_token）与 OAuth Bearer（bearer）调用令牌管理
 *    一律 403。否则一个泄露的长期令牌可以自己铸造新的长期令牌（原令牌吊销后仍存活），
 *    OAuth 授权也能升级成长期个人令牌。
 *
 * @author yijiu2025
 * @since 2026-11-22
 */
import { registerGroupMetadata, registerSecureRoute } from '../../guard.js';
import tokenService, { TokenServiceError } from '../../../app/user/services/token.service.js';
import { logAuditEvent } from '../../../framework/security/auth/index.js';
import { createLogger } from '../../../framework/support/log/index.js';

const log = createLogger('api.user.tokens');

/** 非交互式凭证的 tokenType（会话 cookie 用户没有 tokenType） */
const TOKEN_MANAGEMENT_FORBIDDEN_TYPES = new Set(['api_token', 'bearer', 'client_token']);

/**
 * 是否为交互式登录会话（只允许它管理个人令牌）
 *
 * @param {object} request Fastify 请求
 * @returns {boolean} 会话凭证返回 true
 */
function isInteractiveSession(request) {
  const tokenType = request.state?.user?.tokenType;
  return !tokenType || !TOKEN_MANAGEMENT_FORBIDDEN_TYPES.has(String(tokenType));
}

/**
 * 当前登录用户的数字主键
 *
 * 个人接口必须落到具体的人：M2M 凭证（没有 userId）不能代表任何人操作，
 * 匿名请求本来就会被守卫拦下；这里是给"有 sub 但没有 userId"的凭证兜底。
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

async function registerTokenRoutes(fastify) {
  registerGroupMetadata({
    name: 'userTokens',
    alias: '访问令牌',
    description: '个人 API 令牌的查看、创建与吊销',
    prefix: '/v1',
    enabled: true,
    requireLogin: true
  });

  /**
   * GET /user/v1/tokens
   * 我的令牌列表（含可选数据范围、应用作用域与权限候选，供前端多选）
   *
   * query.appId 可选：指定用于计算 availablePermissions 的应用作用域（缺省 admin）。
   */
  registerSecureRoute(fastify, {
    name: 'listMyTokens',
    alias: '获取我的令牌列表',
    method: 'GET',
    url: '/tokens',
    requireLogin: true,
    handler: async (request, reply) => {
      if (!isInteractiveSession(request)) {
        return reply.code(403).send({ code: 403, message: '令牌管理仅支持浏览器登录会话，请登录后操作', data: null });
      }
      const userId = currentUserId(request);
      if (!userId) {
        return reply.code(401).send({ code: 401, message: '当前凭证没有用户身份，请用账号登录后操作', data: null });
      }

      try {
        const data = await tokenService.list(userId, request.query?.appId);
        return reply.result.success('获取成功', data);
      } catch (err) {
        if (err instanceof TokenServiceError) {
          return reply.code(err.statusCode).send({ code: err.statusCode, message: err.message, data: null });
        }
        throw err;
      }
    }
  });

  /**
   * POST /user/v1/tokens
   * 新建令牌。响应里的 `token` 是明文，只出现这一次，前端必须提示用户立刻保存。
   *
   * body: { name, appId?, permissions?, scopes?, expiresInDays? }
   */
  registerSecureRoute(fastify, {
    name: 'createMyToken',
    alias: '新建我的令牌',
    method: 'POST',
    url: '/tokens',
    requireLogin: true,
    handler: async (request, reply) => {
      if (!isInteractiveSession(request)) {
        return reply.code(403).send({ code: 403, message: '令牌管理仅支持浏览器登录会话，请登录后操作', data: null });
      }
      const userId = currentUserId(request);
      if (!userId) {
        return reply.code(401).send({ code: 401, message: '当前凭证没有用户身份，请用账号登录后操作', data: null });
      }

      const { name, appId, permissions, scopes, expiresInDays } = request.body || {};

      try {
        const created = await tokenService.create({ userId, name, appId, permissions, scopes, expiresInDays });
        const ua = String(request.headers?.['user-agent'] || '').slice(0, 120);
        log.info(
          `🔑 [Tokens] 创建个人令牌 id=${created.id} userId=${userId} prefix=${created.prefix} appId=${created.appId} permissions=${created.permissions ? created.permissions.join(',') : 'inherit'} expiresAt=${created.expiresAt || 'never'} ip=${request.ip} ua=${JSON.stringify(ua)}`
        );
        await logAuditEvent({
          type: 'API_TOKEN_CREATED',
          userId,
          ip: request.ip,
          userAgent: ua,
          appId: 'user',
          details: {
            tokenId: created.id,
            name: created.name,
            prefix: created.prefix,
            appId: created.appId,
            permissions: created.permissions,
            scopes: created.scopes,
            expiresAt: created.expiresAt
          }
        });
        return reply.result.success('令牌已创建', created);
      } catch (err) {
        if (err instanceof TokenServiceError) {
          return reply.code(err.statusCode).send({ code: err.statusCode, message: err.message, data: null });
        }
        // 其余异常交给统一错误处理（不回显内部细节）
        throw err;
      }
    }
  });

  /**
   * DELETE /user/v1/tokens/:id
   * 吊销令牌（写 revoked_at，不物理删除）
   */
  registerSecureRoute(fastify, {
    name: 'revokeMyToken',
    alias: '吊销我的令牌',
    method: 'DELETE',
    url: '/tokens/:id',
    requireLogin: true,
    handler: async (request, reply) => {
      if (!isInteractiveSession(request)) {
        return reply.code(403).send({ code: 403, message: '令牌管理仅支持浏览器登录会话，请登录后操作', data: null });
      }
      const userId = currentUserId(request);
      if (!userId) {
        return reply.code(401).send({ code: 401, message: '当前凭证没有用户身份，请用账号登录后操作', data: null });
      }

      const id = Number(request.params?.id);
      if (!Number.isInteger(id) || id <= 0) {
        return reply.code(400).send({ code: 400, message: '令牌 ID 不合法', data: null });
      }

      try {
        await tokenService.revoke({ userId, id });
        const ua = String(request.headers?.['user-agent'] || '').slice(0, 120);
        log.info(`🗑️ [Tokens] 吊销个人令牌 id=${id} userId=${userId} ip=${request.ip} ua=${JSON.stringify(ua)}`);
        await logAuditEvent({
          type: 'API_TOKEN_REVOKED',
          userId,
          ip: request.ip,
          userAgent: ua,
          appId: 'user',
          details: { tokenId: id }
        });
        return reply.result.success('令牌已删除', { id });
      } catch (err) {
        if (err instanceof TokenServiceError) {
          return reply.code(err.statusCode).send({ code: err.statusCode, message: err.message, data: null });
        }
        throw err;
      }
    }
  });
}

export default registerTokenRoutes;

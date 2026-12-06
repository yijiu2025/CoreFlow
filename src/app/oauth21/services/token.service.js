/**
 * OAuth 2.1 令牌服务
 *
 * 负责客户端身份验证和令牌发放/刷新/撤销。
 * 支持授权码模式（含 PKCE）、客户端凭证模式和刷新令牌模式。
 *
 * 安全特性：
 * - 客户端身份验证（HTTP Basic / POST body / 公共客户端）
 * - PKCE 强制验证（OAuth 2.1 要求）
 * - 刷新令牌轮换（每次刷新生成新 refresh_token，吊销旧的）
 * - 授权码一次性消费（防重放攻击）
 *
 * @author yijiu2025
 * @since 2026-07-13
 */
import { verifyPassword } from '../../../framework/security/auth/index.js';
import CodeDao from '../dao/code.dao.js';
import TokenDao from '../dao/token.dao.js';
import ClientDao from '../dao/client.dao.js';
import UserDao from '../dao/user.dao.js';
import { verifyPKCE, isValidCodeVerifier } from '../crypto/pkce.js';
import { generateToken } from '../crypto/tokens.js';
import { issueAccessToken, issueIdToken } from '../crypto/jwt.js';
import { COOKIE_POLICY } from '../../../framework/security/auth/index.js';
import config from '../config/config.js';
import { checkScopeSubset } from '../config/scope-registry.js';
import { createLogger } from '../../../framework/support/log/index.js';

const log = createLogger('app.oauth21.services.token.service');

/**
 * 令牌错误（RFC 6749 标准错误格式）
 */
class TokenError extends Error {
  /**
   * @param {string} error - 错误码（如 invalid_grant、unauthorized_client）
   * @param {string} description - 错误描述
   * @param {number} [statusCode=400] - HTTP 状态码
   */
  constructor(error, description, statusCode = 400) {
    super(description);
    this.name = 'TokenError';
    this.error = error;
    this.description = description;
    this.statusCode = statusCode;
  }

  /**
   * 序列化为 JSON 错误响应
   * @returns {{error: string, error_description: string}}
   */
  toJSON() {
    return { error: this.error, error_description: this.description };
  }
}

class TokenService {
  /**
   * 验证客户端身份（HTTP Basic / POST body）
   */
  async authenticateClient(req) {
    let clientId, clientSecret;

    // 方式1: HTTP Basic Auth
    const authHeader = req.headers.authorization;
    if (authHeader?.startsWith('Basic ')) {
      const decoded = Buffer.from(authHeader.slice(6), 'base64').toString();
      [clientId, clientSecret] = decoded.split(':');
    }

    // 方式2: POST body
    if (!clientId) {
      clientId = req.body.client_id;
      clientSecret = req.body.client_secret;
    }

    if (!clientId) return null;

    const client = await ClientDao.findById(clientId);
    if (!client) return null;

    // 公共客户端不需要 secret
    if (client.token_endpoint_auth_method === 'none') {
      return client;
    }

    // 机密客户端验证 secret（scrypt，兼容历史 bcrypt 哈希）
    if (!clientSecret || !client.client_secret) {
      return null;
    }

    const match = await verifyPassword(clientSecret, client.client_secret);
    if (!match) {
      return null;
    }

    return client;
  }

  /**
   * 授权码模式
   */
  async handleAuthorizationCode({ code, redirect_uri, code_verifier, client }) {
    // 1. 消费授权码（一次性 + 重放检测）
    const codeData = await CodeDao.consume(code);
    if (!codeData) {
      throw new TokenError('invalid_grant', 'Invalid or expired authorization code');
    }

    // 1.5 重放必须**在这里拒绝**（2026-11-08 修复）
    //
    // `CodeDao.consume` 在 DB 分支发现 code 已消费时返回的是数据 + `replay_detected: true`
    // （而不是 null，因为它同时承担"盗用取证"的职责）。旧实现只看 `!codeData`，
    // 于是这条标记**从未被任何调用方读取** —— Redis 关闭/不可用（走 DB 兜底）时，
    // 同一个 authorization_code 可以反复兑换出新的 access_token + refresh_token。
    // RFC 6749 §4.1.2 要求：code 只能使用一次，重复使用必须拒绝。
    if (codeData.replay_detected) {
      log.warn(`🚨 [OAuth] authorization_code 重放被拒绝: client=${client?.client_id}`);
      throw new TokenError('invalid_grant', 'Authorization code already used');
    }

    // 2. client_id 匹配
    if (codeData.client_id !== client.client_id) {
      throw new TokenError('invalid_grant', 'client_id mismatch');
    }

    // 3. redirect_uri 匹配
    if (codeData.redirect_uri !== redirect_uri) {
      throw new TokenError('invalid_grant', 'redirect_uri mismatch');
    }

    // 4. PKCE 验证
    if (codeData.code_challenge) {
      if (!code_verifier) {
        throw new TokenError('invalid_grant', 'code_verifier is required');
      }
      if (!isValidCodeVerifier(code_verifier)) {
        throw new TokenError('invalid_grant', 'Invalid code_verifier format');
      }
      const method = codeData.code_challenge_method || 'S256';
      if (!verifyPKCE(code_verifier, codeData.code_challenge, method)) {
        throw new TokenError('invalid_grant', 'PKCE verification failed');
      }
    }

    // 5. 签发令牌
    //
    // 🔴 用户必须仍存在且未被禁用：授权码有 10 分钟窗口，用户在这段时间里被禁用/注销
    // 时也必须拒绝 —— refresh 路径已校验 status，这里漏了就是一条"禁用后仍能换出新令牌"的通道。
    // （DB 驱动可能返回字符串 '0'，故用 Number 归一，不用严格相等。）
    const user = await UserDao.findById(codeData.sub);
    if (!user) {
      throw new TokenError('invalid_grant', 'User not found');
    }
    if (Number(user.status) === 0) {
      throw new TokenError('invalid_grant', 'Account disabled');
    }

    const { token: accessToken, kid: accessKid } = await issueAccessToken({
      sub: codeData.sub,
      aud: client.client_id
    });

    const refreshToken = generateToken(48);
    await TokenDao.save(refreshToken, {
      sub: codeData.sub,
      client_id: client.client_id,
      scope: codeData.scope,
      expiresIn: config.tokens.refreshTokenTTL
    });

    const result = {
      access_token: accessToken,
      access_token_kid: accessKid,
      token_type: 'Bearer',
      expires_in: config.tokens.accessTokenTTL,
      refresh_token: refreshToken,
      scope: codeData.scope
    };

    // 6. OIDC: scope 包含 openid → 签发 ID Token
    if (codeData.scope?.includes('openid')) {
      const { token: idToken, kid: idKid } = await issueIdToken({
        sub: codeData.sub,
        aud: client.client_id,
        nonce: codeData.nonce,
        auth_time: Math.floor(Date.now() / 1000) - 60,
        email: user?.email,
        name: user?.name
      });
      result.id_token = idToken;
      result.id_token_kid = idKid;
    }

    return result;
  }

  /**
   * 客户端凭证模式
   */
  async handleClientCredentials({ client, scope }) {
    if (!client.grant_types.includes('client_credentials')) {
      throw new TokenError('unauthorized_client', 'Client not authorized for client_credentials');
    }

    const allowedScopes = client.scope.split(' ');
    const requestedScopes = (scope || client.scope).split(' ');
    const validScopes = requestedScopes.filter(s => allowedScopes.includes(s));

    if (validScopes.length === 0) {
      throw new TokenError('invalid_scope', 'No valid scopes');
    }

    const finalScope = validScopes.join(' ');
    const { token: accessToken } = await issueAccessToken({
      sub: client.client_id,
      aud: client.client_id
    });

    return {
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: config.tokens.accessTokenTTL,
      scope: finalScope
    };
  }

  /**
   * 刷新令牌模式（带令牌轮换 + 盗用检测 + 用户状态校验）
   *
   * 安全特性：
   * - 已轮转的旧 refresh_token 再次使用 = 盗用 → 吊销该用户全部 refresh_token
   * - 用户已禁用(status=0) → 吊销该用户全部 refresh_token，拒绝刷新
   */
  async handleRefreshToken({ refresh_token, scope, client }) {
    const tokenData = await TokenDao.find(refresh_token);
    if (!tokenData || tokenData.revoked) {
      // 已吊销/过期再用：检测是否为盗用（findRevoked 返回被 revoke 的记录）
      const revokedRecord = await TokenDao.findRevoked(refresh_token);
      if (revokedRecord && revokedRecord.sub) {
        // 旧 refresh_token 在轮转后被再次使用 = 盗用，吊销该用户全部 refresh token
        log.warn(`🚨 [OAuth] refresh_token 复用盗用，吊销用户全部令牌: sub=${revokedRecord.sub}`);
        await TokenDao.revokeAllForUser(revokedRecord.sub);
      }
      throw new TokenError('invalid_grant', 'Invalid or revoked refresh token');
    }
    // token 的 client_id 必须与刷新请求的 client 一致（防跨客户端刷令牌）
    const tokenClientId = tokenData.client_id;
    if (!tokenClientId) {
      throw new TokenError('invalid_grant', 'Refresh token 缺少 client_id');
    }
    if (tokenClientId !== client.client_id) {
      throw new TokenError('invalid_grant', 'Refresh token does not belong to this client');
    }

    // 用户状态校验：禁用用户不允许刷新（防止禁用后靠 refresh_token 续期）
    const user = await UserDao.findById(tokenData.sub);
    if (!user) {
      throw new TokenError('invalid_grant', 'User not found');
    }
    // 🔴 `Number()` 归一，不用严格相等：DB 驱动可能把 TINYINT 以字符串 '0' 返回，
    // 此时 `'0' === 0` 为 false → 禁用用户照样能续期。与上面授权码分支（Number(user.status)）保持一致。
    if (Number(user.status) === 0) {
      await TokenDao.revokeAllForUser(tokenData.sub);
      throw new TokenError('invalid_grant', 'Account disabled');
    }

    // 轮换：吊销旧刷新令牌
    await TokenDao.revoke(refresh_token);

    // 刷新时 scope 收敛：请求 scope 必须是原 token scope 的子集（OAuth 2.1 要求刷新不得提升权限）
    // 不传 scope 则沿用原 scope；传了但超出原范围则报 invalid_scope
    const newScope = scope || tokenData.scope;
    const scopeNarrow = checkScopeSubset(newScope, tokenData.scope);
    if (!scopeNarrow.valid) {
      throw new TokenError('invalid_scope', `刷新不能提升 scope: ${scopeNarrow.exceeded.join(' ')}`);
    }

    // 刷新时重新签发 access token（权限已嵌入 JWT，刷新即重新加载最新 scope）
    const { token: accessToken } = await issueAccessToken({
      sub: tokenData.sub,
      aud: client.client_id,
      scope: newScope
    });

    const newRefreshToken = generateToken(48);
    await TokenDao.save(newRefreshToken, {
      sub: tokenData.sub,
      client_id: client.client_id,
      scope: newScope,
      expiresIn: config.tokens.refreshTokenTTL
    });

    return {
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: config.tokens.accessTokenTTL,
      refresh_token: newRefreshToken,
      scope: newScope
    };
  }

  /**
   * 撤销令牌
   *
   * 🔴 客户端归属绑定（RFC 7009 §2.1）：只吊销**属于当前认证客户端**的令牌。
   * 旧实现对任意 token 值无条件吊销 —— 任何注册客户端（public client 只需 client_id）
   * 就能吊销别家客户端签发的 refresh token。
   * 非 refresh_token hint 的令牌（无状态 JWT）本就不可吊销，保持原行为。
   */
  async revokeToken({ token, token_type_hint, client }) {
    if ((token_type_hint === 'refresh_token' || !token_type_hint) && client?.client_id) {
      await TokenDao.revoke(token, client.client_id);
    }
    return true;
  }

  /**
   * POST /token 路由编排：grant 分发 + first-party 降级 + Cookie 下发
   *
   * 从 api/oauth21/v1/token.js 下沉。grant_type 分发到 handleAuthorizationCode /
   * handleClientCredentials / handleRefreshToken；JWT 模式下把 access/refresh 写入 Cookie。
   * @param {object} request - Fastify request
   * @param {object} reply - Fastify reply
   * @returns {Promise<object>} token 响应体
   */
  async handleTokenGrant(request, reply) {
    const { grant_type } = request.body;

    // refresh_token：client_id 必传，authenticateClient 已支持公共客户端（auth_method='none' 无需 secret）
    const client = await this.authenticateClient(request);
    if (!client) {
      return reply.code(401).send({
        error: 'invalid_client',
        error_description: 'Client authentication failed'
      });
    }

    try {
      let result;

      switch (grant_type) {
        case 'authorization_code': {
          const { code, redirect_uri, code_verifier } = request.body;
          if (!code) throw new TokenError('invalid_request', 'code is required');
          if (!redirect_uri) throw new TokenError('invalid_request', 'redirect_uri is required');
          result = await this.handleAuthorizationCode({ code, redirect_uri, code_verifier, client });
          break;
        }

        case 'client_credentials': {
          const { scope } = request.body;
          result = await this.handleClientCredentials({ client, scope });
          break;
        }

        case 'refresh_token': {
          const { refresh_token, scope } = request.body;
          if (!refresh_token) throw new TokenError('invalid_request', 'refresh_token is required');
          // client 已由 authenticateClient 校验（公共客户端传 client_id 即可）
          result = await this.handleRefreshToken({ refresh_token, scope, client });
          break;
        }

        default:
          throw new TokenError('unsupported_grant_type', `Grant type "${grant_type}" is not supported`);
      }

      // JWT 模式：access/refresh 写 Cookie（Session 模式 result 无 access_token，跳过）
      if (result?.access_token) {
        reply.setCookie('access_token', result.access_token, {
          httpOnly: true,
          secure: COOKIE_POLICY.secure,
          maxAge: result.expires_in || 600,
          path: '/',
          sameSite: COOKIE_POLICY.sameSite,
          ...(COOKIE_POLICY.domain ? { domain: COOKIE_POLICY.domain } : {})
        });
      }
      if (result?.refresh_token) {
        reply.setCookie('refresh_token', result.refresh_token, {
          httpOnly: true,
          secure: COOKIE_POLICY.secure,
          maxAge: config.tokens.refreshTokenTTL || 604800,
          path: '/api/oauth2.1/token',
          sameSite: COOKIE_POLICY.refreshSameSite,
          ...(COOKIE_POLICY.domain ? { domain: COOKIE_POLICY.domain } : {})
        });
      }

      return result;
    } catch (err) {
      if (err instanceof TokenError) {
        return reply.code(err.statusCode).send(err.toJSON());
      }
      throw err;
    }
  }

  /**
   * POST /revoke 路由编排：客户端认证 + 令牌撤销
   * @returns {Promise<void>} reply 200/400/401
   */
  async handleRevoke(request, reply) {
    const client = await this.authenticateClient(request);
    if (!client) {
      return reply.code(401).send({ error: 'invalid_client' });
    }

    const { token, token_type_hint } = request.body;
    if (!token) {
      return reply.code(400).send({
        error: 'invalid_request',
        error_description: 'token is required'
      });
    }

    await this.revokeToken({ token, token_type_hint, client });
    return reply.code(200).send();
  }
}

export { TokenError, TokenService };

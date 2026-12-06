/**
 * Cookie 设置工具函数
 * 统一管理所有认证相关 Cookie 的设置逻辑
 *
 * @author yijiu2025
 * @since 2026-08-17
 */

import config from '../config/config.js';
import { issueH5Token } from '../../../framework/security/auth/index.js';
import { COOKIE_POLICY } from '../../../framework/security/auth/index.js';

/**
 * 设置认证 Cookie（access_token + refresh_token + 辅助 Cookie）
 * @param {object} reply - Fastify reply 对象
 * @param {object} params
 * @param {string} params.accessToken - JWT access token
 * @param {string} params.refreshToken - refresh token
 * @param {object} params.user - 用户信息 { id, username, name, email, avatar }
 * @param {object} fastify - Fastify 实例（用于 H5 token）
 */
async function setAuthCookies(reply, { accessToken, refreshToken, user }, fastify) {
  // Access Token Cookie
  reply.setCookie('access_token', accessToken, {
    httpOnly: true,
    secure: COOKIE_POLICY.secure,
    maxAge: config.tokens.accessTokenTTL * 1000,
    path: '/',
    sameSite: COOKIE_POLICY.sameSite,
    ...(COOKIE_POLICY.domain ? { domain: COOKIE_POLICY.domain } : {})
  });

  // Refresh Token Cookie（仅用于 token 端点）
  reply.setCookie('refresh_token', refreshToken, {
    httpOnly: true,
    secure: COOKIE_POLICY.secure,
    maxAge: config.tokens.refreshTokenTTL * 1000,
    path: '/api/oauth2.1/token',
    sameSite: COOKIE_POLICY.refreshSameSite,
    ...(COOKIE_POLICY.domain ? { domain: COOKIE_POLICY.domain } : {})
  });

  // 辅助 Cookie（非 HttpOnly，前端可读取用于显示）
  reply.setCookie('tracknick', encodeURIComponent(user.name || user.username), {
    path: '/',
    httpOnly: false,
    secure: COOKIE_POLICY.secure,
    sameSite: COOKIE_POLICY.sameSite,
    maxAge: config.tokens.accessTokenTTL * 1000,
    ...(COOKIE_POLICY.domain ? { domain: COOKIE_POLICY.domain } : {})
  });

  reply.setCookie('user_avatar', encodeURIComponent(user.avatar || ''), {
    path: '/',
    httpOnly: false,
    secure: COOKIE_POLICY.secure,
    sameSite: COOKIE_POLICY.sameSite,
    maxAge: config.tokens.accessTokenTTL * 1000,
    ...(COOKIE_POLICY.domain ? { domain: COOKIE_POLICY.domain } : {})
  });

  // H5 签名 Token
  // 🔴 显式传 uid：本函数在**登录成功之后**被调用，此时 request.state.user 还是空的
  //    （认证插件跑在登录之前），不传就会签出 `u: null` 的 token，登录后第一次引导
  //    又会因"归属不一致"换一次 token（白多一个键）。
  if (fastify) {
    await issueH5Token(fastify, reply, { uid: user?.uid ?? user?.id ?? null });
  }
}

/**
 * 清除所有认证 Cookie
 * @param {object} reply - Fastify reply 对象
 */
function clearAuthCookies(reply) {
  reply.clearCookie('access_token', { path: '/' });
  reply.clearCookie('refresh_token', { path: '/api/oauth2.1/token' });
  reply.clearCookie('tracknick', { path: '/' });
  reply.clearCookie('user_avatar', { path: '/' });
  reply.clearCookie('user_id', { path: '/' });
}

/**
 * 构建标准令牌响应
 * @param {object} result - issueDirectTokens 返回结果
 * @param {string} message - 成功消息
 * @returns {object} 标准响应体
 */
function buildTokenResponse(result, message = '登录成功') {
  return {
    code: 200,
    message,
    data: {
      accessToken: result.access_token,
      accessTokenExpiredTime: String(config.tokens.accessTokenTTL * 1000),
      refreshToken: result.refresh_token,
      tokenType: 'Bearer',
      expiresIn: config.tokens.accessTokenTTL,
      scope: result.scope,
      user: result.user,
      // iframe SSO 场景：父窗口（firewall/posecraft）用此临时 token
      // 调 /api/auth/v1/bind-session 在自身域上换取 sid/sid_r Cookie
      session_token: result.session_token
    }
  };
}

export { setAuthCookies, clearAuthCookies, buildTokenResponse };

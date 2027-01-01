/**
 * Auth 会话管理路由
 *
 * POST /auth/v1/bind-token         — 将 Bearer Token 绑定为 HttpOnly Cookie（JWT 模式）
 * POST /auth/v1/bind-session       — 用临时 token 换取 sid/sid_r Cookie（Session 模式）
 * POST /auth/v1/clear-cookie       — 清除认证 Cookie（**临时**退出，会话仍在）
 * POST /auth/v1/logout             — **真正**退出：销毁会话 + 清 Cookie
 * POST /auth/v1/update-remember-me — 动态更新记住我状态
 * POST /auth/v1/refresh-session    — 用 sid_r 刷新 sid
 *
 * 业务逻辑见 framework/security/auth/index.js（复用 createSession/updateRememberMe/cookie 工具）。
 *
 * @author yijiu2025
 * @since 2026-08-17
 */
import { registerGroupMetadata, registerSecureRoute } from '../../guard.js';
import { refreshSession, destroySession, getSession } from '../../../framework/security/auth/index.js';
import {
  bindTokenToCookie,
  bindSessionToCookie,
  clearAuthCookies,
  updateRememberMeCookies
} from '../../../framework/security/auth/index.js';
import { isAllowedOrigin } from '../../../framework/security/auth/index.js';

async function registerSessionRoutes(fastify) {
  registerGroupMetadata({
    name: 'session',
    alias: '会话管理',
    description: 'Token 与 Cookie 互转，会话生命周期管理',
    prefix: '/v1',
    enabled: true,
    requireLogin: false
  });

  /**
   * POST /auth/v1/bind-token — 将 Bearer Token 绑定为 HttpOnly Cookie
   *
   * 来源校验：与 bind-session 同属"凭证→cookie"转换端点，安全级别保持一致。
   */
  registerSecureRoute(fastify, {
    name: 'bindToken',
    alias: '绑定 Token 到 Cookie',
    method: 'POST',
    url: '/bind-token',
    // 防滥用：该端点公开且会消耗凭证/CPU，按 IP+用户维度独立计数（groupId 与其它端点隔离）
    config: {
      rateLimit: { max: 30, timeWindow: '1 minute', groupId: 'bind-token' }
    },
    handler: async (request, reply) => {
      if (!isAllowedOrigin(request)) {
        return reply.code(403).send({ code: 403, message: '来源不在允许列表', data: null });
      }
      const result = await bindTokenToCookie(request.headers.authorization, reply);
      if (!result.ok) {
        return reply.code(result.statusCode).send(result.error);
      }
      return reply.result.success('Cookie 已绑定', { expiresAt: result.expiresAt });
    }
  });

  /**
   * POST /auth/v1/bind-session — 用临时 session_token 换取 sid/sid_r Cookie
   *
   * 来源校验：session_token 是"持票即认"的一次性凭证，若泄露到非授权域可被消费。
   * 此处用 origin-guard 白名单（复用 CORS_ORIGINS）限制仅父应用域可调用，纵深防御。
   */
  registerSecureRoute(fastify, {
    name: 'bindSession',
    alias: '绑定 Session 到 Cookie',
    method: 'POST',
    url: '/bind-session',
    // 防滥用：该端点公开且会消耗凭证/CPU，按 IP+用户维度独立计数（groupId 与其它端点隔离）
    config: {
      rateLimit: { max: 30, timeWindow: '1 minute', groupId: 'bind-session' }
    },
    riskExempt: true, // iframe 登录后换 sid，此时基准可能还没更新，拦了会死锁
    handler: async (request, reply) => {
      if (!isAllowedOrigin(request)) {
        return reply.code(403).send({ code: 403, message: '来源不在允许列表', data: null });
      }
      const { session_token } = request.body;
      const result = await bindSessionToCookie(session_token, request, reply);
      if (!result.ok) {
        return reply.code(result.statusCode).send(result.body);
      }
      return reply.result.success('Session 已绑定', {
        user: result.user,
        // accountKey = uid 明文，前端存 localStorage 作多账号 key（refreshToken 在 HttpOnly 凭证 cookie）
        accountKey: result.accountKey || null,
        // rememberMe 信号：true=已写凭证 cookie 可免切；false=临时登录，点它跳登录页
        rememberMe: !!result.rememberMe
      });
    }
  });

  /**
   * POST /auth/v1/clear-cookie — 清除登录态 Cookie（临时退出，保留免切凭证）
   * 清 sid/sid_r（立即登出 + 不能自动刷新），保留凭证 cookie 供下次免切回来。
   */
  registerSecureRoute(fastify, {
    name: 'clearCookie',
    alias: '清除登录态 Cookie',
    method: 'POST',
    url: '/clear-cookie',
    riskExempt: true, // 临时退出（清 cookie），不依赖基准，拦了退不出
    handler: async (request, reply) => {
      clearAuthCookies(reply, request.cookies);
      return reply.result.success('Cookie 已清除');
    }
  });

  /**
   * POST /auth/v1/logout — 真正退出登录
   *
   * 🔴 与 `/clear-cookie` 不是一回事，别合并：
   *    `clear-cookie` 只清浏览器里的 cookie，**Redis 会话与 `session_tokens` 行原封不动**
   *    （它是给"临时退出、稍后免切回来"用的）。于是所有应用的「退出登录」按钮如果只调它，
   *    用户看着退出了，实际会话还活着 —— 设备列表里那台机器一直显示「活跃」、
   *    会话并发名额也一直被占着。这就是"退出登录没完成"。
   *
   * 本端点做完整销毁（`destroySession`）：删 Redis session → 清 `user_sessions` 逆索引
   * → 清 sid/sid_r/所有 `sid_*` cookie → 写 SessionLog(`LOGOUT`) → 广播 `session:logout`。
   *
   * 🔴 **必须带 `app`**（请求体 `{ "app": "vault" }` 或查询串 `?app=vault`）。
   *
   *    这是本端点唯一容易搞错的地方。`/api/auth` 不声明 `app_id`，插件的候选表是
   *    「裸 sid + 请求里实际存在的每个 `sid_*`」，**按名字排序**。
   *    浏览器同时握着 `sid_admin` 与 `sid_vault` 时，排序靠前的 `sid_admin` 先命中 ——
   *    于是用户在藏宝阁点「退出登录」，被销毁的却是**管理后台**的会话：
   *    藏宝阁没退出去，后台莫名其妙掉线。反过来也一样。
   *
   *    带上 `app` 之后，这里改用 `getSession({ appId })` 只按 `sid_<app>`（+ 裸 sid）解析，
   *    退的一定是调用方自己那把钥匙。没带 `app` 时才回落到插件解出的 `request.state.user`
   *    （兼容早先不带参的调用）。
   *
   * 为什么放在**共享** auth 系统而不是每个应用各写一个：解析「按应用取名」这件事是
   * 共享逻辑，每个应用各写一遍必然写成三种口径。应用侧只需要记得传自己的 id。
   *
   * `requireLogin: false` 是刻意的：未登录时调用也要幂等成功（清掉残留 cookie），
   * 否则前端在 401 后调它会再吃一个 401，进入"退不出去"的循环。
   */
  registerSecureRoute(fastify, {
    name: 'logoutSession',
    alias: '退出登录',
    method: 'POST',
    url: '/logout',
    requireLogin: false,
    riskExempt: true, // 登出必须永远可达，拦了就是死锁
    handler: async (request, reply) => {
      const appHint = String(request.body?.app ?? request.query?.app ?? '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_-]/g, '');

      /*
       * `getSession` 只在"指定了 app"时才再解一次：它是带副作用的（递增访问计数、
       * 顺手清掉坏 cookie），调用方没指定时没必要多跑一趟。
       */
      let actor = request.state?.user;
      if (appHint) {
        const scopedSession = await getSession({ cookies: request.cookies, reply, appId: appHint });
        actor = scopedSession
          ? {
              sessionId: scopedSession.sessionId,
              userId: scopedSession.userId,
              appId: scopedSession.appId
            }
          : null;
      }

      if (actor?.sessionId) {
        await destroySession({
          sessionId: actor.sessionId,
          userId: actor.userId,
          appId: actor.appId,
          ip: request.ip,
          reply,
          revokeLongLived: true
        });
      }
      /*
       * `destroySession` 只清裸名 `sid` / `sid_r`，而开了 `cookieScopedByApp` 之后
       * 浏览器里根本没有裸名 —— 登录写的是 `sid_vault` / `sid_admin`。不清这些，
       * 用户"退出了"但下一个请求又带着 `sid_vault` 认回同一个会话（刷新就回来）。
       */
      clearAuthCookies(reply, request.cookies);
      return reply.result.success('已退出登录', null);
    }
  });

  /**
   * POST /auth/v1/update-remember-me — 动态更新当前会话的"记住我"状态
   *
   * 来源校验：能写/删凭证 cookie，属凭证操作端点，安全级别与 bind-session/switch-account 一致。
   * 同步凭证 cookie k_<HMAC(uid)>：开启写入（供免切）、关闭清除。
   */
  registerSecureRoute(fastify, {
    name: 'updateRememberMe',
    alias: '更新记住我状态',
    method: 'POST',
    url: '/update-remember-me',
    requireLogin: true,
    // 每次调用都会（替换）签发一枚 30 天 refresh token + 写 cookie，属凭证操作端点：
    // 必须自带限流，否则可被用来高频刷写 Redis 与反复轮换长期凭证。
    config: { rateLimit: { max: 10, timeWindow: '1 minute', groupId: 'update-remember-me' } },
    handler: async (request, reply) => {
      if (!isAllowedOrigin(request)) {
        return reply.code(403).send({ code: 403, message: '来源不在允许列表', data: null });
      }
      const { rememberMe } = request.body || {};
      const user = request.state.user;
      const result = await updateRememberMeCookies(
        user.userId,
        user.uid,
        user.sessionId,
        user.accessCount,
        rememberMe,
        reply,
        user.appId
      );
      if (!result.ok) {
        return reply.code(result.statusCode).send(result.body);
      }
      // accountKey 非空（=uid）表示已写凭证 cookie，前端据此记录该账号 rememberMe=true
      return reply.result.success('保存登录状态更新成功', {
        rememberMe: result.rememberMe,
        accountKey: result.accountKey || null
      });
    }
  });

  /**
   * POST /auth/v1/refresh-session — 用 sid_r cookie 刷新 sid session
   */
  registerSecureRoute(fastify, {
    name: 'refreshSession',
    alias: '刷新会话',
    method: 'POST',
    url: '/refresh-session',
    requireLogin: false,
    handler: async (request, reply) => {
      const sessionData = await refreshSession({ cookies: request.cookies, reply, request });
      if (!sessionData) {
        return reply.result.unauth('刷新失败，请重新登录');
      }
      return reply.result.success('会话已刷新', { userId: sessionData.userId });
    }
  });
}

export default registerSessionRoutes;

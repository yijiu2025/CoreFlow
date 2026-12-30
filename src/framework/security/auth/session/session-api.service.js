/**
 * Session API 编排服务
 *
 * 从 api/auth/v1/session.js 下沉：Token↔Cookie 互转、Cookie 生命周期管理。
 * 复用 framework/auth 的 createSession/refreshSession/updateRememberMe/switchSessionByRefreshToken + cookie 工具。
 * 路由层只调本服务 + reply。
 *
 * @author yijiu
 * @since 2026-08-16
 */
import { verify } from '../../jwt/index.js';
import { createSession, updateRememberMe, switchSessionByRefreshToken, revokeRememberMe } from './session.js';
import { getModel } from '../../../persistence/db/index.js';
import { getStore } from '../../../persistence/redis/index.js';
import { userRefreshStore } from './session-store.js';
import { checkAppAccess } from '../permission/app-access.js';
import { resolveLoginClient, resolveLoginDeviceCode } from '../device/device.js';
// 审计直连权威源文件（不走 ./index.js 门面）：门面已 re-export 本文件，
// 反向 import 会成环；audit-logger 只依赖 persistence/support/request-context，无回边。
import { logAuditEvent } from '../audit/audit-logger.js';
import { log } from '../../../support/log/index.js';
import {
  signCookie,
  sidCookieName,
  COOKIE_OPTIONS,
  COOKIE_SID,
  COOKIE_SID_R,
  USER_COOKIE_OPTS,
  accountKeyForUid,
  SHORT_SESSION_TTL,
  LONG_SESSION_TTL,
  REFRESH_TOKEN_TTL
} from '../context/cookie.js';

/** access_token Cookie 配置（JWT 模式，HttpOnly + sameSite lax） */
const ACCESS_TOKEN_COOKIE_OPTS = maxAge => ({
  httpOnly: true,
  maxAge,
  path: '/',
  sameSite: 'lax'
});

// ── accounts cookie 已废弃：明文 uid 暴露风险，改用 accountKey（HMAC(uid)）──
// 账号列表不再下发 cookie，前端从 localStorage（key=accountKey）渲染切换界面。

/**
 * 绑定 Bearer Token 为 HttpOnly access_token Cookie（JWT 模式）
 *
 * @param {string} authHeader - Authorization 头（Bearer <token>）
 * @param {object} reply - Fastify reply
 * @returns {Promise<{ok:true, expiresAt:number} | {ok:false, statusCode:number, error:object}>}
 */
async function bindTokenToCookie(authHeader, reply) {
  if (!authHeader?.startsWith('Bearer ')) {
    return {
      ok: false,
      statusCode: 400,
      error: { error: 'invalid_request', error_description: '缺少 Authorization Bearer Token' }
    };
  }

  const token = authHeader.slice(7);
  try {
    const payload = await verify(token);
    if (!payload?.sub) {
      return { ok: false, statusCode: 401, error: { error: 'invalid_token', error_description: 'Token 无效' } };
    }
    // 仅 access_token / client_token 可绑定为 HttpOnly access_token Cookie
    if (payload.token_type !== 'access_token' && payload.token_type !== 'client_token') {
      return { ok: false, statusCode: 401, error: { error: 'invalid_token', error_description: 'Token 类型无效' } };
    }

    // Cookie 过期时间与 JWT exp 对齐（至少 1 分钟）
    const now = Math.floor(Date.now() / 1000);
    const maxAge = Math.max((payload.exp - now) * 1000, 60 * 1000);

    reply.setCookie('access_token', token, ACCESS_TOKEN_COOKIE_OPTS(maxAge));
    return { ok: true, expiresAt: payload.exp };
  } catch {
    return { ok: false, statusCode: 401, error: { error: 'invalid_token', error_description: 'Token 已过期或无效' } };
  }
}

/**
 * 用临时 session_token 换取 sid/sid_r Cookie（Session 模式，iframe SSO 场景）
 *
 * @param {string} sessionToken - 临时 session_token
 * @param {object} request - Fastify request
 * @param {object} reply - Fastify reply
 * @returns {Promise<{ok:true, user:object} | {ok:false, statusCode:number, body:object}>}
 *   失败含 statusCode=400(缺参)/401(无效)/409(并发超限)；409 时 body 含 sessions 供前端引导踢设备
 */
async function bindSessionToCookie(sessionToken, request, reply) {
  if (!sessionToken) {
    return { ok: false, statusCode: 400, body: { code: 400, message: '缺少 session_token', data: null } };
  }

  // 一次性原子消费临时 token：并发请求只有一个能取到数据（getDel = GETDEL/Map 同步取删）
  const sessionStore = getStore('session_token');
  const sessionData = await sessionStore.getDel(sessionToken);
  if (!sessionData) {
    return { ok: false, statusCode: 401, body: { code: 401, message: 'session_token 无效或已过期', data: null } };
  }

  // 🔴 准入闸门：**在开会话之前**判定（策略见 src/app/<app>/config.js 的 `access`）
  //
  // 为什么必须在这里而不是各应用的 /session/me：这里是会话诞生的唯一入口。放行之后
  // 才拦，等于先发了一张"进得来但什么都点不动"的票 —— 用户看到空壳，排查时又以为
  // 是权限没配置好。拒绝时不写任何 cookie，前端拿到的是明确的 403 + 文案。
  const access = await checkAppAccess(sessionData.appId, sessionData.userId);
  if (!access.allowed) {
    log.warn(
      `🚫 [Session] 应用准入被拒: appId=${sessionData.appId}, userId=${sessionData.userId}, reason=${access.reason}`
    );
    return {
      ok: false,
      statusCode: 403,
      body: {
        code: 403,
        message: access.message,
        data: { reason: 'APP_ACCESS_DENIED', appId: sessionData.appId }
      }
    };
  }

  // 创建正式 Session，refreshToken 写入 HttpOnly 凭证 cookie（JS 读不到，防 XSS）
  // accountKey 始终返回 uid（前端据此记录账号到列表，无论是否保持登录）；
  // rememberMe 标记是否可免切（true=已写凭证 cookie，false=临时登录，点它跳登录页）
  const accountKey = sessionData.uid || null;
  try {
    const sess = await createSession({
      userId: sessionData.userId,
      uid: sessionData.uid,
      username: sessionData.username,
      email: sessionData.email,
      avatar: sessionData.avatar,
      status: sessionData.status,
      appId: sessionData.appId,
      ip: request.ip,
      deviceId: sessionData.deviceId,
      deviceType: sessionData.deviceType,
      userAgent: request.headers['user-agent'] || '',
      rememberMe: sessionData.rememberMe,
      loginClient: resolveLoginClient(request),
      deviceCode: resolveLoginDeviceCode(request),
      reply
    });
    // sid/sid_r cookie 由 createSession 下发；仅 rememberMe=true 时写凭证 cookie 供免切
    // （cookie 名 = HMAC(uid)，JS 不可读；accountKey = uid 明文返回前端，仅作 localStorage key）
    if (sess?.refreshToken && sessionData.uid && sessionData.rememberMe) {
      reply.setCookie(accountKeyForUid(sessionData.uid), sess.refreshToken, USER_COOKIE_OPTS);
    }
    // 跨域 iframe：把登录时生成的稳定 device_id 写到当前域（posecraft/firewall），
    // 供该域后续业务请求的 getDeviceId 风险检测读取基准。
    // 用 sessionData.deviceId（登录时算好的稳定值），保证与 session_tokens 表基准一致。
    if (sessionData.deviceId) {
      reply.setCookie('device_id', sessionData.deviceId, COOKIE_OPTIONS.DEVICE);
    }
  } catch (err) {
    // 账号被封禁：createSession 首步 checkDisable 抛 ACCOUNT_BANNED（ban.js 的 banError，带 statusCode 403）。
    // 不翻译的话会原样冒到全局处理器：文案里带内部服务维度名（login/access），
    // 且 details（封禁等级 / 剩余秒数）被丢掉，前端只能干瞪眼。
    // 与 grantAppSession 同口径（两条链路都会走到 createSession，别只修一半）。
    if (err?.code === 'ACCOUNT_BANNED') {
      const details = err.details && typeof err.details === 'object' ? err.details : {};
      log.warn(
        `🚫 [Session] 绑定会话被拒（账号封禁）: appId=${sessionData.appId}, userId=${sessionData.userId}, service=${details.service || '-'}`
      );
      return {
        ok: false,
        statusCode: 403,
        body: {
          code: 403,
          message: '账号已被封禁，无法登录该应用',
          data: {
            reason: 'ACCOUNT_BANNED',
            appId: sessionData.appId,
            level: details.level ?? null,
            banReason: details.reason ?? null,
            expireAt: details.expireAt ?? null,
            remaining: details.remaining ?? null
          }
        }
      };
    }
    // 并发会话超限：结构化 409，供前端引导用户踢掉旧设备
    if (err.code === 'MAX_SESSIONS_EXCEEDED') {
      return {
        ok: false,
        statusCode: 409,
        body: {
          code: 409,
          message: '设备数量已达上限',
          data: { action: 'max_sessions', maxSessions: err.maxSessions, sessions: err.sessions }
        }
      };
    }
    throw err;
  }

  return {
    ok: true,
    user: {
      id: sessionData.userId,
      uid: sessionData.uid,
      username: sessionData.username,
      name: sessionData.username,
      email: sessionData.email,
      avatar: sessionData.avatar
    },
    // accountKey = uid 明文，前端存 localStorage 作多账号 key（不存 refreshToken，rt 在 HttpOnly cookie）
    accountKey,
    // rememberMe 信号：true=已写凭证 cookie 可免切；false=临时登录，点它应直接跳登录页
    rememberMe: !!sessionData.rememberMe
  };
}

/**
 * 给当前已登录用户在目标应用上开一份会话（跨应用换签）
 *
 * 用途：应用控制台以同源 iframe 嵌入平台时，iframe 内的应用请求走
 * `/api/<system>/...`，平台按路径前缀解析出 appId，只认 `sid_<appId>`；
 * 没有这张 cookie 就是 401。本函数把「已认证的源会话」换成「目标应用的会话」。
 *
 * 🔴 换签不扩权：权限由 createSession 内部按目标 appId 重新加载
 *    （session.js 的 getPermissions(userId, resolvePermissionAppId(appId))，
 *    只查 app_id IN (appId,'GLOBAL') 的角色）。**严禁把源会话的 permissions/roles
 *    复制进新会话** —— 那等于用 admin 的权限开一张别的应用的票，是整条链上唯一的越权口子。
 *
 * 🔴 准入先于发券：checkAppAccess 必须在 createSession 之前，拒绝时不写任何 cookie
 *    （与 bindSessionToCookie 同口径）。
 *
 * 🔴 只写 Cookie，不回凭据。返回值里不含 sessionId 之外的任何令牌，
 *    尤其不能把 refreshToken 返回给调用方 —— 一旦返回，前端就会存 localStorage。
 *
 * @param {object} params 参数
 * @param {string} params.appId 目标应用标识
 * @param {object} params.actor 源会话的操作者（`request.state.user`）
 * @param {object} params.request Fastify request
 * @param {object} params.reply Fastify reply
 * @returns {Promise<{ok:true, appId:string, sessionId:string|null}
 *   | {ok:false, statusCode:number, body:object}>} 结果
 */
async function grantAppSession({ appId, actor, request, reply }) {
  // 1. 入参校验
  const targetAppId = String(appId || '').trim();
  if (!targetAppId) {
    return { ok: false, statusCode: 400, body: { code: 400, message: '缺少应用标识', data: null } };
  }

  const userId = Number(actor?.userId);
  if (!Number.isInteger(userId) || userId <= 0) {
    return { ok: false, statusCode: 401, body: { code: 401, message: '会话无效', data: null } };
  }

  // 目标 appId 会被拼进 cookie 名（`sid_<appId>`）。sidCookieName 内部虽已清洗非法字符，
  // 但清洗后可能与请求的 appId 不一致（写了一张永远读不到的 cookie），故此处先拒。
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(targetAppId)) {
    return { ok: false, statusCode: 400, body: { code: 400, message: '应用标识非法', data: null } };
  }

  // 2. 同应用短路：源会话本身就是目标应用的会话，直接复用。
  //    不能走 createSession —— 它会执行 kickByDeviceType(userId, appId, deviceType)，
  //    把同 appId 同 deviceType 的既有会话全部顶掉（新会话此刻还没入库，被顶的正是
  //    用户当前这一个），用户表现为"点一下就被踢下线"。
  if (String(actor?.appId || '') === targetAppId) {
    return { ok: true, appId: targetAppId, sessionId: actor?.sessionId ?? null };
  }

  // 3. 准入闸门：开会话之前判定，拒绝时不写任何 cookie（策略见 src/app/<app>/config.js 的 `access`）
  const access = await checkAppAccess(targetAppId, userId);
  if (!access.allowed) {
    log.warn(`🚫 [Session] 换签准入被拒: appId=${targetAppId}, userId=${userId}, reason=${access.reason}`);
    return {
      ok: false,
      statusCode: 403,
      body: { code: 403, message: access.message, data: { reason: 'APP_ACCESS_DENIED', appId: targetAppId } }
    };
  }

  // 4. 开会话：roles/permissions 由 createSession 按目标 appId 重新加载，此处不传不复制。
  let sess;
  try {
    sess = await createSession({
      userId,
      uid: actor?.uid,
      username: actor?.username,
      email: actor?.email,
      avatar: actor?.avatar,
      status: actor?.status,
      appId: targetAppId,
      ip: request?.ip,
      deviceId: actor?.deviceId,
      deviceType: actor?.deviceType,
      userAgent: request?.headers?.['user-agent'] || '',
      /* 控制台换签不写免切凭证 cookie：这是一次性授权，不是"记住我" */
      rememberMe: false,
      reply
    });
  } catch (err) {
    // 账号被封禁：createSession 首步 checkDisable 抛 ACCOUNT_BANNED（ban.js 的 banError，带 statusCode 403）。
    // 不翻译的话会原样冒到全局处理器：文案里带内部服务维度名（login/access），
    // 且 details（封禁等级 / 剩余秒数）被丢掉，前端只能干瞪眼。
    if (err?.code === 'ACCOUNT_BANNED') {
      const details = err.details && typeof err.details === 'object' ? err.details : {};
      log.warn(
        `🚫 [Session] 换签被拒（账号封禁）: appId=${targetAppId}, userId=${userId}, service=${details.service || '-'}`
      );
      return {
        ok: false,
        statusCode: 403,
        body: {
          code: 403,
          message: '账号已被封禁，无法进入该应用控制台',
          data: {
            reason: 'ACCOUNT_BANNED',
            appId: targetAppId,
            level: details.level ?? null,
            banReason: details.reason ?? null,
            expireAt: details.expireAt ?? null,
            remaining: details.remaining ?? null
          }
        }
      };
    }

    // 并发会话超限：翻译成 409（否则冒成 500，前端无从引导用户下线旧设备）
    if (err?.code === 'MAX_SESSIONS_EXCEEDED') {
      return {
        ok: false,
        statusCode: 409,
        body: {
          code: 409,
          message: '该应用的并发会话已达上限，请先下线其它设备',
          data: { sessions: err.sessions || [] }
        }
      };
    }
    throw err;
  }

  // 5. 审计：失败不影响换签结果（审计是附属能力，不该让已签发的会话变成 500）
  try {
    await logAuditEvent({
      type: 'APP_CONSOLE_SESSION_GRANTED',
      userId,
      ip: request?.ip || null,
      userAgent: request?.headers?.['user-agent'] || '',
      appId: targetAppId,
      details: { fromAppId: actor?.appId || null, toAppId: targetAppId }
    });
  } catch (err) {
    log.warn(`[Session] 换签审计写入失败: appId=${targetAppId}, userId=${userId}, err=${err?.message}`);
  }

  return { ok: true, appId: targetAppId, sessionId: sess?.sessionId ?? null };
}

/**
 * 清除所有认证 Cookie（access_token + sid + sid_r）
 * @param {object} reply - Fastify reply
 */
/**
 * 清除登录态 Cookie（临时退出：清 sid/sid_r，保留凭证 cookie 供下次免切）
 *
 * 临时退出语义：
 * - 清 sid：立即登出，刷新不再恢复登录态
 * - 清 sid_r：不能走自动刷新，必须重新认证（免切或密码）
 * - 保留凭证 cookie k_<HMAC(uid)>：个人设备"记住我"的免切凭证仍在，
 *   下次打开登录弹窗可免密切回（公共设备本就没该 cookie，无残留风险）
 * @param {object} reply - Fastify reply
 */
function clearAuthCookies(reply, cookies) {
  reply.clearCookie('access_token', { path: '/' });
  reply.clearCookie('sid', { ...COOKIE_OPTIONS.SID });
  /*
   * 🔴 按应用分名的 `sid_<app>` 必须一并清掉。
   *
   * 开了 `session.cookieScopedByApp` 之后，浏览器里根本没有裸 `sid` —— 登录写的是
   * `sid_admin`。只清裸名等于什么都没清：用户点了「退出登录」，下一个 `/api/admin`
   * 请求又带着 `sid_admin` 认回同一个会话，界面上退出了、实际还登着（刷新就回来）。
   *
   * 清哪些：**请求实际带来的那些**，不猜应用名。`/api/auth`、`/api/admin` 都是同源
   * 同 path，浏览器会把所有 `sid_*` 一起送来，逐个 clear 即可覆盖多应用登录的场景。
   *
   * @param {object} [cookies] 请求 cookie 表（`request.cookies`）；不传则只清裸名
   */
  for (const name of Object.keys(cookies || {})) {
    if (!name.startsWith(`${COOKIE_SID}_`)) continue;
    reply.clearCookie(name, { ...COOKIE_OPTIONS.SID });
  }
  // sid_r 的 path 收窄到刷新端点，clear 时 path 必须一致才能清掉
  reply.clearCookie('sid_r', { ...COOKIE_OPTIONS.SID_R });
}

/**
 * 动态切换当前会话的"记住我"状态，同步更新 Cookie
 *
 * @param {number} userId - 用户内部 ID
 * @param {string} sessionId - 当前会话 ID
 * @param {number} [accessCount=0] - 当前 accessCount（sid 重新签名用）
 * @param {boolean} rememberMe - 是否长期登录
 * @param {object} reply - Fastify reply
 * @returns {Promise<{ok:true, rememberMe:boolean} | {ok:false, statusCode:number, body:object}>}
 */
/**
 * 动态切换当前会话的"记住我"状态（update-remember-me 路由调用）
 *
 * Redis 侧（updateRememberMe）：session TTL + refreshToken 增删（family 由 session.js 管理）
 * Cookie 侧（本函数）：sid TTL + sid_r 写删 + **凭证 cookie k_<HMAC(uid)> 写删**
 *
 * 凭证 cookie 实时同步：
 * - 开启：updateRememberMe 返回新 refreshToken → 写入凭证 cookie（供免切读取）+ 下发 sid_r
 * - 关闭：清凭证 cookie（旧 refreshToken 已在 Redis 删除）+ 清 sid_r（退回 30min 短期会话）
 *
 * @param {number} userId 用户 ID
 * @param {string} uid 用户 uid（派生凭证 cookie 名 = HMAC(uid)）
 * @param {string} sessionId 会话 ID
 * @param {number} [accessCount=0] 访问次数（sid 签名）
 * @param {boolean} rememberMe 是否长期登录
 * @param {object} reply - Fastify reply（设/清 cookie）
 * @param {string} [appId] 会话所属应用（开了 cookieScopedByApp 时写 `sid_<appId>`，不能写裸 `sid`）
 * @returns {Promise<{ok:boolean, rememberMe:boolean, accountKey:string|null}>}
 *   accountKey 非空（=uid）表示已写凭证 cookie，供前端记录该账号 rememberMe=true
 */
async function updateRememberMeCookies(userId, uid, sessionId, accessCount, rememberMe, reply, appId) {
  if (!sessionId) {
    return { ok: false, statusCode: 401, body: { code: 401, message: '未登录' } };
  }

  // 1. 切换 Redis 侧状态：session TTL + refresh token 增删（family 由 session.js 管理）
  let result;
  try {
    result = await updateRememberMe(userId, sessionId, !!rememberMe);
  } catch (err) {
    // 判 err.code 而非 err.message（fullstack-rules：禁止用 message 做控制流）
    if (err.code === 'SESSION_NOT_FOUND') {
      return { ok: false, statusCode: 401, body: { code: 401, message: '会话已失效，请重新登录' } };
    }
    throw err;
  }

  // 2. 更新 sid cookie（TTL 随 rememberMe 变长/短）
  //    必须写会话所属应用的分离名（`sid_<appId>`，与 session.js 续期同口径）：
  //    写裸 `sid` 会让该会话被所有应用共享，破坏 `cookieScopedByApp` 的隔离。
  const ttl = rememberMe ? LONG_SESSION_TTL : SHORT_SESSION_TTL;
  reply.setCookie(sidCookieName(appId), signCookie(sessionId, accessCount || 0), {
    ...COOKIE_OPTIONS.SID,
    maxAge: ttl
  });

  // 3. 凭证 cookie k_<HMAC(uid)> 实时写删（per-account 免切凭证）
  const cookieName = uid ? accountKeyForUid(uid) : null;

  if (rememberMe && result.refreshToken && cookieName) {
    // 开启：下发 sid_r（path=刷新端点）+ 写凭证 cookie（供免切读取）
    reply.setCookie('sid_r', signCookie(result.refreshToken, 0), {
      ...COOKIE_OPTIONS.SID_R,
      maxAge: REFRESH_TOKEN_TTL
    });
    reply.setCookie(cookieName, result.refreshToken, USER_COOKIE_OPTS);
    return { ok: true, rememberMe: true, accountKey: uid };
  }

  // 关闭：清 sid_r + 清凭证 cookie（旧 refreshToken 已在 Redis 删除，cookie 残留无意义）
  reply.clearCookie('sid_r', { ...COOKIE_OPTIONS.SID_R });
  if (cookieName) {
    reply.clearCookie(cookieName, USER_COOKIE_OPTS);
  }
  return { ok: true, rememberMe: false, accountKey: null };
}

/**
 * 用 accountKey 免密切换账号（HttpOnly 凭证 cookie 模型）
 *
 * 前端 localStorage 存 {[accountKey]: {name, avatar}}（accountKey = uid 明文，不存 rt）。
 * 切换时前端发 accountKey(=uid)，后端用 accountKeyForUid(uid) = HMAC(uid) 派生 cookie 名
 * → 读 HttpOnly cookie 的 refreshToken → refreshSessionCore 验证轮转 → 下发新 sid/sid_r + 更新该 cookie 的 rt。
 *
 * refreshToken 全程在 HttpOnly cookie（JS 读不到），防 XSS 窃凭证。
 * accountKey 是 uid 明文（身份标识，非凭证）；cookie 名是 HMAC(uid)（不可逆），两者分离。
 *
 * @param {object} request - Fastify request（读 cookie / ip / user-agent）
 * @param {object} reply - Fastify reply（设 sid/sid_r + 更新 user cookie）
 * @param {string} accountKey - 前端 localStorage 的目标账号 key（uid 明文）
 * @returns {Promise<{action:'switched', user:object} | {action:'need_password'}>}
 */
async function switchAccount(request, reply, accountKey) {
  // accountKey = uid 明文，必须是**字符串**：传对象/数字/数组会让
  // accountKeyForUid 抛 INVALID_PARAM（→ 500，看起来像服务端故障）。
  // 语义上这等同于"凭证不可用"，走 need_password 降级分支即可。
  if (typeof accountKey !== 'string' || accountKey.length === 0) return { action: 'need_password' };

  // accountKey 即 uid，派生 HttpOnly 凭证 cookie 名 = HMAC(uid)
  const cookieName = accountKeyForUid(accountKey);
  const refreshToken = request?.cookies?.[cookieName];
  if (!refreshToken) {
    // 该账号无凭证 cookie（非记住我 / 已登出撤销 / cookie 过期）→ 走密码登录
    return { action: 'need_password' };
  }

  // 用 refreshToken 走刷新轮转（复用 refreshSessionCore：验证 + 轮转新 sid/sid_r）
  const result = await switchSessionByRefreshToken(refreshToken, request, reply);
  if (!result) {
    // 目标账号 refreshToken 失效（已轮转/被吊销/用户禁用）→ 清目标 user cookie
    // （当前账号 sid/sid_r 仍有效，未切换，不清；前端删 localStorage 目标项 + 走密码登录）
    reply.clearCookie(cookieName, USER_COOKIE_OPTS);
    return { action: 'need_password' };
  }

  // 轮转后旧 refreshToken 已标 rotated 失效，更新该 user cookie 为新 refreshToken
  reply.setCookie(cookieName, result.refreshToken, USER_COOKIE_OPTS);

  return { action: 'switched', user: result.user };
}

/**
 * 彻底撤销某账号的记住我凭证（"忘掉该账号"用）
 *
 * 前端发 accountKey(=uid)，后端用 accountKeyForUid(uid) 派生 cookie 名 → 读 rt cookie
 * → revokeRememberMe + 清该凭证 cookie。下次该账号需重新输密码登录。
 *
 * **Cookie Path 问题**：k_* cookie 的 path 收窄到 `/api/auth/v1/switch-account`，
 * 浏览器不会向 `/api/auth/v1/saved-accounts/revoke` 端点发送该 cookie。
 * 因此本函数采用双路径策略：
 * 1. 优先从 cookie 读 refreshToken（兼容将来 path 调整）
 * 2. Cookie 不可达时，走服务端安全索引兜底：uid → userId → userRefreshStore → revokeRememberMe
 *
 * @param {object} request - Fastify request
 * @param {object} reply - Fastify reply
 * @param {string} accountKey - 前端 localStorage 的目标账号 key（uid 明文）
 */
async function removeSavedAccount(request, reply, accountKey) {
  if (!accountKey) return;
  const cookieName = accountKeyForUid(accountKey);
  const refreshToken = request?.cookies?.[cookieName];

  if (refreshToken) {
    // 路径 1：cookie 可达（兼容 path 放宽后的场景）
    await revokeRememberMe(refreshToken);
  } else {
    // 路径 2：cookie path 收窄导致不可达，走服务端索引兜底
    // uid → User.userId → userRefreshStore（Redis 逆索引）→ 逐个 revokeRememberMe
    try {
      const User = getModel('User');
      const user = await User.findOne({ where: { uid: accountKey }, attributes: ['id'] });
      if (user) {
        const rts = await userRefreshStore.zRangeByScore(String(user.id), '-inf', '+inf');
        for (const rt of rts) {
          await revokeRememberMe(rt);
        }
      }
    } catch (err) {
      log.error(`[Auth] 撤销免切凭证失败: ${err?.message}`, err);
      throw new Error('服务端凭证撤销失败，请稍后重试', { cause: err });
    }
  }

  reply.clearCookie(cookieName, USER_COOKIE_OPTS);
  // 清 sid_r cookie（若当前浏览器持有的正是该账号的 sid_r）
  reply.clearCookie(COOKIE_SID_R, { ...COOKIE_OPTIONS.SID_R });
}

/**
 * 是否为交互式登录会话凭证（非个人令牌 / OAuth Bearer / M2M client_token）
 *
 * 账号安全类接口（会话管理、注销申请、第三方账号绑定、令牌管理）只允许浏览器登录
 * 会话调用：这些动作影响账号本身，不能由某个应用作用域下的长期令牌代办
 * （令牌作用域只能约束到应用接口，共享系统 requestAppId=null 不会被 guard 拦截）。
 *
 * @param {object|null} user request.state.user
 * @returns {boolean} 会话凭证返回 true
 */
function isInteractiveSessionUser(user) {
  const tokenType = user?.tokenType;
  return !tokenType || !['api_token', 'bearer', 'client_token'].includes(String(tokenType));
}

export {
  bindTokenToCookie,
  bindSessionToCookie,
  grantAppSession,
  clearAuthCookies,
  updateRememberMeCookies,
  switchAccount,
  removeSavedAccount,
  isInteractiveSessionUser
};

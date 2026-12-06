/**
 * 第三方账号绑定：OAuth2 授权码流程引擎
 *
 * 只做**绑定**（已有账号 → 关联第三方），不做第三方登录 —— 登录是另一条链路
 * （没有本地账号时怎么建号、用户名怎么取、要不要合并，都是产品决策）。
 *
 * ── 安全边界（四条，缺一条就能被人拿别人的账号绑到自己名下）──
 * 1. `userId` **只在发起授权时**从会话取，回调时从 state 里读；
 *    回调是浏览器 302 过来的，没有 Bearer 凭证，任何"从请求里拿 userId"的写法都等于越权。
 * 2. state 是 32 字节随机串，服务端存（Redis / MapStore）+ 一次性消费 + TTL。
 *    它同时承担 CSRF 防护：没有 state 的回调一律拒。
 * 3. PKCE 的 `code_verifier` **只存在服务端 state 里**，不进浏览器。
 * 4. `clientSecret` / `code` / `access_token` 一律不进日志、不进错误信息。
 *
 * @author yijiu2025
 * @since 2026-11-22
 */
import crypto from 'node:crypto';

import { getStore } from '../../../framework/persistence/redis/index.js';
import { createLogger } from '../../../framework/support/log/index.js';

import { resolveProvider, identityConfig, pickPath } from '../config/identity.js';
import { findByProviderUid, createRow } from '../dao/identity-binding.js';
// 复用同一套错误类型：路由层只需翻译一种错误，不用按来源分支
import { IdentityServiceError } from './identity.service.js';

const log = createLogger('app.user.services.identity-oauth');

/** state 存储命名空间（Redis 模式下自动带前缀） */
const STATE_NAMESPACE = 'identity_oauth_state';

/** state 键前缀：与同命名空间内的其他键区分 */
const STATE_KEY_PREFIX = 'state:';

/** 回调端点路径后缀（与路由文件里的两条路由必须保持兄弟关系，见 buildRedirectUri） */
const CALLBACK_SUFFIX = 'callback';

/** 单实例 store（首次使用时创建：getStore 会按当时的 Redis 配置选后端） */
let stateStoreInstance = null;

/** 测试替身（避免单测必须连 Redis） */
let stateStoreOverride = null;

/**
 * 取 state 存储
 *
 * @returns {object} KV 存储（支持 get / set / del）
 */
function stateStore() {
  if (stateStoreOverride) return stateStoreOverride;
  if (!stateStoreInstance) stateStoreInstance = getStore(STATE_NAMESPACE);
  return stateStoreInstance;
}

/**
 * 注入 state 存储（**仅供测试**）
 *
 * @param {object|null} store 替身存储；传 null 恢复真实存储
 * @returns {void}
 */
function setStateStoreForTesting(store) {
  stateStoreOverride = store || null;
}

/**
 * 随机串（base64url，无 padding）
 *
 * 用 base64url 而不是 hex：同样字节数下字符更短，且可直接放进 query / form 不必转义。
 *
 * @param {number} [bytes=32] 随机字节数
 * @returns {string} 随机串
 */
function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}

/**
 * 生成 PKCE 对（S256）
 *
 * @returns {{ verifier: string, challenge: string }} verifier 与服务端保存，challenge 发给对方
 */
function createPkcePair() {
  const verifier = randomToken(32);
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

/**
 * 由发起授权的请求推导回调地址
 *
 * 🔴 回调地址在"发起授权"与"换令牌"两次请求里**必须完全一致**，否则对方直接拒绝
 * （GitHub 报 `redirect_uri_mismatch`，Google 报 `redirect_uri_mismatch` 同样含糊）。
 * 因此这里算出来的值会存进 state，换令牌时用的是**同一份字符串**，不重新推导 ——
 * 反向代理改写 Host / 协议时，重新推导两次结果可能不同。
 *
 * 路径取当前请求 URL 的最后两段（`<provider>/authorize` → `<provider>/callback`），
 * provider 段一律用入参重写：路由参数与请求路径的大小写/mock 场景下未必字面相同，
 * 而回调地址必须与真实端点完全一致。前缀（`/api/user/v1`）跟着请求走，换前缀不会静默失效。
 *
 * @param {object} request Fastify 请求
 * @param {string} provider provider 标识
 * @param {string} [publicBaseUrl] 配置里的对外地址（反向代理场景必填）
 * @returns {string} 绝对回调地址
 */
function buildRedirectUri(request, provider, publicBaseUrl) {
  const base = String(publicBaseUrl || '').replace(/\/+$/, '');
  const pathname = String(request?.url || '').split('?')[0];
  const fallback = `/api/user/v1/identities/${provider}/${CALLBACK_SUFFIX}`;
  const callbackPath = /\/[^/]+\/authorize$/.test(pathname)
    ? pathname.replace(/\/[^/]+\/authorize$/, `/${provider}/${CALLBACK_SUFFIX}`)
    : fallback;

  if (base) return `${base}${callbackPath}`;

  // request.protocol 在 trustProxy 打开时会读 X-Forwarded-Proto，否则恒为 http
  const proto = request?.protocol || 'http';
  const host = request?.headers?.host || request?.host || 'localhost';
  return `${proto}://${host}${callbackPath}`;
}

/**
 * 发起绑定授权：生成 state（含 PKCE）并拼出对方的授权地址
 *
 * @param {object} params 参数
 * @param {number} params.userId 当前登录用户（来自会话）
 * @param {string} params.provider provider 标识
 * @param {object} params.request Fastify 请求（用于推导回调地址）
 * @returns {Promise<{ authorizeUrl: string, expiresIn: number }>} 授权地址与 state 有效期（秒）
 * @throws {IdentityServiceError} provider 未登记 / 未接入 / 未配置
 */
async function authorize({ userId, provider, request }) {
  const resolved = resolveProvider(provider);
  if (!resolved.available || !resolved.config) {
    throw new IdentityServiceError(resolved.reason || '该平台暂不支持绑定', 400);
  }

  const cfg = resolved.config;
  const state = randomToken(32);
  const pkce = cfg.usePkce === true ? createPkcePair() : { verifier: '', challenge: '' };
  const redirectUri = buildRedirectUri(request, resolved.provider, identityConfig().publicBaseUrl);

  const payload = {
    userId: Number(userId),
    provider: resolved.provider,
    redirectUri,
    codeVerifier: pkce.verifier,
    createdAt: Date.now()
  };

  const ttl = Number(cfg.stateTtl) > 0 ? Number(cfg.stateTtl) : 600;
  await stateStore().set(`${STATE_KEY_PREFIX}${state}`, JSON.stringify(payload), ttl);

  const url = new URL(cfg.authorizeUrl);
  url.searchParams.set('client_id', cfg.clientId);
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('state', state);
  if (cfg.scope) url.searchParams.set('scope', cfg.scope);
  if (pkce.challenge) {
    url.searchParams.set('code_challenge', pkce.challenge);
    url.searchParams.set('code_challenge_method', 'S256');
  }

  log.info(`ℹ️ [IdentityOAuth] 发起绑定：provider=${resolved.provider} userId=${payload.userId}`);

  return { authorizeUrl: url.toString(), expiresIn: ttl };
}

/**
 * 消费 state（一次性）
 *
 * 🔴 两个后端的返回形态**不同**，这里必须兼容：
 *   - `RedisStore.get` 内部已 `safeParse`，拿到的是**对象**；
 *   - `MapStore.get`（clone 默认 false）原样返回我们写进去的**字符串**。
 * 按字符串再 `JSON.parse` 一次，Redis 模式下会抛错并被当成"state 不存在" ——
 * 表现是"明明点了绑定，回来就说授权已超时"，而且只有接了 Redis 的部署才复现。
 *
 * @param {string} state state 串
 * @returns {Promise<object|null>} 载荷；不存在 / 已被消费 / 内容损坏 → null
 */
async function consumeState(state) {
  if (!state) return null;
  const key = `${STATE_KEY_PREFIX}${state}`;
  let raw;
  try {
    raw = await stateStore().get(key);
  } catch (err) {
    // 存储不可用 = 无法校验来源，必须 fail-closed
    log.error(`❌ [IdentityOAuth] state 读取失败：${err.message}`);
    return null;
  }
  if (!raw) return null;

  // 先删再解析：即使后续解析失败，这个 state 也不能再用第二次
  // （方法名是 delete —— 与 MapStore 一致；`del` 只存在于部分封装层，不存在于这两个后端）
  try {
    await stateStore().delete(key);
  } catch {
    /* 删除失败不影响本次判定：TTL 到点自清 */
  }

  try {
    const payload = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!payload || typeof payload !== 'object') return null;
    if (!Number.isInteger(payload.userId) || payload.userId <= 0) return null;
    if (!payload.provider) return null;
    return payload;
  } catch {
    return null;
  }
}

/**
 * 解析令牌端点响应
 *
 * 按 Content-Type 走：JSON 直接 parse，其他按 querystring 解析。
 * 只保留"能取到 access_token"这一条判据 —— 各家成功时的附加字段都不一致，
 * 逐字段建模只会漏。
 *
 * @param {Response} response fetch 响应
 * @returns {Promise<Record<string, string>>} 字段表
 */
async function parseTokenResponse(response) {
  const contentType = String(response.headers?.get?.('content-type') || '');
  const text = await response.text();

  if (contentType.includes('json') || /^[[{]/.test(text.trim())) {
    const data = JSON.parse(text);
    return data && typeof data === 'object' ? data : {};
  }

  return Object.fromEntries(new URLSearchParams(text));
}

/**
 * 换 access_token
 *
 * @param {object} params 参数
 * @param {object} params.cfg provider 配置
 * @param {string} params.code 授权码
 * @param {string} params.redirectUri 与发起授权时一致的绝对地址
 * @param {string} [params.codeVerifier] PKCE verifier
 * @returns {Promise<string>} access_token
 * @throws {IdentityServiceError} 网络失败 / 对方返回错误 / 没有 access_token
 */
async function exchangeCode({ cfg, code, redirectUri, codeVerifier }) {
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    redirect_uri: redirectUri,
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret
  });
  if (codeVerifier) body.set('code_verifier', codeVerifier);

  let response;
  try {
    response = await fetch(cfg.tokenUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json'
      },
      body,
      // 🔴 必须限时：对方不可达时回调请求不能挂着
      signal: AbortSignal.timeout(Number(cfg.httpTimeout) > 0 ? Number(cfg.httpTimeout) : 8000)
    });
  } catch (err) {
    log.error(`❌ [IdentityOAuth] 令牌端点不可达：${err.message}`);
    throw new IdentityServiceError('第三方平台暂时无法访问，请稍后重试', 502);
  }

  let data;
  try {
    data = await parseTokenResponse(response);
  } catch {
    throw new IdentityServiceError('第三方平台返回了无法识别的内容', 502);
  }

  if (!response.ok || data.error || !data.access_token) {
    // error / error_description 是对方给的诊断信息，不含我方密钥，可以进日志（不进响应）
    const detail = data.error
      ? `${data.error}${data.error_description ? `: ${data.error_description}` : ''}`
      : `HTTP ${response.status}`;
    log.warn(`⚠️ [IdentityOAuth] 换取令牌失败：${detail}`);
    throw new IdentityServiceError('授权已失效或已被使用，请重新发起绑定', 400);
  }

  return String(data.access_token);
}

/**
 * 取第三方用户信息
 *
 * @param {object} params 参数
 * @param {object} params.cfg provider 配置
 * @param {string} params.accessToken 令牌
 * @returns {Promise<object>} 用户信息
 * @throws {IdentityServiceError} 网络失败 / 非 2xx / 非对象
 */
async function fetchProfile({ cfg, accessToken }) {
  let response;
  try {
    response = await fetch(cfg.userInfoUrl, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        ...(cfg.userInfoHeaders || {}),
        Authorization: `Bearer ${accessToken}`
      },
      signal: AbortSignal.timeout(Number(cfg.httpTimeout) > 0 ? Number(cfg.httpTimeout) : 8000)
    });
  } catch (err) {
    log.error(`❌ [IdentityOAuth] 用户信息端点不可达：${err.message}`);
    throw new IdentityServiceError('第三方平台暂时无法访问，请稍后重试', 502);
  }

  if (!response.ok) {
    log.warn(`⚠️ [IdentityOAuth] 用户信息接口返回 HTTP ${response.status}`);
    throw new IdentityServiceError('无法读取第三方账号信息，请重试', 502);
  }

  let profile;
  try {
    profile = await response.json();
  } catch {
    throw new IdentityServiceError('第三方平台返回了无法识别的内容', 502);
  }

  if (!profile || typeof profile !== 'object') {
    throw new IdentityServiceError('第三方平台返回了无法识别的内容', 502);
  }

  return profile;
}

/**
 * 完成绑定：校验 state → 换令牌 → 取资料 → 写绑定
 *
 * @param {object} params 参数
 * @param {string} params.provider 回调里的 provider（必须与 state 里的一致）
 * @param {string} [params.code] 授权码
 * @param {string} [params.state] state
 * @param {string} [params.error] 对方回传的错误码（用户拒绝授权时会带）
 * @returns {Promise<{ provider: string, label: string, alreadyBound: boolean }>} 结果
 * @throws {IdentityServiceError} 任何一步失败
 */
async function complete({ provider, code, state, error: providerError }) {
  if (providerError) {
    throw new IdentityServiceError(
      providerError === 'access_denied' ? '你取消了授权' : `第三方平台返回错误：${providerError}`,
      400
    );
  }
  if (!code) throw new IdentityServiceError('回调缺少授权码', 400);
  if (!state) throw new IdentityServiceError('回调缺少 state，无法确认请求来源', 400);

  const payload = await consumeState(state);
  if (!payload) throw new IdentityServiceError('授权已超时或已使用，请重新发起绑定', 400);

  if (payload.provider !== provider) {
    // provider 不一致说明 state 是从另一个平台骗来的，直接作废
    throw new IdentityServiceError('授权来源与回调不匹配，请重新发起绑定', 400);
  }

  const resolved = resolveProvider(provider);
  if (!resolved.available || !resolved.config) {
    throw new IdentityServiceError(resolved.reason || '该平台暂不支持绑定', 400);
  }

  const cfg = resolved.config;
  const accessToken = await exchangeCode({
    cfg,
    code,
    redirectUri: payload.redirectUri,
    codeVerifier: cfg.usePkce === true ? payload.codeVerifier : ''
  });
  const profile = await fetchProfile({ cfg, accessToken });

  const rawUid = pickPath(profile, cfg.uidField);
  if (rawUid === undefined || rawUid === null || String(rawUid).trim() === '') {
    log.warn(`⚠️ [IdentityOAuth] 用户信息里没有 uidField=${cfg.uidField}（provider=${provider}）`);
    throw new IdentityServiceError('无法识别第三方账号标识，请重试', 502);
  }
  const providerUid = String(rawUid).trim();
  const rawName = pickPath(profile, cfg.nameField);
  const displayName = rawName === undefined || rawName === null ? null : String(rawName).trim() || null;

  const existing = await findByProviderUid({ provider, providerUid });
  if (existing) {
    if (Number(existing.user_id) === payload.userId) {
      // 重复点一次不该报错：结果与"刚绑上"对用户是同一件事
      return { provider, label: resolved.label, alreadyBound: true };
    }
    log.warn(`⚠️ [IdentityOAuth] 第三方账号已被其他用户绑定：provider=${provider}`);
    throw new IdentityServiceError(`该${resolved.label}账号已绑定到其他用户，请先在那边解绑`, 409);
  }

  await createRow({ userId: payload.userId, provider, providerUid, displayName });
  log.info(`ℹ️ [IdentityOAuth] 绑定成功：provider=${provider} userId=${payload.userId}`);

  return { provider, label: resolved.label, alreadyBound: false };
}

const identityOAuthService = { authorize, complete };

export {
  identityOAuthService,
  authorize,
  complete,
  buildRedirectUri,
  createPkcePair,
  randomToken,
  setStateStoreForTesting,
  STATE_NAMESPACE,
  STATE_KEY_PREFIX
};
export default identityOAuthService;

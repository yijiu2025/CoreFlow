/**
 * Cookie 签名与验证工具
 *
 * 使用 HMAC-SHA256 对 Session ID 签名，防止客户端篡改 Cookie 内容。
 * 每次请求验证时递增 accessCount 并重新签名，实现 Cookie 的轮转更新。
 *
 * Cookie 格式: payload.signature
 * - payload: base64url(sessionId:accessCount) — 内部编码，外部不可读
 * - signature: HMAC-SHA256(payload, SESSION_SECRET)
 *
 * 配置常量：
 * - COOKIE_SID: 短期/长期会话 Cookie 名称（默认 "sid"）
 * - COOKIE_SID_R: 长期登录刷新令牌 Cookie 名称（默认 "sid_r"）
 * - SHORT_SESSION_TTL: 30分钟（不勾选"记住我"）
 * - LONG_SESSION_TTL: 1个月/30天（勾选"记住我"，sid cookie maxAge）
 * - REFRESH_TOKEN_TTL: 半年/180天（sid_r cookie maxAge，remember 凭证有效期）
 *
 * 文件结构（自上而下）：
 * 1. 原始常量（TTL / 路径 / Cookie 名）
 * 2. SESSION_SECRET 校验（生产强校验，签名密钥来源）
 * 3. 部署策略派生配置（sameSite/secure/domain，统一出口 COOKIE_POLICY）
 * 4. Cookie 选项策略（COOKIE_OPTIONS / USER_COOKIE_OPTS）
 * 5. 签名/验证/派生函数（signCookie / verifyCookie / accountKeyForUid）
 *
 * @author yijiu2025
 * @since 2026-07-13
 * @since 2026-09-09 结构重排：原始常量→派生配置→函数；公共函数补 INVALID_PARAM 校验
 */
import crypto from 'node:crypto';
import { createLogger } from '../../../support/log/index.js';
import { authSessionConfig } from '../session/session-config.js';
import { listAppConfigs } from '../../../config/app-registry.js';

const log = createLogger('framework.auth.cookie');

// ── 1. 原始常量 ──

/** sid_r 刷新端点路径（sid_r cookie 的 path，只在该端点携带） */
const REFRESH_COOKIE_PATH = '/api/auth/v1/refresh-session';

/** 短期登录: sid cookie maxAge (秒) */
const SHORT_SESSION_TTL = 1800; // 30分钟

/** 长期登录: sid cookie maxAge (秒) — 1 个月（30 天） */
const LONG_SESSION_TTL = 2592000; // 30天

/**
 * sid_r cookie maxAge (秒) — 30 天
 * sid 过期时用 sid_r 自动续期；sid_r 自身滑动 30 天（每次刷新重置）
 */
const REFRESH_TOKEN_TTL = 2592000; // 30天

/**
 * 登录凭证 cookie maxAge (秒) — 半年（180 天）
 * 记住我账号的长期凭证（user_<uid> cookie + refreshToken 映射 TTL）。
 * sid_r 失效后凭此恢复；半年不使用或被踢下线即失效，需重新登录。
 */
const USER_COOKIE_TTL = 15552000; // 180天

/** 旧 sid_r 轮转后保留"已轮转"标记的时长（秒），用于复用盗用检测；默认 7 天。
 *  兜底最小 60 秒，防负数/0 导致 Redis TTL 异常（永不过期或立即失效）。 */
// ⚠️ 启动快照（仅为兼容既有导出）：真正生效值请在写入时读
// authSessionConfig().rotatedRetentionSeconds（支持 data/auth_config.json 热改）
const ROTATED_RETENTION = Math.max(60, Number(authSessionConfig().rotatedRetentionSeconds) || 604800);

/** Cookie 名称 */
const COOKIE_SID = 'sid';
const COOKIE_SID_R = 'sid_r';

/**
 * sid cookie 是否按应用分名（`session.cookieScopedByApp`，默认 false）
 *
 * @returns {boolean} 是否启用按应用分名
 */
function cookieScopedByApp() {
  // authSessionConfig() 返回的已是 session 分组本身（见 session-config.js:74），
  // 不能再取一层 .session —— 那会让分名开关永远读到 undefined。
  return authSessionConfig()?.cookieScopedByApp === true;
}

/**
 * 某个应用的 sid cookie 名
 *
 * 关闭分名时恒为 `sid`（旧行为，零改动）。开启后为 `sid_<app>`，
 * 于是 A/B 两个应用在同一 host 下**各自保留一份会话**，登录 B 不再覆盖 A。
 *
 * appId 只保留字母数字/下划线/短横，`GLOBAL` 与空值一律回落 `sid`。
 *
 * @param {string} [appId] 应用标识
 * @returns {string} cookie 名
 */
function sidCookieName(appId) {
  if (!cookieScopedByApp()) return COOKIE_SID;
  const key = String(appId || '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '');
  if (!key || key === 'global') return COOKIE_SID;
  return `${COOKIE_SID}_${key}`;
}

/**
 * 归属同一权限域的兄弟登录客户端列表
 *
 * `src/app/<app>/config.js` 声明 `permission_app_id` 后，该登录客户端与命名空间所属
 * API 路由（如 `model-retrosyn` 与 `retrosyn`）共用同一权限空间，guard 层也已按
 * `resolvePermissionAppId` 放行。开启 `cookieScopedByApp` 时，登录写的是
 * `sid_<登录客户端>`（如 `sid_model-retrosyn`），而请求路由解析出的 `requestAppId`
 * 是命名空间（如 `retrosyn`）—— 若只读 `sid_<requestAppId>`，这些合法会话会 401，
 * 模型后台登录随即被前端误判为本地管理密码失效。
 *
 * 本函数只列出「permission_app_id 等于当前权限域」的兄弟客户端，不放松真正的跨应用
 * 隔离（如 `sid_admin` / `sid_vault` 仍互不认领），且只在 `cookieScopedByApp` 开启时
 * 参与候选。
 *
 * @param {string|null|undefined} appId 请求所属应用（或权限命名空间）
 * @returns {string[]} 兄弟客户端 app_id（去重、已排序）
 */
function siblingPermissionClients(appId) {
  if (!appId || !cookieScopedByApp()) return [];
  const namespace = String(appId);
  const out = new Set();
  for (const cfg of listAppConfigs()) {
    if (!cfg?.app_id || !cfg?.permission_app_id) continue;
    if (String(cfg.permission_app_id) === namespace) out.add(String(cfg.app_id));
  }
  return [...out].sort();
}

/**
 * 读取 sid 时的候选名（按命中顺序）
 *
 * 先试该应用专属名，再回落裸 `sid`：开启分名的**迁移期**，用户手里还握着旧 cookie，
 * 直接只读新名会让所有人瞬间掉线。回落项会在下一次登录写新名后自然淘汰。
 *
 * 🔴 共享系统（`appId` 解析为空）必须把请求里**实际存在的 `sid_*` 全部列为候选**。
 *
 * 为什么：`resolveRequestApp` 只认 `system.json` 里声明了 `app_id` 的系统 —— 目前只有
 * `/api/admin` 一个。`/api/notice`、`/api/auth`、`/api/files`、`/api/system` 全都解析为
 * null，于是走本函数的"恒为裸 `sid`"分支。而开了 `cookieScopedByApp` 之后，登录与续期
 * 写的是 `sid_<appId>`（session.js:509 明确不许写裸名），裸 `sid` 在浏览器里**根本不存在**
 * ⇒ 这些系统永远取不到会话、恒 401。
 *
 * 后果不是"某个接口坏了"，而是整站死循环：控制台的 `/api/admin/v1/session/me` 正常 200，
 * 但首页顺带拉的 `/api/notice/v1/messages/unread` 恒 401 → 前端 401 拦截器清登录态跳
 * `/login?redirect=/dashboard` → 登录页守卫用 `me` 判定"已登录"又跳回 `/dashboard`
 * → 再次 401 …… 用户看到的就是地址栏在 login 与 dashboard 之间反复横跳。
 *
 * 安全性不受影响：候选扩展只发生在 `appId` 为空的分支，而这类请求在 guard 里本来就
 * **不参与会话归属校验**（guard.js:462「共享系统解析为 null，于是不参与校验」）——
 * 它们被设计成跨应用可用。带 `app_id` 的应用（`/api/admin`、`/api/vault`）仍然只认
 * 自己的 `sid_<app>` + 裸 `sid`，隔离边界不变。
 *
 * 同权限域的兄弟客户端（由 `permission_app_id` 声明）额外纳入候选，与 guard 的
 * `resolvePermissionAppId` 判据同源；不同权限域的 cookie 仍然互不认领。
 *
 * @param {string} [appId] 应用标识
 * @param {Record<string, string>} [cookies] 请求 cookie 表；传入后共享系统才能枚举
 * @returns {string[]} 候选 cookie 名
 */
function sidCookieCandidates(appId, cookies) {
  const scoped = sidCookieName(appId);
  const siblings = siblingPermissionClients(appId).map(name => `${COOKIE_SID}_${name}`);
  const names = [scoped, ...siblings];
  if (scoped !== COOKIE_SID) return [...new Set([...names, COOKIE_SID])];
  // 分名关着 ⇒ 历史行为，只有裸 `sid` 一种可能
  if (!cookieScopedByApp()) return [COOKIE_SID];
  // 共享系统：裸 `sid` 优先（迁移期旧 cookie），再按名字枚举实际存在的分名 cookie。
  // 🔴 排除 `sid_r`（刷新令牌，path 收窄在 refresh-session）：它同样以 `sid_` 开头，
  //    混进候选会被当会话 id 验签成功、查 session 失败，白白拦截有效 sid（且清错 cookie）
  const scopedPresent = Object.keys(cookies || {})
    .filter(name => name.startsWith(`${COOKIE_SID}_`) && name !== COOKIE_SID_R)
    .sort();
  return [...new Set([COOKIE_SID, ...names, ...scopedPresent])];
}

// ── 2. SESSION_SECRET 校验 ──

// 生产环境必须显式配置 SESSION_SECRET，否则 HMAC 签名可被伪造 sid，直接拒绝启动
if (!process.env.SESSION_SECRET) {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('SESSION_SECRET 未配置：生产环境必须设置该环境变量（随机长字符串）');
  }
  log.warn('⚠️ [Auth] SESSION_SECRET 未配置，开发环境使用默认值，生产必须配置');
}
const SECRET = process.env.SESSION_SECRET || 'change-me-session-secret';

// ── 3. 部署策略派生配置 ──
//
// 同域/同主域部署（默认，推荐）：sameSite=lax，CSRF 防御最佳，无需任何配置。
// 前后端真跨站部署（不同站点域名直连 API）：浏览器不随跨站请求携带 lax/strict
// cookie（session 认证与 device_id 兜底全部失效），必须配置：
//   COOKIE_SAMESITE=none + COOKIE_SECURE=true（SameSite=None 强制要求 HTTPS）
// 并在 CORS 放行前端 origin（app.js CORS_ORIGINS）。生产推荐同域反代而非跨站直连。

/** cookie sameSite：COOKIE_SAMESITE（lax/none/strict），默认 lax */
const COOKIE_SAMESITE = process.env.COOKIE_SAMESITE || 'lax';

/** cookie secure：COOKIE_SECURE 显式指定；默认生产 true / 开发 false。
 *  SameSite=None 时浏览器强制要求 Secure，http 下 cookie 直接被拒收，自动纠正并告警 */
const COOKIE_SECURE =
  process.env.COOKIE_SECURE === 'true'
    ? true
    : process.env.COOKIE_SECURE === 'false'
      ? false
      : process.env.NODE_ENV === 'production';
const EFFECTIVE_SECURE = COOKIE_SAMESITE === 'none' ? true : COOKIE_SECURE;
if (COOKIE_SAMESITE === 'none' && !COOKIE_SECURE) {
  log.warn('⚠️ [Auth] COOKIE_SAMESITE=none 需要 COOKIE_SECURE=true（HTTPS），已自动纠正');
}

/** cookie domain：COOKIE_DOMAIN（跨子域共享时设主域如 .example.com），默认不设 */
const COOKIE_DOMAIN = process.env.COOKIE_DOMAIN || '';

/** 刷新类 cookie（sid_r / refresh_token）的 sameSite：默认维持 strict 加固
 *  （path 收窄到刷新端点，暴露面小）；跨站部署时随 COOKIE_SAMESITE 切 none */
const REFRESH_SAMESITE = process.env.COOKIE_SAMESITE || 'strict';

/** 统一 Cookie 策略出口：cookie.js 内部与 oauth21 cookie 选项均引用此对象 */
const COOKIE_POLICY = {
  sameSite: COOKIE_SAMESITE,
  secure: EFFECTIVE_SECURE,
  domain: COOKIE_DOMAIN,
  refreshSameSite: REFRESH_SAMESITE
};

/** domain 选项片段（COOKIE_DOMAIN 为空时不展开，避免覆盖 Fastify 默认） */
const COOKIE_DOMAIN_OPTS = COOKIE_DOMAIN ? { domain: COOKIE_DOMAIN } : {};

// ── 4. Cookie 选项策略 ──

/**
 * Cookie 配置常量
 */
const COOKIE_OPTIONS = {
  SID: {
    httpOnly: true,
    secure: COOKIE_POLICY.secure,
    sameSite: COOKIE_POLICY.sameSite,
    path: '/',
    ...COOKIE_DOMAIN_OPTS
  },
  // sid_r 仅在刷新端点携带：path 收窄到 /api/auth/v1/refresh-session + sameSite=strict（默认），
  // 避免长期 refresh token 在每个业务请求暴露（与 JWT 模式 refresh_token 一致）；
  // 跨站分离部署时随 COOKIE_SAMESITE=none 切换
  SID_R: {
    httpOnly: true,
    secure: COOKIE_POLICY.secure,
    sameSite: COOKIE_POLICY.refreshSameSite,
    path: REFRESH_COOKIE_PATH,
    ...COOKIE_DOMAIN_OPTS
  },
  // device_id：稳定设备标识 cookie，供风险检测 getDeviceId 读取基准。
  // 跨域 iframe 场景：oauth21 登录域写的 cookie posecraft 域带不过去，
  // 故 bind-session 时在 posecraft 域也写一份（用登录时生成的稳定值）。
  // HttpOnly（JS 不可读防泄露）+ 10 年长期 + path='/' 全域可读。
  DEVICE: {
    httpOnly: true,
    secure: COOKIE_POLICY.secure,
    sameSite: COOKIE_POLICY.sameSite,
    path: '/',
    maxAge: 10 * 365 * 24 * 60 * 60,
    ...COOKIE_DOMAIN_OPTS
  }
};

// ── 多账号免切凭证 cookie（HttpOnly，cookie 名 = HMAC(uid)）──
//
// 每账号一个 HttpOnly cookie 存其 refreshToken，cookie 名 = HMAC-SHA256(uid, SECRET)
// 前 16 hex（形如 k_<hex>，不可逆，非明文 uid）。accountKey 与 cookie 名分离：
//   - accountKey = uid 明文（前端 localStorage key + 切账号发送值，身份标识非凭证）
//   - cookie 名  = HMAC(uid)（HttpOnly，JS 不可读；后端用 accountKey 派生，无需解密）
// 同 uid → 同 HMAC → 同 cookie 名（确定性，自动去重）。
// JS 读不到 rt（HttpOnly）；localStorage 只存 accountKey(=uid) + name/avatar，即使泄露也非凭证。
// 无明文 uid 暴露风险：uid 本就是公开标识（= JWT sub），非凭证；换 SECRET 则 cookie 名全变
// → 旧凭证 cookie 读不到 → 强制重新登录（换 SECRET 前可主动清旧 cookie，否则旧 cookie 残留至过期）。

/** 凭证 cookie 选项（HttpOnly，JS 不可读；半年有效期，使用即续期） */
const USER_COOKIE_OPTS = {
  httpOnly: true,
  secure: COOKIE_POLICY.secure,
  sameSite: COOKIE_POLICY.sameSite,
  // path 收窄到 switch-account 端点：k_<HMAC(uid)> 凭证 cookie 只在切换账号时携带，
  // 不随业务请求发送（减少凭证暴露面；其他端点不读此 cookie）
  path: '/api/auth/v1/switch-account',
  maxAge: USER_COOKIE_TTL,
  ...COOKIE_DOMAIN_OPTS
};

// ── 5. 签名/验证/派生函数 ──

/**
 * 对 sessionId 签名，返回完整的 cookie 值
 * @param {string} sessionId 会话 ID
 * @param {number} [accessCount=0] 访问次数
 * @returns {string} 格式: payload.signature
 * @throws {Error} code=INVALID_PARAM 当 sessionId 非字符串或空
 */
function signCookie(sessionId, accessCount = 0) {
  if (!sessionId || typeof sessionId !== 'string') {
    const err = new Error('sessionId 参数无效');
    err.code = 'INVALID_PARAM';
    throw err;
  }
  const payload = Buffer.from(`${sessionId}:${accessCount}`).toString('base64url');
  const signature = crypto.createHmac('sha256', SECRET).update(payload).digest('hex');
  return `${payload}.${signature}`;
}

/**
 * 验证 cookie 值，返回解析结果或 null
 *
 * 契约：**任何**校验失败（格式/签名/payload 非法 base64url/非法 hex）统一返回 null，
 * 不区分失败原因（避免向调用方泄露校验细节），且**绝不抛异常**——签名比较与
 * base64url 解码均由外层 try 兜底（畸形输入会频繁出现，不能让它打崩调用方）。
 * 校验异常仅在 LOG_DEBUG 关键词命中时记日志，生产环境高频路径不刷屏。
 *
 * @param {string} cookieValue cookie 值 (格式: payload.signature)
 * @returns {{ sessionId: string, accessCount: number } | null}
 */
function verifyCookie(cookieValue) {
  if (!cookieValue || typeof cookieValue !== 'string') return null;

  // 按 '.' 分割为 2 段: payload, signature
  const dotIndex = cookieValue.indexOf('.');
  if (dotIndex <= 0) return null;

  const payload = cookieValue.substring(0, dotIndex);
  const signature = cookieValue.substring(dotIndex + 1);

  if (!payload || !signature) return null;

  try {
    // 验证签名
    const expected = crypto.createHmac('sha256', SECRET).update(payload).digest('hex');

    // 长度守卫必须比【字节】长度：timingSafeEqual 要求两 Buffer 字节数相等，否则抛
    // RangeError(ERR_CRYPTO_TIMING_SAFE_EQUAL_LENGTH)。而 Buffer.from(str,'hex') 遇到
    // 非法 hex 会静默截断（如 64 个 'z' -> 空 Buffer），故「比字符串长度」挡不住——
    // 攻击者提交 64 个非 hex 字符即可绕过字符串守卫并让本函数抛错，而调用链
    // （getSession / onRequest）无 try-catch，会打崩认证钩子且坏 cookie 永不清除。
    // 详见 docs/AUDIT-REPORT-2026-09-12.md 🔴-1。
    if (signature.length !== expected.length) return null;

    const expectedBuf = Buffer.from(expected, 'hex');
    const signatureBuf = Buffer.from(signature, 'hex');
    if (signatureBuf.length !== expectedBuf.length) return null;
    if (!crypto.timingSafeEqual(signatureBuf, expectedBuf)) {
      return null;
    }

    // 解码 payload
    const decoded = Buffer.from(payload, 'base64url').toString('utf-8');

    const colonIndex = decoded.indexOf(':');
    if (colonIndex <= 0) return null;

    const sessionId = decoded.substring(0, colonIndex);
    const accessCount = parseInt(decoded.substring(colonIndex + 1), 10);

    if (!sessionId || isNaN(accessCount)) return null;
    return { sessionId, accessCount };
  } catch (err) {
    // 本函数契约是「校验失败一律返回 null，绝不抛」：签名比较与 base64url 解码都
    // 可能因畸形输入（非法 hex / 非法 base64url）抛错，统一在此兜底。
    // 正常用户的过期/损坏 cookie 会频繁触发，全记日志会刷屏，
    // 仅 LOG_DEBUG 关键词命中时输出便于排障
    log.debug(`⚠️ [Auth] verifyCookie 解析异常: ${err?.message}`);
    return null;
  }
}

/**
 * 由 uid 生成凭证 cookie 名（HMAC-SHA256(uid, SECRET) 前 16 hex，带 k_ 前缀）
 * 用途：HttpOnly 凭证 cookie 的名字（后端用 accountKey=uid 派生，读 request.cookies[cookieName] 取 rt）。
 * 注意：此值不返回前端，前端 accountKey 直接用 uid 明文；二者分离。
 * 确定性：同 uid 永远相同（自动去重）；不可逆（非明文）；随 SECRET 变化。
 * @param {string} uid 用户 uid
 * @returns {string} 形如 k_<16hex>
 * @throws {Error} code=INVALID_PARAM 当 uid 非字符串或空（避免派生"undefined 用户"的凭证名）
 */
function accountKeyForUid(uid) {
  if (!uid || typeof uid !== 'string') {
    const err = new Error('uid 参数无效');
    err.code = 'INVALID_PARAM';
    throw err;
  }
  return `k_${crypto.createHmac('sha256', SECRET).update(uid).digest('hex').slice(0, 16)}`;
}

export {
  signCookie,
  verifyCookie,
  cookieScopedByApp,
  sidCookieName,
  sidCookieCandidates,
  COOKIE_OPTIONS,
  COOKIE_POLICY,
  SHORT_SESSION_TTL,
  LONG_SESSION_TTL,
  REFRESH_TOKEN_TTL,
  REFRESH_COOKIE_PATH,
  ROTATED_RETENTION,
  COOKIE_SID,
  COOKIE_SID_R,
  USER_COOKIE_OPTS,
  USER_COOKIE_TTL,
  accountKeyForUid
};

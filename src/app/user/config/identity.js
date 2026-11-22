/**
 * 第三方账号绑定（OAuth2 授权码）配置
 *
 * ── 三层优先级（全项目统一）──
 *   本文件的 `IDENTITY_DEFAULTS`  core 保底（删掉 src/config 也能启动）
 *   `src/config/identity_config.js`  静态覆盖（可选，只写要改的键）
 *   `data/identity_config.json`      运行期覆盖（**热改，无需重启**）
 *
 * 🔴 **clientSecret 不要写进 `src/config/identity_config.js`** —— 它在仓库里会被提交。
 *    密钥只写 `data/identity_config.json`（随 app-data 卷持久化、不入库）。
 *
 * ── 为什么只有 github / google 标 `supported: true` ──
 * 绑定引擎是"标准 OAuth2 授权码 + JSON 令牌 + JSON 用户信息"，这三家的协议才是这个形状：
 * - 微信：参数名是 `appid` / `secret` 而不是 `client_id` / `client_secret`，
 *   授权地址要带 `#wechat_redirect` 片段，令牌响应是 `text/plain` 的 querystring，
 *   拿 openid 还要再调一次 `/sns/userinfo`；
 * - QQ：令牌响应是 querystring，`/oauth2.0/me` 返回 `callback( {...} );` 包装；
 * - Apple：`client_secret` 是用私钥签出来的 JWT（有效期 6 个月），且回调是 `form_post`。
 * 硬塞进同一个引擎只会得到"配好了但一定失败"，而且失败点在对方服务器上、日志里看不出来。
 * 因此它们留在清单里标 `supported: false` 并写明原因，等真接入时按 provider 加适配器。
 *
 * @author yijiu2025
 * @since 2026-11-22
 */
import { createRuntimeConfig } from '../../../framework/config/runtime.js';
import { loadOverrides } from '../../../framework/config/overrides.js';

/**
 * 保底默认值
 *
 * 端点与 scope 是各平台公开且长期稳定的常量，写在这里；`clientId` / `clientSecret`
 * 一律留空 —— 空 = 未接入，接口把 `available` 置 false 并给出原因，前端按钮置灰。
 */
const IDENTITY_DEFAULTS = {
  /** state 有效期（秒）：一次性凭证，绑定 userId + provider + PKCE verifier */
  stateTtl: 600,

  /** 调对方令牌 / 用户信息接口的超时（毫秒）。上游不可达时不能挂死请求 */
  httpTimeout: 8000,

  /**
   * 对外访问本服务的绝对地址（如 `https://api.example.com`）
   *
   * 留空 = 按发起授权那次请求的 Host / 协议推导。**反向代理改写了 Host 时必须填**，
   * 否则推出来的 redirect_uri 与第三方后台登记的不一致，对方直接拒绝授权。
   */
  publicBaseUrl: '',

  /**
   * 绑定成功后的回跳地址（前端页面）
   *
   * 留空 = 回调直接渲染一张"可以关掉了"的自闭合小页面（弹窗流程用这个）。
   * 填了 = 302 过去并带上 `identity=bound&provider=xxx` 或 `identity=error&code=xxx`。
   * 只在"不用弹窗、整页跳转"的接入方式下才需要配。
   */
  returnUrl: '',

  /** 可绑定平台。键 = 前端与库里的 provider 标识，不要改 */
  providers: {
    github: {
      label: 'GitHub',
      supported: true,
      clientId: '',
      clientSecret: '',
      authorizeUrl: 'https://github.com/login/oauth/authorize',
      tokenUrl: 'https://github.com/login/oauth/access_token',
      userInfoUrl: 'https://api.github.com/user',
      scope: 'read:user',
      // GitHub OAuth App 不支持 PKCE（GitHub App 才支持），带 code_challenge 会被忽略
      usePkce: false,
      uidField: 'id',
      nameField: 'login',
      // GitHub API 强制要求 User-Agent，缺了直接 403
      userInfoHeaders: { Accept: 'application/vnd.github+json', 'User-Agent': 'nodeServers-identity' }
    },

    google: {
      label: 'Google',
      supported: true,
      clientId: '',
      clientSecret: '',
      authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
      tokenUrl: 'https://oauth2.googleapis.com/token',
      userInfoUrl: 'https://openidconnect.googleapis.com/v1/userinfo',
      scope: 'openid email profile',
      usePkce: true,
      // OIDC 的 sub 是稳定唯一标识；email 会变，不能当主键
      uidField: 'sub',
      nameField: 'name',
      userInfoHeaders: { Accept: 'application/json' }
    },

    wechat: {
      label: '微信',
      supported: false,
      reason: '微信扫码登录的参数名与令牌格式都不是标准 OAuth2，需要单独适配'
    },
    qq: {
      label: 'QQ',
      supported: false,
      reason: 'QQ 互联的令牌与 openid 响应格式不是标准 OAuth2，需要单独适配'
    },
    apple: {
      label: 'Apple',
      supported: false,
      reason: 'Apple 的 client_secret 是用私钥签发的 JWT，需要单独适配'
    }
  }
};

/** `src/config/identity_config.js` 的静态覆盖（可选；缺失则为 {}） */
const OVERRIDES = loadOverrides('identity_config.js', 'IDENTITY_CONFIG');

const runtime = createRuntimeConfig({
  name: 'identity',
  defaults: IDENTITY_DEFAULTS,
  overrides: OVERRIDES
});

/**
 * 测试替身：整份 provider 表
 *
 * 为什么要这个口子：真实配置读 `data/identity_config.json`，那是**开发机本地状态**
 * （有人填了密钥、有人没填）。用例直接吃这份文件，结果是"在我机器上绿"，
 * 换台机器就成了假红 —— 而"配了 / 没配"恰恰是这块最需要守的判据。
 */
let providerCatalogOverride = null;

/**
 * 替换 provider 表（**仅供测试**）
 *
 * @param {object|null} providers provider 表；传 null 恢复真实配置
 * @returns {void}
 */
function setProviderCatalogForTesting(providers) {
  providerCatalogOverride = providers && typeof providers === 'object' ? providers : null;
}

/**
 * 取当前生效的绑定配置（热改：改 data/identity_config.json 后下一次调用即生效）
 *
 * @returns {object} 配置快照
 */
function identityConfig() {
  const current = runtime.get();
  if (!providerCatalogOverride) return current;
  return { ...current, providers: providerCatalogOverride };
}

/**
 * 按点号路径取字段（`a.b.c`）
 *
 * 各平台的用户信息结构不同（GitHub 的 id 在顶层、某些 OIDC 实现会包一层），
 * 用字符串路径比给每家写一个 mapper 函数更省事，也不会引入可执行配置。
 *
 * @param {object} source 源对象
 * @param {string} path 点号路径
 * @returns {unknown} 取到的值（缺失为 undefined）
 */
function pickPath(source, path) {
  if (!source || typeof source !== 'object' || !path) return undefined;
  return String(path)
    .split('.')
    .reduce((acc, key) => (acc && typeof acc === 'object' ? acc[key] : undefined), source);
}

/**
 * 解析单个 provider 的可用状态
 *
 * `available` 是**唯一**判据：接口下发、前端按钮、后端 authorize 三处都读它，
 * 避免"页面能点但后端拒绝"或"后端能跑但页面置灰"这类两处判断不一致。
 *
 * @param {string} provider provider 标识
 * @returns {{ provider: string, label: string, available: boolean, reason: string|null, config: object|null }}
 *          未登记的 provider 返回 `available:false`（而不是抛错，清单接口要能遍历未知键）
 */
function resolveProvider(provider) {
  const cfg = identityConfig();
  const raw = cfg?.providers?.[provider];
  const key = String(provider || '');

  if (!raw || typeof raw !== 'object') {
    return { provider: key, label: key, available: false, reason: '未登记该第三方平台', config: null };
  }

  const label = raw.label || key;

  if (raw.supported !== true) {
    return { provider: key, label, available: false, reason: raw.reason || '该平台暂未接入', config: null };
  }

  if (!raw.clientId || !raw.clientSecret) {
    return {
      provider: key,
      label,
      available: false,
      reason: '尚未配置该平台的 OAuth 客户端（clientId / clientSecret）',
      config: null
    };
  }

  const missing = ['authorizeUrl', 'tokenUrl', 'userInfoUrl'].filter(field => !raw[field]);
  if (missing.length > 0) {
    return {
      provider: key,
      label,
      available: false,
      reason: `配置不完整：缺少 ${missing.join(' / ')}`,
      config: null
    };
  }

  return { provider: key, label, available: true, reason: null, config: raw };
}

/**
 * 全部 provider 的可用状态（顺序即配置里的书写顺序）
 *
 * @returns {Array<{provider: string, label: string, available: boolean, reason: string|null}>} 清单
 */
function listProviders() {
  const providers = identityConfig()?.providers || {};
  return Object.keys(providers).map(provider => {
    const { config: _config, ...rest } = resolveProvider(provider);
    return rest;
  });
}

export {
  runtime,
  identityConfig,
  resolveProvider,
  listProviders,
  setProviderCatalogForTesting,
  pickPath,
  IDENTITY_DEFAULTS
};

/**
 * 个人 API 令牌服务
 *
 * 生命周期：签发（明文只回一次）→ 校验（按 sha256 查、写 last_used_at）→ 吊销（软删）。
 *
 * 令牌带两个权限维度（再设计后）：
 *   - `app_id`：作用域，限定令牌只能作用于某个应用（权限命名空间）；
 *   - `permissions`：具体权限白名单（模式列表）；签发时必须 ⊆ 账号在该应用下的当前
 *     有效权限，校验时再与账号当前权限实时取交集（权限被撤 → 令牌同步缩权）。
 *     `null` 表示继承账号在该应用下的当前权限（兼容历史令牌）。
 *
 * 为什么不用 bcrypt：
 * 令牌是 32 字节随机数，熵足够，sha256 已能防"库被读走后反推明文"；
 * bcrypt 每次校验要几十毫秒，给脚本高频调用会造成不必要的 CPU 开销。
 * 密码是**人选的低熵字符串**才需要慢哈希 —— 两类凭据的威胁模型不同。
 *
 * @author yijiu2025
 * @since 2026-11-22
 */
import crypto from 'node:crypto';
import {
  listActiveByUser,
  countActiveByUser,
  createRow,
  findActiveByHash,
  revokeById,
  touchLastUsed
} from '../dao/api-token.js';
import { SCOPE_REGISTRY } from '../../oauth21/config/scope-registry.js';
import { getPermissions } from '../../../framework/security/auth/index.js';
import { isWildcardMatch } from '../../../framework/security/auth/permission/wildcard-match.js';
import { listAppConfigs, resolvePermissionAppId } from '../../../framework/config/app-registry.js';
import { actionMetaRegistry } from '../../../framework/security/pbac/index.js';
import { createLogger } from '../../../framework/support/log/index.js';

const log = createLogger('app.user.token');

/** 每个用户最多保留的有效令牌数（超出时要求先删旧的） */
const MAX_ACTIVE_TOKENS = 20;

/** prefix 长度：只够界面辨认，不足以缩小暴力猜测空间 */
const PREFIX_LENGTH = 12;

/** 缺省作用域：管理后台（历史令牌都在控制台「账号与安全」签发） */
const DEFAULT_TOKEN_APP = 'admin';

/**
 * 未指定数据范围时的默认值（仅 OIDC 数据范围；接口权限由 app_id + permissions 决定，
 * 不要把它当接口权限来理解）
 */
const DEFAULT_SCOPES = ['profile'];

/** 有效期上限（天）：再长就不像"可撤销的临时凭据"了 */
const MAX_EXPIRES_DAYS = 3650;

/** 未指定有效期时的默认天数：避免默认签发永不过期的令牌 */
const DEFAULT_EXPIRES_DAYS = 90;

/** 有效期下限（天）：必须是正整数 */
const MIN_EXPIRES_DAYS = 1;

/** 单张令牌最多声明的权限数（防止把整棵权限树塞进一条记录） */
const MAX_PERMISSIONS = 100;

/** 权限模式最大长度 */
const MAX_PERMISSION_LENGTH = 128;

/** 应用作用域格式（小写字母开头，允许数字 / 下划线 / 连字符） */
const APP_ID_PATTERN = /^[a-z][a-z0-9_-]{0,63}$/;

/** 权限模式格式（字母数字与 : _ - .，允许 * 通配） */
const PERMISSION_PATTERN = /^[A-Za-z0-9_:.*-]+$/;

/** last_used_at 写库节流：同一令牌 60 秒内重复请求不再逐次写库 */
const LAST_USED_TOUCH_INTERVAL_MS = 60 * 1000;

/**
 * 令牌服务错误
 *
 * 路由层据此翻译成 HTTP 状态码；不把内部错误原样回显给调用方。
 */
class TokenServiceError extends Error {
  /**
   * @param {string} message 面向用户的说明
   * @param {number} [statusCode=400] HTTP 状态码
   */
  constructor(message, statusCode = 400) {
    super(message);
    this.name = 'TokenServiceError';
    this.statusCode = statusCode;
  }
}

/**
 * 生成明文令牌
 *
 * 32 字节 = 256 位熵；base64url 无 `+ / =`，可直接放进 Header / URL，不用二次转义。
 *
 * @returns {string} 明文令牌
 */
function generatePlainToken() {
  return crypto.randomBytes(32).toString('base64url');
}

/**
 * 计算令牌哈希
 *
 * @param {string} plain 明文令牌
 * @returns {string} sha256 十六进制（64 字符）
 */
function hashToken(plain) {
  return crypto.createHash('sha256').update(plain).digest('hex');
}

/**
 * 解析 JSON 字符串数组列（permissions / scopes）
 *
 * 🔴 MySQL 下 Sequelize 的 DataTypes.JSON 物理列是 LONGTEXT，读回来是**字符串**
 *    （实测 `typeof row.permissions === 'string'`），不能只判断 `Array.isArray(row.xxx)`，
 *    否则 permissions 恒被当成 null → 令牌白名单失效并退化成继承账号全量权限。
 *
 * @param {unknown} value 数组或 JSON 字符串
 * @returns {string[]|null} 字符串数组；null 表示未设置，解析失败也返回 null（调用方决定是否 fail-closed）
 */
function parseJsonStringArray(value) {
  if (Array.isArray(value)) return value.filter(item => typeof item === 'string');
  if (typeof value !== 'string') return null;
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter(item => typeof item === 'string') : null;
  } catch {
    return null;
  }
}

/**
 * 可供前端展示的令牌字段
 *
 * 白名单式返回：新增列（比如以后的备注、IP 限制）不会因为"忘了排除"而泄漏；
 * `token_hash` 永远不在这里。
 *
 * @param {object} row Sequelize 实例
 * @returns {object} 公开字段
 */
function toPublicRow(row) {
  const expiresAt = row.expires_at || null;
  return {
    id: Number(row.id),
    name: row.name,
    prefix: row.prefix,
    appId: row.app_id || DEFAULT_TOKEN_APP,
    permissions: parseJsonStringArray(row.permissions),
    scopes: parseJsonStringArray(row.scopes) || [],
    lastUsedAt: row.last_used_at || null,
    expiresAt,
    createdAt: row.createdAt || row.created_at || null,
    // 过期与否交给前端显示，但判定口径只在服务端这一份
    expired: Boolean(expiresAt && new Date(expiresAt).getTime() <= Date.now())
  };
}

/**
 * 作用域候选（前端多选，仅 OIDC 数据范围）
 *
 * 直接复用 oauth21 的 scope 注册表：个人令牌能声明的数据范围与 OIDC 授权页保持同一套口径，
 * 不在前端另写一份（两边漂移时，用户会以为令牌能拿到某个字段，实际拿不到）。
 *
 * @returns {Array<{id: string, label: string, description: string, required: boolean}>} 候选
 */
function listScopeOptions() {
  return Object.entries(SCOPE_REGISTRY).map(([id, meta]) => ({
    id,
    label: id,
    description: meta.desc,
    required: Boolean(meta.required)
  }));
}

/**
 * 可选的应用作用域清单
 *
 * 取启动期登记的应用配置；单测 / 未跑 loader 时注册表为空，回落到 admin 一项。
 *
 * @returns {Array<{id: string, name: string, description: string}>} 候选
 */
function listAppOptions() {
  const configs = listAppConfigs();
  if (!configs.length) {
    return [{ id: DEFAULT_TOKEN_APP, name: '管理后台', description: '' }];
  }
  return configs
    .map(config => ({
      id: String(config.app_id),
      name: config.name || String(config.app_id),
      description: config.description || ''
    }))
    .filter(item => item.id && item.id !== 'GLOBAL')
    .sort((a, b) => {
      if (a.id === DEFAULT_TOKEN_APP) return -1;
      if (b.id === DEFAULT_TOKEN_APP) return 1;
      return a.id.localeCompare(b.id);
    });
}

/**
 * 归一化名称
 *
 * @param {unknown} raw 原始输入
 * @returns {string} 去空白后的名称
 * @throws {TokenServiceError} 为空或超长
 */
function normalizeName(raw) {
  const name = typeof raw === 'string' ? raw.trim() : '';
  if (!name) throw new TokenServiceError('请填写令牌名称');
  if (name.length > 64) throw new TokenServiceError('令牌名称不能超过 64 个字符');
  return name;
}

/**
 * 归一化应用作用域
 *
 * @param {unknown} raw 原始输入
 * @returns {string} 合法应用标识
 * @throws {TokenServiceError} 格式非法、GLOBAL 或未注册的应用
 */
function normalizeAppId(raw) {
  if (raw === undefined || raw === null || raw === '') return DEFAULT_TOKEN_APP;
  if (typeof raw !== 'string') throw new TokenServiceError('作用域必须是应用标识字符串');
  const appId = raw.trim().toLowerCase();
  if (!appId) return DEFAULT_TOKEN_APP;
  if (appId === 'global') throw new TokenServiceError('令牌作用域不能是 GLOBAL，请选择具体应用');
  if (!APP_ID_PATTERN.test(appId)) throw new TokenServiceError('应用作用域格式不合法');
  const registered = listAppConfigs()
    .map(config => String(config.app_id))
    .filter(Boolean);
  if (registered.length > 0 && !registered.includes(appId)) {
    throw new TokenServiceError(`未知的应用作用域：${appId}`);
  }
  return appId;
}

/**
 * 归一化作用域（OIDC 数据范围）
 *
 * @param {unknown} raw 原始输入
 * @returns {string[]} 去重后的合法 scope id 列表
 * @throws {TokenServiceError} 格式错误或包含未知 scope
 */
function normalizeScopes(raw) {
  if (raw === undefined || raw === null) return [...DEFAULT_SCOPES];
  if (!Array.isArray(raw)) throw new TokenServiceError('数据范围必须是字符串数组');

  const scopes = [];
  for (const item of raw) {
    if (typeof item !== 'string') throw new TokenServiceError('数据范围必须是字符串数组');
    const id = item.trim();
    if (!id) continue;
    if (!SCOPE_REGISTRY[id]) throw new TokenServiceError(`未知的数据范围：${id}`);
    if (!scopes.includes(id)) scopes.push(id);
  }
  return scopes;
}

/**
 * 归一化具体权限白名单
 *
 * @param {unknown} raw 原始输入
 * @returns {string[]|null} 去重后的权限模式列表；null 表示继承账号在该应用下的权限
 * @throws {TokenServiceError} 格式错误、包含通配 `*`、空数组或超量
 */
function normalizePermissions(raw) {
  if (raw === undefined || raw === null) return null;
  if (!Array.isArray(raw)) throw new TokenServiceError('权限必须是字符串数组');

  const permissions = [];
  for (const item of raw) {
    if (typeof item !== 'string') throw new TokenServiceError('权限必须是字符串数组');
    const pattern = item.trim();
    if (!pattern) continue;
    if (pattern === '*') throw new TokenServiceError('不允许授予全量通配权限 *，请选择具体权限');
    if (pattern.length > MAX_PERMISSION_LENGTH || !PERMISSION_PATTERN.test(pattern)) {
      throw new TokenServiceError(`权限格式不合法：${pattern.slice(0, 32)}`);
    }
    if (!permissions.includes(pattern)) permissions.push(pattern);
    if (permissions.length > MAX_PERMISSIONS) {
      throw new TokenServiceError(`最多只能声明 ${MAX_PERMISSIONS} 个权限`);
    }
  }
  if (permissions.length === 0) {
    throw new TokenServiceError('请至少选择一个权限，或留空继承账号在该应用下的权限');
  }
  return permissions;
}

/**
 * 归一化有效期
 *
 * @param {unknown} raw 原始输入（天）
 * @returns {number} 天数（缺省 90 天；不再默认永不过期）
 * @throws {TokenServiceError} 不是 1~3650 的整数
 */
function normalizeExpiresInDays(raw) {
  if (raw === undefined || raw === null || raw === '') return DEFAULT_EXPIRES_DAYS;
  const days = Number(raw);
  if (!Number.isInteger(days) || days < MIN_EXPIRES_DAYS || days > MAX_EXPIRES_DAYS) {
    throw new TokenServiceError(`有效期必须是 ${MIN_EXPIRES_DAYS}~${MAX_EXPIRES_DAYS} 之间的整数（天）`);
  }
  return days;
}

/**
 * 账号在某应用作用域下的有效权限（供签发校验与权限候选复用）
 *
 * @param {number} userId 用户 ID
 * @param {string} appId 应用作用域
 * @returns {Promise<{allows: string[], denies: string[]}>} 账号当前有效权限
 */
async function loadAccountPermissions(userId, appId) {
  const permAppId = resolvePermissionAppId(appId);
  const loaded = await getPermissions(userId, permAppId, { scopedCredential: true });
  const allows = Array.isArray(loaded?.permissions?.allows) ? loaded.permissions.allows : [];
  const denies = Array.isArray(loaded?.permissions?.denies) ? loaded.permissions.denies : [];
  return { allows, denies };
}

/**
 * 权限模式是否与某条 deny 存在交集
 *
 * 两个方向都要判：deny 更宽（`vault:*` vs `vault:item:read`）或请求模式更宽
 * （`vault:item:*` vs `vault:item:write`）都意味着请求范围包含被拒绝的权限。
 *
 * @param {string[]} denies 账号当前 denies
 * @param {string} pattern 待授予权限模式
 * @returns {boolean} 是否存在冲突
 */
function overlapsDeny(denies, pattern) {
  return denies.some(deny => isWildcardMatch(deny, pattern) || isWildcardMatch(pattern, deny));
}

/**
 * 校验请求的权限确实在账号当前权限内
 *
 * 令牌只能收窄、不能提权：每个模式都必须被账号当前某条 allow 覆盖，且不与任何 deny 冲突。
 *
 * @param {number} userId 用户 ID
 * @param {string} appId 应用作用域
 * @param {string[]|null} permissions 令牌声明的权限；null 跳过校验
 * @returns {Promise<void>}
 * @throws {TokenServiceError} 包含账号没有的权限
 */
async function assertPermissionsGrantable(userId, appId, permissions) {
  if (!Array.isArray(permissions)) return;
  const { allows, denies } = await loadAccountPermissions(userId, appId);
  for (const pattern of permissions) {
    if (overlapsDeny(denies, pattern)) {
      throw new TokenServiceError(`无权授予权限：${pattern}（当前账号被显式拒绝该权限）`);
    }
    if (!allows.some(allow => isWildcardMatch(allow, pattern))) {
      throw new TokenServiceError(`无权授予权限：${pattern}（当前账号在该应用下没有该权限）`);
    }
  }
}

/**
 * 某应用作用域下，账号可授予的具体权限候选
 *
 * 以权限字典（actionMetaRegistry）里的具体动作码为准，按账号当前有效权限过滤；
 * 注册表里没有覆盖到的 allow 模式也会原样列出，避免"权限有但选不到"，
 * 但与 deny 有交集的宽通配不会作为候选项（选了也覆盖不了被拒绝的子集）。
 *
 * @param {number} userId 用户 ID
 * @param {string} appId 应用作用域
 * @returns {Promise<Array<{code: string, label: string, type: string}>>} 候选权限
 */
async function listGrantablePermissions(userId, appId) {
  const { allows, denies } = await loadAccountPermissions(userId, appId);
  const canUse = code =>
    !denies.some(deny => isWildcardMatch(deny, code)) && allows.some(allow => isWildcardMatch(allow, code));

  const options = new Map();
  for (const domain of actionMetaRegistry) {
    const actions = Array.isArray(domain?.actions) ? domain.actions : [];
    for (const action of actions) {
      if (!action?.code || options.has(action.code)) continue;
      if (!canUse(action.code)) continue;
      options.set(action.code, {
        code: action.code,
        label: action.label || action.code,
        type: action.type || 'permission'
      });
    }
  }
  for (const allow of allows) {
    if (allow === '*' || options.has(allow)) continue;
    if (overlapsDeny(denies, allow) || !canUse(allow)) continue;
    options.set(allow, { code: allow, label: allow, type: 'permission' });
  }
  return [...options.values()].sort((a, b) => a.code.localeCompare(b.code));
}

class TokenService {
  /**
   * 当前用户的令牌列表（不含哈希与明文）
   *
   * 只列未吊销且未过期的：吊销等价于"删除"，过期令牌不再占配额也不该继续展示。
   *
   * @param {number} userId 用户 ID（来自会话，不接受请求参数）
   * @param {string} [appId] 用于计算权限候选的应用作用域（默认 admin）
   * @returns {Promise<{tokens: object[], availableScopes: object[], availableApps: object[], selectedAppId: string, availablePermissions: object[], maxTokens: number, defaultExpiresDays: number}>} 列表与候选
   */
  async list(userId, appId) {
    const selectedAppId = normalizeAppId(appId);
    const rows = await listActiveByUser(userId);
    const availablePermissions = await listGrantablePermissions(userId, selectedAppId);

    return {
      tokens: rows.map(toPublicRow),
      availableScopes: listScopeOptions(),
      availableApps: listAppOptions(),
      selectedAppId,
      availablePermissions,
      maxTokens: MAX_ACTIVE_TOKENS,
      defaultExpiresDays: DEFAULT_EXPIRES_DAYS
    };
  }

  /**
   * 签发令牌
   *
   * 明文只在返回值里出现这一次；库里只写 hash 与前 12 字符 prefix。
   *
   * @param {object} params 参数
   * @param {number} params.userId 用户 ID
   * @param {unknown} params.name 名称
   * @param {unknown} [params.appId] 应用作用域（缺省 admin）
   * @param {unknown} [params.permissions] 具体权限白名单（缺省 null = 继承账号权限）
   * @param {unknown} [params.scopes] OIDC 数据范围
   * @param {unknown} [params.expiresInDays] 有效期（天，缺省 90）
   * @returns {Promise<object>} 公开字段 + `token` 明文 + `warning`
   * @throws {TokenServiceError} 名称/作用域/权限/有效期非法，权限越权，或有效令牌已达上限
   */
  async create({ userId, name, appId, permissions, scopes, expiresInDays }) {
    const normalizedName = normalizeName(name);
    const normalizedAppId = normalizeAppId(appId);
    const normalizedPermissions = normalizePermissions(permissions);
    const normalizedScopes = normalizeScopes(scopes);
    const days = normalizeExpiresInDays(expiresInDays);

    await assertPermissionsGrantable(userId, normalizedAppId, normalizedPermissions);

    const active = await countActiveByUser(userId);
    if (active >= MAX_ACTIVE_TOKENS) {
      throw new TokenServiceError(`最多只能保留 ${MAX_ACTIVE_TOKENS} 个有效访问令牌，请先删除不再使用的令牌`);
    }

    const plain = generatePlainToken();
    const row = await createRow({
      user_id: userId,
      name: normalizedName,
      prefix: plain.slice(0, PREFIX_LENGTH),
      token_hash: hashToken(plain),
      app_id: normalizedAppId,
      permissions: normalizedPermissions,
      scopes: normalizedScopes,
      expires_at: new Date(Date.now() + days * 24 * 60 * 60 * 1000),
      last_used_at: null,
      revoked_at: null
    });

    return {
      ...toPublicRow(row),
      token: plain,
      warning: '这串令牌只显示一次'
    };
  }

  /**
   * 吊销令牌（软删除）
   *
   * where 同时带 `id` 与 `user_id`：拿到别人的 id 也改不动，
   * 且"不存在"与"不是你的"返回同一个 404，不泄露别的用户有几条令牌。
   *
   * @param {object} params 参数
   * @param {number} params.userId 用户 ID
   * @param {number} params.id 令牌 ID
   * @returns {Promise<void>}
   * @throws {TokenServiceError} 令牌不存在、不属于该用户或已吊销
   */
  async revoke({ userId, id }) {
    const affected = await revokeById({ userId, id });

    if (affected === 0) throw new TokenServiceError('令牌不存在或已删除', 404);
  }

  /**
   * 校验明文令牌
   *
   * 命中后写 `last_used_at`（失败不写；60 秒内重复命中不重复写库）；过期 / 已吊销一律视为无效。
   * 由用户应用的启动钩子注册进框架认证层（`app/user/init.js` → `api-token-auth.js`），
   * 因此 `Authorization: Bearer <令牌>` 与自测走的都是这一个方法。
   *
   * @param {string} plain 明文令牌
   * @returns {Promise<{id: number, userId: number, name: string, appId: string, permissions: string[]|null, scopes: string[]}|null>} 命中信息
   */
  async verify(plain) {
    if (typeof plain !== 'string' || !plain) return null;

    const row = await findActiveByHash(hashToken(plain));
    if (!row) return null;

    const now = Date.now();
    if (row.expires_at && new Date(row.expires_at).getTime() <= now) return null;

    // permissions: null/undefined = 继承账号在该应用下的权限；非空但解析失败 → 拒绝令牌（fail-closed）
    const rawPermissions = row.permissions;
    let permissions = null;
    if (rawPermissions !== null && rawPermissions !== undefined) {
      permissions = parseJsonStringArray(rawPermissions);
      if (permissions === null) {
        log.warn(`🚫 [ApiToken] 令牌权限字段损坏，拒绝认证: tokenId=${row.id}`);
        return null;
      }
    }
    const rawScopes = row.scopes;
    const scopes = rawScopes === null || rawScopes === undefined ? [] : parseJsonStringArray(rawScopes);
    if (scopes === null) {
      log.warn(`🚫 [ApiToken] 令牌 scopes 字段损坏，拒绝认证: tokenId=${row.id}`);
      return null;
    }

    const lastUsed = row.last_used_at ? new Date(row.last_used_at).getTime() : 0;
    if (!lastUsed || now - lastUsed >= LAST_USED_TOUCH_INTERVAL_MS) {
      await touchLastUsed(row, new Date(now));
    }

    return {
      id: Number(row.id),
      userId: Number(row.user_id),
      name: row.name,
      appId: row.app_id || DEFAULT_TOKEN_APP,
      permissions,
      scopes
    };
  }
}

const tokenService = new TokenService();

export {
  tokenService,
  TokenServiceError,
  generatePlainToken,
  hashToken,
  listScopeOptions,
  listAppOptions,
  MAX_ACTIVE_TOKENS,
  PREFIX_LENGTH,
  DEFAULT_EXPIRES_DAYS,
  DEFAULT_TOKEN_APP
};
export default tokenService;

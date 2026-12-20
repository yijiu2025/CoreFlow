/**
 * 个人访问令牌 → 认证用户
 *
 * 用户中心签发的令牌（`user_api_tokens`）在**框架认证层**被解析成和会话一样的
 * `request.state.user`，于是脚本 / CLI / 第三方工具可以用
 * `Authorization: Bearer <令牌>` 直接调用后台接口，不需要模拟登录。
 *
 * === 权限模型：应用作用域 + 具体权限 ===
 * 每张令牌带两个维度：
 *   1. `app_id`（作用域）—— 只加载该应用（权限命名空间）下的角色与权限，不再全局
 *      加载所有应用；令牌只能访问该作用域对应应用的接口（共享系统不受限）。
 *   2. `permissions`（具体权限）—— 可选白名单；与账号**当前**权限实时取交集，并
 *      按生效权限过滤角色码。`null` 表示继承账号在该应用下的当前权限（兼容历史令牌）。
 *
 * `scopedCredential: true` 与 JWT 那条路一致：令牌是受限凭证，GLOBAL 角色的通配 `*`
 * 收窄为 `${appId}:*`，不会变成跨应用万能钥匙。
 *
 * 令牌上的 `scopes`（profile / email）是 **OIDC 数据范围**，不是接口权限 ——
 * 接口能不能调由上面的 `permissions` + PBAC 判定。
 *
 * @author yijiu2025
 * @since 2026-11-22
 */
import tokenService from './token.service.js';
import userDao from '../dao/user.js';
import { getPermissions } from '../../../framework/security/auth/index.js';
import { resolvePermissionAppId } from '../../../framework/config/app-registry.js';
import { createLogger } from '../../../framework/support/log/index.js';

const log = createLogger('app.user.api-token-auth');

/** 历史令牌缺省作用域（管理后台「账号与安全」签发） */
const TOKEN_PERMISSION_APP = 'admin';

/**
 * 用明文令牌装配认证用户
 *
 * 三种情况返回 null（都按"未认证"处理，交给调用方走失败分支）：
 * 令牌不存在 / 已吊销 / 已过期；账号不存在或已禁用；权限加载抛错。
 * 最后一种**刻意不降级放行** —— 库抖动期间把后台敞开比拒绝更糟。
 *
 * @param {string} plain 明文令牌
 * @returns {Promise<object|null>} 认证用户对象
 */
async function authenticateByApiToken(plain) {
  const hit = await tokenService.verify(plain);
  if (!hit?.userId) return null;

  const user = await userDao.findAuthById(hit.userId);
  if (!user) return null;
  if (Number(user.status) === 0) {
    log.warn(`🚫 [ApiToken] 账号已禁用，拒绝令牌认证: userId=${user.id}, tokenId=${hit.id}`);
    return null;
  }

  const appId = typeof hit.appId === 'string' && hit.appId ? hit.appId : TOKEN_PERMISSION_APP;
  const permissionFilter = Array.isArray(hit.permissions) ? hit.permissions : null;
  const permAppId = resolvePermissionAppId(appId);

  /*
   * 不预置 `roles = []`：`try` 成功时下面必然赋值，失败时直接 return ——
   * 预置的初值永远不会被读到（eslint 的 no-useless-assignment 会拦）。
   */
  let roles;
  let permissions = { allows: [], denies: [] };
  try {
    const loaded = await getPermissions(user.id, permAppId, {
      scopedCredential: true,
      permissionFilter
    });
    roles = Array.isArray(loaded?.roles) ? loaded.roles : [];
    permissions = loaded?.permissions || permissions;
  } catch (err) {
    log.error(`🚫 [ApiToken] 权限加载失败，拒绝令牌认证: userId=${user.id}`, err);
    return null;
  }

  return {
    sub: user.uid,
    uid: user.uid,
    userId: user.id,
    username: user.username,
    email: user.email,
    avatar: user.avatar,
    status: user.status,
    roles,
    permissions,
    /** 令牌作用域（同时作为权限命名空间与请求应用归属判据） */
    appId,
    /**
     * `api_token` 与 `bearer` 分开命名：两者都走 Bearer 头，但一个是 OAuth 的短期
     * JWT、一个是长期个人令牌，审计与排障时必须能一眼区分。守卫里判断"是否受限凭证"
     * 的地方要同时认这两个值。
     */
    tokenType: 'api_token',
    /** 本次认证用的令牌 ID、数据范围与权限白名单（审计 / freshPermission 回源用） */
    tokenId: hit.id,
    tokenScopes: hit.scopes,
    tokenPermissions: permissionFilter
  };
}

export { authenticateByApiToken, TOKEN_PERMISSION_APP };
export default authenticateByApiToken;

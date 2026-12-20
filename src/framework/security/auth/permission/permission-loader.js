/**
 * 权限加载器
 *
 * 按 appId 加载用户在该应用下的角色和权限，用于 Session 数据构建。
 * 聚合角色策略（Role.policy）和内联策略（InlinePolicy），输出统一的 allows/denies 权限集合。
 *
 * 加载逻辑：
 * 1. 查询当前应用 + GLOBAL 角色（排除已过期的 UserRole）
 * 2. GLOBAL superadmin 自动获得各应用级超管权限（{appId}_admin）
 * 3. 查询内联策略（用户级自定义权限）
 * 4. 合并所有策略 → { roles, permissions: { allows, denies } }
 *
 * @author yijiu2025
 * @since 2026-07-13
 */
import { Op } from 'sequelize';
import { getModel } from '../../../persistence/db/index.js';
import { createLogger } from '../../../support/log/index.js';
import { isWildcardMatch } from './wildcard-match.js';

const log = createLogger('framework.auth.permission-loader');

/**
 * 从策略文档中提取权限
 *
 * 支持两种格式：
 * 1. Statement 格式: { Statement: [{ Effect: 'Allow', Action: ['fw:admin:*'] }] }
 * 2. 直接格式: { allows: ['fw:admin:*'], denies: [] }
 *
 * @param {object|string} policy - 策略文档（对象或 JSON 字符串）
 * @param {string[]} allows - 允许权限数组（引用传递，直接追加）
 * @param {string[]} denies - 拒绝权限数组（引用传递，直接追加）
 */
function extractPermissions(policy, allows, denies) {
  if (!policy) return;

  // 兼容 JSON 字符串格式；解析失败必须留痕（策略 JSON 损坏 → 权限静默缺失，极难排查）
  if (typeof policy === 'string') {
    try {
      policy = JSON.parse(policy);
    } catch (err) {
      log.warn('⚠️ [Permission] 策略 JSON 解析失败，该策略被跳过:', err.message);
      return;
    }
  }

  // 格式 1: Statement 数组
  if (Array.isArray(policy.Statement)) {
    for (const stmt of policy.Statement) {
      // Action 缺失/为 null 时跳过该语句（原实现会 push undefined 污染 allows）
      const raw = Array.isArray(stmt.Action) ? stmt.Action : [stmt.Action];
      const actions = raw.filter(a => typeof a === 'string' && a.length > 0);
      if (actions.length === 0) continue;
      if (stmt.Effect === 'Allow') {
        allows.push(...actions);
      } else if (stmt.Effect === 'Deny') {
        denies.push(...actions);
      }
    }
    return;
  }

  // 格式 2: 直接 allows/denies 数组
  if (Array.isArray(policy.allows)) allows.push(...policy.allows);
  if (Array.isArray(policy.denies)) denies.push(...policy.denies);
}

/**
 * 合并一组「用户-角色」行的策略
 *
 * 纯函数（不碰数据库），便于单测钉住**受限凭证**那条规则。
 *
 * 🔴 `scopedCredential = true` 时，GLOBAL 角色的通配 `*` 会**收窄成 `${appId}:*`**。
 *    原因：`*` 来自 `superadmin` 这类租户级角色，而 token 是**受限凭证** —— 它属于某个
 *    应用（`aud`）。不收窄的话，一个 posecraft 的 token 能匹配 `admin:user:read` 这种
 *    别的应用的动作码（权限串本身不带命名空间，`*` 是真正的通配）。
 *
 *    收窄而不是删除，是为了不打翻超管：他拿 posecraft 的 token 仍能在 posecraft 里做
 *    任何事（`posecraft:*`），只是够不到后台。GLOBAL 里的**具体动作**（会员角色写着
 *    `posecraft:work:read` 之类）原样保留，否则普通用户拿 token 连自己的接口都调不了。
 *
 * @param {Array<{role: {code: string, app_id: string, policy: unknown}}>} userRoles 用户角色行
 * @param {{scopedCredential?: boolean, appId?: string, withDetails?: boolean}} [opts] 选项
 * @returns {{roles: string[], allows: string[], denies: string[], details?: Array<{code: string, allows: string[]}>}}
 *   角色码与合并后的权限；withDetails=true 时附带每个角色收窄后的授权明细（供权限过滤使用）
 */
function collectRolePermissions(userRoles, opts = {}) {
  const { scopedCredential = false, appId = 'GLOBAL', withDetails = false } = opts;
  /** 受限凭证下，通配 `*` 只能覆盖凭证自己的应用（所有角色来源一致收窄） */
  const scopeWildcard = action => {
    if (!scopedCredential || action !== '*') return action;
    return appId && appId !== 'GLOBAL' ? `${appId}:*` : action;
  };
  const roles = [];
  const allows = [];
  const denies = [];
  const details = [];

  for (const ur of userRoles) {
    const role = ur.role || {};

    const roleAllows = [];
    const roleDenies = [];
    extractPermissions(role.policy, roleAllows, roleDenies);

    /* 受限凭证：把 `*` 收窄到本应用，其余动作原样保留 */
    const effectiveAllows = roleAllows.map(scopeWildcard);

    roles.push(role.code);
    allows.push(...effectiveAllows);
    denies.push(...roleDenies);
    if (withDetails) details.push({ code: role.code, allows: effectiveAllows });
  }

  const result = { roles, allows, denies };
  if (withDetails) result.details = details;
  return result;
}

/**
 * 归一化令牌权限过滤列表
 *
 * `null` / 非数组表示不过滤（继承账号在该应用下的全部权限）；数组（含空数组）表示
 * 令牌显式声明的权限白名单，空数组等于不授予任何权限。
 *
 * @param {unknown} raw 原始过滤列表
 * @returns {string[]|null} 去空白去重后的列表，或 null（不过滤）
 */
function normalizePermissionFilter(raw) {
  if (!Array.isArray(raw)) return null;
  const out = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const pattern = item.trim();
    if (pattern && !out.includes(pattern)) out.push(pattern);
  }
  return out;
}

/**
 * 把令牌声明的权限与账号当前权限取交集
 *
 * 令牌模式必须**被账号当前某条 allow 覆盖**且**不被任何 deny 命中**才保留：
 *   - 账号权限被撤销后，令牌的对应权限自动失效（实时求交，不是签发时快照）；
 *   - 令牌只能收窄账号权限，不能凭自己写更宽的通配提权。
 *
 * @param {string[]} baseAllows 账号当前 allows
 * @param {string[]} baseDenies 账号当前 denies
 * @param {string[]} filter 令牌声明的权限模式
 * @returns {string[]} 实际生效的 allows
 */
function filterAllowsByPermissionFilter(baseAllows, baseDenies, filter) {
  return filter.filter(
    pattern =>
      !baseDenies.some(deny => isWildcardMatch(deny, pattern) || isWildcardMatch(pattern, deny)) &&
      baseAllows.some(allow => isWildcardMatch(allow, pattern))
  );
}

/**
 * 按生效权限过滤角色码
 *
 * 只有角色策略里的每一条授权都被令牌生效权限覆盖时才保留该角色 —— 防止
 * `superadmin` / `*_admin` 这类角色码在应用层（如 vault 的 isAdmin）绕过权限收窄。
 * 无授权动作的角色（如只含 Deny 或空策略的标记角色）一律剔除：角色码本身可能被
 * 应用层当作开关（如 isAdmin），保留它等于留下旁路；Deny 已合并进 denies 不受影响。
 *
 * @param {Array<{code: string, allows: string[]}>} details 角色授权明细
 * @param {string[]} effectiveAllows 令牌生效 allows
 * @returns {string[]} 过滤后的角色码
 */
function filterRolesByPermissionFilter(details, effectiveAllows) {
  return details
    .filter(detail => {
      const allows = detail.allows || [];
      if (!allows.length) return false;
      return allows.every(action => effectiveAllows.some(pattern => isWildcardMatch(pattern, action)));
    })
    .map(detail => detail.code);
}

/**
 * 加载用户在指定应用的角色和权限
 *
 * @param {number} userId 用户内部 ID
 * @param {string} appId 应用标识（权限命名空间）
 * @param {object} [opts={}] 选项
 * @param {boolean} [opts.scopedCredential=false] 受限凭证：GLOBAL `*` 收窄为 `${appId}:*`
 * @param {string[]|null} [opts.permissionFilter=null] 令牌权限白名单：
 *   与账号当前权限实时取交集，并按生效权限过滤角色码（防角色码绕过权限限制）
 * @returns {{ roles: string[], permissions: { allows: string[], denies: string[] } }}
 */
async function loadUserPermissions(userId, appId, opts = {}) {
  const { scopedCredential = false, permissionFilter = null } = opts;
  const filter = normalizePermissionFilter(permissionFilter);
  const Role = getModel('Role');
  const UserRole = getModel('UserRole');
  const InlinePolicy = getModel('InlinePolicy');
  const appFilter = { app_id: { [Op.in]: [appId, 'GLOBAL'] } };

  // 1. 加载角色 (当前应用 + 全局角色，排除其他应用的角色)
  const userRoles = await UserRole.findAll({
    where: {
      user_id: userId,
      ...appFilter,
      delete_version: 0,
      [Op.or]: [{ expire_at: null }, { expire_at: { [Op.gt]: new Date() } }]
    },
    include: [
      {
        model: Role,
        as: 'role',
        where: {
          delete_version: 0,
          ...appFilter
        },
        required: true
      }
    ]
  });

  // 2. 合并角色策略（受限凭证的 GLOBAL 通配剔除规则见 collectRolePermissions）
  const merged = collectRolePermissions(userRoles, {
    scopedCredential,
    appId,
    withDetails: filter !== null
  });
  const roles = merged.roles;
  const allows = merged.allows;
  const denies = merged.denies;

  /*
   * 2.5. GLOBAL superadmin 自动获得应用级超管权限
   *
   * 🔴 受限凭证（token）跳过这一步：把 superadmin 展开成 `{appId}_admin` 与"GLOBAL 的 `*`
   *    不外溢"是同一条规则 —— 两者都是把租户级超管能力塞进单个应用的凭证里。
   */
  if (!scopedCredential && roles.includes('superadmin') && appId !== 'GLOBAL') {
    const appAdminRole = `${appId}_admin`;
    if (!roles.includes(appAdminRole)) {
      roles.push(appAdminRole);
      const adminRole = await Role.findOne({
        where: { code: appAdminRole, app_id: appId, delete_version: 0 }
      });
      if (adminRole?.policy) {
        const adminAllows = [];
        extractPermissions(adminRole.policy, adminAllows, denies);
        allows.push(...adminAllows);
        if (merged.details) merged.details.push({ code: appAdminRole, allows: adminAllows });
      }
    }
  }

  // 3. 加载内联策略 (当前应用 + 全局)
  const inlinePolicies = await InlinePolicy.findAll({
    where: {
      user_id: userId,
      ...appFilter
    }
  });

  for (const ip of inlinePolicies) {
    extractPermissions(ip.policy, allows, denies);
  }

  if (filter !== null) {
    const effectiveAllows = filterAllowsByPermissionFilter(allows, denies, filter);
    const effectiveRoles = filterRolesByPermissionFilter(merged.details || [], effectiveAllows);
    return {
      roles: effectiveRoles,
      permissions: { allows: effectiveAllows, denies }
    };
  }

  return {
    roles,
    permissions: { allows, denies }
  };
}

export { loadUserPermissions, collectRolePermissions };

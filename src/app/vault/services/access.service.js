/**
 * 藏宝阁 · 统一访问判据（§11 服务商运营库）
 *
 * 归属模型（与旧「个人库」彻底不同）：
 *   · 全库归平台，`owner_id` = 平台超管 id（运行时解析，见 getPlatformOwnerId）；
 *   · `creator_id` = 创作者（审计/署名），不是资产归属；
 *   · 读取按 `visibility` + IAM 会员等级分层，不按 owner 过滤；
 *   · 写入按权限码（`vault:item:write` = 创作者，`vault_admin` = 平台管理员）。
 *
 * 🔴 会员等级真相源是 IAM 会话角色（request.state.user.roles），不读
 *    `vault_user_profiles.member_tier` 镜像列（会漂移）。
 * 🔴 前端不得据此做任何判断；四布尔只由 service 计算、详情接口下发。
 *
 * @author yijiu2025
 * @since 2026-12-13
 */
import { getModel } from '../../../framework/persistence/db/index.js';
import { createLogger } from '../../../framework/support/log/index.js';

const log = createLogger('app.vault.access');

/** 可见性等级序：public < vip_only < admin_only */
const TIER_RANK = Object.freeze({ public: 0, vip_only: 1, admin_only: 2 });

/** 各可见性允许的最低会员档（IAM 角色） */
const VISIBILITY_MIN_ROLE = Object.freeze({
  public: null,
  vip_only: 'vault_vip',
  admin_only: 'vault_admin'
});

let cachedOwnerId = null;

/**
 * 平台归属 id：运行时取 GLOBAL superadmin 角色下最小的 user.id
 *
 * 超管是动态的（可能多个、会变动），故不写死数字。带进程内缓存：一旦解析到
 * 就不再重复查库；解析失败时返回 null，由调用方决定降级（通常回落写入者本人）。
 *
 * @returns {Promise<number|null>} 超管数字 id，取不到返回 null
 */
async function getPlatformOwnerId() {
  if (cachedOwnerId != null) return cachedOwnerId;
  try {
    const Role = getModel('Role');
    const UserRole = getModel('UserRole');
    if (!Role || !UserRole) return null;
    const role = await Role.findOne({ where: { code: 'superadmin', app_id: 'GLOBAL' } });
    if (!role) return null;
    const hit = await UserRole.findOne({
      where: { role_id: role.id, delete_version: 0 },
      order: [['user_id', 'ASC']],
      attributes: ['user_id']
    });
    const id = hit ? Number(hit.get('user_id')) : null;
    if (Number.isInteger(id) && id > 0) cachedOwnerId = id;
    return cachedOwnerId;
  } catch (err) {
    log.warn('解析平台超管归属 id 失败', { error: err?.message });
    return null;
  }
}

/** 仅供测试：清缓存 */
function resetPlatformOwnerIdCache() {
  cachedOwnerId = null;
}

/**
 * 会话角色的最高会员等级（read 用）
 * @param {string[]} roles IAM 会话角色
 * @returns {'public'|'vip'|'admin'} 会员档
 */
function viewerTier(roles) {
  const set = Array.isArray(roles) ? new Set(roles) : new Set();
  if (set.has('vault_admin') || set.has('superadmin')) return 'admin';
  if (set.has('vault_vip')) return 'vip';
  return 'public';
}

/**
 * 是否有权读取该可见性的条目
 * @param {string} visibility public / vip_only / admin_only
 * @param {string[]} roles IAM 会话角色
 * @returns {boolean}
 */
function canRead(visibility, roles) {
  const need = VISIBILITY_MIN_ROLE[visibility];
  if (!need) return visibility in TIER_RANK; // public 或未知值（未知视为不可读）
  const set = new Set(Array.isArray(roles) ? roles : []);
  if (set.has('vault_admin') || set.has('superadmin')) return true;
  if (need === 'vault_vip') return set.has('vault_vip');
  return false;
}

/**
 * 是否有权写入/删除条目
 *
 * 写 = 持有 `vault:item:write` 权限码（创作者）或平台管理员（vault_admin/superadmin）。
 * 注意：这里按会话角色判；权限码由 guard 的 requirePermission 在路由层先过一道，
 * service 再按角色复核一次，避免绕过路由直接调 service。
 *
 * 🔴 创作者只能改自己创建的内容（user 已拍板：不能编辑他人条目）。
 *
 * @param {{roles?: string[], permissions?: object, creatorId?: number, viewerId?: number}} ctx
 * @param {object} [item] 目标条目行（含 creatorId）；新建时省略
 * @returns {boolean}
 */
function canWrite(ctx = {}, item = null) {
  const set = new Set(Array.isArray(ctx.roles) ? ctx.roles : []);
  if (set.has('vault_admin') || set.has('superadmin')) return true;
  const allows = Array.isArray(ctx.permissions?.allows) ? ctx.permissions.allows : [];
  const hasWriteCode = allows.some(code => code === 'vault:item:write' || code === 'vault:*');
  if (!hasWriteCode) return false;
  if (!item) return true; // 新建：有写码即可
  const creator = Number(item.creatorId || 0);
  const viewer = Number(ctx.viewerId || 0);
  return creator === 0 || creator === viewer; // 无 creator 视为平台资产，管理员已放行；否则仅本人
}

/**
 * 详情接口下发的权限布尔（服务端算，前端只渲染）
 * @param {{viewerId: number, roles: string[], permissions: object}} ctx 会话上下文
 * @param {object} item 条目行
 * @returns {{isCreator: boolean, isAdmin: boolean, canEdit: boolean, canDelete: boolean}}
 */
function loadAccess(ctx, item) {
  const set = new Set(Array.isArray(ctx.roles) ? ctx.roles : []);
  const isAdmin = set.has('vault_admin') || set.has('superadmin');
  const isCreator = Number(item?.creatorId || 0) > 0 && Number(item.creatorId) === Number(ctx.viewerId || 0);
  const editable = canWrite(ctx, item);
  return { isCreator, isAdmin, canEdit: editable, canDelete: editable };
}

export { TIER_RANK, getPlatformOwnerId, resetPlatformOwnerIdCache, viewerTier, canRead, canWrite, loadAccess };

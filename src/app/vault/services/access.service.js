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
 * 🔴 判据只有一份：`hasCode()` + `isAdmin()` 是 service 层写入判据的唯一入口。
 *    `/permissions` 只下发扁平的 roles/permissions 快照供前端显隐，前端自己按码匹配；
 *    真正的权限判定仍在 service 层用同一套码复核（前端显隐不是安全边界）。
 *
 * @author yijiu2025
 * @since 2026-12-13
 */
import { Op } from 'sequelize';
import { getModel } from '../../../framework/persistence/db/index.js';
import { createLogger } from '../../../framework/support/log/index.js';
import { isWildcardMatch } from '../../../framework/security/auth/permission/wildcard-match.js';
import { VAULT_PERMISSIONS } from '../permission/index.js';

const log = createLogger('app.vault.access');

/**
 * 本应用全部权限码（从权限注册表展开，唯一来源）
 *
 * 用途：把会话里带通配的 allows/denies 归一化成"该会话实际持有的具体码"下发前端。
 * 前端只需按具体码判等，通配语义收敛到后端一处（isWildcardMatch）。
 */
const ALL_VAULT_CODES = Object.freeze(Object.values(VAULT_PERMISSIONS).flatMap(group => Object.values(group)));

/** 可见性等级序：public < vip_only < admin_only */
const TIER_RANK = Object.freeze({ public: 0, vip_only: 1, admin_only: 2 });

/** 各可见性允许的最低会员档（IAM 角色） */
const VISIBILITY_MIN_ROLE = Object.freeze({
  public: null,
  vip_only: 'vault_vip',
  admin_only: 'vault_admin'
});

/** 归属 id 缓存有效期：超管是动态的，不能解析一次就永久用（换人后归属会错指旧超管） */
const OWNER_ID_TTL_MS = 5 * 60 * 1000;

let cachedOwnerId = null;
let cachedOwnerIdAt = 0;

/**
 * 平台归属 id：运行时取 GLOBAL superadmin 角色下最小的 user.id
 *
 * 超管是动态的（可能多个、会变动），故不写死数字。带进程内缓存 + TTL：
 * 命中且未过期直接返回；过期重查。解析失败时返回 null，由调用方决定降级
 * （通常回落写入者本人）。TTL 让"超管换人后归属错指旧账号"最多持续一个窗口。
 *
 * @returns {Promise<number|null>} 超管数字 id，取不到返回 null
 */
async function getPlatformOwnerId() {
  const now = Date.now();
  if (cachedOwnerId != null && now - cachedOwnerIdAt < OWNER_ID_TTL_MS) return cachedOwnerId;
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
    if (Number.isInteger(id) && id > 0) {
      cachedOwnerId = id;
      cachedOwnerIdAt = Date.now();
    }
    return cachedOwnerId;
  } catch (err) {
    log.warn('解析平台超管归属 id 失败', { error: err?.message });
    return null;
  }
}

/** 仅供测试：清缓存 */
function resetPlatformOwnerIdCache() {
  cachedOwnerId = null;
  cachedOwnerIdAt = 0;
}

/**
 * 当前用户的 vault 会员到期时间（供 /permissions 下发前端显示「VIP 剩 N 天」）
 *
 * 🔴 真相源是 IAM `user_role.expire_at`（框架已支持：permission-loader 查角色时过滤
 *    过期项、perm-cache 把到期状态纳入指纹自然失效）。这里**只读不改**，不碰 framework。
 *    取本应用会员角色中 rank 最高的那条到期时间（vault_admin > vault_vip > vault_member）；
 *    null 表示永久或无期限。查不到/出错一律 null（前端因此显示为「永久」，不撒谎）。
 *
 * @param {{userId?: number, roles?: string[]}} user 会话用户
 * @returns {Promise<string|null>} ISO 到期时间；null=永久/未知
 */
async function membershipExpiresAt(user) {
  const viewerId = Number(user?.userId || 0);
  if (!Number.isInteger(viewerId) || viewerId <= 0) return null;
  // 只有确实持有会员角色时才显示到期，避免给普通会员查无关记录
  const roles = Array.isArray(user?.roles) ? user.roles : [];
  if (!roles.some(code => code === 'vault_vip' || code === 'vault_admin')) return null;
  try {
    const Role = getModel('Role');
    const UserRole = getModel('UserRole');
    if (!Role || !UserRole) return null;
    const hit = await UserRole.findOne({
      where: {
        user_id: viewerId,
        app_id: 'vault',
        delete_version: 0,
        [Op.or]: [{ expire_at: null }, { expire_at: { [Op.gt]: new Date() } }]
      },
      include: [
        {
          model: Role,
          as: 'role',
          where: { app_id: 'vault', code: { [Op.in]: ['vault_vip', 'vault_admin'] } },
          required: true
        }
      ],
      order: [[{ model: Role, as: 'role' }, 'rank_level', 'DESC']],
      attributes: ['expire_at']
    });
    if (!hit) return null;
    const raw = hit.get('expire_at');
    if (!raw) return null;
    const date = raw instanceof Date ? raw : new Date(raw);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  } catch (err) {
    log.warn('读取会员到期时间失败，按永久处理', { error: err?.message });
    return null;
  }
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
 * 会话是否为平台/本应用管理员（角色判据，唯一的口径）
 * @param {{roles?: string[]}} ctx 会话上下文
 * @returns {boolean}
 */
function isAdmin(ctx = {}) {
  const set = new Set(Array.isArray(ctx.roles) ? ctx.roles : []);
  return set.has('vault_admin') || set.has('superadmin');
}

/**
 * 会话权限集是否命中某个 vault 权限码
 *
 * 🔴 通配语义统一走框架 `isWildcardMatch`（`*` / `vault:*` / `vault:item:*` / 中段通配
 *    全支持），与路由 guard、前端 matchPermission 用同一套规则 —— 消除此前
 *    "前端亮按钮、路由放行、service 拒绝"的三方分叉。
 * 🔴 denies 优先：与 guard#matchSingle 同语义，被显式拒绝的码即使 allow 命中也不放行。
 *
 * @param {{roles?: string[], permissions?: object}} ctx 会话上下文
 * @param {string} code 权限码（如 `vault:item:write`）
 * @returns {boolean}
 */
function hasCode(ctx = {}, code) {
  if (typeof code !== 'string' || !code) return false;
  const allows = Array.isArray(ctx.permissions?.allows) ? ctx.permissions.allows : [];
  const denies = Array.isArray(ctx.permissions?.denies) ? ctx.permissions.denies : [];
  if (denies.some(pattern => isWildcardMatch(pattern, code))) return false;
  if (isAdmin(ctx)) return true; // 管理员放行全部 vault 码
  return allows.some(pattern => isWildcardMatch(pattern, code));
}

/**
 * 是否有权写入/删除条目
 *
 * 写 = 持有 `vault:item:write` 权限码（创作者）或平台管理员（vault_admin/superadmin）。
 * 注意：这里按会话角色判；权限码由 guard 的 requirePermission 在路由层先过一道，
 * service 再按角色复核一次，避免绕过路由直接调 service。
 *
 * 🔴 两条铁律（user 已拍板）：
 *    · 创作者只能改自己创建的内容，不能编辑他人条目；
 *    · 无 creator 的条目（creatorId 为 0/null，历史/平台资产）**只有管理员能改** ——
 *      管理员在开头 isAdmin 已放行，因此这里对普通创作者一律拒绝。`creator === 0`
 *      绝不能再当"平台资产谁都能改"，那等于开了一个绕过归属的后门。
 *
 * @param {{roles?: string[], permissions?: object, creatorId?: number, viewerId?: number}} ctx
 * @param {object} [item] 目标条目行（含 creatorId）；新建时省略
 * @returns {boolean}
 */
function isOwnerOrAdmin(ctx = {}, item = null) {
  if (isAdmin(ctx)) return true;
  if (!item) return true;
  const creator = Number(item.creatorId || 0);
  const viewer = Number(ctx.viewerId || 0);
  if (!creator) return false; // 无归属资产：仅管理员（上方已放行），创作者不可改/删
  return creator === viewer; // 有归属：仅本人
}

function canWrite(ctx = {}, item = null) {
  if (isAdmin(ctx)) return true;
  if (!hasCode(ctx, 'vault:item:write')) return false;
  return isOwnerOrAdmin(ctx, item);
}

/**
 * 是否有权删除条目 / 文件
 *
 * 删除 = 持有 `vault:item:delete` 权限码 + 对象归属（本人创建或管理员）：
 *   · 编辑 / 上传仍是 `vault:item:write`（见 canWrite），删除单独用 delete 码，
 *     方便管理员给创作者只授写不授删；
 *   · 管理员（vault_admin / superadmin）放行；无 creator 的资产仅管理员可删。
 *
 * @param {{roles?: string[], permissions?: object, viewerId?: number}} ctx
 * @param {object} [item] 目标条目行（含 creatorId）；删除必须有 item
 * @returns {boolean}
 */
function canDelete(ctx = {}, item = null) {
  if (isAdmin(ctx)) return true;
  if (!hasCode(ctx, 'vault:item:delete')) return false;
  return isOwnerOrAdmin(ctx, item);
}

/**
 * 归一权限上下文：兼容旧调用（直接传 roles 数组）与完整会话对象
 *
 * service 内部可只传 `{ roles, permissions, viewerId }`；路由可直传 `request.state.user`
 * （含 userId / roles / permissions）。viewerId 取 viewerId / userId / actorId 任一个。
 *
 * @param {string[]|object} input roles 数组或会话对象
 * @returns {{roles: string[], permissions: object, viewerId: number}}
 */
function toAccessCtx(input = {}) {
  if (Array.isArray(input)) return { roles: input.filter(r => typeof r === 'string'), permissions: {}, viewerId: 0 };
  if (!input || typeof input !== 'object') return { roles: [], permissions: {}, viewerId: 0 };
  const viewerId = Number(input.viewerId ?? input.userId ?? input.actorId ?? 0);
  return {
    roles: Array.isArray(input.roles) ? input.roles.filter(r => typeof r === 'string') : [],
    permissions: input.permissions && typeof input.permissions === 'object' ? input.permissions : {},
    viewerId: Number.isInteger(viewerId) && viewerId > 0 ? viewerId : 0
  };
}

/**
 * 管理面资源写权限判据（模板 / 积木 / 集合共用）
 *
 * 放行：管理员（vault_admin/superadmin）· 对应管理写码 · 创作者（vault:item:write）且资源归属本人。
 * 新建（row 省略）时创作者可建自己的数据；已有资源无归属（createdBy 为空，平台/内置/历史）
 * 仅管理员或持管理写码者可管。
 *
 * @param {string[]|{roles?: string[], permissions?: object, viewerId?: number}} ctx 权限上下文或 roles 数组
 * @param {string} manageCode 管理权限码（如 vault:template:write）
 * @param {object|null} [row] 目标资源行（取 createdBy）；新建传 null
 * @returns {boolean}
 */
function canManage(ctx = {}, manageCode, row = null) {
  const viewer = toAccessCtx(ctx);
  if (isAdmin(viewer)) return true;
  if (hasCode(viewer, manageCode)) return true;
  if (!hasCode(viewer, 'vault:item:write')) return false;
  if (!row) return true;
  const creator = Number(row.createdBy || 0);
  if (!creator) return false;
  return creator === Number(viewer.viewerId || 0);
}

/**
 * 会话权限快照（供 /permissions 下发前端）
 *
 * 🔴 下发的是**有效权限集**，不是原始 allows 字符串：
 *    · 对 ALL_VAULT_CODES 逐码跑 hasCode（含 denies 优先 + 通配展开 + 管理员放行），
 *      把会话真正能用的**具体码**展开下发；
 *    · 前端拿到的是一份扁平具体码表，只做判等即可，不再自己解释通配/denies
 *      —— 通配语义只有后端 isWildcardMatch 一处，三方分叉彻底消除。
 *
 * 为什么展开而不是原样下发 allows：原样下发时前端 matchPermission 会把
 * `vault:item:*` 当通配放行，而 service 的旧 hasCode 不认中段通配 → 名实不符；
 * 展开后下发的每一枚都是"后端确认可用"的码，前端显隐与真判定天然一致。
 *
 * @param {{roles?: string[], permissions?: object}} ctx 会话上下文
 * @returns {{roles: string[], permissions: string[]}}
 */
function permissionSnapshot(ctx = {}) {
  const roles = Array.isArray(ctx.roles) ? ctx.roles.filter(r => typeof r === 'string') : [];
  const permissions = ALL_VAULT_CODES.filter(code => hasCode(ctx, code));
  return { roles, permissions };
}

/**
 * 详情接口下发的最小对象归属判据（§11 方案 C：权限码管能力 + 服务端只给归属事实）
 *
 * 前端显隐 = `hasPermission(code)`（/permissions 扁平码表）叠加本处 `owned`：
 *   · `owned = 管理员 || (条目有 creator 且 creatorId === 当前查看者)`
 *   · 不再下发 canEdit / canDelete 这种把「码 + 归属」合死的布尔 —— 能力交回权限码，
 *     归属判据只有服务端知道（/me 不下发数字 userId，前端无法自算）。
 *
 * @param {{viewerId: number, roles: string[], permissions: object}} ctx 会话上下文
 * @param {object} item 条目行
 * @returns {{owned: boolean}}
 */
function loadAccess(ctx, item) {
  return { owned: isOwnerOrAdmin(ctx, item) };
}

export {
  TIER_RANK,
  getPlatformOwnerId,
  resetPlatformOwnerIdCache,
  membershipExpiresAt,
  viewerTier,
  canRead,
  canWrite,
  canDelete,
  canManage,
  toAccessCtx,
  loadAccess,
  isAdmin,
  hasCode,
  permissionSnapshot
};

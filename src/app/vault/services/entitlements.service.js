/**
 * 藏宝阁 · 会员权益（entitlements）
 *
 * 会员等级（member/vip/admin，由 IAM 角色推导）不再只是"可见性"一个用途：
 * 这里把每档的权益集中声明，供各处消费，避免把 `if (vip)` 散落到各 service。
 *
 * 🔴 会员等级是**藏宝阁自己的业务身份**，与管理后台 IAM 的 `rank_level`（0-99 职级）无关：
 *    · 等级用自有序号 `lv`（1/2/3），不叫 rank，不沿用 0-99 数值区间；
 *    · 真相源是 vault 自己的角色码（vault_member / vault_vip / vault_admin）；
 *    · 创作者不占等级档位，是"额外授予写码"的附加身份（前端按 ITEM_WRITE 判）。
 *
 * 权益项：
 *   · maxItems        —— 该档可创建的条目数上限（0 = 不限）
 *   · maxVisibility   —— 该档可发布的最高可见性（public / vip_only / admin_only）
 *   · memberLevel     —— 前端徽章要用的自有等级 { lv, name, tone }
 *
 * 🔴 真相源是运行时配置 `data/vault_entitlements.json`（随卷持久化、热改无需重启），
 *    内置默认值兜底。文件缺失 = 用默认值，新克隆无需预置。不新增 DB model（models 冻结）。
 *    lv / name 是 vault 业务语义固定值；配置只可覆盖 tone 与两项配额。
 * 🔴 权益**下发≠授权**：这里只算"该档理论上有什么"，真正判定仍在各自 service
 *    （canRead / createItem 的配额校验），前端只据此渲染徽章与入口提示。
 *
 * @author yijiu2025
 * @since 2026-12-14
 */
import { createRuntimeConfig } from '../../../framework/config/runtime.js';

/**
 * vault 自有会员等级表（lv 1/2/3）
 *
 * 🔴 这是藏宝阁业务的"会员等级"，不是 IAM 的 `rank_level`（人员职级 0-99）：
 *    · 序号从 1 起、连续三档，语义是"在本库是什么会员"；
 *    · 名称/序号固定，不进运行时配置（避免运维改出 lv 漂移，前端排序依赖它）。
 */
const MEMBER_LEVELS = Object.freeze({
  public: { lv: 1, name: '普通会员', tone: 'neutral' },
  vip: { lv: 2, name: '高级会员', tone: 'secondary' },
  admin: { lv: 3, name: '藏宝阁管理员', tone: 'warn' }
});

/**
 * 档位 → 权益默认值（可被 data/vault_entitlements.json 覆盖）
 *
 * 🔴 maxItems 默认全 0（不限）：配额是**运营按需开启**的能力，不是默认枷锁。
 *    新功能上线若默认给普通会员卡一个 20 条上限，存量用户会在无预警的情况下
 *    突然写不进去 —— 这是"功能上线 = 事故"。要限量，运维在 JSON 里显式写数字。
 */
const DEFAULT_ENTITLEMENTS = {
  tiers: {
    public: { maxItems: 0, maxVisibility: 'public' },
    vip: { maxItems: 0, maxVisibility: 'vip_only' },
    admin: { maxItems: 0, maxVisibility: 'admin_only' }
  }
};

const runtime = createRuntimeConfig({
  name: 'vault-entitlements',
  defaults: DEFAULT_ENTITLEMENTS,
  fileName: 'vault_entitlements.json'
});

/** 可见性档位序：public < vip_only < admin_only（与 access.service#TIER_RANK 同口径） */
const VISIBILITY_RANK = Object.freeze({ public: 0, vip_only: 1, admin_only: 2 });

/**
 * 会话的角色档位（与 access.service#viewerTier 同口径，这里自带一份避免跨 service 循环依赖）
 * @param {string[]} roles
 * @returns {'public'|'vip'|'admin'}
 */
function tierOf(roles) {
  const set = new Set(Array.isArray(roles) ? roles : []);
  if (set.has('vault_admin') || set.has('superadmin')) return 'admin';
  if (set.has('vault_vip')) return 'vip';
  return 'public';
}

/**
 * 取某档权益（每次读配置，支持热改）
 *
 * tone 可被配置覆盖（含旧结构 `badge.tone` 兼容）；lv / name 固定为 vault 业务语义。
 * @param {'public'|'vip'|'admin'} tier
 * @returns {{maxItems:number, maxVisibility:string, memberLevel:{lv:number,name:string,tone:string}}}
 */
function entitlementOf(tier) {
  const tiers = runtime.get()?.tiers || {};
  const safeTier = MEMBER_LEVELS[tier] ? tier : 'public';
  const fallback = DEFAULT_ENTITLEMENTS.tiers[safeTier];
  const raw = tiers[safeTier] || {};
  const level = MEMBER_LEVELS[safeTier];
  const configuredTone = raw.tone ?? raw.badge?.tone;
  return {
    maxItems: Number.isFinite(Number(raw.maxItems)) ? Number(raw.maxItems) : fallback.maxItems,
    maxVisibility: ['public', 'vip_only', 'admin_only'].includes(raw.maxVisibility)
      ? raw.maxVisibility
      : fallback.maxVisibility,
    memberLevel: {
      lv: level.lv,
      name: level.name,
      tone: typeof configuredTone === 'string' ? configuredTone : level.tone
    }
  };
}

/**
 * 会话的完整权益快照（供 /permissions 下发前端）
 * @param {{roles?: string[]}} ctx
 * @returns {{tier:string, maxItems:number, maxVisibility:string, memberLevel:object}}
 */
function entitlementSnapshot(ctx = {}) {
  const tier = tierOf(ctx.roles);
  return { tier, ...entitlementOf(tier) };
}

/**
 * 该会话能否把条目发布到指定可见性（maxVisibility 的真实校验点）
 *
 * 🔴 权益真相源集中在这里：档位 cap 由 entitlementOf(tier).maxVisibility 给出，
 *    createItem / updateItem 只调本函数，不各自写 `if (vip)`，避免规则散落漂移。
 *    管理员档 cap=admin_only（rank 2），天然可发全部可见性。
 *    未知可见性一律拒绝（fail-closed），与 normalizeVisibility 的枚举收口一致。
 *
 * @param {{roles?: string[]}} ctx 会话（读 roles 推导 tier → maxVisibility）
 * @param {string} visibility public / vip_only / admin_only
 * @returns {boolean}
 */
function canPublishVisibility(ctx, visibility) {
  const { maxVisibility } = entitlementOf(tierOf(ctx?.roles));
  const want = VISIBILITY_RANK[visibility];
  const cap = VISIBILITY_RANK[maxVisibility];
  return want !== undefined && cap !== undefined && want <= cap;
}

/** 仅供测试：强制重读配置 */
function reloadEntitlements() {
  return runtime.reload();
}

export {
  MEMBER_LEVELS,
  DEFAULT_ENTITLEMENTS,
  tierOf,
  entitlementOf,
  entitlementSnapshot,
  canPublishVisibility,
  reloadEntitlements
};

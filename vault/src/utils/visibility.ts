/**
 * 可见性（visibility）单一词表
 *
 * 后端枚举只有三档：`public`（公开）/ `vip_only`（仅高级会员）/ `admin_only`（仅管理员）。
 * 历史上契约里出现过 `private`，早已废弃 —— 前端曾把它当「私密」用，PATCH 过去直接 400。
 *
 * 这里把「一档可见性怎么称呼、怎么说清范围、够不够权选」收在一处：
 *   · 详情页徽章 / 编辑弹窗 / 新建页都从这里取，不再各写各的；
 *   · 权限上限读后端 `/permissions` 下发的 `entitlement.maxVisibility`（配置驱动，前端不自判身份）。
 *
 * @author yijiu2025
 * @since 2026-12-16
 */
import type { VaultPermissions } from '@/api/session';
import type { VaultVisibility } from '@/api/types';

/** 三档可见性常量（默认按「宽 → 窄」排，表单选项按这个顺序读） */
export const VISIBILITY_OPTIONS: ReadonlyArray<{
  value: VaultVisibility;
  label: string;
  /** 徽章上的短文案（顶栏只有一行，长解释进 title） */
  short: string;
  /** 完整解释（title / 弹窗副文） */
  hint: string;
  /** 徽章色调 */
  tone: 'public' | 'vip' | 'admin';
}> = [
  {
    value: 'public',
    label: '公开',
    short: '公开',
    hint: '同库其他登录用户可读（仍需登录，不是公网匿名可访问）',
    tone: 'public'
  },
  {
    value: 'vip_only',
    label: '仅高级会员',
    short: '高级会员',
    hint: '高级会员及以上（含管理员）可读，普通会员看不到',
    tone: 'vip'
  },
  {
    value: 'admin_only',
    label: '仅管理员',
    short: '仅管理员',
    hint: '仅平台管理员可读，其他用户看不到',
    tone: 'admin'
  }
];

/** 可见性档位序：public(0) < vip_only(1) < admin_only(2)（与后端 VISIBILITY_RANK 同口径） */
const RANK: Record<string, number> = { public: 0, vip_only: 1, admin_only: 2 };

/**
 * 归一一个可能来自任意来源的可见性值
 *
 * 未知值（含历史 `private`）回落 `admin_only` —— 最窄的合法档：宁可比原来窄，也不误放宽成公开。
 *
 * @param value 原始值
 * @returns 合法三档之一
 */
export function normalizeVaultVisibility(value: unknown): VaultVisibility {
  const raw = String(value ?? '').trim();
  if (raw === 'public' || raw === 'vip_only' || raw === 'admin_only') return raw;
  return 'admin_only';
}

/** 取一档可见性的词条 */
export function visibilityMeta(value: unknown) {
  const v = normalizeVaultVisibility(value);
  return VISIBILITY_OPTIONS.find(o => o.value === v) ?? VISIBILITY_OPTIONS[0];
}

/**
 * 当前会话可发布的可见性上限（由后端 entitlement.maxVisibility 给出）
 *
 * 读不到权益快照（旧后端 / 未登录）时保守给 `public`：只当最低一档可用，不伪造权限。
 *
 * @param permissions 会话权限快照
 * @returns 本会话可发布的最高可见性
 */
export function visibilityCapOf(permissions: VaultPermissions | null | undefined): VaultVisibility {
  const raw = permissions?.entitlement?.maxVisibility;
  return raw === 'vip_only' || raw === 'admin_only' || raw === 'public' ? raw : 'public';
}

/** 某档可见性对当前会话是否可选（rank(选项) ≤ rank(上限)） */
export function canPickVisibility(value: unknown, permissions: VaultPermissions | null | undefined): boolean {
  const want = RANK[normalizeVaultVisibility(value)];
  const cap = RANK[visibilityCapOf(permissions)];
  return want !== undefined && cap !== undefined && want <= cap;
}

/** 当前会话可选的可见性档位（按由宽到窄排好） */
export function visibilityOptionsFor(permissions: VaultPermissions | null | undefined) {
  return VISIBILITY_OPTIONS.filter(o => canPickVisibility(o.value, permissions));
}

/**
 * 权限码通配匹配（前端单一来源）
 *
 * 语义与后端 `src/app/vault/services/access.service.js#hasCode` 对齐：
 *   · `*`          —— 匹配一切（超管）
 *   · `vault:*`    —— 匹配所有 vault 命名空间下的码
 *   · 字面量相等    —— 精确命中
 *
 * 判据与 admin 前端 / scaffold 的 `matchPermission` 同构，避免两套通配语义分叉。
 * 数据来自 `GET /api/vault/v1/permissions` 的扁平 `permissions` 数组。
 *
 * 🔴 空值一律判「不通过」，且不能让它走到 `code.startsWith` —— 一个空权限码
 *    把整页炸成白屏的事故在 admin 那边发生过，这里从一开始就吞掉坏入参。
 *
 * 🔴 前端匹配**只用于按钮显隐 / 路由引导**，不是安全边界；真判定在后端 service 层。
 */

/**
 * 权限码是否命中目标
 *
 * @param patterns 用户持有的权限码集合（/permissions 下发）
 * @param code 目标权限码（如 `vault:template:write`）
 * @returns 是否命中
 */
function matchPermission(patterns: readonly string[] | null | undefined, code: string | null | undefined): boolean {
  if (!code || !Array.isArray(patterns)) return false;
  return patterns.some(pattern => {
    if (typeof pattern !== 'string') return false;
    if (pattern === '*' || pattern === code) return true;
    if (pattern.endsWith('*')) return code.startsWith(pattern.slice(0, -1));
    return false;
  });
}

/**
 * 多个权限码任一命中（OR）
 *
 * @param patterns 用户持有的权限码集合
 * @param codes 候选权限码列表；空数组视为无要求（true）
 * @returns 是否至少命中一个
 */
function matchAnyPermission(
  patterns: readonly string[] | null | undefined,
  codes: readonly string[] | null | undefined
): boolean {
  if (!Array.isArray(codes) || codes.length === 0) return true;
  return codes.some(code => matchPermission(patterns, code));
}

/** 本应用用到的权限码（与后端 vault/permission/index.js 一一对应） */
export const VAULT_PERMISSION = {
  ITEM_READ: 'vault:item:read',
  ITEM_WRITE: 'vault:item:write',
  ITEM_DELETE: 'vault:item:delete',
  TEMPLATE_READ: 'vault:template:read',
  TEMPLATE_WRITE: 'vault:template:write',
  COLLECTION_WRITE: 'vault:collection:write',
  ADMIN_CONFIG: 'vault:admin:config'
} as const;

/**
 * 集合树管理入口的权限码（管理员/超管持 collection:write，创作者持 item:write）
 *
 * 与后端 collection/template/block service 的写判据同口径：
 * 管理员（vault_admin/superadmin）· 对应写码 · 创作者（vault:item:write）。
 */
export const COLLECTION_MANAGE_CODES = [VAULT_PERMISSION.COLLECTION_WRITE, VAULT_PERMISSION.ITEM_WRITE] as const;

/** 模板管理入口的权限码（管理员/超管持 template:write，创作者持 item:write） */
export const TEMPLATE_MANAGE_CODES = [VAULT_PERMISSION.TEMPLATE_WRITE, VAULT_PERMISSION.ITEM_WRITE] as const;

export { matchPermission, matchAnyPermission };

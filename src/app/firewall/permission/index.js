/**
 * 防火墙应用权限入口
 *
 * 🔴 权限码的**注册**仍在 `src/app/admin/permission/index.js` 的 `ADMIN_PERMISSIONS.FIREWALL`：
 *   这些码是 admin 域的 `admin:firewall:*`，前端菜单、角色种子、DB 里已授权的数据
 *   都认这套码。`createPermissionRegistry` 对重复 code 会直接抛错（启动失败），
 *   所以这里**不再注册一遍**，只提供本 app 内部引用的单一来源。
 *
 *   真要改成 `firewall:*` 域是一次破坏性迁移（旧授权全部失效），不在此做。
 *
 * @author yijiu2025
 * @since 2026-12-02
 */
const FIREWALL_PERMISSIONS = Object.freeze({
  READ: 'admin:firewall:read',
  /** 全屏大屏是独立展示页，不能因为能看普通监控就自动能开 */
  WALL: 'admin:firewall:wall',
  /** 配置写入 = 能关掉整道防护，按高危操作对待 */
  WRITE: 'admin:firewall:write',
  ALL: 'admin:firewall:*'
});

const FIREWALL_PERMISSION_CODES = new Set(Object.values(FIREWALL_PERMISSIONS));

/** 判断一个权限码集合是否含防火墙某动作（通配 `admin:firewall:*` 也算） */
function hasFirewallPermission(codes, action) {
  const required = FIREWALL_PERMISSIONS[action];
  if (!required) return false;
  const list = Array.from(codes || []);
  return list.includes(required) || list.includes(FIREWALL_PERMISSIONS.ALL);
}

export { FIREWALL_PERMISSIONS, FIREWALL_PERMISSION_CODES, hasFirewallPermission };
export default FIREWALL_PERMISSIONS;

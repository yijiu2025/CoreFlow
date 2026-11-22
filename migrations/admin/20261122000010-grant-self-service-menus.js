/**
 * 迁移：把「个人设置」默认授权给**所有已有角色**
 *
 * 【为什么现在要补授权】
 * 上一版把 `/settings/*` 做成"服务端强制下发"的自助区（`api/admin/v1/session.js` 的
 * prune 旁路），好处是新建角色不用记得勾，代价是**菜单授权弹窗里那个勾选框是假的**：
 * 勾没勾、保存与否，侧栏都一样。授权开关必须是开关。
 *
 * 现在改成「角色授权为准 + 没有任何授权时保底」：
 *   · 正常角色 → 只看 `sys_role_menu`；
 *   · 一条授权都没有的账号（自助准入的半开部署）→ 保底给自助区，防止进去一片空白。
 * 于是"个人设置默认每个人都有"这件事必须落到数据上 —— 就是本迁移。
 *
 * 【范围】
 * `个人设置` 目录本身 + 它的全部后代（目录下每个页面都要单独授权，否则目录会被
 * prune 的「空目录」规则丢掉）。只认 `permission IS NULL` 的节点：带权限码的页面
 * 属于管理页，不能顺手送出去。
 *
 * 【幂等】
 * 已存在的 `(role_id, menu_id)` 不重复插；兼容 `INSERT IGNORE` 之外的路径 ——
 * 逐个角色、逐批插入，主键冲突直接跳过。
 *
 * @author yijiu2025
 * @since 2026-11-22
 */

/** 自助目录名（与 20261122000006-restructure-console-menus 建的一致） */
const PARENT_DIR_NAME = '个人设置';

/**
 * 执行迁移
 *
 * @param {object} ctx Umzug 上下文
 * @param {object} ctx.queryInterface Sequelize 查询接口
 * @param {object} ctx.Sequelize Sequelize 构造器
 * @returns {Promise<void>}
 */
export async function up({ queryInterface, Sequelize }) {
  const [hasMenu] = await queryInterface.sequelize.query('SHOW TABLES LIKE "sys_menu"');
  if (hasMenu.length === 0) return;
  const [hasGrant] = await queryInterface.sequelize.query('SHOW TABLES LIKE "sys_role_menu"');
  if (hasGrant.length === 0) return;
  const [hasRole] = await queryInterface.sequelize.query('SHOW TABLES LIKE "iam_role"');
  if (hasRole.length === 0) return;

  const [dirs] = await queryInterface.sequelize.query(
    "SELECT id FROM sys_menu WHERE parent_id = 0 AND type = 'dir' AND name = :name AND app_id = 'admin' LIMIT 1",
    { replacements: { name: PARENT_DIR_NAME } }
  );
  if (dirs.length === 0) {
    /*
     * 目录不存在 = 这个库还没跑 20261122000006（菜单重构）或用户把目录删了。
     * 不抛错：没有个人设置目录时"默认授权"无从谈起，跳过即可，不该阻断发版。
     */
    return;
  }

  /*
   * 目录本身 + 全部后代：
   * 用递归 CTE 一次取全，避免在 JS 里按 parent_id 反复查（MySQL 8 支持 WITH RECURSIVE，
   * 本仓 docker-compose 的 mysql:8 满足）。
   */
  const [nodes] = await queryInterface.sequelize.query(
    `WITH RECURSIVE subtree AS (
       SELECT id, parent_id, permission FROM sys_menu WHERE id = :rootId
       UNION ALL
       SELECT m.id, m.parent_id, m.permission FROM sys_menu m JOIN subtree s ON m.parent_id = s.id
     )
     SELECT id FROM subtree WHERE permission IS NULL`,
    { replacements: { rootId: dirs[0].id } }
  );
  const menuIds = nodes.map(row => Number(row.id));
  if (menuIds.length === 0) return;

  const [roles] = await queryInterface.sequelize.query('SELECT id FROM iam_role');
  if (roles.length === 0) return;

  // 已有授权：一次性取出来，避免逐对查库
  const [existing] = await queryInterface.sequelize.query(
    'SELECT role_id, menu_id FROM sys_role_menu WHERE menu_id IN (:menuIds)',
    { replacements: { menuIds } }
  );
  const granted = new Set(existing.map(row => `${row.role_id}:${row.menu_id}`));

  const rows = [];
  for (const role of roles) {
    const roleId = Number(role.id);
    for (const menuId of menuIds) {
      if (granted.has(`${roleId}:${menuId}`)) continue;
      rows.push({
        role_id: roleId,
        menu_id: menuId,
        created_at: Sequelize.literal('CURRENT_TIMESTAMP'),
        updated_at: Sequelize.literal('CURRENT_TIMESTAMP')
      });
    }
  }
  if (rows.length === 0) return;

  await queryInterface.bulkInsert('sys_role_menu', rows);
}

/**
 * 回滚：**不删**授权
 *
 * 撤销"默认授权"没有安全的方式：跑过一段时间后，管理员可能已经把某些角色的
 * 个人设置**主动关掉**，回滚无法区分"迁移给的"与"人改过的"。全删会把关掉的重开，
 * 保留则最多是"多授权了几条个人设置页"，两者取轻 —— 保留。
 *
 * @returns {Promise<void>}
 */
export async function down() {
  // 有意为空：见上方说明
}

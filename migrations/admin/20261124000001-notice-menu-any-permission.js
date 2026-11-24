/**
 * 通知工作台按通知域权限开放，并为审批专员新增独立入口。
 *
 * 通知工作台菜单使用 notice:*，审批菜单单独使用 notice:approve，审批角色不需要
 * 通知配置或发送权限即可进入审批工作台。
 */
export async function up({ queryInterface }) {
  const [tables] = await queryInterface.sequelize.query('SHOW TABLES LIKE "sys_menu"');
  if (tables.length === 0) return;
  await queryInterface.sequelize.query(
    'UPDATE sys_menu SET permission = :permission WHERE path = :path AND permission = :previous',
    { replacements: { permission: 'notice:*', path: '/system/notice', previous: 'notice:config:read' } }
  );

  const [noticeRows] = await queryInterface.sequelize.query(
    'SELECT parent_id FROM sys_menu WHERE path = :path LIMIT 1',
    { replacements: { path: '/system/notice' } }
  );
  if (noticeRows.length === 0) return;
  const parentId = Number(noticeRows[0].parent_id);
  const [approvalRows] = await queryInterface.sequelize.query(
    'SELECT id FROM sys_menu WHERE path = :path LIMIT 1',
    { replacements: { path: '/system/notice-approvals' } }
  );
  if (approvalRows.length === 0) {
    await queryInterface.sequelize.query(
      `INSERT INTO sys_menu
        (parent_id, name, type, icon, path, component, permission, sort, app_id, visible, status, created_at, updated_at)
       VALUES
        (:parentId, '通知审批', 'menu', 'ClipboardCheck', :path, 'notice-approvals', 'notice:approve', 29, 'admin', 1, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
      { replacements: { parentId, path: '/system/notice-approvals' } }
    );
  }
}

export async function down({ queryInterface }) {
  const [tables] = await queryInterface.sequelize.query('SHOW TABLES LIKE "sys_menu"');
  if (tables.length === 0) return;
  await queryInterface.sequelize.query(
    'DELETE FROM sys_menu WHERE path = :path AND permission = :permission',
    { replacements: { path: '/system/notice-approvals', permission: 'notice:approve' } }
  );
  await queryInterface.sequelize.query(
    'UPDATE sys_menu SET permission = :permission WHERE path = :path AND permission = :previous',
    { replacements: { permission: 'notice:config:read', path: '/system/notice', previous: 'notice:*' } }
  );
}

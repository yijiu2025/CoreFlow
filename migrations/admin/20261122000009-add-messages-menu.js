/**
 * 迁移：在「个人设置」下新增「消息中心」
 *
 * 站内信是唯一不依赖外部配置的通知渠道（邮件要 SMTP + 用户邮箱），
 * 因此「收到的东西」需要有一个页面能看 —— 否则这个渠道等于只写库不给人看。
 *
 * 与「通知偏好」互补：那边决定收不收，这边存放收到的消息。
 * 与「我的操作日志」同理，是 `/settings/` 下的自助页：`permission IS NULL`，
 * 不写 `sys_role_menu`，登录即可见。
 *
 * 幂等：按 `path = '/settings/messages'` 判重。
 *
 * @author yijiu2025
 * @since 2026-11-22
 */

const PARENT_DIR_NAME = '个人设置';

const MENU = {
  name: '消息中心',
  type: 'menu',
  icon: 'BellRing',
  path: '/settings/messages',
  component: 'settings-messages',
  permission: null
};

/**
 * 执行迁移
 *
 * @param {object} ctx Umzug 上下文
 * @param {object} ctx.queryInterface Sequelize 查询接口
 * @param {object} ctx.Sequelize Sequelize 构造器
 * @returns {Promise<void>}
 */
export async function up({ queryInterface, Sequelize }) {
  const [exists] = await queryInterface.sequelize.query('SHOW TABLES LIKE "sys_menu"');
  if (exists.length === 0) return;

  const [parents] = await queryInterface.sequelize.query(
    "SELECT id FROM sys_menu WHERE parent_id = 0 AND type = 'dir' AND name = :name AND app_id = 'admin' LIMIT 1",
    { replacements: { name: PARENT_DIR_NAME } }
  );
  if (parents.length === 0) {
    throw new Error(`[migration] 未找到「${PARENT_DIR_NAME}」目录，请先执行 20261122000006-restructure-console-menus`);
  }
  const parentId = parents[0].id;

  const [dup] = await queryInterface.sequelize.query(
    "SELECT id FROM sys_menu WHERE path = :path AND app_id = 'admin' LIMIT 1",
    { replacements: { path: MENU.path } }
  );
  if (dup.length > 0) return;

  const [maxRows] = await queryInterface.sequelize.query(
    'SELECT COALESCE(MAX(sort), 0) AS maxSort FROM sys_menu WHERE parent_id = :parentId',
    { replacements: { parentId } }
  );
  const sort = Number(maxRows[0]?.maxSort || 0) + 10;

  await queryInterface.bulkInsert('sys_menu', [
    {
      parent_id: parentId,
      name: MENU.name,
      type: MENU.type,
      icon: MENU.icon,
      path: MENU.path,
      component: MENU.component,
      permission: MENU.permission,
      sort,
      app_id: 'admin',
      visible: 1,
      status: 1,
      created_at: Sequelize.literal('CURRENT_TIMESTAMP'),
      updated_at: Sequelize.literal('CURRENT_TIMESTAMP')
    }
  ]);
}

/**
 * 回滚：按路径删除
 *
 * @param {object} ctx Umzug 上下文
 * @param {object} ctx.queryInterface Sequelize 查询接口
 * @returns {Promise<void>}
 */
export async function down({ queryInterface }) {
  await queryInterface.sequelize.query("DELETE FROM sys_menu WHERE path = :path AND app_id = 'admin'", {
    replacements: { path: MENU.path }
  });
}

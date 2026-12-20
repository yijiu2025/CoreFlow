/**
 * 迁移：`user_api_tokens` 增加令牌作用域与具体权限
 *
 * 背景（安全审查 M-1 / 令牌再设计）：
 *   旧实现把令牌的权限命名空间硬钉在 `admin`，并靠加载全部应用角色兜底；
 *   令牌上没有「作用到哪个应用」「允许哪些具体权限」的字段，既无法做最小权限，
 *   也让超管令牌的角色码绕过权限收窄。
 *
 * 新增两列（幂等：按 describeTable 判断）：
 *   · app_id       —— 令牌作用域（应用 / 权限命名空间）。老数据统一视为 `admin`
 *                     （它们都是在管理后台「账号与安全」里签发的）；
 *   · permissions  —— 令牌允许的具体权限模式列表（JSON）；NULL = 继承账号在该应用
 *                     作用域下的当前权限（兼容历史令牌，新签发建议显式选择）。
 */
const TABLE = 'user_api_tokens';

/**
 * 列不存在时才添加
 *
 * @param {object} queryInterface Sequelize QueryInterface
 * @param {object} Sequelize Sequelize 构造器
 * @param {string} table 表名
 * @param {string} column 列名
 * @param {object} definition 列定义
 * @returns {Promise<void>}
 */
async function ensureColumn(queryInterface, Sequelize, table, column, definition) {
  const desc = await queryInterface.describeTable(table);
  if (desc[column]) return;
  await queryInterface.addColumn(table, column, definition);
}

export async function up({ queryInterface, Sequelize }) {
  await ensureColumn(queryInterface, Sequelize, TABLE, 'app_id', {
    type: Sequelize.STRING(64),
    allowNull: false,
    defaultValue: 'admin',
    comment: '令牌作用域（应用/权限命名空间，如 admin、vault）'
  });
  await ensureColumn(queryInterface, Sequelize, TABLE, 'permissions', {
    type: Sequelize.JSON,
    allowNull: true,
    comment: '令牌允许的具体权限模式列表；NULL=继承账号在该应用下的权限'
  });

  // 老数据回填（幂等）：此前没有 app_id 的令牌都按 admin 作用域理解
  await queryInterface.sequelize.query(
    "UPDATE user_api_tokens SET app_id = 'admin' WHERE app_id IS NULL OR app_id = ''"
  );
}

export async function down({ queryInterface }) {
  const desc = await queryInterface.describeTable(TABLE);
  if (desc.permissions) await queryInterface.removeColumn(TABLE, 'permissions');
  if (desc.app_id) await queryInterface.removeColumn(TABLE, 'app_id');
}

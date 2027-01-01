/**
 * 迁移：session_tokens 表新增 login_client 字段
 *
 * login_client：记录该设备行最近一次登录的来源（web / model-service / model-admin）。
 * 设备列表（用户自助「登录设备」/ 管理端「登录设备」）据此区分同一台设备上的是
 * 网页端还是模型服务后台的登录，模型服务后台显示为「模型服务后台」。
 *
 * 存量行不回填（NULL 视为 web），创建/复用设备行时由 createSession 写入最新来源；
 * Redis 会话被驱逐后从 DB 重建 sessionData 时回读该列，避免来源降级为 web。
 *
 * 幂等：字段已存在时跳过
 */
export async function up({ queryInterface, Sequelize }) {
  const [rows] = await queryInterface.sequelize.query("SHOW COLUMNS FROM session_tokens LIKE 'login_client'");
  if (rows.length === 0) {
    await queryInterface.addColumn('session_tokens', 'login_client', {
      type: Sequelize.STRING(32),
      allowNull: true,
      comment: '最近一次登录来源：web / model-service / model-admin',
      after: 'remember_me'
    });
  }
}

export async function down({ queryInterface }) {
  const [rows] = await queryInterface.sequelize.query("SHOW COLUMNS FROM session_tokens LIKE 'login_client'");
  if (rows.length > 0) {
    await queryInterface.removeColumn('session_tokens', 'login_client');
  }
}

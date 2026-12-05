/**
 * 创建示例应用笔记表
 *
 * 幂等：建表 / 加索引前先判存在；down 完全回滚 up。
 * 导入时由 run-app-migrations.js 自动执行；失败会 down 回滚。
 *
 * @author yijiu2025
 * @since 2026-12-04
 */
export async function up({ queryInterface, Sequelize }) {
  async function createTableIfNotExists(tableName, columns) {
    const [tables] = await queryInterface.sequelize.query('SHOW TABLES');
    const exists = tables.some(t => Object.values(t)[0] === tableName);
    if (!exists) await queryInterface.createTable(tableName, columns);
  }

  async function addIndexIfNotExists(tableName, columns, options = {}) {
    try {
      await queryInterface.addIndex(tableName, columns, options);
    } catch (err) {
      if (!err.message.includes('Duplicate key name')) throw err;
    }
  }

  await createTableIfNotExists('demoapp_note', {
    id: { type: Sequelize.BIGINT, primaryKey: true, autoIncrement: true },
    user_id: { type: Sequelize.BIGINT, allowNull: false },
    title: { type: Sequelize.STRING(200), allowNull: false },
    content: { type: Sequelize.TEXT, allowNull: true },
    created_at: {
      type: Sequelize.DATE,
      allowNull: false,
      defaultValue: Sequelize.literal('CURRENT_TIMESTAMP')
    },
    updated_at: {
      type: Sequelize.DATE,
      allowNull: false,
      defaultValue: Sequelize.literal('CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP')
    }
  });

  await addIndexIfNotExists('demoapp_note', ['user_id'], { name: 'idx_demoapp_note_user' });
}

export async function down({ queryInterface }) {
  await queryInterface.dropTable('demoapp_note');
}

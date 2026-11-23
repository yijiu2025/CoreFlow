/**
 * 通知中心：个人渠道绑定表
 *
 * 一行 = 某用户在一个可绑定渠道上的自己的机器人地址（密文存储）。
 * 运行前代码路径兼容：投递层只在 DAO 暴露 listUserChannelsByUserIds 时才批量读绑定，
 * 未迁移环境里该表不存在也不会让 send() 报错（只是没有个人渠道可投）。
 *
 * 幂等：表按 SHOW TABLES 判存在，索引按 information_schema.STATISTICS 判存在。
 *
 * @author yijiu2025
 * @since 2026-11-23
 */

/**
 * 表是否存在
 *
 * @param {object} queryInterface Sequelize 查询接口
 * @param {string} table 表名
 * @returns {Promise<boolean>}
 */
async function tableExists(queryInterface, table) {
  const [rows] = await queryInterface.sequelize.query('SHOW TABLES LIKE :table', { replacements: { table } });
  return rows.length > 0;
}

/**
 * 索引是否存在
 *
 * @param {object} queryInterface Sequelize 查询接口
 * @param {string} table 表名
 * @param {string} name 索引名
 * @returns {Promise<boolean>}
 */
async function indexExists(queryInterface, table, name) {
  const [rows] = await queryInterface.sequelize.query(
    'SELECT DISTINCT INDEX_NAME AS name FROM information_schema.STATISTICS ' +
      'WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = :table',
    { replacements: { table } }
  );
  return rows.some(row => (row.name || row.INDEX_NAME) === name);
}

/**
 * 执行迁移
 *
 * @param {object} ctx Umzug 上下文
 * @param {object} ctx.queryInterface Sequelize 查询接口
 * @param {object} ctx.Sequelize Sequelize 构造器
 * @returns {Promise<void>}
 */
export async function up({ queryInterface, Sequelize }) {
  if (!(await tableExists(queryInterface, 'notice_user_channels'))) {
    await queryInterface.createTable('notice_user_channels', {
      id: { type: Sequelize.BIGINT, primaryKey: true, autoIncrement: true, comment: '主键' },
      user_id: { type: Sequelize.INTEGER, allowNull: false, comment: '用户数字主键' },
      channel: { type: Sequelize.STRING(32), allowNull: false, comment: '渠道 id（feishu/webhook）' },
      label: { type: Sequelize.STRING(64), allowNull: false, comment: '用户给机器人起的名字' },
      target: { type: Sequelize.TEXT, allowNull: false, comment: '投递目标地址密文' },
      enabled: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true, comment: '是否启用' },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      updated_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP')
      }
    });
  }

  if (!(await indexExists(queryInterface, 'notice_user_channels', 'uk_notice_user_channels_user_channel'))) {
    await queryInterface.addIndex('notice_user_channels', ['user_id', 'channel'], {
      name: 'uk_notice_user_channels_user_channel',
      unique: true
    });
  }
}

/**
 * 回滚：删索引与表（重复执行安全）
 *
 * @param {object} ctx Umzug 上下文
 * @param {object} ctx.queryInterface Sequelize 查询接口
 * @returns {Promise<void>}
 */
export async function down({ queryInterface }) {
  if (await indexExists(queryInterface, 'notice_user_channels', 'uk_notice_user_channels_user_channel')) {
    await queryInterface.removeIndex('notice_user_channels', 'uk_notice_user_channels_user_channel').catch(() => {});
  }
  if (await tableExists(queryInterface, 'notice_user_channels')) {
    await queryInterface.dropTable('notice_user_channels').catch(() => {});
  }
}

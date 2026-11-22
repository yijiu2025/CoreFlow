/**
 * 迁移：创建站内消息表（`notice_messages`）
 *
 * 为什么要有它：通知渠道里只有「邮件」是真接通的，而邮件依赖 SMTP 配置与用户邮箱 ——
 * 新环境常常两样都没有。站内信不依赖任何外部条件，配上就能用，也是"通知中心"
 * 这个功能最该先具备的一条通道。
 *
 * 幂等：表已存在则跳过；索引按名字判存在。down 允许重复执行。
 *
 * @author yijiu2025
 * @since 2026-11-22
 */

/**
 * 表不存在时建表
 *
 * @param {object} queryInterface Sequelize 查询接口
 * @param {string} table 表名
 * @param {object} columns 列定义
 * @returns {Promise<void>}
 */
async function createTableIfNotExists(queryInterface, table, columns) {
  const [rows] = await queryInterface.sequelize.query('SHOW TABLES LIKE :table', { replacements: { table } });
  if (rows.length > 0) return;
  await queryInterface.createTable(table, columns);
}

/**
 * 索引不存在时建索引
 *
 * @param {object} queryInterface Sequelize 查询接口
 * @param {string} table 表名
 * @param {string[]} fields 列名（物理列）
 * @param {object} options 索引选项（name / unique）
 * @returns {Promise<void>}
 */
async function addIndexIfNotExists(queryInterface, table, fields, options) {
  const [rows] = await queryInterface.sequelize.query(
    'SELECT DISTINCT INDEX_NAME AS name FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = :table',
    { replacements: { table } }
  );
  const names = rows.map(row => row.name || row.INDEX_NAME);
  if (names.includes(options.name)) return;
  await queryInterface.addIndex(table, fields, options);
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
  await createTableIfNotExists(queryInterface, 'notice_messages', {
    id: { type: Sequelize.BIGINT, primaryKey: true, autoIncrement: true, comment: '主键' },
    user_id: { type: Sequelize.INTEGER, allowNull: false, comment: '收件人数字主键' },
    event_code: { type: Sequelize.STRING(64), allowNull: false, comment: '事件 code' },
    title: { type: Sequelize.STRING(200), allowNull: false, comment: '标题' },
    body: { type: Sequelize.TEXT, allowNull: true, comment: '纯文本正文（写入前已剥离 HTML）' },
    read_at: { type: Sequelize.DATE, allowNull: true, comment: '已读时间；null = 未读' },
    created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
    updated_at: {
      type: Sequelize.DATE,
      allowNull: false,
      defaultValue: Sequelize.literal('CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP')
    }
  });

  // 列表按「我的 + 时间倒序」；未读数按「我的 + read_at IS NULL」
  await addIndexIfNotExists(queryInterface, 'notice_messages', ['user_id', 'created_at'], {
    name: 'idx_notice_messages_user_created'
  });
  await addIndexIfNotExists(queryInterface, 'notice_messages', ['user_id', 'read_at'], {
    name: 'idx_notice_messages_user_read'
  });
}

/**
 * 回滚：删表（索引随表一起消失）
 *
 * @param {object} ctx Umzug 上下文
 * @param {object} ctx.queryInterface Sequelize 查询接口
 * @returns {Promise<void>}
 */
export async function down({ queryInterface }) {
  await queryInterface.dropTable('notice_messages').catch(() => {});
}

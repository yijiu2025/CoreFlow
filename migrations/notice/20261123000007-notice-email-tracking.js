/**
 * 通知中心：邮件打开率与点击率追踪
 *
 * 1. notice_delivery_logs 增 opened_at / clicked_at（首次打开/点击时间）；
 * 2. 新建 notice_link_clicks：每次点击一条审计记录（哪个用户、哪个 URL、什么时候）。
 *
 * 追踪令牌不落库：用 HMAC 签名把 userId/eventCode/batchId/url 塞进链接，
 * 端点验签后按 (user, event, batch, channel=email) 找到那条日志更新。
 *
 * 幂等：列按 information_schema 判存在，表按 SHOW TABLES 判存在。
 *
 * @author yijiu2025
 * @since 2026-11-23
 */

/** 列是否存在 */
async function columnExists(queryInterface, table, column) {
  const rows = await queryInterface.sequelize.query(
    `SELECT COUNT(*) AS c FROM information_schema.columns
      WHERE table_schema = DATABASE() AND table_name = :table AND column_name = :column`,
    { replacements: { table, column }, type: queryInterface.sequelize.QueryTypes.SELECT }
  );
  return Number(rows[0]?.c) > 0;
}

/** 表是否存在 */
async function tableExists(queryInterface, table) {
  const [rows] = await queryInterface.sequelize.query('SHOW TABLES LIKE :table', { replacements: { table } });
  return rows.length > 0;
}

/** 索引是否存在 */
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
  const table = 'notice_delivery_logs';
  if (!(await columnExists(queryInterface, table, 'opened_at'))) {
    await queryInterface.addColumn(table, 'opened_at', { type: Sequelize.DATE, allowNull: true, comment: '邮件首次打开时间' });
  }
  if (!(await columnExists(queryInterface, table, 'clicked_at'))) {
    await queryInterface.addColumn(table, 'clicked_at', { type: Sequelize.DATE, allowNull: true, comment: '邮件首次点击时间' });
  }

  if (!(await tableExists(queryInterface, 'notice_link_clicks'))) {
    await queryInterface.createTable('notice_link_clicks', {
      id: { type: Sequelize.BIGINT, primaryKey: true, autoIncrement: true, comment: '主键' },
      log_id: { type: Sequelize.BIGINT, allowNull: true, comment: '关联投递日志 id' },
      user_id: { type: Sequelize.INTEGER, allowNull: true, comment: '点击用户' },
      event_code: { type: Sequelize.STRING(64), allowNull: true, comment: '事件码' },
      batch_id: { type: Sequelize.BIGINT, allowNull: true, comment: '批次 id' },
      url: { type: Sequelize.TEXT, allowNull: false, comment: '被点击的目标 URL' },
      clicked_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') }
    });
  }
  if (!(await indexExists(queryInterface, 'notice_link_clicks', 'idx_notice_link_clicks_batch'))) {
    await queryInterface.addIndex('notice_link_clicks', ['batch_id'], { name: 'idx_notice_link_clicks_batch' });
  }
}

/**
 * 回滚（重复执行安全）
 *
 * @param {object} ctx Umzug 上下文
 * @param {object} ctx.queryInterface Sequelize 查询接口
 * @returns {Promise<void>}
 */
export async function down({ queryInterface }) {
  if (await indexExists(queryInterface, 'notice_link_clicks', 'idx_notice_link_clicks_batch')) {
    await queryInterface.removeIndex('notice_link_clicks', 'idx_notice_link_clicks_batch').catch(() => {});
  }
  if (await tableExists(queryInterface, 'notice_link_clicks')) {
    await queryInterface.dropTable('notice_link_clicks').catch(() => {});
  }
  if (await columnExists(queryInterface, 'notice_delivery_logs', 'clicked_at')) {
    await queryInterface.removeColumn('notice_delivery_logs', 'clicked_at').catch(() => {});
  }
  if (await columnExists(queryInterface, 'notice_delivery_logs', 'opened_at')) {
    await queryInterface.removeColumn('notice_delivery_logs', 'opened_at').catch(() => {});
  }
}

/**
 * 通知中心：消息消费体验（会话聚合 / 收藏 / 富文本卡片按钮）
 *
 * notice_messages 增列：
 *   · conversation_id —— 同一事件同一批次聚成一个会话，列表按会话展示；
 *   · saved_at        —— 收藏（"稍后处理"），为空表示未收藏；
 *   · card_actions    —— 卡片按钮 JSON 数组（label / action / url）。
 *
 * 幂等：列按 information_schema 判存在，索引按名字判存在。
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

/** 索引是否存在 */
async function indexExists(queryInterface, table, name) {
  // SELECT 直接返回行数组：再多解一层会拿到第一行对象，`.some` 直接炸掉
  const rows = await queryInterface.sequelize.query(
    'SELECT DISTINCT INDEX_NAME AS name FROM information_schema.STATISTICS ' +
      'WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = :table',
    { replacements: { table }, type: queryInterface.sequelize.QueryTypes.SELECT }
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
  const table = 'notice_messages';
  const columns = [
    ['conversation_id', { type: Sequelize.STRING(80), allowNull: true, comment: '会话 id：同一事件同一批次共用' }],
    ['saved_at', { type: Sequelize.DATE, allowNull: true, comment: '收藏（稍后处理）时间' }],
    ['card_actions', { type: Sequelize.TEXT, allowNull: true, comment: '卡片按钮 JSON 数组' }]
  ];
  for (const [name, definition] of columns) {
    if (!(await columnExists(queryInterface, table, name))) {
      await queryInterface.addColumn(table, name, definition);
    }
  }
  if (!(await indexExists(queryInterface, table, 'idx_notice_messages_conversation'))) {
    await queryInterface.addIndex(table, ['user_id', 'conversation_id'], {
      name: 'idx_notice_messages_conversation'
    });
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
  if (await indexExists(queryInterface, 'notice_messages', 'idx_notice_messages_conversation')) {
    await queryInterface.removeIndex('notice_messages', 'idx_notice_messages_conversation').catch(() => {});
  }
  for (const name of ['card_actions', 'saved_at', 'conversation_id']) {
    if (await columnExists(queryInterface, 'notice_messages', name)) {
      await queryInterface.removeColumn('notice_messages', name).catch(() => {});
    }
  }
}

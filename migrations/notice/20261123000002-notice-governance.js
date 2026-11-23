/**
 * 通知中心：发送治理 / 消息治理迁移
 *
 * 三件事放在同一个文件里（本任务要求所有新迁移只出一个文件）：
 *   1. notice_messages 增列 batch_id / deleted_at / popup_snoozed_until；
 *   2. notice_delivery_logs 增列 batch_id，模板增列 format / variable_defs；
 *   3. 新建 notice_send_batches（草稿 / 定时 / 立即发送的统一批次账本）。
 *
 * 幂等：列按 information_schema 判存在，表按 SHOW TABLES 判存在，索引按名字判存在。
 * 线上可能已经手工补过其中某几列，重复执行不能报错。
 *
 * @author yijiu2025
 * @since 2026-11-23
 */

/**
 * 列是否存在
 *
 * @param {object} queryInterface Sequelize 查询接口
 * @param {string} table 表名
 * @param {string} column 列名
 * @returns {Promise<boolean>}
 */
async function columnExists(queryInterface, table, column) {
  const rows = await queryInterface.sequelize.query(
    `SELECT COUNT(*) AS c FROM information_schema.columns
      WHERE table_schema = DATABASE() AND table_name = :table AND column_name = :column`,
    { replacements: { table, column }, type: queryInterface.sequelize.QueryTypes.SELECT }
  );
  return Number(rows[0]?.c) > 0;
}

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
 * 加列（不存在时）
 *
 * @param {object} queryInterface 查询接口
 * @param {string} table 表名
 * @param {string} column 列名
 * @param {string} definition 列定义 SQL 片段
 * @returns {Promise<void>}
 */
async function addColumn(queryInterface, table, column, definition) {
  if (!(await columnExists(queryInterface, table, column))) {
    await queryInterface.sequelize.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${definition}`);
  }
}

/**
 * 加索引（不存在时）
 *
 * @param {object} queryInterface 查询接口
 * @param {string} table 表名
 * @param {string[]} fields 物理列名
 * @param {string} name 索引名
 * @returns {Promise<void>}
 */
async function addIndex(queryInterface, table, fields, name) {
  if (!(await indexExists(queryInterface, table, name))) {
    await queryInterface.addIndex(table, fields, { name });
  }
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
  await addColumn(queryInterface, 'notice_messages', 'batch_id', "BIGINT NULL COMMENT '来源发送批次'");
  await addColumn(queryInterface, 'notice_messages', 'deleted_at', "DATETIME NULL COMMENT '软删时间；null = 未删除'");
  await addColumn(
    queryInterface,
    'notice_messages',
    'popup_snoozed_until',
    "DATETIME NULL COMMENT '强弹延后到该时刻；到期前前端不再弹'"
  );
  await addColumn(queryInterface, 'notice_delivery_logs', 'batch_id', "BIGINT NULL COMMENT '来源发送批次'");
  await addColumn(
    queryInterface,
    'notice_templates',
    'format',
    "VARCHAR(8) NOT NULL DEFAULT 'text' COMMENT '正文格式：text | markdown'"
  );
  await addColumn(
    queryInterface,
    'notice_templates',
    'variable_defs',
    "TEXT NULL COMMENT '变量定义数组（JSON 文本）：key/label/description/defaultValue/required/example'"
  );

  if (!(await tableExists(queryInterface, 'notice_send_batches'))) {
    await queryInterface.createTable('notice_send_batches', {
      id: { type: Sequelize.BIGINT, primaryKey: true, autoIncrement: true, comment: '批次主键' },
      event_code: { type: Sequelize.STRING(64), allowNull: false, comment: '事件 code' },
      status: {
        type: Sequelize.STRING(16),
        allowNull: false,
        defaultValue: 'draft',
        comment: 'draft | scheduled | processing | sent | cancelled | recalled'
      },
      source: {
        type: Sequelize.STRING(16),
        allowNull: false,
        defaultValue: 'draft',
        comment: 'direct | draft | schedule'
      },
      scheduled_at: { type: Sequelize.DATE, allowNull: true, comment: '定时发送时刻；仅 scheduled 有意义' },
      created_by: { type: Sequelize.INTEGER, allowNull: true, comment: '创建人用户主键；服务间直发为空' },
      config: { type: Sequelize.TEXT, allowNull: true, comment: '发送配置快照（JSON 文本）' },
      total: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0, comment: '投递总数' },
      sent: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0, comment: '成功数' },
      failed: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0, comment: '失败数' },
      skipped: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0, comment: '免打扰跳过数' },
      started_at: { type: Sequelize.DATE, allowNull: true, comment: '实际开始投递时间' },
      finished_at: { type: Sequelize.DATE, allowNull: true, comment: '投递完成时间' },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      updated_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP')
      }
    });
  }

  await addIndex(queryInterface, 'notice_messages', ['batch_id'], 'idx_notice_messages_batch');
  await addIndex(queryInterface, 'notice_messages', ['deleted_at'], 'idx_notice_messages_deleted');
  await addIndex(queryInterface, 'notice_delivery_logs', ['batch_id'], 'idx_notice_delivery_logs_batch');
  await addIndex(queryInterface, 'notice_send_batches', ['status', 'scheduled_at'], 'idx_notice_send_batches_due');
  await addIndex(queryInterface, 'notice_send_batches', ['created_at'], 'idx_notice_send_batches_created');
}

/**
 * 回滚：删新建的表与索引、列
 *
 * @param {object} ctx Umzug 上下文
 * @param {object} ctx.queryInterface Sequelize 查询接口
 * @returns {Promise<void>}
 */
export async function down({ queryInterface }) {
  for (const [table, name] of [
    ['notice_messages', 'idx_notice_messages_batch'],
    ['notice_messages', 'idx_notice_messages_deleted'],
    ['notice_delivery_logs', 'idx_notice_delivery_logs_batch'],
    ['notice_send_batches', 'idx_notice_send_batches_due'],
    ['notice_send_batches', 'idx_notice_send_batches_created']
  ]) {
    if (await indexExists(queryInterface, table, name)) {
      await queryInterface.removeIndex(table, name).catch(() => {});
    }
  }
  if (await tableExists(queryInterface, 'notice_send_batches')) {
    await queryInterface.dropTable('notice_send_batches').catch(() => {});
  }
  for (const [table, column] of [
    ['notice_messages', 'batch_id'],
    ['notice_messages', 'deleted_at'],
    ['notice_messages', 'popup_snoozed_until'],
    ['notice_delivery_logs', 'batch_id'],
    ['notice_templates', 'format'],
    ['notice_templates', 'variable_defs']
  ]) {
    if (await columnExists(queryInterface, table, column)) {
      await queryInterface.sequelize.query(`ALTER TABLE \`${table}\` DROP COLUMN \`${column}\``).catch(() => {});
    }
  }
}

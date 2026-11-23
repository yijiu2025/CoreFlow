/**
 * 通知中心：人群包 / 发送审批 / 频率上限
 *
 * 1. notice_audiences —— 保存收件人筛选条件（可复用的人群包）；
 * 2. notice_send_approvals —— 批次审批记录（全员 / 强弹等敏感发送必须先审后发）；
 * 3. notice_rate_rules —— 事件维度的每人每日投递上限，超限记 skipped。
 *
 * 幂等：表按 SHOW TABLES 判存在，索引按 information_schema.STATISTICS 判存在。
 *
 * @author yijiu2025
 * @since 2026-11-23
 */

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
  if (!(await tableExists(queryInterface, 'notice_audiences'))) {
    await queryInterface.createTable('notice_audiences', {
      id: { type: Sequelize.BIGINT, primaryKey: true, autoIncrement: true, comment: '主键' },
      name: { type: Sequelize.STRING(64), allowNull: false, comment: '人群包名称' },
      description: { type: Sequelize.TEXT, allowNull: true, comment: '用途说明' },
      // 筛选条件快照：keyword / deptId / roleId / userIds / allUsers 的 JSON
      filter_json: { type: Sequelize.TEXT, allowNull: true, comment: '收件人筛选条件 JSON' },
      created_by: { type: Sequelize.INTEGER, allowNull: true, comment: '创建人' },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      updated_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP')
      }
    });
  }
  if (!(await indexExists(queryInterface, 'notice_audiences', 'uk_notice_audiences_name'))) {
    await queryInterface.addIndex('notice_audiences', ['name'], {
      name: 'uk_notice_audiences_name',
      unique: true
    });
  }

  if (!(await tableExists(queryInterface, 'notice_send_approvals'))) {
    await queryInterface.createTable('notice_send_approvals', {
      id: { type: Sequelize.BIGINT, primaryKey: true, autoIncrement: true, comment: '主键' },
      batch_id: { type: Sequelize.BIGINT, allowNull: false, comment: '关联批次 id' },
      status: { type: Sequelize.STRING(16), allowNull: false, defaultValue: 'pending', comment: 'pending/approved/rejected' },
      reason: { type: Sequelize.STRING(200), allowNull: true, comment: '需要审批的原因（全员/强弹）' },
      review_note: { type: Sequelize.TEXT, allowNull: true, comment: '审批意见' },
      requested_by: { type: Sequelize.INTEGER, allowNull: true, comment: '申请人' },
      reviewed_by: { type: Sequelize.INTEGER, allowNull: true, comment: '审批人' },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      updated_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP')
      }
    });
  }
  if (!(await indexExists(queryInterface, 'notice_send_approvals', 'uk_notice_send_approvals_batch'))) {
    await queryInterface.addIndex('notice_send_approvals', ['batch_id'], {
      name: 'uk_notice_send_approvals_batch',
      unique: true
    });
  }

  if (!(await tableExists(queryInterface, 'notice_rate_rules'))) {
    await queryInterface.createTable('notice_rate_rules', {
      id: { type: Sequelize.BIGINT, primaryKey: true, autoIncrement: true, comment: '主键' },
      event_code: { type: Sequelize.STRING(64), allowNull: false, comment: '事件码' },
      max_per_day: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0, comment: '每人每日上限；0=不限' },
      enabled: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true, comment: '是否启用' },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      updated_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP')
      }
    });
  }
  if (!(await indexExists(queryInterface, 'notice_rate_rules', 'uk_notice_rate_rules_event'))) {
    await queryInterface.addIndex('notice_rate_rules', ['event_code'], {
      name: 'uk_notice_rate_rules_event',
      unique: true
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
  for (const [table, index] of [
    ['notice_audiences', 'uk_notice_audiences_name'],
    ['notice_send_approvals', 'uk_notice_send_approvals_batch'],
    ['notice_rate_rules', 'uk_notice_rate_rules_event']
  ]) {
    if (await indexExists(queryInterface, table, index)) {
      await queryInterface.removeIndex(table, index).catch(() => {});
    }
    if (await tableExists(queryInterface, table)) {
      await queryInterface.dropTable(table).catch(() => {});
    }
  }
}

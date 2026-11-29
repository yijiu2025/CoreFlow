/**
 * 通知中心：定时发送计划（计划 + 实例分离）
 *
 * 一条 schedule = 一个循环规则；每次触发生成一条 notice_send_batches 实例，
 * 走现有审批 / 投递 / 回执 / 日志链路。批次表只加 schedule_id 用于下钻，
 * 不改变原有「一行 = 一次发送意图」的语义。
 *
 * 幂等：表 / 列 / 索引均先查 information_schema 再建。
 *
 * @author yijiu2025
 * @since 2026-11-29
 */

/** 表是否存在 */
async function tableExists(queryInterface, table) {
  const [rows] = await queryInterface.sequelize.query('SHOW TABLES LIKE :table', { replacements: { table } });
  return rows.length > 0;
}

/** 列是否存在 */
async function columnExists(queryInterface, table, column) {
  const [rows] = await queryInterface.sequelize.query(
    'SELECT COLUMN_NAME AS name FROM information_schema.COLUMNS ' +
      'WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = :table AND COLUMN_NAME = :column',
    { replacements: { table, column } }
  );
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

export async function up({ queryInterface, Sequelize }) {
  if (!(await tableExists(queryInterface, 'notice_send_schedules'))) {
    await queryInterface.createTable('notice_send_schedules', {
      id: { type: Sequelize.BIGINT, primaryKey: true, autoIncrement: true, comment: '计划主键' },
      name: { type: Sequelize.STRING(64), allowNull: false, comment: '任务名称' },
      event_code: { type: Sequelize.STRING(64), allowNull: false, comment: '事件 code（config 快照，便于筛选）' },
      // active 启用 | paused 暂停 | ended 已结束 | pending_approval 待首次审批
      status: { type: Sequelize.STRING(16), allowNull: false, defaultValue: 'active', comment: '计划状态' },
      // once | daily | weekly | interval
      repeat_type: { type: Sequelize.STRING(16), allowNull: false, defaultValue: 'once', comment: '重复类型' },
      // JSON：{times:['09:00'], weekdays:[1,3], everyMinutes:60, timezoneOffset:480}
      repeat_rule: { type: Sequelize.TEXT, allowNull: true, comment: '重复规则 JSON' },
      next_run_at: { type: Sequelize.DATE, allowNull: true, comment: '下次执行时间' },
      last_run_at: { type: Sequelize.DATE, allowNull: true, comment: '最近一次执行时间' },
      run_count: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0, comment: '已执行次数' },
      max_runs: { type: Sequelize.INTEGER, allowNull: true, comment: '最多执行次数；空=不限' },
      end_at: { type: Sequelize.DATE, allowNull: true, comment: '结束时间；空=不限' },
      // none 不需要 | pending 待审批 | approved 已通过（后续实例免审）| rejected 已驳回
      approval_status: { type: Sequelize.STRING(16), allowNull: false, defaultValue: 'none', comment: '首次审批状态' },
      approved_by: { type: Sequelize.INTEGER, allowNull: true, comment: '审批人' },
      approved_at: { type: Sequelize.DATE, allowNull: true, comment: '审批时间' },
      approval_note: { type: Sequelize.TEXT, allowNull: true, comment: '审批意见' },
      config: { type: Sequelize.TEXT, allowNull: false, comment: '发送配置快照 JSON（每次触发复用）' },
      created_by: { type: Sequelize.INTEGER, allowNull: true, comment: '创建人' },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      updated_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP')
      }
    });
  }
  if (!(await indexExists(queryInterface, 'notice_send_schedules', 'idx_notice_send_schedules_due'))) {
    await queryInterface.addIndex('notice_send_schedules', ['status', 'next_run_at'], {
      name: 'idx_notice_send_schedules_due'
    });
  }
  if (!(await indexExists(queryInterface, 'notice_send_schedules', 'idx_notice_send_schedules_created'))) {
    await queryInterface.addIndex('notice_send_schedules', ['created_at'], {
      name: 'idx_notice_send_schedules_created'
    });
  }

  // 批次反查计划：只加可空列，老数据天然为 NULL，语义不变
  if (!(await columnExists(queryInterface, 'notice_send_batches', 'schedule_id'))) {
    await queryInterface.addColumn('notice_send_batches', 'schedule_id', {
      type: Sequelize.BIGINT,
      allowNull: true,
      after: 'source',
      comment: '来源定时计划 id；直接/草稿发送为空'
    });
  }
  if (!(await indexExists(queryInterface, 'notice_send_batches', 'idx_notice_send_batches_schedule'))) {
    await queryInterface.addIndex('notice_send_batches', ['schedule_id'], {
      name: 'idx_notice_send_batches_schedule'
    });
  }
}

export async function down({ queryInterface }) {
  if (await indexExists(queryInterface, 'notice_send_batches', 'idx_notice_send_batches_schedule')) {
    await queryInterface.removeIndex('notice_send_batches', 'idx_notice_send_batches_schedule').catch(() => {});
  }
  if (await columnExists(queryInterface, 'notice_send_batches', 'schedule_id')) {
    await queryInterface.removeColumn('notice_send_batches', 'schedule_id').catch(() => {});
  }
  if (await tableExists(queryInterface, 'notice_send_schedules')) {
    await queryInterface.dropTable('notice_send_schedules').catch(() => {});
  }
}

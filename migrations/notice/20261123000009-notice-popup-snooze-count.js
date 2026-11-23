/**
 * 通知中心：强弹稍后提醒次数
 *
 * popup_snooze_count 记录一条强弹被"稍后再说"的次数。达到上限后不再允许延后，
 * 避免用户无限期推迟必达通知。幂等：列按 information_schema 判存在。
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

export async function up({ queryInterface, Sequelize }) {
  if (!(await columnExists(queryInterface, 'notice_messages', 'popup_snooze_count'))) {
    await queryInterface.addColumn('notice_messages', 'popup_snooze_count', {
      type: Sequelize.INTEGER,
      allowNull: false,
      defaultValue: 0,
      comment: '强弹稍后提醒次数，达到上限后必须确认'
    });
  }
}

export async function down({ queryInterface }) {
  if (await columnExists(queryInterface, 'notice_messages', 'popup_snooze_count')) {
    await queryInterface.removeColumn('notice_messages', 'popup_snooze_count').catch(() => {});
  }
}

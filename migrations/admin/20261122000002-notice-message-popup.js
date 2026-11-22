/**
 * 站内消息支持「强制弹窗」
 *
 * notice_messages 加两列：
 *   · force_popup        —— 管理员发送时勾选的强弹标记（仅白名单事件可置 1，
 *                           白名单见 app/notice/constants.js 的 FORCE_POPUP_EVENT_CODES）
 *   · popup_confirmed_at —— 用户点「我知道了」的时间；null = 还没确认过，
 *                           前端轮询到未确认的强弹就弹全屏遮罩
 *
 * 幂等：先查 information_schema，列已存在（重复执行/面板环境）直接跳过。
 * down 反向删列，供回滚用。
 *
 * @author yijiu2025
 * @since 2026-11-22
 */
async function columnExists(queryInterface, table, column) {
  const rows = await queryInterface.sequelize.query(
    `SELECT COUNT(*) AS c FROM information_schema.columns
      WHERE table_schema = DATABASE() AND table_name = :table AND column_name = :column`,
    { replacements: { table, column }, type: queryInterface.sequelize.QueryTypes.SELECT }
  );
  return Number(rows[0].c) > 0;
}

export async function up({ queryInterface }) {
  if (!(await columnExists(queryInterface, 'notice_messages', 'force_popup'))) {
    await queryInterface.sequelize.query(
      "ALTER TABLE `notice_messages` ADD COLUMN `force_popup` TINYINT(1) NOT NULL DEFAULT 0 " +
        "COMMENT '强制弹窗：1 = 需要用户点确认才能继续操作'"
    );
  }
  if (!(await columnExists(queryInterface, 'notice_messages', 'popup_confirmed_at'))) {
    await queryInterface.sequelize.query(
      "ALTER TABLE `notice_messages` ADD COLUMN `popup_confirmed_at` DATETIME NULL " +
        "COMMENT '强制弹窗确认时间；null = 未确认，前端轮询到就弹'"
    );
  }
}

export async function down({ queryInterface }) {
  if (await columnExists(queryInterface, 'notice_messages', 'popup_confirmed_at')) {
    await queryInterface.sequelize.query('ALTER TABLE `notice_messages` DROP COLUMN `popup_confirmed_at`');
  }
  if (await columnExists(queryInterface, 'notice_messages', 'force_popup')) {
    await queryInterface.sequelize.query('ALTER TABLE `notice_messages` DROP COLUMN `force_popup`');
  }
}

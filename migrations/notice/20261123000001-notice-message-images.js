/**
 * 站内消息支持图片
 *
 * notice_messages 加一列 `images`：JSON 数组文本，存上传后得到的 URL
 * （形如 ["/notice/images/u/1/abc.jpg"]）。落 URL 而非二进制，图片由
 * public 静态服务直出，消息表只存引用。
 *
 * 为什么是 TEXT 而不是 JSON 列：本机其它 JSON 列（notice_templates.variables）
 * 在 ORM 读出时是字符串，统一按文本存 + 读出层解析，行为可预期。
 *
 * 幂等：先查 information_schema，列已存在直接跳过。
 *
 * @author yijiu2025
 * @since 2026-11-23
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
  if (!(await columnExists(queryInterface, 'notice_messages', 'images'))) {
    await queryInterface.sequelize.query(
      'ALTER TABLE `notice_messages` ADD COLUMN `images` TEXT NULL ' +
        "COMMENT '图片 URL 数组（JSON 文本），来自通知图片上传'"
    );
  }
}

export async function down({ queryInterface }) {
  if (await columnExists(queryInterface, 'notice_messages', 'images')) {
    await queryInterface.sequelize.query('ALTER TABLE `notice_messages` DROP COLUMN `images`');
  }
}

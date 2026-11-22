/**
 * 应用标识合并（console → admin）收尾：个人资料表与头像 URL 跟着改名
 *
 * 2026-11-21 应用标识已合并为 `admin`（见 `app/admin/config.js`），模型命名空间
 * 目录 `src/models/console/` 也已并入 `src/models/admin/`。本迁移把最后的两个
 * 物理痕迹清掉：
 *
 *   1. 表 `console_user_profile` → `admin_user_profile`（模型 tableName 同步）；
 *   2. 头像存储桶 `public/console/` → `public/admin/`，库里已存的
 *      `/console/u/<id>/...` URL 一次性替换成 `/admin/u/<id>/...`。
 *
 * 幂等：RENAME 前先查 information_schema，表不存在（新环境从 up 全新建表）或
 * 已改名时直接跳过；URL 替换按前缀 LIKE 限定，重复执行无副作用。
 *
 * down 反向执行（改名回去 + URL 换回），供回滚用。
 *
 * @author yijiu2025
 * @since 2026-11-22
 */
async function tableExists(queryInterface, table) {
  const rows = await queryInterface.sequelize.query(
    `SELECT COUNT(*) AS c FROM information_schema.tables
      WHERE table_schema = DATABASE() AND table_name = :table`,
    { replacements: { table }, type: queryInterface.sequelize.QueryTypes.SELECT }
  );
  return Number(rows[0].c) > 0;
}

export async function up({ queryInterface }) {
  if (await tableExists(queryInterface, 'console_user_profile')) {
    await queryInterface.sequelize.query('RENAME TABLE `console_user_profile` TO `admin_user_profile`');
  }
  if (await tableExists(queryInterface, 'admin_user_profile')) {
    await queryInterface.sequelize.query(
      "UPDATE `admin_user_profile` SET avatar = REPLACE(avatar, '/console/u/', '/admin/u/') WHERE avatar LIKE '/console/u/%'"
    );
  }
}

export async function down({ queryInterface }) {
  if (await tableExists(queryInterface, 'admin_user_profile')) {
    await queryInterface.sequelize.query(
      "UPDATE `admin_user_profile` SET avatar = REPLACE(avatar, '/admin/u/', '/console/u/') WHERE avatar LIKE '/admin/u/%'"
    );
    await queryInterface.sequelize.query('RENAME TABLE `admin_user_profile` TO `console_user_profile`');
  }
}

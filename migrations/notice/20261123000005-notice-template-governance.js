/**
 * 通知中心：模板版本历史 / 审批发布 / 多语言
 *
 * 1. notice_templates 增列 status / language / version / published_at / submitted_at /
 *    reviewed_by / review_note，并把存量模板统一置为 published（升级不能让现有模板失效）；
 * 2. 唯一键从 code 改为 (code, channel, language)：同一事件同一渠道可以有多语言模板；
 * 3. 新建 notice_template_versions：每次保存留快照，支持回滚与审计。
 *
 * 幂等：列/索引按 information_schema 判存在，表按 SHOW TABLES 判存在。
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
  const table = 'notice_templates';

  /*
   * 用原生 DDL 而不是 queryInterface.addColumn：后者在本项目的 Sequelize 版本里
   * 传带 name 的定义对象时会静默跳过列（迁移日志显示成功，列却不存在，下一条 UPDATE 才炸）。
   */
  const columns = [
    ["`status`", "VARCHAR(16) NOT NULL DEFAULT 'draft'", 'status'],
    ['`language`', "VARCHAR(16) NOT NULL DEFAULT 'zh-CN'", 'language'],
    ['`version`', 'INT NOT NULL DEFAULT 1', 'version'],
    ['`published_at`', 'DATETIME NULL', 'published_at'],
    ['`submitted_at`', 'DATETIME NULL', 'submitted_at'],
    ['`reviewed_by`', 'INT NULL', 'reviewed_by'],
    ['`review_note`', 'TEXT NULL', 'review_note']
  ];
  for (const [quotedName, definition, plainName] of columns) {
    // 🔴 QueryTypes.SELECT 返回的已经是行数组，不能再 `const [rows]` 解一层：
    //    那样 rows 变成第一行对象，rows[0]?.c 恒 undefined，列检查永远判"不存在"。
    const rows = await queryInterface.sequelize.query(
      `SELECT COUNT(*) AS c FROM information_schema.columns
        WHERE table_schema = DATABASE() AND table_name = :table AND column_name = :column`,
      { replacements: { table, column: plainName }, type: queryInterface.sequelize.QueryTypes.SELECT }
    );
    if (Number(rows[0]?.c) === 0) {
      await queryInterface.sequelize.query(`ALTER TABLE ${table} ADD COLUMN ${quotedName} ${definition}`);
    }
  }

  // 存量模板已经是线上在用的内容，直接视为已发布，避免升级后所有自动投递回落兜底正文
  await queryInterface.sequelize.query(
    "UPDATE notice_templates SET status = 'published', published_at = COALESCE(published_at, updated_at) WHERE status = 'draft'"
  );

  if (await indexExists(queryInterface, table, 'uk_notice_templates_code')) {
    await queryInterface.removeIndex(table, 'uk_notice_templates_code').catch(() => {});
  }
  if (!(await indexExists(queryInterface, table, 'uk_notice_templates_code_channel_lang'))) {
    await queryInterface.addIndex(table, ['code', 'channel', 'language'], {
      name: 'uk_notice_templates_code_channel_lang',
      unique: true
    });
  }

  if (!(await tableExists(queryInterface, 'notice_template_versions'))) {
    await queryInterface.createTable('notice_template_versions', {
      id: { type: Sequelize.BIGINT, primaryKey: true, autoIncrement: true, comment: '主键' },
      template_id: { type: Sequelize.BIGINT, allowNull: false, comment: '模板 id' },
      version: { type: Sequelize.INTEGER, allowNull: false, comment: '模板当时的版本号' },
      code: { type: Sequelize.STRING(64), allowNull: false, comment: '模板编码快照' },
      name: { type: Sequelize.STRING(64), allowNull: false, comment: '模板名称快照' },
      channel: { type: Sequelize.STRING(32), allowNull: false, comment: '渠道快照' },
      language: { type: Sequelize.STRING(16), allowNull: true, comment: '语言快照' },
      subject: { type: Sequelize.STRING(200), allowNull: true, comment: '标题快照' },
      body: { type: Sequelize.TEXT, allowNull: false, comment: '正文快照' },
      format: { type: Sequelize.STRING(8), allowNull: true, comment: '正文格式快照' },
      variable_defs: { type: Sequelize.TEXT, allowNull: true, comment: '变量定义 JSON 快照' },
      status: { type: Sequelize.STRING(16), allowNull: true, comment: '保存时状态快照' },
      created_by: { type: Sequelize.INTEGER, allowNull: true, comment: '操作人用户 id' },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      updated_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP')
      }
    });
  }

  if (!(await indexExists(queryInterface, 'notice_template_versions', 'uk_notice_template_versions_tpl_ver'))) {
    await queryInterface.addIndex('notice_template_versions', ['template_id', 'version'], {
      name: 'uk_notice_template_versions_tpl_ver',
      unique: true
    });
  }
}

/**
 * 回滚：尽力恢复结构（重复执行安全）
 *
 * @param {object} ctx Umzug 上下文
 * @param {object} ctx.queryInterface Sequelize 查询接口
 * @returns {Promise<void>}
 */
export async function down({ queryInterface }) {
  if (await indexExists(queryInterface, 'notice_template_versions', 'uk_notice_template_versions_tpl_ver')) {
    await queryInterface.removeIndex('notice_template_versions', 'uk_notice_template_versions_tpl_ver').catch(() => {});
  }
  if (await tableExists(queryInterface, 'notice_template_versions')) {
    await queryInterface.dropTable('notice_template_versions').catch(() => {});
  }
  if (await indexExists(queryInterface, 'notice_templates', 'uk_notice_templates_code_channel_lang')) {
    await queryInterface.removeIndex('notice_templates', 'uk_notice_templates_code_channel_lang').catch(() => {});
  }
  if (!(await indexExists(queryInterface, 'notice_templates', 'uk_notice_templates_code'))) {
    await queryInterface.addIndex('notice_templates', ['code'], {
      name: 'uk_notice_templates_code',
      unique: true
    }).catch(() => {});
  }
}

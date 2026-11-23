/**
 * 通知中心：模板渠道从单值改为数组
 *
 * 1. 存量 channel 单值（如 `email`）转成 JSON 数组字符串 `["email"]`；
 * 2. 唯一键从 (code, channel, language) 改为 (code, language)：
 *    一行模板可绑多个渠道，同一(code,语言)只保留一封；
 * 3. 审批/版本/回滚仍按单行 id 操作，逻辑不变 —— 渠道只是行上的一个数组属性。
 *
 * channel 列仍用 VARCHAR(255) 存 JSON 字符串（与 variableDefs 同款做法），
 * 由模型的 getter/setter 归一为 string[]，避免改列类型带来的兼容风险。
 *
 * 幂等：按 information_schema 判列/索引，数据转换按值是否是合法 JSON 数组判断。
 *
 * @author yijiu2025
 * @since 2026-11-24
 */

async function indexExists(queryInterface, table, name) {
  const [rows] = await queryInterface.sequelize.query(
    'SELECT DISTINCT INDEX_NAME AS name FROM information_schema.STATISTICS ' +
      'WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = :table',
    { replacements: { table } }
  );
  return rows.some(row => (row.name || row.INDEX_NAME) === name);
}

export async function up({ queryInterface }) {
  const table = 'notice_templates';

  // 列加宽：STRING(32) 装不下 JSON 数组字符串（多渠道拼接可能超 32），扩到 VARCHAR(255)
  await queryInterface.sequelize.query(
    'ALTER TABLE notice_templates MODIFY COLUMN channel VARCHAR(255) NOT NULL'
  ).catch(() => {});

  // 存量单值转 JSON 数组：不以 [ 开头的都包成 ["..."]；已是数组的保持原样
  await queryInterface.sequelize.query(`
    UPDATE notice_templates
      SET channel = CONCAT('["', REPLACE(channel, '"', '\\"'), '"]')
      WHERE channel IS NOT NULL AND channel <> '' AND LEFT(channel, 1) <> '['
  `);

  // 🔴 合并重复 (code, language) 行：旧唯一键是 (code, channel, language)，
  //    同一 code+语言可能因不同渠道存在多行。改成 (code, language) 唯一前必须合并，
  //    否则 addIndex 会因重复键失败。策略：保留 id 最大的行，渠道取并集，删掉其余行
  //    （notice_templates 无外键引用，删除安全；版本表按 templateId 冗余存快照，不受影响）。
  const [dupeGroups] = await queryInterface.sequelize.query(`
    SELECT code, language, COUNT(*) AS cnt
      FROM notice_templates
     GROUP BY code, language
    HAVING COUNT(*) > 1
  `);
  for (const group of dupeGroups) {
    const [rows] = await queryInterface.sequelize.query(`
      SELECT id, channel FROM notice_templates
       WHERE code <=> :code AND language <=> :language
       ORDER BY id ASC
    `, { replacements: { code: group.code, language: group.language } });
    const channels = new Set();
    for (const row of rows) {
      let parsed;
      try { parsed = JSON.parse(row.channel); } catch { parsed = [row.channel]; }
      if (!Array.isArray(parsed)) parsed = [parsed];
      parsed.filter(Boolean).forEach(item => channels.add(String(item)));
    }
    const keeper = rows[rows.length - 1]; // 保留最新的一行（内容最可能是最新编辑的）
    const dropIds = rows.slice(0, -1).map(row => row.id);
    await queryInterface.sequelize.query(
      'UPDATE notice_templates SET channel = :ch WHERE id = :id',
      { replacements: { ch: JSON.stringify([...channels]), id: keeper.id } }
    );
    if (dropIds.length) {
      await queryInterface.sequelize.query(
        `DELETE FROM notice_templates WHERE id IN (${dropIds.map(() => '?').join(',')})`,
        { replacements: dropIds }
      );
    }
  }

  // 重建唯一键：(code, channel, language) → (code, language)
  if (await indexExists(queryInterface, table, 'uk_notice_templates_code_channel_lang')) {
    await queryInterface.removeIndex(table, 'uk_notice_templates_code_channel_lang').catch(() => {});
  }
  if (!(await indexExists(queryInterface, table, 'uk_notice_templates_code_lang'))) {
    await queryInterface.addIndex(table, ['code', 'language'], {
      name: 'uk_notice_templates_code_lang',
      unique: true
    });
  }
}

export async function down({ queryInterface }) {
  // 尽力回退：把 JSON 数组还原成第一个渠道值
  await queryInterface.sequelize.query(`
    UPDATE notice_templates
      SET channel = TRIM(BOTH '"' FROM SUBSTRING_INDEX(SUBSTRING(channel, 2), ',', 1))
      WHERE channel LIKE '[%'
  `);
  await queryInterface.sequelize.query(
    'ALTER TABLE notice_templates MODIFY COLUMN channel VARCHAR(32) NOT NULL'
  ).catch(() => {});
  if (await indexExists(queryInterface, 'notice_templates', 'uk_notice_templates_code_lang')) {
    await queryInterface.removeIndex('notice_templates', 'uk_notice_templates_code_lang').catch(() => {});
  }
  if (!(await indexExists(queryInterface, 'notice_templates', 'uk_notice_templates_code_channel_lang'))) {
    await queryInterface.addIndex('notice_templates', ['code', 'channel', 'language'], {
      name: 'uk_notice_templates_code_channel_lang',
      unique: true
    });
  }
}

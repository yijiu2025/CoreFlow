/**
 * 通知中心：事件订阅表升级为「事件路由表」，模板退化为纯内容
 *
 * 旧结构：
 *   notice_templates(code, channel, ...)   —— 模板既要写内容，又靠 code/channel 被事件反查
 *   notice_event_subscriptions(event_code, channel, enabled) —— 只控制渠道开关
 *
 * 新结构：
 *   notice_event_subscriptions(event_code, channel, language, template_id,
 *                              enabled, auto_execute, priority, conditions)
 *       —— 一行就决定「某事件 × 某渠道 × 某语言」用哪封模板、是否自动执行；
 *   notice_templates 删掉 code / channel，只剩 name/language/正文/审批字段（纯内容）。
 *
 * 数据流：业务 emit(eventCode) → 投递层按订阅行拿到 template_id → 按 id 取模板渲染。
 * 模板与事件/渠道彻底解耦：同一封模板可被任意事件引用，改模板正文不用动事件配置。
 *
 * 迁移顺序（🔴 回填必须在删列之前）：
 *   1. 订阅表加列 + 改唯一键；
 *   2. 用存量模板的 code/channel 回填订阅行（ON DUPLICATE KEY 保留已有 enabled）；
 *   3. 删模板表 code/channel 及索引；
 *   4. 删版本快照 code/channel。
 *
 * 幂等：按 information_schema 判列/索引；回填按 (event_code, channel, language) upsert。
 *
 * @author yijiu2025
 * @since 2026-11-24
 */

async function columnExists(queryInterface, table, column) {
  const [rows] = await queryInterface.sequelize.query(
    'SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = :table AND COLUMN_NAME = :column',
    { replacements: { table, column } }
  );
  return rows.length > 0;
}

async function indexExists(queryInterface, table, name) {
  const [rows] = await queryInterface.sequelize.query(
    'SELECT DISTINCT INDEX_NAME AS name FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = :table',
    { replacements: { table } }
  );
  return rows.some(row => (row.name || row.INDEX_NAME) === name);
}

const SUB_TABLE = 'notice_event_subscriptions';
const TPL_TABLE = 'notice_templates';
const VER_TABLE = 'notice_template_versions';

export async function up({ queryInterface }) {
  /* ── 1. 订阅表加列 ───────────────────────────────────────── */
  if (!(await columnExists(queryInterface, SUB_TABLE, 'template_id'))) {
    await queryInterface.sequelize.query(
      `ALTER TABLE ${SUB_TABLE} ADD COLUMN template_id BIGINT NULL COMMENT '引用的模板 id（纯内容模板）' AFTER channel`
    );
  }
  if (!(await columnExists(queryInterface, SUB_TABLE, 'language'))) {
    await queryInterface.sequelize.query(
      `ALTER TABLE ${SUB_TABLE} ADD COLUMN language VARCHAR(16) NOT NULL DEFAULT 'zh-CN' COMMENT '路由语言' AFTER template_id`
    );
  }
  if (!(await columnExists(queryInterface, SUB_TABLE, 'auto_execute'))) {
    await queryInterface.sequelize.query(
      `ALTER TABLE ${SUB_TABLE} ADD COLUMN auto_execute TINYINT(1) NOT NULL DEFAULT 1 COMMENT '事件触发时是否自动按本行投递' AFTER enabled`
    );
  }
  if (!(await columnExists(queryInterface, SUB_TABLE, 'priority'))) {
    await queryInterface.sequelize.query(
      `ALTER TABLE ${SUB_TABLE} ADD COLUMN priority INT NOT NULL DEFAULT 0 COMMENT '路由优先级' AFTER auto_execute`
    );
  }
  if (!(await columnExists(queryInterface, SUB_TABLE, 'conditions'))) {
    await queryInterface.sequelize.query(
      `ALTER TABLE ${SUB_TABLE} ADD COLUMN conditions TEXT NULL COMMENT '触发条件（JSON，预留）' AFTER priority`
    );
  }

  // 唯一键：(event_code, channel) → (event_code, channel, language)
  if (await indexExists(queryInterface, SUB_TABLE, 'uk_notice_event_subscriptions_event_channel')) {
    await queryInterface.removeIndex(SUB_TABLE, 'uk_notice_event_subscriptions_event_channel').catch(() => {});
  }
  if (!(await indexExists(queryInterface, SUB_TABLE, 'uk_notice_event_subscriptions_event_channel_lang'))) {
    await queryInterface.addIndex(SUB_TABLE, ['event_code', 'channel', 'language'], {
      name: 'uk_notice_event_subscriptions_event_channel_lang',
      unique: true
    });
  }

  /* ── 2. 回填：存量模板 → 订阅路由行 ──────────────────────── */
  // 只有模板表还保留 code/channel 时才能回填（首次运行成立；重复运行跳过）
  if ((await columnExists(queryInterface, TPL_TABLE, 'code')) && (await columnExists(queryInterface, TPL_TABLE, 'channel'))) {
    const [templates] = await queryInterface.sequelize.query(
      `SELECT id, code, channel, language, enabled, status FROM ${TPL_TABLE} ORDER BY id ASC`
    );
    for (const tpl of templates) {
      const rawCode = String(tpl.code || '').trim();
      if (!rawCode) continue;
      let channels;
      try {
        channels = JSON.parse(tpl.channel);
      } catch {
        channels = [tpl.channel];
      }
      if (!Array.isArray(channels)) channels = [channels];
      for (const rawChannel of channels) {
        const channel = String(rawChannel || '').trim();
        if (!channel) continue;
        // 兼容旧 suffixedCode（user.created.email）：既保留原码，也回填去掉渠道后缀的基准码
        const baseCode = rawCode.endsWith(`.${channel}`) ? rawCode.slice(0, -(channel.length + 1)) : rawCode;
        const codes = baseCode === rawCode ? [rawCode] : [rawCode, baseCode];
        for (const eventCode of codes) {
          // ON DUPLICATE KEY 保留已存在的 enabled（渠道开关是订阅表的主语义，不被模板覆盖）
          await queryInterface.sequelize.query(
            `INSERT INTO ${SUB_TABLE} (event_code, channel, language, template_id, enabled, auto_execute, priority, created_at, updated_at)
             VALUES (:ec, :ch, :lang, :tid, :en, 1, 0, NOW(), NOW())
             ON DUPLICATE KEY UPDATE template_id = VALUES(template_id), auto_execute = 1`,
            {
              replacements: {
                ec: eventCode,
                ch: channel,
                lang: String(tpl.language || 'zh-CN'),
                tid: tpl.id,
                en: tpl.enabled === false ? 0 : 1
              }
            }
          );
        }
      }
    }
  }

  /* ── 3. 模板表删列 ───────────────────────────────────────── */
  if (await indexExists(queryInterface, TPL_TABLE, 'uk_notice_templates_code_lang')) {
    await queryInterface.removeIndex(TPL_TABLE, 'uk_notice_templates_code_lang').catch(() => {});
  }
  if (await indexExists(queryInterface, TPL_TABLE, 'idx_notice_templates_channel')) {
    await queryInterface.removeIndex(TPL_TABLE, 'idx_notice_templates_channel').catch(() => {});
  }
  if (await columnExists(queryInterface, TPL_TABLE, 'code')) {
    await queryInterface.sequelize.query(`ALTER TABLE ${TPL_TABLE} DROP COLUMN code`).catch(() => {});
  }
  if (await columnExists(queryInterface, TPL_TABLE, 'channel')) {
    await queryInterface.sequelize.query(`ALTER TABLE ${TPL_TABLE} DROP COLUMN channel`).catch(() => {});
  }

  /* ── 4. 版本快照删列 ─────────────────────────────────────── */
  if (await columnExists(queryInterface, VER_TABLE, 'code')) {
    await queryInterface.sequelize.query(`ALTER TABLE ${VER_TABLE} DROP COLUMN code`).catch(() => {});
  }
  if (await columnExists(queryInterface, VER_TABLE, 'channel')) {
    await queryInterface.sequelize.query(`ALTER TABLE ${VER_TABLE} DROP COLUMN channel`).catch(() => {});
  }
}

export async function down({ queryInterface }) {
  // 结构回退：列/索引恢复；数据（模板与事件的绑定关系）无法从纯内容模板反推，需人工重建。
  if (!(await columnExists(queryInterface, TPL_TABLE, 'code'))) {
    await queryInterface.sequelize
      .query(`ALTER TABLE ${TPL_TABLE} ADD COLUMN code VARCHAR(64) NOT NULL DEFAULT '' COMMENT '模板编码（回退占位）' AFTER id`)
      .catch(() => {});
  }
  if (!(await columnExists(queryInterface, TPL_TABLE, 'channel'))) {
    await queryInterface.sequelize
      .query(`ALTER TABLE ${TPL_TABLE} ADD COLUMN channel VARCHAR(255) NOT NULL DEFAULT 'email' COMMENT '渠道（回退占位）' AFTER code`)
      .catch(() => {});
  }
  if (!(await columnExists(queryInterface, VER_TABLE, 'code'))) {
    await queryInterface.sequelize
      .query(`ALTER TABLE ${VER_TABLE} ADD COLUMN code VARCHAR(64) NOT NULL DEFAULT '' COMMENT '模板编码快照（回退占位）' AFTER version`)
      .catch(() => {});
  }
  if (!(await columnExists(queryInterface, VER_TABLE, 'channel'))) {
    await queryInterface.sequelize
      .query(`ALTER TABLE ${VER_TABLE} ADD COLUMN channel TEXT NULL COMMENT '渠道快照（回退占位）' AFTER code`)
      .catch(() => {});
  }
  if (await indexExists(queryInterface, SUB_TABLE, 'uk_notice_event_subscriptions_event_channel_lang')) {
    await queryInterface.removeIndex(SUB_TABLE, 'uk_notice_event_subscriptions_event_channel_lang').catch(() => {});
  }
  if (!(await indexExists(queryInterface, SUB_TABLE, 'uk_notice_event_subscriptions_event_channel'))) {
    await queryInterface.addIndex(SUB_TABLE, ['event_code', 'channel'], {
      name: 'uk_notice_event_subscriptions_event_channel',
      unique: true
    });
  }
}

/**
 * 通知中心：消息有效期 + 投递来源 + 欢迎邮件路由数据修正
 *
 * 三项改动：
 *   1. notice_messages 加 expires_at（null = 永不过期）。过期消息在各查询入口统一排除，
 *      实现「通知有时限，过期就拉不到」。
 *   2. notice_delivery_logs 加 source（manual / auto / module），让发送记录能按
 *      「手动 / 自动 / 相关模块 / 全部」筛选。manual 为默认值，兼容存量行。
 *   3. 数据修正：把旧模板编码 user.create|email 的路由回填到 user.created|email。
 *      注册欢迎触发用的是 user.created，此前路由行缺失导致欢迎邮件走兜底正文。
 *
 * 幂等：按 information_schema 判列/索引；路由修正用 INSERT ... ON DUPLICATE KEY UPDATE。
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

const MSG_TABLE = 'notice_messages';
const LOG_TABLE = 'notice_delivery_logs';
const SUB_TABLE = 'notice_event_subscriptions';

export async function up({ queryInterface }) {
  /* 1. 消息有效期 */
  if (!(await columnExists(queryInterface, MSG_TABLE, 'expires_at'))) {
    await queryInterface.sequelize.query(
      `ALTER TABLE ${MSG_TABLE} ADD COLUMN expires_at DATETIME NULL COMMENT '消息过期时间；null=永不过期，过期后各查询入口不再返回' AFTER created_at`
    );
  }
  if (!(await indexExists(queryInterface, MSG_TABLE, 'idx_notice_messages_expires'))) {
    await queryInterface.sequelize.query(`CREATE INDEX idx_notice_messages_expires ON ${MSG_TABLE} (expires_at)`);
  }

  /* 2. 投递来源 */
  if (!(await columnExists(queryInterface, LOG_TABLE, 'source'))) {
    await queryInterface.sequelize.query(
      `ALTER TABLE ${LOG_TABLE} ADD COLUMN source VARCHAR(16) NOT NULL DEFAULT 'manual' COMMENT '发送来源：manual=手动 / auto=自动事件 / module=业务模块' AFTER event_code`
    );
  }
  if (!(await indexExists(queryInterface, LOG_TABLE, 'idx_notice_delivery_logs_source'))) {
    await queryInterface.sequelize.query(`CREATE INDEX idx_notice_delivery_logs_source ON ${LOG_TABLE} (source)`);
  }

  /* 3. 存量日志回填：内置自动事件算 auto，管理员手动发的保持 manual。
        注意 notice_event_defs 只存管理员自定义事件，内置事件在代码常量里，所以这里按码回填。 */
  const AUTO_EVENT_CODES = ['user.created', 'user.deactivated', 'security.login_failed', 'system.alert'];
  await queryInterface.sequelize.query(
    `UPDATE ${LOG_TABLE} SET source = 'auto' WHERE source = 'manual' AND event_code IN (:codes)`,
    { replacements: { codes: AUTO_EVENT_CODES } }
  ).catch(() => {});

  /* 4. 欢迎邮件路由数据修正：user.create|email → user.created|email */
  await queryInterface.sequelize.query(
    `INSERT INTO ${SUB_TABLE}
      (event_code, channel, language, template_id, enabled, auto_execute, priority, created_at, updated_at)
     SELECT 'user.created', 'email', 'zh-CN', template_id, 1, 1, priority, NOW(), NOW()
       FROM ${SUB_TABLE}
      WHERE event_code = 'user.create' AND channel = 'email' AND template_id IS NOT NULL
      ORDER BY id DESC LIMIT 1
     ON DUPLICATE KEY UPDATE template_id = VALUES(template_id), enabled = 1, auto_execute = 1`
  ).catch(() => {});
}

export async function down({ queryInterface }) {
  await queryInterface.sequelize
    .query(`DROP INDEX idx_notice_messages_expires ON ${MSG_TABLE}`)
    .catch(() => {});
  await queryInterface.sequelize.query(`ALTER TABLE ${MSG_TABLE} DROP COLUMN expires_at`).catch(() => {});
  await queryInterface.sequelize
    .query(`DROP INDEX idx_notice_delivery_logs_source ON ${LOG_TABLE}`)
    .catch(() => {});
  await queryInterface.sequelize.query(`ALTER TABLE ${LOG_TABLE} DROP COLUMN source`).catch(() => {});
}


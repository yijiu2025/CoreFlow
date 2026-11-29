/**
 * 通知中心：用户个人类事件默认渠道从「仅邮件」放开为「邮件 + 站内」
 *
 * user.created / user.app_authorized / user.deactivated / security.login_failed
 * 是 userConfigurable=false 的必达事件：用户仍不能在个人偏好里关掉，
 * 但管理员现在可以在事件路由表给它们配置任意已接入渠道。
 *
 * 本迁移只改 default_channels（无路由时的兜底），不动 user_configurable /
 * personal_channels_allowed —— 用户侧锁定语义保持不变。
 *
 * 幂等：只更新仍是旧值（email / ["email"] / NULL）的行；已是新值或自定义多渠道的行跳过。
 *
 * @author yijiu2025
 * @since 2026-11-29
 */

const PERSONAL_EVENT_CODES = ['user.created', 'user.app_authorized', 'user.deactivated', 'security.login_failed'];
const OLD_PLAIN = 'email';
const OLD_JSON = JSON.stringify(['email']);
const NEW_JSON = JSON.stringify(['email', 'inapp']);

/**
 * 表是否存在
 *
 * @param {object} queryInterface Sequelize 查询接口
 * @param {string} table 表名
 * @returns {Promise<boolean>}
 */
async function tableExists(queryInterface, table) {
  const [rows] = await queryInterface.sequelize.query('SHOW TABLES LIKE :table', { replacements: { table } });
  return rows.length > 0;
}

/**
 * 填入「邮件 + 站内」默认渠道
 *
 * @param {object} ctx Umzug 上下文
 * @param {object} ctx.queryInterface Sequelize 查询接口
 * @returns {Promise<void>}
 */
export async function up({ queryInterface }) {
  if (!(await tableExists(queryInterface, 'notice_event_defs'))) return;
  await queryInterface.sequelize.query(
    'UPDATE notice_event_defs SET default_channels = :newChannels ' +
      'WHERE code IN (:codes) AND (default_channels IS NULL OR default_channels IN (:oldPlain, :oldJson))',
    {
      replacements: {
        newChannels: NEW_JSON,
        codes: PERSONAL_EVENT_CODES,
        oldPlain: OLD_PLAIN,
        oldJson: OLD_JSON
      }
    }
  );
}

/**
 * 回滚：把存量行收回「仅邮件」
 *
 * @param {object} ctx Umzug 上下文
 * @param {object} ctx.queryInterface Sequelize 查询接口
 * @returns {Promise<void>}
 */
export async function down({ queryInterface }) {
  if (!(await tableExists(queryInterface, 'notice_event_defs'))) return;
  await queryInterface.sequelize.query(
    "UPDATE notice_event_defs SET default_channels = '[\"email\"]' " +
      'WHERE code IN (:codes) AND default_channels = :newChannels',
    { replacements: { codes: PERSONAL_EVENT_CODES, newChannels: NEW_JSON } }
  );
}

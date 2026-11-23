/**
 * 通知中心：事件定义表（管理员可增删改事件类型）
 *
 * 一行 = 一个事件类型。内置事件（constants.js 里的种子）不需要入库；只有管理员
 * 新建、编辑过的事件才有行，编辑内置事件时用同一个 code upsert 覆盖种子。
 *
 * 运行期兼容：event-registry.service 把库里的定义注册进 constants 的同步 Map，
 * 未迁移 / 无 DB 环境下注册表退化为内置种子，投递链路行为与迁移前完全一致。
 *
 * 幂等：表按 SHOW TABLES 判存在，索引按 information_schema.STATISTICS 判存在。
 *
 * @author yijiu2025
 * @since 2026-11-23
 */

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
 * 索引是否存在
 *
 * @param {object} queryInterface Sequelize 查询接口
 * @param {string} table 表名
 * @param {string} name 索引名
 * @returns {Promise<boolean>}
 */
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
  if (!(await tableExists(queryInterface, 'notice_event_defs'))) {
    await queryInterface.createTable('notice_event_defs', {
      id: { type: Sequelize.BIGINT, primaryKey: true, autoIncrement: true, comment: '主键' },
      code: { type: Sequelize.STRING(64), allowNull: false, comment: '事件码，业务代码触发与模板匹配都认它' },
      label: { type: Sequelize.STRING(128), allowNull: false, comment: '事件显示名' },
      description: { type: Sequelize.TEXT, allowNull: true, comment: '事件说明' },
      trigger_type: {
        type: Sequelize.STRING(16),
        allowNull: false,
        defaultValue: 'auto',
        comment: 'auto=业务自动触发；manual=管理员手动发送'
      },
      category: { type: Sequelize.STRING(64), allowNull: false, defaultValue: '其他', comment: '事件分类（分组展示）' },
      tier: { type: Sequelize.STRING(16), allowNull: false, defaultValue: 'normal', comment: '送达等级 normal/critical/popup' },
      default_channels: { type: Sequelize.TEXT, allowNull: true, comment: '默认渠道 JSON 数组' },
      user_configurable: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: true,
        comment: '个人能否在偏好里开关；false=系统必达'
      },
      personal_channels_allowed: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: false,
        comment: '是否允许个人渠道替换默认投递'
      },
      variables: { type: Sequelize.TEXT, allowNull: true, comment: '变量契约 JSON 数组' },
      enabled: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true, comment: '是否出现在事件清单里' },
      sort_order: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0, comment: '同类内排序' },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      updated_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP')
      }
    });
  }

  if (!(await indexExists(queryInterface, 'notice_event_defs', 'uk_notice_event_defs_code'))) {
    await queryInterface.addIndex('notice_event_defs', ['code'], {
      name: 'uk_notice_event_defs_code',
      unique: true
    });
  }
}

/**
 * 回滚：删索引与表（重复执行安全）
 *
 * @param {object} ctx Umzug 上下文
 * @param {object} ctx.queryInterface Sequelize 查询接口
 * @returns {Promise<void>}
 */
export async function down({ queryInterface }) {
  if (await indexExists(queryInterface, 'notice_event_defs', 'uk_notice_event_defs_code')) {
    await queryInterface.removeIndex('notice_event_defs', 'uk_notice_event_defs_code').catch(() => {});
  }
  if (await tableExists(queryInterface, 'notice_event_defs')) {
    await queryInterface.dropTable('notice_event_defs').catch(() => {});
  }
}

/**
 * 频率上限规则模型：每人每天每个事件最多收多少条
 *
 * maxPerDay = 0 表示不限。规则是**投递期**检查，超限那条记 skipped + 日志原因，
 * 不抛异常也不影响同批其他收件人。
 *
 * @author yijiu2025
 * @since 2026-11-23
 */

const defineNoticeRateRule = (sequelize, DataTypes) => {
  const NoticeRateRule = sequelize.define(
    'NoticeRateRule',
    {
      id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true, comment: '主键' },
      eventCode: { type: DataTypes.STRING(64), allowNull: false, field: 'event_code', comment: '事件码' },
      maxPerDay: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0,
        field: 'max_per_day',
        comment: '每人每日上限，0=不限'
      },
      enabled: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true, comment: '是否启用' }
    },
    {
      tableName: 'notice_rate_rules',
      timestamps: true,
      underscored: true,
      indexes: [{ fields: ['eventCode'], unique: true, name: 'uk_notice_rate_rules_event' }]
    }
  );

  return NoticeRateRule;
};

export default defineNoticeRateRule;

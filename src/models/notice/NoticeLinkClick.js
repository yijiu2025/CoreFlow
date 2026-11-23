/**
 * 邮件链接点击记录模型：一次点击一行，供统计与审计
 *
 * @author yijiu2025
 * @since 2026-11-23
 */

const defineNoticeLinkClick = (sequelize, DataTypes) => {
  const NoticeLinkClick = sequelize.define(
    'NoticeLinkClick',
    {
      id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true, comment: '主键' },
      logId: { type: DataTypes.BIGINT, allowNull: true, field: 'log_id', comment: '投递日志 id' },
      userId: { type: DataTypes.INTEGER, allowNull: true, field: 'user_id', comment: '点击用户' },
      eventCode: { type: DataTypes.STRING(64), allowNull: true, field: 'event_code', comment: '事件码' },
      batchId: { type: DataTypes.BIGINT, allowNull: true, field: 'batch_id', comment: '批次 id' },
      url: { type: DataTypes.TEXT, allowNull: false, comment: '目标 URL' },
      clickedAt: { type: DataTypes.DATE, allowNull: false, field: 'clicked_at', comment: '点击时间' }
    },
    {
      tableName: 'notice_link_clicks',
      timestamps: true,
      underscored: true,
      createdAt: 'createdAt',
      updatedAt: false,
      indexes: [{ fields: ['batchId'], name: 'idx_notice_link_clicks_batch' }]
    }
  );

  return NoticeLinkClick;
};

export default defineNoticeLinkClick;

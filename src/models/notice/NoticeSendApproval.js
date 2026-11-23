/**
 * 发送审批记录模型
 *
 * 一行 = 一个批次的审批结论。批次状态由 pending_approval 流转到 draft/scheduled，
 * 本表保留"谁申请、谁批、为什么需要批"的审计链。
 *
 * @author yijiu2025
 * @since 2026-11-23
 */

const defineNoticeSendApproval = (sequelize, DataTypes) => {
  const NoticeSendApproval = sequelize.define(
    'NoticeSendApproval',
    {
      id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true, comment: '主键' },
      batchId: { type: DataTypes.BIGINT, allowNull: false, field: 'batch_id', comment: '批次 id' },
      status: {
        type: DataTypes.STRING(16),
        allowNull: false,
        defaultValue: 'pending',
        comment: 'pending / approved / rejected'
      },
      reason: { type: DataTypes.STRING(200), allowNull: true, comment: '需要审批的原因' },
      reviewNote: { type: DataTypes.TEXT, allowNull: true, field: 'review_note', comment: '审批意见' },
      requestedBy: { type: DataTypes.INTEGER, allowNull: true, field: 'requested_by', comment: '申请人' },
      reviewedBy: { type: DataTypes.INTEGER, allowNull: true, field: 'reviewed_by', comment: '审批人' }
    },
    {
      tableName: 'notice_send_approvals',
      timestamps: true,
      underscored: true,
      indexes: [{ fields: ['batchId'], unique: true, name: 'uk_notice_send_approvals_batch' }]
    }
  );

  return NoticeSendApproval;
};

export default defineNoticeSendApproval;

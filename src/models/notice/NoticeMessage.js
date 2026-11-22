/**
 * 站内消息模型（`notice_messages`）
 *
 * 与「投递日志」的分界：
 *   · `notice_delivery_logs` 记**投递结果**（发给谁、成功没有），是运维视角；
 *   · `notice_messages` 存**正文本身**，是收件人视角 —— 用户就是在这里读到消息。
 *
 * 🔴 `body` 只存**纯文本**，不存模板渲染出来的 HTML：站内信要在页面上直接展示，
 *    存 HTML 就得 `v-html`，等于把"模板由管理员维护"当成 XSS 的免死金牌。
 *    发送时会把 HTML 剥成文本（保留换行），前端用文本插值渲染。
 *
 * @author yijiu2025
 * @since 2026-11-22
 */
const defineNoticeMessage = (sequelize, DataTypes) => {
  const NoticeMessage = sequelize.define(
    'NoticeMessage',
    {
      id: {
        type: DataTypes.BIGINT,
        primaryKey: true,
        autoIncrement: true,
        comment: '主键自增 ID'
      },
      userId: {
        type: DataTypes.INTEGER,
        allowNull: false,
        field: 'user_id',
        comment: '收件人数字主键'
      },
      eventCode: {
        type: DataTypes.STRING(64),
        allowNull: false,
        field: 'event_code',
        comment: '事件 code（用于分组与后续按事件筛选）'
      },
      title: {
        type: DataTypes.STRING(200),
        allowNull: false,
        comment: '标题'
      },
      body: {
        type: DataTypes.TEXT,
        allowNull: true,
        comment: '纯文本正文（HTML 已在写入前剥离）'
      },
      readAt: {
        type: DataTypes.DATE,
        allowNull: true,
        field: 'read_at',
        comment: '已读时间；null = 未读'
      },
      forcePopup: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
        field: 'force_popup',
        comment: '强制弹窗：1 = 需要用户点确认才能继续操作（仅白名单事件可置 1）'
      },
      popupConfirmedAt: {
        type: DataTypes.DATE,
        allowNull: true,
        field: 'popup_confirmed_at',
        comment: '强制弹窗确认时间；null = 未确认，前端轮询到就弹'
      }
    },
    {
      tableName: 'notice_messages',
      timestamps: true,
      underscored: true,
      indexes: [
        // 列表按「我的 + 时间倒序」，未读数按「我的 + read_at IS NULL」
        // ⚠️ 这里写**属性名**（userId / createdAt），不是物理列名：`underscored: true`
        //    只在建表时做映射，索引声明里写 `user_id` 会被当成不存在的属性静默丢掉。
        { fields: ['userId', 'createdAt'], name: 'idx_notice_messages_user_created' },
        { fields: ['userId', 'readAt'], name: 'idx_notice_messages_user_read' }
      ]
    }
  );

  return NoticeMessage;
};

export default defineNoticeMessage;

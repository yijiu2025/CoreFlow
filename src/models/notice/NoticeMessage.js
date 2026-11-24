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
      },
      popupSnoozedUntil: {
        type: DataTypes.DATE,
        allowNull: true,
        field: 'popup_snoozed_until',
        comment: '强弹延后到该时刻；到期前 listPopupMessages 不返回'
      },
      popupSnoozeCount: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0,
        field: 'popup_snooze_count',
        comment: '强弹稍后提醒次数，达到上限后必须确认'
      },
      batchId: {
        type: DataTypes.BIGINT,
        allowNull: true,
        field: 'batch_id',
        comment: '来源发送批次（notice_send_batches.id）'
      },
      deletedAt: {
        type: DataTypes.DATE,
        allowNull: true,
        field: 'deleted_at',
        comment: '软删时间；null = 未删除。不启用 paranoid，避免覆盖既有查询语义'
      },
      expiresAt: {
        type: DataTypes.DATE,
        allowNull: true,
        field: 'expires_at',
        comment: '消息过期时间；null = 永不过期，过期后各查询入口不再返回'
      },
      images: {
        type: DataTypes.TEXT,
        allowNull: true,
        comment: '图片 URL 数组（JSON 文本）；读出归一为字符串数组',
        get() {
          const raw = this.getDataValue('images');
          if (raw == null || raw === '') return [];
          // 容错历史脏数据：可能已是数组，或 JSON 串甚至双编码串
          let value = raw;
          for (let i = 0; i < 3 && typeof value === 'string'; i += 1) {
            try {
              value = JSON.parse(value);
            } catch {
              break;
            }
          }
          return Array.isArray(value) ? value.filter(item => typeof item === 'string' && item) : [];
        },
        set(value) {
          this.setDataValue('images', JSON.stringify(Array.isArray(value) ? value : []));
        }
      },
      conversationId: {
        type: DataTypes.STRING(80),
        allowNull: true,
        field: 'conversation_id',
        comment: '会话 id：同事件同批次共用，消息中心按会话聚合展示'
      },
      savedAt: {
        type: DataTypes.DATE,
        allowNull: true,
        field: 'saved_at',
        comment: '收藏/稍后处理时间；null = 未收藏'
      },
      cardActions: {
        type: DataTypes.TEXT,
        allowNull: true,
        field: 'card_actions',
        comment: '卡片按钮 JSON 数组（label/action/url）',
        get() {
          const raw = this.getDataValue('cardActions');
          if (raw == null || raw === '') return [];
          let value = raw;
          for (let i = 0; i < 3 && typeof value === 'string'; i += 1) {
            try {
              value = JSON.parse(value);
            } catch {
              return [];
            }
          }
          return Array.isArray(value) ? value : [];
        },
        set(value) {
          this.setDataValue('cardActions', JSON.stringify(Array.isArray(value) ? value : []));
        }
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
        { fields: ['userId', 'readAt'], name: 'idx_notice_messages_user_read' },
        { fields: ['batchId'], name: 'idx_notice_messages_batch' },
        { fields: ['userId', 'conversationId'], name: 'idx_notice_messages_conversation' },
        { fields: ['deletedAt'], name: 'idx_notice_messages_deleted' }
      ]
    }
  );

  return NoticeMessage;
};

export default defineNoticeMessage;

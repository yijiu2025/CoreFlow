/**
 * 通知个人渠道绑定模型
 *
 * 一行 = 某用户在一个可绑定渠道（feishu / webhook）上的自己的投递地址。
 * `target` 存密文（framework/security/crypto/symmetric.js 的 AES-256-GCM），
 * 读接口只回掩码；投递时按需解密，明文绝不进日志或响应。
 *
 * 唯一键 (user_id, channel)：同一渠道只能有一条绑定，重复提交走 update。
 *
 * @author yijiu2025
 * @since 2026-11-23
 */
const defineNoticeUserChannel = (sequelize, DataTypes) => {
  const NoticeUserChannel = sequelize.define(
    'NoticeUserChannel',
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
        comment: '用户数字主键（只取会话身份，不接受请求参数）'
      },
      channel: {
        type: DataTypes.STRING(32),
        allowNull: false,
        comment: '渠道 id，仅允许 constants.js 里 personalBinding:true 的渠道'
      },
      label: {
        type: DataTypes.STRING(64),
        allowNull: false,
        comment: '用户给自己的机器人起的名字'
      },
      target: {
        type: DataTypes.TEXT,
        allowNull: false,
        comment: '投递目标地址密文（v2:AES-256-GCM），读取时掩码'
      },
      enabled: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true,
        comment: '是否启用该绑定'
      }
    },
    {
      tableName: 'notice_user_channels',
      timestamps: true,
      underscored: true,
      indexes: [
        {
          fields: ['userId', 'channel'],
          unique: true,
          name: 'uk_notice_user_channels_user_channel'
        }
      ]
    }
  );

  return NoticeUserChannel;
};

export default defineNoticeUserChannel;

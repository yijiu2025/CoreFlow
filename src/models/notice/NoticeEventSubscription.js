/**
 * 通知事件路由模型（全局默认）
 *
 * 一行 = 「某事件 × 一组渠道 × 一组语言」的完整投递规则：
 *   - enabled      渠道是否启用（用户没个人设置时的默认值）
 *   - auto_execute 事件触发时是否自动按本行发送
 *   - template_id  引用哪封纯内容模板（notice_templates.id）
 *   - priority     多条规则并存时的优先级
 *   - conditions   触发条件（JSON 文本，预留）
 *   - description  这条路由自己的说明（与事件说明区分）
 *
 * 🔴 channel / language 存 JSON 数组字符串（如 '["email","inapp"]'），读写必须走
 *    app/notice/utils/route-values.js 的归一函数，别在业务层直接拼字符串。
 *
 * 语义是「没做过个人设置的人，默认走哪条路由」：投递时先看用户偏好，个人偏好没有
 * 才落到这里的全局规则；这里也没有，事件就只剩常量里的 defaultChannels / 兜底站内。
 *
 * 🔴 模板已与事件/渠道解耦：本表是它们之间唯一的桥。唯一键 (event_code, channel, language)
 *    让同一事件同一渠道可配多语言模板（如英文用户发 en-US 模板）。
 *
 * @author yijiu2025
 * @since 2026-11-22
 */
const defineNoticeEventSubscription = (sequelize, DataTypes) => {
  const NoticeEventSubscription = sequelize.define(
    'NoticeEventSubscription',
    {
      id: {
        type: DataTypes.BIGINT,
        primaryKey: true,
        autoIncrement: true,
        comment: '主键自增 ID'
      },
      eventCode: {
        type: DataTypes.STRING(64),
        allowNull: false,
        field: 'event_code',
        comment: '事件 code，取值见 app/notice/constants.js'
      },
      channel: {
        type: DataTypes.STRING(255),
        allowNull: false,
        comment: '渠道 id 数组（JSON 字符串）；归一读写见 app/notice/utils/route-values.js'
      },
      templateId: {
        type: DataTypes.BIGINT,
        allowNull: true,
        field: 'template_id',
        comment: '引用的模板 id（notice_templates.id）；null 表示只控制开关、内容走兜底'
      },
      language: {
        type: DataTypes.STRING(255),
        allowNull: false,
        defaultValue: 'zh-CN',
        comment: '本条路由使用的语言数组（JSON 字符串）'
      },
      description: {
        type: DataTypes.STRING(500),
        allowNull: true,
        comment: '这条路由自己的说明；为空时前端回退显示事件说明'
      },
      enabled: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true,
        comment: '该事件的该渠道是否默认开启'
      },
      autoExecute: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true,
        field: 'auto_execute',
        comment: '事件触发时是否自动按本行投递'
      },
      priority: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0,
        comment: '路由优先级，数值大者优先'
      },
      conditions: {
        type: DataTypes.TEXT,
        allowNull: true,
        comment: '触发条件 JSON（预留）'
      }
    },
    {
      tableName: 'notice_event_subscriptions',
      timestamps: true,
      underscored: true,
      indexes: [
        {
          // 索引字段用**属性名**：Sequelize 会按 underscored 映射成 event_code
          fields: ['eventCode', 'channel', 'language'],
          unique: true,
          name: 'uk_notice_event_subscriptions_event_channel_lang'
        }
      ]
    }
  );

  return NoticeEventSubscription;
};

export default defineNoticeEventSubscription;

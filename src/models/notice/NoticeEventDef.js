/**
 * 通知事件定义模型（管理员可增删改的事件类型）
 *
 * 与内置事件（app/notice/constants.js 的种子）共用同一套字段语义：
 * code 是唯一标识，业务触发、模板匹配、历史消息分类都认它，编辑时不改 code。
 * 默认渠道与变量契约存 TEXT JSON，读出层统一归一成数组，避免历史脏数据把面板打白屏。
 *
 * @author yijiu2025
 * @since 2026-11-23
 */

/**
 * JSON 数组列归一：TEXT 读出是字符串，历史行可能双编码或部分损坏。
 * 读出层只收敛不抛错，一条脏数据不能让整个事件清单白屏。
 *
 * @param {unknown} value 原始值
 * @returns {Array}
 */
function normalizeArray(value) {
  let cur = value;
  for (let i = 0; i < 3 && typeof cur === 'string'; i++) {
    try {
      cur = JSON.parse(cur);
    } catch {
      return [];
    }
  }
  return Array.isArray(cur) ? cur : [];
}

/** 默认渠道只保留已认可的 id 字符串 */
function normalizeChannels(value) {
  return normalizeArray(value)
    .map(item => String(item || '').trim())
    .filter(Boolean);
}

/** 变量契约归一为对象数组 */
function normalizeVariables(value) {
  const seen = new Set();
  const result = [];
  for (const item of normalizeArray(value)) {
    if (!item || typeof item !== 'object') continue;
    const key = String(item.key || '').trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push({
      key,
      label: String(item.label || key),
      description: String(item.description || ''),
      defaultValue: String(item.defaultValue ?? ''),
      example: String(item.example || ''),
      required: Boolean(item.required)
    });
  }
  return result;
}

const defineNoticeEventDef = (sequelize, DataTypes) => {
  const NoticeEventDef = sequelize.define(
    'NoticeEventDef',
    {
      id: {
        type: DataTypes.BIGINT,
        primaryKey: true,
        autoIncrement: true,
        comment: '主键自增 ID'
      },
      code: {
        type: DataTypes.STRING(64),
        allowNull: false,
        comment: '事件码'
      },
      label: {
        type: DataTypes.STRING(128),
        allowNull: false,
        comment: '事件显示名'
      },
      description: {
        type: DataTypes.TEXT,
        allowNull: true,
        comment: '事件说明'
      },
      trigger: {
        type: DataTypes.STRING(16),
        allowNull: false,
        defaultValue: 'auto',
        field: 'trigger_type',
        comment: 'auto=业务自动触发；manual=管理员手动发送'
      },
      category: {
        type: DataTypes.STRING(64),
        allowNull: false,
        defaultValue: '其他',
        comment: '事件分类（分组展示，可自定义新分类）'
      },
      tier: {
        type: DataTypes.STRING(16),
        allowNull: false,
        defaultValue: 'normal',
        comment: '送达等级：normal / critical / popup'
      },
      defaultChannels: {
        type: DataTypes.TEXT,
        allowNull: true,
        field: 'default_channels',
        comment: '默认渠道 JSON 数组',
        get() {
          return normalizeChannels(this.getDataValue('defaultChannels'));
        },
        set(value) {
          this.setDataValue('defaultChannels', JSON.stringify(normalizeChannels(value)));
        }
      },
      userConfigurable: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true,
        field: 'user_configurable',
        comment: '个人能否在偏好里开关；false=系统必达'
      },
      personalChannelsAllowed: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
        field: 'personal_channels_allowed',
        comment: '是否允许个人渠道替换默认投递'
      },
      variables: {
        type: DataTypes.TEXT,
        allowNull: true,
        comment: '变量契约 JSON 数组',
        get() {
          return normalizeVariables(this.getDataValue('variables'));
        },
        set(value) {
          this.setDataValue('variables', JSON.stringify(normalizeVariables(value)));
        }
      },
      enabled: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true,
        comment: '是否出现在事件清单里；false=软删除'
      },
      sortOrder: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0,
        field: 'sort_order',
        comment: '同类内排序'
      }
    },
    {
      tableName: 'notice_event_defs',
      timestamps: true,
      underscored: true,
      indexes: [
        {
          fields: ['code'],
          unique: true,
          name: 'uk_notice_event_defs_code'
        }
      ]
    }
  );

  return NoticeEventDef;
};

export default defineNoticeEventDef;

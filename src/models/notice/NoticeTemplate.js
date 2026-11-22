/**
 * 通知模板模型
 *
 * 一行 = 一个「事件 × 渠道」的模板。约定 `code` 直接复用事件 code（如 `user.created`），
 * 投递时按 (code, channel) 取启用中的那一条 —— 管理页因此不需要再维护"模板绑哪个事件"。
 *
 * @author yijiu2025
 * @since 2026-11-22
 */
/**
 * variables 列归一：JSON 列在 ORM 读出层是**字符串**（本项目已知行为，见
 * user-profile.service 对 preferences 的同款处理），历史行里还存过双编码的 '"[]"'
 * （2026-11-22 实测：面板模板页签因此整页白屏 —— 字符串没有 .join）。
 * 这里统一收敛成 string[]，写入路径不受影响（Sequelize JSON 序列化照常）。
 */
function normalizeVariables(value) {
  let cur = value;
  for (let i = 0; i < 3 && typeof cur === 'string'; i++) {
    try {
      cur = JSON.parse(cur);
    } catch {
      /* 不是 JSON：按逗号/空白拆 */
      return typeof cur === 'string' ? cur.split(/[,，\s]+/).filter(Boolean) : [];
    }
  }
  return Array.isArray(cur) ? cur.filter(item => typeof item === 'string') : [];
}

const defineNoticeTemplate = (sequelize, DataTypes) => {
  const NoticeTemplate = sequelize.define(
    'NoticeTemplate',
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
        comment: '模板编码（约定与事件 code 一致）'
      },
      name: {
        type: DataTypes.STRING(64),
        allowNull: false,
        comment: '模板名称（管理页展示）'
      },
      channel: {
        type: DataTypes.STRING(32),
        allowNull: false,
        comment: '渠道 id，取值见 app/notice/constants.js'
      },
      subject: {
        type: DataTypes.STRING(200),
        allowNull: true,
        comment: '标题（邮件主题；其他渠道可留空）'
      },
      body: {
        type: DataTypes.TEXT,
        allowNull: false,
        comment: '正文模板，变量写作 {{name}}'
      },
      variables: {
        type: DataTypes.JSON,
        allowNull: true,
        comment: '声明过的变量名数组，用于校验正文里的占位符',
        get() {
          // 🔴 读出层归一（见上方 normalizeVariables 注释）：面板列表 .join、
          //    模板更新时的变量校验（analyzeTemplate）都依赖这里是数组
          return normalizeVariables(this.getDataValue('variables'));
        }
      },
      enabled: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true,
        comment: '是否启用（停用后投递会回落到兜底正文）'
      }
    },
    {
      tableName: 'notice_templates',
      timestamps: true,
      underscored: true,
      indexes: [
        { fields: ['code'], unique: true, name: 'uk_notice_templates_code' },
        { fields: ['channel'], name: 'idx_notice_templates_channel' }
      ]
    }
  );

  return NoticeTemplate;
};

export default defineNoticeTemplate;

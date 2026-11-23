/**
 * 通知模板版本快照
 *
 * 每次新建/编辑模板写一行，版本号与 notice_templates.version 对齐。
 * 快照是**内容副本**而不是引用：模板后续再改，历史版本仍旧能原样回滚与审计。
 *
 * @author yijiu2025
 * @since 2026-11-23
 */

/** TEXT JSON 列归一，脏数据不抛错 */
function normalizeDefs(value) {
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

/** channel 快照归一：JSON 数组字符串 → string[]，兼容存量单值 */
function normalizeChannels(value) {
  let cur = value;
  for (let i = 0; i < 3 && typeof cur === 'string'; i++) {
    const first = cur.trimStart().charAt(0);
    if (first !== '[' && first !== '{') return cur.trim() ? [cur.trim()] : [];
    try {
      cur = JSON.parse(cur);
    } catch {
      return String(cur).trim() ? [String(cur).trim()] : [];
    }
  }
  return Array.isArray(cur) ? cur.filter(item => typeof item === 'string' && item.trim()) : [];
}

const defineNoticeTemplateVersion = (sequelize, DataTypes) => {
  const NoticeTemplateVersion = sequelize.define(
    'NoticeTemplateVersion',
    {
      id: {
        type: DataTypes.BIGINT,
        primaryKey: true,
        autoIncrement: true,
        comment: '主键自增 ID'
      },
      templateId: {
        type: DataTypes.BIGINT,
        allowNull: false,
        field: 'template_id',
        comment: '模板 id'
      },
      version: {
        type: DataTypes.INTEGER,
        allowNull: false,
        comment: '版本号'
      },
      code: { type: DataTypes.STRING(64), allowNull: false, comment: '模板编码快照' },
      name: { type: DataTypes.STRING(64), allowNull: false, comment: '模板名称快照' },
      channel: {
        type: DataTypes.TEXT,
        allowNull: false,
        comment: '渠道快照（JSON 数组字符串）',
        get() {
          return normalizeChannels(this.getDataValue('channel'));
        },
        set(value) {
          this.setDataValue('channel', JSON.stringify(normalizeChannels(value)));
        }
      },
      language: { type: DataTypes.STRING(16), allowNull: true, comment: '语言快照' },
      subject: { type: DataTypes.STRING(200), allowNull: true, comment: '标题快照' },
      body: { type: DataTypes.TEXT, allowNull: false, comment: '正文快照' },
      format: { type: DataTypes.STRING(8), allowNull: true, comment: '正文格式快照' },
      variableDefs: {
        type: DataTypes.TEXT,
        allowNull: true,
        field: 'variable_defs',
        comment: '变量定义 JSON 快照',
        get() {
          return normalizeDefs(this.getDataValue('variableDefs'));
        },
        set(value) {
          this.setDataValue('variableDefs', JSON.stringify(normalizeDefs(value)));
        }
      },
      status: { type: DataTypes.STRING(16), allowNull: true, comment: '保存时的审批状态快照' },
      createdBy: {
        type: DataTypes.INTEGER,
        allowNull: true,
        field: 'created_by',
        comment: '操作人用户 id'
      }
    },
    {
      tableName: 'notice_template_versions',
      timestamps: true,
      underscored: true,
      indexes: [
        {
          fields: ['templateId', 'version'],
          unique: true,
          name: 'uk_notice_template_versions_tpl_ver'
        }
      ]
    }
  );

  return NoticeTemplateVersion;
};

export default defineNoticeTemplateVersion;

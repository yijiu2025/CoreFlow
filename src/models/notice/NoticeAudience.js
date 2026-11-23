/**
 * 人群包模型：保存一份可复用的收件人筛选条件
 *
 * 只存条件不存用户快照 —— 用户调岗/注销后重新解析得到的是当前名单，
 * 避免"人群包里躺着半年前已离职的人"。
 *
 * @author yijiu2025
 * @since 2026-11-23
 */

/** TEXT JSON 列归一 */
function normalizeFilter(value) {
  let cur = value;
  for (let i = 0; i < 3 && typeof cur === 'string'; i++) {
    try {
      cur = JSON.parse(cur);
    } catch {
      return {};
    }
  }
  return cur && typeof cur === 'object' && !Array.isArray(cur) ? cur : {};
}

const defineNoticeAudience = (sequelize, DataTypes) => {
  const NoticeAudience = sequelize.define(
    'NoticeAudience',
    {
      id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true, comment: '主键' },
      name: { type: DataTypes.STRING(64), allowNull: false, comment: '人群包名称' },
      description: { type: DataTypes.TEXT, allowNull: true, comment: '用途说明' },
      filter: {
        type: DataTypes.TEXT,
        allowNull: true,
        field: 'filter_json',
        comment: '收件人筛选条件 JSON',
        get() {
          return normalizeFilter(this.getDataValue('filter'));
        },
        set(value) {
          this.setDataValue('filter', JSON.stringify(normalizeFilter(value)));
        }
      },
      createdBy: { type: DataTypes.INTEGER, allowNull: true, field: 'created_by', comment: '创建人' }
    },
    {
      tableName: 'notice_audiences',
      timestamps: true,
      underscored: true,
      indexes: [{ fields: ['name'], unique: true, name: 'uk_notice_audiences_name' }]
    }
  );

  return NoticeAudience;
};

export default defineNoticeAudience;

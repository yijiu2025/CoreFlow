/**
 * 示例笔记模型
 *
 * 命名空间目录 src/models/demoapp/ → getModel('DemoNote')
 *
 * @author yijiu2025
 * @since 2026-12-04
 */
const defineDemoNote = (sequelize, DataTypes) => {
  const DemoNote = sequelize.define(
    'DemoNote',
    {
      id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
      user_id: { type: DataTypes.BIGINT, allowNull: false, comment: '用户内部 ID' },
      title: { type: DataTypes.STRING(200), allowNull: false, comment: '标题' },
      content: { type: DataTypes.TEXT, allowNull: true, comment: '内容' }
    },
    {
      tableName: 'demoapp_note',
      timestamps: true,
      createdAt: 'created_at',
      updatedAt: 'updated_at',
      comment: '示例应用笔记'
    }
  );

  return DemoNote;
};

export default defineDemoNote;

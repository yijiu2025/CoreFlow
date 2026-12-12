/**
 * 迁移：vault_blocks 增加 version / protocol 列（积木 Manifest 化 + 通信协议版本）
 *
 * - version：积木自身版本，manifest 声明，DB 行覆写；前端按版本决定渲染契约
 * - protocol：沙箱消息协议版本，父页与 iframe 双向校验，避免旧代码片段误写新字段
 *
 * 幂等：列已存在则跳过。
 *
 * @author yijiu2025
 * @since 2026-12-11
 */
export async function up({ queryInterface, Sequelize }) {
  const desc = await queryInterface.describeTable('vault_blocks');
  if (!desc.version) {
    await queryInterface.addColumn('vault_blocks', 'version', {
      type: Sequelize.INTEGER,
      allowNull: false,
      defaultValue: 1,
      comment: '积木版本（manifest 声明，DB 覆写）'
    });
  }
  if (!desc.protocol) {
    await queryInterface.addColumn('vault_blocks', 'protocol', {
      type: Sequelize.INTEGER,
      allowNull: false,
      defaultValue: 1,
      comment: '沙箱消息协议版本'
    });
  }
}

export async function down({ queryInterface }) {
  const desc = await queryInterface.describeTable('vault_blocks');
  if (desc.protocol) await queryInterface.removeColumn('vault_blocks', 'protocol');
  if (desc.version) await queryInterface.removeColumn('vault_blocks', 'version');
}

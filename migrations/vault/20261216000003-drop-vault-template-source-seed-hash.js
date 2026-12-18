/**
 * 迁移：删除 vault_templates 冗余的 source / seed_hash 列
 *
 * 背景：模板已改为纯 DB 驱动（无内置模板、无种子同步、无覆写/还原），
 * `source` / `seed_hash` 两列不再有读写方，按「不留残留」彻底移除。
 * 积木表 `vault_blocks` 仍保留这两列（内置积木种子同步在用），本迁移不动。
 *
 * 🔴 幂等：先 describeTable，列不存在则跳过。
 *
 * @author yijiu2025
 * @since 2026-12-16
 */

const TABLE = 'vault_templates';
const COLUMNS = ['source', 'seed_hash'];

export async function up({ queryInterface }) {
  const desc = await queryInterface.describeTable(TABLE);
  for (const column of COLUMNS) {
    if (desc[column]) await queryInterface.removeColumn(TABLE, column);
  }
}

export async function down({ queryInterface, Sequelize }) {
  const desc = await queryInterface.describeTable(TABLE);
  if (!desc) return;
  if (!desc.source) {
    await queryInterface.addColumn(TABLE, 'source', {
      type: Sequelize.STRING(16),
      allowNull: true,
      comment: 'builtin / custom'
    });
  }
  if (!desc.seed_hash) {
    await queryInterface.addColumn(TABLE, 'seed_hash', {
      type: Sequelize.STRING(64),
      allowNull: true,
      comment: '种子内容哈希'
    });
  }
}

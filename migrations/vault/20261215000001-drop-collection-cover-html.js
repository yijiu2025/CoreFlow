/**
 * 迁移：删除 vault_collections.cover_html 列（cover-only 契约）
 *
 * 背景：20261214000002 已把历史 cover_html 回填进 cover；本迁移按「不再兼容」决策
 * 彻底删掉旧列。up 只删列（数据已合并进 cover），down 重新加列但不回填（历史值已丢）。
 *
 * 幂等：先 describeTable，列不存在时跳过。
 *
 * @author yijiu2025
 * @since 2026-12-15
 */

const TABLE = 'vault_collections';

export async function up({ queryInterface }) {
  const desc = await queryInterface.describeTable(TABLE);
  if (desc.cover_html) {
    await queryInterface.removeColumn(TABLE, 'cover_html');
  }
}

export async function down({ queryInterface }) {
  const desc = await queryInterface.describeTable(TABLE);
  if (!desc.cover_html) {
    await queryInterface.addColumn(TABLE, 'cover_html', {
      type: 'MEDIUMTEXT',
      allowNull: true,
      defaultValue: '',
      comment: '[废弃] 历史兼容列（数据已合并进 cover）'
    });
  }
}

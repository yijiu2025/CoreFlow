/**
 * 迁移：vault_collections 增加 created_by 列
 *
 * 创作者（vault:item:write）可维护集合树，但只能改/删自己创建的集合：
 *   · created_by = 创建人 user.id；
 *   · null = 平台/历史数据，仅管理员或集合写码（vault:collection:write）可管理。
 *
 * 幂等：先查列是否存在，存在则跳过。up / down 可重复执行。
 *
 * @author yijiu2025
 * @since 2026-12-19
 */

const TABLE = 'vault_collections';
const COLUMN = 'created_by';

export async function up({ queryInterface }) {
  const desc = await queryInterface.describeTable(TABLE);
  if (!desc[COLUMN]) {
    await queryInterface.addColumn(TABLE, COLUMN, {
      type: 'BIGINT UNSIGNED',
      allowNull: true,
      comment: '创建人 user.id（创作者归属；null=平台/历史数据，仅管理员或集合写码可管理）'
    });
  }
}

export async function down({ queryInterface }) {
  const desc = await queryInterface.describeTable(TABLE);
  if (desc[COLUMN]) {
    await queryInterface.removeColumn(TABLE, COLUMN);
  }
}

/**
 * 迁移：vault_items / vault_collections 增加 cover_position 列
 *
 * 封面是图片时，大图在 1:1 卡片里会被 `object-fit: cover` 居中裁剪，主体不一定在正中。
 * 这一列存 CSS `object-position` 风格的焦点位置（`"X% Y%"`，默认空 = 居中），
 * 让封面编辑弹窗能配置「图片显示位置」，库页卡片/集合封面/详情页按它渲染。
 *
 * VARCHAR(16) 足够装 `"100% 100%"`（9 字符）并留余量；service 层统一归一化，
 * 非法值落空串（= 居中），不污染渲染端。
 *
 * 幂等：先查列是否存在，存在则跳过。up / down 可重复执行。
 *
 * @author yijiu2025
 * @since 2026-12-19
 */

const TABLES = [
  {
    table: 'vault_items',
    comment: '封面显示位置（CSS object-position，如 "50% 50%"；空 = 居中）'
  },
  {
    table: 'vault_collections',
    comment: '封面显示位置（CSS object-position，如 "50% 50%"；空 = 居中）'
  }
];

export async function up({ queryInterface }) {
  for (const { table, comment } of TABLES) {
    const desc = await queryInterface.describeTable(table);
    if (!desc.cover_position) {
      await queryInterface.addColumn(table, 'cover_position', {
        type: 'VARCHAR(16)',
        allowNull: false,
        defaultValue: '',
        comment
      });
    }
  }
}

export async function down({ queryInterface }) {
  for (const { table } of TABLES) {
    const desc = await queryInterface.describeTable(table);
    if (desc.cover_position) {
      await queryInterface.removeColumn(table, 'cover_position');
    }
  }
}

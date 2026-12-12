/**
 * 迁移：vault_templates 增加 blocks 列
 *
 * 模板由「固定封面 + 6 块积木」搭起来：
 *   layout-overview / layout-specbar / layout-structure / layout-prompt / layout-files / layout-meta
 *
 * 每块积木带 enabled 与 config：新建/编辑页按它分组收集数据，详情页按它渲染。
 * 缺省为 null —— 老模板回落旧的 slots/detailSections 渲染，零回归。
 * 幂等：先查列。
 *
 * @author yijiu2025
 * @since 2026-12-12
 */

export async function up({ queryInterface }) {
  const desc = await queryInterface.describeTable('vault_templates');
  if (!desc.blocks) {
    await queryInterface.addColumn('vault_templates', 'blocks', {
      type: 'JSON',
      allowNull: true,
      comment: '模板积木编排（固定封面之外的 6 块积木及各自开关/配置）'
    });
  }
}

export async function down({ queryInterface }) {
  const desc = await queryInterface.describeTable('vault_templates');
  if (desc.blocks) await queryInterface.removeColumn('vault_templates', 'blocks');
}

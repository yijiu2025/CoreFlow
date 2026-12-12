/**
 * 迁移：vault_templates 增加 editor_ui / display_ui 列
 *
 * 一个模板要同时带两套 UI 声明：
 *   · editor_ui —— 新建 / 编辑内容页怎么编辑（声明式配置 + 可选代码片段）
 *   · display_ui —— 详情页怎么显示（声明式配置 + 可选代码片段）
 * 两者都是 JSON 对象，缺省为 null（回落旧展示逻辑，内置模板不会因此回归）。
 * 幂等：先查列。
 *
 * @author yijiu2025
 * @since 2026-12-11
 */

export async function up({ queryInterface }) {
  const desc = await queryInterface.describeTable('vault_templates');
  if (!desc.editor_ui) {
    await queryInterface.addColumn('vault_templates', 'editor_ui', {
      type: 'JSON',
      allowNull: true,
      comment: '编辑新增内容的 UI 声明（layout / codeHtml / options）'
    });
  }
  if (!desc.display_ui) {
    await queryInterface.addColumn('vault_templates', 'display_ui', {
      type: 'JSON',
      allowNull: true,
      comment: '内容显示的 UI 声明（layout / codeHtml / options）'
    });
  }
}

export async function down({ queryInterface }) {
  const desc = await queryInterface.describeTable('vault_templates');
  if (desc.display_ui) await queryInterface.removeColumn('vault_templates', 'display_ui');
  if (desc.editor_ui) await queryInterface.removeColumn('vault_templates', 'editor_ui');
}

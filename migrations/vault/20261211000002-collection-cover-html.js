/**
 * 迁移：vault_collections 增加 cover_html 列
 *
 * 集合封面要支持「代码生成 / HTML 片段」：老的 `cover` 只收 http(s) URL，
 * 装不下 HTML 源码。新增 MEDIUMTEXT 列存自包含 HTML（内联 CSS/JS），
 * 前端用 sandbox iframe 渲染，不给 allow-same-origin —— 脚本跑得动但拿不到
 * 父页 cookie/DOM。
 *
 * 两条并存，不删老列：`cover` 继续收外链图片，`cover_html` 收代码片段；
 * service 层按 `cover_html > cover > 默认流光` 的优先级消费。
 *
 * 幂等：先查列是否存在，存在则跳过。up / down 可重复执行。
 *
 * @author yijiu2025
 * @since 2026-12-11
 */

export async function up({ queryInterface }) {
  const desc = await queryInterface.describeTable('vault_collections');
  if (!desc.cover_html) {
    await queryInterface.addColumn('vault_collections', 'cover_html', {
      type: 'MEDIUMTEXT',
      allowNull: true,
      defaultValue: '',
      comment: '集合封面 HTML 片段（内联 CSS/JS，sandbox iframe 渲染）；空 = 用 cover URL 或默认流光'
    });
  }
}

export async function down({ queryInterface }) {
  const desc = await queryInterface.describeTable('vault_collections');
  if (desc.cover_html) {
    await queryInterface.removeColumn('vault_collections', 'cover_html');
  }
}

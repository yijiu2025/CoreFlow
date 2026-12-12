/**
 * 迁移：vault_collections 增加 doc_md 列
 *
 * 集合要能存 Markdown 文档：在线编辑的文本、或上传 .md 读出来的文本，
 * 统一存进这一列，查看弹窗里内嵌渲染成排版好的正文。
 *
 * 用 MEDIUMTEXT（和 cover_html 同规格）：文档比封面片段长得多，
 * STRING(500) 装不下，VARCHAR 也留不出富余。service 层另有 400KB 上限主动限流，
 * 不让单个集合把整棵树的列表响应撑爆。
 *
 * 幂等：先查列是否存在，存在则跳过。up / down 可重复执行。
 *
 * @author yijiu2025
 * @since 2026-12-11
 */

export async function up({ queryInterface }) {
  const desc = await queryInterface.describeTable('vault_collections');
  if (!desc.doc_md) {
    await queryInterface.addColumn('vault_collections', 'doc_md', {
      type: 'MEDIUMTEXT',
      allowNull: true,
      defaultValue: '',
      comment: '集合 Markdown 文档（在线编辑或上传 .md 读成的文本）；查看弹窗内嵌渲染'
    });
  }
}

export async function down({ queryInterface }) {
  const desc = await queryInterface.describeTable('vault_collections');
  if (desc.doc_md) {
    await queryInterface.removeColumn('vault_collections', 'doc_md');
  }
}

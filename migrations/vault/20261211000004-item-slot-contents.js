/**
 * 迁移：vault_items 增加 slot_contents 列
 *
 * 模板的 Markdown 槽位不再往 meta 里塞：内容独立存这一列，按槽位 key 索引，
 * 形如 { "intro": "# 一、原理…", "notes": "..." }。
 * 🔴 这是「新增独立字段」而不是复用 meta.docMd：详情渲染按模板槽位类型走，
 *    与旧的 doc 板块互不影响。
 *
 * 用 JSON（不是 MEDIUMTEXT）：一份条目的槽位文本体量可控，且 key→文本结构
 * 天然对应模板 slot.key，API 可直接整体写入/整体读回。
 * 幂等：先查列，存在则跳过；up / down 可重复执行。
 *
 * @author yijiu2025
 * @since 2026-12-11
 */

export async function up({ queryInterface }) {
  const desc = await queryInterface.describeTable('vault_items');
  if (!desc.slot_contents) {
    await queryInterface.addColumn('vault_items', 'slot_contents', {
      type: 'JSON',
      allowNull: true,
      comment: '模板 Markdown 槽位内容（slot.key → Markdown 原文），独立于 meta'
    });
  }
}

export async function down({ queryInterface }) {
  const desc = await queryInterface.describeTable('vault_items');
  if (desc.slot_contents) {
    await queryInterface.removeColumn('vault_items', 'slot_contents');
  }
}

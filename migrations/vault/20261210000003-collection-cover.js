/**
 * 迁移：vault_collections 增加 cover 封面列
 *
 * 「新建目录」要能选封面（与条目封面对齐）：集合节点存一个封面图 URL 字符串。
 * 用 URL 而不是文件表 —— 集合本身不走两阶段文件上传，封面直接引用库里已有的
 * 文件地址（`/api/vault/v1/items/:publicId/files/:role`）或任意图片地址即可，
 * 避免为集合再引入一套文件归属/清理逻辑。
 *
 * 幂等：先查列是否存在，存在则跳过。up / down 可重复执行。
 *
 * @author yijiu2025
 * @since 2026-12-10
 */

export async function up({ queryInterface }) {
  const desc = await queryInterface.describeTable('vault_collections');
  if (!desc.cover) {
    await queryInterface.addColumn('vault_collections', 'cover', {
      type: 'VARCHAR(500)',
      allowNull: true,
      defaultValue: '',
      comment: '集合封面图 URL（引用条目文件或外链）；空 = 用代码生成的流光占位'
    });
  }
}

export async function down({ queryInterface }) {
  const desc = await queryInterface.describeTable('vault_collections');
  if (desc.cover) {
    await queryInterface.removeColumn('vault_collections', 'cover');
  }
}

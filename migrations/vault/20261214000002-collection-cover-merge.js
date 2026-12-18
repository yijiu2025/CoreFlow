/**
 * 迁移：合并集合封面 cover / cover_html 为单一 cover 列
 *
 * 背景：cover（URL）与 cover_html（HTML 片段）是「同一件事的两种实现」——
 * 前端渲染时按 cover_html > cover > 默认流光 的优先级二选一，两套路径长期并存。
 * 本迁移把它们收敛到 cover 一列：cover 现在既接受 http(s) URL，也接受 HTML 片段。
 *
 * 兼容策略（软合并，可回滚）：
 *   · cover 列由 VARCHAR(500) 扩为 MEDIUMTEXT，足以装下 HTML 片段；
 *   · 历史 cover_html 有值、cover 为空的行 → 把 cover_html 回填进 cover；
 *   · **保留 cover_html 列不删**（down 只清空回填的 cover，不恢复列），
 *     这样万一回滚代码，老列还在、老数据没丢。
 *
 * 幂等：先查列类型 / 数据，重复执行不破坏已合并结果。
 *
 * @author yijiu2025
 * @since 2026-12-14
 */

const TABLE = 'vault_collections';

export async function up({ queryInterface }) {
  const desc = await queryInterface.describeTable(TABLE);

  // 1) cover 扩为 MEDIUMTEXT（只允许一次，重复执行时已是大类型则跳过）
  if (desc.cover && !/text/i.test(String(desc.cover.type || '').toLowerCase())) {
    await queryInterface.changeColumn(TABLE, 'cover', {
      type: 'MEDIUMTEXT',
      allowNull: true,
      defaultValue: '',
      comment: '集合封面内容：http(s) URL 或自包含 HTML 片段（sandbox iframe 渲染）；空 = 代码生成流光占位'
    });
  }

  // 2) 历史 cover_html 回填到 cover（cover 为空才填，不覆盖已有 URL）
  if (desc.cover_html) {
    await queryInterface.sequelize.query(
      `UPDATE \`${TABLE}\` SET \`cover\` = \`cover_html\`
       WHERE (\`cover\` IS NULL OR \`cover\` = '') AND \`cover_html\` IS NOT NULL AND \`cover_html\` != ''`
    );
  }
}

export async function down({ queryInterface }) {
  const desc = await queryInterface.describeTable(TABLE);

  // 1) 清空「看起来是 HTML」的 cover（以 < 开头），避免缩回 VARCHAR 时被截断
  await queryInterface.sequelize.query(
    `UPDATE \`${TABLE}\` SET \`cover\` = '' WHERE \`cover\` LIKE '<%'`
  );

  // 2) cover 缩回 VARCHAR(500)
  if (desc.cover && /text/i.test(String(desc.cover.type || '').toLowerCase())) {
    await queryInterface.changeColumn(TABLE, 'cover', {
      type: 'VARCHAR(500)',
      allowNull: true,
      defaultValue: '',
      comment: '集合封面图 URL（引用条目文件或外链）；空 = 用 coverHtml 或代码生成的流光占位'
    });
  }
  // 注：cover_html 列不删，历史数据始终保留。
}

/**
 * 迁移：vault_blocks DB 驱动收尾（积木定义全面入数据库）
 *
 * 背景（2026-12-13）：积木定义改为全部入 DB（`vault_blocks`），前端不再读 manifest，
 * `src/app/vault/blocks/` 目录已删除，UI/renderer/display/codeHtml 归前端注册表。
 *
 * `20261213000002` 已 drop 重建 vault_blocks 为最终契约（field_schema/file_slots/
 * spec_prompt/sample_values），本迁移是**幂等保险**：
 *   · 移除旧 UI 列残留（ui/renderer/editor/display/code_html/installed/accept）——
 *     仅对「跳过 0002 的异常环境」有实际动作；正常环境是 no-op；
 *   · 确保新契约列齐全（seed_hash 等）——防御性，不覆盖已有数据；
 *   · 不动任何数据：内置积木由 app/vault/config.js#init 的种子同步负责写入。
 *
 * 🔴 幂等：所有列操作先判存在；重复执行安全。不改 framework，只在 vault 迁移目录内。
 *
 * 设计依据：createDocs/vault-template-block-db-design.md §1.1 / §3
 */

/** 旧 UI 列（已从 DB 契约移除，前端注册表接管） */
const LEGACY_UI_COLUMNS = ['ui', 'renderer', 'editor', 'display', 'code_html', 'installed', 'accept'];

export async function up({ queryInterface, Sequelize }) {
  const qi = queryInterface;
  if (!(await tableExists(qi, 'vault_blocks'))) return;

  // 1. 删除旧 UI 列残留
  for (const col of LEGACY_UI_COLUMNS) {
    await removeColumnIfExists(qi, 'vault_blocks', col);
  }

  // 2. 确保新契约列齐全（防御跳过 0002 的环境；已存在则不动）
  const ensureCols = [
    ['field_schema', { type: Sequelize.JSON, allowNull: false, comment: 'other 的字段契约' }],
    ['file_slots', { type: Sequelize.JSON, allowNull: false, comment: '文件槽位声明' }],
    ['spec_prompt', { type: Sequelize.TEXT, allowNull: true, comment: '生成规范·语义段' }],
    ['sample_values', { type: Sequelize.JSON, allowNull: true, comment: '格式参考' }],
    ['seed_hash', { type: Sequelize.STRING(64), allowNull: true, comment: '种子内容哈希' }],
    ['deleted_at', { type: Sequelize.DATE, allowNull: true, comment: '软删时间' }],
    ['deleted_by', { type: Sequelize.BIGINT.UNSIGNED, allowNull: true, comment: '删除人 user.id' }]
  ];
  for (const [col, def] of ensureCols) {
    await addColumnIfMissing(qi, 'vault_blocks', col, def);
  }
}

export async function down() {
  // 收尾迁移不回滚：旧 UI 列属于已废弃的 manifest 时代，不恢复
}

// ============== 幂等工具 ==============

async function tableExists(qi, table) {
  const [rows] = await qi.sequelize.query('SHOW TABLES LIKE ?', { replacements: [table] });
  return Array.isArray(rows) && rows.length > 0;
}

async function columnExists(qi, table, column) {
  const [rows] = await qi.sequelize.query(
    'SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?',
    { replacements: [table, column] }
  );
  return Array.isArray(rows) && rows.length > 0;
}

async function addColumnIfMissing(qi, table, column, definition) {
  if (!(await columnExists(qi, table, column))) {
    await qi.addColumn(table, column, definition);
  }
}

async function removeColumnIfExists(qi, table, column) {
  if (await columnExists(qi, table, column)) {
    await qi.removeColumn(table, column);
  }
}

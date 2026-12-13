/**
 * 迁移：Vault 归属模型改造（§11 服务商运营库）
 *
 * 从「每个用户一棵私有库」改为「服务商统一运营、按会员等级分层可见」：
 *   · vault_items.owner_id 语义变为平台归属（超管 id，运行时取），新增 creator_id（创作者）
 *   · vault_items.visibility 从 (private,unlisted,public) 改为 (public,vip_only,admin_only)，默认 public
 *   · vault_items 索引：废弃 owner_* 组合，改 visibility_* + creator + collection
 *   · vault_collections 索引：去掉 owner_id，改全局 (parent_id, sort_order)
 *
 * 按用户决策「旧数据废弃、重新开发」，不保留按 owner 分库的旧数据：
 *   先清 items 相关子表数据（files / block_values），再改列结构。
 *   vault_collections 树重建（旧的是每用户一棵，新的是全局唯一一棵）。
 *
 * 🔴 幂等：列/索引存在性判断；重复执行不报错。
 *
 * 设计依据：createDocs/vault-template-block-db-design.md §11
 */

const ENUM_VISIBILITY_OLD = "ENUM('private','unlisted','public')";
const ENUM_VISIBILITY_NEW = "ENUM('public','vip_only','admin_only')";

export async function up({ queryInterface, Sequelize }) {
  const qi = queryInterface;

  await qi.sequelize.query('SET FOREIGN_KEY_CHECKS = 0');
  try {
    // 1. 旧数据废弃：清空内容层（子表先删，避免外键悬挂）
    for (const t of ['vault_block_values', 'vault_files', 'vault_items', 'vault_collections']) {
      await truncateIfExists(qi, t);
    }

    // 2. vault_items：visibility 改三档 + 加 creator_id
    await changeColumnIfExists(qi, 'vault_items', 'visibility', {
      type: Sequelize.ENUM('public', 'vip_only', 'admin_only'),
      allowNull: false,
      defaultValue: 'public',
      comment: '可见性分层：public=全员 / vip_only=vip+admin / admin_only=仅超管'
    });
    await addColumnIfMissing(qi, 'vault_items', 'creator_id', {
      type: Sequelize.BIGINT.UNSIGNED,
      allowNull: true,
      comment: '创作者 user.id（审计/署名；null=平台直建）'
    });

    // 3. vault_items 索引：删旧 owner_*，建新 visibility_*/creator/collection
    for (const name of [
      'idx_vault_items_owner_kind',
      'idx_vault_items_owner_template',
      'idx_vault_items_owner_collection',
      'idx_vault_items_owner_updated'
    ]) {
      await removeIdxIfExists(qi, 'vault_items', name);
    }
    await addIdx(qi, 'vault_items', ['visibility', 'collection_id'], { name: 'idx_vault_items_visibility_collection' });
    await addIdx(qi, 'vault_items', ['visibility', 'updated_at'], { name: 'idx_vault_items_visibility_updated' });
    await addIdx(qi, 'vault_items', ['creator_id'], { name: 'idx_vault_items_creator' });
    await addIdx(qi, 'vault_items', ['collection_id'], { name: 'idx_vault_items_collection' });

    // 4. vault_collections 索引：去 owner，改全局 (parent_id, sort_order)
    await removeIdxIfExists(qi, 'vault_collections', 'idx_vault_collections_owner_parent_sort');
    await addIdx(qi, 'vault_collections', ['parent_id', 'sort_order'], { name: 'idx_vault_collections_parent_sort' });
  } finally {
    await qi.sequelize.query('SET FOREIGN_KEY_CHECKS = 1');
  }
}

export async function down() {
  // 破坏性归属重构不回滚（旧数据已废弃）
}

// ============== 幂等工具 ==============

async function tableExists(qi, table) {
  const [rows] = await qi.sequelize.query('SHOW TABLES LIKE ?', { replacements: [table] });
  return Array.isArray(rows) && rows.length > 0;
}

async function truncateIfExists(qi, table) {
  if (await tableExists(qi, table)) {
    await qi.sequelize.query(`TRUNCATE TABLE \`${table}\``);
  }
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

async function changeColumnIfExists(qi, table, column, definition) {
  if (await columnExists(qi, table, column)) {
    await qi.changeColumn(table, column, definition);
  }
}

async function indexExists(qi, table, name) {
  const [rows] = await qi.sequelize.query(
    'SELECT INDEX_NAME FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?',
    { replacements: [table, name] }
  );
  return Array.isArray(rows) && rows.length > 0;
}

async function addIdx(qi, table, fields, options) {
  if (!(await indexExists(qi, table, options.name))) {
    await qi.addIndex(table, fields, options);
  }
}

async function removeIdxIfExists(qi, table, name) {
  if (await indexExists(qi, table, name)) {
    await qi.removeIndex(table, name);
  }
}

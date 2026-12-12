/**
 * 迁移：vault_files 放开「一个 role 至多一个文件」
 *
 * 旧约束是唯一索引 `uk_vault_files_item_role (item_id, role)`：同 role 再传只能覆盖。
 * 现在一个 role 允许多个文件，顺序用自增主键 `id`（上传先后即展示顺序，第一张是主图），
 * 所以把唯一索引换成同名不同前缀的非唯一索引 `idx_vault_files_item_role (item_id, role, id)`。
 *
 * 幂等设计：先 `showIndex` 判存在再删；建索引用 `addIndexIfNotExists` 吞掉
 * `Duplicate key name`。up / down 都可以重复执行。
 *
 * 🔴 顺序铁律：**先建新索引，再删旧索引**。`uk_vault_files_item_role` 的首列是
 *    `item_id`，它同时充当 `vault_files.item_id` 外键的支撑索引；先删会被 MySQL 直接
 *    拒绝（`ER_DROP_INDEX_FK: Cannot drop index ... needed in a foreign key constraint`），
 *    迁移跑到一半就停在删索引这一步。新索引同样以 `item_id` 打头，建好之后再删旧的，
 *    外键整段时间都有索引可用。down 同理：先重建唯一索引，再删新的非唯一索引。
 *
 * down 必须先**去重**再重建唯一索引 —— 库里已经存在同 (item_id, role) 的多行时，
 * 直接建唯一索引会失败；只保留 id 最小那条（即主图），与 up 的「第一张是主图」口径一致。
 */

export async function up({ queryInterface }) {
  // 1. 先建非唯一索引：同 role 多行按 id 升序取
  await addIndexIfNotExists(queryInterface, 'vault_files', ['item_id', 'role', 'id'], {
    name: 'idx_vault_files_item_role'
  });

  // 2. 再删旧的唯一索引（存在才删；此时外键已有新索引支撑）
  await dropIndexIfExists(queryInterface, 'vault_files', 'uk_vault_files_item_role');
}

export async function down({ queryInterface }) {
  // 1. 先去重：同 (item_id, role) 只留 id 最小的一条，否则重建唯一索引会失败
  await queryInterface.sequelize.query(
    'DELETE f1 FROM vault_files f1 JOIN vault_files f2 ' +
      'ON f1.item_id = f2.item_id AND f1.role = f2.role AND f1.id > f2.id'
  );

  // 2. 先重建唯一索引，再删新的非唯一索引（同上：删之前必须已有别的索引支撑外键）
  await addIndexIfNotExists(queryInterface, 'vault_files', ['item_id', 'role'], {
    unique: true,
    name: 'uk_vault_files_item_role'
  });
  await dropIndexIfExists(queryInterface, 'vault_files', 'idx_vault_files_item_role');
}

// ============== 幂等工具函数（与 migrations/README.md 模板一致，文件内联） ==============

/**
 * 幂等加索引：索引已存在时跳过（Duplicate key name）
 */
async function addIndexIfNotExists(queryInterface, tableName, columns, options = {}) {
  try {
    await queryInterface.addIndex(tableName, columns, options);
  } catch (err) {
    if (!err.message.includes('Duplicate key name')) throw err;
  }
}

/**
 * 幂等删索引：索引不存在时跳过
 */
async function dropIndexIfExists(queryInterface, tableName, indexName) {
  const indexes = await queryInterface.showIndex(tableName);
  const exists = (indexes || []).some(index => index.name === indexName);
  if (exists) await queryInterface.removeIndex(tableName, indexName);
}

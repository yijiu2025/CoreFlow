/**
 * 迁移：创建藏宝阁（vault）三张表
 * 包含：vault_collections, vault_items, vault_files
 * 幂等设计：表已存在时跳过建表，索引已存在时跳过建索引，down 也允许重复执行
 *
 * 建表顺序按外键依赖：集合（items.collection_id 指向它）→ 条目 → 文件（指向条目）。
 * down 按逆序 drop，先删子表，避免残留外键。
 *
 * 列定义依据 `src/app/vault/docs/architecture.md` §2。索引名与
 * `src/models/vault/*.js` 的 `indexes` 选项**同名**，sync 与 migrate 两条路不会各建一套。
 */

export async function up({ queryInterface, Sequelize }) {
  // 1. 集合树：先建，vault_items.collection_id 要引用它
  await createTableIfNotExists(queryInterface, 'vault_collections', {
    id: { type: Sequelize.BIGINT.UNSIGNED, primaryKey: true, autoIncrement: true, comment: '主键' },
    owner_id: { type: Sequelize.BIGINT.UNSIGNED, allowNull: false, comment: '归属用户 user.id' },
    parent_id: {
      type: Sequelize.BIGINT.UNSIGNED,
      allowNull: true,
      comment: '父集合 id（null = 根节点）',
      references: { model: 'vault_collections', key: 'id' },
      onDelete: 'SET NULL',
      onUpdate: 'CASCADE'
    },
    name: { type: Sequelize.STRING(100), allowNull: false, comment: '集合名（同级唯一由 service 校验）' },
    description: { type: Sequelize.STRING(500), allowNull: true, comment: '集合说明' },
    depth: { type: Sequelize.TINYINT, allowNull: false, defaultValue: 0, comment: '层级 0/1/2，最多三层' },
    sort_order: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0, comment: '同级展示顺序' },
    item_count: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0, comment: '冗余：直接包含的条目数' },
    created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
    updated_at: {
      type: Sequelize.DATE,
      allowNull: false,
      defaultValue: Sequelize.literal('CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP')
    }
  });

  await addIndexIfNotExists(queryInterface, 'vault_collections', ['owner_id', 'parent_id', 'sort_order'], {
    name: 'idx_vault_collections_owner_parent_sort'
  });

  // 2. 条目：元数据先落库（两阶段写入的第一步），所以 kind/status/visibility 都有默认值约束
  await createTableIfNotExists(queryInterface, 'vault_items', {
    id: { type: Sequelize.BIGINT.UNSIGNED, primaryKey: true, autoIncrement: true, comment: '主键' },
    public_id: { type: Sequelize.STRING(16), allowNull: false, comment: '对外标识（不暴露自增 id）' },
    owner_id: { type: Sequelize.BIGINT.UNSIGNED, allowNull: false, comment: '归属用户 user.id' },
    kind: { type: Sequelize.STRING(24), allowNull: false, comment: '品类闭集（9 个），见 app/vault/utils/kind.js' },
    title: { type: Sequelize.STRING(200), allowNull: false, comment: '标题' },
    summary: { type: Sequelize.TEXT, allowNull: true, comment: '一句话介绍（AI 判断是否可用的主要依据）' },
    collection_id: {
      type: Sequelize.BIGINT.UNSIGNED,
      allowNull: true,
      comment: '所属集合 vault_collections.id',
      references: { model: 'vault_collections', key: 'id' },
      onDelete: 'SET NULL',
      onUpdate: 'CASCADE'
    },
    tags: { type: Sequelize.JSON, allowNull: true, comment: '开放标签 string[]' },
    meta: { type: Sequelize.JSON, allowNull: true, comment: 'kind 专属字段（vars/tokens/turnaround/episodes…）' },
    visibility: {
      type: Sequelize.STRING(16),
      allowNull: false,
      defaultValue: 'private',
      comment: 'private | public'
    },
    status: {
      type: Sequelize.STRING(16),
      allowNull: false,
      defaultValue: 'draft',
      comment: 'draft | ready | archived'
    },
    file_count: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0, comment: '冗余：文件数' },
    total_bytes: { type: Sequelize.BIGINT, allowNull: false, defaultValue: 0, comment: '冗余：文件总字节' },
    search_text: { type: Sequelize.TEXT, allowNull: true, comment: 'title+summary+tags+meta 扁平化，供 LIKE' },
    created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
    updated_at: {
      type: Sequelize.DATE,
      allowNull: false,
      defaultValue: Sequelize.literal('CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP')
    }
  });

  await addIndexIfNotExists(queryInterface, 'vault_items', ['public_id'], {
    unique: true,
    name: 'uk_vault_items_public_id'
  });
  await addIndexIfNotExists(queryInterface, 'vault_items', ['owner_id', 'kind'], {
    name: 'idx_vault_items_owner_kind'
  });
  await addIndexIfNotExists(queryInterface, 'vault_items', ['owner_id', 'collection_id'], {
    name: 'idx_vault_items_owner_collection'
  });
  await addIndexIfNotExists(queryInterface, 'vault_items', ['owner_id', 'updated_at'], {
    name: 'idx_vault_items_owner_updated'
  });

  // 3. 文件：unique(item_id, role) 是「一个 role 至多一个文件」的硬约束
  await createTableIfNotExists(queryInterface, 'vault_files', {
    id: { type: Sequelize.BIGINT.UNSIGNED, primaryKey: true, autoIncrement: true, comment: '主键' },
    item_id: {
      type: Sequelize.BIGINT.UNSIGNED,
      allowNull: false,
      comment: '所属条目 vault_items.id',
      references: { model: 'vault_items', key: 'id' },
      onDelete: 'CASCADE',
      onUpdate: 'CASCADE'
    },
    role: { type: Sequelize.STRING(32), allowNull: false, comment: '文件角色闭集（22 个）' },
    name: { type: Sequelize.STRING(255), allowNull: true, comment: '原文件名（仅展示，不参与盘上路径）' },
    mime: { type: Sequelize.STRING(128), allowNull: false, comment: '服务端嗅探的 MIME，不信客户端' },
    size: { type: Sequelize.BIGINT, allowNull: false, defaultValue: 0, comment: '字节数' },
    sha256: { type: Sequelize.STRING(64), allowNull: false, comment: '内容 sha256（内容寻址 + 去重）' },
    storage_path: { type: Sequelize.STRING(512), allowNull: false, comment: '相对仓库根的存储路径' },
    width: { type: Sequelize.INTEGER, allowNull: true, comment: '像素宽（图片/视频才有）' },
    height: { type: Sequelize.INTEGER, allowNull: true, comment: '像素高（图片/视频才有）' },
    created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
    updated_at: {
      type: Sequelize.DATE,
      allowNull: false,
      defaultValue: Sequelize.literal('CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP')
    }
  });

  await addIndexIfNotExists(queryInterface, 'vault_files', ['item_id', 'role'], {
    unique: true,
    name: 'uk_vault_files_item_role'
  });
}

export async function down({ queryInterface }) {
  // 逆着外键方向删：文件 → 条目 → 集合；每张都判存在，允许半途失败后重跑
  await dropTableIfExists(queryInterface, 'vault_files');
  await dropTableIfExists(queryInterface, 'vault_items');
  await dropTableIfExists(queryInterface, 'vault_collections');
}

// ============== 幂等工具函数（与 migrations/README.md 模板一致，文件内联） ==============

/**
 * 幂等建表：表已存在时跳过
 */
async function createTableIfNotExists(queryInterface, tableName, columns) {
  const [tables] = await queryInterface.sequelize.query('SHOW TABLES');
  const exists = tables.some(t => Object.values(t)[0] === tableName);
  if (!exists) await queryInterface.createTable(tableName, columns);
}

/**
 * 幂等加索引：索引已存在时跳过
 */
async function addIndexIfNotExists(queryInterface, tableName, columns, options = {}) {
  try {
    await queryInterface.addIndex(tableName, columns, options);
  } catch (err) {
    if (!err.message.includes('Duplicate key name')) throw err;
  }
}

/**
 * 幂等删表：表不存在时跳过（down 可重复执行）
 */
async function dropTableIfExists(queryInterface, tableName) {
  const [tables] = await queryInterface.sequelize.query('SHOW TABLES');
  const exists = tables.some(t => Object.values(t)[0] === tableName);
  if (exists) await queryInterface.dropTable(tableName);
}

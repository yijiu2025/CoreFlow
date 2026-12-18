/**
 * 迁移：Vault 模板/积木数据库重构（旧数据废弃，重建 5 张核心表）
 *
 * 设计依据：createDocs/vault-template-block-db-design.md
 *
 * 三层模型：
 *   定义层  vault_blocks / vault_templates
 *   绑定层  vault_template_blocks（模板主动声明绑定哪些积木 + sort_order）
 *   内容层  vault_items / vault_block_values（每条目每积木一份数据）
 *
 * 🔴 破坏性迁移：按用户决策「旧数据废弃、重新开发」，不写数据迁移脚本。
 *    vault_items / vault_templates / vault_blocks 三张旧表 DROP 重建；
 *    新建 vault_template_blocks / vault_block_values。
 *    vault_files.item_id 外键指向 vault_items.id，重建期间用 FOREIGN_KEY_CHECKS=0 绕过。
 *    vault_files 表本身保留（物理文件/鉴权/去重机制继续复用）。
 *
 * 幂等：drop 用 IF EXISTS；建表前 SHOW TABLES 判断。
 *
 * @author yijiu2025
 * @since 2026-12-13
 */

const TABLES = [
  'vault_block_values',
  'vault_template_blocks',
  'vault_items',
  'vault_templates',
  'vault_blocks'
];

export async function up({ queryInterface, Sequelize }) {
  const qi = queryInterface;
  const sequelize = qi.sequelize;

  await sequelize.query('SET FOREIGN_KEY_CHECKS = 0');
  try {
    // 1. 删旧表（逆序：先删引用方）
    for (const table of TABLES) await dropIfExists(qi, table);

    // 2. 积木定义表
    await qi.createTable('vault_blocks', {
      id: col(Sequelize.BIGINT.UNSIGNED, { primaryKey: true, autoIncrement: true, comment: '主键' }),
      code: col(Sequelize.STRING(64), { allowNull: false, comment: '积木编码（小写字母/数字/短横线，2-64）' }),
      name: col(Sequelize.STRING(80), { allowNull: false, comment: '显示名' }),
      description: col(Sequelize.STRING(500), { allowNull: true, defaultValue: '', comment: '说明' }),
      group_id: col(Sequelize.STRING(32), { allowNull: true, comment: '分组 id' }),
      field_schema: col(Sequelize.JSON, { allowNull: false, comment: 'other 的字段契约（类型/必填/长度/枚举/数组上限）' }),
      sample_values: col(Sequelize.JSON, { allowNull: true, comment: '格式参考：符合 field_schema 的示例值' }),
      file_slots: col(Sequelize.JSON, { allowNull: false, comment: '文件槽位声明 [{slot,role,label,mimes,accept,multiple,required}]；role 文件角色/寻址键、mimes MIME 白名单，不含真实文件' }),
      spec_prompt: col(Sequelize.TEXT, { allowNull: true, comment: '生成规范·语义段（只写语义，禁内嵌字段/JSON 示例）' }),
      version: col(Sequelize.INTEGER, { allowNull: false, defaultValue: 1, comment: 'schema 版本，结构变更时递增' }),
      protocol: col(Sequelize.INTEGER, { allowNull: false, defaultValue: 1, comment: '沙箱通信协议版本' }),
      enabled: col(Sequelize.BOOLEAN, { allowNull: false, defaultValue: true, comment: '是否启用' }),
      sort_order: col(Sequelize.INTEGER, { allowNull: false, defaultValue: 100, comment: '排序' }),
      source: col(Sequelize.STRING(16), { allowNull: true, comment: 'builtin / custom' }),
      seed_hash: col(Sequelize.STRING(64), { allowNull: true, comment: '种子内容哈希，判断管理员是否改过' }),
      created_by: auditCol(Sequelize, '创建人 user.id'),
      updated_by: auditCol(Sequelize, '最后修改人 user.id'),
      deleted_by: auditCol(Sequelize, '删除人 user.id'),
      ...timestamps(Sequelize, true)
    });
    await addIdx(qi, 'vault_blocks', ['code'], { unique: true, name: 'uk_vault_blocks_code' });
    await addIdx(qi, 'vault_blocks', ['enabled', 'sort_order'], { name: 'idx_vault_blocks_enabled_sort' });
    await addIdx(qi, 'vault_blocks', ['deleted_at'], { name: 'idx_vault_blocks_deleted' });

    // 3. 模板定义表
    await qi.createTable('vault_templates', {
      id: col(Sequelize.BIGINT.UNSIGNED, { primaryKey: true, autoIncrement: true, comment: '主键' }),
      code: col(Sequelize.STRING(64), { allowNull: false, comment: '模板技术代码（唯一、稳定、供程序引用）' }),
      category: col(Sequelize.STRING(64), { allowNull: false, comment: '类别文字说明（取代 kind，如 网页复刻/提示词/数据集）' }),
      name: col(Sequelize.STRING(80), { allowNull: false, comment: '模板名称' }),
      description: col(Sequelize.STRING(500), { allowNull: true, defaultValue: '', comment: '说明' }),
      tags: col(Sequelize.JSON, { allowNull: true, comment: '标签 string[]（≤20）' }),
      version: col(Sequelize.STRING(32), { allowNull: false, defaultValue: '1.0', comment: '模板版本号' }),
      visibility: col(Sequelize.ENUM('private', 'unlisted', 'public'), { allowNull: false, defaultValue: 'private', comment: '公开与否' }),
      ai_prompt: col(Sequelize.TEXT, { allowNull: true, comment: '模板级语义提示词（各积木规范由 buildGenerationSpec 运行时拼接）' }),
      enabled: col(Sequelize.BOOLEAN, { allowNull: false, defaultValue: true, comment: '是否启用' }),
      sort_order: col(Sequelize.INTEGER, { allowNull: false, defaultValue: 100, comment: '排序' }),
      source: col(Sequelize.STRING(16), { allowNull: true, comment: 'builtin / custom' }),
      seed_hash: col(Sequelize.STRING(64), { allowNull: true, comment: '种子内容哈希' }),
      created_by: auditCol(Sequelize, '创建人 user.id'),
      updated_by: auditCol(Sequelize, '最后修改人 user.id'),
      deleted_by: auditCol(Sequelize, '删除人 user.id'),
      ...timestamps(Sequelize, true)
    });
    await addIdx(qi, 'vault_templates', ['code'], { unique: true, name: 'uk_vault_templates_code' });
    await addIdx(qi, 'vault_templates', ['enabled', 'sort_order'], { name: 'idx_vault_templates_enabled_sort' });
    await addIdx(qi, 'vault_templates', ['deleted_at'], { name: 'idx_vault_templates_deleted' });

    // 4. 模板↔积木绑定表
    await qi.createTable('vault_template_blocks', {
      id: col(Sequelize.BIGINT.UNSIGNED, { primaryKey: true, autoIncrement: true, comment: '主键' }),
      template_id: fkCol(Sequelize, 'vault_templates', '模板 id'),
      block_id: fkCol(Sequelize, 'vault_blocks', '积木 id'),
      sort_order: col(Sequelize.INTEGER, { allowNull: false, defaultValue: 100, comment: '该积木在本模板的显示顺序' }),
      enabled: col(Sequelize.BOOLEAN, { allowNull: false, defaultValue: true, comment: '停用而非删除（有数据的积木位不能删）' }),
      config: col(Sequelize.JSON, { allowNull: true, comment: '模板级覆盖（布局/比例等，不改 field_schema）' }),
      created_by: auditCol(Sequelize, '创建人 user.id'),
      updated_by: auditCol(Sequelize, '最后修改人 user.id'),
      deleted_by: auditCol(Sequelize, '删除人 user.id'),
      ...timestamps(Sequelize, true)
    });
    await addIdx(qi, 'vault_template_blocks', ['template_id', 'block_id'], { unique: true, name: 'uk_vault_template_blocks_tb' });
    await addIdx(qi, 'vault_template_blocks', ['template_id', 'sort_order'], { name: 'idx_vault_template_blocks_sort' });
    await addIdx(qi, 'vault_template_blocks', ['deleted_at'], { name: 'idx_vault_template_blocks_deleted' });

    // 5. 内容条目表（status 删除，archived 语义并入 deleted_at）
    await qi.createTable('vault_items', {
      id: col(Sequelize.BIGINT.UNSIGNED, { primaryKey: true, autoIncrement: true, comment: '主键（内部用）' }),
      public_id: col(Sequelize.STRING(16), { allowNull: false, comment: '对外标识（随机短 id）' }),
      owner_id: col(Sequelize.BIGINT.UNSIGNED, { allowNull: false, comment: '归属用户 user.id' }),
      template_id: fkCol(Sequelize, 'vault_templates', '选用的模板（类别唯一来源）'),
      title: col(Sequelize.STRING(200), { allowNull: false, comment: '标题' }),
      summary: col(Sequelize.TEXT, { allowNull: true, comment: '一句话介绍' }),
      tags: col(Sequelize.JSON, { allowNull: true, comment: '开放标签 string[]' }),
      collection_id: {
        type: Sequelize.BIGINT.UNSIGNED,
        allowNull: true,
        comment: '所属集合 vault_collections.id',
        references: { model: 'vault_collections', key: 'id' },
        onDelete: 'SET NULL',
        onUpdate: 'CASCADE'
      },
      visibility: col(Sequelize.ENUM('private', 'unlisted', 'public'), { allowNull: false, defaultValue: 'private', comment: 'private/unlisted/public' }),
      search_text: col(Sequelize.TEXT, { allowNull: true, comment: 'title+summary+tags+白名单文本字段 扁平化，供 LIKE' }),
      file_count: col(Sequelize.INTEGER, { allowNull: false, defaultValue: 0, comment: '冗余：文件数' }),
      total_bytes: col(Sequelize.BIGINT, { allowNull: false, defaultValue: 0, comment: '冗余：文件总字节' }),
      access_count: col(Sequelize.INTEGER.UNSIGNED, { allowNull: false, defaultValue: 0, comment: '访问量' }),
      created_by: auditCol(Sequelize, '创建人 user.id'),
      updated_by: auditCol(Sequelize, '最后修改人 user.id'),
      deleted_by: auditCol(Sequelize, '删除人 user.id'),
      ...timestamps(Sequelize, true)
    });
    await addIdx(qi, 'vault_items', ['public_id'], { unique: true, name: 'uk_vault_items_public_id' });
    await addIdx(qi, 'vault_items', ['owner_id', 'template_id'], { name: 'idx_vault_items_owner_template' });
    // 🔴 分类下钻热查询：按集合筛条目（点一级分类展开子树时用），不可省
    await addIdx(qi, 'vault_items', ['owner_id', 'collection_id'], { name: 'idx_vault_items_owner_collection' });
    await addIdx(qi, 'vault_items', ['owner_id', 'updated_at'], { name: 'idx_vault_items_owner_updated' });
    await addIdx(qi, 'vault_items', ['deleted_at'], { name: 'idx_vault_items_deleted' });

    // 6. 积木实例数据表（每条目每积木一份）
    await qi.createTable('vault_block_values', {
      id: col(Sequelize.BIGINT.UNSIGNED, { primaryKey: true, autoIncrement: true, comment: '主键' }),
      item_id: fkCol(Sequelize, 'vault_items', '属于哪条内容'),
      template_block_id: fkCol(Sequelize, 'vault_template_blocks', '对应模板里的积木位（隐含模板+积木）'),
      other: col(Sequelize.JSON, { allowNull: false, comment: '结构化字段数据，按 blocks.field_schema 校验' }),
      files: col(Sequelize.JSON, { allowNull: false, comment: '文件槽位引用 [{slot,role,index,name,mime,size,url}]；url 服务端生成' }),
      enabled: col(Sequelize.BOOLEAN, { allowNull: false, defaultValue: true, comment: '是否启用' }),
      created_by: auditCol(Sequelize, '创建人 user.id'),
      updated_by: auditCol(Sequelize, '最后修改人 user.id'),
      deleted_by: auditCol(Sequelize, '删除人 user.id'),
      ...timestamps(Sequelize, true)
    });
    await addIdx(qi, 'vault_block_values', ['item_id', 'template_block_id'], { unique: true, name: 'uk_vault_block_values_item_tb' });
    await addIdx(qi, 'vault_block_values', ['item_id'], { name: 'idx_vault_block_values_item' });
    await addIdx(qi, 'vault_block_values', ['deleted_at'], { name: 'idx_vault_block_values_deleted' });
  } finally {
    await sequelize.query('SET FOREIGN_KEY_CHECKS = 1');
  }
}

export async function down({ queryInterface }) {
  const qi = queryInterface;
  await qi.sequelize.query('SET FOREIGN_KEY_CHECKS = 0');
  try {
    for (const table of TABLES) await dropIfExists(qi, table);
  } finally {
    await qi.sequelize.query('SET FOREIGN_KEY_CHECKS = 1');
  }
}

// ===== 工具 =====

function col(type, options) {
  return { type, ...options };
}

function auditCol(Sequelize, comment) {
  return { type: Sequelize.BIGINT.UNSIGNED, allowNull: true, comment };
}

function fkCol(Sequelize, model, comment) {
  return {
    type: Sequelize.BIGINT.UNSIGNED,
    allowNull: false,
    comment,
    references: { model, key: 'id' },
    onDelete: 'CASCADE',
    onUpdate: 'CASCADE'
  };
}

function timestamps(Sequelize, withDeleted) {
  const out = {
    created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
    updated_at: {
      type: Sequelize.DATE,
      allowNull: false,
      defaultValue: Sequelize.literal('CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP')
    }
  };
  if (withDeleted) out.deleted_at = { type: Sequelize.DATE, allowNull: true, comment: '软删时间；null=未删除。归档语义并入此列' };
  return out;
}

async function addIdx(qi, table, fields, options) {
  try {
    await qi.addIndex(table, fields, options);
  } catch (err) {
    if (!/Duplicate key name|already exists/i.test(err.message)) throw err;
  }
}

async function dropIfExists(qi, table) {
  const [rows] = await qi.sequelize.query('SHOW TABLES LIKE ?', { replacements: [table] });
  if (rows.length) await qi.dropTable(table);
}

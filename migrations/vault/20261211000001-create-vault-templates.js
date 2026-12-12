/**
 * 迁移：创建藏宝阁模板表 vault_templates
 *
 * 模板把"新增内容长什么样 / 需要哪些文件槽位 / 联动哪些 meta 规则"声明化：
 * 内置文件（`src/app/vault/templates/*.template.json`）与本表合并后对外提供，
 * 建表失败或未迁移时内置模板依然可用；迁移完成后支持在线新建、导入、启停与覆写。
 *
 * 幂等设计：表/索引已存在时跳过，down 允许重复执行。
 */

export async function up({ queryInterface, Sequelize }) {
  await createTableIfNotExists(queryInterface, 'vault_templates', {
    id: { type: Sequelize.BIGINT.UNSIGNED, primaryKey: true, autoIncrement: true, comment: '主键' },
    code: { type: Sequelize.STRING(64), allowNull: false, comment: '模板唯一编码（小写字母/数字/短横线）' },
    kind: { type: Sequelize.STRING(24), allowNull: false, comment: '绑定的品类闭集（app/vault/utils/kind.js）' },
    name: { type: Sequelize.STRING(80), allowNull: false, comment: '模板显示名称' },
    description: { type: Sequelize.STRING(500), allowNull: true, defaultValue: '', comment: '模板说明' },
    slots: { type: Sequelize.JSON, allowNull: false, comment: '文件/专属字段槽位定义数组' },
    meta_fields: { type: Sequelize.JSON, allowNull: true, comment: '结构化表单字段定义数组' },
    defaults: { type: Sequelize.JSON, allowNull: true, comment: '默认预填（tags/visibility/meta）' },
    detail_sections: { type: Sequelize.JSON, allowNull: true, comment: '详情页启用的展示区块清单' },
    ai_prompt: { type: Sequelize.TEXT, allowNull: true, comment: '给 AI 的生成规范提示词' },
    enabled: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true, comment: '是否启用' },
    sort_order: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0, comment: '排序权重（小的在前）' },
    created_by: { type: Sequelize.BIGINT.UNSIGNED, allowNull: true, comment: '创建人 user.id' },
    updated_by: { type: Sequelize.BIGINT.UNSIGNED, allowNull: true, comment: '最后修改人 user.id' },
    created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
    updated_at: {
      type: Sequelize.DATE,
      allowNull: false,
      defaultValue: Sequelize.literal('CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP')
    }
  });

  await addIndexIfNotExists(queryInterface, 'vault_templates', ['code'], {
    unique: true,
    name: 'uk_vault_templates_code'
  });
  await addIndexIfNotExists(queryInterface, 'vault_templates', ['enabled', 'sort_order'], {
    name: 'idx_vault_templates_enabled_sort'
  });
}

export async function down({ queryInterface }) {
  await dropTableIfExists(queryInterface, 'vault_templates');
}

async function createTableIfNotExists(queryInterface, tableName, columns) {
  const [tables] = await queryInterface.sequelize.query('SHOW TABLES');
  const exists = tables.some(t => Object.values(t)[0] === tableName);
  if (!exists) await queryInterface.createTable(tableName, columns);
}

async function addIndexIfNotExists(queryInterface, tableName, columns, options = {}) {
  try {
    await queryInterface.addIndex(tableName, columns, options);
  } catch (err) {
    if (!err.message.includes('Duplicate key name')) throw err;
  }
}

async function dropTableIfExists(queryInterface, tableName) {
  const [tables] = await queryInterface.sequelize.query('SHOW TABLES');
  const exists = tables.some(t => Object.values(t)[0] === tableName);
  if (exists) await queryInterface.dropTable(tableName);
}

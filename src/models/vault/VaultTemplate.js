/**
 * 藏宝阁模板模型（vault_templates）—— 定义层
 *
 * 一行 = 一个内容结构模板：声明类别、身份/发布信息、AI 语义提示词。
 * 模板通过 VaultTemplateBlock（关联表）主动声明绑定哪些积木 + 顺序。
 * 🔴 模板表不存 UI（editor_ui/display_ui 已删除）：展示层归前端积木注册表，
 *    模板级布局差异走 vault_template_blocks.config。
 *
 * 设计依据：createDocs/vault-template-block-db-design.md §1.2
 *
 * JSON 列在 get/set 归一（历史/驱动可能返回字符串）。
 *
 * @author yijiu2025
 * @since 2026-12-13（重构）
 */

function normalizeJsonArray(value) {
  let cur = value;
  for (let i = 0; i < 3 && typeof cur === 'string'; i++) {
    try {
      cur = JSON.parse(cur);
    } catch {
      return [];
    }
  }
  return Array.isArray(cur) ? cur : [];
}

const defineVaultTemplate = (sequelize, DataTypes) => {
  const VaultTemplate = sequelize.define(
    'VaultTemplate',
    {
      id: {
        type: DataTypes.BIGINT.UNSIGNED,
        primaryKey: true,
        autoIncrement: true,
        comment: '主键自增 ID'
      },
      code: {
        type: DataTypes.STRING(64),
        allowNull: false,
        comment: '模板技术代码（唯一、稳定、供程序/接口引用）'
      },
      category: {
        type: DataTypes.STRING(64),
        allowNull: false,
        comment: '类别文字说明（取代 kind，如 网页复刻/提示词/数据集）'
      },
      name: {
        type: DataTypes.STRING(80),
        allowNull: false,
        comment: '模板名称'
      },
      description: {
        type: DataTypes.STRING(500),
        allowNull: true,
        defaultValue: '',
        comment: '说明'
      },
      tags: {
        type: DataTypes.JSON,
        allowNull: true,
        comment: '标签 string[]（≤20）',
        get() {
          return normalizeJsonArray(this.getDataValue('tags'));
        },
        set(value) {
          this.setDataValue('tags', normalizeJsonArray(value));
        }
      },
      version: {
        type: DataTypes.STRING(32),
        allowNull: false,
        defaultValue: '1.0',
        comment: '模板版本号'
      },
      visibility: {
        type: DataTypes.ENUM('private', 'unlisted', 'public'),
        allowNull: false,
        defaultValue: 'private',
        comment: '公开与否（新建条目时可继承）'
      },
      aiPrompt: {
        type: DataTypes.TEXT,
        allowNull: true,
        field: 'ai_prompt',
        comment: '模板级语义提示词；各积木规范由 buildGenerationSpec 运行时按 sort_order 拼接'
      },
      enabled: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true,
        comment: '是否启用'
      },
      sortOrder: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 100,
        field: 'sort_order',
        comment: '排序'
      },
      source: {
        type: DataTypes.STRING(16),
        allowNull: true,
        comment: 'builtin / custom'
      },
      seedHash: {
        type: DataTypes.STRING(64),
        allowNull: true,
        field: 'seed_hash',
        comment: '种子内容哈希'
      },
      createdBy: {
        type: DataTypes.BIGINT.UNSIGNED,
        allowNull: true,
        field: 'created_by',
        comment: '创建人 user.id'
      },
      updatedBy: {
        type: DataTypes.BIGINT.UNSIGNED,
        allowNull: true,
        field: 'updated_by',
        comment: '最后修改人 user.id'
      },
      deletedBy: {
        type: DataTypes.BIGINT.UNSIGNED,
        allowNull: true,
        field: 'deleted_by',
        comment: '删除人 user.id'
      },
      createdAt: {
        type: DataTypes.DATE,
        allowNull: false,
        field: 'created_at',
        comment: '创建时间（timestamps 生成，显式声明便于契约可读）'
      },
      updatedAt: {
        type: DataTypes.DATE,
        allowNull: false,
        field: 'updated_at',
        comment: '最后修改时间（timestamps 生成，显式声明便于契约可读）'
      },
      deletedAt: {
        type: DataTypes.DATE,
        allowNull: true,
        field: 'deleted_at',
        comment: '软删时间；null=未删除。不启用 paranoid'
      }
    },
    {
      tableName: 'vault_templates',
      timestamps: true,
      underscored: true,
      comment: '藏宝阁内容模板（定义层）',
      indexes: [
        { fields: ['code'], unique: true, name: 'uk_vault_templates_code' },
        { fields: ['enabled', 'sortOrder'], name: 'idx_vault_templates_enabled_sort' },
        { fields: ['deletedAt'], name: 'idx_vault_templates_deleted' }
      ]
    }
  );

  VaultTemplate.associate = models => {
    VaultTemplate.hasMany(models.VaultTemplateBlock, {
      as: 'templateBlocks',
      foreignKey: 'templateId'
    });
    VaultTemplate.hasMany(models.VaultItem, {
      as: 'items',
      foreignKey: 'templateId'
    });
  };

  return VaultTemplate;
};

export default defineVaultTemplate;

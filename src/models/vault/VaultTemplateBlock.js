/**
 * 藏宝阁模板↔积木绑定模型（vault_template_blocks）—— 绑定层
 *
 * 一行 = 某模板里的一个积木位。模板通过本表**主动声明**绑定哪些积木 + sort_order；
 * 🔴 有数据的积木位只能 enabled=false 停用，禁止删除（老条目读得到，新条目不再填）。
 *
 * config 只覆盖积木 display 的 ratio/layout 等展示参数，不改 field_schema。
 *
 * 设计依据：createDocs/vault-template-block-db-design.md §1.3
 *
 * @author yijiu2025
 * @since 2026-12-13
 */

function normalizeJsonObject(value) {
  let cur = value;
  for (let i = 0; i < 3 && typeof cur === 'string'; i++) {
    try {
      cur = JSON.parse(cur);
    } catch {
      return {};
    }
  }
  return cur && typeof cur === 'object' && !Array.isArray(cur) ? cur : {};
}

const defineVaultTemplateBlock = (sequelize, DataTypes) => {
  const VaultTemplateBlock = sequelize.define(
    'VaultTemplateBlock',
    {
      id: {
        type: DataTypes.BIGINT.UNSIGNED,
        primaryKey: true,
        autoIncrement: true,
        comment: '主键'
      },
      templateId: {
        type: DataTypes.BIGINT.UNSIGNED,
        allowNull: false,
        field: 'template_id',
        comment: '模板 id',
        references: { model: 'vault_templates', key: 'id' },
        onDelete: 'CASCADE',
        onUpdate: 'CASCADE'
      },
      blockId: {
        type: DataTypes.BIGINT.UNSIGNED,
        allowNull: false,
        field: 'block_id',
        comment: '积木 id',
        references: { model: 'vault_blocks', key: 'id' },
        onDelete: 'CASCADE',
        onUpdate: 'CASCADE'
      },
      sortOrder: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 100,
        field: 'sort_order',
        comment: '该积木在本模板的显示顺序'
      },
      enabled: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true,
        comment: '停用而非删除（有数据的积木位不能删）'
      },
      config: {
        type: DataTypes.JSON,
        allowNull: true,
        comment: '模板级覆盖（布局/比例等，不改 field_schema）',
        get() {
          return normalizeJsonObject(this.getDataValue('config'));
        },
        set(value) {
          this.setDataValue('config', normalizeJsonObject(value));
        }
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
      deletedAt: {
        type: DataTypes.DATE,
        allowNull: true,
        field: 'deleted_at',
        comment: '软删时间；null=未删除。不启用 paranoid'
      }
    },
    {
      tableName: 'vault_template_blocks',
      timestamps: true,
      underscored: true,
      comment: '藏宝阁模板↔积木绑定（绑定层）',
      indexes: [
        { fields: ['templateId', 'blockId'], unique: true, name: 'uk_vault_template_blocks_tb' },
        { fields: ['templateId', 'sortOrder'], name: 'idx_vault_template_blocks_sort' },
        { fields: ['deletedAt'], name: 'idx_vault_template_blocks_deleted' }
      ]
    }
  );

  VaultTemplateBlock.associate = models => {
    VaultTemplateBlock.belongsTo(models.VaultTemplate, {
      as: 'template',
      foreignKey: 'templateId'
    });
    VaultTemplateBlock.belongsTo(models.VaultBlock, {
      as: 'block',
      foreignKey: 'blockId'
    });
    VaultTemplateBlock.hasMany(models.VaultBlockValue, {
      as: 'blockValues',
      foreignKey: 'templateBlockId'
    });
  };

  return VaultTemplateBlock;
};

export default defineVaultTemplateBlock;

/**
 * 藏宝阁积木实例数据模型（vault_block_values）—— 内容层
 *
 * 一行 = 某条内容里某个积木位的数据。唯一键 (item_id, template_block_id)
 * 保证同一条目同一积木位只有一份数据，不同条目互不串数据。
 *
 * 🔴 other 按 vault_blocks.field_schema 校验（白名单/原型污染/类型/上限/version）；
 *    files 只存槽位引用，真实文件仍在 vault_files，url 由服务端生成。
 *    两者都是 JSON 列，get/set 归一。
 *
 * 设计依据：createDocs/vault-template-block-db-design.md §1.5
 *
 * @author yijiu2025
 * @since 2026-12-13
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

const defineVaultBlockValue = (sequelize, DataTypes) => {
  const VaultBlockValue = sequelize.define(
    'VaultBlockValue',
    {
      id: {
        type: DataTypes.BIGINT.UNSIGNED,
        primaryKey: true,
        autoIncrement: true,
        comment: '主键'
      },
      itemId: {
        type: DataTypes.BIGINT.UNSIGNED,
        allowNull: false,
        field: 'item_id',
        comment: '属于哪条内容',
        references: { model: 'vault_items', key: 'id' },
        onDelete: 'CASCADE',
        onUpdate: 'CASCADE'
      },
      templateBlockId: {
        type: DataTypes.BIGINT.UNSIGNED,
        allowNull: false,
        field: 'template_block_id',
        comment: '对应模板里的积木位（隐含模板+积木）',
        references: { model: 'vault_template_blocks', key: 'id' },
        onDelete: 'CASCADE',
        onUpdate: 'CASCADE'
      },
      other: {
        type: DataTypes.JSON,
        allowNull: false,
        comment: '结构化字段数据，按 blocks.field_schema 校验',
        get() {
          return normalizeJsonObject(this.getDataValue('other'));
        },
        set(value) {
          this.setDataValue('other', normalizeJsonObject(value));
        }
      },
      files: {
        type: DataTypes.JSON,
        allowNull: false,
        comment: '文件槽位引用 [{slot,role,index,name,mime,size,url}]；url 服务端生成',
        get() {
          return normalizeJsonArray(this.getDataValue('files'));
        },
        set(value) {
          this.setDataValue('files', normalizeJsonArray(value));
        }
      },
      enabled: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true,
        comment: '是否启用'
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
      tableName: 'vault_block_values',
      timestamps: true,
      underscored: true,
      comment: '藏宝阁积木实例数据（内容层）',
      indexes: [
        { fields: ['itemId', 'templateBlockId'], unique: true, name: 'uk_vault_block_values_item_tb' },
        { fields: ['itemId'], name: 'idx_vault_block_values_item' },
        { fields: ['deletedAt'], name: 'idx_vault_block_values_deleted' }
      ]
    }
  );

  VaultBlockValue.associate = models => {
    VaultBlockValue.belongsTo(models.VaultItem, {
      as: 'item',
      foreignKey: 'itemId'
    });
    VaultBlockValue.belongsTo(models.VaultTemplateBlock, {
      as: 'templateBlock',
      foreignKey: 'templateBlockId'
    });
  };

  return VaultBlockValue;
};

export default defineVaultBlockValue;

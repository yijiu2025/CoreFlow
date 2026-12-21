/**
 * 藏宝阁条目模型（vault_items）—— 内容层
 *
 * 一行 = 一个资源条目。类别来自 template_id（不再有 kind）；
 * 积木结构化数据在 VaultBlockValue（不再有 meta / slot_contents）；
 * 归档语义并入 deleted_at（不再有 status）。
 *
 * 🔴 归属模型（§11 服务商运营库）：`ownerId` 是**资产归属**——平台（超管），全库统一，
 *    不是"谁建的归谁"；`creatorId` 是**创作者**（审计/署名），可与观看者是同一人。
 *    读取不按 owner 过滤，按 `visibility` + IAM 会员等级分层（见 access.service.js）。
 *
 * 🔴 searchText 是白名单扁平化文本：只收 field_schema 中 searchable!==false
 *    且 type∈{string,text} 的字段值，由 flattenSearchText() 纯函数产出，
 *    与 block_values 同事务更新（见 design §1.4）。
 *
 * 设计依据：createDocs/vault-template-block-db-design.md §1.4
 *
 * JSON 列（tags）在 get/set 归一。
 *
 * @author yijiu2025
 * @since 2026-12-13（重构）
 */

function normalizeTags(value) {
  let cur = value;
  for (let i = 0; i < 3 && typeof cur === 'string'; i++) {
    try {
      cur = JSON.parse(cur);
    } catch {
      return cur
        .split(/[,，\s]+/)
        .map(item => item.trim())
        .filter(Boolean);
    }
  }
  if (!Array.isArray(cur)) return [];
  const cleaned = cur.filter(item => typeof item === 'string').map(item => item.trim());
  return [...new Set(cleaned.filter(Boolean))];
}

const defineVaultItem = (sequelize, DataTypes) => {
  const VaultItem = sequelize.define(
    'VaultItem',
    {
      id: {
        type: DataTypes.BIGINT.UNSIGNED,
        primaryKey: true,
        autoIncrement: true,
        comment: '主键（仅内部用，对外只暴露 publicId）'
      },
      publicId: {
        type: DataTypes.STRING(16),
        allowNull: false,
        field: 'public_id',
        comment: '对外标识（随机短 id）；不暴露自增 id'
      },
      ownerId: {
        type: DataTypes.BIGINT.UNSIGNED,
        allowNull: false,
        field: 'owner_id',
        comment: '资产归属：平台超管 id（运行时取 superadmin），全库统一；不是创建者'
      },
      creatorId: {
        type: DataTypes.BIGINT.UNSIGNED,
        allowNull: true,
        field: 'creator_id',
        comment: '创作者 user.id（审计/署名；null=平台直建）。写入者身份，非资产归属'
      },
      templateId: {
        type: DataTypes.BIGINT.UNSIGNED,
        allowNull: false,
        field: 'template_id',
        comment: '选用的模板（类别唯一来源）',
        references: { model: 'vault_templates', key: 'id' },
        onDelete: 'CASCADE',
        onUpdate: 'CASCADE'
      },
      title: {
        type: DataTypes.STRING(200),
        allowNull: false,
        comment: '标题（人看）'
      },
      summary: {
        type: DataTypes.TEXT,
        allowNull: true,
        comment: '一句话介绍'
      },
      tags: {
        type: DataTypes.JSON,
        allowNull: true,
        comment: '开放标签 string[]',
        get() {
          return normalizeTags(this.getDataValue('tags'));
        },
        set(value) {
          this.setDataValue('tags', normalizeTags(value));
        }
      },
      collectionId: {
        type: DataTypes.BIGINT.UNSIGNED,
        allowNull: true,
        field: 'collection_id',
        comment: '所属集合 vault_collections.id；null=未归类',
        references: { model: 'vault_collections', key: 'id' },
        onDelete: 'SET NULL',
        onUpdate: 'CASCADE'
      },
      coverPosition: {
        type: DataTypes.STRING(16),
        allowNull: false,
        defaultValue: '',
        field: 'cover_position',
        comment: '封面显示位置与缩放（"X% Y%" 或 "X% Y% Z%"，空 = 居中无缩放）'
      },
      coverType: {
        type: DataTypes.STRING(16),
        allowNull: false,
        defaultValue: '',
        field: 'cover_type',
        comment: '封面类型（image=图片文件 / url=图片外链 / html=自包含 HTML；空=未设置）'
      },
      visibility: {
        type: DataTypes.ENUM('public', 'vip_only', 'admin_only'),
        allowNull: false,
        defaultValue: 'public',
        comment: '可见性分层：public=全员 / vip_only=vip+admin / admin_only=仅超管（IAM 实时判）'
      },
      searchText: {
        type: DataTypes.TEXT,
        allowNull: true,
        field: 'search_text',
        comment: '白名单扁平化文本（title+summary+tags+积木文本字段），供 LIKE 检索'
      },
      reviewStatus: {
        type: DataTypes.STRING(16),
        allowNull: false,
        defaultValue: 'pending',
        field: 'review_status',
        comment: '审核状态：pending=待审核 / approved=已通过 / rejected=已驳回'
      },
      reviewNote: {
        type: DataTypes.STRING(500),
        allowNull: false,
        defaultValue: '',
        field: 'review_note',
        comment: '审核意见（驳回原因 / 备注）'
      },
      reviewedBy: {
        type: DataTypes.BIGINT.UNSIGNED,
        allowNull: true,
        field: 'reviewed_by',
        comment: '审核人 user.id'
      },
      reviewedAt: {
        type: DataTypes.DATE,
        allowNull: true,
        field: 'reviewed_at',
        comment: '审核时间'
      },
      fileCount: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0,
        field: 'file_count',
        comment: '冗余：文件数'
      },
      totalBytes: {
        type: DataTypes.BIGINT,
        allowNull: false,
        defaultValue: 0,
        field: 'total_bytes',
        comment: '冗余：文件总字节'
      },
      accessCount: {
        type: DataTypes.INTEGER.UNSIGNED,
        allowNull: false,
        defaultValue: 0,
        field: 'access_count',
        comment: '访问量：详情被读取一次 +1'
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
        comment: '软删时间；null=未删除。归档语义并入此列（设=归档，清空=恢复）'
      }
    },
    {
      tableName: 'vault_items',
      timestamps: true,
      underscored: true,
      comment: '藏宝阁资源条目（内容层）',
      indexes: [
        { fields: ['publicId'], unique: true, name: 'uk_vault_items_public_id' },
        // §11：读取按可见性分层 + 分类下钻，owner 过滤已废弃
        { fields: ['visibility', 'collectionId'], name: 'idx_vault_items_visibility_collection' },
        { fields: ['visibility', 'updatedAt'], name: 'idx_vault_items_visibility_updated' },
        { fields: ['creatorId'], name: 'idx_vault_items_creator' },
        { fields: ['collectionId'], name: 'idx_vault_items_collection' },
        { fields: ['deletedAt'], name: 'idx_vault_items_deleted' }
      ]
    }
  );

  VaultItem.associate = models => {
    VaultItem.belongsTo(models.VaultTemplate, {
      as: 'template',
      foreignKey: 'templateId'
    });
    VaultItem.hasMany(models.VaultBlockValue, {
      as: 'blockValues',
      foreignKey: 'itemId'
    });
  };

  return VaultItem;
};

export default defineVaultItem;

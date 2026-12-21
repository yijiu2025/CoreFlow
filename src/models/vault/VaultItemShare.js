/**
 * 藏宝阁匿名只读分享链接模型（vault_item_shares）
 *
 * 一条记录 = 某个条目的一条只读分享能力。安全约束：
 *   · 只存 token 的 sha256（token_hash），明文只在创建响应中返回一次；
 *   · 过期（expires_at）或撤销（revoked_at）后立即失效；
 *   · 只授予「读该条目 + 该条目文件 + 导出」权限，不授予任何写权限。
 *
 * @author yijiu2025
 * @since 2026-12-21
 */
const defineVaultItemShare = (sequelize, DataTypes) => {
  const VaultItemShare = sequelize.define(
    'VaultItemShare',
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
        comment: '所属条目 vault_items.id'
      },
      tokenHash: {
        type: DataTypes.CHAR(64),
        allowNull: false,
        field: 'token_hash',
        comment: '分享 token 的 sha256（不存明文）'
      },
      tokenPrefix: {
        type: DataTypes.STRING(12),
        allowNull: false,
        defaultValue: '',
        field: 'token_prefix',
        comment: '分享 token 前 8 位（列表展示用）'
      },
      label: {
        type: DataTypes.STRING(100),
        allowNull: false,
        defaultValue: '',
        comment: '分享备注'
      },
      createdBy: {
        type: DataTypes.BIGINT.UNSIGNED,
        allowNull: true,
        field: 'created_by',
        comment: '创建人 user.id'
      },
      expiresAt: {
        type: DataTypes.DATE,
        allowNull: true,
        field: 'expires_at',
        comment: '过期时间；null=永久有效'
      },
      revokedAt: {
        type: DataTypes.DATE,
        allowNull: true,
        field: 'revoked_at',
        comment: '撤销时间；null=有效'
      },
      accessCount: {
        type: DataTypes.INTEGER.UNSIGNED,
        allowNull: false,
        defaultValue: 0,
        field: 'access_count',
        comment: '访问次数'
      }
    },
    {
      tableName: 'vault_item_shares',
      timestamps: true,
      underscored: true,
      comment: '藏宝阁匿名只读分享链接',
      indexes: [
        { fields: ['tokenHash'], unique: true, name: 'uk_vault_item_shares_token_hash' },
        { fields: ['itemId'], name: 'idx_vault_item_shares_item' },
        { fields: ['expiresAt'], name: 'idx_vault_item_shares_expires' }
      ]
    }
  );

  return VaultItemShare;
};

export default defineVaultItemShare;

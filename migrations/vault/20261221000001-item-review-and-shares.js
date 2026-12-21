/**
 * 迁移：藏宝阁条目审核字段 + 只读分享链接表
 *
 * 1. `vault_items` 增加审核列：
 *      review_status  pending / approved / rejected
 *      review_note    审核意见
 *      reviewed_by    审核人 user.id
 *      reviewed_at    审核时间
 *    历史数据回填：visibility != 'admin_only' 的视为已通过；admin_only 保持待审核。
 *
 * 2. `vault_item_shares`：匿名只读分享链接（只存 token 的 sha256，不存明文）：
 *      item_id / token_hash / token_prefix / label / created_by / expires_at /
 *      revoked_at / access_count
 *
 * 幂等：列/表存在则跳过；回填只针对 review_status 为空/默认 pending 且非 admin_only 的行。
 *
 * @author yijiu2025
 * @since 2026-12-21
 */
import Sequelize from 'sequelize';

const { DataTypes } = Sequelize;

export async function up({ queryInterface }) {
  const desc = await queryInterface.describeTable('vault_items');

  if (!desc.review_status) {
    await queryInterface.addColumn('vault_items', 'review_status', {
      type: DataTypes.STRING(16),
      allowNull: false,
      defaultValue: 'pending',
      comment: '审核状态：pending=待审核 / approved=已通过 / rejected=已驳回'
    });
  }
  if (!desc.review_note) {
    await queryInterface.addColumn('vault_items', 'review_note', {
      type: DataTypes.STRING(500),
      allowNull: false,
      defaultValue: '',
      comment: '审核意见（驳回原因 / 备注）'
    });
  }
  if (!desc.reviewed_by) {
    await queryInterface.addColumn('vault_items', 'reviewed_by', {
      type: DataTypes.BIGINT.UNSIGNED,
      allowNull: true,
      comment: '审核人 user.id'
    });
  }
  if (!desc.reviewed_at) {
    await queryInterface.addColumn('vault_items', 'reviewed_at', {
      type: DataTypes.DATE,
      allowNull: true,
      comment: '审核时间'
    });
  }

  // 历史数据回填：非 admin_only 的条目视为已通过审核
  await queryInterface.sequelize.query(
    "UPDATE vault_items SET review_status = 'approved' WHERE visibility <> 'admin_only' AND (review_status IS NULL OR review_status = 'pending')"
  );

  const [tables] = await queryInterface.sequelize.query("SHOW TABLES LIKE 'vault_item_shares'");
  if (!Array.isArray(tables) || tables.length === 0) {
    await queryInterface.createTable('vault_item_shares', {
      id: {
        type: DataTypes.BIGINT.UNSIGNED,
        primaryKey: true,
        autoIncrement: true,
        comment: '主键'
      },
      item_id: {
        type: DataTypes.BIGINT.UNSIGNED,
        allowNull: false,
        comment: '所属条目 vault_items.id'
      },
      token_hash: {
        type: DataTypes.CHAR(64),
        allowNull: false,
        comment: '分享 token 的 sha256（不存明文）'
      },
      token_prefix: {
        type: DataTypes.STRING(12),
        allowNull: false,
        defaultValue: '',
        comment: '分享 token 前 8 位（列表展示用）'
      },
      label: {
        type: DataTypes.STRING(100),
        allowNull: false,
        defaultValue: '',
        comment: '分享备注（给创建者自己看）'
      },
      created_by: {
        type: DataTypes.BIGINT.UNSIGNED,
        allowNull: true,
        comment: '创建人 user.id'
      },
      expires_at: {
        type: DataTypes.DATE,
        allowNull: true,
        comment: '过期时间；null=永久有效'
      },
      revoked_at: {
        type: DataTypes.DATE,
        allowNull: true,
        comment: '撤销时间；null=有效'
      },
      access_count: {
        type: DataTypes.INTEGER.UNSIGNED,
        allowNull: false,
        defaultValue: 0,
        comment: '访问次数'
      },
      created_at: {
        type: DataTypes.DATE,
        allowNull: false
      },
      updated_at: {
        type: DataTypes.DATE,
        allowNull: false
      }
    });
    await queryInterface.addIndex('vault_item_shares', ['token_hash'], {
      unique: true,
      name: 'uk_vault_item_shares_token_hash'
    });
    await queryInterface.addIndex('vault_item_shares', ['item_id'], {
      name: 'idx_vault_item_shares_item'
    });
    await queryInterface.addIndex('vault_item_shares', ['expires_at'], {
      name: 'idx_vault_item_shares_expires'
    });
  }
}

export async function down({ queryInterface }) {
  const desc = await queryInterface.describeTable('vault_items');
  for (const column of ['review_status', 'review_note', 'reviewed_by', 'reviewed_at']) {
    if (desc[column]) await queryInterface.removeColumn('vault_items', column);
  }
  const [tables] = await queryInterface.sequelize.query("SHOW TABLES LIKE 'vault_item_shares'");
  if (Array.isArray(tables) && tables.length > 0) {
    await queryInterface.dropTable('vault_item_shares');
  }
}

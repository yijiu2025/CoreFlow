/**
 * 迁移：拆掉库概览快照的多余列 + 删除访问日表
 *
 * 背景（2026-12-16）：`/catalog` 已收敛为「只返回状态 totals」的接口，
 * 快照只保留 `totals` 三档计数与 `builtAt`；模板名录改由 `/templates` 承载，
 * 集合树与按角色可见的条目计数改由 `/collections` 实时聚合；`featured` / `access7d`
 * 已无消费方，`POST /access` 与内存缓冲 `access-buffer` 已删除，`vault_access_daily`
 * 表不再写入也不再读取。
 *
 *   · vault_catalog_snapshot：删 `templates` / `collection_stats` / `featured` 三列
 *   · vault_access_daily：整表删除（历史分桶数据已无消费方）
 *
 * 幂等：先 describeTable / tableExists，重复执行安全。down 重建列与表
 * （历史数据已丢弃，不回填）。
 */

const SNAPSHOT_TABLE = 'vault_catalog_snapshot';
const ACCESS_TABLE = 'vault_access_daily';

async function tableExists(qi, table) {
  const [rows] = await qi.sequelize.query('SHOW TABLES LIKE ?', { replacements: [table] });
  return Array.isArray(rows) && rows.length > 0;
}

export async function up({ queryInterface }) {
  const qi = queryInterface;
  if (await tableExists(qi, SNAPSHOT_TABLE)) {
    const desc = await qi.describeTable(SNAPSHOT_TABLE);
    for (const column of ['templates', 'collection_stats', 'featured']) {
      if (desc[column]) await qi.removeColumn(SNAPSHOT_TABLE, column);
    }
  }
  if (await tableExists(qi, ACCESS_TABLE)) {
    await qi.dropTable(ACCESS_TABLE);
  }
}

export async function down({ queryInterface, Sequelize }) {
  const qi = queryInterface;
  if (await tableExists(qi, SNAPSHOT_TABLE)) {
    const desc = await qi.describeTable(SNAPSHOT_TABLE);
    if (!desc.templates) {
      await qi.addColumn(SNAPSHOT_TABLE, 'templates', {
        type: Sequelize.JSON,
        allowNull: true,
        comment: '[废弃] 模板品类计数（已迁出 /catalog，走 /templates）'
      });
    }
    if (!desc.collection_stats) {
      await qi.addColumn(SNAPSHOT_TABLE, 'collection_stats', {
        type: Sequelize.JSON,
        allowNull: true,
        comment: '[废弃] 集合热度（集合计数走 /collections 实时聚合）'
      });
    }
    if (!desc.featured) {
      await qi.addColumn(SNAPSHOT_TABLE, 'featured', {
        type: Sequelize.JSON,
        allowNull: true,
        comment: '[废弃] 精选推荐（热度排序走 /search?sort=featured）'
      });
    }
  }
  if (!(await tableExists(qi, ACCESS_TABLE))) {
    await qi.createTable(
      ACCESS_TABLE,
      {
        id: {
          type: Sequelize.BIGINT.UNSIGNED,
          primaryKey: true,
          autoIncrement: true,
          comment: '主键'
        },
        target_type: {
          type: Sequelize.ENUM('item', 'collection'),
          allowNull: false,
          comment: '访问目标类型'
        },
        target_id: {
          type: Sequelize.BIGINT.UNSIGNED,
          allowNull: false,
          comment: '目标 id（vault_items.id / vault_collections.id）'
        },
        stat_date: {
          type: Sequelize.DATEONLY,
          allowNull: false,
          comment: '统计日期（UTC 天）：按天分桶，避免逐条明细'
        },
        count: {
          type: Sequelize.INTEGER.UNSIGNED,
          allowNull: false,
          defaultValue: 0,
          comment: '当天累计访问次数'
        },
        created_at: {
          type: Sequelize.DATE,
          allowNull: false,
          defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
          comment: '创建时间'
        },
        updated_at: {
          type: Sequelize.DATE,
          allowNull: false,
          defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
          comment: '更新时间'
        }
      },
      {
        comment: '藏宝阁按天访问计数（历史表，已停用）',
        charset: 'utf8mb4',
        collate: 'utf8mb4_unicode_ci'
      }
    );
    await qi.addConstraint(ACCESS_TABLE, {
      fields: ['target_type', 'target_id', 'stat_date'],
      type: 'unique',
      name: 'uk_vault_access_daily_target_date'
    });
    await qi.addIndex(ACCESS_TABLE, ['stat_date', 'target_type', 'target_id'], {
      name: 'idx_vault_access_daily_date_target'
    });
  }
}

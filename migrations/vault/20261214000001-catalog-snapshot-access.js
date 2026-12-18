/**
 * 迁移：库概览快照 + 按天访问分桶（应对上亿条目）
 *
 * 背景（2026-12-14）：`/catalog` 原实现每次请求都把整张 vault_items 拉到内存数
 * （catalog / countGroupByCollection / recent / tags 三处全表扫）。条目量级到百万/
 * 亿时首屏会超时、爆内存。改为「后台预聚合 + 请求读快照」：
 *
 *   · vault_catalog_snapshot —— 单行 JSON 快照（totals / 品类计数 / 集合热度 / 精选），
 *     由定时任务重算；`/catalog` 只读这一行，O(1)。
 *   · vault_access_daily —— 按 (目标类型, 目标 id, 日期) 分桶的访问计数。访问时先进
 *     进程内存缓冲，定时批量 upsert 到这里；不是「每次点击写一条明细」。
 *     1 亿次访问最多占「目标数 × 天数」行。
 *
 * 访问量口径：
 *   · target_type = 'item' | 'collection'；
 *   · 条目详情原本已用 vault_items.access_count 原子 +1（保留，作为累计总量）；
 *     分桶表另记"近 7 天热度"，供精选与目录热度排序。
 *
 * 🔴 幂等：先判表/列存在；重复执行安全。不改 framework，只在 vault 迁移目录内。
 */

export async function up({ queryInterface, Sequelize }) {
  const qi = queryInterface;

  // 1. 单行快照表
  if (!(await tableExists(qi, 'vault_catalog_snapshot'))) {
    await qi.createTable(
      'vault_catalog_snapshot',
      {
        id: {
          type: Sequelize.TINYINT.UNSIGNED,
          primaryKey: true,
          defaultValue: 1,
          comment: '固定主键 1：全表只有一行快照'
        },
        totals: {
          type: Sequelize.JSON,
          allowNull: false,
          comment: '统计条 {items,files,bytes,unfiled}'
        },
        templates: {
          type: Sequelize.JSON,
          allowNull: false,
          comment: '品类计数 [{id,code,category,name,count}]'
        },
        collection_stats: {
          type: Sequelize.JSON,
          allowNull: false,
          comment: '集合热度 {id: {itemCount, access7d}}（itemCount 为子树合计）'
        },
        featured: {
          type: Sequelize.JSON,
          allowNull: false,
          comment: '精选推荐 {collections:[ids], items:[ids]}（已按规则过滤）'
        },
        built_at: {
          type: Sequelize.DATE,
          allowNull: false,
          comment: '本快照重算完成时间'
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
        comment: '藏宝阁库概览快照（单行，后台定时重算）',
        charset: 'utf8mb4',
        collate: 'utf8mb4_unicode_ci'
      }
    );

    // 初始化一行空快照，保证 /catalog 首次读就有结构
    await qi.bulkInsert(
      'vault_catalog_snapshot',
      [
        {
          id: 1,
          totals: JSON.stringify({ items: 0, files: 0, bytes: 0, unfiled: 0 }),
          templates: JSON.stringify([]),
          collection_stats: JSON.stringify({}),
          featured: JSON.stringify({ collections: [], items: [] }),
          built_at: new Date(),
          created_at: new Date(),
          updated_at: new Date()
        }
      ],
      {}
    );
  }

  // 2. 按天访问分桶表
  if (!(await tableExists(qi, 'vault_access_daily'))) {
    await qi.createTable(
      'vault_access_daily',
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
        comment: '藏宝阁按天访问计数（分桶聚合，非明细流水）',
        charset: 'utf8mb4',
        collate: 'utf8mb4_unicode_ci'
      }
    );

    // 唯一键：同一目标同一天只有一行，刷盘用 ON DUPLICATE KEY UPDATE 累加
    await qi.addConstraint('vault_access_daily', {
      fields: ['target_type', 'target_id', 'stat_date'],
      type: 'unique',
      name: 'uk_vault_access_daily_target_date'
    });
    // 近 7 天热度聚合：按日期范围扫 + 按目标分组
    await qi.addIndex('vault_access_daily', ['stat_date', 'target_type', 'target_id'], {
      name: 'idx_vault_access_daily_date_target'
    });
  }

  // 3. 条目表补索引：按集合下钻 + 按访问量排序（精选），已存在则跳过
  await addIndexIfMissing(qi, 'vault_items', ['collection_id', 'deleted_at'], 'idx_vault_items_collection_deleted');
  await addIndexIfMissing(qi, 'vault_items', ['access_count'], 'idx_vault_items_access_count');
  await addIndexIfMissing(qi, 'vault_items', ['template_id', 'deleted_at'], 'idx_vault_items_template_deleted');
}

export async function down({ queryInterface }) {
  const qi = queryInterface;
  await removeIndexIfExists(qi, 'vault_items', 'idx_vault_items_template_deleted');
  await removeIndexIfExists(qi, 'vault_items', 'idx_vault_items_access_count');
  await removeIndexIfExists(qi, 'vault_items', 'idx_vault_items_collection_deleted');
  if (await tableExists(qi, 'vault_access_daily')) await qi.dropTable('vault_access_daily');
  if (await tableExists(qi, 'vault_catalog_snapshot')) await qi.dropTable('vault_catalog_snapshot');
}

// ============== 幂等工具 ==============

async function tableExists(qi, table) {
  const [rows] = await qi.sequelize.query('SHOW TABLES LIKE ?', { replacements: [table] });
  return Array.isArray(rows) && rows.length > 0;
}

async function indexExists(qi, table, index) {
  const [rows] = await qi.sequelize.query(
    'SELECT INDEX_NAME FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?',
    { replacements: [table, index] }
  );
  return Array.isArray(rows) && rows.length > 0;
}

async function addIndexIfMissing(qi, table, fields, name) {
  if (!(await tableExists(qi, table))) return;
  if (!(await indexExists(qi, table, name))) await qi.addIndex(table, fields, { name });
}

async function removeIndexIfExists(qi, table, name) {
  if ((await tableExists(qi, table)) && (await indexExists(qi, table, name))) await qi.removeIndex(table, name);
}

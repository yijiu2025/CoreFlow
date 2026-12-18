/**
 * 藏宝阁库概览快照模型（vault_catalog_snapshot）
 *
 * 全表**固定一行**（id=1）。`/catalog` 请求只读这一行，O(1)；内容由后台定时任务
 * （src/app/vault/scheduler/catalog-snapshot.js）重算。这是"上亿条目首屏仍秒开"的关键：
 * 统计数字预聚合，请求期不再扫 vault_items 全表。
 *
 * JSON 列 `totals` 形状：{public:{items, unfiled}, vip:{...}, admin:{...}}。
 *
 * @author yijiu2025
 * @since 2026-12-14
 */

function asObject(value, fallback) {
  let cur = value;
  for (let i = 0; i < 3 && typeof cur === 'string'; i++) {
    try {
      cur = JSON.parse(cur);
    } catch {
      return fallback();
    }
  }
  return cur && typeof cur === 'object' && !Array.isArray(cur) ? cur : fallback();
}

const defineVaultCatalogSnapshot = (sequelize, DataTypes) => {
  const VaultCatalogSnapshot = sequelize.define(
    'VaultCatalogSnapshot',
    {
      id: {
        type: DataTypes.TINYINT.UNSIGNED,
        primaryKey: true,
        defaultValue: 1,
        comment: '固定主键 1：全表只有一行快照'
      },
      totals: {
        type: DataTypes.JSON,
        allowNull: false,
        comment: '按可见档位统计条 {public:{items,unfiled}, vip, admin}',
        get() {
          return asObject(this.getDataValue('totals'), () => ({ items: 0, unfiled: 0 }));
        }
      },
      builtAt: {
        type: DataTypes.DATE,
        allowNull: false,
        field: 'built_at',
        comment: '本快照重算完成时间'
      }
    },
    {
      tableName: 'vault_catalog_snapshot',
      timestamps: true,
      underscored: true,
      comment: '藏宝阁库概览快照（单行，后台定时重算）'
    }
  );

  return VaultCatalogSnapshot;
};

export default defineVaultCatalogSnapshot;

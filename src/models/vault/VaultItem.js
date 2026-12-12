/**
 * 藏宝阁条目模型（vault_items）
 *
 * 一行 = 一个资源（一张图 / 一套布局 / 一个模板…）。文件本身在 vault_files，
 * 这里只存**让 AI 读得懂**的元数据 —— 元数据比文件重要：
 * kind 决定校验规则，summary 决定 AI 要不要用它，tags/meta 决定搜不搜得到。
 *
 * 🔴 `tags` / `meta` 是 JSON 列，但本项目 ORM 读出层可能给**字符串**
 *    （历史行还可能是双编码的 `'"[]"'`，同 NoticeTemplate.variables 的坑）。
 *    故两者都挂 `get()` 归一：消费方永远拿到 string[] / plain object，
 *    不再各自 JSON.parse。写入路径照常收对象（Sequelize 负责序列化）。
 *
 * 列定义与索引的唯一依据：`src/app/vault/docs/architecture.md` §2.1。
 *
 * @author yijiu2025
 * @since 2026-12-10
 */

/**
 * tags 列归一：任何存储形态 → 去重去空的 string[]
 *
 * 不是 JSON 时按逗号/空白拆（AI 偶尔把 tags 写成 "暗色,赛博朋克"），
 * 拆不出来就返回空数组 —— 一条脏标签不该让整个 manifest 接口 500。
 *
 * @param {unknown} value 原始值
 * @returns {string[]} 标签数组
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

/**
 * meta 列归一：任何存储形态 → plain object
 *
 * 数组/标量/坏 JSON 一律收敛成 `{}`：meta 是「kind 专属字段的容器」，
 * 形态不对说明写入方搞错了，此时给空对象比抛错更有用（详情页照常能开）。
 *
 * @param {unknown} value 原始值
 * @returns {object} kind 专属字段
 */
function normalizeMeta(value) {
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

/**
 * slotContents 列归一：任何形态 → { [slotKey]: string }
 *
 * 只收字符串值；数字/对象/数组一律丢掉 —— Markdown 槽位只放原文，
 * 脏值进详情会让渲染器拿到非字符串直接抛错。
 * @param {unknown} value 原始值
 * @returns {Record<string, string>} 归一结果
 */
function normalizeSlotContents(value) {
  let cur = value;
  for (let i = 0; i < 3 && typeof cur === 'string'; i++) {
    try {
      cur = JSON.parse(cur);
    } catch {
      return {};
    }
  }
  if (!cur || typeof cur !== 'object' || Array.isArray(cur)) return {};
  const out = {};
  for (const [key, val] of Object.entries(cur)) {
    if (typeof val === 'string' && key.length <= 64) out[key] = val;
  }
  return out;
}

const defineVaultItem = (sequelize, DataTypes) => {
  const VaultItem = sequelize.define(
    'VaultItem',
    {
      id: {
        type: DataTypes.BIGINT.UNSIGNED,
        primaryKey: true,
        autoIncrement: true,
        comment: '主键自增 ID（仅内部用，对外只暴露 public_id）'
      },
      publicId: {
        type: DataTypes.STRING(16),
        allowNull: false,
        field: 'public_id',
        comment: '对外标识（随机短 id）；不暴露自增 id，也就不会泄露库容量'
      },
      ownerId: {
        type: DataTypes.BIGINT.UNSIGNED,
        allowNull: false,
        field: 'owner_id',
        comment: '归属用户 user.id；0 = 系统内置（配合 visibility=public 供匿名读取）'
      },
      kind: {
        type: DataTypes.STRING(24),
        allowNull: false,
        comment: '品类闭集（9 个），取值见 app/vault/utils/kind.js；kind 决定必需 role 与前端渲染分支'
      },
      title: {
        type: DataTypes.STRING(200),
        allowNull: false,
        comment: '标题（人看）'
      },
      summary: {
        type: DataTypes.TEXT,
        allowNull: true,
        comment: '一句话介绍（AI 主要靠它判断要不要用这条资源）'
      },
      collectionId: {
        type: DataTypes.BIGINT.UNSIGNED,
        allowNull: true,
        field: 'collection_id',
        comment: '所属集合 vault_collections.id；null = 未归类'
      },
      tags: {
        type: DataTypes.JSON,
        allowNull: true,
        comment: '开放标签 string[]（模糊检索用）',
        get() {
          // 读出层归一（见文件头注释）：列表卡的 join、searchText 重建都依赖这里是数组
          return normalizeTags(this.getDataValue('tags'));
        },
        set(value) {
          this.setDataValue('tags', normalizeTags(value));
        }
      },
      meta: {
        type: DataTypes.JSON,
        allowNull: true,
        comment: 'kind 专属字段（vars/tokens/turnaround/episodes/polygons…）',
        get() {
          return normalizeMeta(this.getDataValue('meta'));
        },
        set(value) {
          this.setDataValue('meta', normalizeMeta(value));
        }
      },
      slotContents: {
        type: DataTypes.JSON,
        allowNull: true,
        field: 'slot_contents',
        comment: '模板 Markdown 槽位内容（slot.key → 原文）',
        get() {
          return normalizeSlotContents(this.getDataValue('slotContents'));
        },
        set(value) {
          this.setDataValue('slotContents', normalizeSlotContents(value));
        }
      },
      visibility: {
        type: DataTypes.STRING(16),
        allowNull: false,
        defaultValue: 'private',
        comment: 'private（默认，走鉴权接口） | public（额外落 public 副本，允许匿名读）'
      },
      status: {
        type: DataTypes.STRING(16),
        allowNull: false,
        defaultValue: 'draft',
        comment: 'draft（元数据已落、文件未齐） | ready（可直接用） | archived（软删）'
      },
      fileCount: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0,
        field: 'file_count',
        comment: '冗余：文件数（避免 manifest 每行 count(*)）'
      },
      totalBytes: {
        type: DataTypes.BIGINT,
        allowNull: false,
        defaultValue: 0,
        field: 'total_bytes',
        comment: '冗余：文件总字节（配额判断用）'
      },
      accessCount: {
        type: DataTypes.INTEGER.UNSIGNED,
        allowNull: false,
        defaultValue: 0,
        field: 'access_count',
        comment: '访问请求量：详情被读取一次 +1；「精选」按此降序排列'
      },
      searchText: {
        type: DataTypes.TEXT,
        allowNull: true,
        field: 'search_text',
        comment: 'title+summary+tags+meta 扁平化，供 LIKE 检索（MySQL 无全文插件时的唯一可移植做法）'
      }
    },
    {
      tableName: 'vault_items',
      timestamps: true,
      underscored: true,
      comment: '藏宝阁资源条目',
      indexes: [
        {
          // 索引字段用**属性名**：underscored 映射成 public_id / owner_id（同 NoticeEventSubscription）
          fields: ['publicId'],
          unique: true,
          name: 'uk_vault_items_public_id'
        },
        // 品类列表页：owner 自己的某个 kind
        { fields: ['ownerId', 'kind'], name: 'idx_vault_items_owner_kind' },
        // 集合树内条目
        { fields: ['ownerId', 'collectionId'], name: 'idx_vault_items_owner_collection' },
        // 首页「最近更新」+ manifest 全量导出的排序键
        { fields: ['ownerId', 'updatedAt'], name: 'idx_vault_items_owner_updated' }
      ]
    }
  );

  return VaultItem;
};

export default defineVaultItem;

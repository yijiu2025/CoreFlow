/**
 * 藏宝阁集合模型（vault_collections）
 *
 * 分类三轴里的「集合」轴：可建树的主题归类（kind 是闭集、tags 是开放，集合是中间那层）。
 * 树**最多三层**（depth 0/1/2）—— 再深就是在用目录代替标签，检索反而更难。
 *
 * 🔴 同级重名由 service 层校验（架构不建 DB 唯一键：改名/挪动时会与软删行、并发建树打架，
 *    且重名在展示层是可容忍的，不值得为它换一次 500）。depth 与 parentId 的一致性同理归 service。
 *
 * 列定义与索引的唯一依据：`src/app/vault/docs/architecture.md` §2.3。
 *
 * @author yijiu2025
 * @since 2026-12-10
 */
const defineVaultCollection = (sequelize, DataTypes) => {
  const VaultCollection = sequelize.define(
    'VaultCollection',
    {
      id: {
        type: DataTypes.BIGINT.UNSIGNED,
        primaryKey: true,
        autoIncrement: true,
        comment: '主键自增 ID'
      },
      ownerId: {
        type: DataTypes.BIGINT.UNSIGNED,
        allowNull: false,
        field: 'owner_id',
        comment: '归属用户 user.id；每个用户一棵独立的树'
      },
      parentId: {
        type: DataTypes.BIGINT.UNSIGNED,
        allowNull: true,
        field: 'parent_id',
        comment: '父集合 id；null = 根节点'
      },
      name: {
        type: DataTypes.STRING(100),
        allowNull: false,
        comment: '集合名（同级唯一由 service 校验）'
      },
      description: {
        type: DataTypes.STRING(500),
        allowNull: true,
        comment: '集合说明（AI 判断「这个集合装的是什么」的依据）'
      },
      cover: {
        type: DataTypes.STRING(500),
        allowNull: true,
        defaultValue: '',
        comment: '集合封面图 URL（引用条目文件或外链）；空 = 用 coverHtml 或代码生成的流光占位'
      },
      coverHtml: {
        type: DataTypes.TEXT('medium'),
        allowNull: true,
        defaultValue: '',
        field: 'cover_html',
        comment: '集合封面 HTML 片段（内联 CSS/JS，sandbox iframe 渲染）；优先级高于 cover URL'
      },
      docMd: {
        type: DataTypes.TEXT('medium'),
        allowNull: true,
        defaultValue: '',
        field: 'doc_md',
        comment: '集合 Markdown 文档（在线编辑或上传 .md 读成的文本）；查看弹窗内嵌渲染'
      },
      depth: {
        type: DataTypes.TINYINT,
        allowNull: false,
        defaultValue: 0,
        comment: '层级 0/1/2；最多三层，建树时由 service 推导，不接受前端直传'
      },
      sortOrder: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0,
        field: 'sort_order',
        comment: '同级展示顺序（小的在前）'
      },
      itemCount: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0,
        field: 'item_count',
        comment: '冗余：本集合直接包含的条目数（含子集合的不算，避免挪动时全树重算）'
      }
    },
    {
      tableName: 'vault_collections',
      timestamps: true,
      underscored: true,
      comment: '藏宝阁集合树（最多三层）',
      indexes: [
        {
          // 索引字段用**属性名**：underscored 映射成 owner_id / parent_id / sort_order。
          // 一次覆盖「列出某集合的子节点 + 按序展示」这个唯一的热查询
          fields: ['ownerId', 'parentId', 'sortOrder'],
          name: 'idx_vault_collections_owner_parent_sort'
        }
      ]
    }
  );

  return VaultCollection;
};

export default defineVaultCollection;

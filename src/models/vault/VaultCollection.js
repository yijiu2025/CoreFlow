/**
 * 藏宝阁集合模型（vault_collections）
 *
 * 分类三轴里的「集合」轴：可建树的主题归类（kind 是闭集、tags 是开放，集合是中间那层）。
 * 树**层级不设业务上限**（可无限下钻）；`depth` 由父节点推导，只用于展示缩进。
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
        comment:
          '资产归属：平台超管 id（运行时取 superadmin）。分类树全局唯一一棵，所有用户共享只读；仅服务商管理员/授权创作者可维护'
      },
      createdBy: {
        type: DataTypes.BIGINT.UNSIGNED,
        allowNull: true,
        field: 'created_by',
        comment: '创建人 user.id（创作者归属；null=平台/历史数据，仅管理员或集合写码可管理）'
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
        type: DataTypes.TEXT('medium'),
        allowNull: true,
        defaultValue: '',
        comment: '集合封面内容：http(s) URL 或自包含 HTML 片段（sandbox iframe 渲染）；空 = 代码生成流光占位'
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
        comment: '层级（0=顶层；由父节点推导，不接受前端直传）'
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
      comment: '藏宝阁集合树（全局唯一，可无限下钻）',
      indexes: [
        {
          // §11：分类树全局唯一，不再按 owner 过滤；一次覆盖「列出某集合的子节点 + 按序展示」
          fields: ['parentId', 'sortOrder'],
          name: 'idx_vault_collections_parent_sort'
        }
      ]
    }
  );

  return VaultCollection;
};

export default defineVaultCollection;

/**
 * 藏宝阁文件模型（vault_files）
 *
 * 一行 = 一个条目下的一个文件。**一个 role 可以有多个文件**：按自增主键 `id` 升序
 * 排列，上传先后即展示顺序，**第一张是主图**。AI 取文件仍然不用问「该取哪一张」——
 * 不指定就取第一张（主图），要多张才用 `?i=`（按当前列表位置，从 0 起）。
 * 索引 `(item_id, role, id)` 不唯一，只为「按 role 取一组、按 id 排序」服务。
 *
 * 🔴 `mime` 存的是**服务端嗅探结果**（`utils/mime.js` 的 sniffMime），
 *    不是客户端 Content-Type；`storagePath` 由服务端生成，与 `sha256` 绑定，
 *    同一内容重复上传不会堆积文件（见 architecture.md §4 路径规则）。
 *
 * 列定义与索引的唯一依据：`src/app/vault/docs/architecture.md` §2.2。
 *
 * @author yijiu2025
 * @since 2026-12-10
 */
const defineVaultFile = (sequelize, DataTypes) => {
  const VaultFile = sequelize.define(
    'VaultFile',
    {
      id: {
        type: DataTypes.BIGINT.UNSIGNED,
        primaryKey: true,
        autoIncrement: true,
        comment: '主键自增 ID'
      },
      itemId: {
        type: DataTypes.BIGINT.UNSIGNED,
        allowNull: false,
        field: 'item_id',
        comment: '所属条目 vault_items.id'
      },
      role: {
        type: DataTypes.STRING(32),
        allowNull: false,
        comment: '文件角色：预设 22 类或自定义标签（如三视图），见 app/vault/utils/mime.js'
      },
      name: {
        type: DataTypes.STRING(255),
        allowNull: true,
        comment: '原文件名（仅展示与下载时回填 Content-Disposition，不参与盘上路径）'
      },
      mime: {
        type: DataTypes.STRING(128),
        allowNull: false,
        comment: '服务端魔数嗅探结果；不信客户端声明的 Content-Type'
      },
      size: {
        type: DataTypes.BIGINT,
        allowNull: false,
        defaultValue: 0,
        comment: '字节数'
      },
      sha256: {
        type: DataTypes.STRING(64),
        allowNull: false,
        comment: '内容 sha256（16 进制）；内容寻址 + 完整性校验 + 重复上传去重'
      },
      storagePath: {
        type: DataTypes.STRING(512),
        allowNull: false,
        field: 'storage_path',
        comment: '相对仓库根的存储路径：storage/vault/u/<ownerId>/<publicId>/<role>-<sha256 前 8 位>.<ext>'
      },
      width: {
        type: DataTypes.INTEGER,
        allowNull: true,
        comment: '像素宽（图片/视频才有；其它为 null）'
      },
      height: {
        type: DataTypes.INTEGER,
        allowNull: true,
        comment: '像素高（图片/视频才有；其它为 null）'
      }
    },
    {
      tableName: 'vault_files',
      timestamps: true,
      underscored: true,
      comment: '藏宝阁文件（一个 role 可以有多个文件，id 升序即展示顺序）',
      indexes: [
        {
          // 索引字段用**属性名**：underscored 映射成 item_id / role / id。
          // 非唯一：一个 role 允许多行，索引只为「取该 role 的一组并按 id 升序」服务
          fields: ['itemId', 'role', 'id'],
          name: 'idx_vault_files_item_role'
        }
      ]
    }
  );

  return VaultFile;
};

export default defineVaultFile;

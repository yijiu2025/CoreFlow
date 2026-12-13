/**
 * 藏宝阁用户应用内档案模型（vault_user_profiles）
 *
 * 一行 = 一个用户在 vault 应用内的档案，四类内容：
 *   资料展示  displayName / bio / avatarOverride（与共享 User 隔离）
 *   偏好设置  preferences JSON
 *   统计数据  stats JSON（冗余，异步重算）
 *   会员信息  memberTier / memberExpiresAt / quota（IAM 角色展示镜像）
 *
 * 🔴 memberTier 只是展示镜像，权限判定不得读本列，必须走
 *    access.service 实时读 IAM（iam_role / iam_user_role, app_id='vault'）。
 * 🔴 不改共享 User 表：只读其 username/avatar/email 做兜底。
 *
 * 设计依据：createDocs/vault-template-block-db-design.md §10
 *
 * @author yijiu2025
 * @since 2026-12-13
 */

function normalizeJsonObject(value, fallback) {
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

const DEFAULT_PREFERENCES = Object.freeze({
  defaultTemplateCode: '',
  defaultVisibility: 'private',
  pageSize: 20,
  theme: '',
  layout: ''
});

const DEFAULT_STATS = Object.freeze({
  itemCount: 0,
  fileCount: 0,
  totalBytes: 0,
  collectionCount: 0,
  accessCount: 0
});

const defineVaultUserProfile = (sequelize, DataTypes) => {
  const VaultUserProfile = sequelize.define(
    'VaultUserProfile',
    {
      id: {
        type: DataTypes.BIGINT.UNSIGNED,
        primaryKey: true,
        autoIncrement: true,
        comment: '主键'
      },
      userId: {
        type: DataTypes.BIGINT.UNSIGNED,
        allowNull: false,
        field: 'user_id',
        comment: '归属用户 User.id（数字主键，非 uid）'
      },
      displayName: {
        type: DataTypes.STRING(80),
        allowNull: true,
        field: 'display_name',
        comment: 'vault 内展示昵称（与共享 User.username 隔离）'
      },
      bio: {
        type: DataTypes.STRING(500),
        allowNull: true,
        comment: 'vault 内个人简介（不碰共享 User.bio）'
      },
      avatarOverride: {
        type: DataTypes.STRING(500),
        allowNull: true,
        field: 'avatar_override',
        comment: 'vault 内头像覆盖；空 = 用共享 User.avatar'
      },
      preferences: {
        type: DataTypes.JSON,
        allowNull: false,
        comment: '偏好设置',
        get() {
          return { ...DEFAULT_PREFERENCES, ...normalizeJsonObject(this.getDataValue('preferences'), () => ({})) };
        },
        set(value) {
          this.setDataValue(
            'preferences',
            normalizeJsonObject(value, () => ({ ...DEFAULT_PREFERENCES }))
          );
        }
      },
      stats: {
        type: DataTypes.JSON,
        allowNull: false,
        comment: '统计数据（冗余，异步重算）',
        get() {
          return { ...DEFAULT_STATS, ...normalizeJsonObject(this.getDataValue('stats'), () => ({})) };
        },
        set(value) {
          this.setDataValue(
            'stats',
            normalizeJsonObject(value, () => ({ ...DEFAULT_STATS }))
          );
        }
      },
      memberTier: {
        type: DataTypes.STRING(32),
        allowNull: false,
        defaultValue: 'vault_member',
        field: 'member_tier',
        comment: '会员档位 code（IAM 角色展示镜像，非鉴权源）'
      },
      memberExpiresAt: {
        type: DataTypes.DATE,
        allowNull: true,
        field: 'member_expires_at',
        comment: '会员到期时间；null=永久'
      },
      quota: {
        type: DataTypes.JSON,
        allowNull: true,
        comment: '配额上限 {maxItems,maxBytes,maxFiles}；null=不限',
        get() {
          const v = this.getDataValue('quota');
          if (v == null) return null;
          return normalizeJsonObject(v, () => null);
        },
        set(value) {
          this.setDataValue('quota', value == null ? null : normalizeJsonObject(value, () => ({})));
        }
      },
      roleOverride: {
        type: DataTypes.STRING(32),
        allowNull: true,
        field: 'role_override',
        comment: '应用内细粒度角色 editor/reviewer 等；null=无'
      },
      createdAt: {
        type: DataTypes.DATE,
        allowNull: false,
        field: 'created_at',
        comment: '创建时间'
      },
      updatedAt: {
        type: DataTypes.DATE,
        allowNull: false,
        field: 'updated_at',
        comment: '最后修改时间'
      },
      deletedAt: {
        type: DataTypes.DATE,
        allowNull: true,
        field: 'deleted_at',
        comment: '软删时间；null=未删除。不启用 paranoid'
      }
    },
    {
      tableName: 'vault_user_profiles',
      timestamps: true,
      underscored: true,
      comment: '藏宝阁用户应用内档案（与共享 User 隔离）',
      indexes: [
        { fields: ['userId'], unique: true, name: 'uk_vault_user_profiles_user' },
        { fields: ['deletedAt'], name: 'idx_vault_user_profiles_deleted' }
      ]
    }
  );

  return VaultUserProfile;
};

export default defineVaultUserProfile;

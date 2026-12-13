/**
 * 迁移：创建藏宝阁用户应用内档案表 vault_user_profiles
 *
 * 一行 = 一个用户在 vault 应用内的档案（与共享 User 表隔离）：
 *   资料展示  display_name / bio / avatar_override
 *   偏好设置  preferences JSON
 *   统计数据  stats JSON（冗余，异步重算）
 *   会员信息  member_tier / member_expires_at / quota（IAM 角色的展示镜像）
 *   应用内角色 role_override（editor/reviewer 等细粒度补充，默认 null）
 *
 * 🔴 角色真相源仍在 IAM（iam_role / iam_user_role，app_id='vault'）：
 *    member_tier 只是展示镜像，权限判定必须走 access.service 实时读 IAM，
 *    不得直接读本表做鉴权。
 *
 * 🔴 不改共享 User 表：vault 只读其 username/avatar/email 做兜底，
 *    自己的展示内容写本表，避免污染多应用共享表（bio/city/gender 等属别的 app）。
 *
 * 幂等：表/索引已存在时跳过。
 *
 * @author yijiu2025
 * @since 2026-12-13
 */

const TABLE = 'vault_user_profiles';

export async function up({ queryInterface, Sequelize }) {
  const qi = queryInterface;
  const [rows] = await qi.sequelize.query('SHOW TABLES LIKE ?', { replacements: [TABLE] });
  if (rows.length === 0) {
    await qi.createTable(TABLE, {
      id: {
        type: Sequelize.BIGINT.UNSIGNED,
        primaryKey: true,
        autoIncrement: true,
        comment: '主键'
      },
      user_id: {
        type: Sequelize.BIGINT.UNSIGNED,
        allowNull: false,
        comment: '归属用户 User.id（数字主键，非 uid）'
      },
      display_name: { type: Sequelize.STRING(80), allowNull: true, comment: 'vault 内展示昵称（与共享 User.username 隔离）' },
      bio: { type: Sequelize.STRING(500), allowNull: true, comment: 'vault 内个人简介（不碰共享 User.bio）' },
      avatar_override: { type: Sequelize.STRING(500), allowNull: true, comment: 'vault 内头像覆盖；空 = 用共享 User.avatar' },
      preferences: { type: Sequelize.JSON, allowNull: false, comment: '偏好设置 {defaultTemplateCode,defaultVisibility,pageSize,theme,layout,...}' },
      stats: { type: Sequelize.JSON, allowNull: false, comment: '统计数据 {itemCount,fileCount,totalBytes,collectionCount,accessCount}（异步重算）' },
      member_tier: { type: Sequelize.STRING(32), allowNull: false, defaultValue: 'vault_member', comment: '会员档位 code（IAM 角色展示镜像，非鉴权源）' },
      member_expires_at: { type: Sequelize.DATE, allowNull: true, comment: '会员到期时间；null = 永久' },
      quota: { type: Sequelize.JSON, allowNull: true, comment: '配额上限 {maxItems,maxBytes,maxFiles}；null 字段 = 不限' },
      role_override: { type: Sequelize.STRING(32), allowNull: true, comment: '应用内细粒度角色 editor/reviewer 等；null = 无' },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      updated_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP')
      },
      deleted_at: { type: Sequelize.DATE, allowNull: true, comment: '软删时间；null=未删除' }
    });
  }

  await addIndexIfNotExists(qi, TABLE, ['user_id'], { unique: true, name: 'uk_vault_user_profiles_user' });
  await addIndexIfNotExists(qi, TABLE, ['deleted_at'], { name: 'idx_vault_user_profiles_deleted' });
}

export async function down({ queryInterface }) {
  const qi = queryInterface;
  const [rows] = await qi.sequelize.query('SHOW TABLES LIKE ?', { replacements: [TABLE] });
  if (rows.length) await qi.dropTable(TABLE);
}

async function addIndexIfNotExists(qi, table, columns, options = {}) {
  try {
    await qi.addIndex(table, columns, options);
  } catch (err) {
    if (!/Duplicate key name|already exists/i.test(err.message)) throw err;
  }
}

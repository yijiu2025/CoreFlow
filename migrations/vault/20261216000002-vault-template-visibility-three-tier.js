/**
 * 迁移：模板可见性统一为条目同口径三档
 *
 * 背景：`vault_templates.visibility` 仍停留在旧三档
 * `private / unlisted / public`（默认 private），与条目可见性闭集
 * `public / vip_only / admin_only` 混用。本迁移把模板表也收敛到三档。
 *
 * 映射策略（保守收敛，不误放宽）：
 *   · `public`   → 保持 `public`
 *   · `private`  → `admin_only`（最窄合法档）
 *   · `unlisted` → `admin_only`
 *   · 其余未知值 → `admin_only`
 *   · 新默认值   → `public`
 *
 * 🔴 幂等：先查列类型；已是新枚举则跳过；否则先扩枚举（避免严格模式下旧值
 *    无法直接改成新枚举），回填旧值，再收窄为新三档枚举。
 *
 * @author yijiu2025
 * @since 2026-12-16
 */

const TABLE = 'vault_templates';
const COLUMN = 'visibility';
const ENUM_WIDE = ['private', 'unlisted', 'public', 'vip_only', 'admin_only'];
const ENUM_NEW = ['public', 'vip_only', 'admin_only'];
const ENUM_OLD = ['private', 'unlisted', 'public'];

function enumValuesOf(columnType) {
  const matches = String(columnType || '').match(/'([^']+)'/g) || [];
  return matches.map(item => item.slice(1, -1));
}

function sameEnum(actual, expected) {
  return actual.length === expected.length && expected.every(v => actual.includes(v));
}

export async function up({ queryInterface, Sequelize }) {
  const desc = await queryInterface.describeTable(TABLE);
  const col = desc?.[COLUMN];
  if (!col) return;

  const current = enumValuesOf(col.type);
  if (sameEnum(current, ENUM_NEW)) return;

  // 1) 先扩成并集，保证旧值在严格模式下可继续存在
  await queryInterface.changeColumn(TABLE, COLUMN, {
    type: Sequelize.ENUM(...ENUM_WIDE),
    allowNull: false,
    defaultValue: 'public',
    comment: '可见性三档：public / vip_only / admin_only'
  });

  // 2) 旧值保守回填：private / unlisted 及其他未知值统一收窄到 admin_only
  await queryInterface.sequelize.query(
    `UPDATE \`${TABLE}\` SET \`${COLUMN}\` = 'admin_only' WHERE \`${COLUMN}\` NOT IN ('public', 'vip_only', 'admin_only') OR \`${COLUMN}\` IS NULL`
  );

  // 3) 收窄为新三档枚举 + 新默认 public
  await queryInterface.changeColumn(TABLE, COLUMN, {
    type: Sequelize.ENUM(...ENUM_NEW),
    allowNull: false,
    defaultValue: 'public',
    comment: '可见性三档：public / vip_only / admin_only'
  });
}

export async function down({ queryInterface, Sequelize }) {
  const desc = await queryInterface.describeTable(TABLE);
  const col = desc?.[COLUMN];
  if (!col) return;

  const current = enumValuesOf(col.type);
  if (sameEnum(current, ENUM_OLD)) return;

  // 1) 扩成并集
  await queryInterface.changeColumn(TABLE, COLUMN, {
    type: Sequelize.ENUM(...ENUM_WIDE),
    allowNull: false,
    defaultValue: 'private',
    comment: '回退：private / unlisted / public'
  });

  // 2) 反向映射回旧三档
  await queryInterface.sequelize.query(
    `UPDATE \`${TABLE}\` SET \`${COLUMN}\` = 'private' WHERE \`${COLUMN}\` = 'admin_only'`
  );
  await queryInterface.sequelize.query(
    `UPDATE \`${TABLE}\` SET \`${COLUMN}\` = 'unlisted' WHERE \`${COLUMN}\` = 'vip_only'`
  );

  // 3) 收窄回旧枚举
  await queryInterface.changeColumn(TABLE, COLUMN, {
    type: Sequelize.ENUM(...ENUM_OLD),
    allowNull: false,
    defaultValue: 'private',
    comment: 'private/unlisted/public'
  });
}

/**
 * 通知事件路由：渠道 / 语言改多选 + 路由说明（幂等）
 *
 * 背景（2026-11-29）：路由表此前一行 = 事件 × 单渠道 × 单语言。管理员在
 * 「编辑发送路由」弹窗里希望一次选多个渠道、多个语言，表格也只展示被选渠道的图标，
 * 所以把 channel / language 两列改为存 JSON 数组字符串（单值也写成 ["email"]），
 * 并新增 description 存这条路由自己的说明（与事件说明区分）。
 *
 * 幂等策略：
 *   - 列是否存在查 information_schema；列长度不足才 ALTER；
 *   - 回填只处理尚未以 '[' 开头的存量值，重跑不会二次包裹；
 *   - 唯一键 (event_code, channel, language) 保留，只是键值的形态变成 JSON 数组串。
 *
 * @author yijiu2025
 * @since 2026-11-29
 */

const TABLE = 'notice_event_subscriptions';

async function columnInfo(queryInterface, column) {
  const [rows] = await queryInterface.sequelize.query(
    `SELECT COLUMN_TYPE FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = :table AND COLUMN_NAME = :column`,
    { replacements: { table: TABLE, column } }
  );
  return rows[0] || null;
}

/** varchar(32) → varchar(255)：够放 JSON 数组串，又不至于让唯一键超长 */
async function widenColumn(queryInterface, column) {
  const info = await columnInfo(queryInterface, column);
  if (!info) return;
  const type = String(info.COLUMN_TYPE || info.column_type || '').toLowerCase();
  const match = type.match(/^varchar\((\d+)\)/);
  if (match && Number(match[1]) >= 255) return;
  await queryInterface.sequelize.query(
    `ALTER TABLE ${TABLE} MODIFY COLUMN ${column} VARCHAR(255) NOT NULL COMMENT '${column === 'channel' ? '渠道 id 数组（JSON 字符串）' : '语言数组（JSON 字符串）'}'`
  );
}

async function ensureDescription(queryInterface) {
  if (await columnInfo(queryInterface, 'description')) return;
  await queryInterface.sequelize.query(
    `ALTER TABLE ${TABLE} ADD COLUMN description VARCHAR(500) NULL COMMENT '这条路由自己的说明；为空时表格回退显示事件说明' AFTER language`
  );
}

async function backfill(queryInterface, column) {
  await queryInterface.sequelize.query(
    `UPDATE ${TABLE}
        SET ${column} = CONCAT('[', JSON_QUOTE(${column}), ']')
      WHERE ${column} IS NOT NULL AND ${column} <> '' AND LEFT(${column}, 1) <> '['`
  );
}

export async function up({ queryInterface }) {
  await widenColumn(queryInterface, 'channel');
  await widenColumn(queryInterface, 'language');
  await ensureDescription(queryInterface);
  await backfill(queryInterface, 'channel');
  await backfill(queryInterface, 'language');
}

export async function down({ queryInterface }) {
  /* 不做自动回滚：JSON 串拆回单值会丢掉多渠道配置，且唯一键可能撞车。
     如需降级请人工确认后单独写数据修复迁移。 */
  void queryInterface;
}

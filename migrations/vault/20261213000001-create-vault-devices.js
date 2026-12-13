/**
 * 迁移：废弃藏宝阁登录设备镜像表（vault_devices）
 *
 * 早期 vault 自建 `vault_devices` 镜像表存本应用设备。框架层已有完整实现
 * （`session_tokens` 自带 app_id / 唯一键 (user_id,app_id,device_id)，
 * `listDeviceRows({userId,appId})` 原生按应用过滤、`findOwnedDeviceRow` 归属校验、
 * `kickDeviceEverywhere` 三步下线），镜像表完全冗余。
 *
 * 设备数据现统一从框架会话表读取（见 `api/vault/v1/devices.js`），本迁移负责删掉旧表。
 *
 * 🔴 幂等：无论旧库是否建过这张表，执行后都不存在；down 为 no-op（不恢复废弃表）。
 */

export async function up({ queryInterface }) {
  const [tables] = await queryInterface.sequelize.query('SHOW TABLES LIKE \'vault_devices\'');
  if (Array.isArray(tables) && tables.length > 0) {
    await queryInterface.dropTable('vault_devices');
  }
}

export async function down() {
  // 已废弃的镜像表，down 不恢复
}

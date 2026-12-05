import { sequelize } from './src/framework/persistence/db/index.js';
const [rows] = await sequelize.query('SELECT system_key, config FROM guard_configs');
for (const row of rows) {
  const cfg = JSON.parse(row.config);
  const rowsOut = [];
  if ((cfg.allowRoles || []).length) rowsOut.push(`system:${JSON.stringify(cfg.allowRoles)}`);
  for (const [gk, g] of Object.entries(cfg.groups || {})) {
    if ((g.allowRoles || []).length) rowsOut.push(`${gk}:${JSON.stringify(g.allowRoles)}`);
    for (const [ak, a] of Object.entries(g.apis || {})) {
      if ((a.allowRoles || []).length) rowsOut.push(`${gk}/${ak}:${JSON.stringify(a.allowRoles)}`);
    }
  }
  console.log(`${row.system_key.padEnd(12)} ${rowsOut.join(' ') || '(无角色白名单)'}`);
}
await sequelize.close(); process.exit(0);

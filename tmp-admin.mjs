import { sequelize } from './src/framework/persistence/db/index.js';
const [[row]] = await sequelize.query("SELECT config FROM guard_configs WHERE system_key = 'Admin'");
const cfg = JSON.parse(row.config);
console.log('组：', Object.keys(cfg.groups).join(', '));
for (const [gk, g] of Object.entries(cfg.groups)) {
  const hits = Object.entries(g.apis || {}).filter(([, a]) => (a.url || '').includes('/session'));
  if (!hits.length) continue;
  console.log(`\n[${gk}] requireLogin=${g.requireLogin} allowRoles=${JSON.stringify(g.allowRoles)}`);
  for (const [ak, a] of hits) {
    console.log(`  ${a.method.padEnd(6)} ${a.url.padEnd(32)} login=${a.requireLogin} perm=${a.requirePermission ?? '-'} roles=${JSON.stringify(a.allowRoles)}`);
  }
}
await sequelize.close(); process.exit(0);

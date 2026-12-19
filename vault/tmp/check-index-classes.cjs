const fs = require('fs');
const tpl = fs.readFileSync('src/theme/themes/default/standard/item/index.vue','utf8').split('<template>')[1].split('<style')[0];
const cls = new Set();
for (const m of tpl.matchAll(/\bclass="([^"]+)"/g)) m[1].split(/\s+/).forEach(c=>c&&cls.add(c));
for (const m of tpl.matchAll(/:class="([^"]+)"/g)) for (const q of m[1].matchAll(/'([^']+)'/g)) q[1].split(/\s+/).forEach(c=>c&&cls.add(c));
console.log([...cls].sort().join('\n'));

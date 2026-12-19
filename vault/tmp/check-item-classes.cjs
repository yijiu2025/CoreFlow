const fs = require('fs');
const src = fs.readFileSync('src/theme/themes/default/standard/item/ItemEditDialog.vue', 'utf8');
const tpl = src.slice(src.indexOf('<template>'));
const classes = new Set();
for (const m of tpl.matchAll(/\bclass="([^"]+)"/g)) m[1].split(/\s+/).forEach(c => c && classes.add(c));
for (const m of tpl.matchAll(/:class="([^"]+)"/g)) {
  for (const q of m[1].matchAll(/'([^']+)'/g)) q[1].split(/\s+/).forEach(c => c && classes.add(c));
}
const files = ['page','dialog','slots','upload','responsive'].map(n => n + '.css');
const defs = {};
for (const f of files) {
  const css = fs.readFileSync('src/theme/themes/default/standard/item/styles/' + f, 'utf8');
  for (const m of css.matchAll(/\.([a-zA-Z0-9_-]+)/g)) (defs[m[1]] = defs[m[1]] || new Set()).add(f);
}
const main = fs.readFileSync('src/assets/styles/main.css', 'utf8');
const mainDefs = new Set([...main.matchAll(/\.([a-zA-Z0-9_-]+)/g)].map(m => m[1]));
const rows = [...classes].sort().map(c => `${c} :: ${defs[c] ? [...defs[c]].join(',') : '-'} :: main=${mainDefs.has(c)}`);
console.log(rows.join('\n'));
console.log('total', classes.size);

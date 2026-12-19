const fs = require('fs');
const path = require('path');
function walk(dir, out=[]) {
  for (const e of fs.readdirSync(dir, {withFileTypes:true})) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (!['node_modules','dist','.git'].includes(e.name)) walk(p, out); }
    else if (/\.(vue|css|ts|js)$/.test(e.name)) out.push(p);
  }
  return out;
}
const files = walk('src');
// 1) selectors defined in item styles other than .msk/.mdl*
const itemCssDir = 'src/theme/themes/default/standard/item/styles';
const itemSelectors = new Map();
for (const f of fs.readdirSync(itemCssDir)) {
  const txt = fs.readFileSync(path.join(itemCssDir, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const re = /([^{}@]+)\{/g; let m;
  while ((m = re.exec(txt))) {
    const sel = m[1].trim();
    if (!sel || sel.startsWith('@')) continue;
    for (const cls of sel.match(/\.[a-zA-Z0-9_-]+/g) || []) {
      if (!itemSelectors.has(cls)) itemSelectors.set(cls, new Set());
      itemSelectors.get(cls).add(f);
    }
  }
}
// selectors used in ItemEditDialog template
const dlg = fs.readFileSync('src/theme/themes/default/standard/item/ItemEditDialog.vue','utf8');
const tpl = dlg.slice(dlg.indexOf('<template>'));
const used = new Set((tpl.match(/class="([^"]+)"/g)||[]).flatMap(x=>x.match(/[a-zA-Z0-9_-]+/g)).filter(c=>!['class'].includes(c)).map(c=>'.'+c));
// add dynamic classes
for (const c of ['is-filled','is-on','is-open']) used.add('.'+c);
const onlyInItem = [], shared = [];
for (const c of used) {
  const defs = itemSelectors.get(c);
  if (!defs) continue;
  const otherDefs = [];
  for (const f of files) {
    if (f.startsWith('src/theme/themes/default/standard/item/')) continue;
    const txt = fs.readFileSync(f,'utf8');
    if (f.endsWith('.vue') || f.endsWith('.css')) {
      const esc = c.replace('.','');
      if (new RegExp('[\\.\\s\\{,]'+c.replace('.','\\.')+'(?![a-zA-Z0-9_-])').test(txt)) otherDefs.push(f);
    }
  }
  (otherDefs.length ? shared : onlyInItem).push([c, [...defs].join(','), otherDefs.slice(0,3).join(' ')]);
}
console.log('used classes:', used.size);
console.log('ONLY in item styles:', onlyInItem.length); console.log(onlyInItem.map(x=>x[0]+' ('+x[1]+')').join(' '));
console.log('ALSO elsewhere:', shared.length); console.log(shared.map(x=>x[0]+' -> '+x[2]).join('\n'));
// check which are global base (btn/input/select/field/label/textarea/error-line/mono-num)
const baseRe = /^(\.btn|\.input|\.select|\.textarea|\.field|\.label|\.error-line|\.mono-num)/;
console.log('base-ish:', onlyInItem.filter(x=>baseRe.test(x[0])).map(x=>x[0]+' ('+x[1]+')').join(' '));

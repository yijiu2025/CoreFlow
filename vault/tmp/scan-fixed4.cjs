const fs = require('fs');
const path = require('path');
function walk(dir, out=[]) {
  for (const e of fs.readdirSync(dir, {withFileTypes:true})) {
    const p = path.join(dir, e.name).replace(/\\/g,'/');
    if (e.isDirectory()) { if (!['node_modules','dist','.git'].includes(e.name)) walk(p, out); }
    else if (/\.(vue|css)$/.test(e.name)) out.push(p);
  }
  return out;
}
const files = walk('src');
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
const dlg = fs.readFileSync('src/theme/themes/default/standard/item/ItemEditDialog.vue','utf8');
const tpl = dlg.slice(dlg.indexOf('<template>'));
const used = new Set();
for (const m of tpl.matchAll(/class="([^"]+)"/g)) for (const c of m[1].split(/\s+/)) if (c) used.add('.'+c);
for (const c of ['is-filled','is-on','is-open']) used.add('.'+c);
const otherFiles = files.filter(f=>!f.startsWith('src/theme/themes/default/standard/item/'));
const otherTexts = otherFiles.map(f=>[f, fs.readFileSync(f,'utf8')]);
const onlyInItem=[], shared=[];
for (const c of used) {
  const defs = itemSelectors.get(c);
  if (!defs) continue;
  const esc = c.replace('.', '\\.');
  const re = new RegExp('(^|[^a-zA-Z0-9_-])' + esc + '([^a-zA-Z0-9_-]|$)');
  const hits = otherTexts.filter(([f,t])=>re.test(t)).map(([f])=>f);
  (hits.length ? shared : onlyInItem).push([c, [...defs].join(','), hits.slice(0,3).join(' ')]);
}
console.log('used:', used.size, 'inItem:', [...used].filter(c=>itemSelectors.has(c)).length);
console.log('ONLY item styles:', onlyInItem.length); console.log(onlyInItem.map(x=>x[0]+'('+x[1]+')').join(' '));
console.log('\nSHARED with other files:', shared.length); console.log(shared.map(x=>x[0]+'('+x[1]+') -> '+x[2]).join('\n'));
console.log('\nNOT in item styles:', [...used].filter(c=>!itemSelectors.has(c)).join(' '));

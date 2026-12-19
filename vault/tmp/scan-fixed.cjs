const fs = require('fs');
const path = require('path');
function walk(d, out = []) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (['node_modules', 'dist', '.git'].includes(e.name)) continue;
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}
const files = walk('src').filter((f) => f.endsWith('.vue'));
for (const f of files) {
  const s = fs.readFileSync(f, 'utf8');
  const cssIdx = s.search(/<style/);
  const css = cssIdx >= 0 ? s.slice(cssIdx) : '';
  const m = [...css.matchAll(/\.([a-zA-Z0-9_-]+)\s*\{[^}]*position:\s*fixed/g)].map((x) => '.' + x[1]);
  if (m.length) console.log(f, '=>', [...new Set(m)].join(' '));
}

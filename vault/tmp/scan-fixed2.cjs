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
const files = walk('src').filter((f) => f.endsWith('.css') || f.endsWith('.vue'));
const re = /([^{}]+)\{([^{}]*position:\s*fixed[^{}]*)\}/g;
for (const f of files) {
  const s = fs.readFileSync(f, 'utf8');
  const css = f.endsWith('.vue') ? (s.match(/<style[^>]*>[\s\S]*?<\/style>/g) || []).join('\n') : s;
  let m;
  while ((m = re.exec(css))) {
    console.log(f, '::', m[1].trim().replace(/\s+/g, ' ').slice(0, 100));
  }
}

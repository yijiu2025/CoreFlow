const fs = require('fs'), path = require('path');
function walk(d, out = []) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (['node_modules', 'dist', '.git'].includes(e.name)) continue;
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p, out); else if (/\.(css|vue)$/.test(e.name)) out.push(p);
  }
  return out;
}
for (const f of walk('src')) {
  const s = fs.readFileSync(f, 'utf8');
  const lines = s.split('\n');
  lines.forEach((line, i) => {
    if (/z-index\s*:/.test(line)) {
      // find preceding selector within 40 lines
      let sel = '';
      for (let j = i; j >= Math.max(0, i - 60); j--) {
        if (/\{[^}]*$/.test(lines[j]) || /^\s*[.#:@a-zA-Z*][^{}]*\{\s*$/.test(lines[j])) { sel = lines[j].trim(); break; }
      }
      console.log(f.replace(/\\/g, '/') + ':' + (i + 1), sel, '||', line.trim());
    }
  });
}

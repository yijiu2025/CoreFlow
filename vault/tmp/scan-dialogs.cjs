const fs = require('fs');
const path = require('path');
function walk(d, out = []) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name).replace(/\\/g, '/');
    if (e.isDirectory()) { if (!['node_modules', 'dist', '.git'].includes(e.name)) walk(p, out); }
    else if (e.name.endsWith('.vue')) out.push(p);
  }
  return out;
}
const files = walk('src');
const pats = [
  ['dialog', /role="dialog"/],
  ['modal', /aria-modal/],
  ['teleport', /Teleport/],
  ['ifOpen', /v-if="[^"]*(?:Open|open|Dialog|dialog|Modal|modal|show[A-Z])/],
  ['fixed', /position:\s*fixed/],
  ['confirm', /window\.confirm/],
  ['prompt', /window\.prompt/]
];
for (const f of files) {
  const t = fs.readFileSync(f, 'utf8');
  const hits = pats.filter(([, p]) => p.test(t)).map(([n]) => n);
  if (hits.length) console.log(f.padEnd(92), String(t.split('\n').length).padStart(4), hits.join(','));
}
console.log('--- mob/me/log — no dialog-ish hits check ---');
for (const f of files) {
  const t = fs.readFileSync(f, 'utf8');
  if (/(?:show\w*|open\w*)\s*=\s*ref\(/.test(t) && /class="[^"]*(?:pop|sheet|tip|menu|modal|mask)/.test(t) && !/role="dialog"/.test(t)) console.log('INLINE?', f, t.split('\n').length);
}

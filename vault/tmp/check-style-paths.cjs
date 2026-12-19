const fs=require('fs'),path=require('path');
const cssDir='src/theme/themes/default/standard/item/styles';
const itemSelectors=new Map();
for (const f of fs.readdirSync(cssDir)) {
  const txt=fs.readFileSync(path.join(cssDir,f),'utf8').replace(/\/\*[\s\S]*?\*\//g,'');
  // strip @media wrappers roughly: match selectors globally
  let m; const re=/([^{}@]+)\{/g;
  while((m=re.exec(txt))){
    const sel=m[1].trim(); if(!sel||sel.startsWith('@')) continue;
    for(const c of sel.match(/\.[a-zA-Z0-9_-]+/g)||[]){ if(!itemSelectors.has(c)) itemSelectors.set(c,new Set()); itemSelectors.get(c).add(f); }
  }
}
const items=['page','dialog','slots','upload','responsive'];
console.log(items.map(f=>f+':'+[...itemSelectors].filter(([c,s])=>s.has(f+'.css')).length).join(' '));
// selectors needed by dialog only vs page-only
const pageOnly=[...itemSelectors].filter(([c,s])=>s.has('page.css')&&s.size===1).map(x=>x[0]);
console.log('page-only:', pageOnly.join(' '));
const dialogOnly=[...itemSelectors].filter(([c,s])=>!s.has('page.css')).map(x=>x[0]);
console.log('non-page (dialog+slots+upload+responsive) count:', dialogOnly.length);
console.log('overlap page&others:', [...itemSelectors].filter(([c,s])=>s.has('page.css')&&s.size>1).map(([c,s])=>c+'('+[...s].join(',')+')').join(' '));

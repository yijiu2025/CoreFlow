const fs=require('fs'),path=require('path');
function walk(d,out=[]){for(const e of fs.readdirSync(d,{withFileTypes:true})){const p=path.join(d,e.name).replace(/\\/g,'/');if(e.isDirectory()){if(!['node_modules','dist','.git'].includes(e.name))walk(p,out);}else if(e.name.endsWith('.vue'))out.push(p);}return out;}
const files=walk('src/theme/themes/default/standard').concat(walk('src/theme/themes/default/mobile')).concat(walk('src/theme/themes/default/shell')).concat(walk('src/components'));
for(const f of files){
  const t=fs.readFileSync(f,'utf8');
  const hasStyle=/<style/.test(t);
  const usesClass=/class="/.test(t)||/:class=/.test(t);
  if(usesClass&&!hasStyle) console.log('NO-STYLE:', f, t.split('\n').length);
}
console.log('--- style src lists ---');
for(const f of files){
  const t=fs.readFileSync(f,'utf8');
  const srcs=[...t.matchAll(/<style[^>]*src="([^"]+)"/g)].map(m=>m[1]);
  if(srcs.length) console.log(f, '->', srcs.join(', '));
}

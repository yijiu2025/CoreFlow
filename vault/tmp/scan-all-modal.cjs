// 找所有 .vue 中含 role="dialog" / Teleport / window.confirm / window.prompt 的文件
const fs=require('fs'),path=require('path');
function walk(d,out=[]){for(const e of fs.readdirSync(d,{withFileTypes:true})){const p=path.join(d,e.name).replace(/\\/g,'/');if(e.isDirectory()){if(!['node_modules','dist','.git'].includes(e.name))walk(p,out);}else if(e.name.endsWith('.vue'))out.push(p);}return out;}
for(const f of walk('src')){
  const t=fs.readFileSync(f,'utf8');
  const marks=[];
  if(/role="dialog"/.test(t)) marks.push('dialog');
  if(/<Teleport/.test(t)) marks.push('teleport');
  if(/window\.confirm/.test(t)) marks.push('confirm');
  if(/window\.prompt/.test(t)) marks.push('prompt');
  if(/position:/s*fixed/.test(t)) marks.push('fixed');
  if(/aria-modal/.test(t)) marks.push('modal');
  if(marks.length) console.log(f, t.split('\n').length, marks.join(','));
}

const fs=require('fs'),path=require('path');
const dir='dist/assets';
for(const f of fs.readdirSync(dir).filter(x=>x.endsWith('.js'))){
  const s=fs.readFileSync(path.join(dir,f),'utf8');
  const names=['CoverReplaceBar','ItemTagEditor','ItemEditSlots','ItemAttachSection','ItemApiGuide','ItemIngestGuide','ItemEditDialog'].filter(n=>s.includes('name:"'+n+'"'));
  const scope=(s.match(/scopeId","data-v-[a-f0-9]+"/g)||[]);
  if(names.length||scope.length) console.log(f, names.join(','), scope.join(' '));
}

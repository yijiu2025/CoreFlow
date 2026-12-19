const fs=require('fs'),path=require('path');
const dir='src/theme/themes/default/standard/item';
for (const f of fs.readdirSync(dir)) {
  if (!f.endsWith('.vue')) continue;
  const t=fs.readFileSync(path.join(dir,f),'utf8');
  console.log(f, 'lines:', t.split('\n').length, 'has style:', /<style/.test(t), 'template lines:', (t.match(/\n/g)||[]).length);
}
const dlg=fs.readFileSync(path.join(dir,'ItemEditDialog.vue'),'utf8');
console.log('dialog template section size lines:', dlg.slice(dlg.indexOf('<template>')).split('\n').length, 'script lines:', dlg.slice(0, dlg.indexOf('<template>')).split('\n').length);

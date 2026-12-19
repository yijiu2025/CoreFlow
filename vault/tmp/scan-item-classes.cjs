// 统计 ItemEditDialog 模板中每个 class 是否只由条目样式定义（排除公共）
const fs=require('fs'),path=require('path');
const dlg=fs.readFileSync('src/theme/themes/default/standard/item/ItemEditDialog.vue','utf8');
const tpl=dlg.slice(dlg.indexOf('<template>'));
const classes=new Set();
for(const m of tpl.matchAll(/(?:class|:class)="([^"]+)"/g)){
  for(const tok of m[1].replace(/[{}()?:!'`]/g,' ').split(/[\s,.\[\]]+/)){
    if(/^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(tok)&&!/^(if|else|length|value|slot|file|files|group|option|tag|props|true|false|null)$/.test(tok)) classes.add(tok);
  }
}
const dir='src/theme/themes/default/standard/item/styles';
const txt=fs.readdirSync(dir).map(f=>fs.readFileSync(path.join(dir,f),'utf8')).join('\n').replace(/\/\*[\s\S]*?\*\//g,'');
const found=[], missing=[];
for(const c of [...classes].sort()){
  (new RegExp('\\.'+c.replace(/[-]/g,'\\-')+'(?![a-zA-Z0-9_-])').test(txt)?found:missing).push(c);
}
console.log('total',classes.size,'found in item css',found.length,'not:',missing.join(' '));

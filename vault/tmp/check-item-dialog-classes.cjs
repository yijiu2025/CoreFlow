// 检测 ItemEditDialog 模板中每处 class 出现时，若拆成子组件后哪些选择器会失效
const fs=require('fs'),path=require('path');
const dlg=fs.readFileSync('src/theme/themes/default/standard/item/ItemEditDialog.vue','utf8');
const tpl=dlg.slice(dlg.indexOf('<template>'), dlg.indexOf('</template>'));
// 只看“仅条目样式定义”的 class（从 scan-fixed4 结果）
const itemOnly = new Set(fs.readFileSync('tmp/item-only-classes.txt','utf8').trim().split(/\s+/).filter(Boolean));
const used=[...itemOnly].filter(c=>tpl.includes(c));
console.log('item-only used in dialog:', used.length);
console.log(used.join(' '));

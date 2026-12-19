const fs = require('fs');
const path = require('path');
const tpl = fs.readFileSync('src/theme/themes/default/standard/item/ItemEditDialog.vue', 'utf8').split('<template>')[1];
// 扫描 templates / components / new 页里是否有复用 ItemEditDialog 专属类的其他模板
const dirs = ['src/theme/themes/default/standard/templates/components', 'src/theme/themes/default/standard/new/components'];
const cls = ['codecover','tagedit','eslot','attach__','edit__guide','edit__form','edit__replace','vispill','up__','mdl','msk','prompt__pre','lnk','mono-num','extrablock'];
for (const d of dirs) for (const f of fs.readdirSync(d)) {
  if (!f.endsWith('.vue')) continue;
  const s = fs.readFileSync(path.join(d, f), 'utf8');
  const hits = cls.filter(c => s.includes(c));
  if (hits.length) console.log(f, hits.join(','));
}

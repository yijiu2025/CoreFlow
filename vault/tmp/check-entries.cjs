const fs=require('fs');
const entries = fs.readdirSync('src/theme/themes/default/standard/item/styles').map(f=>'src/theme/themes/default/standard/item/styles/'+f);
for (const f of entries) {
  const t=fs.readFileSync(f,'utf8');
  console.log(f, 'fixed:', /position:/s*fixed/.test(t), 'msk:', /\.msk\b/.test(t), 'mdl:', /\.mdl\b/.test(t));
}

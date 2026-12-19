// 比对 item/index.vue 与弹窗样式的类名交集
const fs=require('fs');
const idx=fs.readFileSync('src/theme/themes/default/standard/item/index.vue','utf8');
for (const f of ['page','dialog','slots','upload','responsive']) {
  const css=fs.readFileSync(`src/theme/themes/default/standard/item/styles/${f}.css`,'utf8');
  const cls=new Set([...css.matchAll(/\.([a-zA-Z0-9_-]+)/g)].map(m=>m[1]));
  const hit=[...cls].filter(c=>idx.includes(c));
  console.log(f, 'index.vue 命中:', hit.join(', '));
}

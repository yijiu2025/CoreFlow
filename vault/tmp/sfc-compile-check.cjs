const fs=require('fs');
const {parse, compileTemplate, compileScript} = require('@vue/compiler-sfc');
for (const f of ['src/theme/themes/default/standard/item/index.vue','src/theme/themes/default/standard/item/ItemEditDialog.vue']) {
  const src=fs.readFileSync(f,'utf8');
  const {descriptor}=parse(src,{filename:f});
  const scoped = descriptor.styles.some(s=>s.scoped);
  const r=compileTemplate({source:descriptor.template.content, filename:f, id:'data-v-a8e0f5b1', scoped:true});
  console.log('=====', f, 'ownScoped:', scoped, 'errors:', r.errors.length);
  const code=r.code;
  console.log('has pushScopeId:', /pushScopeId|withScopeId/.test(code), 'scopeId literal count:', (code.match(/data-v-a8e0f5b1/g)||[]).length);
  const m=code.match(/const _hoisted[^\n]*msk[^\n]*/); console.log('msk line:', m && m[0].slice(0,200));
}

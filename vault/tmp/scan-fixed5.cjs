/* 扫描所有 .vue 弹窗类文件中：作为独立组件是否都有 <style scoped> 或依赖父级 */
const fs=require('fs'),path=require('path');
const dirs=['src/theme/themes/default/standard/item'];
for (const d of dirs) for (const f of fs.readdirSync(d)) {
  if (!f.endsWith('.vue')) continue;
  const t=fs.readFileSync(path.join(d,f),'utf8');
  if (!/<style/.test(t)) console.log('NO STYLE:', path.join(d,f), 'lines', t.split('\n').length);
}

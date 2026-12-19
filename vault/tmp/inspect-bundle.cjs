const fs = require('fs');
const s = fs.readFileSync('dist/assets/item-DxTKKc9P.js', 'utf8');
// ItemEditDialog 的模板特征 role="dialog" 附近
const i = s.indexOf('item-edit-title');
console.log('--- around item-edit-title ---');
console.log(s.slice(i - 2500, i + 500));

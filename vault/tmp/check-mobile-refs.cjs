// MobileFilterDrawer 引用了 LibrarySidebar，检查 LibrarySidebar 所需样式类是否有归属
const fs=require('fs');
const drawer=fs.readFileSync('src/theme/themes/default/mobile/library/components/MobileFilterDrawer.vue','utf8');
const side=fs.readFileSync('src/theme/themes/default/standard/library/components/LibrarySidebar.vue','utf8');
const idx=fs.readFileSync('src/theme/themes/default/standard/library/index.vue','utf8');
console.log('standard/library/index.vue styles:', idx.match(/<style[^>]*>/g));
console.log('drawer styles:', drawer.match(/<style[^>]*>/g));
console.log('mobile lib styles:', fs.readFileSync('src/theme/themes/default/mobile/library/styles/index.css','utf8').split('\n').length, 'lines');

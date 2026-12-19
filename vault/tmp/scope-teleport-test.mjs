import { createRenderer, h, Teleport } from '@vue/runtime-core';
function makeNode(type) { return { type, tag: type, props: {}, children: [], parent: null, scopeIds: new Set() }; }
const body = makeNode('body');
const nodeOps = {
  createElement(tag) { return makeNode(tag); },
  createText(text) { const n = makeNode('#text'); n.text = text; return n; },
  createComment(text) { const n = makeNode('#comment'); n.text = text; return n; },
  setText(n, t) { n.text = t; },
  setElementText(n, t) { n.text = t; },
  insert(child, parent, anchor) { child.parent = parent; parent.children.push(child); },
  remove(child) { const p = child.parent; if (p) p.children = p.children.filter(c => c !== child); },
  parentNode(n) { return n.parent; },
  nextSibling() { return null; },
  querySelector(sel) { return body; },
  setScopeId(el, id) { el.scopeIds.add(id); },
  patchProp(el, key, prev, next) { el.props[key] = next; }
};
const renderer = createRenderer(nodeOps);
const find = (n, cls) => (n.props?.class === cls ? n : (n.children||[]).map(c=>find(c,cls)).find(Boolean));
const dump = (n, d=0) => { if (!n) return ''; return ' '.repeat(d) + (n.tag||n.type) + ' scope=' + [...(n.scopeIds||[])].join(',') + '\n' + (n.children||[]).map(c=>dump(c,d+2)).join(''); };

// case 1: parent scoped; child root is Teleport
const ChildT = { name:'ChildT', render: () => h(Teleport, { to: 'body' }, [h('div', { class: 'msk' }, [h('span', {class:'mdl'})])]) };
const Parent1 = { __scopeId: 'data-v-parent', render: () => h('div', { class: 'detail' }, [h(ChildT)]) };
renderer.createApp(Parent1).mount(makeNode('root'));
const msk = find(body, 'msk');
console.log('case1 Teleport root, parent scope on .msk:', msk ? [...msk.scopeIds] : 'not found');
console.log(dump(body,0));

// case 2: child has own scope + Teleport
body.children = [];
const ChildT2 = { ...ChildT, __scopeId: 'data-v-child' };
const Parent2 = { __scopeId: 'data-v-parent', render: () => h('div', { class:'detail' }, [h(ChildT2)]) };
renderer.createApp(Parent2).mount(makeNode('root'));
const msk2 = find(body, 'msk');
console.log('case2 Teleport root, child own scope:', [...msk2.scopeIds]);
console.log(dump(body,0));

// case 3: parent scoped; child root is plain div containing Teleport
body.children = [];
const ChildP = { name:'ChildP', render: () => h('div', { class:'wrapper' }, [h(Teleport, { to:'body' }, [h('div', { class:'msk' })])]) };
const Parent3 = { __scopeId: 'data-v-parent', render: () => h(ChildP) };
renderer.createApp(Parent3).mount(makeNode('root'));
console.log('case3 child plain root + teleport inner msK:', [...(find(body,'msk').scopeIds)], 'wrapper:', [...(find(body,'wrapper')?.scopeIds||[])]);

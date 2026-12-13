/**
 * 一次性迁移：把 src/app/vault/blocks/*.block.json 重组成 blocks/<code>/ 自治目录
 *
 * 每个积木子目录包含：
 *   - manifest.json   原 block.json 内容 + prompt 字段（从 description 派生的填充提示词）
 *   - display.html    内置布局积木的自带展示片段（HTML/CSS/JS，读 window.__VAULT_DATA__）
 *
 * 幂等：目标已存在时跳过，不覆盖人工改动。
 * 用 node 直接跑：node scripts/dev/migrate-vault-blocks-dir.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const BLOCKS_DIR = path.join(ROOT, 'src/app/vault/blocks');

/** 内置布局积木：这些自带 display.html；其余内容积木展示走前端内置渲染器 */
const DISPLAY_CODES = new Set([
  'layout-overview',
  'layout-specbar',
  'layout-structure',
  'layout-prompt',
  'layout-files',
  'layout-meta'
]);

/** 从 description 派生「这个积木要填什么」的提示词；可被人工编辑 prompt.md 覆盖 */
function promptOf(manifest) {
  const fields = (manifest.editor?.fields ?? []).map(f => `- ${f.label || f.key}（${f.key}，${f.type || 'string'}）`);
  const lines = [
    manifest.description || '',
    '',
    '## 需要填充的内容',
    ...(fields.length ? fields : ['- 本积木不需要额外字段，数据由条目身份与已上传文件提供。']),
    '',
    '## 填写要求',
    '- 按字段含义如实填写，结构型字段用 JSON，数组用列表。',
    '- 不确定的字段留空，不要编造。'
  ];
  return lines.join('\n') + '\n';
}

/** 自带展示片段：读 __VAULT_DATA__，输出该积木的展示 HTML；与前端 block-display.ts 同构 */
function displayHtmlOf(manifest) {
  const code = manifest.code;
  const name = manifest.name;
  const css = `
*{box-sizing:border-box}body{margin:0;padding:14px;font:13px/1.6 system-ui,-apple-system,"Segoe UI",sans-serif;color:var(--mauth-text-mid,#334155);background:var(--mauth-surface-2,#f8fafc)}
.bd-block{display:flex;flex-direction:column;gap:10px;padding:14px 16px;border-radius:12px;background:var(--mauth-surface-1,#fff);border:1px solid var(--mauth-border,#e2e8f0)}
.bd-head{display:flex;align-items:center;gap:8px;color:var(--mauth-primary,#6366f1)}
.bd-head code{font:10.5px ui-monospace,monospace;color:var(--mauth-text-faint,#94a3b8);font-weight:400}
.bd-pre{margin:0;padding:10px;border-radius:8px;background:var(--mauth-surface-2,#f8fafc);font:11.5px/1.6 ui-monospace,monospace;white-space:pre-wrap;word-break:break-word}
.bd-empty{margin:0;color:var(--mauth-text-faint,#94a3b8);font-size:12px}`;
  const script = `
(function(){
  var d = window.__VAULT_DATA__ || {};
  var el = document.getElementById('body');
  var meta = d.meta || {};
  var blocks = meta.blocks || {};
  var own = blocks[${JSON.stringify(code)}] || {};
  function esc(s){return String(s==null?'':s).replace(/[<>&"']/g,function(c){return({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'})[c]||c})}
  if (${JSON.stringify(code)} === 'layout-meta') {
    el.innerHTML = '<pre class="bd-pre">' + esc(JSON.stringify(meta, null, 2)) + '</pre>';
  } else if (${JSON.stringify(code)} === 'layout-prompt') {
    el.innerHTML = '<pre class="bd-pre">' + esc(own.prompt || d.text || '（本积木从条目结构化字段反写复刻提示词）') + '</pre>';
  } else if (${JSON.stringify(code)} === 'layout-files') {
    var files = d.files || [];
    el.innerHTML = files.length ? '<ul>' + files.map(function(f){return '<li>' + esc(f.name) + ' <em>' + esc(f.role) + '</em></li>'}).join('') + '</ul>' : '<p class="bd-empty">（暂无文件）</p>';
  } else if (${JSON.stringify(code)} === 'layout-structure') {
    var rows = ['tech','canvas','grid','ratios','place','rel','collapse','assert','useCase'].filter(function(k){return own[k]!=null && own[k]!==''});
    el.innerHTML = rows.length ? '<table>' + rows.map(function(k){return '<tr><th>' + esc(k) + '</th><td><pre class="bd-pre">' + esc(JSON.stringify(own[k])) + '</pre></td></tr>'}).join('') + '</table>' : '<p class="bd-empty">（暂无结构化字段）</p>';
  } else if (${JSON.stringify(code)} === 'layout-specbar') {
    var cards = own.specbar || [];
    el.innerHTML = cards.length ? '<div>' + cards.map(function(c){return '<span>' + esc(c.label||'') + ': ' + esc(c.value||'') + '</span>'}).join('') + '</div>' : '<p class="bd-empty">（暂无指标）</p>';
  } else {
    el.innerHTML = '<p class="bd-empty">' + esc(d.title || '示例条目') + ' · ' + esc(d.summary || '') + '</p>';
  }
  if (window.vaultReady) window.vaultReady();
})();`;
  return `<!doctype html>
<html lang="zh-css"><head><meta charset="utf-8"><style>${css}</style></head>
<body><section class="bd-block"><header class="bd-head"><strong>${esc(name)}</strong><code>${esc(code)}</code></header><div id="body"></div></section><script>${script}<\/script></body></html>
`;
}

function esc(s) {
  return String(s ?? '').replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' })[c] || c);
}

let moved = 0;
for (const file of fs.readdirSync(BLOCKS_DIR).filter(f => f.endsWith('.block.json')).sort()) {
  const raw = fs.readFileSync(path.join(BLOCKS_DIR, file), 'utf8');
  const manifest = JSON.parse(raw);
  const code = String(manifest.code || '').trim();
  if (!code) {
    console.warn(`跳过 ${file}：无 code`);
    continue;
  }
  const dir = path.join(BLOCKS_DIR, code);
  fs.mkdirSync(dir, { recursive: true });

  const manifestPath = path.join(dir, 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  }
  const promptPath = path.join(dir, 'prompt.md');
  if (!fs.existsSync(promptPath)) {
    fs.writeFileSync(promptPath, promptOf(manifest), 'utf8');
  }
  if (DISPLAY_CODES.has(code)) {
    const displayPath = path.join(dir, 'display.html');
    if (!fs.existsSync(displayPath)) {
      fs.writeFileSync(displayPath, displayHtmlOf(manifest), 'utf8');
    }
  }
  fs.rmSync(path.join(BLOCKS_DIR, file));
  moved++;
}
console.log(`已迁移 ${moved} 个积木到子目录`);

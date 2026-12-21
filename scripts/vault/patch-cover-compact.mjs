/**
 * 一次性补丁：给已落盘的截图封面 HTML 注入「小尺寸缩略图」紧凑样式
 *
 * 背景：库浏览条目格子只有 132px 方格，截图封面按 16:9 设计时标题只有 8px 左右，
 * 在格子里变成一张看不清的缩略截图；compact 样式让 iframe 变小时自动收起副标题 /
 * 标签、放大标题。新封面由 cover-builder.mjs 生成时已自带该样式，本脚本负责刷新旧文件。
 *
 * 幂等：仅匹配含 `.wrap` + `<h1>` 的截图封面；已有 `data-compact-cover` 的替换为新版样式。
 *
 * 用法：node scripts/vault/patch-cover-compact.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { COMPACT_COVER_CSS } from './cover-builder.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const STORAGE_ROOT = path.join(ROOT, 'storage', 'vault');

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/^cover-[a-f0-9]{8}\.html$/i.test(entry.name)) out.push(full);
  }
  return out;
}

function patchOne(file) {
  const html = fs.readFileSync(file, 'utf8');
  if (!html.includes('<h1') || !html.includes('.wrap{') || !html.includes('.card{')) return 'skip';
  const tag = /<style data-compact-cover>[\s\S]*?<\/style>\s*/i;
  const body = tag.test(html) ? html.replace(tag, '') : html;
  const block = `<style data-compact-cover>${COMPACT_COVER_CSS}</style>`;
  const next = body.includes('</head>') ? body.replace('</head>', `${block}</head>`) : body + block;
  if (next === html) return 'same';
  fs.writeFileSync(file, next, 'utf8');
  return 'updated';
}

function main() {
  const files = walk(STORAGE_ROOT);
  const stats = { total: files.length, updated: 0, same: 0, skip: 0 };
  for (const file of files) {
    const result = patchOne(file);
    stats[result] += 1;
  }
  console.log(`✅ 封面紧凑样式补丁完成：扫描 ${stats.total}，更新 ${stats.updated}，已是最新 ${stats.same}，跳过 ${stats.skip}`);
}

main();

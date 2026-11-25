/**
 * 相对 import 可解析守卫
 *
 * 背景（2026-11-25）：一次改动把 `src/api/user/v1/open.js` 的 import 少写一层，
 * 全量 Jest 全绿（没有任何测试真实加载该路由文件），但真实启动直接
 * ERR_MODULE_NOT_FOUND。静态 import 路径错误只有"真正按 Node 规则解析"才能发现，
 * 因此补一条纯文本 + 文件系统的对账守卫，覆盖 src 下全部 JS。
 *
 * 判据：所有**字面量相对路径** import/export-from/dynamic-import 必须能解析到真实文件。
 * 不解析包名、不以变量拼接的路径（正则只抓引号字面量）。
 *
 * @author yijiu2025
 * @since 2026-11-25
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const SRC = path.join(ROOT, 'src');

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', '.git', 'dist', '__tests__'].includes(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.isFile() && entry.name.endsWith('.js')) out.push(full);
  }
  return out;
}

/**
 * 去掉注释再匹配：JSDoc 里的 `import('...')` 和文档示例中的 import 都是文本，
 * 不是真实依赖。测试文件整体跳过（它们把源码片段当字符串钉住，会制造大量假阳性）。
 */
function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

const IMPORT_RE =
  /(?:^|[\s;}])import\s[^'"]*?from\s*['"](\.[^'"]+)['"]|import\s*\(\s*['"](\.[^'"]+)['"]\s*\)|export\s[^'"]*?from\s*['"](\.[^'"]+)['"]/g;

function specsOf(src) {
  const specs = [];
  let match;
  while ((match = IMPORT_RE.exec(src)) !== null) specs.push(match[1] || match[2] || match[3]);
  return specs;
}

function resolves(fromFile, spec) {
  const base = path.resolve(path.dirname(fromFile), spec);
  return [base, `${base}.js`, `${base}.json`, path.join(base, 'index.js')].some(
    candidate => fs.existsSync(candidate) && fs.statSync(candidate).isFile()
  );
}

describe('相对 import 可解析守卫', () => {
  const files = walk(SRC);

  it('扫描范围有效（防止路径写错导致守卫空转）', () => {
    expect(files.length).toBeGreaterThan(200);
    expect(files.some(f => path.relative(ROOT, f).replace(/\\/g, '/') === 'src/api/user/v1/open.js')).toBe(true);
  });

  it('src 下所有字面量相对 import 都能解析到真实文件', () => {
    const missing = [];
    for (const file of files) {
      for (const spec of specsOf(stripComments(fs.readFileSync(file, 'utf8')))) {
        // 文档示例里的省略号路径不是真实 import
        if (spec.startsWith('...')) continue;
        if (!resolves(file, spec)) {
          missing.push(`${path.relative(ROOT, file).replace(/\\/g, '/')} -> ${spec}`);
        }
      }
    }
    expect(missing.join('\n')).toBe('');
  });
});

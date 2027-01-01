/**
 * 框架一致性守卫：CoreFlow ↔ retrosyn-backend
 *
 * 背景：retrosyn-backend 是 CoreFlow 的「拷贝式 vendoring」部署副本
 *   （src/framework、src/config、src/shared、src/utils 及共享的 api/app/models
 *   共 488 个文件逐字节一致），但没有 submodule / npm 依赖 / 自动同步，
 *   导致一次框架修复必须手工改两处，漏改即线上回归。
 *
 * 本守卫把「CoreFlow 是框架唯一真源」写成可执行断言：
 *   - 只有当本机存在 neighbor `retrosyn-backend` 工作区时比对（CI / 其它机器跳过）；
 *   - 校验 488 个上游托管文件与后端逐字节一致（sha256）；
 *   - 允许的业务独占路径与独立维护根文件见 scripts/sync-framework.py。
 *
 * 用法：
 *   python scripts/sync-framework.py --check    # 校验并给出逐文件差异
 *   python scripts/sync-framework.py --apply    # 按 CoreFlow 覆盖上游托管文件
 */
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
// src/__tests__/conventions → src/__tests__ → src → repo root
const COREFLOW_ROOT = path.resolve(HERE, '../../..');
const BACKEND_CANDIDATES = [
  process.env.RETROSYN_BACKEND_ROOT,
  path.resolve(COREFLOW_ROOT, '../retrosyn-backend'),
  'E:/retrosyn/backend'
].filter(Boolean);
const BACKEND_ROOT = BACKEND_CANDIDATES.find(p => fs.existsSync(path.join(p, 'src/framework')));

const UPSTREAM_PREFIXES = [
  'src/framework/',
  'src/config/',
  'src/shared/',
  'src/utils/',
  'src/api/',
  'src/app/',
  'src/models/'
];
const BACKEND_OWNED_PREFIXES = [
  'src/api/retrosyn/',
  'src/app/retrosyn/',
  'src/app/model-retrosyn/',
  'src/models/retrosyn/'
];
const BACKEND_OWNED_GLOB_PREFIXES = ['src/api/admin/v1/retrosyn-'];
const UPSTREAM_EXCLUDED_PREFIXES = ['src/api/vault/', 'src/api/vault-share/', 'src/app/vault/', 'src/models/vault/'];
const SKIP_DIRS = new Set(['.git', 'node_modules', '__pycache__', '__tests__', 'dist']);

function isManaged(rel) {
  if (BACKEND_OWNED_PREFIXES.some(p => rel.startsWith(p))) return false;
  if (BACKEND_OWNED_GLOB_PREFIXES.some(p => rel.startsWith(p))) return false;
  if (UPSTREAM_EXCLUDED_PREFIXES.some(p => rel.startsWith(p))) return false;
  return UPSTREAM_PREFIXES.some(p => rel.startsWith(p));
}

function snapshot(root) {
  const out = new Map();
  const topDirs = [...new Set(UPSTREAM_PREFIXES.map(p => p.split('/')[0]))];
  for (const top of topDirs) {
    const base = path.join(root, top);
    if (!fs.existsSync(base)) continue;
    const walk = dir => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (!SKIP_DIRS.has(entry.name)) walk(full);
        } else if (entry.isFile()) {
          const rel = path.relative(root, full).replace(/\\/g, '/');
          if (isManaged(rel)) out.set(rel, full);
        }
      }
    };
    walk(base);
  }
  return out;
}

function sha(file) {
  return createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

describe('框架一致性守卫：CoreFlow 是 retrosyn-backend 框架的唯一真源', () => {
  // 本机存在 retrosyn-backend 工作区（或显式指定 RETROSYN_BACKEND_ROOT）时比对；
  // 其它机器 / CI 无该工作区时跳过，不制造环境噪音。
  const maybe = BACKEND_ROOT ? describe : describe.skip;

  maybe('两仓上游托管文件逐字节一致', () => {
    const up = snapshot(COREFLOW_ROOT);
    const tg = snapshot(BACKEND_ROOT);

    it('托管文件集合一致（无漏同步的新增/删除）', () => {
      const onlyUp = [...up.keys()].filter(k => !tg.has(k));
      const onlyTg = [...tg.keys()].filter(k => !up.has(k));
      expect({ onlyUp, onlyTg }).toEqual({ onlyUp: [], onlyTg: [] });
    });

    it('共同文件内容逐字节一致（防手工改后端框架造成漂移）', () => {
      const drift = [...up.keys()].filter(k => tg.has(k) && sha(up.get(k)) !== sha(tg.get(k))).sort();
      expect(drift).toEqual([]);
    });
  });
});

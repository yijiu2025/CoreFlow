/**
 * 应用清单发现层（manifest）
 *
 * `src/app/<appId>/manifest.json` 是"磁盘上有哪些应用"的唯一声明：
 * 与 `config.js` 不同，它不 import 任何代码，loader 在**决定要不要加载应用之前**就能读到。
 * 状态层标记 uninstalled 的应用，源码仍留在磁盘上 —— 清单因此是"可安装候选"的来源。
 *
 * 内容只抄现有 `config.js` / `system.json` 的声明，不在这里发明依赖或权限。
 *
 * @author yijiu2025
 * @since 2026-12-04
 */
import fs from 'node:fs';
import path from 'node:path';
import { REPO_ROOT } from './paths.js';

const log = {
  warn: message => process.emitWarning(`[AppManifest] ${message}`)
};

const APPS_ROOT = path.join(REPO_ROOT, 'src', 'app');
const SAFE_APP_ID = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
let cache = null;

/**
 * 读单个应用的 manifest
 *
 * @param {string} appId 应用标识
 * @param {string} [appsRoot=APPS_ROOT] 应用根目录（测试可注入）
 * @returns {object|null} manifest，不存在或不合法时 null
 */
function readAppManifest(appId, appsRoot = APPS_ROOT) {
  const id = String(appId || '');
  if (!SAFE_APP_ID.test(id)) return null;
  const file = path.join(appsRoot, id, 'manifest.json');
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (raw.appId !== id) {
      log.warn(`manifest 的 appId 与目录名不一致，已忽略: ${file}`);
      return null;
    }
    return normalizeManifest(raw);
  } catch (err) {
    if (err?.code !== 'ENOENT') log.warn(`读取 manifest 失败 [${id}]: ${err.message}`);
    return null;
  }
}

const SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

/**
 * 解析业务版本号（不是生命周期状态里的 CAS version）
 *
 * 允许正整数或语义化版本串；缺省按 0 处理（兼容尚未补 version 字段的内置 app）。
 * _tuple 用于比较：整数 n 等价于 n.0.0；预发布版排在正式版之前。
 *
 * @param {*} raw 原始版本值
 * @returns {{valid: boolean, value: number|string, label: string, tuple: number[]|string[]}} 解析结果
 */
function parseAppVersion(raw) {
  const missing = { valid: false, value: 0, label: '0', tuple: [0, 0, 0, ''] };
  if (Number.isInteger(raw) && raw > 0) {
    return { valid: true, value: raw, label: String(raw), tuple: [raw, 0, 0, ''] };
  }
  if (typeof raw === 'string') {
    const text = raw.trim();
    const matched = SEMVER.exec(text);
    if (!matched) return missing;
    return {
      valid: true,
      value: text,
      label: text,
      tuple: [Number(matched[1]), Number(matched[2]), Number(matched[3]), matched[4] || '']
    };
  }
  return missing;
}

/**
 * 归一化 manifest 字段（坏值回落到安全默认）
 *
 * @param {object} raw 原始 JSON
 * @returns {object} manifest
 */
function normalizeManifest(raw) {
  const id = String(raw.appId || '');
  return {
    appId: id,
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name : id,
    builtin: raw.builtin === true,
    version: parseAppVersion(raw.version).value,
    apiSystems: Array.isArray(raw.apiSystems) ? raw.apiSystems.map(String).filter(Boolean) : [],
    dependsOn: Array.isArray(raw.dependsOn) ? raw.dependsOn.map(String).filter(Boolean) : []
  };
}

/**
 * 扫描全部 manifest（结果按 appId 升序，进程内缓存）
 *
 * @param {{appsRoot?: string, refresh?: boolean}} [options={}] 选项
 * @returns {object[]} manifest 数组
 */
function listAppManifests(options = {}) {
  const appsRoot = options.appsRoot || APPS_ROOT;
  if (cache && !options.refresh && cache.appsRoot === appsRoot) return cache.items.map(item => ({ ...item }));
  let items = [];
  try {
    const entries = fs.readdirSync(appsRoot, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory() || !SAFE_APP_ID.test(entry.name)) continue;
      const manifest = readAppManifest(entry.name, appsRoot);
      if (manifest) items.push(manifest);
    }
  } catch (err) {
    if (err?.code !== 'ENOENT') log.warn(`扫描应用清单失败: ${err.message}`);
  }
  items.sort((a, b) => a.appId.localeCompare(b.appId));
  cache = { appsRoot, items };
  return items.map(item => ({ ...item }));
}

/**
 * 按系统名（system.json 的 `name`）反查所属应用
 *
 * @param {string} systemName 系统名
 * @returns {string|null} appId
 */
function findAppIdBySystem(systemName) {
  const name = String(systemName || '');
  if (!name) return null;
  return listAppManifests().find(manifest => manifest.apiSystems.includes(name))?.appId ?? null;
}

/**
 * 解析路由系统的归属应用
 *
 * 优先用 `system.json` 显式声明的 `app_id` / `owner_app_id`（它们是运行期会话归属的真相），
 * 没声明的再用 manifest 的 `apiSystems` 兜底（如 system.json 名为 `firewall` 的系统）。
 *
 * @param {string} systemName 系统名
 * @param {object} systemConfig system.json 内容
 * @returns {string|null} appId
 */
function resolveSystemOwner(systemName, systemConfig = {}) {
  const explicit = systemConfig?.app_id || systemConfig?.owner_app_id;
  if (explicit) return String(explicit);
  return findAppIdBySystem(systemName);
}

/**
 * 清空清单缓存（测试或热加应用后调用）
 *
 * @returns {void}
 */
function clearManifestCache() {
  cache = null;
}

/**
 * 比较两个业务版本：a > b 返回正数，相等返回 0，a < b 返回负数
 *
 * 整数与语义化版本可混比（整数 3 视为 3.0.0）。
 *
 * @param {number|string} a 版本 a
 * @param {number|string} b 版本 b
 * @returns {number} 比较结果
 */
function compareAppVersions(a, b) {
  const left = parseAppVersion(a).tuple;
  const right = parseAppVersion(b).tuple;
  for (let i = 0; i < 3; i += 1) {
    if (left[i] !== right[i]) return left[i] - right[i];
  }
  const lp = String(left[3]);
  const rp = String(right[3]);
  if (lp === rp) return 0;
  if (!lp) return 1;
  if (!rp) return -1;
  const lparts = lp.split('.');
  const rparts = rp.split('.');
  for (let i = 0; i < Math.max(lparts.length, rparts.length); i += 1) {
    const l = lparts[i];
    const r = rparts[i];
    if (l === undefined) return -1;
    if (r === undefined) return 1;
    if (l === r) continue;
    const ln = Number(l);
    const rn = Number(r);
    if (Number.isInteger(ln) && Number.isInteger(rn)) return ln - rn;
    return String(l).localeCompare(String(r));
  }
  return 0;
}

export {
  APPS_ROOT,
  readAppManifest,
  listAppManifests,
  findAppIdBySystem,
  resolveSystemOwner,
  clearManifestCache,
  parseAppVersion,
  compareAppVersions
};

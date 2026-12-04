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

export { APPS_ROOT, readAppManifest, listAppManifests, findAppIdBySystem, resolveSystemOwner, clearManifestCache };

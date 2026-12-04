/**
 * 验签公钥配置（运行期覆盖优先）
 *
 * 优先级：`data/app-import/public-keys.json` > `src/config/app-import-public-keys.json`
 * > 内置空表。每次读取都从磁盘取，方便运维热更公钥而不重启进程。
 * `false` / 空串这类"显式值"用 hasOwn 判断，不用 `||` 兜底。
 *
 * 文件结构：{ "keys": { "<keyId>": "<PEM>" }, "activeKeyId": "<keyId>" }
 *
 * @author yijiu2025
 * @since 2026-12-04
 */
import fs from 'node:fs';
import path from 'node:path';
import { REPO_ROOT } from '../../config/paths.js';

const BUILTIN = Object.freeze({ keys: {}, activeKeyId: null });
const SRC_FILE = path.join('src', 'config', 'app-import-public-keys.json');
const RUNTIME_FILE = path.join('data', 'app-import', 'public-keys.json');

/**
 * 读取并归一化一份公钥配置
 *
 * @param {string} file 绝对路径
 * @returns {{keys: Record<string,string>, activeKeyId: string|null}|null} 文件不存在返回 null
 */
function readKeyFile(file) {
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    if (err?.code === 'ENOENT') return null;
    throw new Error(`INVALID_BUNDLE:公钥配置不是合法 JSON (${file}): ${err.message}`, { cause: err });
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(`INVALID_BUNDLE:公钥配置必须是对象 (${file})`);
  }
  const keys = {};
  if (raw.keys && typeof raw.keys === 'object' && !Array.isArray(raw.keys)) {
    for (const [id, pem] of Object.entries(raw.keys)) {
      if (typeof pem === 'string' && pem.trim()) keys[id] = pem;
    }
  }
  const activeKeyId =
    Object.hasOwn(raw, 'activeKeyId') && typeof raw.activeKeyId === 'string' && raw.activeKeyId
      ? raw.activeKeyId
      : null;
  return { keys, activeKeyId };
}

/**
 * 取当前生效的公钥配置
 *
 * @param {object} [options={}] 选项
 * @param {string} [options.repoRoot] 仓库根（测试可注入）
 * @returns {{keys: Record<string,string>, activeKeyId: string|null, source: string}} 配置
 */
function getPublicKeyConfig(options = {}) {
  const repoRoot = options.repoRoot || REPO_ROOT;
  let result = { keys: { ...BUILTIN.keys }, activeKeyId: BUILTIN.activeKeyId, source: 'builtin' };
  const staticConfig = readKeyFile(path.join(repoRoot, SRC_FILE));
  if (staticConfig) result = { ...staticConfig, source: 'src/config' };
  const runtimeConfig = readKeyFile(path.join(repoRoot, RUNTIME_FILE));
  if (runtimeConfig) {
    result = {
      keys: Object.hasOwn(runtimeConfig, 'keys') ? runtimeConfig.keys : result.keys,
      activeKeyId: Object.hasOwn(runtimeConfig, 'activeKeyId') ? runtimeConfig.activeKeyId : result.activeKeyId,
      source: 'data'
    };
  }
  return result;
}

/**
 * 公钥列表（给 GET /public-key 展示，绝不包含私钥）
 *
 * @param {object} [config=getPublicKeyConfig()] getPublicKeyConfig 的返回值
 * @returns {Array<{keyId:string, pem:string, active:boolean}>} 公钥列表
 */
function listPublicKeys(config = getPublicKeyConfig()) {
  return Object.entries(config.keys || {}).map(([keyId, pem]) => ({
    keyId,
    pem,
    active: keyId === config.activeKeyId
  }));
}

export { BUILTIN, SRC_FILE, RUNTIME_FILE, readKeyFile, getPublicKeyConfig, listPublicKeys };

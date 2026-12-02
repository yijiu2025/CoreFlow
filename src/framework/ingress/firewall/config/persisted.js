/**
 * 防火墙持久化配置的**启动期读取**（framework 层）
 *
 * 为什么这件事必须住在 framework：防护核心（`05-firewall`）要在 `08-api` **之前**注册
 * `@fastify/rate-limit`（该插件用 `onRoute` 钩子给「之后注册的路由」挂限流配置），
 * 而核心在**注册期**就要读 `defense.enableRateLimit` 来决定「注册不注册 / 全局桶开不开」。
 * 配置加载原先住在 app 层（`app/firewall/dao` 的 `initDao`），只能等 `10-apps` 才跑 ——
 * 于是框架要么拿默认值误判开关，要么反过来 import app（依赖方向颠倒）。
 * 现在读取下沉到这里，`05-firewall` 不再需要认识 app。
 *
 * ── 分工（两层各管一段，互不依赖）──
 *   framework（本文件）：启动期**读**一次 + 注册读取器 —— 保证核心拿到真实策略；
 *   app/firewall/dao：加载时重读同一文件并**覆盖**读取器（`registerSettingsReader`
 *     的覆盖语义是刻意的），随后负责面板写入 / 落盘 / 名单同步。
 * 两者读同一个文件，值一致；app 被卸载时本文件仍能给出完整策略。
 *
 * ── 节点信息（2026-12-02）──
 * 同一个 `firewall_config.json` 的顶层 `serverNode` 保存防御节点定位信息，
 * 供遥测大盘地图渲染。与 securitySettings 一样走整文件读改写，互不覆盖。
 *
 * @author yijiu2025
 * @since 2026-11-02
 * @since 2026-12-02 增加节点信息读写
 */
import fs from 'node:fs';
import { DEFAULT_SECURITY_SETTINGS } from './defaults.js';
import { dataFile, ensureDataDir } from '../../../config/paths.js';
import { dropMisplacedDefenseKeys } from './validate.js';
import { sanitizeSecuritySettings, normalizeSettingsPatch } from './schema.js';
import { registerSettingsReader } from '../interface/config-access.js';
import { createLogger } from '../../../support/log/index.js';

const log = createLogger('framework.firewall.config.persisted');

/**
 * 持久化文件路径（`data/firewall_config.json`，仓库根的运行期数据目录）
 *
 * 单一来源：app 层的 `config/config.js` 从这里 re-export，避免两处各写一份相对路径。
 */
const FIREWALL_FILE = dataFile('firewall_config.json');

/** 当前生效的安全策略 */
let settings = clone(DEFAULT_SECURITY_SETTINGS);

/** 防御节点定位信息（遥测大盘地图用；管理员可在后台改） */
const DEFAULT_SERVER_NODE = {
  name: '核心防御节点',
  country: '中国',
  region: '河南',
  city: '郑州',
  ip: '127.0.0.1',
  lat: 34.75,
  lon: 113.65,
  lastUpdate: null
};
let serverNode = { ...DEFAULT_SERVER_NODE };

/** 深拷贝（仅处理 plain object / array；其余按值返回） */
function clone(value) {
  if (Array.isArray(value)) return value.map(clone);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = clone(v);
    return out;
  }
  return value;
}

/**
 * 深合并：plain object 递归，其余（含数组）由 source 覆盖 target
 *
 * 数组整体替换而不是拼接 —— 名单类配置若拼接，删过的条目会「复活」。
 */
function deepMerge(target, source) {
  const out = clone(target);
  if (!source || typeof source !== 'object' || Array.isArray(source)) return out;
  for (const [key, val] of Object.entries(source)) {
    const base = out[key];
    if (
      val &&
      typeof val === 'object' &&
      !Array.isArray(val) &&
      base &&
      typeof base === 'object' &&
      !Array.isArray(base)
    ) {
      out[key] = deepMerge(base, val);
    } else {
      out[key] = clone(val);
    }
  }
  return out;
}

/**
 * 从磁盘加载持久化策略并注册配置读取器
 *
 * 幂等：可重复调用。文件缺失 / 解析失败都不抛错 —— 防护核心必须能带默认策略启动。
 *
 * @returns {boolean} 是否成功读到磁盘配置
 */
function loadPersistedSettings() {
  let loaded = false;
  try {
    if (fs.existsSync(FIREWALL_FILE)) {
      const raw = JSON.parse(fs.readFileSync(FIREWALL_FILE, 'utf-8'));
      if (raw?.serverNode && typeof raw.serverNode === 'object' && !Array.isArray(raw.serverNode)) {
        serverNode = { ...DEFAULT_SERVER_NODE, ...raw.serverNode };
      }
      if (raw?.securitySettings) {
        // 形状校验：属于 defense 的键写在顶层 → 剔除 + 告警一次（不迁移、不兼容）。
        const { settings: normalized, misplaced } = dropMisplacedDefenseKeys(raw.securitySettings);
        if (misplaced.length > 0) {
          log.warn(
            `⚠️ [Firewall] ${FIREWALL_FILE} 里这些 defense 键写在了 securitySettings 顶层：` +
              `${misplaced.join(', ')} —— 顶层值已忽略（生效值见 securitySettings.defense.*）。` +
              `请把它们移到 defense 下`
          );
        }
        // 值级校验：形状对了不代表值能用
        const sanitized = sanitizeSecuritySettings(deepMerge(DEFAULT_SECURITY_SETTINGS, normalized));
        if (sanitized.problems.length > 0) {
          log.warn(
            `⚠️ [Firewall] ${FIREWALL_FILE} 里有 ${sanitized.problems.length} 处配置不合法，` +
              `已按默认值处理：${sanitized.problems.map(p => `${p.key}（${p.message}）`).join('；')}`
          );
        }
        settings = deepMerge(DEFAULT_SECURITY_SETTINGS, sanitized.value);
        loaded = true;
      }
    }
  } catch (err) {
    log.warn(`⚠️ [Firewall] 读取持久化配置失败，回退默认策略: ${err.message}`);
  }

  // 覆盖式注册：先于 app 生效；app 层 dao 加载后会用同一文件的单例再覆盖一次
  registerSettingsReader(() => settings);
  return loaded;
}

/** 读取当前生效的节点信息（副本，调用方改了不影响内存单例） */
function getServerNode() {
  return clone(serverNode);
}

/**
 * 读取当前磁盘上的完整配置（settings + serverNode），供面板整文件展示
 *
 * 敏感地址（alert.webhookUrl 等）不在这里过滤 —— 该接口要求 FIREWALL.READ，
 * 与 settings 接口同一权限级别。
 */
function readPersistedConfig() {
  return { securitySettings: clone(settings), serverNode: clone(serverNode) };
}

/**
 * 更新安全策略并落盘（管理后台「安全策略配置」的唯一写入口）
 *
 * 🔴 三条硬约束：
 *   1. **整文件读改写**：`firewall_config.json` 还有 `serverNode` 等顶层键，不能写成只有
 *      `securitySettings` 的新文件。
 *   2. **读取点零延迟**：`settings` 是模块级单例，`registerSettingsReader` 注册的是返回它的
 *      闭包 —— 替换引用后所有 `readSecuritySettings()` 调用点立刻拿到新值。
 *   3. **非法值不落盘**：走与加载期同一套归位 + 清洗，有问题直接抛错给 API 层报 400。
 *
 * @param {object} patch 请求体（`defense` 子对象，或忘套 defense 时摊在顶层的 defense 键）
 * @returns {{value: object, misplaced: string[]}} 生效配置与被归位的错位键
 */
function updatePersistedSettings(patch) {
  const normalized = normalizeSettingsPatch(patch);
  if (!normalized.value || typeof normalized.value !== 'object' || Array.isArray(normalized.value)) {
    throw new TypeError('配置必须是对象');
  }

  const merged = deepMerge(settings, normalized.value);
  const cleaned = sanitizeSecuritySettings(merged);
  if (cleaned.problems.length > 0) {
    throw new Error(`配置不合法：${cleaned.problems.map(p => `${p.key}（${p.message}）`).join('；')}`);
  }
  const next = deepMerge(DEFAULT_SECURITY_SETTINGS, cleaned.value);

  let raw = {};
  if (fs.existsSync(FIREWALL_FILE)) {
    try {
      raw = JSON.parse(fs.readFileSync(FIREWALL_FILE, 'utf-8')) || {};
    } catch (err) {
      throw new Error(`读取 ${FIREWALL_FILE} 失败，已中止写入：${err.message}`, { cause: err });
    }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) raw = {};
  }
  const output = { ...raw, securitySettings: next };
  ensureDataDir();
  fs.writeFileSync(FIREWALL_FILE, `${JSON.stringify(output, null, 2)}\n`, 'utf-8');

  settings = next;
  return { value: settings, misplaced: normalized.misplaced };
}

/**
 * 更新节点定位信息并落盘（PATCH 语义：只合并显式传入的字段）
 *
 * 坐标做范围校验（lat ±90 / lon ±180），避免地图组件拿到非法坐标画到画布外。
 * 名称/地区/城市强制字符串，防止把对象塞进去污染面板渲染。
 *
 * @param {object} patch 节点字段
 * @returns {object} 更新后的节点信息
 */
function updateServerNodeMetadata(patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    throw new TypeError('节点信息必须是对象');
  }
  const allowed = ['name', 'country', 'region', 'city', 'ip', 'lat', 'lon'];
  const next = { ...serverNode };
  for (const key of allowed) {
    if (!Object.hasOwn(patch, key)) continue;
    const value = patch[key];
    if (key === 'lat' || key === 'lon') {
      if (value === null || value === '') {
        next[key] = null;
        continue;
      }
      const num = Number(value);
      const limit = key === 'lat' ? 90 : 180;
      if (!Number.isFinite(num) || Math.abs(num) > limit) {
        throw new Error(`${key} 超出合法范围（-${limit} ~ ${limit}）`);
      }
      next[key] = num;
    } else {
      if (value !== null && typeof value !== 'string') {
        throw new Error(`${key} 必须是字符串`);
      }
      next[key] = value == null ? '' : value.slice(0, 100);
    }
  }
  next.lastUpdate = new Date().toISOString();
  serverNode = next;

  let raw = {};
  if (fs.existsSync(FIREWALL_FILE)) {
    try {
      raw = JSON.parse(fs.readFileSync(FIREWALL_FILE, 'utf-8')) || {};
    } catch (err) {
      throw new Error(`读取 ${FIREWALL_FILE} 失败，已中止写入：${err.message}`, { cause: err });
    }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) raw = {};
  }
  const output = { ...raw, serverNode };
  ensureDataDir();
  fs.writeFileSync(FIREWALL_FILE, `${JSON.stringify(output, null, 2)}\n`, 'utf-8');
  return clone(serverNode);
}

export {
  FIREWALL_FILE,
  DEFAULT_SERVER_NODE,
  loadPersistedSettings,
  updatePersistedSettings,
  getServerNode,
  readPersistedConfig,
  updateServerNodeMetadata
};

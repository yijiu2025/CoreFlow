/**
 * 手动名单变更的纯逻辑（去重 / 校验 / 差集）
 *
 * API 层负责「读当前配置 → 调本模块算出新数组 → 调 persisted 落盘 → 记审计」。
 * 把算数组的部分单独留成纯函数，是为了能脱离 Redis / 磁盘直接测边界：
 *   · add 不去重 ⇒ 同一 IP 被点十次就在配置里躺十行
 *   · remove 按 index 删 ⇒ 批量删除时后面的元素会跳过
 *   · IP 不校验 ⇒ 前端误粘一段中文进 manualBlacklistIps，防护核心拿它当前缀匹配
 *
 * 🔴 `manualBlacklistUsers` 的执行点匹配 uid / userId / username / email 四种标识
 *    （见 block-manager.js 的 isUserManuallyBlocked），所以用户标识这里只做非空与
 *    长度校验，不强迫必须是用户名或邮箱。
 *
 * @author yijiu2025
 * @since 2026-12-02
 */
import net from 'node:net';

/** 名单类型 → defense 数组键 */
const MANUAL_LIST_KEYS = Object.freeze({
  blackIps: 'manualBlacklistIps',
  blackUsers: 'manualBlacklistUsers',
  whiteIps: 'manualWhitelistIps'
});

/** 动态名单（Redis）不做配置写，这里只列出来供 API 层分派 */
const DYNAMIC_LISTS = Object.freeze(['blocked', 'activeWhitelist']);

/** IPv4/IPv6 CIDR：net.isIP 不认 CIDR，单独判 */
const CIDR_RE = /^(?:\d{1,3}\.){3}\d{1,3}\/\d{1,2}$|^[0-9a-fA-F:]+\/\d{1,3}$/;

/** 单个值是否适合放进该名单 */
function isValidValue(list, value) {
  if (typeof value !== 'string') return false;
  const text = value.trim();
  if (!text || text.length > 200 || /[\r\n]/.test(text)) return false;
  if (list === 'blackUsers') return true;
  return net.isIP(text) > 0 || CIDR_RE.test(text);
}

/**
 * 清洗输入：去重、去空、过滤非法值
 *
 * @returns {{values: string[], invalid: string[]}} 合法值与被丢弃的值
 */
function cleanValues(list, input) {
  const values = [];
  const invalid = [];
  const seen = new Set();
  for (const raw of Array.isArray(input) ? input : []) {
    if (typeof raw !== 'string') {
      invalid.push(String(raw));
      continue;
    }
    const text = raw.trim();
    if (!isValidValue(list, text)) {
      invalid.push(text);
      continue;
    }
    if (seen.has(text)) continue;
    seen.add(text);
    values.push(text);
  }
  return { values, invalid };
}

/**
 * 把一批变更应用到 defense 上（纯函数，不修改入参）
 *
 * @param {object} defense 当前 defense（只读）
 * @param {string} list MANUAL_LIST_KEYS 的键
 * @param {'add'|'remove'} op 操作
 * @param {string[]} input 用户输入
 * @returns {{defense: object, applied: string[], invalid: string[], total: number}}
 */
function applyListChange(defense, list, op, input) {
  const key = MANUAL_LIST_KEYS[list];
  if (!key) throw new Error(`不支持的名单类型：${list}`);
  if (op !== 'add' && op !== 'remove') throw new Error(`不支持的操作：${op}`);

  const { values, invalid } = cleanValues(list, input);
  const current = Array.isArray(defense?.[key]) ? defense[key].slice() : [];
  const set = new Set(current);
  const applied = [];

  for (const value of values) {
    if (op === 'add') {
      if (set.has(value)) continue;
      set.add(value);
      current.push(value);
      applied.push(value);
    } else {
      if (!set.has(value)) continue;
      set.delete(value);
      applied.push(value);
    }
  }

  const next = op === 'add' ? current : current.filter(value => set.has(value));
  return {
    defense: { ...defense, [key]: next },
    applied,
    invalid,
    total: next.length
  };
}

export { MANUAL_LIST_KEYS, DYNAMIC_LISTS, isValidValue, cleanValues, applyListChange };

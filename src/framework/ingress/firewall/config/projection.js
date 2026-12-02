/**
 * 安全策略「按区拉取」的字段投影
 *
 * 背景：设置页按功能区拆成 13 个独立页面后，再让每页都 `GET /settings` 拉整份
 * defense 是浪费 —— 打开「人机挑战」却把手动黑名单、告警邮箱等一起传过来，
 * 既增大响应也让前端 baseline 里混着不属于本页的字段，diff 判断容易出错。
 *
 * 🔴 字段清单的唯一来源仍是前端的分区字段表（它同时带 label / kind / 校验提示，
 *    是 UI 元数据，不适合搬到后端）。这里只做「按调用方给的键挑值」的纯投影，
 *    后端不复制一份 section → keys 映射。READ 权限本来就能读全量配置，
 *    按 keys 过滤只是少给，不会越权。
 *
 * ── 安全约束 ──
 * · 路径最多 3 段（如 `geoRules.overseasLimit`），更深的一律忽略。
 * · `__proto__` / `constructor` / `prototype` 直接拒绝，避免原型污染。
 * · 只拷贝 defense 上真实存在的键（hasOwnProperty），不发明默认值。
 *
 * @author yijiu2025
 * @since 2026-12-02
 */
const FORBIDDEN_SEGMENTS = new Set(['__proto__', 'constructor', 'prototype']);

/** 逗号分隔的 query 参数 → 去重后的路径数组 */
function parseKeys(raw) {
  if (typeof raw !== 'string' || !raw) return [];
  const keys = [];
  const seen = new Set();
  for (const part of raw.split(',')) {
    const key = part.trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    keys.push(key);
  }
  return keys;
}

/**
 * 按路径投影 defense
 *
 * @param {object} defense 完整 defense（只读）
 * @param {string[]} keys 路径列表，如 ['manualBlacklistIps', 'geoRules.overseasLimit']
 * @returns {object} 只含请求键的新对象；嵌套对象只保留被请求的叶子
 */
function pickDefensePaths(defense, keys) {
  const out = {};
  for (const key of keys) {
    const parts = String(key).split('.').filter(Boolean);
    if (parts.length === 0 || parts.length > 3 || parts.some(p => FORBIDDEN_SEGMENTS.has(p))) continue;

    let src = defense;
    let dst = out;
    let valid = true;
    for (let i = 0; i < parts.length - 1; i += 1) {
      const part = parts[i];
      if (!src || typeof src[part] !== 'object' || Array.isArray(src[part])) {
        valid = false;
        break;
      }
      if (!dst[part] || typeof dst[part] !== 'object') dst[part] = {};
      src = src[part];
      dst = dst[part];
    }
    if (!valid) continue;

    const leaf = parts[parts.length - 1];
    if (Object.prototype.hasOwnProperty.call(src, leaf)) dst[leaf] = src[leaf];
  }
  return out;
}

export { parseKeys, pickDefensePaths, FORBIDDEN_SEGMENTS };

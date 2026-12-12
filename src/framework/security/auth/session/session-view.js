/**
 * 设备会话行的展示投影（跨应用复用的纯函数）
 *
 * 为什么下沉到 framework：`src/app/<A>` 禁止 import `src/app/<B>`，而自助端（app/user）
 * 与管理端（api/admin/user）要看的是**同一份**「设备会话列表」，重复行的合并规则、过期推断
 * 一旦各写一份，就会「个人资料页合并了、管理端还露两条」——用户和客服各自看到不同的真相。
 *
 * 🔴 import 规矩：本文件在 `auth/` 内部，**不能** import `../index.js`（门面），会成环。
 *    常量从 `../context/cookie.js` 直接取。
 *
 * @author yijiu2025
 * @since 2026-12-07
 */
import { LONG_SESSION_TTL } from '../context/cookie.js';

/**
 * 会话是否已"过期"（记录还在，但 Redis 侧会话大概率已消失）
 *
 * 表里只存 sha256(sid)，反查不到 `session:<rawSid>`，所以按最后活跃时间 + **最长**
 * 会话 TTL 推断：宁可漏判（把已过期的显示成活跃）也不误判（把记住我的活会话标成过期）。
 *
 * @param {{revoked: boolean|number, last_active?: string|Date|null}} row 设备行
 * @returns {boolean} 是否过期
 */
function isStaleSession(row) {
  if (row.revoked) return false;
  const ts = row.last_active ? new Date(row.last_active).getTime() : 0;
  if (!ts) return false;
  return Date.now() - ts > LONG_SESSION_TTL * 1000;
}

/** 取行的时间戳（ms）；无法解析按 0 处理，排序时垫底 */
function timeOf(value) {
  return value ? new Date(value).getTime() || 0 : 0;
}

/**
 * 同一 (app_id, device_id) 的重复行合并成一条
 *
 * 行粒度名义上是「用户 × 应用 × 设备」，但历史迁移（`admin` 承接了 `console` 的存量行）
 * 会留下同一 key 两行，直接投影就会在「登录设备」里出现两条一模一样的记录。
 *
 * 规则：
 * - 分组键 `app_id + 设备身份`；**设备身份 = `device_id || device_id_original`**。
 *   为什么不能只看 `device_id`：去重迁移（`20261207000001-session-tokens-dedupe-unique-device`）
 *   为了让三列唯一索引能建起来，会把已撤销重复行的 `device_id` 置 NULL，原值留在
 *   `device_id_original`。只看 `device_id` 的话那行会掉进「无设备」分支、单独成一条，
 *   于是"两条一样的设备"变成"一台真设备 + 一条空白设备"，比不合并更糟。
 *   两列都为空才走独立 key（各自保留），否则所有"没有设备码"的行会被并成一条，反而丢数据。
 * - 代表行：`isCurrent(row)` 为真的优先（当前设备必须留在列表里且认得出来），
 *   否则最后活跃时间最大者，再平局取 `id` 大的。
 * - 覆盖三个字段：`id`（自助端"踢这台设备"用行 id，必须是代表行的）、
 *   `last_active`（组内最大值原样，不转字符串，交给上游格式化）、
 *   `revoked`（组内还有任何一行没被撤销 → `false`：这个应用下的活会话还在）。
 * - **不动 `token`**：调用方要拿它和当前会话的 sha256 比，算 `isCurrent`。
 *
 * 输出保持传入顺序（上游 SQL 是 `ORDER BY last_active DESC`）。
 *
 * @param {Array<object>} rows 原始设备行（需含 `device_id_original`，缺了也不报错，只是合并粒度变粗）
 * @param {{isCurrent?: (row: object) => boolean}} [options] 当前设备判定
 * @returns {Array<object>} 合并后的代表行（浅拷贝）
 */
function mergeSameDeviceRows(rows, { isCurrent } = {}) {
  if (!Array.isArray(rows) || rows.length === 0) return [];

  const isCurrentRow = typeof isCurrent === 'function' ? isCurrent : () => false;
  const groups = new Map();

  for (const row of rows) {
    if (!row) continue;
    const identity = row.device_id || row.device_id_original;
    const key = identity ? `${row.app_id}\u0000${identity}` : `\u0000no-device\u0000${row.id}`;
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }

  const merged = [];
  for (const group of groups.values()) {
    let pick = group[0];
    let pickCurrent = isCurrentRow(pick);
    let pickTime = timeOf(pick.last_active);

    let maxTime = pickTime;
    let maxLastActive = pick.last_active;
    let anyAlive = !pick.revoked;

    for (let i = 1; i < group.length; i += 1) {
      const row = group[i];
      const current = isCurrentRow(row);
      const time = timeOf(row.last_active);

      if (!row.revoked) anyAlive = true;
      if (time > maxTime) {
        maxTime = time;
        maxLastActive = row.last_active;
      }

      // 当前设备优先；同为当前设备、或都不是当前设备时，按活跃时间、再按 id 取大
      if (current && !pickCurrent) {
        pick = row;
        pickCurrent = true;
        pickTime = time;
        continue;
      }
      if (current !== pickCurrent) continue;
      if (time > pickTime) {
        pick = row;
        pickTime = time;
      } else if (time === pickTime && Number(row.id) > Number(pick.id)) {
        pick = row;
      }
    }

    merged.push({ ...pick, id: pick.id, last_active: maxLastActive, revoked: !anyAlive });
  }

  return merged;
}

/**
 * 三态判定里的「已过期」：优先用精确存活集合，读不到才回落到 TTL 推断
 *
 * `liveTokens` 来自 `listLiveTokenHashes(userId)`（Redis 反查），能准确说出
 * "这条记录的会话是否还在"。传 `null`（Redis 不可用）时退回 `isStaleSession`
 * 的保守推断 —— 宁可把已过期的显示成活跃，也不能把活会话标成过期。
 *
 * @param {{revoked: boolean|number, token?: string, last_active?: string|Date|null}} row 设备行
 * @param {Set<string>|null} [liveTokens] 存活 token 哈希集合
 * @returns {boolean} 是否已过期
 */
function resolveStale(row, liveTokens) {
  if (row.revoked) return false;
  if (liveTokens instanceof Set) return !liveTokens.has(String(row.token || ''));
  return isStaleSession(row);
}

export { isStaleSession, mergeSameDeviceRows, resolveStale };

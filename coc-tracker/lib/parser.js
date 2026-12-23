/**
 * 部落冲突数据解析
 * 从粘贴的 JSON 快照中提取带 timer 的升级项，并换算预计完成时间。
 */

const CATEGORY_META = {
  buildings: { label: '建筑' },
  buildings2: { label: '夜世界建筑' },
  traps: { label: '陷阱' },
  traps2: { label: '夜世界陷阱' },
  units: { label: '兵种' },
  units2: { label: '夜世界兵种' },
  siege_machines: { label: '攻城机器' },
  heroes: { label: '英雄' },
  heroes2: { label: '夜世界英雄' },
  spells: { label: '法术' },
  pets: { label: '宠物' },
  equipment: { label: '英雄装备' }
};

const HERO_NAMES = {
  28000000: '野蛮人之王',
  28000001: '弓箭女皇',
  28000002: '大守护者',
  28000003: '战争机器',
  28000004: '飞盾战神',
  28000005: '战争直升机',
  28000006: '亡灵王子'
};

/**
 * 构造带错误码的解析错误
 *
 * @param {string} message 错误信息
 * @returns {Error}
 */
function createSnapshotError(message) {
  const err = new Error(message);
  err.code = 'INVALID_SNAPSHOT';
  err.statusCode = 400;
  return err;
}

/**
 * 尝试解析 JSON，失败返回 undefined
 *
 * @param {string} text 文本
 * @returns {unknown}
 */
function tryParseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/**
 * 解析升级项展示名称
 *
 * @param {string} category 分组名
 * @param {number|string|null} data 数据 ID
 * @returns {string}
 */
function resolveLabel(category, data) {
  if ((category === 'heroes' || category === 'heroes2') && HERO_NAMES[String(data)]) {
    return HERO_NAMES[String(data)];
  }
  const meta = CATEGORY_META[category] || { label: '项目' };
  return data === null || data === undefined ? meta.label : `${meta.label} #${data}`;
}

/**
 * 从快照对象提取所有带 timer 的升级项
 *
 * @param {object} snapshot 已解析的快照对象（timestamp 单位为秒）
 * @returns {Array<object>} 升级项列表（按完成时间升序）
 */
function buildUpgrades(snapshot) {
  const upgrades = [];
  const seen = new Map();

  for (const category of Object.keys(CATEGORY_META)) {
    const list = snapshot[category];
    if (!Array.isArray(list)) continue;

    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const timer = Number(item.timer);
      if (!Number.isFinite(timer) || timer <= 0) continue;

      const data = item.data ?? null;
      const lvlValue = item.lvl === undefined || item.lvl === null ? null : Number(item.lvl);
      const lvl = Number.isFinite(lvlValue) ? lvlValue : null;
      const timerSec = Math.floor(timer);
      const finishAt = (snapshot.timestamp + timerSec) * 1000;
      const baseKey = `${category}:${data}:${finishAt}`;
      const ordinal = seen.get(baseKey) || 0;
      seen.set(baseKey, ordinal + 1);

      upgrades.push({
        key: `${baseKey}:${ordinal}`,
        category,
        categoryLabel: CATEGORY_META[category].label,
        data,
        lvl,
        label: resolveLabel(category, data),
        timerSec,
        finishAt,
        helperRecurrent: Boolean(item.helper_recurrent)
      });
    }
  }

  upgrades.sort((a, b) => a.finishAt - b.finishAt || a.key.localeCompare(b.key));
  return upgrades;
}

/**
 * 解析粘贴的快照文本
 *
 * @param {string} input 用户粘贴的原始文本
 * @returns {{ tag: string, timestamp: number, upgrades: Array<object> }}
 * @throws {Error} 错误码为 INVALID_SNAPSHOT
 */
function parseSnapshotText(input) {
  if (typeof input !== 'string') throw createSnapshotError('数据必须是 JSON 文本');
  const text = input.trim();
  if (!text) throw createSnapshotError('粘贴内容为空');

  let parsed = tryParseJson(text);
  if (parsed === undefined) {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start >= 0 && end > start) {
      parsed = tryParseJson(text.slice(start, end + 1));
    }
  }
  if (parsed === undefined) throw createSnapshotError('JSON 解析失败，请确认粘贴的是完整数据');
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw createSnapshotError('数据格式不对：顶层必须是 JSON 对象');
  }

  const timestamp = Number(parsed.timestamp);
  if (!Number.isFinite(timestamp) || timestamp <= 0) {
    throw createSnapshotError('数据缺少有效的 timestamp 字段');
  }
  const tag = typeof parsed.tag === 'string' && parsed.tag.trim() ? parsed.tag.trim() : '';
  const upgrades = buildUpgrades({ ...parsed, timestamp });

  return { tag, timestamp, upgrades };
}

export { CATEGORY_META, parseSnapshotText, buildUpgrades, resolveLabel };

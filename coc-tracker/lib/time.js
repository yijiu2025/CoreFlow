/**
 * 时间与时区工具
 * 所有展示与每日定时判断统一使用配置时区（默认 Asia/Shanghai）。
 */

function pad2(value) {
  return String(value).padStart(2, '0');
}

/**
 * 解析 HH:MM 时间，非法时回退默认值
 *
 * @param {unknown} value 环境变量原始值
 * @param {string} [fallback='20:00'] 回退时间
 * @returns {{ text: string, minutes: number }}
 */
function normalizeClock(value, fallback = '20:00') {
  const tryParse = raw => {
    const match = /^(\d{1,2}):(\d{2})$/.exec(String(raw ?? '').trim());
    if (!match) return null;
    const hour = Number(match[1]);
    const minute = Number(match[2]);
    if (hour > 23 || minute > 59) return null;
    return { text: `${pad2(hour)}:${pad2(minute)}`, minutes: hour * 60 + minute };
  };

  const parsed = tryParse(value);
  if (parsed) return parsed;

  if (value !== undefined && value !== null && String(value).trim() !== '') {
    console.warn(`[coc-tracker] 时间格式无效: ${value}，回退为 ${fallback}`);
  }
  return tryParse(fallback) || { text: '20:00', minutes: 20 * 60 };
}

/**
 * 校验 IANA 时区，非法时回退 Asia/Shanghai
 *
 * @param {unknown} value 环境变量原始值
 * @param {string} [fallback='Asia/Shanghai'] 回退时区
 * @returns {string}
 */
function normalizeTimeZone(value, fallback = 'Asia/Shanghai') {
  const candidate = typeof value === 'string' && value.trim() ? value.trim() : fallback;
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: candidate }).format(new Date());
    return candidate;
  } catch {
    console.warn(`[coc-tracker] 时区无效: ${candidate}，回退为 ${fallback}`);
    return fallback;
  }
}

/**
 * 获取某时刻在指定时区下的日期与分钟数
 *
 * @param {number} ms 毫秒时间戳
 * @param {string} timeZone IANA 时区
 * @returns {{ date: string, hour: number, minute: number, minutes: number, time: string }}
 */
function getZonedParts(ms, timeZone) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(new Date(ms));

  const map = {};
  for (const part of parts) {
    if (part.type !== 'literal') map[part.type] = part.value;
  }
  const hour = Number(map.hour);
  const minute = Number(map.minute);
  return {
    date: `${map.year}-${map.month}-${map.day}`,
    hour,
    minute,
    minutes: hour * 60 + minute,
    time: `${pad2(hour)}:${pad2(minute)}`
  };
}

/**
 * 格式化为 YYYY-MM-DD HH:mm
 *
 * @param {number} ms 毫秒时间戳
 * @param {string} timeZone IANA 时区
 * @returns {string}
 */
function formatDateTime(ms, timeZone) {
  if (!Number.isFinite(ms)) return '-';
  const parts = getZonedParts(ms, timeZone);
  return `${parts.date} ${parts.time}`;
}

/**
 * 格式化剩余时长（向上取整到秒）
 *
 * @param {number} ms 剩余毫秒数
 * @returns {string}
 */
function formatDuration(ms) {
  if (!Number.isFinite(ms)) return '-';
  const totalSec = Math.ceil(ms / 1000);
  if (totalSec <= 0) return '已完成';
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  const pieces = [];
  if (days > 0) pieces.push(`${days} 天`);
  if (hours > 0) pieces.push(`${hours} 小时`);
  if (minutes > 0) pieces.push(`${minutes} 分钟`);
  if (pieces.length === 0) pieces.push(`${seconds} 秒`);
  return pieces.join(' ');
}

/**
 * 格式化过去时间距今多久
 *
 * @param {number} ms 过去的毫秒时间差
 * @returns {string}
 */
function formatAge(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '刚刚';
  const totalSec = Math.floor(ms / 1000);
  if (totalSec < 60) return '刚刚';
  const minutes = Math.floor(totalSec / 60);
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小时前`;
  const days = Math.floor(hours / 24);
  return `${days} 天前`;
}

/**
 * 转义 HTML 特殊字符
 *
 * @param {unknown} value 原始值
 * @returns {string}
 */
function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export { normalizeClock, normalizeTimeZone, getZonedParts, formatDateTime, formatDuration, formatAge, escapeHtml };

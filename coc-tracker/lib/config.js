/**
 * 环境变量配置加载
 * 全部配置来自环境变量，缺省值保证开箱即可本地运行。
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeClock, normalizeTimeZone, formatClockMinutes, isQuietMinutes } from './time.js';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(currentDir, '..');

/**
 * 解析布尔值环境变量
 *
 * @param {unknown} value 原始值
 * @param {boolean} fallback 缺省值
 * @returns {boolean}
 */
function toBoolean(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).trim().toLowerCase());
}

/**
 * 解析整数环境变量，非法时回退默认值
 *
 * @param {unknown} value 原始值
 * @param {number} fallback 缺省值
 * @param {{ name: string, min: number, max: number }} range 取值范围
 * @returns {number}
 */
function toInteger(value, fallback, range) {
  if (value === undefined || value === null || String(value).trim() === '') return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < range.min || parsed > range.max) {
    console.warn(`[coc-tracker] ${range.name} 无效: ${value}，回退为 ${fallback}`);
    return fallback;
  }
  return parsed;
}

/**
 * 解析正数环境变量
 *
 * @param {unknown} value 原始值
 * @param {number} fallback 缺省值
 * @param {string} name 变量名
 * @returns {number}
 */
function toPositiveNumber(value, fallback, name) {
  if (value === undefined || value === null || String(value).trim() === '') return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    console.warn(`[coc-tracker] ${name} 无效: ${value}，回退为 ${fallback}`);
    return fallback;
  }
  return parsed;
}

/**
 * 加载配置
 *
 * @param {NodeJS.ProcessEnv} [env=process.env] 环境变量
 * @returns {object}
 */
function loadConfig(env = process.env) {
  const evening = normalizeClock(env.COC_EVENING_TIME, '20:00');
  const summary = normalizeClock(env.COC_SUMMARY_TIME, '22:00');
  const sleepStart = normalizeClock(env.COC_SLEEP_START ?? '00:00', '00:00');
  const sleepEnd = normalizeClock(env.COC_SLEEP_END ?? '08:00', '08:00');
  const sleepEnabled = sleepStart.minutes !== sleepEnd.minutes;
  if (!sleepEnabled) {
    console.warn('[coc-tracker] COC_SLEEP_START 与 COC_SLEEP_END 相同，睡眠免打扰已禁用');
  }
  const bedtimeBeforeMin = toInteger(env.COC_BEDTIME_BEFORE_MIN, 30, {
    name: 'COC_BEDTIME_BEFORE_MIN',
    min: 1,
    max: 720
  });
  const bedtimeMinutes = (sleepStart.minutes - bedtimeBeforeMin + 1440) % 1440;
  if (isQuietMinutes(evening.minutes, sleepStart.minutes, sleepEnd.minutes, sleepEnabled)) {
    console.warn(`[coc-tracker] 晚间清单时间 ${evening.text} 落在睡眠时段内，将被跳过`);
  }
  if (isQuietMinutes(summary.minutes, sleepStart.minutes, sleepEnd.minutes, sleepEnabled)) {
    console.warn(`[coc-tracker] 每日汇总时间 ${summary.text} 落在睡眠时段内，将被跳过`);
  }
  const smtpPort = toInteger(env.SMTP_PORT, 465, { name: 'SMTP_PORT', min: 1, max: 65535 });
  const smtpSecure = toBoolean(env.SMTP_USE_SSL ?? env.SMTP_SECURE, smtpPort === 465);

  return {
    port: toInteger(env.PORT ?? env.COC_PORT, 8787, { name: 'PORT', min: 1, max: 65535 }),
    host: env.HOST || '0.0.0.0',
    dataDir: path.resolve(projectRoot, 'data'),
    timeZone: normalizeTimeZone(env.COC_TZ || env.TZ, 'Asia/Shanghai'),
    eveningTime: evening.text,
    eveningMinutes: evening.minutes,
    eveningWindowHours: toPositiveNumber(env.COC_EVENING_WINDOW_HOURS, 12, 'COC_EVENING_WINDOW_HOURS'),
    remindBeforeMin: toPositiveNumber(env.COC_REMIND_BEFORE_MIN, 60, 'COC_REMIND_BEFORE_MIN'),
    summaryTime: summary.text,
    summaryMinutes: summary.minutes,
    sleepStart: sleepStart.text,
    sleepStartMinutes: sleepStart.minutes,
    sleepEnd: sleepEnd.text,
    sleepEndMinutes: sleepEnd.minutes,
    sleepEnabled,
    bedtimeBeforeMin,
    bedtimeMinutes,
    bedtimeTime: formatClockMinutes(bedtimeMinutes),
    tickIntervalMs: toInteger(env.COC_TICK_INTERVAL_MS, 15000, {
      name: 'COC_TICK_INTERVAL_MS',
      min: 1000,
      max: 3600000
    }),
    accessUser: env.COC_ACCESS_USER || 'admin',
    accessPassword: env.COC_ACCESS_PASSWORD || '',
    mailTo: env.COC_MAIL_TO || env.SMTP_USER || '',
    mailPrefix: env.COC_MAIL_PREFIX ?? '【部落冲突提醒】',
    mailMode: (env.COC_MAIL_MODE || 'smtp').toLowerCase(),
    smtp: {
      host: env.SMTP_SERVER || env.SMTP_HOST || '',
      port: smtpPort,
      secure: smtpSecure,
      user: env.SMTP_USER || '',
      pass: env.SMTP_PASSWORD || env.SMTP_PASS || '',
      from: env.SMTP_FROM || env.SMTP_USER || ''
    }
  };
}

export { loadConfig };

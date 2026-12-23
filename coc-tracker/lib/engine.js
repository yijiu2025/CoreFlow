/**
 * 提醒引擎
 * 根据最新快照与当前时间计算应发送的邮件，负责去重、失败退避与状态持久化。
 */
import { parseSnapshotText } from './parser.js';
import { formatDateTime, getZonedParts, isQuietMinutes, addDaysToDateString, zonedTimeToUtcMs } from './time.js';
import {
  renderEveningDigest,
  renderPreFinishReminder,
  renderBedtimeDigest,
  renderCompletion,
  renderSummary,
  renderTestEmail
} from './templates.js';

const RETRY_BACKOFF_MS = 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_HISTORY = 100;
const MAX_COMPLETIONS = 200;

/**
 * 创建提醒引擎
 *
 * @param {object} options 参数
 * @param {object} options.state 状态对象（会被就地修改并持久化）
 * @param {object} options.config 配置
 * @param {object} options.mailer 邮件发送器
 * @param {Function} [options.save] 状态保存函数
 * @param {Function} [options.nowFn] 当前时间函数（测试可注入）
 * @param {object} [options.logger] 日志对象
 * @returns {object}
 */
function createEngine({ state, config, mailer, save, nowFn = () => Date.now(), logger = console }) {
  const failureUntil = new Map();
  let ticking = false;

  /**
   * 判断某个通知键是否已过失败退避期
   *
   * @param {string} key 通知键
   * @param {number} now 当前时间
   * @returns {boolean}
   */
  function canTry(key, now) {
    const until = failureUntil.get(key);
    if (!until) return true;
    if (now >= until) {
      failureUntil.delete(key);
      return true;
    }
    return false;
  }

  /**
   * 记录发送成功，清理失败退避
   *
   * @param {Array<string>} keys 通知键
   */
  function markSuccess(keys) {
    for (const key of keys) failureUntil.delete(key);
  }

  /**
   * 记录发送失败，写入退避与最近错误
   *
   * @param {Array<string>} keys 通知键
   * @param {string} error 错误信息
   * @param {number} now 当前时间
   */
  function markFailure(keys, error, now) {
    for (const key of keys) failureUntil.set(key, now + RETRY_BACKOFF_MS);
    state.lastError = { at: new Date(now).toISOString(), message: error || '发送失败' };
    logger.error(`[coc-tracker] 邮件发送失败: ${error || '未知错误'}`);
  }

  /**
   * 调用邮件发送器并统一结果
   *
   * @param {{ subject: string, html: string, text: string }} message 邮件
   * @returns {Promise<{ ok: boolean, messageId?: string, error?: string }>}
   */
  async function sendWithResult(message) {
    try {
      const result = await mailer.send(message);
      if (result && result.ok) return result;
      return { ok: false, error: (result && result.error) || '发送失败' };
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : String(err) };
    }
  }

  /**
   * 追加历史记录
   *
   * @param {number} now 当前时间
   * @param {string} type 类型
   * @param {string} subject 主题
   * @param {object} [extra] 附加信息
   */
  function pushHistory(now, type, subject, extra = {}) {
    state.history.push({ type, subject, at: new Date(now).toISOString(), ...extra });
    if (state.history.length > MAX_HISTORY) {
      state.history = state.history.slice(-MAX_HISTORY);
    }
  }

  /**
   * 清理过期的去重键与历史记录
   */
  function pruneState() {
    const entries = Object.entries(state.notified);
    if (entries.length > 1000) {
      entries.sort((a, b) => String(b[1]).localeCompare(String(a[1])));
      state.notified = Object.fromEntries(entries.slice(0, 500));
    }
    if (state.completions.length > MAX_COMPLETIONS) {
      state.completions = state.completions.slice(-MAX_COMPLETIONS);
    }
    if (state.history.length > MAX_HISTORY) {
      state.history = state.history.slice(-MAX_HISTORY);
    }
  }

  /**
   * 判断某时刻是否落在睡眠免打扰时段
   *
   * @param {number} ms 毫秒时间戳
   * @returns {boolean}
   */
  function isSleepTimeMs(ms) {
    if (!config.sleepEnabled) return false;
    return isQuietMinutes(
      getZonedParts(ms, config.timeZone).minutes,
      config.sleepStartMinutes,
      config.sleepEndMinutes,
      true
    );
  }

  /**
   * 判断当前分钟是否处于睡前提醒窗口
   *
   * @param {number} minutes 当前分钟数
   * @returns {boolean}
   */
  function isBedtimeWindow(minutes) {
    if (!config.sleepEnabled) return false;
    if (config.bedtimeMinutes < config.sleepStartMinutes) {
      return minutes >= config.bedtimeMinutes && minutes < config.sleepStartMinutes;
    }
    return minutes >= config.bedtimeMinutes || minutes < config.sleepStartMinutes;
  }

  /**
   * 计算下一次睡眠区间 [startMs, endMs)
   *
   * @param {number} now 当前时间
   * @param {object} parts 当前时区时间信息
   * @returns {{ startMs: number, endMs: number }}
   */
  function getUpcomingSleepRange(now, parts) {
    const todayStartMs = zonedTimeToUtcMs(parts.date, config.sleepStartMinutes, config.timeZone);
    const startMs =
      todayStartMs > now
        ? todayStartMs
        : zonedTimeToUtcMs(addDaysToDateString(parts.date, 1), config.sleepStartMinutes, config.timeZone);
    const startDate = getZonedParts(startMs, config.timeZone).date;
    const endDayOffset = config.sleepEndMinutes > config.sleepStartMinutes ? 0 : 1;
    const endMs = zonedTimeToUtcMs(
      addDaysToDateString(startDate, endDayOffset),
      config.sleepEndMinutes,
      config.timeZone
    );
    return { startMs, endMs };
  }

  /**
   * 执行一轮检查并发送到期邮件
   *
   * @returns {Promise<{ skipped: boolean }>}
   */
  async function tick() {
    if (ticking) return { skipped: true };
    ticking = true;
    let changed = false;

    try {
      const now = nowFn();
      const tz = config.timeZone;
      const snapshot = state.snapshot;
      const upgrades = Array.isArray(snapshot?.upgrades) ? snapshot.upgrades : [];
      const parts = getZonedParts(now, tz);
      const quietNow = isQuietMinutes(
        parts.minutes,
        config.sleepStartMinutes,
        config.sleepEndMinutes,
        config.sleepEnabled
      );

      // 1. 完成前提醒（睡眠时段内完成的升级由睡前提醒覆盖；免打扰期间不发信）
      if (!quietNow) {
        const remindBeforeMs = config.remindBeforeMin * 60 * 1000;
        const remindItems = [];
        const remindKeys = [];
        for (const item of upgrades) {
          const notifyKey = `remind:${item.key}`;
          if (state.notified[notifyKey]) continue;
          if (item.finishAt <= now) continue;
          if (isSleepTimeMs(item.finishAt)) continue;
          if (item.finishAt - remindBeforeMs > now) continue;
          if (!canTry(notifyKey, now)) continue;
          remindItems.push(item);
          remindKeys.push(notifyKey);
        }
        if (remindItems.length > 0) {
          const message = renderPreFinishReminder({
            snapshot,
            items: remindItems,
            now,
            timeZone: tz,
            remindBeforeMin: config.remindBeforeMin
          });
          const result = await sendWithResult(message);
          if (result.ok) {
            for (const key of remindKeys) state.notified[key] = new Date(now).toISOString();
            markSuccess(remindKeys);
            state.lastError = null;
            pushHistory(now, 'remind', message.subject, { count: remindItems.length });
            changed = true;
            logger.log(`[coc-tracker] 已发送完成前提醒: ${remindItems.length} 项`);
          } else {
            markFailure(remindKeys, result.error, now);
            changed = true;
          }
        }
      }

      // 2. 升级完成通知：睡眠时段内完成的静默记录（醒来不补发），其余正常发送
      const doneItems = [];
      const doneKeys = [];
      const silentItems = [];
      const silentKeys = [];
      if (snapshot) {
        for (const item of upgrades) {
          const notifyKey = `done:${item.key}`;
          if (state.notified[notifyKey]) continue;
          if (item.finishAt > now) continue;
          if (!canTry(notifyKey, now)) continue;
          if (isSleepTimeMs(item.finishAt)) {
            silentItems.push(item);
            silentKeys.push(notifyKey);
          } else {
            doneItems.push(item);
            doneKeys.push(notifyKey);
          }
        }
      }
      if (silentItems.length > 0) {
        const notifiedAt = new Date(now).toISOString();
        for (let i = 0; i < silentItems.length; i += 1) {
          const item = silentItems[i];
          state.notified[silentKeys[i]] = notifiedAt;
          state.completions.push({
            key: item.key,
            label: item.label,
            lvl: item.lvl,
            category: item.category,
            categoryLabel: item.categoryLabel,
            finishAt: item.finishAt,
            notifiedAt,
            silent: true
          });
        }
        markSuccess(silentKeys);
        changed = true;
        logger.log(`[coc-tracker] 睡眠时段完成的升级已静默记录: ${silentItems.length} 项`);
      }
      if (!quietNow && doneItems.length > 0) {
        const message = renderCompletion({ snapshot, items: doneItems, now, timeZone: tz });
        const result = await sendWithResult(message);
        if (result.ok) {
          const notifiedAt = new Date(now).toISOString();
          for (let i = 0; i < doneItems.length; i += 1) {
            const item = doneItems[i];
            state.notified[doneKeys[i]] = notifiedAt;
            state.completions.push({
              key: item.key,
              label: item.label,
              lvl: item.lvl,
              category: item.category,
              categoryLabel: item.categoryLabel,
              finishAt: item.finishAt,
              notifiedAt
            });
          }
          markSuccess(doneKeys);
          state.lastError = null;
          pushHistory(now, 'done', message.subject, { count: doneItems.length });
          changed = true;
          logger.log(`[coc-tracker] 已发送升级完成通知: ${doneItems.length} 项`);
        } else {
          markFailure(doneKeys, result.error, now);
          changed = true;
        }
      }

      // 3. 每晚即将完成清单（免打扰期间跳过）
      if (!quietNow && parts.minutes >= config.eveningMinutes && state.daily.evening !== parts.date) {
        const windowMs = config.eveningWindowHours * 3600 * 1000;
        const upcoming = upgrades.filter(item => item.finishAt > now && item.finishAt <= now + windowMs);
        if (!snapshot || upcoming.length === 0) {
          state.daily.evening = parts.date;
          changed = true;
        } else {
          const notifyKey = `evening:${parts.date}`;
          if (canTry(notifyKey, now)) {
            const message = renderEveningDigest({
              snapshot,
              items: upcoming,
              now,
              timeZone: tz,
              windowHours: config.eveningWindowHours
            });
            const result = await sendWithResult(message);
            if (result.ok) {
              state.daily.evening = parts.date;
              markSuccess([notifyKey]);
              state.lastError = null;
              pushHistory(now, 'evening', message.subject, { count: upcoming.length });
              changed = true;
              logger.log(`[coc-tracker] 已发送晚间清单: ${upcoming.length} 项`);
            } else {
              markFailure([notifyKey], result.error, now);
              changed = true;
            }
          }
        }
      }

      // 4. 睡前提醒：列出今晚睡眠时段内会完成的升级
      if (config.sleepEnabled && !quietNow && isBedtimeWindow(parts.minutes) && state.daily.bedtime !== parts.date) {
        const { startMs, endMs } = getUpcomingSleepRange(now, parts);
        const overnight = upgrades.filter(item => item.finishAt >= startMs && item.finishAt < endMs);
        if (!snapshot || overnight.length === 0) {
          state.daily.bedtime = parts.date;
          changed = true;
        } else {
          const notifyKey = `bedtime:${parts.date}`;
          if (canTry(notifyKey, now)) {
            const message = renderBedtimeDigest({
              snapshot,
              items: overnight,
              now,
              timeZone: tz,
              sleepStart: config.sleepStart,
              sleepEnd: config.sleepEnd
            });
            const result = await sendWithResult(message);
            if (result.ok) {
              state.daily.bedtime = parts.date;
              markSuccess([notifyKey]);
              state.lastError = null;
              pushHistory(now, 'bedtime', message.subject, { count: overnight.length });
              changed = true;
              logger.log(`[coc-tracker] 已发送睡前提醒: ${overnight.length} 项`);
            } else {
              markFailure([notifyKey], result.error, now);
              changed = true;
            }
          }
        }
      }

      // 5. 每日汇总（免打扰期间跳过）
      if (!quietNow && parts.minutes >= config.summaryMinutes && state.daily.summary !== parts.date) {
        if (!snapshot) {
          state.daily.summary = parts.date;
          changed = true;
        } else {
          const notifyKey = `summary:${parts.date}`;
          if (canTry(notifyKey, now)) {
            const pending = upgrades
              .filter(item => item.finishAt > now)
              .sort((a, b) => a.finishAt - b.finishAt || a.key.localeCompare(b.key));
            const completed24h = state.completions
              .filter(item => item.finishAt >= now - DAY_MS)
              .sort((a, b) => b.finishAt - a.finishAt);
            const upcoming12h = pending.filter(item => item.finishAt <= now + 12 * 3600 * 1000);
            const message = renderSummary({
              snapshot,
              pending,
              completed24h,
              upcoming12h,
              now,
              timeZone: tz
            });
            const result = await sendWithResult(message);
            if (result.ok) {
              state.daily.summary = parts.date;
              markSuccess([notifyKey]);
              state.lastError = null;
              pushHistory(now, 'summary', message.subject, {
                pending: pending.length,
                completed24h: completed24h.length
              });
              changed = true;
              logger.log(`[coc-tracker] 已发送每日汇总: 进行中 ${pending.length} 项`);
            } else {
              markFailure([notifyKey], result.error, now);
              changed = true;
            }
          }
        }
      }

      pruneState();
      if (changed && save) {
        try {
          save(state);
        } catch (err) {
          logger.error(`[coc-tracker] 状态保存失败: ${err.message}`);
        }
      }
      return { skipped: false };
    } finally {
      ticking = false;
    }
  }

  /**
   * 保存新的数据快照（替换旧快照，已完成项的去重键保留）
   *
   * @param {string} text 粘贴的原始文本
   * @returns {object} 新快照
   */
  function setSnapshot(text) {
    const parsed = parseSnapshotText(text);
    const snapshot = {
      tag: parsed.tag,
      timestamp: parsed.timestamp,
      savedAt: new Date(nowFn()).toISOString(),
      upgrades: parsed.upgrades
    };
    state.snapshot = snapshot;
    state.lastError = null;
    if (save) {
      try {
        save(state);
      } catch (err) {
        logger.error(`[coc-tracker] 状态保存失败: ${err.message}`);
      }
    }
    logger.log(`[coc-tracker] 已更新快照 ${snapshot.tag || ''}，追踪 ${snapshot.upgrades.length} 项升级`);
    return snapshot;
  }

  /**
   * 发送测试邮件
   *
   * @returns {Promise<{ ok: boolean, messageId?: string, error?: string, subject: string }>}
   */
  async function sendTestEmail() {
    const now = nowFn();
    const message = renderTestEmail({ config, now });
    const result = await sendWithResult(message);
    if (result.ok) {
      state.lastError = null;
      pushHistory(now, 'test', message.subject);
      if (save) {
        try {
          save(state);
        } catch (err) {
          logger.error(`[coc-tracker] 状态保存失败: ${err.message}`);
        }
      }
    } else {
      state.lastError = { at: new Date(now).toISOString(), message: result.error };
      if (save) {
        try {
          save(state);
        } catch (err) {
          logger.error(`[coc-tracker] 状态保存失败: ${err.message}`);
        }
      }
    }
    return { ...result, subject: `${config.mailPrefix}${message.subject}` };
  }

  /**
   * 生成给网页/API 使用的公开状态
   *
   * @returns {object}
   */
  function getPublicState() {
    const now = nowFn();
    const snapshot = state.snapshot;
    const upgrades = (Array.isArray(snapshot?.upgrades) ? snapshot.upgrades : [])
      .map(item => ({
        ...item,
        finishText: formatDateTime(item.finishAt, config.timeZone),
        remainingSec: Math.max(0, Math.ceil((item.finishAt - now) / 1000)),
        completed: item.finishAt <= now
      }))
      .sort((a, b) => {
        if (a.completed !== b.completed) return a.completed ? 1 : -1;
        return a.finishAt - b.finishAt || a.key.localeCompare(b.key);
      });

    return {
      now,
      snapshot: snapshot
        ? {
            tag: snapshot.tag,
            timestamp: snapshot.timestamp,
            savedAt: snapshot.savedAt,
            dataTimeText: formatDateTime(snapshot.timestamp * 1000, config.timeZone),
            upgrades
          }
        : null,
      completed: state.completions.slice(-30).reverse(),
      history: state.history.slice(-30).reverse(),
      lastError: state.lastError,
      settings: {
        timeZone: config.timeZone,
        eveningTime: config.eveningTime,
        eveningWindowHours: config.eveningWindowHours,
        remindBeforeMin: config.remindBeforeMin,
        summaryTime: config.summaryTime,
        sleepStart: config.sleepStart,
        sleepEnd: config.sleepEnd,
        sleepEnabled: config.sleepEnabled,
        bedtimeBeforeMin: config.bedtimeBeforeMin,
        bedtimeTime: config.bedtimeTime,
        mailTo: config.mailTo,
        mailConfigured: Boolean(mailer.configured),
        mailMode: mailer.mode,
        daily: state.daily
      }
    };
  }

  return {
    tick,
    setSnapshot,
    sendTestEmail,
    getPublicState,
    getState: () => state
  };
}

export { createEngine };

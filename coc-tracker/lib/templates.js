/**
 * 邮件内容模板
 * 同时生成 HTML 与纯文本版本，所有外部数据做 HTML 转义。
 */
import { formatDateTime, formatDuration, formatAge, escapeHtml, getZonedParts } from './time.js';

/**
 * 快照玩家标签（补全 # 前缀）
 *
 * @param {object|null} snapshot 快照
 * @returns {string}
 */
function snapshotTagText(snapshot) {
  if (!snapshot || !snapshot.tag) return '未知玩家';
  return snapshot.tag.startsWith('#') ? snapshot.tag : `#${snapshot.tag}`;
}

/**
 * 快照来源说明（纯文本）
 *
 * @param {object|null} snapshot 快照
 * @param {string} timeZone 时区
 * @returns {string}
 */
function snapshotFooterText(snapshot, timeZone) {
  if (!snapshot) return '当前没有数据快照。';
  return `数据快照：${snapshotTagText(snapshot)} · 数据时间 ${formatDateTime(snapshot.timestamp * 1000, timeZone)}`;
}

/**
 * 快照过期提醒
 *
 * @param {object|null} snapshot 快照
 * @param {number} now 当前毫秒时间戳
 * @returns {string}
 */
function staleText(snapshot, now) {
  if (!snapshot) return '';
  const age = now - snapshot.timestamp * 1000;
  if (age > 24 * 3600 * 1000) {
    return `注意：数据快照生成于 ${formatAge(age)}，已超过 24 小时未更新，计时可能不准确，建议重新粘贴最新数据。`;
  }
  return '';
}

/**
 * 升级项表格（HTML）
 *
 * @param {Array<object>} items 升级项
 * @param {number} now 当前毫秒时间戳
 * @param {string} timeZone 时区
 * @returns {string}
 */
function renderItemsTableHtml(items, now, timeZone) {
  if (!items.length) return '<p style="color:#6b7280">暂无</p>';
  const rows = items
    .map(item => {
      const remaining = item.finishAt > now ? formatDuration(item.finishAt - now) : '已完成';
      const lvl = item.lvl === null || item.lvl === undefined ? '-' : item.lvl;
      const note = item.helperRecurrent ? '（帮手循环升级）' : '';
      return `<tr>
  <td style="padding:6px 10px;border-bottom:1px solid #e5e7eb">${escapeHtml(item.label)}${escapeHtml(note)}</td>
  <td style="padding:6px 10px;border-bottom:1px solid #e5e7eb">${escapeHtml(lvl)}</td>
  <td style="padding:6px 10px;border-bottom:1px solid #e5e7eb">${escapeHtml(remaining)}</td>
  <td style="padding:6px 10px;border-bottom:1px solid #e5e7eb">${escapeHtml(formatDateTime(item.finishAt, timeZone))}</td>
</tr>`;
    })
    .join('');
  return `<table style="border-collapse:collapse;width:100%;font-size:14px">
<thead><tr style="background:#f3f4f6;text-align:left">
  <th style="padding:6px 10px">项目</th><th style="padding:6px 10px">等级</th><th style="padding:6px 10px">剩余</th><th style="padding:6px 10px">预计完成</th>
</tr></thead>
<tbody>${rows}</tbody>
</table>`;
}

/**
 * 升级项文本列表
 *
 * @param {Array<object>} items 升级项
 * @param {number} now 当前毫秒时间戳
 * @param {string} timeZone 时区
 * @returns {string}
 */
function renderItemsText(items, now, timeZone) {
  if (!items.length) return '- 无';
  return items
    .map(item => {
      const lvlText = item.lvl === null || item.lvl === undefined ? '' : `（Lv.${item.lvl}）`;
      const remaining = item.finishAt > now ? `剩余 ${formatDuration(item.finishAt - now)}` : '已完成';
      const note = item.helperRecurrent ? '，帮手循环升级中' : '';
      return `- ${item.label}${lvlText}：${remaining}，预计完成 ${formatDateTime(item.finishAt, timeZone)}${note}`;
    })
    .join('\n');
}

/**
 * 已完成项文本列表
 *
 * @param {Array<object>} items 完成记录
 * @param {string} timeZone 时区
 * @returns {string}
 */
function renderCompletedText(items, timeZone) {
  if (!items.length) return '- 无';
  return items
    .map(item => {
      const lvlText = item.lvl === null || item.lvl === undefined ? '' : `（Lv.${item.lvl}）`;
      return `- ${item.label}${lvlText}：完成时间 ${formatDateTime(item.finishAt, timeZone)}`;
    })
    .join('\n');
}

/**
 * 已完成项表格（HTML）
 *
 * @param {Array<object>} items 完成记录
 * @param {string} timeZone 时区
 * @returns {string}
 */
function renderCompletedTableHtml(items, timeZone) {
  if (!items.length) return '<p style="color:#6b7280">暂无</p>';
  const rows = items
    .map(
      item =>
        `<tr><td style="padding:6px 10px;border-bottom:1px solid #e5e7eb">${escapeHtml(item.label)}</td><td style="padding:6px 10px;border-bottom:1px solid #e5e7eb">${escapeHtml(
          item.lvl === null || item.lvl === undefined ? '-' : item.lvl
        )}</td><td style="padding:6px 10px;border-bottom:1px solid #e5e7eb">${escapeHtml(
          formatDateTime(item.finishAt, timeZone)
        )}</td></tr>`
    )
    .join('');
  return `<table style="border-collapse:collapse;width:100%;font-size:14px">
<thead><tr style="background:#f3f4f6;text-align:left"><th style="padding:6px 10px">项目</th><th style="padding:6px 10px">等级</th><th style="padding:6px 10px">完成时间</th></tr></thead>
<tbody>${rows}</tbody>
</table>`;
}

/**
 * 包装邮件 HTML
 *
 * @param {string} bodyHtml 正文 HTML
 * @param {string} footerText 页脚文本
 * @param {string} warningText 警告文本
 * @returns {string}
 */
function wrapHtml(bodyHtml, footerText, warningText) {
  const warning = warningText
    ? `<p style="color:#b45309;background:#fffbeb;border:1px solid #fde68a;padding:8px 12px;border-radius:6px">${escapeHtml(
        warningText
      )}</p>`
    : '';
  return `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif;color:#111827;line-height:1.6;max-width:680px">
${bodyHtml}
${warning}
<p style="color:#6b7280;font-size:12px;margin-top:18px">${escapeHtml(footerText)}</p>
</div>`;
}

/**
 * 每晚即将完成清单
 *
 * @param {object} params 参数
 * @returns {{ subject: string, html: string, text: string }}
 */
function renderEveningDigest({ snapshot, items, now, timeZone, windowHours }) {
  const subject = `今晚即将完成的升级（${items.length} 项）`;
  const untilText = formatDateTime(now + windowHours * 3600 * 1000, timeZone);
  const footer = snapshotFooterText(snapshot, timeZone);
  const stale = staleText(snapshot, now);
  const text = `未来 ${windowHours} 小时内（截至 ${untilText}）有 ${items.length} 项升级即将完成：

${renderItemsText(items, now, timeZone)}

${stale ? `${stale}\n\n` : ''}${footer}`;
  const bodyHtml = `<h2 style="font-size:18px;margin:0 0 12px">今晚即将完成的升级（${items.length} 项）</h2>
<p>未来 ${windowHours} 小时内（截至 ${escapeHtml(untilText)}）将有 ${items.length} 项升级完成：</p>
${renderItemsTableHtml(items, now, timeZone)}`;
  return { subject, html: wrapHtml(bodyHtml, footer, stale), text };
}

/**
 * 完成前提醒
 *
 * @param {object} params 参数
 * @returns {{ subject: string, html: string, text: string }}
 */
function renderPreFinishReminder({ snapshot, items, now, timeZone, remindBeforeMin }) {
  const subject = `升级即将完成（${items.length} 项）`;
  const footer = snapshotFooterText(snapshot, timeZone);
  const stale = staleText(snapshot, now);
  const text = `以下升级将在约 ${remindBeforeMin} 分钟内完成：

${renderItemsText(items, now, timeZone)}

${stale ? `${stale}\n\n` : ''}${footer}`;
  const bodyHtml = `<h2 style="font-size:18px;margin:0 0 12px">升级即将完成（${items.length} 项）</h2>
<p>以下升级将在约 ${escapeHtml(remindBeforeMin)} 分钟内完成：</p>
${renderItemsTableHtml(items, now, timeZone)}`;
  return { subject, html: wrapHtml(bodyHtml, footer, stale), text };
}

/**
 * 睡前提醒：列出睡眠时段内会完成的升级
 *
 * @param {object} params 参数
 * @returns {{ subject: string, html: string, text: string }}
 */
function renderBedtimeDigest({ snapshot, items, now, timeZone, sleepStart, sleepEnd }) {
  const subject = `睡前提醒：睡眠期间将完成的升级（${items.length} 项）`;
  const footer = snapshotFooterText(snapshot, timeZone);
  const stale = staleText(snapshot, now);
  const text = `以下升级预计会在睡眠时段（${sleepStart}–${sleepEnd}）内完成；睡眠时段不会发送其他提醒：

${renderItemsText(items, now, timeZone)}

${stale ? `${stale}\n\n` : ''}${footer}`;
  const bodyHtml = `<h2 style="font-size:18px;margin:0 0 12px">睡前提醒：睡眠期间将完成的升级（${items.length} 项）</h2>
<p>以下升级预计会在睡眠时段（${escapeHtml(sleepStart)}–${escapeHtml(sleepEnd)}）内完成；睡眠时段不会发送其他提醒：</p>
${renderItemsTableHtml(items, now, timeZone)}`;
  return { subject, html: wrapHtml(bodyHtml, footer, stale), text };
}

/**
 * 升级完成通知
 *
 * @param {object} params 参数
 * @returns {{ subject: string, html: string, text: string }}
 */
function renderCompletion({ snapshot, items, now, timeZone }) {
  const subject = `升级已完成（${items.length} 项）`;
  const footer = snapshotFooterText(snapshot, timeZone);
  const text = `按最后一次粘贴快照的计时推算，以下升级已完成：

${renderItemsText(items, now, timeZone)}

${footer}`;
  const bodyHtml = `<h2 style="font-size:18px;margin:0 0 12px">升级已完成（${items.length} 项）</h2>
<p>按最后一次粘贴快照的计时推算，以下升级已完成：</p>
${renderItemsTableHtml(items, now, timeZone)}`;
  return { subject, html: wrapHtml(bodyHtml, footer, ''), text };
}

/**
 * 每日汇总
 *
 * @param {object} params 参数
 * @returns {{ subject: string, html: string, text: string }}
 */
function renderSummary({ snapshot, pending, completed24h, upcoming12h, now, timeZone }) {
  const date = getZonedParts(now, timeZone).date;
  const subject = `每日升级汇总 ${date}`;
  const footer = snapshotFooterText(snapshot, timeZone);
  const stale = staleText(snapshot, now);
  const text = `【每日升级汇总 ${date}】统计时间 ${formatDateTime(now, timeZone)}

进行中（${pending.length} 项）：
${renderItemsText(pending, now, timeZone)}

过去 24 小时已完成（${completed24h.length} 项）：
${renderCompletedText(completed24h, timeZone)}

未来 12 小时将完成（${upcoming12h.length} 项）：
${renderItemsText(upcoming12h, now, timeZone)}

${stale ? `${stale}\n\n` : ''}${footer}`;
  const bodyHtml = `<h2 style="font-size:18px;margin:0 0 12px">每日升级汇总 ${escapeHtml(date)}</h2>
<p style="color:#6b7280;font-size:13px">统计时间 ${escapeHtml(formatDateTime(now, timeZone))}</p>
<h3 style="font-size:15px;margin:16px 0 8px">进行中（${pending.length} 项）</h3>
${renderItemsTableHtml(pending, now, timeZone)}
<h3 style="font-size:15px;margin:16px 0 8px">过去 24 小时已完成（${completed24h.length} 项）</h3>
${renderCompletedTableHtml(completed24h, timeZone)}
<h3 style="font-size:15px;margin:16px 0 8px">未来 12 小时将完成（${upcoming12h.length} 项）</h3>
${renderItemsTableHtml(upcoming12h, now, timeZone)}`;
  return { subject, html: wrapHtml(bodyHtml, footer, stale), text };
}

/**
 * 测试邮件
 *
 * @param {object} params 参数
 * @returns {{ subject: string, html: string, text: string }}
 */
function renderTestEmail({ config, now }) {
  const subject = '测试邮件';
  const sleepText = config.sleepEnabled
    ? `、睡眠免打扰 ${config.sleepStart}–${config.sleepEnd}（睡前提醒 ${config.bedtimeTime} 列出睡眠期间将完成的升级）`
    : '';
  const scheduleText = `晚间清单 ${config.eveningTime}（未来 ${config.eveningWindowHours} 小时）、完成前 ${config.remindBeforeMin} 分钟提醒、每日汇总 ${config.summaryTime}${sleepText}`;
  const timeText = formatDateTime(now, config.timeZone);
  const text = `这是一封来自 coc-tracker 的测试邮件。

发送时间：${timeText}（${config.timeZone}）
收件邮箱：${config.mailTo || '未配置'}
提醒规则：${scheduleText}

收到这封邮件说明 SMTP 配置可用。`;
  const bodyHtml = `<h2 style="font-size:18px;margin:0 0 12px">测试邮件</h2>
<p>这是一封来自 coc-tracker 的测试邮件，收到它说明 SMTP 配置可用。</p>
<ul>
  <li>发送时间：${escapeHtml(timeText)}（${escapeHtml(config.timeZone)}）</li>
  <li>收件邮箱：${escapeHtml(config.mailTo || '未配置')}</li>
  <li>提醒规则：${escapeHtml(scheduleText)}</li>
</ul>`;
  return { subject, html: wrapHtml(bodyHtml, 'coc-tracker 邮件测试', ''), text };
}

export {
  renderEveningDigest,
  renderPreFinishReminder,
  renderBedtimeDigest,
  renderCompletion,
  renderSummary,
  renderTestEmail
};

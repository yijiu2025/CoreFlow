import test from 'node:test';
import assert from 'node:assert/strict';
import { renderSummary, renderCompletion, renderBedtimeDigest, renderTestEmail } from '../lib/templates.js';

const NOW = Date.parse('2026-12-23T14:00:00Z'); // 2026-12-23 22:00（UTC+8）
const SNAPSHOT = { tag: '#TEST', timestamp: 1798034349, upgrades: [] };

test('邮件模板对项目名称做 HTML 转义', () => {
  const message = renderCompletion({
    snapshot: SNAPSHOT,
    items: [{ label: '<script>alert(1)</script>', lvl: 12, finishAt: NOW - 60_000, helperRecurrent: false }],
    now: NOW,
    timeZone: 'Asia/Shanghai'
  });
  assert.match(message.subject, /升级已完成/);
  assert.doesNotMatch(message.html, /<script>alert/);
  assert.match(message.html, /&lt;script&gt;/);
});

test('每日汇总包含三块统计与时间', () => {
  const message = renderSummary({
    snapshot: SNAPSHOT,
    pending: [
      {
        label: '建筑 #1000000',
        lvl: 13,
        finishAt: NOW + 2 * 3600 * 1000,
        helperRecurrent: false
      }
    ],
    completed24h: [{ label: '野蛮人之王', lvl: 96, finishAt: NOW - 3 * 3600 * 1000 }],
    upcoming12h: [
      {
        label: '建筑 #1000000',
        lvl: 13,
        finishAt: NOW + 2 * 3600 * 1000,
        helperRecurrent: false
      }
    ],
    now: NOW,
    timeZone: 'Asia/Shanghai'
  });
  assert.equal(message.subject, '每日升级汇总 2026-12-23');
  assert.match(message.text, /进行中（1 项）/);
  assert.match(message.text, /过去 24 小时已完成（1 项）/);
  assert.match(message.text, /未来 12 小时将完成（1 项）/);
  assert.match(message.text, /2026-12-23 22:00/);
});

test('测试邮件包含提醒规则与收件人', () => {
  const message = renderTestEmail({
    config: {
      timeZone: 'Asia/Shanghai',
      eveningTime: '20:00',
      eveningWindowHours: 12,
      remindBeforeMin: 60,
      summaryTime: '22:00',
      sleepEnabled: true,
      sleepStart: '00:00',
      sleepEnd: '08:00',
      bedtimeTime: '23:30',
      mailTo: 'me@example.com'
    },
    now: NOW
  });
  assert.equal(message.subject, '测试邮件');
  assert.match(message.text, /me@example\.com/);
  assert.match(message.text, /晚间清单 20:00/);
  assert.match(message.text, /睡眠免打扰 00:00–08:00/);
  assert.match(message.text, /睡前提醒 23:30/);
});

test('睡前提醒列出睡眠时段内完成的升级', () => {
  const finishAt = NOW + 2.5 * 3600 * 1000;
  const message = renderBedtimeDigest({
    snapshot: SNAPSHOT,
    items: [{ label: '野蛮人之王', lvl: 96, finishAt, helperRecurrent: false }],
    now: NOW,
    timeZone: 'Asia/Shanghai',
    sleepStart: '00:00',
    sleepEnd: '08:00'
  });
  assert.match(message.subject, /睡前提醒/);
  assert.match(message.text, /00:00–08:00/);
  assert.match(message.text, /野蛮人之王/);
});

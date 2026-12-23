import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSnapshotText, buildUpgrades, resolveLabel } from '../lib/parser.js';
import {
  normalizeClock,
  normalizeTimeZone,
  formatDateTime,
  formatDuration,
  formatClockMinutes,
  isQuietMinutes,
  addDaysToDateString,
  zonedTimeToUtcMs,
  escapeHtml
} from '../lib/time.js';

const SAMPLE = {
  tag: '#TESTTAG',
  timestamp: 1798034349,
  buildings: [
    { data: 1000000, lvl: 13, timer: 3600 },
    { data: 1000013, lvl: 15, gear_up: 1 }
  ],
  units: [
    { data: 4000005, lvl: 12, timer: 7200 },
    { data: 4000008, lvl: 14, helper_recurrent: true }
  ],
  heroes: [
    { data: 28000000, lvl: 96 },
    { data: 28000002, lvl: 65, timer: 1800 }
  ]
};

test('解析快照并提取带 timer 的升级项', () => {
  const parsed = parseSnapshotText(JSON.stringify(SAMPLE));
  assert.equal(parsed.tag, '#TESTTAG');
  assert.equal(parsed.timestamp, 1798034349);
  assert.equal(parsed.upgrades.length, 3);

  const [remind, building, unit] = parsed.upgrades;
  assert.equal(remind.label, '大守护者');
  assert.equal(remind.finishAt, (1798034349 + 1800) * 1000);
  assert.equal(building.label, '建筑 #1000000');
  assert.equal(building.lvl, 13);
  assert.equal(building.finishAt, (1798034349 + 3600) * 1000);
  assert.equal(unit.label, '兵种 #4000005');
  assert.equal(unit.helperRecurrent, false);
});

test('支持两侧带说明文字与重复升级项编号', () => {
  const payload = {
    tag: '#DUP',
    timestamp: 1000,
    buildings: [
      { data: 1000000, lvl: 10, timer: 60 },
      { data: 1000000, lvl: 10, timer: 60 }
    ]
  };
  const parsed = parseSnapshotText(`这是数据 ${JSON.stringify(payload)} 结束`);
  assert.equal(parsed.upgrades.length, 2);
  assert.ok(parsed.upgrades[0].key.endsWith(':0'));
  assert.ok(parsed.upgrades[1].key.endsWith(':1'));
  assert.notEqual(parsed.upgrades[0].key, parsed.upgrades[1].key);
});

test('非法输入抛出 INVALID_SNAPSHOT 错误码', () => {
  for (const input of ['', '不是JSON', '[]', '{"tag":"#X"}']) {
    assert.throws(
      () => parseSnapshotText(input),
      err => err.code === 'INVALID_SNAPSHOT'
    );
  }
});

test('buildUpgrades 忽略无 timer 项并按时长排序', () => {
  const upgrades = buildUpgrades({
    timestamp: 1000,
    heroes: [
      { data: 28000000, lvl: 96, timer: 300 },
      { data: 28000001, lvl: 90, timer: 100 }
    ]
  });
  assert.equal(upgrades.length, 2);
  assert.equal(upgrades[0].data, 28000001);
  assert.equal(upgrades[1].data, 28000000);
});

test('resolveLabel 处理英雄名与未知 ID', () => {
  assert.equal(resolveLabel('heroes', 28000004), '飞盾战神');
  assert.equal(resolveLabel('heroes', 28000007), '英雄 #28000007');
  assert.equal(resolveLabel('pets', 73000007), '宠物 #73000007');
});

test('时间工具按配置时区换算与格式化', () => {
  const noon = Date.parse('2026-12-23T04:00:00Z');
  assert.equal(formatDateTime(noon, 'Asia/Shanghai'), '2026-12-23 12:00');
  assert.equal(formatDuration(449766000), '5 天 4 小时 56 分钟');
  assert.equal(formatDuration(0), '已完成');
  assert.deepEqual(normalizeClock('20:00', '22:00'), { text: '20:00', minutes: 1200 });
  assert.deepEqual(normalizeClock('bad', '22:00'), { text: '22:00', minutes: 1320 });
  assert.equal(normalizeTimeZone('Invalid/Zone', 'Asia/Shanghai'), 'Asia/Shanghai');
  assert.equal(escapeHtml('<b>"x"</b>'), '&lt;b&gt;&quot;x&quot;&lt;/b&gt;');
});

test('睡眠时段与跨时区时间换算', () => {
  assert.equal(isQuietMinutes(0, 0, 480, true), true);
  assert.equal(isQuietMinutes(479, 0, 480, true), true);
  assert.equal(isQuietMinutes(480, 0, 480, true), false);
  assert.equal(isQuietMinutes(1439, 0, 480, true), false);
  assert.equal(isQuietMinutes(30, 23 * 60, 8 * 60, true), true);
  assert.equal(isQuietMinutes(30, 23 * 60, 8 * 60, false), false);
  assert.equal(formatClockMinutes(1410), '23:30');
  assert.equal(addDaysToDateString('2026-12-23', 1), '2026-12-24');
  assert.equal(zonedTimeToUtcMs('2026-12-24', 0, 'Asia/Shanghai'), Date.parse('2026-12-23T16:00:00Z'));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { createEngine } from '../lib/engine.js';
import { createEmptyState } from '../lib/store.js';

const BASE = Date.parse('2026-12-23T04:00:00Z'); // 2026-12-23 12:00（UTC+8）
const CONFIG = {
  timeZone: 'Asia/Shanghai',
  eveningTime: '20:00',
  eveningMinutes: 20 * 60,
  eveningWindowHours: 12,
  remindBeforeMin: 60,
  summaryTime: '22:00',
  summaryMinutes: 22 * 60,
  sleepStart: '00:00',
  sleepStartMinutes: 0,
  sleepEnd: '08:00',
  sleepEndMinutes: 8 * 60,
  sleepEnabled: true,
  bedtimeBeforeMin: 30,
  bedtimeMinutes: 23 * 60 + 30,
  bedtimeTime: '23:30',
  mailPrefix: '【部落冲突提醒】',
  mailTo: 'test@example.com'
};
const SILENT_LOGGER = { log() {}, warn() {}, error() {} };

function snapshotJson(timestampSec, groups) {
  return JSON.stringify({ tag: '#TEST', timestamp: timestampSec, ...groups });
}

function makeMailer() {
  const sent = [];
  const mailer = {
    configured: true,
    mode: 'stub',
    async send(message) {
      sent.push(message);
      return { ok: true, messageId: `m${sent.length}` };
    }
  };
  return { mailer, sent };
}

function makeEngine({ nowRef, mailer, config = CONFIG }) {
  const state = createEmptyState();
  const engine = createEngine({
    state,
    config,
    mailer,
    save: () => {},
    nowFn: () => nowRef.value,
    logger: SILENT_LOGGER
  });
  return { engine, state };
}

test('完成前提醒与升级完成通知各发一次', async () => {
  const nowRef = { value: BASE };
  const { mailer, sent } = makeMailer();
  const { engine, state } = makeEngine({ nowRef, mailer });

  engine.setSnapshot(snapshotJson(BASE / 1000, { heroes: [{ data: 28000000, lvl: 96, timer: 1800 }] }));

  await engine.tick();
  assert.equal(sent.length, 1);
  assert.match(sent[0].subject, /升级即将完成/);

  nowRef.value = BASE + 10_000;
  await engine.tick();
  assert.equal(sent.length, 1);

  nowRef.value = BASE + 1_800_000;
  await engine.tick();
  assert.equal(sent.length, 2);
  assert.match(sent[1].subject, /升级已完成/);
  assert.equal(state.completions.length, 1);

  await engine.tick();
  assert.equal(sent.length, 2);
});

test('错过的完成前提醒不再补发，只发完成通知', async () => {
  const nowRef = { value: BASE };
  const { mailer, sent } = makeMailer();
  const { engine, state } = makeEngine({ nowRef, mailer });

  engine.setSnapshot(snapshotJson(BASE / 1000, { units: [{ data: 4000005, lvl: 12, timer: 1800 }] }));
  nowRef.value = BASE + 40 * 60 * 1000;

  await engine.tick();
  assert.equal(sent.length, 1);
  assert.match(sent[0].subject, /升级已完成/);
  assert.equal(Object.keys(state.notified).filter(key => key.startsWith('remind:')).length, 0);
});

test('每晚清单与每日汇总按北京时间触发且同日只发一次', async () => {
  const config = { ...CONFIG, remindBeforeMin: 30 };
  const nowRef = { value: BASE };
  const { mailer, sent } = makeMailer();
  const { engine, state } = makeEngine({ nowRef, mailer, config });

  engine.setSnapshot(
    snapshotJson(BASE / 1000, {
      heroes: [
        { data: 28000000, lvl: 96, timer: 6 * 3600 },
        { data: 28000001, lvl: 90, timer: 9 * 3600 }
      ]
    })
  );

  nowRef.value = Date.parse('2026-12-23T12:00:00Z'); // 20:00（UTC+8）
  await engine.tick();
  assert.equal(sent.length, 2);
  assert.match(sent[0].subject, /升级已完成/);
  assert.match(sent[1].subject, /今晚即将完成的升级/);
  assert.match(sent[1].text, /弓箭女皇/);
  assert.doesNotMatch(sent[1].text, /野蛮人之王/);
  assert.equal(state.daily.evening, '2026-12-23');

  await engine.tick();
  assert.equal(sent.length, 2);

  nowRef.value = Date.parse('2026-12-23T14:00:00Z'); // 22:00（UTC+8）
  await engine.tick();
  assert.equal(sent.length, 4);
  assert.match(sent[2].subject, /升级已完成/);
  assert.match(sent[3].subject, /每日升级汇总 2026-12-23/);
  assert.match(sent[3].text, /过去 24 小时已完成（2 项）/);
  assert.match(sent[3].text, /进行中（0 项）/);
  assert.equal(state.daily.summary, '2026-12-23');

  await engine.tick();
  assert.equal(sent.length, 4);
});

test('刷新快照后同一完成时间不重复提醒', async () => {
  const nowRef = { value: BASE };
  const { mailer, sent } = makeMailer();
  const { engine } = makeEngine({ nowRef, mailer });

  engine.setSnapshot(snapshotJson(BASE / 1000, { heroes: [{ data: 28000000, lvl: 96, timer: 1800 }] }));
  await engine.tick();
  assert.equal(sent.length, 1);
  assert.match(sent[0].subject, /升级即将完成/);

  nowRef.value = BASE + 900_000;
  engine.setSnapshot(snapshotJson(nowRef.value / 1000, { heroes: [{ data: 28000000, lvl: 97, timer: 900 }] }));
  await engine.tick();
  assert.equal(sent.length, 1);

  nowRef.value = BASE + 1_800_000;
  await engine.tick();
  assert.equal(sent.length, 2);
  assert.match(sent[1].subject, /升级已完成/);

  await engine.tick();
  assert.equal(sent.length, 2);
});

test('发送失败后进入退避，恢复后重试成功', async () => {
  const nowRef = { value: BASE };
  let calls = 0;
  const mailer = {
    configured: true,
    mode: 'stub',
    async send() {
      calls += 1;
      if (calls === 1) return { ok: false, error: 'SMTP 连接失败' };
      return { ok: true, messageId: 'ok' };
    }
  };
  const { engine, state } = makeEngine({ nowRef, mailer });
  engine.setSnapshot(snapshotJson(BASE / 1000, { heroes: [{ data: 28000000, lvl: 96, timer: 1800 }] }));

  await engine.tick();
  assert.equal(calls, 1);
  assert.ok(state.lastError);
  assert.equal(
    Object.keys(state.notified).some(key => key.startsWith('remind:')),
    false
  );

  nowRef.value = BASE + 10_000;
  await engine.tick();
  assert.equal(calls, 1);

  nowRef.value = BASE + 61_000;
  await engine.tick();
  assert.equal(calls, 2);
  assert.equal(state.lastError, null);
  assert.equal(
    Object.keys(state.notified).some(key => key.startsWith('remind:')),
    true
  );
});

test('睡前提醒只列出睡眠时段内完成的升级，且覆盖普通完成前提醒', async () => {
  const nowRef = { value: Date.parse('2026-12-23T14:00:00Z') }; // 22:00（UTC+8）
  const { mailer, sent } = makeMailer();
  const { engine, state } = makeEngine({ nowRef, mailer });
  state.daily.evening = '2026-12-23';
  state.daily.summary = '2026-12-23';

  engine.setSnapshot(
    snapshotJson(nowRef.value / 1000, {
      heroes: [
        { data: 28000000, lvl: 96, timer: 9000 }, // 00:30 完成（睡眠内）
        { data: 28000001, lvl: 90, timer: 39600 } // 09:00 完成（睡眠外）
      ]
    })
  );

  nowRef.value = Date.parse('2026-12-23T15:30:00Z'); // 23:30（UTC+8）
  await engine.tick();
  assert.equal(sent.length, 1);
  assert.match(sent[0].subject, /睡前提醒/);
  assert.match(sent[0].text, /野蛮人之王/);
  assert.doesNotMatch(sent[0].text, /弓箭女皇/);
  assert.equal(state.daily.bedtime, '2026-12-23');

  await engine.tick();
  assert.equal(sent.length, 1);
});

test('睡眠时段内完成的升级不提醒，醒来后也不补发完成通知', async () => {
  const nowRef = { value: Date.parse('2026-12-23T14:00:00Z') }; // 22:00（UTC+8）
  const { mailer, sent } = makeMailer();
  const { engine, state } = makeEngine({ nowRef, mailer });
  state.daily.evening = '2026-12-23';
  state.daily.summary = '2026-12-23';

  engine.setSnapshot(
    snapshotJson(nowRef.value / 1000, {
      heroes: [{ data: 28000000, lvl: 96, timer: 9000 }] // 次日 00:30 完成
    })
  );

  nowRef.value = Date.parse('2026-12-23T16:30:00Z'); // 次日 00:30（睡眠中）
  await engine.tick();
  assert.equal(sent.length, 0);
  assert.equal(state.completions.length, 1);
  assert.equal(state.completions[0].silent, true);

  nowRef.value = Date.parse('2026-12-24T00:05:00Z'); // 次日 08:05（醒来后）
  await engine.tick();
  assert.equal(sent.length, 0);
  assert.equal(
    Object.keys(state.notified).some(key => key.startsWith('done:')),
    true
  );

  nowRef.value = Date.parse('2026-12-24T14:00:00Z'); // 次日 22:00 汇总
  await engine.tick();
  assert.equal(sent.length, 1);
  assert.match(sent[0].subject, /每日升级汇总 2026-12-24/);
  assert.match(sent[0].text, /过去 24 小时已完成（1 项）/);
});

test('服务整夜休眠后早晨启动，睡眠时段完成的升级也不补发', async () => {
  const snapshotTime = Date.parse('2026-12-23T14:00:00Z'); // 22:00
  const nowRef = { value: snapshotTime };
  const { mailer, sent } = makeMailer();
  const { engine, state } = makeEngine({ nowRef, mailer });
  state.daily.evening = '2026-12-23';
  state.daily.summary = '2026-12-23';

  engine.setSnapshot(snapshotJson(snapshotTime / 1000, { heroes: [{ data: 28000000, lvl: 96, timer: 9000 }] }));
  nowRef.value = Date.parse('2026-12-24T00:05:00Z'); // 08:05，整夜未运行
  await engine.tick();
  assert.equal(sent.length, 0);
  assert.equal(state.completions.length, 1);
  assert.equal(state.completions[0].silent, true);
});

test('睡眠时段屏蔽完成前提醒，醒来后窗口内补发', async () => {
  const snapshotTime = Date.parse('2026-12-23T14:00:00Z'); // 22:00
  const nowRef = { value: snapshotTime };
  const { mailer, sent } = makeMailer();
  const { engine, state } = makeEngine({ nowRef, mailer });
  state.daily.evening = '2026-12-23';
  state.daily.summary = '2026-12-23';

  engine.setSnapshot(
    snapshotJson(snapshotTime / 1000, {
      heroes: [{ data: 28000002, lvl: 65, timer: 37800 }] // 次日 08:30 完成，完成前提醒应在 07:30
    })
  );

  nowRef.value = Date.parse('2026-12-23T23:30:00Z'); // 次日 07:30（睡眠中）
  await engine.tick();
  assert.equal(sent.length, 0);

  nowRef.value = Date.parse('2026-12-24T00:00:00Z'); // 次日 08:00（醒来）
  await engine.tick();
  assert.equal(sent.length, 1);
  assert.match(sent[0].subject, /升级即将完成/);
});

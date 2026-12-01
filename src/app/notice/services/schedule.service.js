/**
 * 定时发送计划服务：循环规则 / 首次审批 / 到期触发
 *
 * 设计判据：
 * - 一条计划 = 一个循环规则；每次触发才生成一条 batch 实例，
 *   渲染、投递、回执、日志全部复用 delivery.service 与 send-governance.service，
 *   这里绝不另写一份发送逻辑。
 * - 审批只在首次创建时判一次；通过后后续实例免审自动执行（改配置需重新创建计划）。
 * - 触发靠 scheduleDao.claim 的条件更新抢锁，多实例只有一个能生成实例。
 *
 * @author yijiu2025
 * @since 2026-11-29
 */
import Logger from '../../../framework/support/log/index.js';
import scheduleDao from '../dao/schedule.dao.js';
import sendGovernanceDao from '../dao/send-governance.dao.js';
import { normalizeBatchConfig, needsApproval, sendBatch } from './send-governance.service.js';
import { ensureLoaded } from './event-registry.service.js';

/** 默认时区偏移：UTC+8（北京时间） */
const DEFAULT_TIMEZONE_OFFSET = 480;
const REPEAT_TYPES = ['once', 'daily', 'weekly', 'interval'];

/**
 * 规范化重复规则
 *
 * @param {string} type 重复类型
 * @param {object} rule 前端传入规则
 * @returns {{repeatType: string, repeatRule: object}}
 */
function normalizeRepeat(type = 'once', rule = {}) {
  const repeatType = REPEAT_TYPES.includes(type) ? type : 'once';
  const raw = rule && typeof rule === 'object' ? rule : {};
  const timezoneOffset = Number.isFinite(Number(raw.timezoneOffset))
    ? Math.max(-840, Math.min(840, Number(raw.timezoneOffset)))
    : DEFAULT_TIMEZONE_OFFSET;

  if (repeatType === 'once') {
    return { repeatType, repeatRule: { timezoneOffset } };
  }
  if (repeatType === 'interval') {
    const everyMinutes = Math.min(525600, Math.max(1, Math.floor(Number(raw.everyMinutes) || 60)));
    return { repeatType, repeatRule: { timezoneOffset, everyMinutes } };
  }

  const times = Array.isArray(raw.times)
    ? raw.times.map(item => String(item).trim()).filter(item => /^([01]\d|2[0-3]):[0-5]\d$/.test(item))
    : [];
  const uniqueTimes = [...new Set(times)].sort().slice(0, 10);
  if (uniqueTimes.length === 0) uniqueTimes.push('09:00');

  if (repeatType === 'weekly') {
    const weekdays = Array.isArray(raw.weekdays)
      ? raw.weekdays.map(Number).filter(item => Number.isInteger(item) && item >= 0 && item <= 6)
      : [];
    const uniqueDays = [...new Set(weekdays)].sort().slice(0, 7);
    if (uniqueDays.length === 0) uniqueDays.push(new Date().getUTCDay());
    return { repeatType, repeatRule: { timezoneOffset, times: uniqueTimes, weekdays: uniqueDays } };
  }
  return { repeatType, repeatRule: { timezoneOffset, times: uniqueTimes } };
}

/**
 * 计算 from 之后的下一个执行时间（不含 from 本身）
 *
 * 时区用固定偏移分钟：把 from 平移到目标时区，用 UTC 字段当"墙上时间"算，
 * 再减回偏移得到真实时间戳。内部后台场景够用，且不需要引第三方日期库。
 *
 * @param {string} repeatType 重复类型
 * @param {object} rule 规范化后的规则
 * @param {Date|string} from 基准时间
 * @returns {Date|null} 下次执行时间；无匹配返回 null
 */
function nextAfter(repeatType, rule = {}, from = new Date()) {
  const fromMs = from instanceof Date ? from.getTime() : new Date(from).getTime();
  if (!Number.isFinite(fromMs)) return null;
  const offset = Number(rule.timezoneOffset ?? DEFAULT_TIMEZONE_OFFSET);

  if (repeatType === 'interval') {
    const minutes = Math.max(1, Number(rule.everyMinutes || 60));
    return new Date(fromMs + minutes * 60 * 1000);
  }
  if (repeatType === 'once') return null;

  const times = Array.isArray(rule.times) && rule.times.length ? rule.times : ['09:00'];
  const weekdays = Array.isArray(rule.weekdays) ? rule.weekdays : null;
  const shifted = new Date(fromMs + offset * 60 * 1000);
  const baseDay = Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()) - offset * 60 * 1000;

  // 最多向后找 8 天：weekly 每周至少命中一次，daily 必然当天或次日命中
  for (let day = 0; day < 8; day += 1) {
    const dayStart = baseDay + day * 24 * 60 * 60 * 1000;
    if (weekdays) {
      const wd = new Date(dayStart + offset * 60 * 1000).getUTCDay();
      if (!weekdays.includes(wd)) continue;
    }
    for (const time of times) {
      const parts = String(time).split(':').map(Number);
      const hour = parts[0];
      const minute = parts[1];
      if (!Number.isFinite(hour) || !Number.isFinite(minute)) continue;
      const candidate = dayStart + hour * 60 * 60 * 1000 + minute * 60 * 1000;
      if (candidate > fromMs) return new Date(candidate);
    }
  }
  return null;
}

/**
 * 创建循环计划
 *
 * @param {object} payload name / config / repeatType / repeatRule / scheduledAt / maxRuns / endAt
 * @param {number|null} createdBy 创建人
 * @param {{bypassApproval?: boolean}} options 超管免审批
 * @returns {Promise<object>} 计划
 */
async function create(payload = {}, createdBy = null, { bypassApproval = false } = {}) {
  await ensureLoaded();
  const name = String(payload.name || '')
    .trim()
    .slice(0, 64);
  if (!name) throw new Error('请填写任务名称');

  const config = normalizeBatchConfig(payload.config || payload);
  const { repeatType, repeatRule } = normalizeRepeat(payload.repeatType, payload.repeatRule);
  const firstAt = payload.scheduledAt ? new Date(payload.scheduledAt) : null;
  if (firstAt && Number.isNaN(firstAt.getTime())) throw new Error('首次执行时间不合法');
  if (firstAt && firstAt.getTime() <= Date.now()) throw new Error('首次执行时间必须是未来时间');

  const now = new Date();
  let nextRunAt;
  if (repeatType === 'once') {
    if (!firstAt) throw new Error('一次性任务必须指定发送时间');
    nextRunAt = firstAt;
  } else if (firstAt) {
    nextRunAt = firstAt;
  } else {
    // 从一秒前开始找，保证"现在正好到点"也算下一次
    nextRunAt = nextAfter(repeatType, repeatRule, new Date(now.getTime() - 1000));
    if (!nextRunAt) throw new Error('无法计算下次执行时间，请检查重复规则');
  }

  const maxRuns = payload.maxRuns ? Math.max(1, Math.floor(Number(payload.maxRuns))) : null;
  const endAt = payload.endAt ? new Date(payload.endAt) : null;
  if (endAt && Number.isNaN(endAt.getTime())) throw new Error('结束时间不合法');

  const needs = needsApproval(config);
  const approvalStatus = !needs ? 'none' : bypassApproval ? 'approved' : 'pending';

  return scheduleDao.create({
    name,
    eventCode: config.eventCode,
    status: approvalStatus === 'pending' ? 'pending_approval' : 'active',
    repeatType,
    repeatRule,
    nextRunAt,
    maxRuns,
    endAt,
    approvalStatus,
    approvedBy: approvalStatus === 'approved' ? createdBy : null,
    approvedAt: approvalStatus === 'approved' ? now : null,
    approvalNote: approvalStatus === 'approved' ? '全局超管免审批循环任务' : '',
    config,
    createdBy
  });
}

/** 首次审批：通过后转为 active，之后产生的实例不再审批 */
async function approve(id, { approved = true, note = '', reviewedBy = null, allowSelfApproval = false } = {}) {
  const schedule = await scheduleDao.findById(id);
  if (!schedule) throw new Error('计划不存在');
  if (schedule.approvalStatus !== 'pending') throw new Error(`计划审批状态 ${schedule.approvalStatus} 不需要审批`);
  // 🔴 自审判定必须双侧 Number 化：MySQL BIGINT 常以字符串返回 createdBy，
  //    严格相等 ('7' === 7) 为 false 会让创建者绕过「不能自审自发」。
  //    与 send-governance.service.js 的 approveBatch 用同一套判据。
  const reviewerId = Number(reviewedBy);
  const creatorId = Number(schedule.createdBy);
  if (!allowSelfApproval && Number.isInteger(reviewerId) && reviewerId > 0 && reviewerId === creatorId) {
    throw new Error('不能审批自己创建的计划');
  }
  await scheduleDao.update(id, {
    approvalStatus: approved ? 'approved' : 'rejected',
    status: approved ? 'active' : 'ended',
    approvedBy: reviewedBy,
    approvedAt: new Date(),
    approvalNote: String(note || '').slice(0, 500)
  });
  return scheduleDao.findById(id);
}

/** 暂停：保留 nextRunAt，恢复后按原时间点继续 */
async function pause(id) {
  const schedule = await scheduleDao.findById(id);
  if (!schedule) throw new Error('计划不存在');
  if (!['active', 'pending_approval'].includes(schedule.status)) throw new Error(`状态 ${schedule.status} 不能暂停`);
  await scheduleDao.update(id, { status: 'paused' });
  return scheduleDao.findById(id);
}

/** 恢复：过期的 nextRunAt 重算到未来，避免恢复瞬间补发一堆历史周期 */
async function resume(id) {
  const schedule = await scheduleDao.findById(id);
  if (!schedule) throw new Error('计划不存在');
  if (schedule.status !== 'paused') throw new Error(`状态 ${schedule.status} 不能恢复`);
  if (schedule.approvalStatus === 'pending') throw new Error('计划尚未审批通过，请先审批');
  if (schedule.approvalStatus === 'rejected') throw new Error('计划已被驳回，不能恢复');

  let nextRunAt = schedule.nextRunAt;
  if (!nextRunAt || new Date(nextRunAt).getTime() <= Date.now()) {
    nextRunAt = nextAfter(schedule.repeatType, schedule.repeatRule, new Date(Date.now() - 1000));
  }
  const patch = { status: 'active', nextRunAt };
  if (!nextRunAt) patch.status = 'ended';
  await scheduleDao.update(id, patch);
  return scheduleDao.findById(id);
}

/** 结束：手动终止循环，不再产生实例 */
async function end(id) {
  const schedule = await scheduleDao.findById(id);
  if (!schedule) throw new Error('计划不存在');
  await scheduleDao.update(id, { status: 'ended', nextRunAt: null });
  return scheduleDao.findById(id);
}

/**
 * 编辑计划：只改调度规则（名称 / 重复方式 / 时间 / 上限次数 / 结束日期），不碰 config。
 *
 * 🔴 与 create 同口径：
 *   - 规则/id 变更必须重算 nextRunAt，否则会出现「规则已改、下次还按老时间发」；
 *   - 一次性任务改时间必须是未来；循环任务给了 scheduledAt 也必须是未来；
 *   - maxRuns 允许调大继续、调小到已跑次数则本轮触发后自然结束（不立即补发）。
 *   - 编辑不重置 runCount：历史执行次数是审计事实，重启才清零。
 */
async function update(id, payload = {}) {
  const schedule = await scheduleDao.findById(id);
  if (!schedule) throw new Error('计划不存在');

  const patch = {};
  if (payload.name !== undefined) {
    const name = String(payload.name).trim().slice(0, 64);
    if (!name) throw new Error('请填写任务名称');
    patch.name = name;
  }

  const repeatChanged = payload.repeatType !== undefined || payload.repeatRule !== undefined;
  const { repeatType, repeatRule } = repeatChanged
    ? normalizeRepeat(payload.repeatType ?? schedule.repeatType, payload.repeatRule ?? schedule.repeatRule)
    : { repeatType: schedule.repeatType, repeatRule: schedule.repeatRule };
  if (repeatChanged) {
    patch.repeatType = repeatType;
    patch.repeatRule = repeatRule;
  }

  if (payload.maxRuns !== undefined) {
    const value = payload.maxRuns === null || payload.maxRuns === '' ? null : Number(payload.maxRuns);
    if (value !== null && (!Number.isInteger(value) || value < 1)) throw new Error('上限次数必须是正整数');
    patch.maxRuns = value;
  }
  if (payload.endAt !== undefined) {
    const at = payload.endAt ? new Date(payload.endAt) : null;
    if (at && Number.isNaN(at.getTime())) throw new Error('结束时间不合法');
    patch.endAt = at;
  }

  const firstAt = payload.scheduledAt ? new Date(payload.scheduledAt) : null;
  if (payload.scheduledAt && (!firstAt || Number.isNaN(firstAt.getTime()))) throw new Error('首次执行时间不合法');
  if (firstAt && firstAt.getTime() <= Date.now()) throw new Error('首次执行时间必须是未来时间');

  if (firstAt) {
    patch.nextRunAt = firstAt;
  } else if (repeatChanged) {
    const next = nextAfter(repeatType, repeatRule, new Date(Date.now() - 1000));
    if (!next) throw new Error('无法计算下次执行时间，请检查重复规则');
    patch.nextRunAt = next;
  }

  await scheduleDao.update(id, patch);
  return scheduleDao.findById(id);
}

/**
 * 再次开启：已结束 / 已暂停的计划重新按规则执行。
 *
 * 🔴 只重置 runCount 为 0（这是"重新开启"的语义）；审批驳回的计划不能绕过审批重启，
 *    待审批的必须等审批通过——否则等于编辑即跳过治理闸门。
 */
async function restart(id, { bypassApproval = false } = {}) {
  const schedule = await scheduleDao.findById(id);
  if (!schedule) throw new Error('计划不存在');
  if (!['ended', 'paused'].includes(schedule.status)) {
    throw new Error(`状态 ${schedule.status} 不能再次开启（仅已结束 / 已暂停可重启）`);
  }
  if (schedule.approvalStatus === 'rejected') throw new Error('计划已被驳回，不能再次开启');
  if (schedule.approvalStatus === 'pending' && !bypassApproval) throw new Error('计划尚未审批通过，请先审批');

  let nextRunAt = schedule.nextRunAt;
  if (!nextRunAt || new Date(nextRunAt).getTime() <= Date.now()) {
    nextRunAt = nextAfter(schedule.repeatType, schedule.repeatRule, new Date(Date.now() - 1000));
  }
  if (!nextRunAt) throw new Error('无法计算下次执行时间，请调整重复规则后再开启');

  await scheduleDao.update(id, { status: 'active', nextRunAt, runCount: 0 });
  return scheduleDao.findById(id);
}

/** 列表与详情 */
async function list(query = {}) {
  return scheduleDao.page(query);
}

async function detail(id, query = {}) {
  const schedule = await scheduleDao.findById(id);
  if (!schedule) throw new Error('计划不存在');
  const batches = await scheduleDao.pageBatches(id, query);
  return { schedule, batches };
}

/**
 * 触发一次：先抢锁推进计划状态，再生成 batch 走原有发送链路
 *
 * 🔴 顺序不能反：先建 batch 再抢锁的话，多实例会各发一次。
 *
 * @param {object} schedule 已序列化的计划行
 * @returns {Promise<object|null>} 生成的批次；没抢到返回 null
 */
async function triggerOnce(schedule) {
  const current = new Date(schedule.nextRunAt);
  const next = nextAfter(schedule.repeatType, schedule.repeatRule, current);
  const runCount = Number(schedule.runCount || 0) + 1;
  const maxRuns = schedule.maxRuns ? Number(schedule.maxRuns) : 0;
  const endAt = schedule.endAt ? new Date(schedule.endAt) : null;
  const shouldEnd = !next || (maxRuns > 0 && runCount >= maxRuns) || (endAt && next > endAt);

  const claimed = await scheduleDao.claim(schedule.id, schedule.nextRunAt, {
    lastRunAt: current,
    runCount,
    nextRunAt: shouldEnd ? null : next,
    status: shouldEnd ? 'ended' : 'active'
  });
  if (!claimed) return null;

  const batch = await sendGovernanceDao.createBatch({
    eventCode: schedule.eventCode,
    status: 'draft',
    source: 'schedule',
    scheduleId: schedule.id,
    scheduledAt: null,
    createdBy: schedule.createdBy,
    config: schedule.config
  });
  await sendBatch(batch.id, { origin: schedule.config?.origin || '' });
  return sendGovernanceDao.findBatch(batch.id);
}

/** 扫描到期计划；失败只记日志，不影响下一次轮询 */
async function processDueSchedules() {
  for (let guard = 0; guard < 20; guard += 1) {
    const rows = await scheduleDao.findDue(new Date(), 5);
    if (!rows.length) break;
    for (const row of rows) {
      try {
        await triggerOnce(row);
      } catch (err) {
        Logger.error(`[Notice:Schedule] 计划 ${row.id} 触发失败: ${err.message}`);
      }
    }
  }
}

export {
  DEFAULT_TIMEZONE_OFFSET,
  REPEAT_TYPES,
  normalizeRepeat,
  nextAfter,
  create,
  approve,
  pause,
  resume,
  end,
  update,
  restart,
  list,
  detail,
  triggerOnce,
  processDueSchedules
};

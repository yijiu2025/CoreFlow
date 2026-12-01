/**
 * 发送治理服务：草稿 / 定时 / 立即执行 / 精准重发 / 撤回 / 回执 / 统计
 *
 * 真正的投递始终复用 delivery.service.send() —— 本服务只管"什么时候发、发给哪批人、
 * 发完怎么记账"，绝不另写一份渲染与渠道逻辑。
 *
 * 定时执行器：30s 轮询，用 `status='scheduled' → 'processing'` 的条件更新抢批次，
 * 多实例只有一个能抢到；NODE_ENV=test 不启动，失败只记日志不外抛。
 *
 * @author yijiu2025
 * @since 2026-11-23
 */
import Logger from '../../../framework/support/log/index.js';
import * as deliveryService from './delivery.service.js';
import sendGovernanceDao from '../dao/send-governance.dao.js';
import { getChannel, getEvent, isForcePopupEvent, NOTICE_CHANNEL_IDS } from '../constants.js';
import { ensureLoaded } from './event-registry.service.js';

/** 定时最多提前一年 */
const MAX_SCHEDULE_MS = 365 * 24 * 60 * 60 * 1000;

/** 定时轮询间隔 */
const SCHEDULER_INTERVAL_MS = 30 * 1000;

/**
 * 校验并归一发送配置（草稿与定时共用同一份形状）
 *
 * @param {object} input 请求里的 config
 * @returns {object} 可直接落库的配置快照
 * @throws {Error} 配置非法
 */
function normalizeBatchConfig(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('config 必须是对象');

  const eventCode = String(input.eventCode || '').trim();
  if (!getEvent(eventCode)) throw new Error(`未知事件: ${eventCode}`);

  const allUsers = Boolean(input.allUsers);
  const userIds = allUsers
    ? []
    : [...new Set((Array.isArray(input.userIds) ? input.userIds : []).map(Number))].filter(
        id => Number.isInteger(id) && id > 0
      );
  if (!allUsers && userIds.length === 0) throw new Error('userIds 不能为空（或设置 allUsers=true）');
  if (userIds.length > deliveryService.MAX_RECIPIENTS) {
    throw new Error(`单次最多 ${deliveryService.MAX_RECIPIENTS} 个接收人`);
  }

  if (
    input.payload !== undefined &&
    (input.payload === null || typeof input.payload !== 'object' || Array.isArray(input.payload))
  ) {
    throw new Error('payload 必须是对象');
  }

  const forcePopup = Boolean(input.forcePopup);
  if (forcePopup && !isForcePopupEvent(eventCode)) throw new Error(`事件 ${eventCode} 不允许强制弹窗`);

  let templateId = null;
  if (input.templateId !== undefined && input.templateId !== null) {
    templateId = Number(input.templateId);
    if (!Number.isInteger(templateId) || templateId <= 0) throw new Error('templateId 必须是正整数');
  }

  let channels = [];
  if (input.channels !== undefined && input.channels !== null) {
    if (!Array.isArray(input.channels)) throw new Error('channels 必须是数组');
    const wanted = [...new Set(input.channels.map(String))];
    const unknown = wanted.filter(id => !getChannel(id));
    if (unknown.length) throw new Error(`未知渠道: ${unknown.join('、')}`);
    channels = NOTICE_CHANNEL_IDS.filter(id => wanted.includes(id));
  }

  return {
    eventCode,
    userIds,
    payload: input.payload || {},
    forcePopup,
    allUsers,
    templateId,
    channels,
    images: deliveryService.normalizeImages(input.images),
    // 与立即发送共用同一套白名单：否则草稿/定时/重发会把卡片按钮静默丢掉
    cardActions: deliveryService.normalizeCardActions(input.cardActions),
    origin: String(input.origin || '').slice(0, 200),
    language: String(input.language || '')
      .trim()
      .slice(0, 32)
  };
}

/**
 * 是否需要审批：全员广播与强制弹窗都是高影响动作，先审后发
 *
 * @param {object} config 发送配置
 * @returns {boolean}
 */
function needsApproval(config = {}) {
  return Boolean(config.allUsers || config.forcePopup);
}

/** 审批原因（审计用，管理员在审批列表能看到为什么拦下来） */
function approvalReason(config = {}) {
  const reasons = [];
  if (config.allUsers) reasons.push('全员发送');
  if (config.forcePopup) reasons.push('强制弹窗');
  return reasons.join('、');
}

/** 写审批单；老环境没这张表时静默跳过（批次本身仍停在 pending_approval，不会误发） */
async function createApprovalRecord(batchId, config, createdBy, { status = 'pending', note = '' } = {}) {
  try {
    const { getNoticeModel } = await import('../dao/notice-model.dao.js');
    const Model = await getNoticeModel('notice.NoticeSendApproval');
    if (!Model || !batchId) return;
    await Model.upsert({
      batchId: Number(batchId),
      status,
      reason: approvalReason(config),
      requestedBy: createdBy ?? null,
      reviewedBy: status === 'approved' ? (createdBy ?? null) : null,
      reviewNote: note || null
    });
  } catch {
    /* 审批表未迁移：批次状态仍拦着，只是没有审计行 */
  }
}

/** 更新审批单结论 */
async function updateApprovalRecord(batchId, { status, note, reviewedBy }) {
  try {
    const { getNoticeModel } = await import('../dao/notice-model.dao.js');
    const Model = await getNoticeModel('notice.NoticeSendApproval');
    if (!Model || !batchId) return;
    await Model.update(
      { status, reviewNote: note || null, reviewedBy: reviewedBy ?? null },
      { where: { batchId: Number(batchId) } }
    );
  } catch {
    /* 同上：审计行可选 */
  }
}

/**
 * 创建草稿批次
 *
 * @param {object} config 发送配置
 * @param {number|null} createdBy 创建人用户主键
 * @param {{bypassApproval?: boolean, forceApproval?: boolean}} options 超管免审批 / 前端显式提交审批
 * @returns {Promise<object>} 批次
 */
async function createDraft(config, createdBy = null, { bypassApproval = false, forceApproval = false } = {}) {
  await ensureLoaded();
  const normalized = normalizeBatchConfig(config);
  // forceApproval：高影响通知在发送页点「提交审批」时显式传入，即使超管也强制进审批队列
  const requiresApproval = needsApproval(normalized) && (forceApproval || !bypassApproval);
  const batch = await sendGovernanceDao.createBatch({
    eventCode: normalized.eventCode,
    status: requiresApproval ? 'pending_approval' : 'draft',
    source: 'draft',
    scheduledAt: null,
    createdBy,
    config: normalized
  });
  if (requiresApproval) await createApprovalRecord(batch.id, normalized, createdBy);
  else if (bypassApproval && needsApproval(normalized)) {
    await createApprovalRecord(batch.id, normalized, createdBy, { status: 'approved', note: '全局超管免审批直接发送' });
  }
  return batch;
}

/** 更新仍处于草稿状态的批次；高影响内容变更时重新进入审批。 */
async function updateDraft(id, config, { bypassApproval = false, forceApproval = false } = {}) {
  await ensureLoaded();
  const batch = await sendGovernanceDao.findBatch(id);
  if (!batch) throw new Error('批次不存在');
  if (batch.status !== 'draft') throw new Error('只有草稿状态的批次可以编辑');
  const normalized = normalizeBatchConfig(config);
  // forceApproval：高影响通知点「提交审批」时显式传入，即使超管也强制进审批队列
  const requiresApproval = needsApproval(normalized) && (forceApproval || !bypassApproval);
  const nextStatus = requiresApproval ? 'pending_approval' : 'draft';
  const changed = await sendGovernanceDao.transitionStatus(id, 'draft', nextStatus, {
    eventCode: normalized.eventCode,
    config: normalized
  });
  if (!changed) throw new Error('草稿状态已改变，请刷新后重试');
  if (requiresApproval) await createApprovalRecord(id, normalized, batch.createdBy);
  else if (bypassApproval && needsApproval(normalized)) {
    await createApprovalRecord(id, normalized, batch.createdBy, { status: 'approved', note: '全局超管免审批直接发送' });
  }
  return sendGovernanceDao.findBatch(id);
}

/**
 * 创建定时批次（只接受未来 1 年内的时间）
 *
 * @param {object} config 发送配置
 * @param {string|number|Date} scheduledAt 定时时刻
 * @param {number|null} createdBy 创建人用户主键
 * @returns {Promise<object>} 批次
 */
async function createSchedule(config, scheduledAt, createdBy = null, { bypassApproval = false } = {}) {
  await ensureLoaded();
  const normalized = normalizeBatchConfig(config);
  const at = scheduledAt instanceof Date ? scheduledAt : new Date(String(scheduledAt || ''));
  if (!Number.isFinite(at.getTime())) throw new Error('scheduledAt 不是合法时间');
  const delta = at.getTime() - Date.now();
  if (delta <= 0) throw new Error('scheduledAt 必须是未来时间');
  if (delta > MAX_SCHEDULE_MS) throw new Error('定时发送最多提前 1 年');

  const requiresApproval = needsApproval(normalized) && !bypassApproval;
  const batch = await sendGovernanceDao.createBatch({
    eventCode: normalized.eventCode,
    status: requiresApproval ? 'pending_approval' : 'scheduled',
    source: 'schedule',
    scheduledAt: at,
    createdBy,
    config: normalized
  });
  if (requiresApproval) await createApprovalRecord(batch.id, normalized, createdBy);
  else if (bypassApproval && needsApproval(normalized)) {
    await createApprovalRecord(batch.id, normalized, createdBy, { status: 'approved', note: '全局超管免审批定时发送' });
  }
  return batch;
}

/**
 * 审批批次：通过后按是否有定时时间回到 draft / scheduled，驳回置 rejected
 *
 * @param {number} id 批次 id
 * @param {{approved?:boolean, note?:string, reviewedBy?:number|null, allowSelfApproval?:boolean}} options 审批结论
 * @returns {Promise<object>} 最新批次
 */
async function approveBatch(id, { approved = true, note = '', reviewedBy = null, allowSelfApproval = false } = {}) {
  const batch = await sendGovernanceDao.findBatch(id);
  if (!batch) throw new Error('批次不存在');
  if (batch.status !== 'pending_approval') throw new Error(`批次状态 ${batch.status} 不需要审批`);
  const reviewerId = Number(reviewedBy);
  const requesterId = Number(batch.createdBy);
  if (!allowSelfApproval && Number.isInteger(reviewerId) && reviewerId > 0 && reviewerId === requesterId) {
    throw new Error('不能审批自己提交的发送批次');
  }
  const next = approved ? (batch.scheduledAt ? 'scheduled' : 'draft') : 'rejected';
  const changed = await sendGovernanceDao.transitionStatus(id, 'pending_approval', next);
  if (!changed) throw new Error('批次已被其他实例处理');
  await updateApprovalRecord(id, { status: approved ? 'approved' : 'rejected', note, reviewedBy });

  /*
   * 审批通过即放行：无定时时间的批次审批通过后直接从 draft 投递，不再要求手动点「发送」。
   * 之前停在 draft 等人工发送，是"我批了为何没收到弹窗"的根因——审批人以为批完就发了。
   * 定时批次保持 scheduled，由 scheduler 到点发送（本就自动）。
   * 投递失败不外抛：审批已生效，状态与失败明细由 sendBatch 内部记账，前端刷新即可看到。
   */
  if (approved && !batch.scheduledAt) {
    try {
      await sendBatch(id);
    } catch (err) {
      Logger.error(`[Notice] 审批后自动发送失败 batch=${id}: ${err?.message || err}`);
    }
  }
  return sendGovernanceDao.findBatch(id);
}

/**
 * 批次列表
 *
 * @param {object} query status / pageNum / pageSize
 * @returns {Promise<{rows: object[], total: number}>}
 */
async function listBatches(query = {}) {
  return sendGovernanceDao.pageBatches(query);
}

/**
 * 审批记录列表：批次审批单 + 模板审批，两块各自分页
 *
 * @param {object} query status / eventCode / from / to / templateStatus / pageNum / pageSize
 * @returns {Promise<{batchApprovals: object, templateApprovals: object}>}
 */
async function listApprovals(query = {}) {
  const [batchApprovals, templateApprovals] = await Promise.all([
    sendGovernanceDao.pageApprovals(query),
    sendGovernanceDao.listTemplateApprovals({
      status: query.templateStatus || '',
      pageNum: query.templatePageNum || query.pageNum || 1,
      pageSize: query.templatePageSize || query.pageSize || 20
    })
  ]);
  return { batchApprovals, templateApprovals };
}

/**
 * 立即发送草稿（或接着处理已被定时领取的批次）
 *
 * @param {number} id 批次 id
 * @param {{origin?: string}} [options] origin 兜底
 * @returns {Promise<object>} 最新批次
 */
async function sendBatch(id, { origin = '' } = {}) {
  const batch = await sendGovernanceDao.findBatch(id);
  if (!batch) throw new Error('批次不存在');
  if (!['draft', 'processing'].includes(batch.status)) {
    if (batch.status === 'pending_approval') throw new Error('批次待审批，请先审批通过再发送');
    throw new Error(`批次状态 ${batch.status} 不允许立即发送`);
  }
  if (batch.status === 'draft') {
    const claimed = await sendGovernanceDao.transitionStatus(id, 'draft', 'processing', { startedAt: new Date() });
    if (!claimed) throw new Error('批次已被其他实例领取');
  }

  const config = { ...batch.config };
  config.origin = config.origin || origin;
  const summary = await deliveryService.send({ ...config, batchId: batch.id });
  /*
   * 🔴 批次终态按「有没有真正发出去」判定，不能只看 summary.error：
   * delivery 把逐条失败写进 failed 日志而不是 summary.error（收件人全无邮箱、
   * 通道全未接入、模板渲染全异常都是这样），此时 total>0 但 sent=0、error 为空。
   * 旧写法 `error && total===0` 会把这种"一条没到"的批次标成 sent，
   * 发送记录显示"已发送"却全失败，统计与排障被彻底带偏。
   *   · sent>0（哪怕部分失败）→ sent
   *   · sent=0 且无失败无 error（如全员落在免打扰被 skip）→ sent（正常执行，无投递）
   *   · sent=0 且有失败或有 error → failed
   */
  const sentCount = Number(summary?.sent) || 0;
  const failedCount = Number(summary?.failed) || 0;
  const hasError = Boolean(summary?.error);
  const next = sentCount > 0 || (!hasError && failedCount === 0) ? 'sent' : 'failed';
  await sendGovernanceDao.transitionStatus(batch.id, 'processing', next);
  return sendGovernanceDao.findBatch(batch.id);
}

/**
 * 只重发该批次失败的 (userId, channel) 组合
 *
 * @param {number} id 批次 id
 * @param {{origin?: string}} [options] origin 兜底
 * @returns {Promise<object>} 批次 + retried 条数
 */
async function retryBatch(id, { origin = '' } = {}) {
  const batch = await sendGovernanceDao.findBatch(id);
  if (!batch) throw new Error('批次不存在');
  if (!['sent', 'failed', 'processing'].includes(batch.status)) {
    throw new Error(`批次状态 ${batch.status} 不允许重发`);
  }
  const pairs = await sendGovernanceDao.findFailedDeliveries(id);
  if (pairs.length === 0) return { ...batch, retried: 0 };

  const config = { ...batch.config };
  config.origin = config.origin || origin;
  // retryPairs 让投递层跳过订阅/偏好选渠道，逐条只发失败的那一路
  await deliveryService.send({ ...config, batchId: batch.id, retryPairs: pairs });
  return { ...(await sendGovernanceDao.findBatch(batch.id)), retried: pairs.length };
}

/**
 * 撤回：软删该批次站内消息；未发的定时批次直接取消
 *
 * @param {number} id 批次 id
 * @returns {Promise<object>} { ...batch, recalled, cancelled }
 */
async function recallBatch(id) {
  const batch = await sendGovernanceDao.findBatch(id);
  if (!batch) throw new Error('批次不存在');
  const recalled = await sendGovernanceDao.recallMessages(id);
  let cancelled = false;
  if (['draft', 'scheduled', 'pending_approval'].includes(batch.status)) {
    cancelled = await sendGovernanceDao.transitionStatus(id, batch.status, 'cancelled');
  } else {
    await sendGovernanceDao.transitionStatus(id, batch.status, 'recalled');
  }
  return { ...(await sendGovernanceDao.findBatch(id)), recalled, cancelled };
}

/**
 * 批次回执
 *
 * @param {number} id 批次 id
 * @returns {Promise<{rows: object[], total: number, readCount: number}>}
 */
async function getReceipts(id) {
  const batch = await sendGovernanceDao.findBatch(id);
  if (!batch) throw new Error('批次不存在');
  const rows = await sendGovernanceDao.listReceipts(id);
  return {
    rows,
    total: rows.length,
    readCount: rows.filter(row => row.readAt).length
  };
}

/**
 * 解析统计时间：日期字符串（YYYY-MM-DD）的 to 取当天末尾
 *
 * @param {unknown} value 原始值
 * @param {boolean} [endOfDay] to 参数按当天 23:59:59.999 处理
 * @returns {Date|null}
 */
function parsePeriod(value, endOfDay = false) {
  if (!value) return null;
  const raw = String(value);
  const date = new Date(raw);
  if (!Number.isFinite(date.getTime())) return null;
  if (endOfDay && /^\d{4}-\d{2}-\d{2}$/.test(raw)) date.setHours(23, 59, 59, 999);
  return date;
}

/**
 * 发送统计
 *
 * @param {{from?: string, to?: string}} query 时间窗（缺省最近 30 天）
 * @returns {Promise<object>}
 */
async function getStats(query = {}) {
  const now = new Date();
  const from = parsePeriod(query.from) || new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const to = parsePeriod(query.to, true) || now;
  if (from.getTime() > to.getTime()) throw new Error('统计时间范围无效');

  const raw = await sendGovernanceDao.stats(from, to);
  let total = 0;
  let sent = 0;
  let failed = 0;
  let skipped = 0;
  for (const batch of raw.batches || []) {
    total += Number(batch.total) || 0;
    sent += Number(batch.sent) || 0;
    failed += Number(batch.failed) || 0;
    skipped += Number(batch.skipped) || 0;
  }

  const byChannelMap = new Map();
  for (const log of raw.logs || []) {
    const channel = String(log.channel || 'unknown');
    const status = String(log.status || '');
    // DAO 已把聚合下推到 DB（GROUP BY channel,status），新形状每行带 cnt；
    // 仍兼容逐行形状（单测注入 / 旧调用方），缺省当 1 条。
    const count = Number(log.cnt ?? log.count ?? 1);
    const item = byChannelMap.get(channel) || {
      channel,
      label: getChannel(channel)?.label || channel,
      sent: 0,
      failed: 0
    };
    if (status === 'sent') item.sent += count;
    if (status === 'failed') item.failed += count;
    byChannelMap.set(channel, item);
  }

  const readRate = raw.messages > 0 ? Math.round((Number(raw.read) / raw.messages) * 10000) / 10000 : 0;
  // 邮件追踪率：分母是成功发出的邮件数，没发过邮件就报 0 而不是 NaN
  const email = raw.email || {};
  const emailSent = Number(email.sent || 0);
  const rate = value => (emailSent > 0 ? Math.round((Number(value || 0) / emailSent) * 10000) / 10000 : 0);
  return {
    total,
    sent,
    failed,
    skipped,
    byChannel: [...byChannelMap.values()],
    readRate,
    openRate: rate(email.opened),
    clickRate: rate(email.clicked)
  };
}

/**
 * 领取到期定时批次（纯业务函数，dao 可注入以便单测）
 *
 * 先查候选再逐条条件更新：只有把 `status='scheduled'` 写进 WHERE 更新成功的那个
 * 实例才算抢到，天然防止多实例重复发送。
 *
 * @param {object} dao 数据访问对象
 * @param {Date} now 当前时间
 * @returns {Promise<object|null>} 抢到的批次；没有到期的返回 null
 */
async function claimDueBatch(dao = sendGovernanceDao, now = new Date()) {
  const ids = await dao.findDueBatchIds(now, 5);
  for (const id of ids) {
    const claimed = await dao.transitionStatus(id, 'scheduled', 'processing', { startedAt: new Date() });
    if (!claimed) continue;
    const batch = await dao.findBatch(id);
    if (batch) return batch;
  }
  return null;
}

/**
 * 扫描并执行所有到期的定时批次（失败不外抛）
 *
 * @returns {Promise<void>}
 */
async function processDueBatches() {
  try {
    // 一次 tick 最多领 5 个，循环到没有为止；极端情况下也不会死循环
    for (let guard = 0; guard < 20; guard += 1) {
      const batch = await claimDueBatch(sendGovernanceDao, new Date());
      if (!batch) break;
      try {
        await sendBatch(batch.id);
      } catch (err) {
        Logger.error(`[Notice:Scheduler] 批次 ${batch.id} 执行失败: ${err.message}`);
      }
    }
  } catch (err) {
    Logger.error(`[Notice:Scheduler] 扫描失败: ${err.message}`);
  }
}

let schedulerTimer = null;

/**
 * 启动定时执行器（幂等；NODE_ENV=test 不启动）
 *
 * @returns {NodeJS.Timeout|null}
 */
function startScheduler() {
  if (schedulerTimer || process.env.NODE_ENV === 'test') return null;
  schedulerTimer = setInterval(() => {
    void processDueBatches();
    // 循环计划与批次扫描共用同一轮询；动态 import 避免与 schedule.service 顶层成环
    void import('./schedule.service.js')
      .then(module => module.processDueSchedules())
      .catch(err => Logger.error(`[Notice:Scheduler] 定时计划扫描失败: ${err.message}`));
  }, SCHEDULER_INTERVAL_MS);
  // 定时器不该成为进程不退出的理由
  schedulerTimer.unref?.();
  return schedulerTimer;
}

/**
 * 停止定时执行器
 *
 * @returns {void}
 */
function stopScheduler() {
  if (schedulerTimer) clearInterval(schedulerTimer);
  schedulerTimer = null;
}

if (process.env.NODE_ENV !== 'test') startScheduler();

export {
  SCHEDULER_INTERVAL_MS,
  MAX_SCHEDULE_MS,
  normalizeBatchConfig,
  needsApproval,
  createDraft,
  updateDraft,
  createSchedule,
  approveBatch,
  listBatches,
  listApprovals,
  sendBatch,
  retryBatch,
  recallBatch,
  getReceipts,
  getStats,
  claimDueBatch,
  processDueBatches,
  startScheduler,
  stopScheduler
};

/**
 * 通知发送批次接口（草稿 / 定时 / 重发 / 撤回 / 回执 / 统计）
 *
 * 与 `notice-center.ts` 分开：那边的 `sendNotice` 是「立即投递」的单次动作，
 * 这里管的是**发出去之后还能不能追溯和补救**。后端批次号由发送接口返回，
 * 页面拿到 batchId 后即可在这里查回执、重发失败项或撤回站内消息。
 *
 * @author yijiu2025
 * @since 2026-11-23
 */
import { get, post, put } from './http';
import type { NoticeCardAction } from './notice-center';

const BASE = '/notice/v1/send';

/** 与后端 send 接口同形的发送配置（origin 由后端从请求推导） */
export interface NoticeSendConfig {
  eventCode: string;
  userIds: number[];
  payload: Record<string, unknown>;
  forcePopup?: boolean;
  allUsers?: boolean;
  templateId?: number | null;
  channels?: string[];
  images?: string[];
  /** 站内消息卡片按钮，随批次配置一起保存 */
  cardActions?: NoticeCardAction[];
  /** 模板语言，随批次配置一起保存，重发时还原 */
  language?: string;
}

/** 批次状态 */
export type NoticeBatchStatus =
  | 'draft'
  | 'pending_approval'
  | 'scheduled'
  | 'processing'
  | 'sent'
  | 'failed'
  | 'recalled'
  | 'rejected'
  | 'cancelled';

/** 批次汇总计数 */
export interface NoticeBatchSummary {
  total: number;
  sent: number;
  failed: number;
  skipped: number;
}

/** 批次列表行 */
export interface NoticeBatchRow {
  id: number;
  eventCode: string;
  status: NoticeBatchStatus;
  /** direct = 直接发送；draft/schedule = 草稿或定时任务 */
  source: 'direct' | 'draft' | 'schedule';
  scheduledAt: string | null;
  /** 对外 uid；内部数字主键不出现在出参 */
  createdByUid: string | null;
  /** 发送人用户名；后端关联用户表补齐，查不到时为空串 */
  createdByName: string;
  /** 发送人邮箱；人员列主展示 */
  createdByEmail?: string;
  config: NoticeSendConfig;
  summary: NoticeBatchSummary;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string | null;
  /** 重发接口额外带回：本次实际重投的失败条数 */
  retried?: number;
}

/** 已读回执行 */
export interface NoticeReceiptRow {
  userUid: string | null;
  username: string;
  readAt: string | null;
  forcePopup: boolean;
  popupConfirmedAt: string | null;
}

/** 送达统计 */
export interface NoticeStats {
  total: number;
  sent: number;
  failed: number;
  skipped: number;
  readRate: number;
  /** 邮件打开率 / 点击率（分母为成功投递的邮件数） */
  openRate?: number;
  clickRate?: number;
  byChannel: Array<{ channel: string; label: string; sent: number; failed: number }>;
}

/** 存为草稿：配置留在服务端，不产生任何投递；forceApproval=显式提交审批（超管也强制进审批队列） */
export function saveNoticeDraft(
  config: NoticeSendConfig,
  options?: { forceApproval?: boolean }
): Promise<{ batch: NoticeBatchRow }> {
  return post(`${BASE}/drafts`, { config, forceApproval: options?.forceApproval === true });
}

/** 更新尚未提交审批或发送的草稿 */
export function updateNoticeDraft(
  id: number,
  config: NoticeSendConfig,
  options?: { forceApproval?: boolean }
): Promise<{ batch: NoticeBatchRow }> {
  return put(`${BASE}/batches/${id}`, { config, forceApproval: options?.forceApproval === true });
}

/** 定时发送：scheduledAt 为 ISO 时间串，后端只接受未来时间 */
export function scheduleNoticeSend(
  config: NoticeSendConfig,
  scheduledAt: string
): Promise<{ batch: NoticeBatchRow }> {
  return post(`${BASE}/schedule`, { config, scheduledAt });
}

/** 批次列表（管理页「发送记录」的批次区） */
export function listNoticeBatches(query: {
  status?: NoticeBatchStatus;
  sortBy?: 'createdAt' | 'id' | 'status' | 'scheduledAt';
  sortOrder?: 'asc' | 'desc';
  pageNum?: number;
  pageSize?: number;
} = {}): Promise<{ rows: NoticeBatchRow[]; total: number }> {
  return get(`${BASE}/batches`, query as Record<string, unknown>);
}

/** 立即发送一份草稿 */
export function sendDraftBatch(id: number): Promise<{ batch: NoticeBatchRow }> {
  return post(`${BASE}/batches/${id}/send`, {});
}

/** 只重发该批次失败的渠道/接收人 */
export function retryNoticeBatch(id: number): Promise<{ batch: NoticeBatchRow }> {
  return post(`${BASE}/batches/${id}/retry`, {});
}

/** 撤回：软删该批次的站内消息；未发出的定时批次会被取消 */
/** 审批发送批次：approved=false 即驳回 */
export function approveNoticeBatch(
  id: number,
  approved: boolean,
  note = ''
): Promise<{ batch: NoticeBatchRow }> {
  return post(`${BASE}/batches/${id}/approve`, { approved, note });
}

export function recallNoticeBatch(id: number): Promise<{ batch: NoticeBatchRow }> {
  return post(`${BASE}/batches/${id}/recall`, {});
}

/** 某批次站内消息的已读回执 */
export function listBatchReceipts(
  id: number
): Promise<{ rows: NoticeReceiptRow[]; total: number; readCount: number }> {
  return get(`${BASE}/batches/${id}/receipts`);
}

/** 审批结论 */
export type NoticeApprovalStatus = 'pending' | 'approved' | 'rejected';

/** 批次审批记录行（事件码与来源由后端关联批次返回） */
export interface NoticeBatchApprovalRow {
  id: number;
  batchId: number;
  status: NoticeApprovalStatus;
  reason: string | null;
  reviewNote: string | null;
  requestedByUid: string | null;
  requestedByName: string;
  requestedByEmail?: string;
  reviewedByUid: string | null;
  reviewedByName: string;
  reviewedByEmail?: string;
  eventCode: string;
  source: string;
  batch: {
    id: number;
    status: NoticeBatchStatus;
    scheduledAt: string | null;
    createdByUid: string | null;
    createdByName: string;
    config: NoticeSendConfig;
    templatePreview: Pick<NoticeTemplateApprovalRow, 'id' | 'name' | 'subject' | 'body' | 'format'> | null;
    summary: NoticeBatchSummary;
  } | null;
  createdAt: string;
  updatedAt: string;
}

/** 模板审批记录行（只含真正提交过的模板） */
export interface NoticeTemplateApprovalRow {
  id: number;
  name: string;
  subject: string | null;
  body: string;
  format: 'text' | 'markdown' | 'html';
  language: string;
  version: number;
  status: 'draft' | 'pending' | 'published' | 'rejected';
  reviewNote: string | null;
  /** 提交者（来自提交时的版本快照）与审批者，只对外暴露 uid + 姓名 */
  submittedByUid: string | null;
  submittedByName: string;
  submittedByEmail?: string;
  reviewedByUid: string | null;
  reviewedByName: string;
  reviewedByEmail?: string;
  submittedAt: string | null;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** 审批记录分页 */
export interface NoticeApprovalPage<T> {
  rows: T[];
  total: number;
  pageNum: number;
  pageSize: number;
}

/** 审批记录查询参数（批次与模板各自分页） */
export interface NoticeApprovalQuery {
  status?: NoticeApprovalStatus;
  eventCode?: string;
  from?: string;
  to?: string;
  templateStatus?: NoticeTemplateApprovalRow['status'];
  pageNum?: number;
  pageSize?: number;
  templatePageNum?: number;
  templatePageSize?: number;
}

/** 审批记录：批次审批单 + 模板审批，两块各自分页 */
export function listNoticeApprovals(query: NoticeApprovalQuery = {}): Promise<{
  batchApprovals: NoticeApprovalPage<NoticeBatchApprovalRow>;
  templateApprovals: NoticeApprovalPage<NoticeTemplateApprovalRow>;
}> {
  return get(`${BASE}/approvals`, query as Record<string, unknown>);
}

/** 送达统计（可按时间窗过滤，ISO 时间串） */
export function getNoticeStats(from?: string, to?: string): Promise<NoticeStats> {
  return get(`${BASE}/stats`, { from, to });
}

/* ── 循环定时计划（计划 + 实例分离；实例仍是普通批次） ────── */

/** 重复类型 */
export type NoticeRepeatType = 'once' | 'daily' | 'weekly' | 'interval';
/** 计划状态 */
export type NoticeScheduleStatus = 'active' | 'paused' | 'ended' | 'pending_approval';
/** 首次审批状态：通过后后续实例免审 */
export type NoticeScheduleApprovalStatus = 'none' | 'pending' | 'approved' | 'rejected';

/** 重复规则：时区用固定偏移分钟（480 = 北京时间 UTC+8） */
export interface NoticeRepeatRule {
  timezoneOffset?: number;
  /** daily / weekly：每天执行的墙上时间，可多个 */
  times?: string[];
  /** weekly：星期几，0=周日 */
  weekdays?: number[];
  /** interval：每隔多少分钟 */
  everyMinutes?: number;
}

/** 定时任务计划：一行 = 一个循环规则，不是一次发送 */
export interface NoticeSchedule {
  id: number;
  name: string;
  eventCode: string;
  status: NoticeScheduleStatus;
  repeatType: NoticeRepeatType;
  repeatRule: NoticeRepeatRule;
  nextRunAt: string | null;
  lastRunAt: string | null;
  runCount: number;
  maxRuns: number | null;
  endAt: string | null;
  approvalStatus: NoticeScheduleApprovalStatus;
  approvedByUid: string | null;
  approvedByName: string;
  approvedAt: string | null;
  approvalNote: string | null;
  config: NoticeSendConfig;
  createdByUid: string | null;
  createdByName: string;
  createdByEmail?: string;
  createdAt: string;
}

export interface NoticeScheduleQuery {
  status?: NoticeScheduleStatus;
  repeatType?: NoticeRepeatType;
  approvalStatus?: NoticeScheduleApprovalStatus;
  sortBy?: 'nextRunAt' | 'createdAt' | 'runCount';
  sortOrder?: 'asc' | 'desc';
  pageNum?: number;
  pageSize?: number;
}

export interface NoticeScheduleInput {
  name: string;
  config: NoticeSendConfig;
  repeatType: NoticeRepeatType;
  repeatRule?: NoticeRepeatRule;
  /** 首次执行时间；daily/weekly/interval 不传则按规则自动算下一次 */
  scheduledAt?: string;
  maxRuns?: number;
  endAt?: string;
}

export function listNoticeSchedules(query: NoticeScheduleQuery = {}): Promise<{
  rows: NoticeSchedule[];
  total: number;
}> {
  return get(`${BASE}/schedules`, query as Record<string, unknown>);
}

export function createNoticeSchedule(body: NoticeScheduleInput): Promise<{ schedule: NoticeSchedule }> {
  return post(`${BASE}/schedules`, body);
}

/** 编辑调度规则（名称 / 重复方式 / 时间 / 上限次数 / 结束日期），不改 config */
export function updateNoticeSchedule(
  id: number,
  body: Partial<NoticeScheduleInput>
): Promise<{ schedule: NoticeSchedule }> {
  return put(`${BASE}/schedules/${id}`, body);
}

/** 再次开启已结束 / 已暂停的计划（重置执行次数，重新排期） */
export function restartNoticeSchedule(id: number): Promise<{ schedule: NoticeSchedule }> {
  return post(`${BASE}/schedules/${id}/restart`, {});
}

export function getNoticeSchedule(
  id: number,
  query: { pageNum?: number; pageSize?: number } = {}
): Promise<{ schedule: NoticeSchedule; batches: { rows: NoticeBatchRow[]; total: number } }> {
  return get(`${BASE}/schedules/${id}`, query as Record<string, unknown>);
}

export function approveNoticeSchedule(
  id: number,
  body: { approved: boolean; note?: string }
): Promise<{ schedule: NoticeSchedule }> {
  return post(`${BASE}/schedules/${id}/approve`, body);
}

export function pauseNoticeSchedule(id: number): Promise<{ schedule: NoticeSchedule }> {
  return post(`${BASE}/schedules/${id}/pause`, {});
}

export function resumeNoticeSchedule(id: number): Promise<{ schedule: NoticeSchedule }> {
  return post(`${BASE}/schedules/${id}/resume`, {});
}

export function endNoticeSchedule(id: number): Promise<{ schedule: NoticeSchedule }> {
  return post(`${BASE}/schedules/${id}/end`, {});
}

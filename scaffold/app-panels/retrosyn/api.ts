/**
 * RetroSyn 管理看板接口
 *
 * 路径 `/api/admin/v1/retrosyn/*`，凭 sid_admin 会话调用，
 * 后端按独立权限码 `retrosyn:admin:read`（只读）与 `retrosyn:admin:config`（配置/充值/公告）授权。
 * 不换签、不嵌 iframe、不另起端口。
 *
 * @author yijiu2025
 * @since 2026-12-26
 */
import { get, post, put } from '@/api/http';

const BASE = '/api/admin/v1/retrosyn';

export interface RetrosynProvider {
  id: number;
  publicId: string;
  ownerUserId: number;
  ownerUsername: string | null;
  name: string;
  mode: string | null;
  status: string | null;
  online: boolean;
  sharedEnabled: boolean;
  idleOnly: boolean;
  models: unknown[];
  maxConcurrency: number | null;
  protocolVersion: string | null;
  lastHeartbeatAt: string | null;
  trustLevel: string | null;
  stats: Record<string, unknown>;
  dailyJobLimit: number | null;
  dailyUsed: number | null;
  dailyDate: string | null;
  cooldownUntil: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RetrosynJob {
  id: number;
  publicId: string;
  userId: number;
  username: string | null;
  kind: string | null;
  provider: string | null;
  providerId: number | null;
  status: string;
  params: Record<string, unknown>;
  progress: Record<string, unknown>;
  attempts: number | null;
  queueExpiresAt: string | null;
  leaseExpiresAt: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  waitSeconds: number;
}

export interface RetrosynModelStat {
  model: string;
  requests: number;
  succeeded: number;
  failed: number;
  avgDurationMs: number;
  credits: number;
}

export interface RetrosynLedgerRow {
  id: number;
  model: string | null;
  kind: string | null;
  status: string | null;
  credits: number;
  durationMs: number;
  createdAt: string;
  providerId: number | null;
  consumerUserId: number | null;
}

export interface RetrosynOverview {
  summary: {
    users: number;
    usersActive: number;
    usersRecent7d: number;
    providersTotal: number;
    providersOnline: number;
    modelsReported: number;
    jobsQueued: number;
    jobsRunning: number;
    jobsDone: number;
    jobsFailed: number;
    ledgerRequests: number;
    ledgerCredits: number;
  };
  providers: RetrosynProvider[];
  jobs: RetrosynJob[];
  models: RetrosynModelStat[];
  recentLedger: RetrosynLedgerRow[];
  generatedAt: string;
}

export interface AccessInfo {
  allowed: boolean;
  canConfig: boolean;
}

export interface CreditConfigSpec {
  key: string;
  label: string;
  group: string;
  min: number;
  max: number;
  step: number;
  unit: string;
  description: string;
  defaultValue: number;
  value: number;
  overridden: boolean;
  updatedBy: number | null;
  updatedAt: string | null;
}

export interface CreditConfigDetail {
  values: Record<string, number>;
  defaults: Record<string, number>;
  spec: CreditConfigSpec[];
  updatedAt: string | null;
}

export interface ReconcileSnapshot {
  publicId: string;
  status: 'ok' | 'alert';
  accountCount: number;
  ledgerCount: number;
  totalEarn: number;
  totalTopup: number;
  totalSpend: number;
  totalRefund: number;
  totalBalance: number;
  totalEarnBalance: number;
  totalPurchasedBalance: number;
  balanceDelta: number;
  conservationDelta: number;
  earnToSpendRatio: number;
  anomalyCount: number;
  anomalies: Array<{ severity?: string; code?: string; [key: string]: unknown }> | null;
  checkedAt: string;
  createdAt: string;
}

export interface CreditOverview {
  latest: ReconcileSnapshot | null;
  totals: {
    totalEarn: number;
    totalTopup: number;
    totalSpend: number;
    totalRefund: number;
    totalBalance: number;
    totalEarnBalance: number;
    totalPurchasedBalance: number;
    conservationDelta: number;
    earnToSpendRatio: number;
    status: 'ok' | 'alert';
    accountCount: number;
    ledgerCount: number;
    checkedAt: string;
  } | null;
}

export interface CreditEvent {
  publicId: string;
  eventType: string;
  severity: 'info' | 'warn' | 'error';
  userId: number | null;
  jobPublicId: string | null;
  providerId: number | null;
  amount: number | null;
  detail: Record<string, unknown> | null;
  createdAt: string;
}

export interface NoticeChannel {
  id: string;
  label: string;
  description: string;
  personalBinding: boolean;
}

export interface Announcement {
  id: number;
  publicId: string;
  title: string;
  content: string;
  level: 'info' | 'success' | 'warning' | 'danger';
  channels: string[];
  tier: 'normal' | 'critical' | 'popup';
  audience: 'all' | 'specified';
  userIds: number[];
  forcePopup: boolean;
  startAt: string | null;
  endAt: string | null;
  status: 'published' | 'revoked';
  deliverySummary: Record<string, unknown> | null;
  createdBy: number | null;
  publishedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface RetrosynFeedbackItem {
  id: string;
  node_id: string;
  device_code: string | null;
  version: string;
  kind: 'feedback' | 'error' | 'crash' | string;
  message: string;
  stack: string;
  platform: Record<string, unknown>;
  recent_errors: Array<{ level?: string; source?: string; message?: string }>;
  extras: Record<string, unknown>;
  created_at: string;
}

export interface RetrosynFeedbackList {
  items: RetrosynFeedbackItem[];
  total: number;
  limit: number;
  offset: number;
  counts: { feedback: number; error: number; crash: number };
  generated_at: string;
}

export interface AnnouncementInput {
  title: string;
  content: string;
  level: string;
  channels: string[];
  tier: string;
  audience: string;
  userIds?: number[];
  startAt?: string | null;
  endAt?: string | null;
}

/** 当前账号是否具备 RetroSyn 看板只读 / 配置权限（按 retrosyn 命名空间判定） */
export function fetchRetrosynAccess(): Promise<AccessInfo> {
  return get<AccessInfo>(`${BASE}/access`);
}

/** 只读聚合概览 */
export function fetchRetrosynOverview(): Promise<RetrosynOverview> {
  return get<RetrosynOverview>(`${BASE}/overview`);
}

/** 积分总量守恒概览 */
export function fetchCreditOverview(): Promise<CreditOverview> {
  return get<CreditOverview>(`${BASE}/credits/overview`);
}

/** 立即执行一次全量守恒巡检 */
export function runCreditReconcile(): Promise<ReconcileSnapshot> {
  return post<ReconcileSnapshot>(`${BASE}/credits/reconcile/run`, {});
}

/** 审计事件日志 */
export function fetchCreditEvents(params: { limit?: number; eventType?: string; severity?: string } = {}): Promise<{ events: CreditEvent[] }> {
  return get<{ events: CreditEvent[] }>(`${BASE}/credits/events`, params);
}

/** 积分配置（获取/消耗规则） */
export function fetchCreditConfig(): Promise<CreditConfigDetail> {
  return get<CreditConfigDetail>(`${BASE}/credits/config`);
}

export function saveCreditConfig(patch: Record<string, number>): Promise<{ updated: number; values: Record<string, number> }> {
  return put<{ updated: number; values: Record<string, number> }>(`${BASE}/credits/config`, patch);
}

/** 查询指定用户积分余额 */
export function fetchUserCredit(userId: number): Promise<Record<string, unknown>> {
  return get<Record<string, unknown>>(`${BASE}/credits`, { userId });
}

/** 管理员充值 */
export function topupUserCredit(payload: { userId: number; amount: number; note?: string }): Promise<Record<string, unknown>> {
  return post<Record<string, unknown>>(`${BASE}/credits/topup`, payload);
}

/** 后端已接入的全部通知渠道 */
export function fetchNoticeChannels(): Promise<{ channels: NoticeChannel[] }> {
  return get<{ channels: NoticeChannel[] }>(`${BASE}/notice-channels`);
}

/** 问题反馈 / 异常 / 崩溃上报（只读，管理后台查看本机模型服务主动上报的反馈） */
export function fetchRetrosynFeedback(
  params: { kind?: string; deviceCode?: string; keyword?: string; limit?: number; offset?: number } = {}
): Promise<RetrosynFeedbackList> {
  const query: Record<string, string | number> = {};
  if (params.kind) query.kind = params.kind;
  if (params.deviceCode) query.device_code = params.deviceCode;
  if (params.keyword) query.keyword = params.keyword;
  if (params.limit != null) query.limit = params.limit;
  if (params.offset != null) query.offset = params.offset;
  return get<RetrosynFeedbackList>(`${BASE}/feedback`, query);
}

/** 公告列表 */
export function fetchAnnouncements(): Promise<{ items: Announcement[]; channels: NoticeChannel[] }> {
  return get<{ items: Announcement[]; channels: NoticeChannel[] }>(`${BASE}/announcements`);
}

/** 发布公告并按所选模式投递 */
export function publishAnnouncement(payload: AnnouncementInput): Promise<{ item: Announcement }> {
  return post<{ item: Announcement }>(`${BASE}/announcements`, payload);
}

/** 撤回公告 */
export function revokeAnnouncement(id: number): Promise<{ item: Announcement }> {
  return post<{ item: Announcement }>(`${BASE}/announcements/${id}/revoke`, {});
}

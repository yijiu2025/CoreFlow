/**
 * RetroSyn 管理看板接口
 *
 * 路径 `/api/admin/v1/retrosyn/*`，凭 sid_admin 会话调用，
 * 后端按独立权限码 `retrosyn:admin:read` 授权（不换签、不嵌 iframe）。
 *
 * @author yijiu2025
 * @since 2026-12-26
 */
import { get } from '@/api/http';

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

/** 当前账号是否具备 RetroSyn 看板只读权限（按 retrosyn 命名空间判定） */
export function fetchRetrosynAccess(): Promise<{ allowed: boolean }> {
  return get<{ allowed: boolean }>(`${BASE}/access`);
}

/** 只读聚合概览 */
export function fetchRetrosynOverview(): Promise<RetrosynOverview> {
  return get<RetrosynOverview>(`${BASE}/overview`);
}

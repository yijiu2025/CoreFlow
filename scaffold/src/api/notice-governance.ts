/**
 * 通知治理配置接口：人群包与频率上限
 *
 * 人群包只存筛选条件，解析时按当前用户状态重新取名单（离职的人不会再被命中）。
 * 频率规则是可选的：没配或 maxPerDay=0 都表示不限。
 *
 * @author yijiu2025
 * @since 2026-11-23
 */
import { get, post, put, del } from './http';

/** 人群包筛选条件（与发送页的接收人筛选同形） */
export interface AudienceFilter {
  keyword?: string;
  deptId?: number | null;
  roleId?: number | null;
  userIds?: number[];
  allUsers?: boolean;
}

export interface NoticeAudience {
  id: number;
  name: string;
  description: string;
  filter: AudienceFilter;
  createdByUid: string | null;
  createdByName: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface NoticeRateRule {
  id: number;
  eventCode: string;
  maxPerDay: number;
  enabled: boolean;
}

export function listNoticeAudiences(): Promise<{ rows: NoticeAudience[] }> {
  return get('/api/notice/v1/audiences');
}

export function saveNoticeAudience(body: {
  id?: number;
  name: string;
  description?: string;
  filter: AudienceFilter;
}): Promise<NoticeAudience> {
  return body.id
    ? put(`/api/notice/v1/audiences/${body.id}`, body)
    : post('/api/notice/v1/audiences', body);
}

export function removeNoticeAudience(id: number): Promise<null> {
  return del(`/api/notice/v1/audiences/${id}`);
}

/** 按当前用户状态解析人群包，得到本次实际收件人（纯读，GET） */
export function resolveNoticeAudience(id: number): Promise<{ userIds: number[]; total: number }> {
  return get(`/api/notice/v1/audiences/${id}/resolve`);
}

export function listNoticeRateRules(): Promise<{ rows: NoticeRateRule[] }> {
  return get('/api/notice/v1/rate-rules');
}

export function saveNoticeRateRule(body: {
  eventCode: string;
  maxPerDay: number;
  enabled?: boolean;
}): Promise<NoticeRateRule> {
  return post('/api/notice/v1/rate-rules', body);
}

export function removeNoticeRateRule(eventCode: string): Promise<null> {
  return del(`/api/notice/v1/rate-rules/${encodeURIComponent(eventCode)}`);
}

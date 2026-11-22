/**
 * 通知中心接口封装
 *
 * 路径前缀 `/notice/v1`（`src/api/notice/system.json` 的 prefix + 各组 prefix）。
 * 渠道 / 事件清单**不在前端硬编码**：后端 `app/notice/constants.js` 是唯一来源，
 * 前端通过 `/channels`、`/events` 取回同一份数据，新增渠道时页面自动跟上。
 *
 * @author yijiu2025
 * @since 2026-11-22
 */
import { del, get, post, put } from './http';

const BASE = '/notice/v1';

/** 渠道配置字段（驱动管理页动态表单） */
export interface NoticeChannelField {
  key: string;
  label: string;
  type: 'text' | 'password' | 'number' | 'boolean' | 'select';
  /** 凭据字段：读取时是掩码，原样回传表示不修改 */
  secret?: boolean;
  required?: boolean;
  placeholder?: string;
  hint?: string;
  options?: Array<{ label: string; value: string }>;
}

/** 渠道能力声明 */
export interface NoticeChannel {
  id: string;
  label: string;
  /** 只有 true 会真正发送；false 表示配置可存、投递记「通道未接入」 */
  implemented: boolean;
  description: string;
  fields: NoticeChannelField[];
}

/** 渠道配置值（数字/布尔由后端按字段声明还原） */
export type NoticeChannelConfig = Record<string, string | number | boolean | null>;

/** 事件默认订阅：channelId → 是否开启 */
export type NoticeEventSubscriptions = Record<string, boolean>;

/** 事件（含全局默认渠道） */
export interface NoticeEvent {
  code: string;
  label: string;
  description: string;
  /** 事件分类（用户个人类 / 系统类 / 管理员公告） */
  category: string;
  /** 送达等级：normal（角标）/ critical（必达）/ popup（强制弹窗） */
  tier: NoticeTier;
  defaultChannels: string[];
  subscriptions: NoticeEventSubscriptions;
  /** 该事件是否允许强制弹窗（白名单见后端 FORCE_POPUP_EVENT_CODES） */
  forcePopup?: boolean;
}

/** 送达等级（与后端 NOTICE_TIERS 对齐） */
export type NoticeTier = 'normal' | 'critical' | 'popup';

/** 等级的展示文案（订阅矩阵与偏好页共用） */
export const NOTICE_TIER_LABELS: Record<NoticeTier, string> = {
  normal: '普通提醒',
  critical: '必达',
  popup: '强制弹窗'
};

/** 事件目录（页面渲染矩阵用） */
export interface NoticeEventCatalog {
  channels: Array<{ id: string; label: string; implemented: boolean }>;
  events: NoticeEvent[];
}

/** 通知模板 */
export interface NoticeTemplate {
  id: number;
  code: string;
  name: string;
  channel: string;
  subject: string | null;
  body: string;
  variables: string[];
  enabled: boolean;
  createdAt?: string;
  updatedAt?: string;
}

/** 模板写入字段 */
export interface NoticeTemplateInput {
  code?: string;
  name?: string;
  channel?: string;
  subject?: string | null;
  body?: string;
  variables?: string[];
  enabled?: boolean;
}

/** 个人偏好的一格 */
export interface NoticePreferenceRow {
  eventCode: string;
  channel: string;
  enabled: boolean;
  quietFrom: string | null;
  quietTo: string | null;
  /** false = 尚未保存过，enabled 是「全局/默认」算出来的有效值 */
  configured: boolean;
}

/** 投递日志 */
export interface NoticeLogRow {
  id: number;
  eventCode: string;
  eventLabel: string;
  channel: string;
  channelLabel: string;
  userId: number | null;
  target: string | null;
  status: 'sent' | 'failed';
  error: string | null;
  createdAt: string;
}

/** 日志查询参数 */
export interface NoticeLogQuery {
  status?: 'sent' | 'failed';
  pageNum?: number;
  pageSize?: number;
}

/** 渠道能力清单 */
export function getNoticeChannels(): Promise<NoticeChannel[]> {
  return get(`${BASE}/channels`);
}

/** 某渠道的配置（凭据字段为掩码） */
export function getNoticeChannelConfig(type: string): Promise<NoticeChannelConfig> {
  return get(`${BASE}/config/${type}`);
}

/** 保存渠道配置（掩码原样回传 = 不修改凭据） */
export function saveNoticeChannelConfig(type: string, body: NoticeChannelConfig): Promise<null> {
  return post(`${BASE}/config/${type}`, body);
}

/** 发送测试邮件 */
export function testNoticeEmail(email: string): Promise<null> {
  return post(`${BASE}/test-email`, { email });
}

/** 模板列表 */
export function listNoticeTemplates(channel?: string): Promise<{ rows: NoticeTemplate[] }> {
  return get(`${BASE}/templates`, channel ? { channel } : undefined);
}

/** 新建模板 */
export function createNoticeTemplate(body: NoticeTemplateInput): Promise<NoticeTemplate> {
  return post(`${BASE}/templates`, body);
}

/** 编辑模板 */
export function updateNoticeTemplate(id: number, body: NoticeTemplateInput): Promise<NoticeTemplate> {
  return put(`${BASE}/templates/${id}`, body);
}

/** 删除模板 */
export function removeNoticeTemplate(id: number): Promise<null> {
  return del(`${BASE}/templates/${id}`);
}

/** 事件清单 + 全局默认渠道 */
export function getNoticeEvents(): Promise<NoticeEventCatalog> {
  return get(`${BASE}/events`);
}

/** 保存某事件的全局默认渠道 */
export function saveNoticeEventSubscriptions(
  code: string,
  subscriptions: NoticeEventSubscriptions
): Promise<NoticeEvent> {
  return put(`${BASE}/events/${encodeURIComponent(code)}`, { subscriptions });
}

/** 个人偏好页所需的事件目录（随偏好一起返回，避免普通用户去打管理接口） */
export interface NoticePreferenceEvent {
  code: string;
  label: string;
  description: string;
  category: string;
  tier: NoticeTier;
  defaultChannels: string[];
}

/** 个人偏好矩阵 + 渲染所需的渠道/事件目录 */
export interface NoticePreferenceCatalog {
  rows: NoticePreferenceRow[];
  channels: Array<{ id: string; label: string; implemented: boolean }>;
  events: NoticePreferenceEvent[];
}

/** 本人偏好矩阵（未设置的格已按全局/默认补齐） */
export function getNoticePreferences(): Promise<NoticePreferenceCatalog> {
  return get(`${BASE}/preferences`);
}

/** 保存本人偏好（免打扰时段对全部行生效） */
export function saveNoticePreferences(body: {
  items: Array<{ eventCode: string; channel: string; enabled: boolean }>;
  quietFrom: string | null;
  quietTo: string | null;
}): Promise<{ count: number }> {
  return put(`${BASE}/preferences`, body);
}

/** 投递日志分页（时间倒序） */
export function listNoticeLogs(
  query: NoticeLogQuery = {}
): Promise<{ rows: NoticeLogRow[]; total: number; pageNum: number; pageSize: number }> {
  return get(`${BASE}/logs`, query as Record<string, unknown>);
}

/* ── 站内消息（自助） ─────────────────────────────────────────
 *
 * 与「投递日志」不是一回事：那条是管理员看的投递结果，这里是**我自己收到什么**。
 * 用户身份由后端从会话取，前端不传 userId。
 */

/** 站内消息行 */
export interface NoticeMessageRow {
  id: number;
  eventCode: string;
  title: string;
  /** 纯文本（后端已在写入前剥离 HTML） */
  body: string;
  readAt: string | null;
  /** 强制弹窗：1 = 打开页面必须点确认才能继续 */
  forcePopup?: boolean;
  popupConfirmedAt?: string | null;
  createdAt: string;
}

/** 待确认的强制弹窗（轮询接口返回的形状） */
export interface NoticePopupMessage {
  id: number;
  eventCode: string;
  title: string;
  body: string;
  createdAt: string;
}

/** 发送结果汇总（投递是副作用，失败明细在发送记录页签查） */
export interface NoticeSendSummary {
  eventCode: string;
  total: number;
  sent: number;
  failed: number;
  skipped: number;
  error?: string;
}

/**
 * 我的站内消息
 *
 * @param query 分页与筛选
 * @returns 分页结果
 */
export function listMyMessages(query: {
  pageNum?: number;
  pageSize?: number;
  unreadOnly?: boolean;
} = {}): Promise<{ rows: NoticeMessageRow[]; total: number; pageNum: number; pageSize: number }> {
  return get(`${BASE}/messages`, {
    pageNum: query.pageNum,
    pageSize: query.pageSize,
    unreadOnly: query.unreadOnly
  });
}

/**
 * 未读条数
 *
 * @returns 未读数
 */
export function myUnreadMessages(): Promise<{ unread: number }> {
  return get(`${BASE}/messages/unread`);
}

/**
 * 标记已读
 *
 * @param body `{ all: true }` 清空未读，或 `{ ids: [...] }`
 * @returns 实际更新条数
 */
export function markMyMessagesRead(body: { ids?: number[]; all?: boolean }): Promise<{ updated: number }> {
  return post(`${BASE}/messages/read`, body);
}

/* ── 手动发送与强制弹窗 ─────────────────────────────────────── */

/**
 * 手动发送通知（通知中心「发送」页签）
 *
 * @param body `{ eventCode, userIds, payload, forcePopup? }`；forcePopup 仅白名单事件
 *        可置 true（system.alert / admin.announcement），白名单外后端会明确报错
 */
export function sendNotice(body: {
  eventCode: string;
  /** 指定用户模式下的接收人（≤200 人）；allUsers=true 时忽略 */
  userIds: number[];
  payload: Record<string, unknown>;
  forcePopup?: boolean;
  /** 全员发送：投递给全部状态正常的用户，不受 200 上限约束 */
  allUsers?: boolean;
  /**
   * 指定模板：只投递该模板的渠道并用它渲染；不传 = 自动按事件码 + 渠道匹配。
   * 手选时模板编码无需等于事件码（编码约定只服务于自动匹配）。
   */
  templateId?: number | null;
}): Promise<NoticeSendSummary> {
  return post(`${BASE}/send`, body as Record<string, unknown>);
}

/** 候选接收人（状态正常的用户，发送页选择器数据源） */
export interface NoticeRecipient {
  id: number;
  username: string;
  email: string;
}

/** 候选接收人分页 */
export function listNoticeSendRecipients(query: {
  keyword?: string;
  pageNum?: number;
  pageSize?: number;
} = {}): Promise<{ rows: NoticeRecipient[]; total: number }> {
  return get(`${BASE}/send/recipients`, {
    keyword: query.keyword,
    pageNum: query.pageNum,
    pageSize: query.pageSize
  });
}

/**
 * 我还没确认过的强制弹窗（最新 3 条）
 *
 * 轮询时机跟着未读数走：壳挂载、每 60s、标签页从后台切回前台。
 */
export function listPopupMessages(): Promise<{ rows: NoticePopupMessage[] }> {
  return get(`${BASE}/messages/popup`);
}

/**
 * 确认强制弹窗（点「我知道了」）
 *
 * @param ids 消息 id 列表；只允许确认自己的 force_popup 消息
 */
export function confirmPopupMessages(ids: number[]): Promise<{ updated: number }> {
  return post(`${BASE}/messages/popup-confirm`, { ids });
}

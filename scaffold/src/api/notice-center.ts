/**
 * 通知中心接口封装
 *
 * 路径前缀 `/api/notice/v1`（`src/api/notice/system.json` 的 prefix + 各组 prefix）。
 * 渠道 / 事件清单**不在前端硬编码**：后端 `app/notice/constants.js` 是唯一来源，
 * 前端通过 `/channels`、`/events` 取回同一份数据，新增渠道时页面自动跟上。
 *
 * @author yijiu2025
 * @since 2026-11-22
 */
import { del, get, post, put } from './http';

const BASE = '/api/notice/v1';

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

/** 事件默认订阅：channelId → 是否开启（兼容老偏好页） */
export type NoticeEventSubscriptions = Record<string, boolean>;

/** 事件路由行：某事件 × 一组渠道 × 一组语言 用哪封模板；后端统一返回数组形态 */
export interface NoticeEventRoute {
  id?: number | null;
  eventCode: string;
  channel: string[];
  templateId: number | null;
  language: string[];
  /** 这条路由自己的说明；为空时前端回退显示事件说明 */
  description?: string | null;
  enabled: boolean;
  autoExecute: boolean;
  priority: number;
  conditions: string | null;
}

/** 事件（含全局默认渠道与路由表） */
export interface NoticeEvent {
  code: string;
  label: string;
  description: string;
  /** 事件分类（用户个人类 / 系统类 / 管理员公告） */
  category: string;
  /** 触发方式：auto = 业务自动触发；manual = 管理员手动发送（发送页只列这类） */
  trigger: 'auto' | 'manual';
  /** 送达等级：normal（角标）/ critical（必达）/ popup（强制弹窗） */
  tier: NoticeTier;
  defaultChannels: string[];
  subscriptions: NoticeEventSubscriptions;
  /** 该事件的路由表（渠道 / 模板 / 语言 / 自动执行 / 优先级） */
  routes?: NoticeEventRoute[];
  /** 该事件是否允许强制弹窗（白名单见后端 FORCE_POPUP_EVENT_CODES） */
  forcePopup?: boolean;
  /** false = 系统统一发送，用户不能改偏好（个人类事件都是 false） */
  userConfigurable?: boolean;
  /** 是否允许个人渠道绑定替换默认投递 */
  personalChannelsAllowed?: boolean;
  /** 事件变量契约（模板编辑台据此展示可用变量） */
  variables?: NoticeVariableDef[];
  /** 事件级开关：false = 已从清单移除（软删除） */
  enabled?: boolean;
  sortOrder?: number;
  /** 内置事件码绑着业务钩子，管理页锁码 */
  builtin?: boolean;
}

/** 送达等级（与后端 NOTICE_TIERS 对齐） */
export type NoticeTier = 'normal' | 'critical' | 'popup';

/** 等级的展示文案（订阅矩阵与偏好页共用） */
export const NOTICE_TIER_LABELS: Record<NoticeTier, string> = {
  normal: '普通提醒',
  critical: '必达',
  popup: '强制弹窗'
};

/** 事件目录（页面渲染矩阵与路由表格用） */
export interface NoticeEventCatalog {
  channels: Array<{ id: string; label: string; implemented: boolean }>;
  events: NoticeEvent[];
  /** 当前生效的分类（管理员新增分类后自动出现） */
  categories?: string[];
  /** 可选模板（已发布且启用），用于路由选择和内容预览 */
  templates?: Array<{ id: number; name: string; language: string; format: NoticeTemplateFormat; subject: string | null; body: string; variables: NoticeVariableDef[] }>;
}

/** 事件定义（管理页可增删改；内置事件也有行，builtin=true） */
export interface NoticeEventDef {
  code: string;
  label: string;
  description: string;
  trigger: 'auto' | 'manual';
  category: string;
  tier: NoticeTier;
  defaultChannels: string[];
  userConfigurable: boolean;
  personalChannelsAllowed: boolean;
  variables: NoticeVariableDef[];
  enabled: boolean;
  sortOrder: number;
  builtin: boolean;
}

/** 新建/编辑事件定义的请求体；编辑时把新 code 放进 body 即可改码（内置事件前端二次确认后也可改，改码级联路由与个人偏好，不动历史投递日志） */
export type NoticeEventDefInput = Omit<NoticeEventDef, 'builtin'>;

/** 模板变量定义（编辑页动态变量表；variables 仍是展开后的变量名清单） */
export interface NoticeVariableDef {
  key: string;
  label: string;
  description: string;
  defaultValue: string;
  required: boolean;
  example: string;
}

/** 可用变量表中的一项：全局自动补齐 / 事件参数手填 */
export interface NoticeVariableCatalogItem {
  key: string;
  label: string;
  description: string;
  example: string;
  defaultValue?: string;
  required?: boolean;
  source: 'user' | 'event';
  autoFilled: boolean;
}

/** 可用变量表：模板编辑器与发送页共用的字典（后端 constants 单一来源） */
export interface NoticeVariableCatalog {
  global: NoticeVariableCatalogItem[];
  sources: Array<{ id: string; label: string }>;
  events: Array<{ code: string; label: string; variables: NoticeVariableCatalogItem[] }>;
  note: string;
}

/** 正文格式（markdown 在站内以纯文本回退展示，不注入 HTML） */
export type NoticeTemplateFormat = 'text' | 'markdown' | 'html';

/** 通知模板（纯内容：不绑定事件码、不绑定渠道；映射见 NoticeEventRoute） */
export interface NoticeTemplate {
  id: number;
  name: string;
  subject: string | null;
  body: string;
  format: NoticeTemplateFormat;
  variables: string[];
  variableDefs: NoticeVariableDef[];
  enabled: boolean;
  /** 审批状态：只有 published 可被路由引用 */
  status?: NoticeTemplateStatus;
  language?: string;
  version?: number;
  publishedAt?: string | null;
  submittedAt?: string | null;
  reviewedByUid?: string | null;
  reviewedByName?: string;
  reviewNote?: string | null;
  /** 最后编辑人：取最新版本快照的创建人，主展示邮箱、uid 只作审计 */
  editorUid?: string | null;
  editorName?: string;
  editorEmail?: string;
  createdAt?: string;
  updatedAt?: string;
}

/** 模板审批状态 */
export type NoticeTemplateStatus = 'draft' | 'pending' | 'published' | 'rejected';

/** 模板版本快照（纯内容） */
export interface NoticeTemplateVersion {
  id: number;
  templateId: number;
  version: number;
  name: string;
  language: string;
  subject: string | null;
  body: string;
  format: NoticeTemplateFormat;
  variableDefs: NoticeVariableDef[];
  status: NoticeTemplateStatus;
  createdByUid: string | null;
  createdByName: string;
  createdAt: string;
}

/** 模板写入字段（纯内容） */
export interface NoticeTemplateInput {
  name?: string;
  subject?: string | null;
  body?: string;
  format?: NoticeTemplateFormat;
  variables?: string[];
  variableDefs?: NoticeVariableDef[];
  enabled?: boolean;
  language?: string;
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
  userUid: string | null;
  username: string | null;
  target: string | null;
  status: 'sent' | 'failed';
  error: string | null;
  /** 批次号；历史记录（迁移前）可能为 null */
  batchId?: number | null;
  /** 发送人：取所属批次的创建人，主展示邮箱、uid 只作审计 */
  senderUid?: string | null;
  senderName?: string;
  senderEmail?: string;
  /** 发送来源：manual=手动 / auto=自动事件 / module=业务模块（预留，暂无写入方） */
  source: 'manual' | 'auto' | 'module';
  createdAt: string;
}

/** 日志查询参数 */
export interface NoticeLogQuery {
  status?: 'sent' | 'failed';
  /** 按发送来源筛选：不传=全部来源（默认，与统计卡同口径）/ 手动 / 自动；module 目前没有生产端 */
  source?: 'manual' | 'auto' | 'module';
  /** 按渠道 / 事件精确筛选（列筛选） */
  channel?: string;
  eventCode?: string;
  /** 只看某个发送批次的投递明细（从批次行下钻） */
  batchId?: number;
  /** 与统计卡共用的时间窗（ISO 字符串），明细与统计保持同一口径 */
  dateFrom?: string;
  dateTo?: string;
  /** 服务端排序：白名单列 + 方向，翻页后仍然有序 */
  sortBy?: 'createdAt' | 'eventCode' | 'channel' | 'status';
  sortOrder?: 'asc' | 'desc';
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

/** 模板列表（纯内容，无渠道过滤；keyword 模糊匹配名称/主题/正文） */
export function listNoticeTemplates(query?: {
  language?: string;
  status?: NoticeTemplateStatus;
  keyword?: string;
}): Promise<{ rows: NoticeTemplate[] }> {
  return get(`${BASE}/templates`, query);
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

/** 模板版本历史 */
export function listNoticeTemplateVersions(id: number): Promise<{ rows: NoticeTemplateVersion[] }> {
  return get(`${BASE}/templates/${id}/versions`);
}

/** 模板审批动作：提交 / 发布 / 驳回 */
export function reviewNoticeTemplate(
  id: number,
  action: 'submit' | 'publish' | 'reject',
  note = ''
): Promise<NoticeTemplate> {
  const path = action === 'submit' ? `${BASE}/templates/${id}/submit` : `${BASE}/templates/${id}/${action}`;
  return post(path, { note });
}

/** 回滚到历史版本（回滚后重新进入待审批） */
export function rollbackNoticeTemplate(id: number, version: number): Promise<NoticeTemplate> {
  return post(`${BASE}/templates/${id}/rollback/${version}`, {});
}

/** 事件清单 + 全局默认渠道 */
export function getNoticeEvents(): Promise<NoticeEventCatalog> {
  return get(`${BASE}/events`);
}

/** 可用变量表（模板编辑器「可用变量」与发送页变量说明共用） */
export function getNoticeVariables(): Promise<NoticeVariableCatalog> {
  return get(`${BASE}/variables`);
}

/** 保存某事件的路由表（全量替换；旧 subscriptions 映射仍兼容） */
export function saveNoticeEventSubscriptions(
  code: string,
  payload: { routes: NoticeEventRoute[] } | NoticeEventSubscriptions
): Promise<NoticeEvent> {
  // 兼容旧调用：传的是 { routes: [...] } 走新路径，否则当作 boolean 映射
  const hasRoutes = payload != null && !Array.isArray(payload) && 'routes' in payload;
  const body = hasRoutes
    ? { routes: (payload as { routes: NoticeEventRoute[] }).routes }
    : { subscriptions: payload as NoticeEventSubscriptions };
  return put(`${BASE}/events/${encodeURIComponent(code)}`, body);
}

/** 事件定义清单（管理页"事件类型"用，含已删除可恢复项） */
export function listNoticeEventDefs(): Promise<{
  definitions: NoticeEventDef[];
  categories: string[];
  channels: Array<{ id: string; label: string; implemented: boolean }>;
}> {
  return get(`${BASE}/event-defs`);
}

/** 新建事件类型（trigger=manual 即为可手动下发的"发送码"） */
export function createNoticeEventDef(body: NoticeEventDefInput): Promise<NoticeEventDef> {
  return post(`${BASE}/event-defs`, body);
}

/** 编辑事件类型（code 放进 body 即可改名；内置事件改码由前端二次确认） */
export function updateNoticeEventDef(code: string, body: NoticeEventDefInput): Promise<NoticeEventDef> {
  return put(`${BASE}/event-defs/${encodeURIComponent(code)}`, body);
}

/** 删除事件类型（软删：从清单移除，内置事件仍保留业务触发能力） */
export function removeNoticeEventDef(code: string): Promise<null> {
  return del(`${BASE}/event-defs/${encodeURIComponent(code)}`);
}

/** 恢复被删除的事件类型 */
export function restoreNoticeEventDef(code: string): Promise<null> {
  return post(`${BASE}/event-defs/${encodeURIComponent(code)}/restore`, {});
}

/** 事件模板变量（偏好页只用于说明文案，不向用户暴露 key） */
export interface NoticeEventVariable {
  key: string;
  label: string;
  description: string;
  example: string;
}

/** 个人偏好页所需的事件目录（随偏好一起返回，避免普通用户去打管理接口） */
export interface NoticePreferenceEvent {
  code: string;
  label: string;
  description: string;
  category: string;
  tier: NoticeTier;
  defaultChannels: string[];
  /** false = 系统锁定事件，不进个人偏好矩阵（另见 lockedEvents） */
  userConfigurable: boolean;
  /** 是否允许把事件投到用户自己绑定的飞书/Webhook */
  personalChannelsAllowed: boolean;
  variables: NoticeEventVariable[];
}

/** 系统统一发送、个人不可修改的事件（只读展示） */
export interface NoticeLockedEvent {
  code: string;
  label: string;
  description: string;
  /** 投递渠道的中文名，如「邮件」 */
  channelLabels: string[];
  reason: string;
}

/** 个人偏好矩阵 + 渲染所需的渠道/事件目录 */
export interface NoticePreferenceCatalog {
  rows: NoticePreferenceRow[];
  channels: Array<{ id: string; label: string; implemented: boolean }>;
  events: NoticePreferenceEvent[];
  lockedEvents: NoticeLockedEvent[];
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

/* ── 个人渠道绑定（飞书群机器人 / 通用 Webhook） ───────────
 *
 * 只有 `feishu` 与 `webhook` 支持用户自己绑定；企业微信/钉钉/短信在管理页配置。
 * 地址只回显 `targetMasked`（掩码），页面不得把明文写回模板。
 */

/** 用户可自行绑定的渠道 */
export type PersonalBindingChannel = 'feishu' | 'webhook';

/** 一条个人渠道绑定（targetMasked 是掩码，不是原地址） */
export interface UserChannelRow {
  id: number;
  channel: string;
  label: string;
  enabled: boolean;
  targetMasked: string;
  configured: true;
}

/** 我的个人渠道绑定清单 */
export function getUserChannels(): Promise<{ rows: UserChannelRow[] }> {
  return get(`${BASE}/user-channels`);
}

/** 绑定/更新个人渠道（target 为明文地址，仅在提交时出现） */
export function saveUserChannel(body: {
  channel: PersonalBindingChannel;
  label: string;
  target: string;
}): Promise<UserChannelRow> {
  return post(`${BASE}/user-channels`, body);
}

/** 解绑个人渠道 */
export function deleteUserChannel(channel: PersonalBindingChannel): Promise<null> {
  return del(`${BASE}/user-channels/${encodeURIComponent(channel)}`);
}

/** 发送一条测试通知到已绑定的个人渠道 */
export function testUserChannel(channel: PersonalBindingChannel): Promise<null> {
  return post(`${BASE}/user-channels/${encodeURIComponent(channel)}/test`);
}

/**
 * 暂停/启用个人渠道绑定
 *
 * ⚠️ 契约里未列出单独的开关端点；此处按 REST 约定走 `PUT /user-channels/:channel`。
 * 后端若尚未实现，调用会失败并由页面用 toast 如实提示、开关回退，不会假装设置成功。
 */
export function setUserChannelEnabled(
  channel: PersonalBindingChannel,
  enabled: boolean
): Promise<UserChannelRow> {
  return put(`${BASE}/user-channels/${encodeURIComponent(channel)}`, { enabled });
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
  /** 事件中文名（后端 join 事件目录返回，前端只做兜底显示） */
  eventLabel?: string;
  /** 消息分类（与 catalog.categories 对齐） */
  category?: string;
  title: string;
  /** 纯文本（后端已在写入前剥离 HTML） */
  body: string;
  /** 随消息下发的图片 URL（站内相对路径） */
  images?: string[];
  readAt: string | null;
  /** 强制弹窗：1 = 打开页面必须点确认才能继续 */
  forcePopup?: boolean;
  popupConfirmedAt?: string | null;
  /** 稍后提醒到期时间（未到期时该消息不进入强弹队列） */
  popupSnoozedUntil?: string | null;
  /** 同事件同批次共用一个 id，消息中心按会话聚合 */
  conversationId?: string;
  /** 收藏（稍后处理）时间；null = 未收藏 */
  savedAt?: string | null;
  /** 富文本卡片按钮：label 必填，action 与 url 至少有一个 */
  cardActions?: NoticeCardAction[];
  createdAt: string;
}

/** 站内消息卡片按钮 */
export interface NoticeCardAction {
  label: string;
  /** 内置动作：read=标已读、confirm=确认强弹、snooze=稍后提醒；其他值仅作业务标识 */
  action?: string;
  /**
   * http(s) 绝对地址，或本站单 / 开头的相对路径。
   * 后端已在入库前过滤 javascript: / // 协议相对等危险地址；
   * 站内相对路径用 <a href> 同源导航，浏览器自动带 cookie 登录态。
   */
  url?: string;
}

/** 会话聚合行（同 conversationId 的多条消息只占一行） */
export interface NoticeConversationRow {
  conversationId: string;
  eventCode: string;
  eventLabel: string;
  title: string;
  latestAt: string;
  total: number;
  unread: number;
  ids: number[];
  images: string[];
  savedAt: string | null;
}

/** 消息筛选目录：分类清单 + 事件中文名映射 */
export interface NoticeMessageCatalog {
  categories: string[];
  events: Array<{ code: string; label: string; category: string }>;
}

/** 待确认的强制弹窗（轮询接口返回的形状） */
export interface NoticePopupMessage {
  id: number;
  eventCode: string;
  title: string;
  body: string;
  images?: string[];
  /** 站内消息卡片按钮；强弹通知同样会渲染，站内相对路径导航自动带同源 cookie */
  cardActions?: NoticeCardAction[];
  createdAt: string;
}

/** 发送结果汇总（投递是副作用，失败明细在发送记录页签查） */
export interface NoticeSendSummary {
  eventCode: string;
  total: number;
  sent: number;
  failed: number;
  skipped: number;
  /** 同一批发送共享的批次号，便于回查这一批的逐人投递明细 */
  batchId?: number;
  error?: string;
}

/** 我的站内消息查询参数 */
export interface NoticeMessageQuery {
  pageNum?: number;
  pageSize?: number;
  category?: string;
  eventCode?: string;
  /** 标题 / 正文关键词，后端模糊匹配 */
  keyword?: string;
  unreadOnly?: boolean;
  /** 只看收藏（稍后处理）的消息 */
  savedOnly?: boolean;
  /** 创建时间下界 / 上界（ISO 日期或时间串） */
  dateFrom?: string;
  dateTo?: string;
  /** 只看某个会话（从会话视图点进来时带） */
  conversationId?: string;
}

/**
 * 我的站内消息
 *
 * @param query 分页与筛选
 * @returns 分页结果
 */
export function listMyMessages(
  query: NoticeMessageQuery = {}
): Promise<{ rows: NoticeMessageRow[]; total: number; pageNum: number; pageSize: number }> {
  return get(`${BASE}/messages`, {
    pageNum: query.pageNum,
    pageSize: query.pageSize,
    category: query.category,
    eventCode: query.eventCode,
    keyword: query.keyword,
    unreadOnly: query.unreadOnly,
    savedOnly: query.savedOnly,
    dateFrom: query.dateFrom,
    dateTo: query.dateTo,
    conversationId: query.conversationId
  });
}

/**
 * 会话视图：同批次消息聚成一行，点开再按 ids 取明细
 */
export function listMyConversations(
  query: { pageNum?: number; pageSize?: number; unreadOnly?: boolean; keyword?: string; savedOnly?: boolean } = {}
): Promise<{
  rows: NoticeConversationRow[];
  total: number;
  pageNum: number;
  pageSize: number;
}> {
  return get(`${BASE}/messages/conversations`, {
    pageNum: query.pageNum,
    pageSize: query.pageSize,
    unreadOnly: query.unreadOnly,
    keyword: query.keyword,
    savedOnly: query.savedOnly
  });
}

/**
 * 收藏 / 取消收藏（"稍后处理"）
 */
export function saveMyMessages(ids: number[], saved = true): Promise<{ updated: number }> {
  return post(`${BASE}/messages/save`, { ids, saved });
}

/**
 * 我的消息筛选目录（只要求登录）
 *
 * 分类 tab 与事件下拉都从这里取，不在前端硬编码。
 */
export function getMyMessageCatalog(): Promise<NoticeMessageCatalog> {
  return get(`${BASE}/messages/catalog`);
}

/**
 * 软删自己的消息（只影响当前账号，别人不受影响）
 *
 * @param ids 消息 id 列表
 * @returns 实际更新条数
 */
export function deleteMyMessages(ids: number[]): Promise<{ updated: number }> {
  return post(`${BASE}/messages/delete`, { ids });
}

/**
 * 强制弹窗「稍后提醒」
 *
 * 把这条强弹推迟到 until 之后，到期前不会再进入强弹队列。
 *
 * @param body 消息 id 与推迟分钟数
 * @returns 更新条数与到期时间
 */
export function snoozePopupMessage(body: {
  id: number;
  minutes: number;
}): Promise<{ updated: number; until: string }> {
  return post(`${BASE}/messages/popup-snooze`, body);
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
  /**
   * 显式指定发送渠道：只往这些渠道投，绕过订阅/用户开关；不传 = 保持自动回落。
   * 与手选模板渠道冲突、或强弹未含站内时，后端明确报错。
   */
  channels?: string[];
  /** 图片 URL（来自 uploadNoticeImage）；站内以附件展示，邮件正文内嵌 */
  images?: string[];
  /** 站内消息卡片按钮；最多 8 个，链接只允许 http(s) */
  cardActions?: NoticeCardAction[];
  /** 模板语言：命中该语言的模板才渲染，未命中回落 zh-CN */
  language?: string;
  /** 通知有效期（分钟）：正数=到期后用户拉不到该通知；不传=永不过期 */
  ttlMinutes?: number | null;
  /** 发送来源：manual=手动 / auto=自动事件 / module=业务模块（默认 manual） */
  source?: 'manual' | 'auto' | 'module';
}): Promise<NoticeSendSummary> {
  return post(`${BASE}/send`, body as Record<string, unknown>);
}

/** 上传通知图片，返回可直接用于 images 参数的站内 URL */
export function uploadNoticeImage(file: File): Promise<{ url: string; size: number }> {
  const form = new FormData();
  form.append('file', file);
  return post<{ url: string; size: number }>(`${BASE}/images`, form);
}

/** 候选接收人（状态正常的用户，发送页选择器数据源） */
export interface NoticeRecipient {
  id: number;
  username: string;
  email: string;
}

/** 候选接收人分页（可按部门 / 角色收窄） */
export function listNoticeSendRecipients(query: {
  keyword?: string;
  deptId?: number;
  roleId?: number;
  pageNum?: number;
  pageSize?: number;
} = {}): Promise<{ rows: NoticeRecipient[]; total: number }> {
  return get(`${BASE}/send/recipients`, {
    keyword: query.keyword,
    deptId: query.deptId,
    roleId: query.roleId,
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

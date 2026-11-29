/**
 * 通知中心共享状态与核心 API
 *
 * NoticeConfig.vue 有 5 个 tab（渠道配置 / 通知管理 / 事件与治理 / 审批中心 / 发送记录），
 * 共享的数据与方法都收敛在这里，避免每个子组件都重复写 loadChannels / loadEvents 等。
 *
 * 注意：这里只放「跨 tab 共享的纯数据 + 纯方法」，UI 状态（对话框开关、筛选表单、
 * 步骤条进度等）留在各自父组件里。
 *
 * @author yijiu2025
 * @since 2026-11-24
 */
import { computed, reactive, ref } from 'vue';
import { useToastStore } from '@/stores/toast';
import {
  approveNoticeBatch,
  getNoticeStats,
  listBatchReceipts,
  listNoticeBatches,
  listNoticeApprovals,
  listNoticeSchedules,
  recallNoticeBatch,
  retryNoticeBatch
} from '@/api/notice-batches';
import type {
  NoticeApprovalStatus,
  NoticeBatchApprovalRow,
  NoticeBatchRow,
  NoticeBatchStatus,
  NoticeReceiptRow,
  NoticeSchedule,
  NoticeScheduleQuery,
  NoticeStats,
  NoticeTemplateApprovalRow
} from '@/api/notice-batches';
import {
  createNoticeTemplate,
  getNoticeChannelConfig,
  getNoticeChannels,
  getNoticeEvents,
  getNoticeVariables,
  createNoticeEventDef,
  listNoticeEventDefs,
  removeNoticeEventDef,
  restoreNoticeEventDef,
  updateNoticeEventDef,
  listNoticeLogs,
  listNoticeSendRecipients,
  sendNotice,
  listNoticeTemplates,
  removeNoticeTemplate,
  saveNoticeChannelConfig,
  saveNoticeEventSubscriptions,
  testNoticeEmail,
  updateNoticeTemplate,
  uploadNoticeImage,
  NOTICE_TIER_LABELS,
  reviewNoticeTemplate
} from '@/api/notice-center';
import type {
  NoticeChannel,
  NoticeEvent,
  NoticeEventDef,
  NoticeEventDefInput,
  NoticeEventRoute,
  NoticeLogRow,
  NoticeLogQuery,
  NoticeRecipient,
  NoticeTier,
  NoticeTemplate,
  NoticeTemplateFormat,
  NoticeVariableCatalog
} from '@/api/notice-center';
import {
  listNoticeAudiences,
  listNoticeRateRules,
  removeNoticeAudience,
  removeNoticeRateRule,
  resolveNoticeAudience,
  saveNoticeAudience,
  saveNoticeRateRule
} from '@/api/notice-governance';
import type { AudienceFilter, NoticeAudience, NoticeRateRule } from '@/api/notice-governance';

const toast = useToastStore();

/* ── 分页常量 ── */
export const LOG_PAGE_SIZE = 20;
export const BATCH_PAGE_SIZE = 10;
export const APPROVAL_PAGE_SIZE = 10;

export const TEMPLATE_STATUS_META: Record<string, { label: string; tag: string }> = {
  draft: { label: '草稿', tag: 'tag--off' },
  pending: { label: '待审批', tag: 'tag--info' },
  published: { label: '已发布', tag: 'tag--ok' },
  rejected: { label: '已驳回', tag: 'tag--off' }
};

export const APPROVAL_STATUS_META: Record<NoticeApprovalStatus, { label: string; tag: string }> = {
  pending: { label: '待审批', tag: 'tag--info' },
  approved: { label: '已通过', tag: 'tag--ok' },
  rejected: { label: '已驳回', tag: 'tag--off' }
};

export const BATCH_STATUS_META: Record<string, { label: string; tag: string }> = {
  draft: { label: '草稿', tag: 'tag--off' },
  pending: { label: '待审核', tag: 'tag--info' },
  approved: { label: '已通过', tag: 'tag--ok' },
  rejected: { label: '已驳回', tag: 'tag--off' },
  scheduled: { label: '已定时', tag: 'tag--info' },
  sending: { label: '发送中', tag: 'tag--info' },
  success: { label: '已完成', tag: 'tag--ok' },
  partial: { label: '部分失败', tag: 'tag--warn' },
  failed: { label: '全部失败', tag: 'tag--danger' }
};

/** 渠道配置表单的扁平 KV（后端 /config/:type 直接返回 Record，不含类型信息） */
export type ChannelConfigForm = Record<string, string | number | boolean | null>;

/* ── 模块级单例状态（所有组件共享同一份响应式对象） ── */

/* 渠道 */
const channels = ref<NoticeChannel[]>([]);
let channelsLoaded = false;
const activeChannel = ref('email');
const configLoading = ref(false);
const savingConfig = ref(false);
const configForm = reactive<ChannelConfigForm>({});
const activeChannelMeta = computed(() => channels.value.find(c => c.id === activeChannel.value) || null);

/* 模板 */
const templates = ref<NoticeTemplate[]>([]);

/* 事件 + 路由 */
const events = ref<NoticeEvent[]>([]);
const eventCategories = ref<string[]>([]);
const eventCatalogChannels = ref<Array<{ id: string; label: string; implemented: boolean }>>([]);
const routeTemplates = ref<Array<{ id: number; name: string; language: string; format: NoticeTemplateFormat }>>([]);
const eventChannels = computed(() => channels.value.filter(c => c.implemented));
const variableCatalog = ref<NoticeVariableCatalog | null>(null);
const expandedGroups = ref<Set<string>>(new Set());
const dirtyEvents = ref<Set<string>>(new Set());
const savingEvents = ref(false);
const hasDirtyEvents = computed(() => dirtyEvents.value.size > 0);

/* 事件定义 */
const eventDefs = ref<NoticeEventDef[]>([]);
const eventDefsLoading = ref(false);

/* 批次 / 统计 */
const batches = ref<NoticeBatchRow[]>([]);
const batchesLoading = ref(false);
const batchStatus = ref<NoticeBatchStatus | ''>('');
const batchSortBy = ref<'createdAt' | 'id' | 'status' | 'scheduledAt'>('createdAt');
const batchSortOrder = ref<'asc' | 'desc'>('desc');
const batchPage = ref(1);
const batchTotal = ref(0);
const batchPages = computed(() => Math.max(1, Math.ceil(batchTotal.value / BATCH_PAGE_SIZE)));
const stats = ref<NoticeStats | null>(null);
const statsLoading = ref(false);
const statsDays = ref<7 | 30>(7);

/* 循环定时任务（计划 + 实例分离） */
const schedules = ref<NoticeSchedule[]>([]);
const schedulesLoading = ref(false);
const scheduleTotal = ref(0);
const SCHEDULE_PAGE_SIZE = 20;
const schedulePages = computed(() => Math.max(1, Math.ceil(scheduleTotal.value / SCHEDULE_PAGE_SIZE)));

/* 日志 */
const logs = ref<NoticeLogRow[]>([]);
const logsLoading = ref(false);
const logTotal = ref(0);
const logPages = computed(() => Math.max(1, Math.ceil(logTotal.value / LOG_PAGE_SIZE)));
const logPage = ref(1);
const logSortBy = ref<'createdAt' | 'eventCode' | 'channel' | 'status'>('createdAt');
const logSortOrder = ref<'asc' | 'desc'>('desc');

/* 审批 */
const approvalsLoading = ref(false);
const approvalEventCode = ref('');
const approvalPage = ref(1);
const approvalTotal = ref(0);
const approvalPages = computed(() => Math.max(1, Math.ceil(approvalTotal.value / APPROVAL_PAGE_SIZE)));
const batchApprovals = ref<NoticeBatchApprovalRow[]>([]);
const templateApprovals = ref<NoticeTemplateApprovalRow[]>([]);

/* 治理 */
const governanceLoading = ref(false);
const audiences = ref<NoticeAudience[]>([]);
const rateRules = ref<NoticeRateRule[]>([]);

/* 工具 */
const groupedEvents = computed(() => {
  const map = new Map<string, NoticeEvent[]>();
  for (const event of events.value) {
    const category = event.category || '未分类';
    if (!map.has(category)) map.set(category, []);
    map.get(category)!.push(event);
  }
  return [...map.entries()].map(([category, evs]) => ({
    category,
    events: evs,
    collapsed: expandedGroups.value.has(category) === false
  }));
});

/* ── composable 函数体（只保留方法 + 返回 ── */

export function useNoticeConfig() {

  /** 渠道清单（只拉一次；force = 强制重拉） */
  async function loadChannels(force = false): Promise<void> {
    if (channelsLoaded && !force) return;
    channels.value = await getNoticeChannels();
    channelsLoaded = true;
    if (!channels.value.some(c => c.id === activeChannel.value) && channels.value[0]) {
      activeChannel.value = channels.value[0].id;
    }
  }

  /** 某渠道的配置（把后端扁平 KV 填进 configForm） */
  async function loadConfig(type: string): Promise<void> {
    configLoading.value = true;
    try {
      const config = await getNoticeChannelConfig(type);
      for (const key of Object.keys(configForm)) delete configForm[key];
      Object.assign(configForm, config);
    } catch (err) {
      toast.push(err instanceof Error ? err.message : '配置加载失败');
    } finally {
      configLoading.value = false;
    }
  }

  /** 保存当前渠道的配置 */
  async function saveConfig(): Promise<void> {
    savingConfig.value = true;
    try {
      await saveNoticeChannelConfig(activeChannel.value, { ...configForm });
      toast.push('配置已保存');
    } catch (err) {
      toast.push(err instanceof Error ? err.message : '保存失败');
    } finally {
      savingConfig.value = false;
    }
  }

  /** 发送测试邮件 / 测试站内通知 */
  async function sendTest(email: string): Promise<void> {
    try {
      await testNoticeEmail(email);
      toast.push('测试已发送');
    } catch (err) {
      toast.push(err instanceof Error ? err.message : '发送失败', 'danger');
    }
  }

  /**
   * 模板列表：不传 query = 全部（发送页用）；带 query.channel = 模板页签的筛选结果。
   * 发送页不能用带筛选的列表，否则模板页筛成「邮件」后站内模板就从发送页消失了。
   */
  async function loadTemplates(query?: {
    channel?: string;
    status?: NoticeTemplate['status'];
    language?: string;
    keyword?: string;
  }): Promise<void> {
    try {
      templates.value = (await listNoticeTemplates(query)).rows;
    } catch (err) {
      toast.push(err instanceof Error ? err.message : '模板加载失败');
    }
  }

  /** 可用变量表：失败不影响主流程，编辑器退回「本模板声明的变量」 */
  async function loadVariables(): Promise<void> {
    try {
      variableCatalog.value = await getNoticeVariables();
    } catch {
      /* 字典只是辅助信息，加载失败不打断通知配置 */
    }
  }

  /** 事件清单 + 全局订阅 */
  async function loadEvents(): Promise<void> {
    try {
      const res = await getNoticeEvents();
      events.value = res.events;
      eventCategories.value = res.categories || [];
      eventCatalogChannels.value = res.channels || [];
      routeTemplates.value = res.templates || [];
      dirtyEvents.value = new Set();
      // 默认展开第一个有事件的分类，避免一屏几十行事件刷屏
      if (expandedGroups.value.size === 0 && res.categories?.length) {
        const firstWithEvents = res.categories.find(cat =>
          res.events.some(ev => ev.category === cat)
        );
        if (firstWithEvents) expandedGroups.value = new Set([firstWithEvents]);
      }
    } catch (err) {
      toast.push(err instanceof Error ? err.message : '事件加载失败');
    }
  }

  /** 路由表「模板语言」下拉：根据当前事件已选模板动态缩减可选值 */
  function routeLanguageOptions(current: string): string[] {
    const used = new Set(
      events.value.flatMap(e => (e.routes || []).flatMap(r => r.language))
    );
    return [current, ...['zh-CN', 'en-US'].filter(l => !used.has(l))].filter(Boolean);
  }

  /** 只标脏，点保存才落库 */
  function markEventDirty(code: string): void {
    const next = new Set(dirtyEvents.value);
    next.add(code);
    dirtyEvents.value = next;
  }

  /** 新增一条路由：默认挑一个还没用过的渠道 */
  function addRoute(event: NoticeEvent): void {
    if (!event.routes) event.routes = [];
    if (event.routes.length >= 50) {
      toast.push('单个事件最多 50 条路由', 'danger');
      return;
    }
    const used = new Set(event.routes.flatMap(r => r.channel));
    const channel = eventChannels.value.find(item => !used.has(item.id))?.id || eventChannels.value[0]?.id;
    if (!channel) {
      toast.push('还没有可用渠道，请先在「渠道配置」里接入', 'danger');
      return;
    }
    const route: NoticeEventRoute = {
      eventCode: event.code,
      channel: [channel],
      templateId: null,
      language: ['zh-CN'],
      enabled: true,
      autoExecute: true,
      priority: 0,
      conditions: null
    };
    event.routes.push(route);
    markEventDirty(event.code);
  }

  function removeRoute(event: NoticeEvent, index: number): void {
    if (!event.routes) return;
    event.routes.splice(index, 1);
    markEventDirty(event.code);
  }

  function updateRoute(event: NoticeEvent, index: number, patch: Partial<NoticeEventRoute>): void {
    if (!event.routes || !event.routes[index]) return;
    event.routes[index] = { ...event.routes[index], ...patch };
    markEventDirty(event.code);
  }

  /** 模板下拉 value 是字符串，空串代表「不选模板、走兜底正文」 */
  function onRouteTemplate(event: NoticeEvent, index: number, raw: Event): void {
    const value = (raw.target as HTMLSelectElement).value;
    updateRoute(event, index, { templateId: value ? Number(value) : null });
  }

  function onRoutePriority(event: NoticeEvent, index: number, raw: Event): void {
    const value = Number((raw.target as HTMLInputElement).value);
    updateRoute(event, index, { priority: Number.isFinite(value) ? value : 0 });
  }

  /** 保存全部变更的事件（逐事件提交，任一失败即停止并保留未保存标记） */
  async function saveEvents(): Promise<void> {
    const codes = [...dirtyEvents.value];
    if (codes.length === 0) return;
    savingEvents.value = true;
    try {
      for (const code of codes) {
        const event = events.value.find(item => item.code === code);
        if (!event) continue;
        const updated = await saveNoticeEventSubscriptions(code, { routes: event.routes || [] });
        const index = events.value.findIndex(item => item.code === code);
        if (index >= 0) {
          events.value[index] = {
            ...events.value[index],
            routes: updated.routes || [],
            subscriptions: updated.subscriptions
          };
        }
        dirtyEvents.value.delete(code);
      }
      dirtyEvents.value = new Set(dirtyEvents.value);
      toast.push('订阅已保存');
    } catch (err) {
      toast.push(err instanceof Error ? err.message : '保存失败');
    } finally {
      savingEvents.value = false;
    }
  }

  /* ── 事件定义管理（增删改 / 自定义发送码） ── */

  async function loadEventDefs(): Promise<void> {
    eventDefsLoading.value = true;
    try {
      const res = await listNoticeEventDefs();
      eventDefs.value = res.definitions;
      if (res.categories?.length) eventCategories.value = res.categories;
    } catch (err) {
      toast.push(err instanceof Error ? err.message : '事件定义加载失败');
    } finally {
      eventDefsLoading.value = false;
    }
  }

  async function saveEventDef(def: NoticeEventDefInput, existingCode?: string): Promise<void> {
    try {
      if (existingCode) {
        await updateNoticeEventDef(existingCode, def);
      } else {
        await createNoticeEventDef(def);
      }
      toast.push(existingCode ? '已更新' : '已创建');
      await loadEventDefs();
    } catch (err) {
      toast.push(err instanceof Error ? err.message : '保存失败');
    }
  }

  async function deleteEventDef(def: NoticeEventDef): Promise<void> {
    try {
      await removeNoticeEventDef(def.code);
      toast.push('已删除');
      await loadEventDefs();
    } catch (err) {
      toast.push(err instanceof Error ? err.message : '删除失败');
    }
  }

  async function restoreEventDef(def: NoticeEventDef): Promise<void> {
    try {
      await restoreNoticeEventDef(def.code);
      toast.push('已恢复');
      await loadEventDefs();
    } catch (err) {
      toast.push(err instanceof Error ? err.message : '恢复失败');
    }
  }

  /* ── 批次与统计 ── */

  /** 批次列表（审批中心、发送记录、草稿箱三处共用同一批数据，各自翻页/筛选） */
  async function loadBatches(): Promise<void> {
    batchesLoading.value = true;
    try {
      const res = await listNoticeBatches({
        status: batchStatus.value || undefined,
        sortBy: batchSortBy.value,
        sortOrder: batchSortOrder.value,
        pageNum: batchPage.value,
        pageSize: BATCH_PAGE_SIZE
      });
      batches.value = res.rows;
      batchTotal.value = res.total;
    } catch (err) {
      toast.push(err instanceof Error ? err.message : '批次列表加载失败', 'danger');
    } finally {
      batchesLoading.value = false;
    }
  }

  /** 定时任务列表：与发送任务同域，筛选条件由页面持有 */
  async function loadSchedules(query: NoticeScheduleQuery = {}): Promise<void> {
    schedulesLoading.value = true;
    try {
      const res = await listNoticeSchedules(query);
      schedules.value = res.rows;
      scheduleTotal.value = res.total;
    } catch (err) {
      toast.push(err instanceof Error ? err.message : '定时任务加载失败', 'danger');
    } finally {
      schedulesLoading.value = false;
    }
  }

  /** 统计卡片：近 7 / 30 天，时间窗由前端算好后传给后端 */
  async function loadStats(): Promise<void> {
    statsLoading.value = true;
    try {
      const now = new Date();
      const from = new Date(now.getTime() - statsDays.value * 24 * 60 * 60 * 1000);
      stats.value = await getNoticeStats(from.toISOString(), now.toISOString());
    } catch (err) {
      toast.push(err instanceof Error ? err.message : '统计加载失败', 'danger');
    } finally {
      statsLoading.value = false;
    }
  }

  /** 批次重试 */
  async function doRetryBatch(batch: NoticeBatchRow): Promise<void> {
    try {
      await retryNoticeBatch(batch.id);
      toast.push('已触发重试');
      await loadBatches();
    } catch (err) {
      toast.push(err instanceof Error ? err.message : '重试失败', 'danger');
    }
  }

  /** 批次召回（未完全发出的批次，已发出的不能撤回） */
  async function doRecallBatch(batch: NoticeBatchRow): Promise<void> {
    try {
      await recallNoticeBatch(batch.id);
      toast.push('已召回');
      await loadBatches();
    } catch (err) {
      toast.push(err instanceof Error ? err.message : '召回失败', 'danger');
    }
  }

  /* ── 发送记录 ── */

  /**
   * 发送记录列表
   * @param filters 筛选条件（status 只接受 'sent' | 'failed' 或 undefined）
   */
  async function loadLogs(filters: {
    status?: 'sent' | 'failed';
    source?: 'manual' | 'auto' | 'module';
    channel?: string;
    eventCode?: string;
  } = {}): Promise<void> {
    logsLoading.value = true;
    try {
      const now = new Date();
      const from = new Date(now.getTime() - statsDays.value * 24 * 60 * 60 * 1000);
      const query: NoticeLogQuery = {
        ...filters,
        dateFrom: from.toISOString(),
        dateTo: now.toISOString(),
        sortBy: logSortBy.value,
        sortOrder: logSortOrder.value,
        pageNum: logPage.value,
        pageSize: LOG_PAGE_SIZE
      };
      const res = await listNoticeLogs(query);
      logs.value = res.rows;
      logTotal.value = res.total;
    } catch (err) {
      toast.push(err instanceof Error ? err.message : '记录加载失败');
    } finally {
      logsLoading.value = false;
    }
  }

  /* ── 审批记录 ── */

  function approvalStatusMeta(status: string): { label: string; tag: string } {
    return APPROVAL_STATUS_META[status as NoticeApprovalStatus] || { label: status || '未知', tag: '' };
  }

  function templateStatusMeta(status: string): { label: string; tag: string } {
    return TEMPLATE_STATUS_META[status] || { label: status || '未知', tag: '' };
  }

  /** 审批记录：批次审批单 + 模板审批，两块各自分页 */
  async function loadApprovals(
    status: NoticeApprovalStatus | '',
    page: number,
    size: number
  ): Promise<void> {
    approvalsLoading.value = true;
    try {
      const res = await listNoticeApprovals({
        status: status || undefined,
        eventCode: approvalEventCode.value || undefined,
        pageNum: page,
        pageSize: size,
        templatePageSize: size
      });
      batchApprovals.value = res.batchApprovals?.rows || [];
      templateApprovals.value = res.templateApprovals?.rows || [];
      approvalTotal.value = res.batchApprovals?.total || 0;
    } catch (err) {
      toast.push(err instanceof Error ? err.message : '审批记录加载失败', 'danger');
    } finally {
      approvalsLoading.value = false;
    }
  }

  /** 批次审批单：admin 点通过 / 驳回后立即生效 */
  async function approveBatch(batchId: number, approved: boolean, note = ''): Promise<void> {
    try {
      await approveNoticeBatch(batchId, approved, note);
      toast.push(approved ? '已通过' : '已驳回');
    } catch (err) {
      toast.push(err instanceof Error ? err.message : '审批失败', 'danger');
    }
  }

  /** 模板审批：走统一的 reviewNoticeTemplate 接口 */
  async function reviewTemplate(tplId: number, action: 'submit' | 'publish' | 'reject', note = ''): Promise<void> {
    try {
      await reviewNoticeTemplate(tplId, action, note);
      toast.push(action === 'publish' ? '已发布' : action === 'submit' ? '已提交' : '已驳回');
    } catch (err) {
      toast.push(err instanceof Error ? err.message : '审批失败', 'danger');
    }
  }

  function approveBatchRow(batch: { id: number }, approved: boolean): void {
    void approveBatch(batch.id, approved);
  }

  function reviewTemplateRow(tpl: { id: number }, action: 'publish' | 'reject'): void {
    void reviewTemplate(tpl.id, action);
  }

  /* ── 发送治理（人群包 / 频率规则） ── */

  async function loadGovernance(): Promise<void> {
    governanceLoading.value = true;
    try {
      const [audRes, rateRes] = await Promise.all([
        listNoticeAudiences(),
        listNoticeRateRules()
      ]);
      audiences.value = audRes.rows;
      rateRules.value = rateRes.rows;
    } catch (err) {
      toast.push(err instanceof Error ? err.message : '治理加载失败');
    } finally {
      governanceLoading.value = false;
    }
  }

  async function saveAudience(input: { id?: number; name: string; description?: string; filter: AudienceFilter }): Promise<void> {
    try {
      await saveNoticeAudience(input);
      toast.push(input.id ? '已更新' : '已创建');
      await loadGovernance();
    } catch (err) {
      toast.push(err instanceof Error ? err.message : '保存失败');
    }
  }

  async function deleteAudience(id: number): Promise<void> {
    try {
      await removeNoticeAudience(id);
      toast.push('已删除');
      await loadGovernance();
    } catch (err) {
      toast.push(err instanceof Error ? err.message : '删除失败');
    }
  }

  async function resolveAudience(id: number): Promise<{ userIds: number[]; total: number }> {
    return resolveNoticeAudience(id);
  }

  async function saveRateRule(eventCode: string, maxPerDay: number, enabled = true): Promise<void> {
    try {
      await saveNoticeRateRule({ eventCode, maxPerDay, enabled });
      toast.push('已保存');
      await loadGovernance();
    } catch (err) {
      toast.push(err instanceof Error ? err.message : '保存失败');
    }
  }

  async function deleteRateRule(eventCode: string): Promise<void> {
    try {
      await removeNoticeRateRule(eventCode);
      toast.push('已删除');
      await loadGovernance();
    } catch (err) {
      toast.push(err instanceof Error ? err.message : '删除失败');
    }
  }

  /* ── 回执查询 ── */
  async function loadReceipts(batchId: number): Promise<NoticeReceiptRow[]> {
    const res = await listBatchReceipts(batchId);
    return res.rows;
  }

  /* ── 工具函数 ── */
  function channelLabel(id: string): string {
    return channels.value.find(c => c.id === id)?.label || id;
  }

  function channelLabels(ids: string[]): string {
    return ids.map(id => channelLabel(id)).join('、');
  }

  function eventLabel(code: string): string {
    return events.value.find(e => e.code === code)?.label || code;
  }

  /** 发送时间统一用 yyyy-MM-dd HH:mm（本地时区，去掉毫秒/时区尾巴） */
  function formatTime(value: string): string {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }

  function batchStatusMeta(status: string): { label: string; tag: string } {
    const map: Record<string, { label: string; tag: string }> = {
      draft: { label: '草稿', tag: 'tag--off' },
      pending: { label: '待审核', tag: 'tag--info' },
      approved: { label: '已通过', tag: 'tag--ok' },
      rejected: { label: '已驳回', tag: 'tag--off' },
      scheduled: { label: '已定时', tag: 'tag--info' },
      sending: { label: '发送中', tag: 'tag--info' },
      success: { label: '已完成', tag: 'tag--ok' },
      partial: { label: '部分失败', tag: 'tag--warn' },
      failed: { label: '全部失败', tag: 'tag--danger' },
      recalled: { label: '已召回', tag: 'tag--off' }
    };
    return map[status] || { label: status || '未知', tag: '' };
  }

  function toggleEventGroup(category: string): void {
    const next = new Set(expandedGroups.value);
    if (next.has(category)) next.delete(category);
    else next.add(category);
    expandedGroups.value = next;
  }

  /* ── 直接暴露 API 给需要手动触发的场景 ── */
  const api = {
    sendNotice,
    createNoticeTemplate,
    updateNoticeTemplate,
    removeNoticeTemplate,
    uploadNoticeImage,
    listNoticeSendRecipients
  };

  return {
    // 常量
    NOTICE_TIER_LABELS,
    TEMPLATE_STATUS_META,
    APPROVAL_STATUS_META,
    BATCH_STATUS_META,
    LOG_PAGE_SIZE,
    BATCH_PAGE_SIZE,
    APPROVAL_PAGE_SIZE,

    // 渠道
    channels, activeChannel, activeChannelMeta, configForm, configLoading, savingConfig,
    loadChannels, loadConfig, saveConfig, sendTest,

    // 模板
    templates, loadTemplates,

    // 事件
    events, eventCategories, eventChannels, eventCatalogChannels, routeTemplates, variableCatalog,
    dirtyEvents, hasDirtyEvents, savingEvents, expandedGroups, groupedEvents,
    loadEvents, loadVariables,
    markEventDirty, addRoute, removeRoute, updateRoute,
    onRouteTemplate, onRoutePriority, saveEvents,
    toggleEventGroup, routeLanguageOptions,

    // 事件定义
    eventDefs, eventDefsLoading,
    loadEventDefs, saveEventDef, deleteEventDef, restoreEventDef,

    // 批次 / 统计
    batches, batchesLoading, batchStatus, batchPage, batchTotal, batchPages, batchSortBy, batchSortOrder,
    stats, statsLoading, statsDays,
    loadBatches, loadStats, doRetryBatch, doRecallBatch,

    // 循环定时任务
    schedules, schedulesLoading, scheduleTotal, schedulePages, SCHEDULE_PAGE_SIZE,
    loadSchedules,

    // 日志
    logs, logsLoading, logTotal, logPages, logPage, logSortBy, logSortOrder,
    loadLogs,

    // 审批
    approvalsLoading, approvalEventCode, approvalPage, approvalTotal, approvalPages,
    batchApprovals, templateApprovals,
    approvalStatusMeta, templateStatusMeta, loadApprovals, approveBatch, reviewTemplate,
    approveBatchRow, reviewTemplateRow,

    // 治理
    governanceLoading, audiences, rateRules,
    loadGovernance, saveAudience, deleteAudience, resolveAudience,
    saveRateRule, deleteRateRule,

    // 回执
    loadReceipts,

    // 工具
    channelLabel, channelLabels, eventLabel, formatTime, batchStatusMeta,
    api
  };
}

<script setup lang="ts">
import { useI18n } from 'vue-i18n';
const { t: t } = useI18n();

import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { Check, Code2, Eye, FileText, RefreshCw, Search, Send, TriangleAlert, X } from 'lucide-vue-next';
import { approveNoticeBatch, listNoticeApprovals } from '@/api/notice-batches';
import type { NoticeBatchApprovalRow, NoticeTemplateApprovalRow } from '@/api/notice-batches';
import { reviewNoticeTemplate } from '@/api/notice-center';
import { useConfirmStore } from '@/stores/confirm';
import { useToastStore } from '@/stores/toast';
import { useAuthStore } from '@/stores/auth';
import { renderNoticeMarkdown, renderNoticePlainText } from '@/utils/notice-markdown';
import { sanitizeNoticeHtml } from '@/utils/notice-html';
import { createFocusTrap } from '@/composables/useFocusTrap';

const confirm = useConfirmStore();
const toast = useToastStore();
const auth = useAuthStore();
const canApprove = computed(() => auth.hasPermission('notice:approve'));
const loading = ref(false);
const busyKey = ref('');
const kind = ref<'all' | 'send' | 'template'>('all');
const batches = ref<NoticeBatchApprovalRow[]>([]);
const templates = ref<NoticeTemplateApprovalRow[]>([]);
const search = ref('');
/** 发送审批详情弹窗（待办可审批；历史记录只读） */
const previewBatch = ref<NoticeBatchApprovalRow | null>(null);
const previewBatchReadonly = ref(false);
const showBatchSource = ref(false);
const previewBatchHtml = computed(() => {
  const tpl = previewBatch.value?.batch?.templatePreview;
  if (!tpl) return '';
  if (tpl.format === 'html') return sanitizeNoticeHtml(tpl.body);
  if (tpl.format === 'markdown') return renderNoticeMarkdown(tpl.body);
  return renderNoticePlainText(tpl.body);
});
const previewBatchPayload = computed(() => {
  const config = previewBatch.value?.batch?.config;
  if (!config) return '{}';
  try {
    return JSON.stringify(config.payload || {}, null, 2);
  } catch {
    return '{}';
  }
});
/** 模板预览弹窗（待办可审批；历史记录只读） */
const previewTemplate = ref<NoticeTemplateApprovalRow | null>(null);
const previewTemplateReadonly = ref(false);
const showTemplateSource = ref(false);
const previewTemplateHtml = computed(() => {
  if (!previewTemplate.value) return '';
  if (previewTemplate.value.format === 'markdown') return renderNoticeMarkdown(previewTemplate.value.body);
  if (previewTemplate.value.format === 'html') return sanitizeNoticeHtml(previewTemplate.value.body);
  return renderNoticePlainText(previewTemplate.value.body);
});
const previewVariables = computed(() => [...new Set(previewTemplate.value?.body.match(/\{\{\s*[\w.]+\s*\}\}/g) || [])]);

/**
 * 两个审批详情弹窗都声明了 role="dialog" + aria-modal，必须真的做焦点约束，
 * 否则 Tab 会跑到弹窗背后（无障碍契约虚假承诺）。
 * 用两个独立 trap：同一时刻只会打开其中一个；栈实现也不会和 ConfirmHost 的确认框互相踩。
 */
const batchDialog = ref<HTMLElement | null>(null);
const templateDialog = ref<HTMLElement | null>(null);
const batchTrap = createFocusTrap();
const templateTrap = createFocusTrap();

watch(previewBatch, async value => {
  if (!value) {
    batchTrap.deactivate();
    return;
  }
  await nextTick();
  batchTrap.activate(batchDialog.value);
});
watch(previewTemplate, async value => {
  if (!value) {
    templateTrap.deactivate();
    return;
  }
  await nextTick();
  templateTrap.activate(templateDialog.value);
});

const pendingCount = computed(() => batches.value.length + templates.value.length);

/** 待办 / 历史记录两种视图（历史包含已通过与已驳回） */
type ApprovalView = 'pending' | 'history';
type HistoryResult = 'approved' | 'rejected';
interface HistoryRow {
  key: string;
  kind: 'send' | 'template';
  result: HistoryResult;
  title: string;
  subtitle: string;
  submittedAt: string;
  submittedByUid: string | null;
  submittedByName: string;
  submittedByEmail?: string;
  reviewedAt: string | null;
  reviewerUid: string | null;
  reviewerName: string;
  reviewerEmail?: string;
  note: string | null;
  searchText: string;
  /** 原始审批行：历史记录点开详情时复用同一套弹窗 */
  rawBatch?: NoticeBatchApprovalRow;
  rawTemplate?: NoticeTemplateApprovalRow;
}
const view = ref<ApprovalView>('pending');
const historyStatus = ref<'all' | HistoryResult>('all');
const historyLoading = ref(false);
const historyAll = ref<HistoryRow[]>([]);
const historyPage = ref(1);
const HISTORY_PAGE_SIZE = 20;
const filteredHistory = computed(() => {
  const keyword = search.value.trim().toLowerCase();
  return historyAll.value.filter(row => {
    if (historyStatus.value !== 'all' && row.result !== historyStatus.value) return false;
    return !keyword || row.searchText.toLowerCase().includes(keyword);
  });
});
const historyPages = computed(() => Math.max(1, Math.ceil(filteredHistory.value.length / HISTORY_PAGE_SIZE)));
const pagedHistory = computed(() => filteredHistory.value.slice(
  (historyPage.value - 1) * HISTORY_PAGE_SIZE,
  historyPage.value * HISTORY_PAGE_SIZE
));
const historyApprovedCount = computed(() => historyAll.value.filter(row => row.result === 'approved').length);
const historyRejectedCount = computed(() => historyAll.value.filter(row => row.result === 'rejected').length);
const filteredBatches = computed(() => batches.value
  .filter(row => !search.value || `${row.eventCode} ${row.batchId} ${row.reason || ''} ${row.batch?.config.userIds?.join(' ') || ''}`.toLowerCase().includes(search.value.trim().toLowerCase()))
  .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()));
const filteredTemplates = computed(() => templates.value
  .filter(row => !search.value || `${row.name} ${row.language} ${row.id} ${row.subject || ''} ${row.body}`.toLowerCase().includes(search.value.trim().toLowerCase()))
  .sort((a, b) => new Date(a.submittedAt || a.createdAt).getTime() - new Date(b.submittedAt || b.createdAt).getTime()));
const visibleCount = computed(() => kind.value === 'send' ? filteredBatches.value.length : kind.value === 'template' ? filteredTemplates.value.length : filteredBatches.value.length + filteredTemplates.value.length);

function dateLabel(value?: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

function channelsLabel(value?: string[]): string {
  if (!value?.length) return '按事件路由';
  const labels: Record<string, string> = { inapp: t('站内信'), email: t('邮件'), sms: t('短信'), webhook: 'Webhook' };
  return value.map(item => labels[item] || item).join('、');
}

function formatLabel(format?: string): string {
  if (format === 'markdown') return 'Markdown';
  if (format === 'html') return 'HTML';
  return '纯文本';
}

/** 审批人/提交人展示：邮箱为主、姓名为副、uid 只作审计，绝不回退成数字 id */
function personLabel(name?: string | null, email?: string | null, uid?: string | null): string {
  if (!name && !email && !uid) return '—';
  const primary = email || name || t('未知用户');
  return email && name ? `${primary} (${name})` : primary;
}

/** 打开发送审批详情；历史记录只读，不再显示放行/驳回按钮 */
function openBatchDetail(row: NoticeBatchApprovalRow, readonly = false): void {
  previewBatch.value = row;
  previewBatchReadonly.value = readonly;
  showBatchSource.value = false;
}

/** 打开模板审批详情；历史记录同样只读 */
function openTemplateDetail(row: NoticeTemplateApprovalRow, readonly = false): void {
  previewTemplate.value = row;
  previewTemplateReadonly.value = readonly;
  showTemplateSource.value = false;
}

/** 历史记录行点开详情：发送申请走批次弹窗，模板申请走模板弹窗 */
function openHistoryDetail(row: HistoryRow): void {
  if (row.kind === 'send' && row.rawBatch) openBatchDetail(row.rawBatch, true);
  else if (row.kind === 'template' && row.rawTemplate) openTemplateDetail(row.rawTemplate, true);
}

function batchResultLabel(status?: string): string {
  if (status === 'approved') return '已通过';
  if (status === 'rejected') return '已驳回';
  return '待处理';
}

/** 历史记录：批次审批单 + 已提交过的模板审批，统一成一行一条 */
async function loadHistory(): Promise<void> {
  historyLoading.value = true;
  try {
    const result = await listNoticeApprovals({ pageSize: 200, templatePageSize: 200 });
    const fromBatches: HistoryRow[] = result.batchApprovals.rows
      .filter(row => row.status !== 'pending')
      .map(row => ({
        key: `batch:${row.id}`,
        kind: 'send' as const,
        result: row.status === 'approved' ? ('approved' as const) : ('rejected' as const),
        title: row.eventCode,
        subtitle: `批次 #${row.batchId} · ${channelsLabel(row.batch?.config.channels)}`,
        submittedAt: row.createdAt,
        submittedByUid: row.requestedByUid,
        submittedByName: row.requestedByName,
        submittedByEmail: row.requestedByEmail,
        reviewedAt: row.updatedAt,
        reviewerUid: row.reviewedByUid,
        reviewerName: row.reviewedByName,
        reviewerEmail: row.reviewedByEmail,
        note: row.reviewNote,
        searchText: `${row.eventCode} ${row.batchId} ${row.reason || ''} ${row.reviewNote || ''} ${row.requestedByName || ''}`,
        rawBatch: row
      }));
    const fromTemplates: HistoryRow[] = result.templateApprovals.rows
      .filter(row => Boolean(row.submittedAt) && row.status !== 'pending' && row.status !== 'draft')
      .map(row => ({
        key: `template:${row.id}`,
        kind: 'template' as const,
        result: row.status === 'published' ? ('approved' as const) : ('rejected' as const),
        title: row.name,
        subtitle: `v${row.version} · ${row.language} · ${formatLabel(row.format)}`,
        submittedAt: row.submittedAt || row.createdAt,
        submittedByUid: row.submittedByUid,
        submittedByName: row.submittedByName,
        submittedByEmail: row.submittedByEmail,
        reviewedAt: row.publishedAt || row.updatedAt,
        reviewerUid: row.reviewedByUid,
        reviewerName: row.reviewedByName,
        reviewerEmail: row.reviewedByEmail,
        note: row.reviewNote,
        searchText: `${row.name} ${row.subject || ''} ${row.body} ${row.reviewNote || ''} ${row.submittedByName || ''}`,
        rawTemplate: row
      }));
    historyAll.value = [...fromBatches, ...fromTemplates].sort(
      (a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime()
    );
    historyPage.value = 1;
  } catch (error) {
    toast.push(error instanceof Error ? error.message : t('审批历史加载失败'), 'danger');
  } finally {
    historyLoading.value = false;
  }
}

function switchView(next: ApprovalView): void {
  if (view.value === next) return;
  view.value = next;
  search.value = '';
  if (next === 'history') void loadHistory();
  else void load();
}

function gotoHistoryPage(page: number): void {
  const target = Math.min(Math.max(page, 1), historyPages.value);
  if (target !== historyPage.value) historyPage.value = target;
}

watch(search, () => { historyPage.value = 1; });
watch(historyStatus, () => { historyPage.value = 1; });

async function load(): Promise<void> {
  loading.value = true;
  try {
    const result = await listNoticeApprovals({ status: 'pending', templateStatus: 'pending', pageSize: 100, templatePageSize: 100 });
    batches.value = result.batchApprovals.rows;
    templates.value = result.templateApprovals.rows;
  } catch (error) {
    toast.push(error instanceof Error ? error.message : t('审批待办加载失败'), 'danger');
  } finally {
    loading.value = false;
  }
}

async function reviewBatch(row: NoticeBatchApprovalRow, approved: boolean): Promise<void> {
  const ok = await confirm.ask({
    title: approved ? t('通过通知发送') : t('驳回通知发送'),
    message: `确认${approved ? t('通过') : t('驳回')}批次 #${row.batchId}？${approved ? t('审批通过后立即发送，无需再到草稿箱手动发送。') : t('驳回后该批次不会发送。')}`,
    confirmText: approved ? t('通过并放行') : t('驳回'),
    danger: !approved
  });
  if (!ok) return;
  busyKey.value = `batch:${row.batchId}`;
  try {
    await approveNoticeBatch(row.batchId, approved);
    toast.push(approved ? `批次 #${row.batchId} 已通过` : `批次 #${row.batchId} 已驳回`);
    previewBatch.value = null;
    await load();
  } catch (error) {
    toast.push(error instanceof Error ? error.message : t('审批操作失败'), 'danger');
  } finally {
    busyKey.value = '';
  }
}

async function reviewTemplate(row: NoticeTemplateApprovalRow, action: 'publish' | 'reject'): Promise<void> {
  // 发布按钮位于已展示完整预览的审核弹窗内，避免再重复确认一次；驳回保留确认防误操作。
  const ok = action === 'publish' || await confirm.ask({
    title: t('驳回通知模板'),
    message: `确认驳回模板「${row.name}」？`,
    confirmText: t('驳回'),
    danger: true
  });
  if (!ok) return;
  busyKey.value = `template:${row.id}`;
  try {
    await reviewNoticeTemplate(row.id, action);
    toast.push(action === 'publish' ? `模板「${row.name}」已发布` : `模板「${row.name}」已驳回`);
    previewTemplate.value = null;
    await load();
  } catch (error) {
    toast.push(error instanceof Error ? error.message : t('审批操作失败'), 'danger');
  } finally {
    busyKey.value = '';
  }
}

onMounted(() => {
  if (!canApprove.value) return;
  void load();
  // 历史记录 tab 的计数来自 historyAll，挂载时就预取，避免初始显示 0、点开后才刷新
  void loadHistory();
});
</script>

<template>
  <div class="approval-page">
    <header class="approval-hero">
      <div>
        <div class="approval-eyebrow"><Check :size="15" /> {{ t('审核与风险控制') }}</div>
        <h2 class="page__title">{{ t('通知审批') }}</h2>
      <p>{{ t('先处理最早提交的事项。发送审批决定是否放行；模板审批决定是否发布新版本。') }}</p>
      </div>
      <div class="approval-count"><strong>{{ pendingCount }}</strong><span>{{ t('项待处理') }}</span></div>
    </header>

    <section v-if="!canApprove" class="approval-permission-note">
      <div><TriangleAlert :size="20" /></div>
      <section><strong>{{ t('你可以查看通知模块，但当前角色没有审批权限') }}</strong><p>{{ t('请联系系统管理员，在「角色管理 → 通知中心权限」中为你的角色添加') }} <code>notice:approve</code>{{ t('。在权限开通前，你不会看到审批操作；高影响通知会继续保持待审批，不会自动发送。') }}</p></section>
    </section>

    <template v-else>
    <div class="approval-toolbar">
    <nav class="approval-view-switch" :aria-label="t('审批视图')">
      <button :class="{ 'is-on': view === 'pending' }" type="button" @click="switchView('pending')">{{ t('待审批') }} <b>{{ pendingCount }}</b></button>
      <button :class="{ 'is-on': view === 'history' }" type="button" @click="switchView('history')">{{ t('历史记录') }} <b>{{ historyApprovedCount + historyRejectedCount }}</b></button>
    </nav>
    <template v-if="view === 'pending'">
    <nav class="approval-filters" :aria-label="t('审批类型筛选')">
      <button :class="{ 'is-on': kind === 'all' }" @click="kind = 'all'">{{ t('全部待办') }} <b>{{ pendingCount }}</b></button>
      <button :class="{ 'is-on': kind === 'send' }" @click="kind = 'send'">{{ t('发送审批') }} <b>{{ batches.length }}</b></button>
      <button :class="{ 'is-on': kind === 'template' }" @click="kind = 'template'">{{ t('模板审批') }} <b>{{ templates.length }}</b></button>
      <button class="approval-refresh" :disabled="loading" @click="load"><RefreshCw :size="15" :class="{ 'is-spinning': loading }" /> {{ t('刷新') }}</button>
    </nav>
    <label class="approval-search"><Search :size="16" /><input v-model="search" type="search" :placeholder="t('搜索场景、批次、模板名称或内容')" /><button v-if="search" type="button" :aria-label="t('清除搜索')" @click="search = ''"><X :size="15" /></button><span>{{ visibleCount }}{{ t('项') }}</span></label>
    </template>
    <template v-else>
    <nav class="approval-filters" aria-label="审批结果筛选">
      <button :class="{ 'is-on': historyStatus === 'all' }" type="button" @click="historyStatus = 'all'">全部结果 <b>{{ historyAll.length }}</b></button>
      <button :class="{ 'is-on': historyStatus === 'approved' }" type="button" @click="historyStatus = 'approved'">已通过 <b>{{ historyApprovedCount }}</b></button>
      <button :class="{ 'is-on': historyStatus === 'rejected' }" type="button" @click="historyStatus = 'rejected'">已驳回 <b>{{ historyRejectedCount }}</b></button>
      <button class="approval-refresh" :disabled="historyLoading" type="button" @click="loadHistory"><RefreshCw :size="15" :class="{ 'is-spinning': historyLoading }" /> 刷新</button>
    </nav>
    <label class="approval-search"><Search :size="16" /><input v-model="search" type="search" placeholder="搜索场景、批次、模板名称或审批意见" /><button v-if="search" type="button" aria-label="清除搜索" @click="search = ''"><X :size="15" /></button><span>{{ filteredHistory.length }} 项</span></label>
    </template>
    </div>
    <template v-if="view === 'pending'">
    <div v-if="loading && !pendingCount" class="approval-empty"><RefreshCw :size="22" class="is-spinning" /><span>{{ t('正在加载审批待办…') }}</span></div>
    <div v-else-if="!visibleCount" class="approval-empty approval-empty--done">
      <div class="approval-empty__icon"><Check :size="24" /></div>
      <strong>{{ search ? t('没有找到匹配的待办') : pendingCount ? t('这个分类暂时没有待办') : t('当前没有待审批事项') }}</strong>
      <span>{{ search ? t('试试批次编号、模板名称或清除搜索条件。') : pendingCount ? t('切换分类查看其他审批申请。') : t('新提交的通知和模板会出现在这里。') }}</span>
    </div>

    <section v-if="kind !== 'template' && filteredBatches.length" class="approval-section">
      <header><span class="approval-section__icon approval-section__icon--send"><Send :size="16" /></span><div><h3>{{ t('发送审批') }}</h3><p>{{ t('核对接收范围、渠道和发送内容，再决定是否放行') }}</p></div><b>{{ filteredBatches.length }}</b></header>
      <article
        v-for="row in filteredBatches"
        :key="row.batchId"
        class="approval-card approval-card--interactive"
        tabindex="0"
        :aria-label="`查看「${row.eventCode}」批次 #${row.batchId} 的审批详情`"
        @click="openBatchDetail(row)"
        @keydown.enter="openBatchDetail(row)"
        @keydown.space.prevent="openBatchDetail(row)"
      >
        <div class="approval-card__top">
          <div class="approval-card__identity"><span class="approval-type">{{ t('发送申请') }}</span><strong>{{ row.eventCode }}</strong><span class="approval-id">{{ t('批次 #') }}{{ row.batchId }}</span></div>
          <span class="approval-time">{{ t('提交于') }}{{ dateLabel(row.createdAt) }}</span>
        </div>
        <div class="approval-reason"><TriangleAlert :size="15" /><span>{{ row.reason || t('申请人未填写审批说明') }}</span></div>
        <div class="approval-facts">
          <div><span>{{ t('接收范围') }}</span><strong>{{ row.batch?.config.allUsers ? t('全体正常用户') : `${row.batch?.config.userIds?.length || 0} 位指定用户` }}</strong></div>
          <div><span>{{ t('发送渠道') }}</span><strong>{{ channelsLabel(row.batch?.config.channels) }}</strong></div>
          <div><span>{{ t('计划时间') }}</span><strong>{{ dateLabel(row.batch?.scheduledAt) }}</strong></div>
          <div><span>{{ t('强制弹窗') }}</span><strong>{{ row.batch?.config.forcePopup ? t('开启') : t('关闭') }}</strong></div>
          <div><span>{{ t('提交人') }}</span><strong>{{ personLabel(row.requestedByName, row.requestedByEmail, row.requestedByUid) }}</strong></div>
        </div>
        <footer class="approval-card__actions">
          <span>{{ t('提交人') }}{{ personLabel(row.requestedByName, row.requestedByEmail, row.requestedByUid) }}{{ t('· 审批人：待处理') }}</span>
          <button class="btn btn--sm" :disabled="Boolean(busyKey)" @click.stop="reviewBatch(row, false)">{{ t('驳回') }}</button>
          <button class="btn btn--primary btn--sm" :disabled="Boolean(busyKey)" @click.stop="reviewBatch(row, true)">{{ busyKey === `batch:${row.batchId}` ? t('处理中…') : t('通过并放行') }}</button>
        </footer>
      </article>
    </section>

    <section v-if="kind !== 'send' && filteredTemplates.length" class="approval-section">
      <header><span class="approval-section__icon approval-section__icon--template"><FileText :size="16" /></span><div><h3>{{ t('模板审批') }}</h3></div><b>{{ filteredTemplates.length }}</b></header>
      <article
        v-for="row in filteredTemplates"
        :key="row.id"
        class="approval-card approval-card--interactive"
        tabindex="0"
        :aria-label="`查看模板「${row.name}」的审批详情`"
        @click="openTemplateDetail(row)"
        @keydown.enter="openTemplateDetail(row)"
        @keydown.space.prevent="openTemplateDetail(row)"
      >
        <div class="approval-card__top">
          <div class="approval-card__identity"><span class="approval-type approval-type--template">{{ t('模板申请') }}</span><strong>{{ row.name }}</strong><span class="approval-id">v{{ row.version }} · {{ row.language }}</span></div>
          <span class="approval-time">{{ t('提交于') }}{{ dateLabel(row.submittedAt) }}</span>
        </div>
        <div class="approval-template-summary">
          <span>{{ formatLabel(row.format) }}</span>
          <span>{{ row.body.length }}{{ t('字') }}</span>
          <span v-if="row.subject">{{ t('标题：') }}{{ row.subject }}</span>
          <span>{{ t('提交人') }}{{ personLabel(row.submittedByName, row.submittedByEmail, row.submittedByUid) }}</span>
        </div>
        <footer class="approval-card__actions">
          <span>{{ t('提交于') }}{{ dateLabel(row.submittedAt) }}{{ t('· 审批人：待处理') }}</span>
        </footer>
      </article>
    </section>
    </template>

    <template v-else>
    <p class="approval-history-note">记录已处理的发送申请与模板发布申请，最多展示最近 200 条；审批操作不可撤销，驳回后可修改模板重新提交。</p>

    <div v-if="historyLoading && !historyAll.length" class="approval-empty"><RefreshCw :size="22" class="is-spinning" /><span>正在加载审批记录…</span></div>
    <div v-else-if="!filteredHistory.length" class="approval-empty approval-empty--done">
      <div class="approval-empty__icon"><Check :size="24" /></div>
      <strong>{{ search || historyStatus !== 'all' ? '没有找到匹配的审批记录' : '还没有已处理的审批' }}</strong>
      <span>{{ search || historyStatus !== 'all' ? '试试清除搜索条件或切换结果筛选。' : '审批通过后记录会出现在这里。' }}</span>
    </div>
    <section v-else class="panel approval-history-panel">
      <div class="table-wrap">
        <table class="table table--plain-head">
          <colgroup>
            <col style="width: 8%" /><col style="width: 20%" /><col style="width: 17%" />
            <col style="width: 8%" /><col style="width: 12%" /><col style="width: 12%" /><col style="width: 12%" /><col style="width: 11%" />
          </colgroup>
          <thead>
            <tr><th>类型</th><th>事项</th><th>审批说明</th><th>结果</th><th>提交人</th><th>提交时间</th><th>审批人</th><th>审批时间</th></tr>
          </thead>
          <tbody>
            <tr v-for="row in pagedHistory" :key="row.key" class="approval-history__row" tabindex="0" role="button"
              :title="`查看${row.kind === 'send' ? '发送申请' : '模板申请'}详情`"
              @click="openHistoryDetail(row)" @keydown.enter="openHistoryDetail(row)">
              <td><span :class="['approval-type', row.kind === 'template' ? 'approval-type--template' : '']">{{ row.kind === 'send' ? '发送申请' : '模板申请' }}</span></td>
              <td><strong>{{ row.title }}</strong><span class="approval-history__sub">{{ row.subtitle }}</span></td>
              <td :title="row.note || ''">{{ row.note || '—' }}</td>
              <td><span :class="['tag', row.result === 'approved' ? 'tag--ok' : 'tag--off']">{{ row.result === 'approved' ? '已通过' : '已驳回' }}</span></td>
              <td>{{ personLabel(row.submittedByName, row.submittedByEmail, row.submittedByUid) }}</td>
              <td class="mono">{{ dateLabel(row.submittedAt) }}</td>
              <td>{{ personLabel(row.reviewerName, row.reviewerEmail, row.reviewerUid) }}</td>
              <td class="mono">{{ dateLabel(row.reviewedAt) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <footer class="notice-pager approval-history-pager">
        <span>第 {{ historyPage }} / {{ historyPages }} 页 · 共 {{ filteredHistory.length }} 条</span>
        <div class="notice-pager__actions">
          <button class="btn btn--sm" type="button" :disabled="historyPage <= 1" @click="gotoHistoryPage(historyPage - 1)">上一页</button>
          <button class="btn btn--sm" type="button" :disabled="historyPage >= historyPages" @click="gotoHistoryPage(historyPage + 1)">下一页</button>
        </div>
      </footer>
    </section>
    </template>
    </template>

    <div v-if="previewBatch" class="modal-mask approval-preview-mask" role="presentation" v-mask-close="() => (previewBatch = null)">
      <section ref="batchDialog" class="modal modal--lg approval-preview-dialog" role="dialog" aria-modal="true" aria-labelledby="approval-batch-preview-title">
        <header class="modal__head">
          <div class="approval-preview-title-wrap">
            <span class="approval-section__icon approval-section__icon--send"><Send :size="16" /></span>
            <div>
              <h3 id="approval-batch-preview-title">审核发送申请</h3>
              <p>{{ previewBatch.eventCode }} · 批次 #{{ previewBatch.batchId }} · {{ batchResultLabel(previewBatch.status) }}</p>
            </div>
          </div>
          <button class="btn btn--ghost btn--icon approval-dialog-close" type="button" aria-label="关闭详情" @click="previewBatch = null"><X :size="18" /></button>
        </header>
        <div class="approval-preview-body">
        <div class="approval-preview-toolbar">
          <span class="tag tag--off">提交于 {{ dateLabel(previewBatch.createdAt) }}</span>
          <span class="tag tag--info">{{ channelsLabel(previewBatch.batch?.config.channels) }}</span>
          <div class="approval-preview-switch" role="group" aria-label="预览方式">
            <button :class="{ 'is-on': !showBatchSource }" type="button" @click="showBatchSource = false"><Eye :size="14" /> 通知内容</button>
            <button :class="{ 'is-on': showBatchSource }" type="button" @click="showBatchSource = true"><Code2 :size="14" /> 发送参数</button>
          </div>
        </div>
        <div class="approval-reason approval-reason--detail"><TriangleAlert :size="15" /><span>{{ previewBatch.reason || '申请人未填写审批说明' }}</span></div>
        <div class="approval-facts approval-facts--detail">
          <div><span>事件</span><strong>{{ previewBatch.eventCode }}</strong></div>
          <div><span>接收范围</span><strong>{{ previewBatch.batch?.config.allUsers ? '全体正常用户' : `${previewBatch.batch?.config.userIds?.length || 0} 位指定用户` }}</strong></div>
          <div><span>发送渠道</span><strong>{{ channelsLabel(previewBatch.batch?.config.channels) }}</strong></div>
          <div><span>计划时间</span><strong>{{ dateLabel(previewBatch.batch?.scheduledAt) }}</strong></div>
          <div><span>强制弹窗</span><strong>{{ previewBatch.batch?.config.forcePopup ? '开启' : '关闭' }}</strong></div>
          <div><span>审批结论</span><strong>{{ batchResultLabel(previewBatch.status) }}</strong></div>
        </div>
        <div class="approval-batch-content">
          <template v-if="!showBatchSource && previewBatch.batch?.templatePreview">
            <div class="approval-preview-subject approval-preview-subject--in-dialog">
              <span>模板</span><strong>{{ previewBatch.batch.templatePreview.name }}</strong>
              <span v-if="previewBatch.batch.templatePreview.subject">· {{ previewBatch.batch.templatePreview.subject }}</span>
            </div>
            <div class="approval-template-rendered approval-template-rendered--in-dialog" :class="{ 'is-markdown': previewBatch.batch.templatePreview.format === 'markdown' }" v-html="previewBatchHtml"></div>
          </template>
          <pre v-else class="approval-preview-source approval-preview-source--in-dialog">{{ showBatchSource || !previewBatch.batch?.templatePreview ? previewBatchPayload : (previewBatch.batch?.templatePreview?.body || '') }}</pre>
        </div>
        </div>
        <footer class="approval-preview-footer">
          <span>提交人 {{ personLabel(previewBatch.requestedByName, previewBatch.requestedByEmail, previewBatch.requestedByUid) }} · 审批人 {{ previewBatchReadonly ? batchResultLabel(previewBatch.status) : '待处理' }}</span>
          <div v-if="!previewBatchReadonly">
            <button class="btn btn--sm" :disabled="Boolean(busyKey)" @click="reviewBatch(previewBatch, false)">驳回</button>
            <button class="btn btn--primary btn--sm" :disabled="Boolean(busyKey)" @click="reviewBatch(previewBatch, true)">{{ busyKey === `batch:${previewBatch.batchId}` ? '处理中…' : '通过并放行' }}</button>
          </div>
        </footer>
      </section>
    </div>

    <div v-if="previewTemplate" class="modal-mask approval-preview-mask" role="presentation" v-mask-close="() => (previewTemplate = null)">
      <section ref="templateDialog" class="modal modal--lg approval-preview-dialog" role="dialog" aria-modal="true" aria-labelledby="approval-preview-title">
        <header class="modal__head">
          <div class="approval-preview-title-wrap">
            <span class="approval-section__icon approval-section__icon--template"><FileText :size="16" /></span>
            <div><h3 id="approval-preview-title">审核模板</h3><p>{{ previewTemplate.name }} · v{{ previewTemplate.version }} · {{ previewTemplate.language }}</p></div>
          </div>
          <button class="btn btn--ghost btn--icon approval-dialog-close" type="button" aria-label="关闭预览" @click="previewTemplate = null"><X :size="18" /></button>
        </header>
        <div class="approval-preview-body">
        <div class="approval-preview-toolbar">
          <span :class="['tag', previewTemplate.format !== 'text' ? 'tag--info' : 'tag--off']">{{ formatLabel(previewTemplate.format) }}</span>
          <div class="approval-preview-switch" role="group" aria-label="预览格式">
            <button :class="{ 'is-on': !showTemplateSource }" type="button" @click="showTemplateSource = false"><Eye :size="14" /> 渲染预览</button>
            <button :class="{ 'is-on': showTemplateSource }" type="button" @click="showTemplateSource = true"><Code2 :size="14" /> 查看源码</button>
          </div>
        </div>
        <div v-if="previewTemplate.subject" class="approval-preview-subject"><span>标题</span><strong>{{ previewTemplate.subject }}</strong></div>
        <div v-if="previewVariables.length" class="approval-preview-vars"><span>模板变量</span><code v-for="variable in previewVariables" :key="variable">{{ variable }}</code></div>
        <pre v-if="showTemplateSource" class="approval-preview-source">{{ previewTemplate.body }}</pre>
        <div v-else class="approval-template-rendered" :class="{ 'is-markdown': previewTemplate.format === 'markdown' }" v-html="previewTemplateHtml"></div>
        </div>
        <footer class="approval-preview-footer">
          <span>提交人 {{ personLabel(previewTemplate.submittedByName, previewTemplate.submittedByEmail, previewTemplate.submittedByUid) }} · 提交于 {{ dateLabel(previewTemplate.submittedAt) }} · {{ previewTemplateReadonly ? `审批结果：${previewTemplate.status === 'published' ? '已通过' : '已驳回'}` : '发布后可共享给发送者并用于自动路由' }}</span>
          <div v-if="!previewTemplateReadonly">
            <button class="btn btn--sm" :disabled="Boolean(busyKey)" @click="reviewTemplate(previewTemplate, 'reject')">驳回</button>
            <button class="btn btn--primary btn--sm" :disabled="Boolean(busyKey)" @click="reviewTemplate(previewTemplate, 'publish')">{{ busyKey === `template:${previewTemplate.id}` ? '处理中…' : '发布模板' }}</button>
          </div>
        </footer>
      </section>
    </div>
  </div>
</template>

<style scoped>
.approval-page { display: grid; gap: 10px; }
.approval-hero { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 16px; padding: 12px 18px; border: 1px solid var(--mauth-border); border-radius: 12px; background: var(--mauth-surface); }
.approval-eyebrow { display: flex; align-items: center; gap: 7px; color: var(--mauth-primary); font-size: 12px; font-weight: 650; }
.approval-hero h2 { margin: 2px 0 2px; font-size: 18px; }
.approval-hero p, .approval-section header p { margin: 0; color: var(--mauth-text-soft); font-size: 13px; }
.approval-count { display: grid; justify-items: center; min-width: 64px; padding: 7px 12px; border-radius: 9px; background: var(--mauth-surface-2); }
.approval-count strong { color: var(--mauth-primary); font-size: 21px; line-height: 1.1; }
.approval-count span { color: var(--mauth-text-soft); font-size: 12px; }
.approval-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.approval-view-switch { display: flex; flex: 0 0 auto; gap: 4px; max-width: 100%; padding: 4px; border: 1px solid var(--mauth-border); border-radius: 10px; background: var(--mauth-surface-2); }
.approval-view-switch button { display: flex; align-items: center; gap: 7px; padding: 7px 14px; border: 0; border-radius: 7px; background: transparent; color: var(--mauth-text-soft); cursor: pointer; font: inherit; font-size: 12px; }
.approval-view-switch button.is-on { background: var(--mauth-surface); color: var(--mauth-primary); box-shadow: var(--e1); font-weight: 650; }
.approval-filters { display: flex; flex: 0 0 auto; align-items: center; gap: 4px; max-width: 100%; padding: 4px 6px; border: 1px solid var(--mauth-border); border-radius: 10px; background: var(--mauth-surface); }
.approval-filters button { display: flex; align-items: center; gap: 7px; padding: 7px 10px; border: 0; border-radius: 7px; background: transparent; color: var(--mauth-text-soft); cursor: pointer; font: inherit; font-size: 12px; }
.approval-filters button.is-on { background: var(--mauth-primary-soft); color: var(--mauth-primary); font-weight: 650; }
.approval-filters b { font-size: 11px; }
.approval-filters .approval-refresh { margin-left: auto; }
.approval-search { display: flex; flex: 1 1 220px; min-width: 0; align-items: center; gap: 9px; min-height: 36px; padding: 0 11px; border: 1px solid var(--mauth-border); border-radius: 9px; background: var(--mauth-surface); color: var(--mauth-text-soft); }
.approval-search input { flex: 1; min-width: 0; border: 0; outline: 0; background: transparent; color: var(--mauth-text); font: inherit; font-size: 13px; }
.approval-search button { display: grid; place-items: center; padding: 3px; border: 0; background: transparent; color: inherit; cursor: pointer; }
.approval-search span { padding-left: 10px; border-left: 1px solid var(--mauth-border); font-size: 12px; white-space: nowrap; }
.approval-section { display: grid; gap: 6px; }
.approval-section > header { display: flex; align-items: center; gap: 9px; padding: 0 2px; }
.approval-section > header > div { flex: 1; }
.approval-section h3 { margin: 0 0 3px; font-size: 15px; }
.approval-section > header > b { display: grid; place-items: center; width: 22px; height: 22px; border-radius: 50%; background: var(--mauth-surface-2); font-size: 11px; }
.approval-section__icon { display: grid; place-items: center; width: 28px; height: 28px; border-radius: 8px; }
.approval-section__icon--send { color: var(--mauth-warning); background: color-mix(in srgb, var(--mauth-warning) 14%, transparent); }
.approval-section__icon--template { color: var(--mauth-primary); background: var(--mauth-primary-soft); }
.approval-card { padding: 11px 14px 0; border: 1px solid var(--mauth-border); border-radius: 10px; background: var(--mauth-surface); box-shadow: var(--e1); }
.approval-card__top, .approval-card__identity, .approval-card__actions { display: flex; align-items: center; gap: 11px; }
.approval-card__top { justify-content: space-between; gap: 16px; }
.approval-card__identity { min-width: 0; flex-wrap: wrap; }
.approval-card__identity strong { font-size: 13px; }
.approval-type { padding: 3px 6px; border-radius: 5px; background: color-mix(in srgb, var(--mauth-warning) 14%, transparent); color: var(--mauth-warning); font-size: 10px; }
.approval-type--template { background: var(--mauth-primary-soft); color: var(--mauth-primary); }
.approval-id, .approval-time { color: var(--mauth-text-soft); font-size: 12px; }
.approval-reason { display: flex; gap: 7px; align-items: center; margin: 8px 0; padding: 7px 9px; border-radius: 7px; background: var(--mauth-surface-2); color: var(--mauth-text-mid); font-size: 12px; }
.approval-reason svg { flex: 0 0 auto; color: var(--mauth-warning); }
.approval-facts { display: grid; grid-template-columns: repeat(auto-fit, minmax(104px, 1fr)); gap: 8px; padding: 2px 0 8px; }
.approval-facts div { display: grid; gap: 3px; }
.approval-facts span { color: var(--mauth-text-soft); font-size: 11px; }
.approval-facts strong { font-size: 13px; font-weight: 600; }
/* 整卡可点开详情：hover 抬升 + 主色描边，键盘可达；底部操作按钮各自 .stop 不冒泡 */
.approval-card--interactive { cursor: pointer; transition: border-color .15s ease, box-shadow .15s ease, transform .15s ease; }
.approval-card--interactive:hover { border-color: color-mix(in srgb, var(--mauth-primary) 38%, var(--mauth-border)); box-shadow: var(--e2); transform: translateY(-1px); }
.approval-card--interactive:focus-visible { outline: 2px solid var(--mauth-primary); outline-offset: 2px; }
.approval-preview { margin: 0 0 9px; padding: 10px 12px; border: 1px solid var(--mauth-border); border-radius: 8px; background: var(--mauth-surface-2); font-size: 12px; }
.approval-preview p { margin: 7px 0 0; white-space: pre-wrap; overflow-wrap: anywhere; }
.approval-preview pre { margin: 8px 0 0; white-space: pre-wrap; overflow-wrap: anywhere; font: inherit; }
.approval-card__actions { flex-wrap: wrap; justify-content: flex-end; padding: 8px 0; border-top: 1px solid var(--mauth-border); }
.approval-card__actions > span { flex: 1; color: var(--mauth-text-soft); font-size: 11px; }
.approval-empty { display: flex; justify-content: center; align-items: center; gap: 10px; min-height: 220px; border: 1px dashed var(--mauth-border); border-radius: 14px; color: var(--mauth-text-soft); }
.approval-empty--done { display: grid; align-content: center; justify-items: center; gap: 7px; }
.approval-empty--done strong { color: var(--mauth-text); }
.approval-empty__icon { display: grid; place-items: center; width: 46px; height: 46px; margin-bottom: 5px; border-radius: 50%; background: var(--mauth-success-soft); color: var(--mauth-success); }
.approval-permission-note { display: flex; gap: 14px; align-items: flex-start; max-width: 820px; padding: 20px; border: 1px solid color-mix(in srgb, var(--mauth-warning) 45%, var(--mauth-border)); border-radius: 12px; background: color-mix(in srgb, var(--mauth-warning) 10%, var(--mauth-surface)); color: var(--mauth-warning); }
.approval-permission-note > div { display: grid; place-items: center; width: 38px; height: 38px; flex: 0 0 auto; border-radius: 10px; background: color-mix(in srgb, var(--mauth-warning) 18%, transparent); }
.approval-permission-note strong { color: var(--mauth-text); }
.approval-permission-note p { margin: 7px 0 0; color: var(--mauth-text-soft); font-size: 13px; line-height: 1.65; }
.approval-preview-mask { z-index: 80; }
/* 全局 .modal__head 无 space-between：关闭按钮显式靠右，避免贴着标题 */
.approval-dialog-close { margin-left: auto; }
.approval-preview-dialog { max-height: 88vh; }
/* 头部/底部固定，仅中间内容区滚动：审批详情超长时不再裁切提交人与审批按钮 */
.approval-preview-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; }
.approval-preview-title-wrap { display: flex; align-items: center; gap: 10px; min-width: 0; }
.approval-preview-title-wrap h3 { margin: 0 0 3px; font-size: 15px; }
.approval-preview-title-wrap p { margin: 0; color: var(--mauth-text-soft); font-size: 12px; }
.approval-preview-toolbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; padding: 12px 18px 0; }
.approval-preview-switch { display: flex; gap: 3px; padding: 3px; border: 1px solid var(--mauth-border); border-radius: 8px; background: var(--mauth-surface-2); }
.approval-preview-switch button { display: inline-flex; align-items: center; gap: 5px; padding: 6px 9px; border: 0; border-radius: 6px; background: transparent; color: var(--mauth-text-soft); cursor: pointer; font: inherit; font-size: 12px; }
.approval-preview-switch button.is-on { background: var(--mauth-surface); color: var(--mauth-primary); box-shadow: var(--e1); }
.approval-preview-subject, .approval-preview-vars { display: flex; align-items: baseline; flex-wrap: wrap; gap: 8px; margin: 12px 18px 0; padding: 9px 11px; border: 1px solid var(--mauth-border); border-radius: 8px; background: var(--mauth-surface-2); font-size: 12px; }
.approval-preview-subject span, .approval-preview-vars > span { color: var(--mauth-text-soft); }
.approval-preview-vars { align-items: center; background: transparent; border: 0; padding: 0; }
.approval-preview-vars code { padding: 3px 6px; border-radius: 5px; background: var(--mauth-surface-2); color: var(--mauth-primary); font-size: 11px; }
.approval-template-rendered, .approval-preview-source { margin: 12px 18px; padding: 16px; min-height: 150px; max-height: 52vh; overflow: auto; border: 1px solid var(--mauth-border); border-radius: 9px; background: var(--mauth-surface); color: var(--mauth-text); font-size: 13px; line-height: 1.7; overflow-wrap: anywhere; }
.approval-preview-source { background: var(--mauth-surface-2); white-space: pre-wrap; font: 12px/1.7 var(--font-mono, ui-monospace, monospace); }
.approval-template-rendered :deep(.nmd-h) { margin: 12px 0 5px; font-weight: 650; }
.approval-template-rendered :deep(.nmd-p) { margin: 7px 0; }
.approval-template-rendered :deep(.nmd-list) { margin: 7px 0; padding-left: 22px; }
.approval-template-rendered :deep(.nmd-quote) { margin: 9px 0; padding: 5px 10px; border-left: 3px solid var(--mauth-primary); background: var(--mauth-primary-soft); }
.approval-template-rendered :deep(.nmd-pre) { margin: 9px 0; padding: 9px 11px; border-radius: 7px; background: var(--mauth-surface-2); overflow: auto; }
.approval-template-rendered :deep(.nmd-code) { font: 12px/1.6 var(--font-mono, ui-monospace, monospace); }
.approval-template-rendered :deep(.nmd-link) { color: var(--mauth-primary); text-decoration: underline; }
.approval-preview-footer { display: flex; flex: 0 0 auto; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; padding: 11px 18px; border-top: 1px solid var(--mauth-border); }
.approval-preview-footer > span { color: var(--mauth-text-soft); font-size: 11px; }
.approval-preview-footer > div { display: flex; gap: 8px; }
/* 发送审批详情弹窗：事实区三列（窄屏自动折行），内容区跟随弹窗内边距 */
.approval-reason--detail { margin: 12px 18px 6px; }
.approval-facts--detail { grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); padding: 6px 18px 14px; }
.approval-batch-content { padding: 0 18px 16px; }
.approval-preview-subject--in-dialog { margin: 0 0 8px; }
.approval-template-rendered--in-dialog, .approval-preview-source--in-dialog { margin: 0; }
/* 弹窗内由 .approval-preview-body 统一滚动，去掉内容区自身 max-height 避免双层滚动条 */
.approval-preview-body .approval-template-rendered, .approval-preview-body .approval-preview-source { max-height: none; }
/* 历史记录行可点开详情 */
.approval-history__row { cursor: pointer; }
.approval-history__row:hover { background: color-mix(in srgb, var(--mauth-primary) 6%, transparent); }
.approval-history__row:focus-visible { outline: 2px solid var(--mauth-primary); outline-offset: -2px; }
.approval-template-summary { display: flex; align-items: center; gap: 12px; margin: 6px 0 8px; color: var(--mauth-text-soft); font-size: 11px; }
.approval-history-note { margin: 0 2px; color: var(--mauth-text-soft); font-size: 11px; line-height: 1.5; }
.approval-history-panel { padding: 0; overflow: hidden; }
.approval-history__sub { display: block; margin-top: 2px; color: var(--mauth-text-soft); font-size: 11px; }
.approval-history-pager { padding: 9px 14px; border-top: 1px solid var(--mauth-border); }
@media (max-width: 720px) { .approval-hero { align-items: flex-start; padding: 18px; } .approval-count { min-width: 76px; } .approval-filters { max-width: 100%; overflow-x: auto; } .approval-search { flex: 1 1 100%; } .approval-filters button { flex: 0 0 auto; padding: 8px; } .approval-filters .approval-refresh { margin-left: 0; } .approval-facts { grid-template-columns: repeat(2, minmax(0, 1fr)); } .approval-card { padding-inline: 14px; } .approval-card__top { align-items: flex-start; flex-direction: column; gap: 7px; } .approval-card__actions { flex-wrap: wrap; } }
</style>

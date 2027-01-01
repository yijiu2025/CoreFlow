<script setup lang="ts">
/**
 * RetroSyn 管理 — 独立 iOS 风格控制台
 *
 * 入口：应用管理 → RetroSyn 应用详情 → 应用入口「RetroSyn 管理」。
 * 权限码：retrosyn:admin:read（只读）、retrosyn:admin:config（积分配置 / 充值）。
 * 不换签、不嵌 iframe、不另起端口；数据来自用户自建 retrosyn-infer 节点的上报。
 * 公告与通知统一由通用管理后台「通知中心」（/system/notice）承载，本面板不再重复实现。
 *
 * 设计语言（iOS / iPadOS 系统应用）：
 *   · 无主色文字：正文一律系统深墨 `--mauth-text`，次要信息用 `--mauth-text-mid / soft / faint`；
 *     蓝（`--mauth-primary`）只允许出现在主操作按钮、输入框焦点环与分段控件选中项；
 *   · iOS 分组列表（Inset Grouped）：分组标题在卡片外，卡片内部用发丝线分隔，圆角 14–22px；
 *   · 分段控件（Segmented Control）承载一级导航，胶囊底 + 滑块 + 灰色未选中文字；
 *   · 系统色语义胶囊（绿色在线 / 琥珀排队 / 红色异常 / 灰色离线），浅底 + 深字；
 *   · 大标题 + 次级说明 + 小工具按钮；支持浅色 / 深色（全部走主题令牌，不写死颜色）。
 *
 * @author yijiu2025
 * @since 2026-12-26
 */
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  Activity,
  AlertTriangle,
  Bug,
  ChevronDown,
  Clock3,
  Coins,
  CreditCard,
  Info,
  Layers,
  Maximize2,
  MessageSquare,
  Minimize2,
  PlayCircle,
  RefreshCw,
  Scale,
  Search,
  Server,
  ShieldCheck,
  Users,
  Wallet,
  Wifi,
  WifiOff,
  X,
  Zap
} from 'lucide-vue-next';
import {
  fetchCreditConfig,
  fetchCreditEvents,
  fetchCreditOverview,
  fetchRetrosynAccess,
  fetchRetrosynFeedback,
  fetchRetrosynOverview,
  grantAllCredits,
  runCreditReconcile,
  saveCreditConfig,
  searchRetrosynUsers,
  topupUserCredit,
  type AccessInfo,
  type CreditConfigDetail,
  type CreditEvent,
  type CreditOverview,
  type RetrosynFeedbackItem,
  type RetrosynOverview,
  type RetrosynUserSearchItem
} from './api';

const route = useRoute();
const router = useRouter();

const SECTIONS = [
  { key: 'overview', label: '总览' },
  { key: 'providers', label: '注册节点' },
  { key: 'jobs', label: '排队与运行' },
  { key: 'models', label: '模型与账本' },
  { key: 'credits', label: '积分与对账' },
  { key: 'feedback', label: '问题反馈' }
] as const;

type SectionKey = (typeof SECTIONS)[number]['key'];

const section = computed<SectionKey>(() => {
  const raw = String(route.params.section?.[0] || route.params.section || '');
  return (SECTIONS.some(s => s.key === raw) ? raw : 'overview') as SectionKey;
});

const access = ref<AccessInfo>({ allowed: false, canConfig: false });
const canConfig = computed(() => access.value.canConfig);

const data = ref<RetrosynOverview | null>(null);
const loading = ref(false);
const errorMessage = ref('');
const lastLoaded = ref('');

const creditOverview = ref<CreditOverview | null>(null);
const creditConfig = ref<CreditConfigDetail | null>(null);
const creditEvents = ref<CreditEvent[]>([]);
const configDraft = reactive<Record<string, number>>({});
const configSaving = ref(false);
const configMessage = ref('');
const reconcileRunning = ref(false);
const topupForm = reactive({ amount: 0, note: '' });
const topupMessage = ref('');
const topupSuccess = ref(false);
const topupSaving = ref(false);
const topupKeyword = ref('');
const topupSearching = ref(false);
const topupSearched = ref(false);
const topupUserResults = ref<RetrosynUserSearchItem[]>([]);
const topupSelectedUser = ref<RetrosynUserSearchItem | null>(null);
const topupSearchMessage = ref('');
let topupSearchSeq = 0;

/* 全员一次性赠送：按批次码幂等，默认同时发布全屏到账公告 */
const grantForm = reactive({ amount: 0, note: '', batchId: '', notify: true });
const grantSaving = ref(false);
const grantMessage = ref('');
const grantSuccess = ref(false);
const grantResult = ref<{ batchId: string; amount: number; totalUsers: number; granted: number; skipped: number; failed: number } | null>(null);

const feedbackList = ref<RetrosynFeedbackItem[]>([]);
const feedbackTotal = ref(0);
const feedbackCounts = reactive({ feedback: 0, error: 0, crash: 0 });
const feedbackFilter = reactive({ kind: 'feedback', deviceCode: '', keyword: '' });
const feedbackLoading = ref(false);
const feedbackMessage = ref('');
const feedbackExpanded = ref<Record<string, boolean>>({});

function formatTime(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? String(value) : d.toLocaleString('zh-CN', { hour12: false });
}

function fmtNum(value: unknown): string {
  const n = Number(value || 0);
  return Number.isFinite(n) ? n.toFixed(2) : '0.00';
}

function modelNames(models: unknown[]): string {
  if (!Array.isArray(models) || models.length === 0) return '未上报';
  return (
    models
      .map(m => {
        if (typeof m === 'string') return m;
        const obj = m as { name?: string; model?: string; id?: string };
        return obj?.name || obj?.model || obj?.id || '';
      })
      .filter(Boolean)
      .join(', ') || '未上报'
  );
}

function jobModel(row: { params: Record<string, unknown>; kind: string | null }): string {
  const p = row.params || {};
  return String(p.model || p.model_name || p.modelName || row.kind || '—');
}

function syncConfigDraft(detail: CreditConfigDetail): void {
  for (const item of detail.spec) configDraft[item.key] = item.value;
}

/** 0/1 开关型配置项（如注册赠送开关）：用勾选框渲染，读写仍为 0 / 1 数值 */
function isToggleSpec(item: { min: number; max: number; step: number; unit: string }): boolean {
  return item.min === 0 && item.max === 1 && item.step === 1 && /开关/.test(item.unit || '');
}

async function loadCredits(): Promise<void> {
  try {
    const [overview, events] = await Promise.all([
      fetchCreditOverview(),
      fetchCreditEvents({ limit: 60, exclude: 'reconcile.ok' })
    ]);
    creditOverview.value = overview;
    creditEvents.value = events.events || [];
    if (canConfig.value) {
      const cfg = await fetchCreditConfig();
      creditConfig.value = cfg;
      syncConfigDraft(cfg);
    }
  } catch (err) {
    if (!errorMessage.value) errorMessage.value = err instanceof Error ? err.message : '积分数据加载失败';
  }
}

async function loadFeedback(): Promise<void> {
  feedbackLoading.value = true;
  feedbackMessage.value = '';
  try {
    const res = await fetchRetrosynFeedback({
      kind: feedbackFilter.kind || undefined,
      deviceCode: feedbackFilter.deviceCode.trim() || undefined,
      keyword: feedbackFilter.keyword.trim() || undefined,
      limit: 60
    });
    feedbackList.value = res.items || [];
    feedbackTotal.value = Number(res.total) || 0;
    feedbackCounts.feedback = Number(res.counts?.feedback) || 0;
    feedbackCounts.error = Number(res.counts?.error) || 0;
    feedbackCounts.crash = Number(res.counts?.crash) || 0;
  } catch (err) {
    feedbackMessage.value = err instanceof Error ? err.message : '问题反馈加载失败';
  } finally {
    feedbackLoading.value = false;
  }
}

function feedbackKindLabel(kind: string): string {
  if (kind === 'feedback') return '问题反馈';
  if (kind === 'crash') return '崩溃';
  return '异常';
}

function toggleFeedbackRow(id: string): void {
  feedbackExpanded.value[id] = !feedbackExpanded.value[id];
}

function platformText(platform: Record<string, unknown>): string {
  const os = String(platform.os || '');
  const py = String(platform.python || '');
  const cpu = Number(platform.cpu_count || 0);
  return [os, py ? `Python ${py}` : '', cpu ? `${cpu} 核` : ''].filter(Boolean).join(' · ') || '—';
}

async function load(): Promise<void> {
  if (loading.value) return;
  loading.value = true;
  errorMessage.value = '';
  try {
    const [acc, overview] = await Promise.all([fetchRetrosynAccess(), fetchRetrosynOverview()]);
    access.value = acc;
    data.value = overview;
    lastLoaded.value = new Date().toLocaleTimeString('zh-CN', { hour12: false });
    if (canConfig.value || section.value === 'credits') await loadCredits();
    if (section.value === 'feedback') await loadFeedback();
  } catch (err) {
    errorMessage.value = err instanceof Error ? err.message : '加载失败';
  } finally {
    loading.value = false;
  }
}

function goSection(key: SectionKey): void {
  void router.push({
    name: route.name as string,
    params: { section: key === 'overview' ? [] : [key] }
  });
}

async function saveConfig(): Promise<void> {
  if (!creditConfig.value) return;
  configSaving.value = true;
  configMessage.value = '';
  try {
    const patch: Record<string, number> = {};
    for (const item of creditConfig.value.spec) {
      const v = Number(configDraft[item.key]);
      if (Number.isFinite(v) && v !== item.value) patch[item.key] = v;
    }
    const res = await saveCreditConfig(patch);
    configMessage.value = res.updated ? `已保存 ${res.updated} 项配置，立即生效` : '配置未变化';
    await loadCredits();
  } catch (err) {
    configMessage.value = err instanceof Error ? err.message : '保存失败';
  } finally {
    configSaving.value = false;
  }
}

async function doReconcile(): Promise<void> {
  reconcileRunning.value = true;
  configMessage.value = '';
  try {
    await runCreditReconcile();
    await loadCredits();
  } catch (err) {
    configMessage.value = err instanceof Error ? err.message : '巡检失败';
  } finally {
    reconcileRunning.value = false;
  }
}

async function searchTopupUsers(): Promise<void> {
  const keyword = topupKeyword.value.trim();
  const seq = ++topupSearchSeq;
  topupSearchMessage.value = '';
  if (!keyword) {
    topupUserResults.value = [];
    topupSearched.value = false;
    topupSearchMessage.value = '请输入用户名、邮箱或用户 ID';
    return;
  }
  topupSearching.value = true;
  try {
    const res = await searchRetrosynUsers(keyword);
    if (seq !== topupSearchSeq) return;
    topupUserResults.value = res.users || [];
    topupSearched.value = true;
    if (topupUserResults.value.length === 0) topupSearchMessage.value = '未找到匹配的已注册用户';
  } catch (err) {
    if (seq !== topupSearchSeq) return;
    topupUserResults.value = [];
    topupSearched.value = true;
    topupSearchMessage.value = err instanceof Error ? err.message : '搜索用户失败';
  } finally {
    if (seq === topupSearchSeq) topupSearching.value = false;
  }
}

function clearTopupSearch(): void {
  topupSearchSeq++;
  topupKeyword.value = '';
  topupUserResults.value = [];
  topupSearched.value = false;
  topupSearching.value = false;
  topupSearchMessage.value = '';
}

function selectTopupUser(user: RetrosynUserSearchItem): void {
  topupSelectedUser.value = user;
  topupMessage.value = '';
  topupUserResults.value = [];
  topupSearched.value = false;
  topupSearchMessage.value = '';
}

function clearTopupUser(): void {
  topupSelectedUser.value = null;
  topupMessage.value = '';
}

async function doTopup(): Promise<void> {
  const user = topupSelectedUser.value;
  if (!user) {
    topupSuccess.value = false;
    topupMessage.value = '请先搜索并选择充值用户';
    return;
  }
  topupSaving.value = true;
  topupMessage.value = '';
  try {
    const res = await topupUserCredit({ userId: user.id, amount: Number(topupForm.amount), note: topupForm.note.trim() });
    topupSuccess.value = true;
    topupMessage.value = `已为 ${user.username || `#${user.id}`} 充值 ${fmtNum(Number(topupForm.amount) || 0)} 积分（已计入购买池）`;
    topupSelectedUser.value = {
      ...user,
      balance: Number(res?.balance ?? user.balance),
      earnBalance: Number(res?.earnBalance ?? user.earnBalance),
      purchasedBalance: Number(res?.purchasedBalance ?? user.purchasedBalance),
      hasAccount: true
    };
    topupForm.note = '';
    await loadCredits();
  } catch (err) {
    topupSuccess.value = false;
    topupMessage.value = err instanceof Error ? err.message : '充值失败';
  } finally {
    topupSaving.value = false;
  }
}

/** 生成默认批次码：同批次重复提交只会到账一次（按 grant:<batchId>:<userId> 幂等） */
function newGrantBatchId(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `grant-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${Math.random().toString(36).slice(2, 6)}`;
}

async function doGrantAll(): Promise<void> {
  const amount = Number(grantForm.amount) || 0;
  if (!(amount > 0)) {
    grantSuccess.value = false;
    grantMessage.value = '请填写大于 0 的赠送积分';
    return;
  }
  if (!grantForm.batchId.trim()) grantForm.batchId = newGrantBatchId();
  const batchId = grantForm.batchId.trim();
  const tip = `确认向全部正常用户每人赠送 ${fmtNum(amount)} 积分？\n\n批次码：${batchId}\n同一批次码重复提交不会重复到账；${grantForm.notify ? '将同时发布全屏到账公告。' : '不发布公告。'}`;
  if (typeof window !== 'undefined' && !window.confirm(tip)) return;

  grantSaving.value = true;
  grantMessage.value = '';
  try {
    const res = await grantAllCredits({
      amount,
      note: grantForm.note.trim(),
      batchId,
      notify: grantForm.notify
    });
    grantSuccess.value = true;
    grantResult.value = {
      batchId: res.batchId,
      amount: res.amount,
      totalUsers: res.totalUsers,
      granted: res.granted,
      skipped: res.skipped,
      failed: res.failed
    };
    const ann = res.announcement as { error?: string } | null | undefined;
    const notifyText = !grantForm.notify ? '（未发布公告）' : ann?.error ? `（公告发布失败：${String(ann.error).slice(0, 120)}）` : '（已发布全屏到账公告）';
    grantMessage.value = `已向 ${res.granted} 名用户每人赠送 ${fmtNum(res.amount)} 积分${res.skipped ? `，跳过已发放 ${res.skipped} 人` : ''}${res.failed ? `，失败 ${res.failed} 人` : ''}${notifyText}`;
    grantForm.batchId = newGrantBatchId();
    await loadCredits();
  } catch (err) {
    grantSuccess.value = false;
    grantMessage.value = err instanceof Error ? err.message : '全员赠送失败';
  } finally {
    grantSaving.value = false;
  }
}

const configGroups = computed(() => {
  if (!creditConfig.value) return [];
  const groups = new Map<string, typeof creditConfig.value.spec>();
  for (const item of creditConfig.value.spec) {
    const list = groups.get(item.group) || [];
    list.push(item);
    groups.set(item.group, list);
  }
  return [...groups.entries()].map(([name, items]) => ({ name, items }));
});

/** 在线设备列表（后端已只返回在线节点；前端再做一次兜底过滤） */
const onlineProviders = computed(() => (data.value?.providers || []).filter(p => p.online));
const offlineProvidersCount = computed(() => Math.max(0, Number(data.value?.summary?.providersOffline) || 0));

const cards = computed(() => {
  const s = data.value?.summary;
  if (!s) return [];
  return [
    { key: 'users', label: '注册用户', value: s.users, sub: `近 7 日新增 ${s.usersRecent7d}`, icon: Users, tone: 'ink' },
    {
      key: 'online',
      label: '在线节点',
      value: s.providersOnline,
      sub: s.providersOffline > 0 ? `离线 ${s.providersOffline} 台不展示 · 90 秒心跳` : '90 秒心跳窗口',
      icon: Wifi,
      tone: 'green'
    },
    { key: 'models', label: '上报模型', value: s.modelsReported, sub: '来自所有节点', icon: Layers, tone: 'ink' },
    { key: 'queued', label: '排队中', value: s.jobsQueued, sub: '等待节点接单', icon: Clock3, tone: 'orange' },
    { key: 'running', label: '运行中', value: s.jobsRunning, sub: '节点已领取', icon: PlayCircle, tone: 'green' },
    {
      key: 'ledger',
      label: '累计请求',
      value: s.ledgerRequests,
      sub: `算力 ${s.ledgerCredits}`,
      icon: Zap,
      tone: 'ink'
    }
  ];
});

const creditCards = computed(() => {
  const t = creditOverview.value?.totals;
  if (!t) return [];
  return [
    { key: 'earn', label: '算力总获取', value: fmtNum(t.totalEarn), sub: '贡献算力有效结算', icon: Zap, tone: 'green' },
    { key: 'spend', label: '任务总消耗', value: fmtNum(t.totalSpend), sub: '发布任务预扣积分', icon: Coins, tone: 'orange' },
    { key: 'topup', label: '充值总购买', value: fmtNum(t.totalTopup), sub: '单独统计，不计入算力池', icon: CreditCard, tone: 'ink' },
    {
      key: 'balance',
      label: '用户总余额',
      value: fmtNum(t.totalBalance),
      sub: `算力池 ${fmtNum(t.totalEarnBalance)} / 购买池 ${fmtNum(t.totalPurchasedBalance)}`,
      icon: Wallet,
      tone: 'green'
    },
    {
      key: 'delta',
      label: '守恒差值',
      value: fmtNum(t.conservationDelta),
      sub: '应恒为 0，非 0 即异常注入',
      icon: Scale,
      tone: 'red'
    },
    {
      key: 'ratio',
      label: '产出/消耗比',
      value: `${t.earnToSpendRatio.toFixed(2)}`,
      sub: '算力产出 < 任务消耗',
      icon: Activity,
      tone: 'ink'
    }
  ];
});

let timer: ReturnType<typeof setInterval> | null = null;

/** 全屏展示：贴到 body 铺满视口（与 NoticeTemplateEditor 同款做法），Esc 先退出全屏不离开页面 */
const fullscreen = ref(false);
function toggleFullscreen(): void {
  fullscreen.value = !fullscreen.value;
  if (fullscreen.value) void nextTick(() => window.scrollTo(0, 0));
}
function onGlobalKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape' || !fullscreen.value) return;
  event.preventDefault();
  event.stopPropagation();
  fullscreen.value = false;
}

onMounted(() => {
  void load();
  timer = setInterval(() => void load(), 30_000);
  window.addEventListener('keydown', onGlobalKeydown, true);
});
onBeforeUnmount(() => {
  if (timer) clearInterval(timer);
  window.removeEventListener('keydown', onGlobalKeydown, true);
});
watch(section, () => {
  if (!data.value) void load();
  else if (section.value === 'credits') void loadCredits();
  else if (section.value === 'feedback') void loadFeedback();
});
</script>

<template>
  <!-- 全屏时整个控制台贴到 body 铺满视口（层级高于弹窗）；退出后原地归还 -->
  <Teleport to="body" :disabled="!fullscreen">
    <div class="rs-console" :class="{ 'rs-console--full': fullscreen }">
      <!-- iOS 大标题 + 右上角工具按钮 -->
      <header class="rs-head">
        <div class="rs-head__main">
          <div class="rs-head__eyebrow">RETROSYN CONSOLE</div>
          <h1 class="rs-head__title">RetroSyn 管理</h1>
          <p class="rs-head__desc">节点、作业、积分规则与守恒对账</p>
        </div>
        <div class="rs-head__actions">
          <span v-if="lastLoaded" class="rs-head__time">更新于 {{ lastLoaded }}</span>
          <button class="rs-icon-btn" type="button" aria-label="刷新数据" :disabled="loading" @click="load">
            <RefreshCw :size="16" :class="{ 'rs-spin': loading }" aria-hidden="true" />
          </button>
          <button
            class="rs-icon-btn"
            type="button"
            :aria-label="fullscreen ? '退出全屏展示' : '全屏展示'"
            :title="fullscreen ? '退出全屏展示（Esc）' : '全屏展示'"
            :aria-pressed="fullscreen"
            @click="toggleFullscreen"
          >
            <Minimize2 v-if="fullscreen" :size="16" aria-hidden="true" />
            <Maximize2 v-else :size="16" aria-hidden="true" />
          </button>
        </div>
      </header>

    <!-- iOS 分段控件：一级导航 -->
    <nav class="rs-seg rs-seg--nav" aria-label="RetroSyn 管理分区">
      <button
        v-for="item in SECTIONS"
        :key="item.key"
        class="rs-seg__btn"
        :class="{ 'rs-seg__btn--active': section === item.key }"
        type="button"
        :aria-current="section === item.key ? 'page' : undefined"
        @click="goSection(item.key)"
      >
        {{ item.label }}
      </button>
    </nav>

    <p v-if="errorMessage" class="rs-banner rs-banner--error">
      <AlertTriangle :size="15" aria-hidden="true" />
      <span>{{ errorMessage }}</span>
    </p>

    <template v-if="data">
      <!-- 读数卡片 -->
      <div class="rs-tiles">
        <div v-for="card in section === 'credits' && creditCards.length > 0 ? creditCards : cards" :key="card.key" class="rs-tile">
          <div class="rs-tile__top">
            <span class="rs-glyph" :class="`rs-glyph--${card.tone}`">
              <component :is="card.icon" :size="15" aria-hidden="true" />
            </span>
            <span class="rs-tile__label">{{ card.label }}</span>
          </div>
          <div class="rs-tile__value">{{ card.value }}</div>
          <div class="rs-tile__sub">{{ card.sub }}</div>
        </div>
      </div>

      <!-- 注册的模型服务器（只展示在线设备：离线设备不占列表，自己的设备由用户端「我的模型设备」查看） -->
      <section v-if="section === 'overview' || section === 'providers'" class="rs-group">
        <div class="rs-group__head">
          <h2 class="rs-group__title">在线模型服务器</h2>
          <span class="rs-group__meta">{{ onlineProviders.length }} 个在线</span>
        </div>
        <div class="rs-card">
          <div v-if="onlineProviders.length === 0" class="rs-empty">
            <Server :size="20" aria-hidden="true" />
            <span>当前无在线节点，离线设备不再展示；用户自己的设备由「我的模型设备」按账号查看</span>
          </div>
          <div v-else class="rs-list">
            <div v-for="p in onlineProviders" :key="p.id" class="rs-row rs-row--stack">
              <div class="rs-row__caption">
                <div class="rs-row__identity">
                  <span class="rs-row__name">{{ p.name }}</span>
                  <span class="rs-row__id">{{ p.publicId }}</span>
                  <span v-if="p.anonymous" class="rs-row__id">匿名</span>
                </div>
                <span class="rs-pill rs-pill--green">
                  <Wifi :size="12" aria-hidden="true" />
                  在线
                </span>
              </div>
              <dl class="rs-fields">
                <div class="rs-fields__item">
                  <dt>归属用户</dt>
                  <dd>{{ p.ownerUsername || (p.anonymous ? '匿名节点' : `#${p.ownerUserId}`) }}</dd>
                </div>
                <div class="rs-fields__item rs-fields__item--wide">
                  <dt>上报模型</dt>
                  <dd>{{ modelNames(p.models) }}</dd>
                </div>
                <div class="rs-fields__item">
                  <dt>并发</dt>
                  <dd class="mono">{{ p.maxConcurrency ?? '—' }}</dd>
                </div>
                <div class="rs-fields__item">
                  <dt>今日用量</dt>
                  <dd class="mono">{{ p.dailyUsed ?? 0 }} / {{ p.dailyJobLimit ?? '—' }}</dd>
                </div>
                <div class="rs-fields__item">
                  <dt>最近心跳</dt>
                  <dd class="mono">{{ formatTime(p.lastHeartbeatAt) }}</dd>
                </div>
              </dl>
            </div>
          </div>
          <p v-if="offlineProvidersCount > 0" class="rs-group__foot">
            另有 {{ offlineProvidersCount }} 台离线设备未展示（离线设备只在自己账号的「我的模型设备」中可见）。
          </p>
        </div>
      </section>

      <!-- 排队与运行中的请求 -->
      <section v-if="section === 'overview' || section === 'jobs'" class="rs-group">
        <div class="rs-group__head">
          <h2 class="rs-group__title">排队与运行中的请求</h2>
          <span class="rs-group__meta">{{ data.jobs.length }} 条</span>
        </div>
        <div class="rs-card">
          <div v-if="data.jobs.length === 0" class="rs-empty">
            <Activity :size="20" aria-hidden="true" />
            <span>当前无排队或运行中的作业</span>
          </div>
          <div v-else class="rs-list">
            <div v-for="j in data.jobs" :key="j.id" class="rs-row rs-row--stack">
              <div class="rs-row__caption">
                <div class="rs-row__identity">
                  <span class="rs-row__name">{{ j.kind || '—' }}</span>
                  <span class="rs-row__id">{{ j.publicId }}</span>
                </div>
                <span class="rs-pill" :class="j.status === 'running' ? 'rs-pill--green' : 'rs-pill--orange'">
                  {{ j.status === 'running' ? '运行中' : '排队中' }}
                </span>
              </div>
              <dl class="rs-fields">
                <div class="rs-fields__item">
                  <dt>用户</dt>
                  <dd>{{ j.username || `#${j.userId}` }}</dd>
                </div>
                <div class="rs-fields__item">
                  <dt>模型</dt>
                  <dd>{{ jobModel(j) }}</dd>
                </div>
                <div class="rs-fields__item">
                  <dt>节点</dt>
                  <dd>{{ j.providerId ? `#${j.providerId}` : (j.provider || '待分配') }}</dd>
                </div>
                <div class="rs-fields__item">
                  <dt>等待</dt>
                  <dd class="mono">{{ j.waitSeconds }}s</dd>
                </div>
                <div class="rs-fields__item">
                  <dt>创建时间</dt>
                  <dd class="mono">{{ formatTime(j.createdAt) }}</dd>
                </div>
              </dl>
            </div>
          </div>
        </div>
      </section>

      <!-- 模型请求分布 -->
      <section v-if="section === 'overview' || section === 'models'" class="rs-group">
        <div class="rs-group__head">
          <h2 class="rs-group__title">模型请求分布</h2>
          <span class="rs-group__meta">{{ data.models.length }} 个模型</span>
        </div>
        <div class="rs-card">
          <div v-if="data.models.length === 0" class="rs-empty">
            <Layers :size="20" aria-hidden="true" />
            <span>暂无算力账本记录</span>
          </div>
          <div v-else class="rs-list">
            <div v-for="m in data.models" :key="m.model" class="rs-row rs-row--stack">
              <div class="rs-row__caption">
                <span class="rs-row__name">{{ m.model }}</span>
                <span class="rs-row__metric mono">{{ m.requests }} 请求</span>
              </div>
              <dl class="rs-fields">
                <div class="rs-fields__item">
                  <dt>成功</dt>
                  <dd class="mono">{{ m.succeeded }}</dd>
                </div>
                <div class="rs-fields__item">
                  <dt>失败</dt>
                  <dd class="mono" :class="{ 'rs-text--danger': m.failed > 0 }">{{ m.failed }}</dd>
                </div>
                <div class="rs-fields__item">
                  <dt>平均耗时</dt>
                  <dd class="mono">{{ m.avgDurationMs }} ms</dd>
                </div>
                <div class="rs-fields__item">
                  <dt>算力</dt>
                  <dd class="mono">{{ m.credits }}</dd>
                </div>
              </dl>
            </div>
          </div>
        </div>
      </section>

      <section v-if="section === 'models'" class="rs-group">
        <div class="rs-group__head">
          <h2 class="rs-group__title">最近算力账本</h2>
          <span class="rs-group__meta">{{ data.recentLedger.length }} 条</span>
        </div>
        <div class="rs-card">
          <div v-if="data.recentLedger.length === 0" class="rs-empty">
            <Coins :size="20" aria-hidden="true" />
            <span>暂无记录</span>
          </div>
          <div v-else class="rs-list">
            <div v-for="l in data.recentLedger" :key="l.id" class="rs-row rs-row--stack">
              <div class="rs-row__caption">
                <span class="rs-row__name">{{ l.model || '—' }}</span>
                <span class="rs-pill" :class="l.status === 'succeeded' || l.status === 'ok' ? 'rs-pill--green' : l.status === 'failed' ? 'rs-pill--red' : 'rs-pill--gray'">
                  {{ l.status || '—' }}
                </span>
              </div>
              <dl class="rs-fields">
                <div class="rs-fields__item">
                  <dt>类型</dt>
                  <dd>{{ l.kind || '—' }}</dd>
                </div>
                <div class="rs-fields__item">
                  <dt>耗时</dt>
                  <dd class="mono">{{ l.durationMs }} ms</dd>
                </div>
                <div class="rs-fields__item">
                  <dt>算力</dt>
                  <dd class="mono">{{ l.credits }}</dd>
                </div>
                <div class="rs-fields__item">
                  <dt>时间</dt>
                  <dd class="mono">{{ formatTime(l.createdAt) }}</dd>
                </div>
              </dl>
            </div>
          </div>
        </div>
      </section>

      <!-- 积分与对账 -->
      <template v-if="section === 'credits'">
        <section class="rs-group">
          <div class="rs-group__head">
            <h2 class="rs-group__title">总量守恒对账</h2>
            <div class="rs-group__actions">
              <span
                v-if="creditOverview?.latest"
                class="rs-pill"
                :class="creditOverview.latest.status === 'ok' ? 'rs-pill--green' : 'rs-pill--red'"
              >
                <ShieldCheck :size="12" aria-hidden="true" />
                {{ creditOverview.latest.status === 'ok' ? '守恒正常' : '检测到异常' }}
              </span>
              <button v-if="canConfig" class="rs-btn rs-btn--tinted" type="button" :disabled="reconcileRunning" @click="doReconcile">
                {{ reconcileRunning ? '巡检中…' : '立即巡检' }}
              </button>
            </div>
          </div>
          <div class="rs-card rs-card--pad">
            <div v-if="creditOverview?.latest" class="rs-inline">
              <div class="rs-inline__item">
                <span class="rs-inline__k">快照</span>
                <span class="rs-inline__v mono">{{ formatTime(creditOverview.latest.checkedAt) }}</span>
              </div>
              <div class="rs-inline__item">
                <span class="rs-inline__k">账户</span>
                <span class="rs-inline__v mono">{{ creditOverview.latest.accountCount }}</span>
              </div>
              <div class="rs-inline__item">
                <span class="rs-inline__k">流水</span>
                <span class="rs-inline__v mono">{{ creditOverview.latest.ledgerCount }}</span>
              </div>
            </div>
            <p v-if="creditOverview?.latest" class="rs-note">
              守恒恒等式：总获取 + 总充值 + 总退费 − 总消耗 = 总余额；算力产出 / 任务消耗 ≤ 1（购买积分单独计算，不参与该比值）。
            </p>
            <div v-else class="rs-empty">
              <Scale :size="20" aria-hidden="true" />
              <span>暂无对账快照，巡检任务每小时自动执行一次</span>
            </div>
          </div>
        </section>

        <section v-if="canConfig && creditConfig" class="rs-group">
          <div class="rs-group__head">
            <h2 class="rs-group__title">积分规则配置</h2>
            <button class="rs-btn rs-btn--primary" type="button" :disabled="configSaving" @click="saveConfig">
              {{ configSaving ? '保存中…' : '保存配置' }}
            </button>
          </div>
          <div class="rs-card rs-card--pad">
            <p v-if="configMessage" class="rs-banner rs-banner--info">
              <Info :size="15" aria-hidden="true" />
              <span>{{ configMessage }}</span>
            </p>
            <p class="rs-note">
              每次获取 / 消耗，保存后立即生效。后台强制防倒挂：单任务收益 ≤ 预测基础消耗的一半，1 分钟算力收益 ≤ 单任务收益上限，搜索消耗 ≥ 预测消耗。
            </p>
            <div v-for="group in configGroups" :key="group.name" class="rs-config-group">
              <h3 class="rs-config-group__title">{{ group.name }}规则</h3>
              <div class="rs-config-grid">
                <label v-for="item in group.items" :key="item.key" class="rs-field">
                  <span class="rs-field__label">
                    {{ item.label }}
                    <em v-if="item.overridden" class="rs-field__mark">已自定义</em>
                  </span>
                  <span v-if="isToggleSpec(item)" class="rs-field__input">
                    <span class="rs-toggle">
                      <input
                        :id="`rs-cfg-${item.key}`"
                        type="checkbox"
                        :checked="Number(configDraft[item.key]) > 0"
                        @change="configDraft[item.key] = ($event.target as HTMLInputElement).checked ? 1 : 0"
                      />
                      <span>{{ Number(configDraft[item.key]) > 0 ? '已开启' : '已关闭' }}</span>
                    </span>
                  </span>
                  <span v-else class="rs-field__input">
                    <input
                      v-model.number="configDraft[item.key]"
                      class="rs-input mono"
                      type="number"
                      :min="item.min"
                      :max="item.max"
                      :step="item.step"
                    />
                    <span class="rs-field__unit">{{ item.unit }}</span>
                  </span>
                  <span class="rs-field__hint">{{ item.description }}（默认 {{ item.defaultValue }}，范围 {{ item.min }}~{{ item.max }}）</span>
                </label>
              </div>
            </div>
          </div>
        </section>

        <section v-if="canConfig" class="rs-group">
          <div class="rs-group__head">
            <h2 class="rs-group__title">用户积分充值</h2>
            <span class="rs-group__meta">唯一增发入口，单独计入购买池</span>
          </div>
          <div class="rs-card rs-card--pad rs-topup">
            <p v-if="topupMessage" class="rs-banner" :class="topupSuccess ? 'rs-banner--info' : 'rs-banner--error'">
              <component :is="topupSuccess ? Info : AlertTriangle" :size="15" aria-hidden="true" />
              <span>{{ topupMessage }}</span>
            </p>

            <!-- 第一步：按用户名 / 邮箱 / ID 搜索已注册用户 -->
            <div v-if="!topupSelectedUser" class="rs-topup__pick">
              <div class="rs-topup__search">
                <label class="rs-search rs-topup__search-field">
                  <span class="rs-field__label">搜索已注册用户</span>
                  <span class="rs-search__box">
                    <Search :size="15" aria-hidden="true" />
                    <input
                      v-model="topupKeyword"
                      class="rs-input rs-input--search"
                      type="text"
                      placeholder="用户名 / 邮箱 / 用户 ID"
                      autocomplete="off"
                      @keyup.enter="searchTopupUsers"
                    />
                  </span>
                </label>
                <button
                  class="rs-btn rs-btn--tinted rs-topup__search-btn"
                  type="button"
                  :disabled="topupSearching"
                  @click="searchTopupUsers"
                >
                  {{ topupSearching ? '搜索中…' : '搜索' }}
                </button>
              </div>
              <p v-if="topupSearchMessage" class="rs-muted rs-topup__hint">{{ topupSearchMessage }}</p>
              <div v-if="topupUserResults.length > 0" class="rs-picker" role="listbox" aria-label="匹配的注册用户">
                <button
                  v-for="u in topupUserResults"
                  :key="u.id"
                  class="rs-picker__item"
                  type="button"
                  role="option"
                  @click="selectTopupUser(u)"
                >
                  <span class="rs-picker__avatar" aria-hidden="true">{{ (u.username || '?').slice(0, 1).toUpperCase() }}</span>
                  <span class="rs-picker__main">
                    <span class="rs-picker__name">{{ u.username || `用户 #${u.id}` }}</span>
                    <span class="rs-picker__sub">{{ u.email || '未绑定邮箱' }} · #{{ u.id }}</span>
                  </span>
                  <span class="rs-picker__side">
                    <span class="rs-picker__balance mono">{{ fmtNum(u.balance) }} 积分</span>
                    <span v-if="u.status !== 1" class="rs-pill rs-pill--gray">已停用</span>
                  </span>
                </button>
              </div>
            </div>

            <!-- 第二步：确认已选用户并填写充值 -->
            <template v-else>
              <div class="rs-picked">
                <span class="rs-picker__avatar" aria-hidden="true">{{ (topupSelectedUser.username || '?').slice(0, 1).toUpperCase() }}</span>
                <span class="rs-picker__main">
                  <span class="rs-picker__name">{{ topupSelectedUser.username || `用户 #${topupSelectedUser.id}` }}</span>
                  <span class="rs-picker__sub">{{ topupSelectedUser.email || '未绑定邮箱' }} · #{{ topupSelectedUser.id }}</span>
                </span>
                <button class="rs-btn rs-btn--tinted rs-picked__change" type="button" @click="clearTopupUser">
                  <X :size="14" aria-hidden="true" />
                  更换用户
                </button>
              </div>
              <div class="rs-inline rs-topup__balance">
                <div class="rs-inline__item">
                  <span class="rs-inline__k">当前总余额</span>
                  <span class="rs-inline__v mono">{{ fmtNum(topupSelectedUser.balance) }}</span>
                </div>
                <div class="rs-inline__item">
                  <span class="rs-inline__k">算力池</span>
                  <span class="rs-inline__v mono">{{ fmtNum(topupSelectedUser.earnBalance) }}</span>
                </div>
                <div class="rs-inline__item">
                  <span class="rs-inline__k">购买池</span>
                  <span class="rs-inline__v mono">{{ fmtNum(topupSelectedUser.purchasedBalance) }}</span>
                </div>
              </div>
              <div class="rs-topup__form">
                <label class="rs-field rs-topup__amount">
                  <span class="rs-field__label">充值积分</span>
                  <input v-model.number="topupForm.amount" class="rs-input mono" type="number" min="0.01" step="0.01" placeholder="例如 100" />
                </label>
                <label class="rs-field rs-topup__note">
                  <span class="rs-field__label">备注</span>
                  <input v-model="topupForm.note" class="rs-input" type="text" placeholder="充值原因，写入审计日志" />
                </label>
                <button
                  class="rs-btn rs-btn--primary rs-topup__submit"
                  type="button"
                  :disabled="topupSaving || !(Number(topupForm.amount) > 0)"
                  @click="doTopup"
                >
                  {{ topupSaving ? '提交中…' : '确认充值' }}
                </button>
              </div>
            </template>
          </div>
        </section>

        <section v-if="canConfig" class="rs-group">
          <div class="rs-group__head">
            <h2 class="rs-group__title">全员一次性赠送</h2>
            <span class="rs-group__meta">全体正常用户 · 按批次码幂等 · 同步全屏公告</span>
          </div>
          <div class="rs-card rs-card--pad rs-topup">
            <p v-if="grantMessage" class="rs-banner" :class="grantSuccess ? 'rs-banner--info' : 'rs-banner--error'">
              <component :is="grantSuccess ? Info : AlertTriangle" :size="15" aria-hidden="true" />
              <span>{{ grantMessage }}</span>
            </p>
            <p class="rs-note">
              通过 <code>POST /admin/v1/retrosyn/credits/grant-all</code> 向全部 <strong>status=1</strong> 的注册用户每人赠送一次积分（计入购买池，写 <code>credit.grant_batch</code> 审计），并发布「积分到账」公告：通知中心站内信 + 用户端全屏弹窗（用户下次打开页面即可看到）。同一批次码重复提交不会重复到账。
            </p>
            <div class="rs-grant__form">
              <label class="rs-field rs-grant__amount">
                <span class="rs-field__label">每人赠送积分</span>
                <input v-model.number="grantForm.amount" class="rs-input mono" type="number" min="0.01" step="0.01" placeholder="例如 50" />
              </label>
              <label class="rs-field rs-grant__batch">
                <span class="rs-field__label">批次码</span>
                <input v-model="grantForm.batchId" class="rs-input mono" type="text" placeholder="留空自动生成，如 newyear-2027" autocomplete="off" />
              </label>
              <label class="rs-field rs-grant__note">
                <span class="rs-field__label">备注</span>
                <input v-model="grantForm.note" class="rs-input" type="text" placeholder="赠送原因，写入审计日志与公告" />
              </label>
              <button
                class="rs-btn rs-btn--primary rs-topup__submit"
                type="button"
                :disabled="grantSaving || !(Number(grantForm.amount) > 0)"
                @click="doGrantAll"
              >
                {{ grantSaving ? '发放中…' : '全员赠送' }}
              </button>
            </div>
            <label class="rs-grant__check">
              <input v-model="grantForm.notify" type="checkbox" />
              <span>同时发布全屏到账公告（通知中心站内信 + 用户端弹窗）</span>
            </label>
            <div v-if="grantResult" class="rs-inline rs-grant__result">
              <div class="rs-inline__item">
                <span class="rs-inline__k">批次</span>
                <span class="rs-inline__v mono">{{ grantResult.batchId }}</span>
              </div>
              <div class="rs-inline__item">
                <span class="rs-inline__k">每人</span>
                <span class="rs-inline__v mono">{{ fmtNum(grantResult.amount) }}</span>
              </div>
              <div class="rs-inline__item">
                <span class="rs-inline__k">覆盖用户</span>
                <span class="rs-inline__v mono">{{ grantResult.totalUsers }}</span>
              </div>
              <div class="rs-inline__item">
                <span class="rs-inline__k">成功 / 跳过 / 失败</span>
                <span class="rs-inline__v mono">{{ grantResult.granted }} / {{ grantResult.skipped }} / {{ grantResult.failed }}</span>
              </div>
            </div>
          </div>
        </section>

        <section class="rs-group">
          <div class="rs-group__head">
            <h2 class="rs-group__title">积分与派单审计日志</h2>
            <span class="rs-group__meta">{{ creditEvents.length }} 条事件 · 已隐藏每小时巡检</span>
          </div>
          <div class="rs-card">
            <div v-if="creditEvents.length === 0" class="rs-empty">
              <Activity :size="20" aria-hidden="true" />
              <span>暂无可展示的审计事件（每小时自动守恒巡检的快照不在此列出，见上方「总量守恒对账」）</span>
            </div>
            <div v-else class="rs-list">
              <div v-for="e in creditEvents" :key="e.publicId" class="rs-row rs-row--stack">
                <div class="rs-row__caption">
                  <span class="rs-row__name rs-mono-strong">{{ e.eventType }}</span>
                  <span
                    class="rs-pill"
                    :class="e.severity === 'error' ? 'rs-pill--red' : e.severity === 'warn' ? 'rs-pill--orange' : 'rs-pill--gray'"
                  >
                    {{ e.severity }}
                  </span>
                </div>
                <dl class="rs-fields">
                  <div class="rs-fields__item">
                    <dt>时间</dt>
                    <dd class="mono">{{ formatTime(e.createdAt) }}</dd>
                  </div>
                  <div class="rs-fields__item">
                    <dt>用户</dt>
                    <dd>{{ e.userId ?? '—' }}</dd>
                  </div>
                  <div class="rs-fields__item">
                    <dt>作业 / 节点</dt>
                    <dd class="mono">{{ e.jobPublicId || (e.providerId ? `#${e.providerId}` : '—') }}</dd>
                  </div>
                  <div class="rs-fields__item">
                    <dt>积分</dt>
                    <dd class="mono">{{ e.amount === null ? '—' : fmtNum(e.amount) }}</dd>
                  </div>
                  <div v-if="e.detail" class="rs-fields__item rs-fields__item--wide">
                    <dt>详情</dt>
                    <dd class="rs-fields__detail">{{ JSON.stringify(e.detail).slice(0, 160) }}</dd>
                  </div>
                </dl>
              </div>
            </div>
          </div>
        </section>
      </template>

      <!-- 问题反馈 -->
      <template v-if="section === 'feedback'">
        <section class="rs-group">
          <div class="rs-group__head">
            <h2 class="rs-group__title">问题反馈与异常上报</h2>
            <span class="rs-group__meta">{{ feedbackTotal }} 条</span>
          </div>
          <div class="rs-card rs-card--pad">
            <p class="rs-note">
              本机模型服务（retrosyn-infer）默认始终开启异常自动上报与匿名存在上报；用户提交的问题反馈也会出现在这里。只读查看，不在这里修改或删除。
            </p>
            <div class="rs-seg rs-seg--filter" aria-label="问题类型筛选">
              <button
                class="rs-seg__btn"
                :class="{ 'rs-seg__btn--active': feedbackFilter.kind === 'feedback' }"
                type="button"
                @click="feedbackFilter.kind = 'feedback'; loadFeedback()"
              >
                问题反馈 ({{ feedbackCounts.feedback }})
              </button>
              <button
                class="rs-seg__btn"
                :class="{ 'rs-seg__btn--active': feedbackFilter.kind === 'error' }"
                type="button"
                @click="feedbackFilter.kind = 'error'; loadFeedback()"
              >
                异常 ({{ feedbackCounts.error }})
              </button>
              <button
                class="rs-seg__btn"
                :class="{ 'rs-seg__btn--active': feedbackFilter.kind === 'crash' }"
                type="button"
                @click="feedbackFilter.kind = 'crash'; loadFeedback()"
              >
                崩溃 ({{ feedbackCounts.crash }})
              </button>
              <button
                class="rs-seg__btn"
                :class="{ 'rs-seg__btn--active': feedbackFilter.kind === '' }"
                type="button"
                @click="feedbackFilter.kind = ''; loadFeedback()"
              >
                全部
              </button>
            </div>
            <div class="rs-filter-grid">
              <label class="rs-search">
                <span class="rs-field__label">设备码</span>
                <span class="rs-search__box">
                  <Search :size="15" aria-hidden="true" />
                  <input
                    v-model="feedbackFilter.deviceCode"
                    class="rs-input rs-input--search"
                    type="text"
                    placeholder="RS-XXXX-XXXX-XXXX（可只填前几位）"
                    @keyup.enter="loadFeedback"
                  />
                </span>
              </label>
              <label class="rs-search">
                <span class="rs-field__label">内容关键词</span>
                <span class="rs-search__box">
                  <Search :size="15" aria-hidden="true" />
                  <input
                    v-model="feedbackFilter.keyword"
                    class="rs-input rs-input--search"
                    type="text"
                    placeholder="按问题描述搜索"
                    @keyup.enter="loadFeedback"
                  />
                </span>
              </label>
              <button class="rs-btn rs-btn--primary rs-filter-grid__submit" type="button" :disabled="feedbackLoading" @click="loadFeedback">
                {{ feedbackLoading ? '查询中…' : '查询' }}
              </button>
            </div>
          </div>
        </section>

        <p v-if="feedbackMessage" class="rs-banner rs-banner--error">
          <AlertTriangle :size="15" aria-hidden="true" />
          <span>{{ feedbackMessage }}</span>
        </p>

        <section class="rs-group">
          <div class="rs-card">
            <div v-if="feedbackList.length === 0" class="rs-empty">
              <MessageSquare :size="20" aria-hidden="true" />
              <span>{{ feedbackLoading ? '加载中…' : '暂无记录。用户在账号与反馈中提交问题后，会自动出现在这里。' }}</span>
            </div>
            <div v-else class="rs-list">
              <template v-for="f in feedbackList" :key="f.id">
                <div class="rs-row rs-row--stack">
                  <div class="rs-row__caption">
                    <span class="rs-pill" :class="f.kind === 'feedback' ? 'rs-pill--green' : (f.kind === 'crash' ? 'rs-pill--red' : 'rs-pill--orange')">
                      <component :is="f.kind === 'feedback' ? MessageSquare : Bug" :size="12" aria-hidden="true" />
                      {{ feedbackKindLabel(f.kind) }}
                    </span>
                    <span class="rs-row__time mono">{{ formatTime(f.created_at) }}</span>
                  </div>
                  <p class="rs-row__message">{{ f.message }}</p>
                  <div v-if="f.extras?.source" class="rs-row__sub">
                    来源：{{ f.extras.source }}<span v-if="f.extras?.node_name"> · 节点 {{ f.extras.node_name }}</span>
                  </div>
                  <dl class="rs-fields">
                    <div class="rs-fields__item">
                      <dt>设备码</dt>
                      <dd class="mono">{{ f.device_code || '—' }}</dd>
                    </div>
                    <div class="rs-fields__item">
                      <dt>版本</dt>
                      <dd class="mono">{{ f.version || '—' }}</dd>
                    </div>
                    <div class="rs-fields__item rs-fields__item--wide">
                      <dt>环境</dt>
                      <dd>{{ platformText(f.platform) }}</dd>
                    </div>
                  </dl>
                  <button class="rs-link" type="button" :aria-expanded="!!feedbackExpanded[f.id]" @click="toggleFeedbackRow(f.id)">
                    {{ feedbackExpanded[f.id] ? '收起详情' : '展开详情' }}
                    <ChevronDown :size="15" :class="{ 'rs-chevron--open': feedbackExpanded[f.id] }" aria-hidden="true" />
                  </button>
                  <div v-if="feedbackExpanded[f.id]" class="rs-detail">
                    <div v-if="f.stack" class="rs-detail-block">
                      <div class="rs-detail-title">堆栈</div>
                      <pre class="rs-pre">{{ f.stack }}</pre>
                    </div>
                    <div v-if="f.recent_errors.length" class="rs-detail-block">
                      <div class="rs-detail-title">最近错误（本机事件日志）</div>
                      <ul class="rs-detail-list">
                        <li v-for="(e, idx) in f.recent_errors" :key="idx">
                          <span class="rs-muted">[{{ e.level || 'info' }}]</span>
                          {{ e.source ? `(${e.source}) ` : '' }}{{ e.message || '' }}
                        </li>
                      </ul>
                    </div>
                    <div v-if="f.extras && Object.keys(f.extras).length" class="rs-detail-block">
                      <div class="rs-detail-title">附加信息</div>
                      <div class="rs-detail-kv">
                        <span v-for="(v, k) in f.extras" :key="k" class="rs-kv">
                          <em>{{ k }}</em>：{{ v }}
                        </span>
                      </div>
                    </div>
                    <div
                      v-if="!f.stack && !f.recent_errors.length && !(f.extras && Object.keys(f.extras).length)"
                      class="rs-muted"
                    >
                      无更多附带信息（仅问题描述与设备信息）。
                    </div>
                  </div>
                </div>
              </template>
            </div>
          </div>
          <p v-if="feedbackTotal > feedbackList.length" class="rs-group__foot">
            共 {{ feedbackTotal }} 条，当前显示最近 {{ feedbackList.length }} 条（可按设备码或关键词缩小范围）。
          </p>
        </section>
      </template>
    </template>

    <div v-else-if="!errorMessage" class="rs-loading">
      <RefreshCw :size="16" class="rs-spin" aria-hidden="true" />
      <span>加载中…</span>
    </div>
    </div>
  </Teleport>
</template>

<style scoped>
/* ─────────────────────────────────────────────────────────────
   iOS 风格控制台
   色值全部来自主题令牌（--mauth-*）与 --e1 / --e2 阴影；
   蓝（--mauth-primary）仅用于主按钮、焦点环与分段选中态。
   ───────────────────────────────────────────────────────────── */

.rs-console {
  display: flex;
  flex-direction: column;
  gap: 20px;
  padding: 2px 2px 36px;
  color: var(--mauth-text);
  /* iOS 系统字体栈：正文跟随系统，数字等宽 */
  font-family: -apple-system, BlinkMacSystemFont, 'SF Pro Text', 'SF Pro Display', 'PingFang SC',
    'Helvetica Neue', 'Noto Sans SC', sans-serif;
  -webkit-font-smoothing: antialiased;
}

/* 全屏展示：贴到 body 铺满视口，内部滚动；层级高于弹窗，Esc 或再次点击按钮退出 */
.rs-console--full {
  position: fixed;
  inset: 0;
  z-index: 1500;
  max-height: 100vh;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 20px clamp(16px, 4vw, 48px) 48px;
  background: var(--mauth-bg);
  box-sizing: border-box;
}

/* 关键修复：.rs-console 是列向 flex，全屏后受 max-height 约束；
   内容高于视口时直接子项默认 flex-shrink:1 会被整体压扁（导航分段条、标题区被裁切）。
   全屏内所有直接子项禁止收缩，由容器自身滚动。 */
.rs-console--full > * {
  flex: 0 0 auto;
}

.rs-console--full .rs-head {
  padding-top: 2px;
}

/* 分段导航在全屏下保持单行高度，并允许横向滚动而不纵向压缩 */
.rs-console--full .rs-seg--nav {
  height: auto;
  min-height: 38px;
  flex-shrink: 0;
}

/* ── 大标题区 ───────────────────────────────────────────────── */
.rs-head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px;
  padding: 4px 2px 0;
}

.rs-head__eyebrow {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.16em;
  color: var(--mauth-text-faint);
}

.rs-head__title {
  margin: 4px 0 0;
  font-size: 30px;
  font-weight: 700;
  letter-spacing: -0.03em;
  line-height: 1.12;
  color: var(--mauth-text);
}

.rs-head__desc {
  margin: 6px 0 0;
  font-size: 14px;
  color: var(--mauth-text-soft);
}

.rs-head__actions {
  display: flex;
  align-items: center;
  gap: 10px;
}

.rs-head__time {
  font-size: 12px;
  color: var(--mauth-text-faint);
  font-variant-numeric: tabular-nums;
}

/* iOS 圆形工具按钮：浅灰玻璃底 + 发丝边 */
.rs-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  border: 1px solid var(--mauth-border);
  border-radius: 999px;
  background: var(--mauth-surface);
  color: var(--mauth-text-mid);
  cursor: pointer;
  box-shadow: var(--e1);
  transition:
    background 0.16s var(--ease),
    color 0.16s var(--ease),
    transform 0.12s var(--ease);
}

.rs-icon-btn:hover {
  background: var(--mauth-hover);
  color: var(--mauth-text);
}

.rs-icon-btn:active {
  transform: scale(0.96);
}

.rs-icon-btn:focus-visible {
  outline: none;
  box-shadow: 0 0 0 3px var(--mauth-primary-soft);
}

.rs-icon-btn:disabled {
  opacity: 0.55;
  cursor: default;
}

.rs-spin {
  animation: rs-rotate 0.9s linear infinite;
}

@keyframes rs-rotate {
  to {
    transform: rotate(360deg);
  }
}

/* ── 分段控件（Segmented Control） ─────────────────────────── */
.rs-seg {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  max-width: 100%;
  padding: 3px;
  border-radius: 11px;
  background: color-mix(in srgb, var(--mauth-text) 6%, var(--mauth-bg));
  overflow-x: auto;
  scrollbar-width: none;
}

.rs-seg::-webkit-scrollbar {
  display: none;
}

.rs-seg--nav {
  align-self: flex-start;
}

.rs-seg__btn {
  position: relative;
  flex: none;
  height: 32px;
  padding: 0 14px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--mauth-text-mid);
  font-size: 13px;
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
  transition:
    background 0.18s var(--ease),
    color 0.18s var(--ease),
    box-shadow 0.18s var(--ease);
}

.rs-seg__btn:hover {
  color: var(--mauth-text);
}

.rs-seg__btn--active {
  background: var(--mauth-surface);
  color: var(--mauth-text);
  font-weight: 600;
  box-shadow:
    0 1px 2px color-mix(in srgb, var(--mauth-text) 12%, transparent),
    0 0 0 0.5px color-mix(in srgb, var(--mauth-text) 6%, transparent);
}

.rs-seg--filter {
  margin-bottom: 14px;
}

/* ── 提示条 ─────────────────────────────────────────────────── */
.rs-banner {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin: 0;
  padding: 11px 14px;
  border-radius: 12px;
  font-size: 13px;
  line-height: 1.5;
}

.rs-banner--error {
  border: 1px solid color-mix(in srgb, var(--mauth-danger) 30%, transparent);
  background: var(--mauth-danger-soft);
  color: var(--mauth-danger);
}

.rs-banner--info {
  border: 1px solid color-mix(in srgb, var(--mauth-success) 28%, transparent);
  background: var(--mauth-success-soft);
  color: var(--mauth-text);
}

.rs-banner svg {
  flex: none;
  margin-top: 2px;
}

/* ── 读数瓷砖 ───────────────────────────────────────────────── */
.rs-tiles {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(164px, 1fr));
  gap: 12px;
}

.rs-tile {
  padding: 14px 16px 15px;
  border: 1px solid var(--mauth-border);
  border-radius: 18px;
  background: var(--mauth-surface);
  box-shadow: var(--e1);
  transition:
    box-shadow 0.2s var(--ease),
    transform 0.2s var(--ease);
}

.rs-tile:hover {
  box-shadow: var(--e1-lift);
  transform: translateY(-1px);
}

.rs-tile__top {
  display: flex;
  align-items: center;
  gap: 8px;
}

.rs-glyph {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border-radius: 8px;
  flex: none;
}

/* 图标底色只用中性墨阶与语义色（成功 / 警告 / 危险），不引入主色文字 */
.rs-glyph--ink {
  background: color-mix(in srgb, var(--mauth-text) 7%, transparent);
  color: var(--mauth-text-mid);
}

.rs-glyph--green {
  background: var(--mauth-success-soft);
  color: var(--mauth-success);
}

.rs-glyph--orange {
  background: var(--mauth-warning-soft);
  color: var(--mauth-warning);
}

.rs-glyph--red {
  background: var(--mauth-danger-soft);
  color: var(--mauth-danger);
}

.rs-tile__label {
  font-size: 12px;
  font-weight: 500;
  color: var(--mauth-text-soft);
  letter-spacing: 0.01em;
}

.rs-tile__value {
  margin: 10px 0 2px;
  font-size: 28px;
  font-weight: 700;
  line-height: 1.05;
  letter-spacing: -0.03em;
  font-variant-numeric: tabular-nums;
  color: var(--mauth-text);
}

.rs-tile__sub {
  font-size: 12px;
  line-height: 1.4;
  color: var(--mauth-text-soft);
}

/* ── 分组（Inset Grouped） ─────────────────────────────────── */
.rs-group {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.rs-group__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 0 14px;
}

.rs-group__title {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
  letter-spacing: -0.01em;
  color: var(--mauth-text);
}

.rs-group__meta {
  font-size: 12px;
  color: var(--mauth-text-soft);
  font-variant-numeric: tabular-nums;
}

.rs-group__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.rs-group__foot {
  margin: 0;
  padding: 0 14px;
  font-size: 12px;
  color: var(--mauth-text-soft);
}

/* ── 卡片 ───────────────────────────────────────────────────── */
.rs-card {
  border: 1px solid var(--mauth-border);
  border-radius: 18px;
  background: var(--mauth-surface);
  box-shadow: var(--e1);
  overflow: hidden;
}

.rs-card--pad {
  padding: 16px;
  overflow: visible;
}

/* ── 行（Grouped List Row） ─────────────────────────────────── */
.rs-list {
  display: flex;
  flex-direction: column;
}

.rs-row {
  padding: 14px 16px;
  border-bottom: 1px solid color-mix(in srgb, var(--mauth-border) 82%, transparent);
}

.rs-row:last-child {
  border-bottom: 0;
}

.rs-row__caption {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.rs-row__identity {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.rs-row__name {
  font-size: 15px;
  font-weight: 600;
  letter-spacing: -0.01em;
  color: var(--mauth-text);
  overflow-wrap: anywhere;
}

.rs-row__id {
  font-size: 11.5px;
  font-family: var(--font-mono);
  color: var(--mauth-text-faint);
  overflow-wrap: anywhere;
}

.rs-row__metric {
  font-size: 13px;
  color: var(--mauth-text-mid);
}

.rs-row__time {
  font-size: 12px;
  color: var(--mauth-text-faint);
}

.rs-row__message {
  margin: 10px 0 0;
  font-size: 14px;
  line-height: 1.55;
  color: var(--mauth-text);
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}

.rs-row__sub {
  margin-top: 4px;
  font-size: 12px;
  color: var(--mauth-text-soft);
}

/* 字段栅格：浅灰底圆角小格（iOS 表单的「值区」） */
.rs-fields {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(128px, 1fr));
  gap: 8px 16px;
  margin: 12px 0 0;
}

.rs-fields__item {
  min-width: 0;
}

.rs-fields__item--wide {
  grid-column: span 2;
}

.rs-fields__item dt {
  font-size: 11px;
  font-weight: 500;
  letter-spacing: 0.04em;
  color: var(--mauth-text-faint);
  text-transform: uppercase;
}

.rs-fields__item dd {
  margin: 3px 0 0;
  font-size: 13px;
  line-height: 1.45;
  color: var(--mauth-text);
  overflow-wrap: anywhere;
}

.rs-fields__detail {
  font-size: 12px;
  font-family: var(--font-mono);
  color: var(--mauth-text-soft);
}

/* ── 系统色胶囊 ─────────────────────────────────────────────── */
.rs-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 24px;
  padding: 0 9px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  line-height: 1;
  white-space: nowrap;
}

.rs-pill--green {
  background: var(--mauth-success-soft);
  color: var(--mauth-success);
}

.rs-pill--orange {
  background: var(--mauth-warning-soft);
  color: var(--mauth-warning);
}

.rs-pill--red {
  background: var(--mauth-danger-soft);
  color: var(--mauth-danger);
}

.rs-pill--gray {
  background: color-mix(in srgb, var(--mauth-text) 6%, transparent);
  color: var(--mauth-text-mid);
}

/* ── 按钮 ───────────────────────────────────────────────────── */
.rs-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 34px;
  padding: 0 14px;
  border: 1px solid var(--mauth-border-strong);
  border-radius: 10px;
  background: var(--mauth-surface);
  color: var(--mauth-text);
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition:
    background 0.16s var(--ease),
    border-color 0.16s var(--ease),
    transform 0.1s var(--ease),
    box-shadow 0.18s var(--ease);
}

.rs-btn:hover {
  background: var(--mauth-hover);
}

.rs-btn:active {
  transform: scale(0.98);
}

.rs-btn:focus-visible {
  outline: none;
  border-color: var(--mauth-primary);
  box-shadow: 0 0 0 3px var(--mauth-primary-soft);
}

.rs-btn:disabled {
  opacity: 0.5;
  cursor: default;
}

.rs-btn--primary {
  border-color: var(--mauth-primary);
  background: var(--mauth-primary);
  color: var(--mauth-on-primary);
  font-weight: 600;
  box-shadow: 0 1px 2px color-mix(in srgb, var(--mauth-primary) 34%, transparent);
}

.rs-btn--primary:hover {
  border-color: var(--mauth-primary-hover);
  background: var(--mauth-primary-hover);
}

/* iOS 浅色 tinted 按钮：灰色浅底 + 深墨文字（不染蓝） */
.rs-btn--tinted {
  border-color: transparent;
  background: color-mix(in srgb, var(--mauth-text) 7%, transparent);
  color: var(--mauth-text);
  font-weight: 600;
}

.rs-btn--tinted:hover {
  background: color-mix(in srgb, var(--mauth-text) 11%, transparent);
}

/* 行内文字按钮：纯文字无底，用于「展开详情」（深墨文字 + 图标，不染蓝） */
.rs-link {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  margin-top: 10px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--mauth-text-mid);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}

.rs-link:hover {
  color: var(--mauth-text);
}

.rs-link svg {
  transition: transform 0.18s var(--ease);
}

.rs-chevron--open {
  transform: rotate(180deg);
}

/* ── 空态 / 加载 ────────────────────────────────────────────── */
.rs-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 34px 16px;
  color: var(--mauth-text-soft);
  font-size: 13px;
  text-align: center;
}

.rs-empty svg {
  color: var(--mauth-text-faint);
}

.rs-loading {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 48px 16px;
  color: var(--mauth-text-soft);
  font-size: 13px;
}

/* ── 文本工具 ───────────────────────────────────────────────── */
.rs-muted {
  color: var(--mauth-text-soft);
  font-size: 12px;
}

.rs-mono-strong {
  font-family: var(--font-mono);
  font-size: 13px;
  font-weight: 600;
  letter-spacing: -0.01em;
}

.mono {
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
}

.rs-text--danger {
  color: var(--mauth-danger);
  font-weight: 600;
}

.rs-note {
  margin: 0 0 12px;
  font-size: 12.5px;
  line-height: 1.6;
  color: var(--mauth-text-soft);
}

/* ── 内联读数（对账快照） ──────────────────────────────────── */
.rs-inline {
  display: flex;
  flex-wrap: wrap;
  gap: 10px 28px;
  margin-bottom: 12px;
}

.rs-inline__item {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.rs-inline__k {
  font-size: 11px;
  letter-spacing: 0.04em;
  color: var(--mauth-text-faint);
  text-transform: uppercase;
}

.rs-inline__v {
  font-size: 14px;
  font-weight: 600;
  color: var(--mauth-text);
}

/* ── 表单 ───────────────────────────────────────────────────── */
.rs-config-group {
  margin-top: 16px;
  padding-top: 14px;
  border-top: 1px solid var(--mauth-border);
}

.rs-config-group:first-of-type {
  border-top: 0;
  padding-top: 4px;
  margin-top: 4px;
}

.rs-config-group__title {
  margin: 0 0 10px;
  font-size: 13px;
  font-weight: 600;
  color: var(--mauth-text);
}

.rs-config-grid,
.rs-form-inline,
.rs-filter-grid {
  display: grid;
  gap: 12px;
}

.rs-config-grid {
  grid-template-columns: repeat(auto-fit, minmax(250px, 1fr));
}

.rs-form-inline {
  grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
  align-items: end;
}

.rs-filter-grid {
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  align-items: end;
}

.rs-field {
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
}

.rs-field--grow {
  grid-column: 1 / -1;
}

.rs-field__label {
  font-size: 12px;
  font-weight: 500;
  color: var(--mauth-text-soft);
}

.rs-field__mark {
  margin-left: 6px;
  font-style: normal;
  font-size: 11px;
  font-weight: 600;
  color: var(--mauth-warning);
}

.rs-field__input {
  display: flex;
  align-items: center;
  gap: 6px;
}

.rs-field__unit {
  font-size: 11px;
  color: var(--mauth-text-faint);
  white-space: nowrap;
}

.rs-field__hint {
  font-size: 11.5px;
  line-height: 1.45;
  color: var(--mauth-text-faint);
}

.rs-input {
  width: 100%;
  height: 36px;
  padding: 0 12px;
  border: 1px solid var(--mauth-border-strong);
  border-radius: 10px;
  background: var(--mauth-surface-2);
  color: var(--mauth-text);
  font: inherit;
  font-size: 14px;
  transition:
    border-color 0.16s var(--ease),
    background 0.16s var(--ease),
    box-shadow 0.16s var(--ease);
}

.rs-input:hover {
  border-color: color-mix(in srgb, var(--mauth-border-strong) 45%, var(--mauth-text-faint));
}

.rs-input:focus {
  border-color: var(--mauth-primary);
  background: var(--mauth-surface);
  outline: none;
  box-shadow: 0 0 0 3px var(--mauth-primary-soft);
}

.rs-input::placeholder {
  color: var(--mauth-text-faint);
  opacity: 1;
}

/* iOS 搜索框：圆角胶囊 + 内置放大镜 */
.rs-search {
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
}

.rs-search__box {
  position: relative;
  display: flex;
  align-items: center;
}

.rs-search__box svg {
  position: absolute;
  left: 11px;
  color: var(--mauth-text-faint);
  pointer-events: none;
}

.rs-input--search {
  padding-left: 34px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--mauth-text) 5%, var(--mauth-surface));
}

.rs-form-inline__submit,
.rs-filter-grid__submit {
  justify-self: start;
}

/* ── 充值选人（搜索已注册用户 → 确认 → 充值）──────────────── */
.rs-topup {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.rs-topup__pick {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.rs-topup__search {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 10px;
}

.rs-topup__search-field {
  flex: 1 1 240px;
}

.rs-topup__search-btn {
  height: 36px;
  flex: none;
}

.rs-topup__hint {
  margin: 0;
}

/* iOS 列表选择器：圆角卡片 + 发丝线分隔 */
.rs-picker {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-sm, 12px);
  background: var(--mauth-surface-2);
  overflow: hidden;
}

.rs-picker__item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 10px 12px;
  border: 0;
  border-bottom: 1px solid color-mix(in srgb, var(--mauth-border) 82%, transparent);
  background: transparent;
  color: var(--mauth-text);
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: background 0.16s var(--ease);
}

.rs-picker__item:last-child {
  border-bottom: 0;
}

.rs-picker__item:hover {
  background: var(--mauth-hover);
}

.rs-picker__avatar {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 32px;
  height: 32px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--mauth-text) 8%, transparent);
  color: var(--mauth-text-mid);
  font-size: 13px;
  font-weight: 600;
}

.rs-picker__main {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.rs-picker__name {
  font-size: 14px;
  font-weight: 600;
  color: var(--mauth-text);
  overflow-wrap: anywhere;
}

.rs-picker__sub {
  font-size: 12px;
  color: var(--mauth-text-soft);
  overflow-wrap: anywhere;
}

.rs-picker__side {
  display: flex;
  flex: none;
  flex-direction: column;
  align-items: flex-end;
  gap: 3px;
}

.rs-picker__balance {
  font-size: 12.5px;
  color: var(--mauth-text-mid);
  white-space: nowrap;
}

.rs-picked {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-sm, 12px);
  background: var(--mauth-surface-2);
}

.rs-picked__change {
  flex: none;
  height: 30px;
  padding: 0 10px;
  font-size: 12.5px;
}

.rs-topup__form {
  display: grid;
  grid-template-columns: minmax(120px, 160px) minmax(180px, 1fr) auto;
  gap: 10px;
  align-items: end;
}

.rs-topup__submit {
  height: 36px;
}

/* ── 全员一次性赠送 ─────────────────────────────────────────── */
.rs-grant__form {
  display: grid;
  grid-template-columns: minmax(120px, 160px) minmax(160px, 1fr) minmax(180px, 1.2fr) auto;
  gap: 10px;
  align-items: end;
}

.rs-grant__check {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin-top: 12px;
  font-size: 13px;
  color: var(--mauth-text-mid);
  cursor: pointer;
}

.rs-grant__check input {
  width: 15px;
  height: 15px;
  accent-color: var(--mauth-accent, #0a84ff);
}

/* 0/1 开关型配置项（如注册赠送开关） */
.rs-toggle {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  height: 36px;
  padding: 0 12px;
  border: 1px solid var(--mauth-border-strong);
  border-radius: 10px;
  background: var(--mauth-surface-2);
  color: var(--mauth-text-mid);
  font-size: 13px;
  cursor: pointer;
  user-select: none;
}

.rs-toggle input {
  width: 16px;
  height: 16px;
  accent-color: var(--mauth-accent, #0a84ff);
  cursor: pointer;
}

.rs-grant__result {
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px solid var(--mauth-border);
}

/* ── 反馈详情展开 ───────────────────────────────────────────── */
.rs-detail {
  margin-top: 12px;
  padding: 14px;
  border: 1px solid var(--mauth-border);
  border-radius: 12px;
  background: var(--mauth-surface-2);
}

.rs-detail-block + .rs-detail-block {
  margin-top: 12px;
}

.rs-detail-title {
  margin-bottom: 6px;
  font-size: 12px;
  font-weight: 600;
  color: var(--mauth-text-mid);
}

.rs-pre {
  margin: 0;
  max-height: 260px;
  overflow: auto;
  padding: 12px;
  border: 1px solid var(--mauth-border);
  border-radius: 10px;
  background: var(--mauth-surface);
  color: var(--mauth-text);
  font-family: var(--font-mono);
  font-size: 12px;
  line-height: 1.55;
  white-space: pre-wrap;
  word-break: break-word;
}

.rs-detail-list {
  margin: 0;
  padding-left: 18px;
  font-size: 12px;
  line-height: 1.7;
  color: var(--mauth-text);
}

.rs-detail-kv {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 16px;
  font-size: 12px;
}

.rs-kv em {
  font-style: normal;
  color: var(--mauth-text-soft);
}

/* ── 响应式：窄屏（iPhone 尺寸）───────────────────────────── */
@media (max-width: 820px) {
  .rs-console {
    gap: 16px;
    padding-bottom: 28px;
  }

  .rs-head__title {
    font-size: 26px;
  }

  .rs-tiles {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
  }

  .rs-tile {
    padding: 12px 13px;
    border-radius: 16px;
  }

  .rs-tile__value {
    font-size: 24px;
  }

  .rs-seg--nav {
    align-self: stretch;
    width: 100%;
  }

  .rs-row {
    padding: 12px 14px;
  }

  .rs-fields {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .rs-fields__item--wide {
    grid-column: 1 / -1;
  }

  .rs-form-inline,
  .rs-filter-grid {
    grid-template-columns: 1fr;
  }

  .rs-topup__form {
    grid-template-columns: 1fr;
  }

  .rs-grant__form {
    grid-template-columns: 1fr;
  }

  .rs-topup__search-btn,
  .rs-topup__submit {
    width: 100%;
  }

  .rs-picked {
    flex-wrap: wrap;
  }

  .rs-form-inline__submit,
  .rs-filter-grid__submit {
    width: 100%;
  }
}

@media (max-width: 460px) {
  .rs-tiles {
    grid-template-columns: 1fr;
  }
}

/* 深色模式：卡片靠描边与微亮表面区分，阴影减弱（iOS 深色分组列表） */
.dark .rs-tile,
.dark .rs-card {
  background: var(--mauth-surface);
  box-shadow: none;
}

.dark .rs-seg {
  background: color-mix(in srgb, var(--mauth-text) 8%, var(--mauth-bg));
}

.dark .rs-seg__btn--active {
  background: color-mix(in srgb, var(--mauth-text) 14%, var(--mauth-surface));
}

.dark .rs-input {
  background: var(--mauth-surface);
}
</style>

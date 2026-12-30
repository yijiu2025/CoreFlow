<script setup lang="ts">
/**
 * RetroSyn 专有管理界面（可插拔应用面板，构建进 scaffold，不独立部署）
 *
 * 入口：应用管理 → RetroSyn 应用详情 → 应用入口「RetroSyn 管理」。
 * 权限码：retrosyn:admin:read（只读）、retrosyn:admin:config（积分配置 / 充值 / 公告）。
 * 不换签、不嵌 iframe、不另起端口；数据来自用户自建 retrosyn-infer 节点的上报。
 *
 * @author yijiu2025
 * @since 2026-12-26
 */
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { RefreshCw } from 'lucide-vue-next';
import {
  fetchAnnouncements,
  fetchCreditConfig,
  fetchCreditEvents,
  fetchCreditOverview,
  fetchNoticeChannels,
  fetchRetrosynAccess,
  fetchRetrosynFeedback,
  fetchRetrosynOverview,
  publishAnnouncement,
  revokeAnnouncement,
  runCreditReconcile,
  saveCreditConfig,
  topupUserCredit,
  type AccessInfo,
  type Announcement,
  type AnnouncementInput,
  type CreditConfigDetail,
  type CreditEvent,
  type CreditOverview,
  type NoticeChannel,
  type RetrosynFeedbackItem,
  type RetrosynOverview
} from './api';

const route = useRoute();
const router = useRouter();

const SECTIONS = [
  { key: 'overview', label: '总览' },
  { key: 'providers', label: '注册节点' },
  { key: 'jobs', label: '排队与运行' },
  { key: 'models', label: '模型与账本' },
  { key: 'credits', label: '积分与对账' },
  { key: 'announcements', label: '公告与通知' },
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
const topupForm = reactive({ userId: 0, amount: 0, note: '' });
const topupMessage = ref('');
const topupSaving = ref(false);

const announcementList = ref<Announcement[]>([]);
const noticeChannels = ref<NoticeChannel[]>([]);
const announceForm = reactive({
  title: '',
  content: '',
  level: 'info',
  channels: ['inapp'] as string[],
  tier: 'normal',
  audience: 'all',
  userIds: '',
  startAt: '',
  endAt: ''
});
const announceSaving = ref(false);
const announceMessage = ref('');

const feedbackList = ref<RetrosynFeedbackItem[]>([]);
const feedbackTotal = ref(0);
const feedbackCounts = reactive({ feedback: 0, error: 0, crash: 0 });
const feedbackFilter = reactive({ kind: 'feedback', deviceCode: '', keyword: '' });
const feedbackLoading = ref(false);
const feedbackMessage = ref('');
const feedbackExpanded = ref<Record<string, boolean>>({});
const tierLabels: Record<string, string> = {
  normal: '普通提醒（角标 + 站内）',
  critical: '必达（不受偏好与免打扰限制）',
  popup: '强制弹窗（全屏遮罩，必须确认）'
};
const levelLabels: Record<string, string> = {
  info: '信息',
  success: '成功',
  warning: '警告',
  danger: '重要'
};
const tierShort: Record<string, string> = {
  normal: '普通',
  critical: '必达',
  popup: '强制弹窗'
};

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
  return models
    .map(m => {
      if (typeof m === 'string') return m;
      const obj = m as { name?: string; model?: string; id?: string };
      return obj?.name || obj?.model || obj?.id || '';
    })
    .filter(Boolean)
    .join(', ') || '未上报';
}

function jobModel(row: { params: Record<string, unknown>; kind: string | null }): string {
  const p = row.params || {};
  return String(p.model || p.model_name || p.modelName || row.kind || '—');
}

function syncConfigDraft(detail: CreditConfigDetail): void {
  for (const item of detail.spec) configDraft[item.key] = item.value;
}

async function loadCredits(): Promise<void> {
  try {
    const [overview, events] = await Promise.all([
      fetchCreditOverview(),
      fetchCreditEvents({ limit: 60 })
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

async function loadAnnouncements(): Promise<void> {
  try {
    const [res, channels] = await Promise.all([fetchAnnouncements(), fetchNoticeChannels()]);
    announcementList.value = res.items || [];
    noticeChannels.value = channels.channels || [];
  } catch (err) {
    if (!errorMessage.value) errorMessage.value = err instanceof Error ? err.message : '公告加载失败';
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
    if (canConfig.value || section.value === 'announcements') await loadAnnouncements();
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

async function doTopup(): Promise<void> {
  topupSaving.value = true;
  topupMessage.value = '';
  try {
    await topupUserCredit({ userId: Number(topupForm.userId), amount: Number(topupForm.amount), note: topupForm.note });
    topupMessage.value = '充值成功（已计入购买池）';
    topupForm.note = '';
    await loadCredits();
  } catch (err) {
    topupMessage.value = err instanceof Error ? err.message : '充值失败';
  } finally {
    topupSaving.value = false;
  }
}

function toggleChannel(id: string): void {
  const idx = announceForm.channels.indexOf(id);
  if (idx >= 0) announceForm.channels.splice(idx, 1);
  else announceForm.channels.push(id);
}

function toLocalInput(value: string): string | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

async function doPublish(): Promise<void> {
  announceSaving.value = true;
  announceMessage.value = '';
  try {
    const payload: AnnouncementInput = {
      title: announceForm.title,
      content: announceForm.content,
      level: announceForm.level,
      channels: announceForm.channels,
      tier: announceForm.tier,
      audience: announceForm.audience,
      userIds: announceForm.audience === 'specified'
        ? announceForm.userIds.split(/[,，\s]+/).map(s => Number(s)).filter(n => Number.isInteger(n) && n > 0)
        : [],
      startAt: toLocalInput(announceForm.startAt),
      endAt: toLocalInput(announceForm.endAt)
    };
    const res = await publishAnnouncement(payload);
    announceMessage.value = `公告已发布并投递（${res.item.deliverySummary?.sent ?? 0} 条成功）`;
    announceForm.title = '';
    announceForm.content = '';
    await loadAnnouncements();
  } catch (err) {
    announceMessage.value = err instanceof Error ? err.message : '发布失败';
  } finally {
    announceSaving.value = false;
  }
}

async function doRevoke(id: number): Promise<void> {
  try {
    await revokeAnnouncement(id);
    await loadAnnouncements();
  } catch (err) {
    announceMessage.value = err instanceof Error ? err.message : '撤回失败';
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

const cards = computed(() => {
  const s = data.value?.summary;
  if (!s) return [];
  return [
    { label: '注册用户', value: s.users, sub: `近 7 日新增 ${s.usersRecent7d}` },
    { label: '在线节点', value: `${s.providersOnline} / ${s.providersTotal}`, sub: '90 秒心跳窗口' },
    { label: '上报模型', value: s.modelsReported, sub: '来自所有节点' },
    { label: '排队中', value: s.jobsQueued, sub: '等待节点接单' },
    { label: '运行中', value: s.jobsRunning, sub: '节点已领取' },
    { label: '累计请求', value: s.ledgerRequests, sub: `算力 ${s.ledgerCredits}` }
  ];
});

const creditCards = computed(() => {
  const t = creditOverview.value?.totals;
  if (!t) return [];
  return [
    { label: '算力总获取', value: fmtNum(t.totalEarn), sub: '贡献算力有效结算' },
    { label: '任务总消耗', value: fmtNum(t.totalSpend), sub: '发布任务预扣积分' },
    { label: '充值总购买', value: fmtNum(t.totalTopup), sub: '单独统计，不计入算力池' },
    { label: '用户总余额', value: fmtNum(t.totalBalance), sub: `算力池 ${fmtNum(t.totalEarnBalance)} / 购买池 ${fmtNum(t.totalPurchasedBalance)}` },
    { label: '守恒差值', value: fmtNum(t.conservationDelta), sub: '应恒为 0，非 0 即异常注入' },
    { label: '产出/消耗比', value: `${t.earnToSpendRatio.toFixed(2)}`, sub: '算力产出 < 任务消耗' }
  ];
});

let timer: ReturnType<typeof setInterval> | null = null;
onMounted(() => {
  void load();
  timer = setInterval(() => void load(), 30_000);
});
onBeforeUnmount(() => {
  if (timer) clearInterval(timer);
});
watch(section, () => {
  if (!data.value) void load();
  else if (section.value === 'credits') void loadCredits();
  else if (section.value === 'announcements') void loadAnnouncements();
  else if (section.value === 'feedback') void loadFeedback();
});
</script>

<template>
  <div class="rs-console">
    <header class="rs-head">
      <div>
        <h1 class="rs-head__title">RetroSyn 管理</h1>
        <p class="rs-head__desc">节点、作业、积分规则与守恒对账、公告通知统一配置</p>
      </div>
      <div class="rs-head__actions">
        <span v-if="lastLoaded" class="rs-head__time">更新于 {{ lastLoaded }}</span>
        <button class="rs-btn" type="button" :disabled="loading" @click="load">
          <RefreshCw :size="14" :class="{ 'rs-spin': loading }" aria-hidden="true" />
          刷新
        </button>
      </div>
    </header>

    <p v-if="errorMessage" class="rs-error">{{ errorMessage }}</p>

    <nav class="rs-tabs" aria-label="RetroSyn 管理分区">
      <button
        v-for="item in SECTIONS"
        :key="item.key"
        class="rs-tab"
        :class="{ 'rs-tab--active': section === item.key }"
        type="button"
        @click="goSection(item.key)"
      >
        {{ item.label }}
      </button>
    </nav>

    <template v-if="data">
      <div v-if="section === 'credits' && creditCards.length > 0" class="rs-cards">
        <div v-for="card in creditCards" :key="card.label" class="rs-card">
          <div class="rs-card__label">{{ card.label }}</div>
          <div class="rs-card__value">{{ card.value }}</div>
          <div class="rs-card__sub">{{ card.sub }}</div>
        </div>
      </div>
      <div v-else class="rs-cards">
        <div v-for="card in cards" :key="card.label" class="rs-card">
          <div class="rs-card__label">{{ card.label }}</div>
          <div class="rs-card__value">{{ card.value }}</div>
          <div class="rs-card__sub">{{ card.sub }}</div>
        </div>
      </div>

      <section v-if="section === 'overview' || section === 'providers'" class="rs-panel">
        <h2 class="rs-panel__title">注册的模型服务器</h2>
        <div v-if="data.providers.length === 0" class="rs-empty">暂无节点注册，由用户自建 retrosyn-infer 出站接入</div>
        <div v-else class="rs-table-wrap">
          <table class="rs-table">
            <thead>
              <tr>
                <th>节点</th>
                <th>归属用户</th>
                <th>状态</th>
                <th>上报模型</th>
                <th>并发</th>
                <th>今日用量</th>
                <th>最近心跳</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="p in data.providers" :key="p.id">
                <td>
                  <div class="rs-strong">{{ p.name }}</div>
                  <div class="rs-muted mono">{{ p.publicId }}</div>
                </td>
                <td>{{ p.ownerUsername || `#${p.ownerUserId}` }}</td>
                <td>
                  <span class="rs-badge" :class="p.online ? 'rs-badge--on' : 'rs-badge--off'">
                    {{ p.online ? '在线' : '离线' }}
                  </span>
                </td>
                <td>{{ modelNames(p.models) }}</td>
                <td>{{ p.maxConcurrency ?? '—' }}</td>
                <td>{{ p.dailyUsed ?? 0 }} / {{ p.dailyJobLimit ?? '—' }}</td>
                <td>{{ formatTime(p.lastHeartbeatAt) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section v-if="section === 'overview' || section === 'jobs'" class="rs-panel">
        <h2 class="rs-panel__title">排队与运行中的请求</h2>
        <div v-if="data.jobs.length === 0" class="rs-empty">当前无排队或运行中的作业</div>
        <div v-else class="rs-table-wrap">
          <table class="rs-table">
            <thead>
              <tr>
                <th>作业</th>
                <th>用户</th>
                <th>状态</th>
                <th>模型</th>
                <th>节点</th>
                <th>等待</th>
                <th>创建时间</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="j in data.jobs" :key="j.id">
                <td>
                  <div class="rs-strong">{{ j.kind || '—' }}</div>
                  <div class="rs-muted mono">{{ j.publicId }}</div>
                </td>
                <td>{{ j.username || `#${j.userId}` }}</td>
                <td>
                  <span class="rs-badge" :class="j.status === 'running' ? 'rs-badge--on' : 'rs-badge--wait'">
                    {{ j.status === 'running' ? '运行中' : '排队中' }}
                  </span>
                </td>
                <td>{{ jobModel(j) }}</td>
                <td>{{ j.providerId ? `#${j.providerId}` : (j.provider || '待分配') }}</td>
                <td>{{ j.waitSeconds }}s</td>
                <td>{{ formatTime(j.createdAt) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section v-if="section === 'overview' || section === 'models'" class="rs-panel">
        <h2 class="rs-panel__title">模型请求分布</h2>
        <div v-if="data.models.length === 0" class="rs-empty">暂无算力账本记录</div>
        <div v-else class="rs-table-wrap">
          <table class="rs-table">
            <thead>
              <tr>
                <th>模型</th>
                <th>请求数</th>
                <th>成功</th>
                <th>失败</th>
                <th>平均耗时</th>
                <th>算力</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="m in data.models" :key="m.model">
                <td class="rs-strong">{{ m.model }}</td>
                <td>{{ m.requests }}</td>
                <td>{{ m.succeeded }}</td>
                <td>{{ m.failed }}</td>
                <td>{{ m.avgDurationMs }} ms</td>
                <td>{{ m.credits }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section v-if="section === 'models'" class="rs-panel">
        <h2 class="rs-panel__title">最近算力账本</h2>
        <div v-if="data.recentLedger.length === 0" class="rs-empty">暂无记录</div>
        <div v-else class="rs-table-wrap">
          <table class="rs-table">
            <thead>
              <tr>
                <th>模型</th>
                <th>类型</th>
                <th>状态</th>
                <th>耗时</th>
                <th>算力</th>
                <th>时间</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="l in data.recentLedger" :key="l.id">
                <td>{{ l.model || '—' }}</td>
                <td>{{ l.kind || '—' }}</td>
                <td>{{ l.status || '—' }}</td>
                <td>{{ l.durationMs }} ms</td>
                <td>{{ l.credits }}</td>
                <td>{{ formatTime(l.createdAt) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <!-- 积分与对账 -->
      <template v-if="section === 'credits'">
        <section class="rs-panel">
          <div class="rs-panel__head">
            <h2 class="rs-panel__title">总量守恒对账（防刷分 / 异常注入监测）</h2>
            <div class="rs-actions">
              <span v-if="creditOverview?.latest" class="rs-badge" :class="creditOverview.latest.status === 'ok' ? 'rs-badge--on' : 'rs-badge--danger'">
                {{ creditOverview.latest.status === 'ok' ? '守恒正常' : '检测到异常' }}
              </span>
              <button v-if="canConfig" class="rs-btn" type="button" :disabled="reconcileRunning" @click="doReconcile">
                {{ reconcileRunning ? '巡检中…' : '立即巡检' }}
              </button>
            </div>
          </div>
          <p v-if="creditOverview?.latest" class="rs-note">
            快照 {{ formatTime(creditOverview.latest.checkedAt) }} · 账户 {{ creditOverview.latest.accountCount }} · 流水 {{ creditOverview.latest.ledgerCount }} ·
            守恒恒等式：总获取 + 总充值 + 总退费 − 总消耗 = 总余额；算力产出 / 任务消耗 ≤ 1（购买积分单独计算，不参与该比值）。
          </p>
          <p v-else class="rs-empty">暂无对账快照，巡检任务每小时自动执行一次</p>
        </section>

        <section v-if="canConfig && creditConfig" class="rs-panel">
          <div class="rs-panel__head">
            <h2 class="rs-panel__title">积分规则配置（每次获取 / 消耗，保存后立即生效）</h2>
            <button class="rs-btn rs-btn--primary" type="button" :disabled="configSaving" @click="saveConfig">
              {{ configSaving ? '保存中…' : '保存配置' }}
            </button>
          </div>
          <p v-if="configMessage" class="rs-note">{{ configMessage }}</p>
          <p class="rs-note">后台强制防倒挂：单任务收益 ≤ 预测基础消耗的一半，1 分钟算力收益 ≤ 单任务收益上限，搜索消耗 ≥ 预测消耗。</p>
          <div v-for="group in configGroups" :key="group.name" class="rs-config-group">
            <h3 class="rs-config-group__title">{{ group.name }}规则</h3>
            <div class="rs-config-grid">
              <label v-for="item in group.items" :key="item.key" class="rs-field">
                <span class="rs-field__label">{{ item.label }} <em v-if="item.overridden" class="rs-field__mark">已自定义</em></span>
                <span class="rs-field__input">
                  <input
                    v-model.number="configDraft[item.key]"
                    class="rs-input"
                    type="number"
                    :min="item.min"
                    :max="item.max"
                    :step="item.step"
                  />
                  <span class="rs-field__unit">{{ item.unit }}</span>
                </span>
                <span class="rs-muted">{{ item.description }}（默认 {{ item.defaultValue }}，范围 {{ item.min }}~{{ item.max }}）</span>
              </label>
            </div>
          </div>
        </section>

        <section v-if="canConfig" class="rs-panel">
          <h2 class="rs-panel__title">用户积分充值（唯一增发入口，单独计入购买池）</h2>
          <p v-if="topupMessage" class="rs-note">{{ topupMessage }}</p>
          <div class="rs-form-inline">
            <label class="rs-field"><span class="rs-field__label">用户 ID</span><input v-model.number="topupForm.userId" class="rs-input" type="number" min="1" /></label>
            <label class="rs-field"><span class="rs-field__label">积分</span><input v-model.number="topupForm.amount" class="rs-input" type="number" min="0.01" step="0.01" /></label>
            <label class="rs-field rs-field--grow"><span class="rs-field__label">备注</span><input v-model="topupForm.note" class="rs-input" type="text" placeholder="充值原因，写入审计日志" /></label>
            <button class="rs-btn rs-btn--primary" type="button" :disabled="topupSaving" @click="doTopup">{{ topupSaving ? '提交中…' : '充值' }}</button>
          </div>
        </section>

        <section class="rs-panel">
          <h2 class="rs-panel__title">积分与派单审计日志</h2>
          <div v-if="creditEvents.length === 0" class="rs-empty">暂无审计事件</div>
          <div v-else class="rs-table-wrap">
            <table class="rs-table">
              <thead>
                <tr>
                  <th>时间</th>
                  <th>事件</th>
                  <th>级别</th>
                  <th>用户</th>
                  <th>作业 / 节点</th>
                  <th>积分</th>
                  <th>详情</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="e in creditEvents" :key="e.publicId">
                  <td>{{ formatTime(e.createdAt) }}</td>
                  <td class="rs-strong mono">{{ e.eventType }}</td>
                  <td>
                    <span class="rs-badge" :class="e.severity === 'error' ? 'rs-badge--danger' : (e.severity === 'warn' ? 'rs-badge--wait' : 'rs-badge--off')">
                      {{ e.severity }}
                    </span>
                  </td>
                  <td>{{ e.userId ?? '—' }}</td>
                  <td class="mono">{{ e.jobPublicId || (e.providerId ? `#${e.providerId}` : '—') }}</td>
                  <td>{{ e.amount === null ? '—' : fmtNum(e.amount) }}</td>
                  <td class="rs-muted">{{ e.detail ? JSON.stringify(e.detail).slice(0, 160) : '—' }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </template>

      <!-- 问题反馈（本机模型服务主动上报的反馈 / 异常 / 崩溃） -->
      <template v-if="section === 'feedback'">
        <section class="rs-panel">
          <div class="rs-panel__head">
            <h2 class="rs-panel__title">问题反馈与异常上报</h2>
            <button class="rs-btn" type="button" :disabled="feedbackLoading" @click="loadFeedback">
              <RefreshCw :size="14" :class="{ 'rs-spin': feedbackLoading }" aria-hidden="true" />
              刷新
            </button>
          </div>
          <p class="rs-note">
            本机模型服务（retrosyn-infer）默认始终开启异常自动上报与匿名存在上报；用户提交的问题反馈也会出现在这里。
            只读查看，不在这里修改或删除。
          </p>
          <div class="rs-form-inline rs-feedback-filters">
            <div class="rs-seg">
              <button
                class="rs-seg__btn"
                :class="{ 'rs-seg__btn--active': feedbackFilter.kind === 'feedback' }"
                type="button"
                @click="feedbackFilter.kind = 'feedback'; loadFeedback()"
              >问题反馈 ({{ feedbackCounts.feedback }})</button>
              <button
                class="rs-seg__btn"
                :class="{ 'rs-seg__btn--active': feedbackFilter.kind === 'error' }"
                type="button"
                @click="feedbackFilter.kind = 'error'; loadFeedback()"
              >异常 ({{ feedbackCounts.error }})</button>
              <button
                class="rs-seg__btn"
                :class="{ 'rs-seg__btn--active': feedbackFilter.kind === 'crash' }"
                type="button"
                @click="feedbackFilter.kind = 'crash'; loadFeedback()"
              >崩溃 ({{ feedbackCounts.crash }})</button>
              <button
                class="rs-seg__btn"
                :class="{ 'rs-seg__btn--active': feedbackFilter.kind === '' }"
                type="button"
                @click="feedbackFilter.kind = ''; loadFeedback()"
              >全部</button>
            </div>
            <label class="rs-field rs-field--grow">
              <span class="rs-field__label">设备码</span>
              <input v-model="feedbackFilter.deviceCode" class="rs-input" type="text" placeholder="RS-XXXX-XXXX-XXXX（可只填前几位）" @keyup.enter="loadFeedback" />
            </label>
            <label class="rs-field rs-field--grow">
              <span class="rs-field__label">内容关键词</span>
              <input v-model="feedbackFilter.keyword" class="rs-input" type="text" placeholder="按问题描述搜索" @keyup.enter="loadFeedback" />
            </label>
            <button class="rs-btn rs-btn--primary" type="button" :disabled="feedbackLoading" @click="loadFeedback">查询</button>
          </div>
          <p v-if="feedbackMessage" class="rs-error">{{ feedbackMessage }}</p>
          <div v-if="feedbackList.length === 0" class="rs-empty">
            {{ feedbackLoading ? '加载中…' : '暂无记录。用户在账号与反馈中提交问题后，会自动出现在这里。' }}
          </div>
          <div v-else class="rs-table-wrap">
            <table class="rs-table">
              <thead>
                <tr>
                  <th>时间</th>
                  <th>类型</th>
                  <th>内容</th>
                  <th>设备码</th>
                  <th>版本 / 环境</th>
                  <th>详情</th>
                </tr>
              </thead>
              <tbody>
                <template v-for="f in feedbackList" :key="f.id">
                  <tr>
                    <td class="rs-muted">{{ formatTime(f.created_at) }}</td>
                    <td>
                      <span class="rs-badge" :class="f.kind === 'feedback' ? 'rs-badge--on' : (f.kind === 'crash' ? 'rs-badge--danger' : 'rs-badge--wait')">
                        {{ feedbackKindLabel(f.kind) }}
                      </span>
                    </td>
                    <td>
                      <div class="rs-strong">{{ f.message }}</div>
                      <div v-if="f.extras?.source" class="rs-muted">来源：{{ f.extras.source }}<span v-if="f.extras?.node_name"> · 节点 {{ f.extras.node_name }}</span></div>
                    </td>
                    <td class="mono rs-muted">{{ f.device_code || '—' }}</td>
                    <td class="rs-muted">
                      <div>{{ f.version || '—' }}</div>
                      <div class="rs-small">{{ platformText(f.platform) }}</div>
                    </td>
                    <td>
                      <button class="rs-btn" type="button" @click="toggleFeedbackRow(f.id)">
                        {{ feedbackExpanded[f.id] ? '收起' : '展开' }}
                      </button>
                    </td>
                  </tr>
                  <tr v-if="feedbackExpanded[f.id]" class="rs-feedback-detail">
                    <td colspan="6">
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
                          <span v-for="(v, k) in f.extras" :key="k" class="rs-kv"><em>{{ k }}</em>：{{ v }}</span>
                        </div>
                      </div>
                      <div v-if="!f.stack && !f.recent_errors.length && !(f.extras && Object.keys(f.extras).length)" class="rs-muted">
                        无更多附带信息（仅问题描述与设备信息）。
                      </div>
                    </td>
                  </tr>
                </template>
              </tbody>
            </table>
          </div>
          <p v-if="feedbackTotal > feedbackList.length" class="rs-note">
            共 {{ feedbackTotal }} 条，当前显示最近 {{ feedbackList.length }} 条（可按设备码或关键词缩小范围）。
          </p>
        </section>
      </template>

      <!-- 公告与通知 -->
      <template v-if="section === 'announcements'">
        <section v-if="canConfig" class="rs-panel">
          <h2 class="rs-panel__title">发布公告（支持后端全部通知模式）</h2>
          <p v-if="announceMessage" class="rs-note">{{ announceMessage }}</p>
          <div class="rs-form-grid">
            <label class="rs-field rs-field--grow">
              <span class="rs-field__label">标题</span>
              <input v-model="announceForm.title" class="rs-input" type="text" maxlength="120" placeholder="例如：算力积分规则调整通知" />
            </label>
            <label class="rs-field">
              <span class="rs-field__label">级别</span>
              <select v-model="announceForm.level" class="rs-input">
                <option v-for="(label, key) in levelLabels" :key="key" :value="key">{{ label }}</option>
              </select>
            </label>
            <label class="rs-field rs-field--grow">
              <span class="rs-field__label">正文</span>
              <textarea v-model="announceForm.content" class="rs-input rs-textarea" rows="4" maxlength="4000" placeholder="公告正文，将同时用于站内信、邮件、飞书与 Webhook 投递"></textarea>
            </label>
            <div class="rs-field rs-field--grow">
              <span class="rs-field__label">通知渠道（可多选）</span>
              <div class="rs-checks">
                <label v-for="ch in noticeChannels" :key="ch.id" class="rs-check">
                  <input type="checkbox" :checked="announceForm.channels.includes(ch.id)" @change="toggleChannel(ch.id)" />
                  <span>{{ ch.label }}<em class="rs-muted"> · {{ ch.description }}</em></span>
                </label>
              </div>
            </div>
            <label class="rs-field">
              <span class="rs-field__label">送达等级</span>
              <select v-model="announceForm.tier" class="rs-input">
                <option v-for="(label, key) in tierLabels" :key="key" :value="key">{{ label }}</option>
              </select>
            </label>
            <label class="rs-field">
              <span class="rs-field__label">受众</span>
              <select v-model="announceForm.audience" class="rs-input">
                <option value="all">全部用户</option>
                <option value="specified">指定用户 ID</option>
              </select>
            </label>
            <label v-if="announceForm.audience === 'specified'" class="rs-field rs-field--grow">
              <span class="rs-field__label">用户 ID 列表（逗号分隔，最多 200 人）</span>
              <input v-model="announceForm.userIds" class="rs-input" type="text" placeholder="1, 2, 3" />
            </label>
            <label class="rs-field">
              <span class="rs-field__label">生效开始（可选）</span>
              <input v-model="announceForm.startAt" class="rs-input" type="datetime-local" />
            </label>
            <label class="rs-field">
              <span class="rs-field__label">生效结束（可选）</span>
              <input v-model="announceForm.endAt" class="rs-input" type="datetime-local" />
            </label>
          </div>
          <div class="rs-actions">
            <button class="rs-btn rs-btn--primary" type="button" :disabled="announceSaving" @click="doPublish">
              {{ announceSaving ? '投递中…' : '发布并投递' }}
            </button>
          </div>
        </section>

        <section class="rs-panel">
          <h2 class="rs-panel__title">公告记录</h2>
          <div v-if="announcementList.length === 0" class="rs-empty">暂无公告</div>
          <div v-else class="rs-table-wrap">
            <table class="rs-table">
              <thead>
                <tr>
                  <th>标题 / 内容</th>
                  <th>级别</th>
                  <th>通知渠道</th>
                  <th>送达等级</th>
                  <th>受众</th>
                  <th>投递结果</th>
                  <th>状态</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="a in announcementList" :key="a.id">
                  <td>
                    <div class="rs-strong">{{ a.title }}</div>
                    <div class="rs-muted">{{ a.content.slice(0, 90) }}</div>
                  </td>
                  <td>{{ levelLabels[a.level] || a.level }}</td>
                  <td>{{ a.channels.join(' / ') }}</td>
                  <td>{{ tierShort[a.tier] || a.tier }}</td>
                  <td>{{ a.audience === 'all' ? '全部用户' : `指定 ${a.userIds.length} 人` }}</td>
                  <td class="rs-muted">
                    {{ a.deliverySummary ? `成功 ${a.deliverySummary.sent ?? 0} / 失败 ${a.deliverySummary.failed ?? 0} / 跳过 ${a.deliverySummary.skipped ?? 0}` : '—' }}
                  </td>
                  <td>
                    <span class="rs-badge" :class="a.status === 'published' ? 'rs-badge--on' : 'rs-badge--off'">
                      {{ a.status === 'published' ? '已发布' : '已撤回' }}
                    </span>
                  </td>
                  <td>
                    <button v-if="canConfig && a.status === 'published'" class="rs-btn" type="button" @click="doRevoke(a.id)">撤回</button>
                    <span v-else class="rs-muted">—</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </template>
    </template>

    <div v-else-if="!errorMessage" class="rs-empty">加载中…</div>
  </div>
</template>

<style scoped>
.rs-console {
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 20px 24px 32px;
  color: var(--mauth-primary);
}
.rs-head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}
.rs-head__title {
  margin: 0;
  font-size: 20px;
  font-weight: 500;
}
.rs-head__desc {
  margin: 4px 0 0;
  font-size: 13px;
  color: var(--mauth-muted);
}
.rs-head__actions {
  display: flex;
  align-items: center;
  gap: 12px;
}
.rs-head__time {
  font-size: 12px;
  color: var(--mauth-muted);
}
.rs-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border: 0.5px solid var(--mauth-border);
  border-radius: var(--mauth-radius-md);
  background: var(--mauth-surface);
  color: var(--mauth-primary);
  font-size: 13px;
  cursor: pointer;
}
.rs-btn--primary {
  border-color: var(--mauth-accent);
  background: var(--mauth-primary-soft);
  color: var(--mauth-accent);
}
.rs-btn:disabled {
  opacity: 0.6;
  cursor: default;
}
.rs-spin {
  animation: rs-rotate 0.9s linear infinite;
}
@keyframes rs-rotate {
  to { transform: rotate(360deg); }
}
.rs-error {
  padding: 10px 14px;
  border: 0.5px solid var(--mauth-danger);
  border-radius: var(--mauth-radius-md);
  background: var(--mauth-danger-soft);
  color: var(--mauth-danger);
  font-size: 13px;
}
.rs-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.rs-tab {
  padding: 6px 14px;
  border: 0.5px solid var(--mauth-border);
  border-radius: var(--mauth-radius-md);
  background: var(--mauth-surface);
  color: var(--mauth-muted);
  font-size: 13px;
  cursor: pointer;
}
.rs-seg {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 2px;
  padding: 3px;
  border: 0.5px solid var(--mauth-border);
  border-radius: var(--mauth-radius-md);
  background: var(--mauth-surface);
}
.rs-seg__btn {
  padding: 5px 12px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--mauth-muted);
  font-size: 13px;
  cursor: pointer;
  white-space: nowrap;
}
.rs-seg__btn--active {
  background: var(--mauth-primary-soft);
  color: var(--mauth-primary);
}
.rs-feedback-filters {
  align-items: flex-end;
  flex-wrap: wrap;
}
.rs-feedback-detail td {
  background: var(--mauth-surface);
}
.rs-detail-block + .rs-detail-block {
  margin-top: 10px;
}
.rs-detail-title {
  margin-bottom: 4px;
  font-size: 12px;
  color: var(--mauth-muted);
}
.rs-pre {
  margin: 0;
  max-height: 260px;
  overflow: auto;
  padding: 10px;
  border: 0.5px solid var(--mauth-border);
  border-radius: 8px;
  background: var(--mauth-surface-2, rgba(127, 127, 127, 0.06));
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
}
.rs-detail-kv {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 14px;
  font-size: 12px;
}
.rs-kv em {
  font-style: normal;
  color: var(--mauth-muted);
}
.rs-small {
  font-size: 12px;
}
.rs-tab--active {
  border-color: var(--mauth-accent);
  background: var(--mauth-primary-soft);
  color: var(--mauth-primary);
}
.rs-cards {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 12px;
}
.rs-card {
  padding: 14px 16px;
  border: 0.5px solid var(--mauth-border);
  border-radius: var(--mauth-radius-lg);
  background: var(--mauth-surface);
}
.rs-card__label {
  font-size: 12px;
  color: var(--mauth-muted);
}
.rs-card__value {
  margin: 6px 0 2px;
  font-size: 22px;
  font-weight: 500;
}
.rs-card__sub {
  font-size: 11px;
  color: var(--mauth-muted);
}
.rs-panel {
  padding: 16px 18px;
  border: 0.5px solid var(--mauth-border);
  border-radius: var(--mauth-radius-lg);
  background: var(--mauth-surface);
}
.rs-panel__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 10px;
}
.rs-panel__head .rs-panel__title {
  margin: 0;
}
.rs-panel__title {
  margin: 0 0 12px;
  font-size: 15px;
  font-weight: 500;
}
.rs-note {
  margin: 0 0 12px;
  font-size: 12px;
  color: var(--mauth-muted);
  line-height: 1.6;
}
.rs-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 12px;
}
.rs-table-wrap {
  overflow-x: auto;
}
.rs-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}
.rs-table th,
.rs-table td {
  padding: 9px 10px;
  border-bottom: 0.5px solid var(--mauth-border-soft);
  text-align: left;
  white-space: nowrap;
}
.rs-table th {
  color: var(--mauth-muted);
  font-weight: 400;
  font-size: 12px;
}
.rs-strong {
  font-weight: 500;
}
.rs-muted {
  color: var(--mauth-muted);
  font-size: 11px;
}
.rs-badge {
  display: inline-block;
  padding: 2px 8px;
  border-radius: var(--mauth-radius-sm);
  font-size: 11px;
}
.rs-badge--on {
  background: var(--mauth-success-soft);
  color: var(--mauth-success);
}
.rs-badge--off {
  background: var(--mauth-surface-2);
  color: var(--mauth-muted);
}
.rs-badge--wait {
  background: var(--mauth-primary-soft);
  color: var(--mauth-accent);
}
.rs-badge--danger {
  background: var(--mauth-danger-soft);
  color: var(--mauth-danger);
}
.rs-empty {
  padding: 24px 0;
  color: var(--mauth-muted);
  font-size: 13px;
  text-align: center;
}
.mono {
  font-family: var(--mauth-font-mono);
}
.rs-config-group {
  margin-bottom: 18px;
}
.rs-config-group__title {
  margin: 0 0 10px;
  font-size: 13px;
  font-weight: 500;
  color: var(--mauth-accent);
}
.rs-config-grid,
.rs-form-grid,
.rs-form-inline {
  display: grid;
  gap: 12px;
}
.rs-config-grid {
  grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
}
.rs-form-grid {
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
}
.rs-form-inline {
  grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
  align-items: end;
}
.rs-field {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.rs-field--grow {
  grid-column: 1 / -1;
}
.rs-field__label {
  font-size: 12px;
  color: var(--mauth-primary);
}
.rs-field__mark {
  margin-left: 6px;
  font-style: normal;
  font-size: 10px;
  color: var(--mauth-accent);
}
.rs-field__input {
  display: flex;
  align-items: center;
  gap: 6px;
}
.rs-field__unit {
  font-size: 11px;
  color: var(--mauth-muted);
  white-space: nowrap;
}
.rs-input {
  width: 100%;
  padding: 6px 10px;
  border: 0.5px solid var(--mauth-border);
  border-radius: var(--mauth-radius-md);
  background: var(--mauth-bg);
  color: var(--mauth-primary);
  font-size: 13px;
}
.rs-textarea {
  resize: vertical;
}
.rs-checks {
  display: flex;
  flex-wrap: wrap;
  gap: 10px 18px;
}
.rs-check {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  cursor: pointer;
}
</style>

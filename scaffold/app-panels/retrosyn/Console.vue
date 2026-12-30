<script setup lang="ts">
/**
 * RetroSyn 专有管理界面（可插拔应用面板，构建进 scaffold，不独立部署）
 *
 * 入口：应用管理 → RetroSyn 应用详情 → 应用入口「RetroSyn 管理」。
 * 权限码：retrosyn:admin:read（只读）、retrosyn:admin:config（积分配置 / 充值）。
 * 不换签、不嵌 iframe、不另起端口；数据来自用户自建 retrosyn-infer 节点的上报。
 * 公告与通知统一由通用管理后台「通知中心」（/system/notice）承载，本面板不再重复实现。
 *
 * @author yijiu2025
 * @since 2026-12-26
 */
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { RefreshCw } from 'lucide-vue-next';
import {
  fetchCreditConfig,
  fetchCreditEvents,
  fetchCreditOverview,
  fetchRetrosynAccess,
  fetchRetrosynFeedback,
  fetchRetrosynOverview,
  runCreditReconcile,
  saveCreditConfig,
  topupUserCredit,
  type AccessInfo,
  type CreditConfigDetail,
  type CreditEvent,
  type CreditOverview,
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

async function loadCredits(): Promise<void> {
  try {
    const [overview, events] = await Promise.all([fetchCreditOverview(), fetchCreditEvents({ limit: 60 })]);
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
    {
      label: '用户总余额',
      value: fmtNum(t.totalBalance),
      sub: `算力池 ${fmtNum(t.totalEarnBalance)} / 购买池 ${fmtNum(t.totalPurchasedBalance)}`
    },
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
  else if (section.value === 'feedback') void loadFeedback();
});
</script>

<template>
  <div class="rs-console">
    <header class="rs-head">
      <div class="rs-head__main">
        <h1 class="rs-head__title">RetroSyn 管理</h1>
        <p class="rs-head__desc">节点、作业、积分规则与守恒对账</p>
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
          <div class="rs-card__value mono">{{ card.value }}</div>
          <div class="rs-card__sub">{{ card.sub }}</div>
        </div>
      </div>
      <div v-else class="rs-cards">
        <div v-for="card in cards" :key="card.label" class="rs-card">
          <div class="rs-card__label">{{ card.label }}</div>
          <div class="rs-card__value mono">{{ card.value }}</div>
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
              <span
                v-if="creditOverview?.latest"
                class="rs-badge"
                :class="creditOverview.latest.status === 'ok' ? 'rs-badge--on' : 'rs-badge--danger'"
              >
                {{ creditOverview.latest.status === 'ok' ? '守恒正常' : '检测到异常' }}
              </span>
              <button v-if="canConfig" class="rs-btn" type="button" :disabled="reconcileRunning" @click="doReconcile">
                {{ reconcileRunning ? '巡检中…' : '立即巡检' }}
              </button>
            </div>
          </div>
          <p v-if="creditOverview?.latest" class="rs-note">
            快照 {{ formatTime(creditOverview.latest.checkedAt) }} · 账户 {{ creditOverview.latest.accountCount }} · 流水
            {{ creditOverview.latest.ledgerCount }} · 守恒恒等式：总获取 + 总充值 + 总退费 − 总消耗 = 总余额；算力产出 /
            任务消耗 ≤ 1（购买积分单独计算，不参与该比值）。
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
          <p class="rs-note">
            后台强制防倒挂：单任务收益 ≤ 预测基础消耗的一半，1 分钟算力收益 ≤ 单任务收益上限，搜索消耗 ≥ 预测消耗。
          </p>
          <div v-for="group in configGroups" :key="group.name" class="rs-config-group">
            <h3 class="rs-config-group__title">{{ group.name }}规则</h3>
            <div class="rs-config-grid">
              <label v-for="item in group.items" :key="item.key" class="rs-field">
                <span class="rs-field__label">
                  {{ item.label }}
                  <em v-if="item.overridden" class="rs-field__mark">已自定义</em>
                </span>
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
            <label class="rs-field"
              ><span class="rs-field__label">用户 ID</span
              ><input v-model.number="topupForm.userId" class="rs-input" type="number" min="1"
            /></label>
            <label class="rs-field"
              ><span class="rs-field__label">积分</span
              ><input v-model.number="topupForm.amount" class="rs-input" type="number" min="0.01" step="0.01"
            /></label>
            <label class="rs-field rs-field--grow"
              ><span class="rs-field__label">备注</span
              ><input v-model="topupForm.note" class="rs-input" type="text" placeholder="充值原因，写入审计日志"
            /></label>
            <button class="rs-btn rs-btn--primary" type="button" :disabled="topupSaving" @click="doTopup">
              {{ topupSaving ? '提交中…' : '充值' }}
            </button>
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
                    <span
                      class="rs-badge"
                      :class="e.severity === 'error' ? 'rs-badge--danger' : (e.severity === 'warn' ? 'rs-badge--wait' : 'rs-badge--off')"
                    >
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
            <label class="rs-field rs-field--grow">
              <span class="rs-field__label">设备码</span>
              <input
                v-model="feedbackFilter.deviceCode"
                class="rs-input"
                type="text"
                placeholder="RS-XXXX-XXXX-XXXX（可只填前几位）"
                @keyup.enter="loadFeedback"
              />
            </label>
            <label class="rs-field rs-field--grow">
              <span class="rs-field__label">内容关键词</span>
              <input
                v-model="feedbackFilter.keyword"
                class="rs-input"
                type="text"
                placeholder="按问题描述搜索"
                @keyup.enter="loadFeedback"
              />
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
                      <span
                        class="rs-badge"
                        :class="f.kind === 'feedback' ? 'rs-badge--on' : (f.kind === 'crash' ? 'rs-badge--danger' : 'rs-badge--wait')"
                      >
                        {{ feedbackKindLabel(f.kind) }}
                      </span>
                    </td>
                    <td>
                      <div class="rs-strong">{{ f.message }}</div>
                      <div v-if="f.extras?.source" class="rs-muted">
                        来源：{{ f.extras.source }}<span v-if="f.extras?.node_name"> · 节点 {{ f.extras.node_name }}</span>
                      </div>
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
    </template>

    <div v-else-if="!errorMessage" class="rs-empty">加载中…</div>
  </div>
</template>

<style scoped>
/* ── 页面骨架：中性配色（珍珠玻璃），主色只留给主操作按钮与焦点态 ── */
.rs-console {
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 4px 4px 32px;
  color: var(--mauth-text);
}

.rs-head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px;
}

.rs-head__title {
  margin: 0;
  font-size: 20px;
  font-weight: 650;
  letter-spacing: -0.02em;
  color: var(--mauth-text);
}

.rs-head__desc {
  margin: 4px 0 0;
  font-size: 13px;
  color: var(--mauth-text-soft);
}

.rs-head__actions {
  display: flex;
  align-items: center;
  gap: 12px;
}

.rs-head__time {
  font-size: 12px;
  color: var(--mauth-text-faint);
}

/* ── 按钮：中性描边；只有 .rs-btn--primary 使用主色 ── */
.rs-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: var(--control-h);
  padding: 0 14px;
  border: 1px solid var(--mauth-border-strong);
  border-radius: var(--mauth-radius-sm);
  background: var(--mauth-btn-bg, var(--mauth-surface));
  color: var(--mauth-text);
  font-size: 13px;
  cursor: pointer;
  transition:
    background 0.16s var(--ease),
    border-color 0.16s var(--ease),
    box-shadow 0.18s var(--ease);
}

.rs-btn:hover {
  background: var(--mauth-hover);
}

.rs-btn:focus-visible {
  outline: none;
  border-color: var(--mauth-primary);
  box-shadow: 0 0 0 3px var(--mauth-primary-soft);
}

.rs-btn--primary {
  border-color: var(--mauth-primary);
  background: var(--mauth-primary);
  color: var(--mauth-on-primary);
  font-weight: 600;
}

.rs-btn--primary:hover {
  border-color: var(--mauth-primary-hover);
  background: var(--mauth-primary-hover);
}

.rs-btn--primary:focus-visible {
  box-shadow: 0 0 0 3px var(--mauth-primary-soft);
}

.rs-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.rs-spin {
  animation: rs-rotate 0.9s linear infinite;
}

@keyframes rs-rotate {
  to {
    transform: rotate(360deg);
  }
}

/* ── 错误提示 ── */
.rs-error {
  margin: 0;
  padding: 10px 14px;
  border: 1px solid var(--mauth-danger);
  border-radius: var(--mauth-radius-sm);
  background: var(--mauth-danger-soft);
  color: var(--mauth-danger);
  font-size: 13px;
}

/* ── 分区导航：中性分段胶囊，选中用深墨字 + 浅底，不染蓝 ── */
.rs-tabs {
  display: inline-flex;
  flex-wrap: wrap;
  align-self: flex-start;
  gap: 2px;
  padding: 3px;
  border: 1px solid var(--mauth-border-strong);
  border-radius: var(--mauth-radius-sm);
  background: var(--mauth-tabbar-bg, var(--mauth-surface-2));
}

.rs-tab {
  height: calc(var(--control-h) - 8px);
  padding: 0 14px;
  border: 0;
  border-radius: var(--mauth-radius-xs);
  background: transparent;
  color: var(--mauth-text-mid);
  font-size: 13px;
  cursor: pointer;
  white-space: nowrap;
  transition:
    background 0.15s var(--ease),
    color 0.15s var(--ease);
}

.rs-tab:hover {
  background: var(--mauth-hover);
  color: var(--mauth-text);
}

.rs-tab--active {
  background: var(--mauth-surface);
  color: var(--mauth-text);
  font-weight: 600;
  box-shadow: 0 1px 2px color-mix(in srgb, var(--mauth-text) 10%, transparent);
}

/* ── 读数卡片 ── */
.rs-cards {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
  gap: 12px;
}

.rs-card {
  padding: 14px 16px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-md);
  background: var(--mauth-surface);
  box-shadow: var(--e1);
}

.rs-card__label {
  font-size: 12px;
  letter-spacing: var(--mauth-track-eyebrow);
  color: var(--mauth-text-faint);
}

.rs-card__value {
  margin: 6px 0 2px;
  font-size: 24px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.02em;
  color: var(--mauth-text);
}

.rs-card__sub {
  font-size: 12px;
  color: var(--mauth-text-soft);
}

/* ── 内容面板 ── */
.rs-panel {
  padding: 16px 18px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-md);
  background: var(--mauth-surface);
  box-shadow: var(--e1);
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
  font-size: 14px;
  font-weight: 620;
  letter-spacing: -0.01em;
  color: var(--mauth-text);
}

.rs-note {
  margin: 0 0 12px;
  font-size: 12px;
  color: var(--mauth-text-soft);
  line-height: 1.6;
}

.rs-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
}

.rs-panel > .rs-actions {
  margin-top: 12px;
}

/* ── 表格 ── */
.rs-table-wrap {
  overflow-x: auto;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-sm);
}

.rs-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}

.rs-table th,
.rs-table td {
  padding: 9px 12px;
  border-bottom: 1px solid var(--mauth-border);
  text-align: left;
  white-space: nowrap;
}

.rs-table th {
  background: var(--mauth-table-head-bg, var(--mauth-surface-2));
  color: var(--mauth-text-soft);
  font-size: 11.5px;
  font-weight: 550;
  letter-spacing: var(--mauth-track-eyebrow);
}

.rs-table tbody tr {
  transition: background 0.14s var(--ease);
}

.rs-table tbody tr:hover {
  background: var(--mauth-table-row-hover, var(--mauth-hover));
}

.rs-table tbody tr:last-child td {
  border-bottom: none;
}

.rs-table td {
  font-variant-numeric: tabular-nums;
  color: var(--mauth-text);
}

.rs-strong {
  font-weight: 550;
}

.rs-muted {
  color: var(--mauth-text-soft);
  font-size: 12px;
}

.mono {
  font-family: var(--font-mono);
  font-size: 12px;
}

/* ── 状态徽标：语义色 + 中性 ── */
.rs-badge {
  display: inline-flex;
  align-items: center;
  height: 22px;
  padding: 0 8px;
  border-radius: 999px;
  font-size: 12px;
  background: var(--mauth-tag-bg, var(--mauth-hover));
  color: var(--mauth-tag-ink, var(--mauth-text-mid));
  box-shadow: inset 0 0 0 1px color-mix(in srgb, currentColor 14%, transparent);
}

.rs-badge--on {
  background: var(--mauth-tag-ok-bg, var(--mauth-success-soft));
  color: var(--mauth-tag-ok-ink, var(--mauth-success));
}

.rs-badge--off {
  background: var(--mauth-tag-bg, var(--mauth-hover));
  color: var(--mauth-tag-ink, var(--mauth-text-mid));
}

.rs-badge--wait {
  background: var(--mauth-warning-soft);
  color: var(--mauth-warning);
}

.rs-badge--danger {
  background: var(--mauth-tag-off-bg, var(--mauth-danger-soft));
  color: var(--mauth-tag-off-ink, var(--mauth-danger));
}

.rs-empty {
  padding: 32px 12px;
  color: var(--mauth-text-faint);
  font-size: 13px;
  text-align: center;
}

/* ── 分段筛选（问题反馈类型） ── */
.rs-seg {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 2px;
  padding: 3px;
  border: 1px solid var(--mauth-border-strong);
  border-radius: var(--mauth-radius-sm);
  background: var(--mauth-tabbar-bg, var(--mauth-surface-2));
}

.rs-seg__btn {
  height: calc(var(--control-h) - 8px);
  padding: 0 12px;
  border: 0;
  border-radius: var(--mauth-radius-xs);
  background: transparent;
  color: var(--mauth-text-mid);
  font-size: 12.5px;
  cursor: pointer;
  white-space: nowrap;
}

.rs-seg__btn:hover {
  background: var(--mauth-hover);
  color: var(--mauth-text);
}

.rs-seg__btn--active {
  background: var(--mauth-surface);
  color: var(--mauth-text);
  font-weight: 600;
  box-shadow: 0 1px 2px color-mix(in srgb, var(--mauth-text) 10%, transparent);
}

/* ── 问题反馈详情 ── */
.rs-feedback-filters {
  align-items: end;
  gap: 10px;
  margin-bottom: 12px;
}

.rs-feedback-detail td {
  background: var(--mauth-surface-2);
  white-space: normal;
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
  border-radius: var(--mauth-radius-sm);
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

.rs-small {
  font-size: 12px;
}

/* ── 表单 ── */
.rs-config-group {
  margin-bottom: 18px;
}

.rs-config-group:last-child {
  margin-bottom: 0;
}

.rs-config-group__title {
  margin: 0 0 10px;
  font-size: 13px;
  font-weight: 600;
  color: var(--mauth-text);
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
  min-width: 0;
}

.rs-field--grow {
  grid-column: 1 / -1;
}

.rs-field__label {
  font-size: 12px;
  color: var(--mauth-text-soft);
}

.rs-field__mark {
  margin-left: 6px;
  font-style: normal;
  font-size: 11px;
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

.rs-input {
  width: 100%;
  height: var(--control-h);
  padding: 0 10px;
  border: 1px solid var(--mauth-border-strong);
  border-radius: var(--mauth-radius-sm);
  background: var(--mauth-input-bg, var(--mauth-surface));
  color: var(--mauth-text);
  font: inherit;
  font-size: 13px;
  transition: border-color 0.16s var(--ease);
}

.rs-input:hover {
  border-color: color-mix(in srgb, var(--mauth-border-strong) 45%, var(--mauth-text-faint));
}

.rs-input:focus {
  border-color: var(--mauth-primary);
  outline: none;
  box-shadow: 0 0 0 3px var(--mauth-primary-soft);
}

.rs-input::placeholder {
  color: var(--mauth-text-faint);
  opacity: 1;
}

.rs-textarea {
  height: auto;
  padding: 8px 10px;
  resize: vertical;
}

/* ── 响应式：窄屏卡片收成单列，按钮不溢出 ── */
@media (max-width: 820px) {
  .rs-console {
    gap: 12px;
    padding-bottom: 24px;
  }

  .rs-panel {
    padding: 14px;
  }

  .rs-cards {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
  }

  .rs-card {
    padding: 12px;
  }

  .rs-card__value {
    font-size: 20px;
  }

  .rs-tabs {
    display: flex;
    width: 100%;
    overflow-x: auto;
    flex-wrap: nowrap;
  }

  .rs-form-inline {
    grid-template-columns: 1fr;
  }

  .rs-form-inline .rs-btn {
    width: 100%;
  }

  .rs-feedback-filters .rs-seg {
    width: 100%;
    overflow-x: auto;
    flex-wrap: nowrap;
  }
}
</style>

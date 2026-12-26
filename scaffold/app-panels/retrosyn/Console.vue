<script setup lang="ts">
/**
 * RetroSyn 专有管理界面（可插拔应用面板，构建进 scaffold，不独立部署）
 *
 * 入口：应用管理 → RetroSyn 应用详情 → 应用入口「RetroSyn 管理」。
 * 权限码：retrosyn:admin:read；接口：/api/admin/v1/retrosyn/overview（只读）。
 * 不换签、不嵌 iframe、不另起端口；数据来自用户自建 retrosyn-infer 节点的上报。
 *
 * @author yijiu2025
 * @since 2026-12-26
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { RefreshCw } from 'lucide-vue-next';
import { fetchRetrosynOverview, type RetrosynOverview } from './api';

const route = useRoute();
const router = useRouter();

const SECTIONS = [
  { key: 'overview', label: '总览' },
  { key: 'providers', label: '注册节点' },
  { key: 'jobs', label: '排队与运行' },
  { key: 'models', label: '模型与账本' }
] as const;

type SectionKey = (typeof SECTIONS)[number]['key'];

const section = computed<SectionKey>(() => {
  const raw = String(route.params.section?.[0] || route.params.section || '');
  return (SECTIONS.some(s => s.key === raw) ? raw : 'overview') as SectionKey;
});

const data = ref<RetrosynOverview | null>(null);
const loading = ref(false);
const errorMessage = ref('');
const lastLoaded = ref('');

async function load(): Promise<void> {
  if (loading.value) return;
  loading.value = true;
  errorMessage.value = '';
  try {
    data.value = await fetchRetrosynOverview();
    lastLoaded.value = new Date().toLocaleTimeString('zh-CN', { hour12: false });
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

function formatTime(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? String(value) : d.toLocaleString('zh-CN', { hour12: false });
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
});
</script>

<template>
  <div class="rs-console">
    <header class="rs-head">
      <div>
        <h1 class="rs-head__title">RetroSyn 管理</h1>
        <p class="rs-head__desc">注册节点、排队请求、用户数与模型请求分布（只读）</p>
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
      <div class="rs-cards">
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
.rs-panel__title {
  margin: 0 0 12px;
  font-size: 15px;
  font-weight: 500;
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
.rs-empty {
  padding: 24px 0;
  color: var(--mauth-muted);
  font-size: 13px;
  text-align: center;
}
.mono {
  font-family: var(--mauth-font-mono);
}
</style>

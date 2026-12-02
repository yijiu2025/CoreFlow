<script setup lang="ts">
/**
 * 防火墙遥测大盘（融合自旧独立防火墙前端的 DashboardView）
 *
 * 只取「展示与遥测」能力，不引入旧项目的 auth / router / store：
 *   · 数据走本仓管理后台 API（admin/v1/firewall/*），权限沿用 admin:firewall:read/write；
 *   · 版式改成管理后台内的普通文档流（不是全屏 absolute 大屏）；
 *   · 地图用 ECharts 按需 import，GeoJSON 以静态资源按需 fetch，不进主 bundle。
 *
 * 🔴 弹窗用 Teleport 挂到 body，避免被父级 `.panel` / overflow 容器裁切。
 *
 * @author yijiu2025
 * @since 2026-12-02
 */
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { chinaGeoCoordMap, globalGeoCoordMap } from '@/utils/firewall-geo';
import worldUrl from '@/assets/maps/world.json?url';
import chinaUrl from '@/assets/maps/china_full.json?url';
import { useAuthStore } from '@/stores/auth';
import { useConfirmStore } from '@/stores/confirm';
import {
  clearFirewallTelemetry,
  exportFirewallData,
  firewallChallenge,
  firewallNode,
  firewallRecords,
  firewallSummary,
  updateFirewallNode
} from '@/api/monitor';

interface TopItem {
  region?: string;
  city?: string;
  path?: string;
  ip?: string;
  apiName?: string | null;
  count: number;
}
interface Summary {
  totalRequests?: number;
  totalBlocked?: number;
  bufferedCount?: number;
  topRegions?: TopItem[];
  topPaths?: TopItem[];
  topIps?: TopItem[];
}
interface FireRecord {
  url?: string;
  ip?: string;
  region?: string;
  city?: string;
  method?: string;
  statusCode?: number;
  blocked?: boolean;
  reason?: string;
  apiName?: string;
  createdAt?: string;
  timestamp?: number;
}

const auth = useAuthStore();
const confirmDialog = useConfirmStore();
const canWrite = computed(() => auth.hasPermission('admin:firewall:write'));

const summary = ref<Summary>({});
const records = ref<FireRecord[]>([]);
const challenge = ref<Record<string, unknown>>({});
const node = ref<Record<string, unknown>>({});
const loading = ref(false);
const errorMessage = ref('');
const autoRefresh = ref(true);
const showTrajectory = ref(true);
const exportType = ref<'blocks' | 'whitelist' | 'records'>('blocks');
const showNodeDialog = ref(false);
const savingNode = ref(false);
const nodeDraft = ref<Record<string, unknown>>({});

let refreshTimer: ReturnType<typeof setInterval> | null = null;
let dark = false;
let darkObserver: MutationObserver | null = null;

/** 地图状态（echarts 动态加载，避免进主 bundle） */
const mapEl = ref<HTMLElement | null>(null);
let chart: any = null;
let chartReady = false;
let userRoamed = false;

function num(value: unknown): string {
  return typeof value === 'number' ? value.toLocaleString('zh-CN') : '—';
}

/** 在新标签打开 1:1 复刻的全屏安全大屏（组件内部 fixed 覆盖视口） */
function openWall(): void {
  window.open(`${import.meta.env.BASE_URL}monitor/firewall-wall`, '_blank', 'noopener,noreferrer');
}

function pct(value: unknown): string {
  const total = Number(summary.value?.totalRequests) || 0;
  if (!total || typeof value !== 'number') return '—';
  return `${((value / total) * 100).toFixed(1)}%`;
}

function challengeRate(): string {
  const rate = challenge.value?.successRate;
  return typeof rate === 'number' ? `${(rate * 100).toFixed(1)}%` : '—';
}

/** 排行条宽：以当前列表最大值为 100%，避免在模板里重复计算 */
function rankWidth(count: number): number {
  const rows: Array<{ count: number }> = [
    ...(summary.value.topRegions || []),
    ...(summary.value.topPaths || []),
    ...(summary.value.topIps || [])
  ];
  const max = Math.max(1, ...rows.map(r => Number(r.count) || 0));
  return Math.max(3, Math.round(((Number(count) || 0) / max) * 100));
}

/** 地域字符串（如「河南-郑州」）→ 经纬度；节点有显式坐标时优先用坐标 */
function coordOf(value?: string, lat?: unknown, lon?: unknown): [number, number] {
  const la = Number(lat);
  const lo = Number(lon);
  if (Number.isFinite(la) && Number.isFinite(lo) && (la !== 0 || lo !== 0)) return [lo, la];
  const base = String(value || '中国')
    .split('-')[0]
    .replace(/省|市|自治区|壮族|回族|维吾尔|特别行政区/g, '');
  return chinaGeoCoordMap[base] || globalGeoCoordMap[base] || globalGeoCoordMap['中国'];
}

function nodeCoord(): [number, number] {
  return coordOf(String(node.value?.region || '中国'), node.value?.lat, node.value?.lon);
}

function syncDark(): void {
  dark = document.documentElement.classList.contains('dark');
}

/** 地图底图 + 节点涟漪 + 攻击轨迹线 */
async function initMap(): Promise<void> {
  if (!mapEl.value) return;
  try {
    const echarts = await import('echarts');
    chart = echarts.init(mapEl.value);
    const [worldRes, chinaRes] = await Promise.all([fetch(worldUrl), fetch(chinaUrl)]);
    const world = await worldRes.json();
    const china = await chinaRes.json();
    world.features = world.features.filter((f: any) => f.properties?.name !== 'China');
    world.features.push(...china.features);
    echarts.registerMap('firewall-world', world);
    chartReady = true;

    chart.setOption({
      animation: false,
      backgroundColor: 'transparent',
      tooltip: { trigger: 'item' },
      geo: {
        map: 'firewall-world',
        roam: true,
        zoom: 1.15,
        center: nodeCoord(),
        label: { show: false },
        itemStyle: {
          areaColor: dark ? 'rgba(15,23,42,.55)' : 'rgba(240,244,248,.7)',
          borderColor: dark ? 'rgba(255,255,255,.08)' : 'rgba(148,163,184,.35)',
          borderWidth: 1
        },
        emphasis: { itemStyle: { areaColor: dark ? '#0f172a' : '#eef2ff' } }
      },
      series: [
        {
          name: '轨迹',
          type: 'lines',
          coordinateSystem: 'geo',
          geoIndex: 0,
          effect: {
            show: true,
            period: 3,
            trailLength: 0.7,
            color: dark ? '#22d3ee' : '#4f46e5',
            symbolSize: 4,
            loop: false
          },
          lineStyle: { width: 1, opacity: 0.15, curveness: 0.3 },
          silent: true,
          data: []
        }
      ]
    });
    chart.on('georoam', () => {
      userRoamed = true;
    });
  } catch (err) {
    // 地图是增强展示：加载失败不影响其余遥测数据
    errorMessage.value = `地图加载失败：${err instanceof Error ? err.message : '未知错误'}`;
  }
}

/** 用最近记录刷新攻击轨迹（关闭轨迹时清空） */
function refreshLines(): void {
  if (!chart || !chartReady) return;
  if (!showTrajectory.value) {
    chart.setOption({ series: [{ data: [] }] });
    return;
  }
  const target = nodeCoord();
  const data = records.value.slice(-8).map(r => ({
    coords: [coordOf(r.region), target],
    lineStyle: { color: r.blocked ? '#ef4444' : dark ? '#ffffff' : '#6366f1', opacity: 0.5 },
    effect: { color: r.blocked ? '#ef4444' : dark ? '#22d3ee' : '#4f46e5', symbolSize: 4 }
  }));
  chart.setOption({ series: [{ data }] });
}

function resizeMap(): void {
  chart?.resize();
}

/** 拉取遥测数据（summary / records / challenge） */
async function load(showSpinner = false): Promise<void> {
  if (showSpinner) loading.value = true;
  errorMessage.value = '';
  try {
    const [sum, rows, chal] = await Promise.all([firewallSummary(), firewallRecords(100), firewallChallenge()]);
    summary.value = (sum as Summary) ?? {};
    records.value = Array.isArray(rows) ? rows : [];
    challenge.value = (chal as Record<string, unknown>) ?? {};
    refreshLines();
  } catch (err) {
    errorMessage.value = err instanceof Error ? err.message : '加载失败';
  } finally {
    if (showSpinner) loading.value = false;
  }
}

async function loadNode(): Promise<void> {
  try {
    node.value = (await firewallNode()) ?? {};
    if (chart && chartReady && !userRoamed) chart.setOption({ geo: { center: nodeCoord() } });
  } catch {
    // 节点信息缺失时地图仍可用默认锚点
  }
}

function startAutoRefresh(): void {
  stopAutoRefresh();
  if (!autoRefresh.value) return;
  refreshTimer = setInterval(() => {
    void load();
  }, 5000);
}

function stopAutoRefresh(): void {
  if (refreshTimer) {
    clearInterval(refreshTimer);
    refreshTimer = null;
  }
}

function openNodeDialog(): void {
  nodeDraft.value = { ...node.value };
  showNodeDialog.value = true;
}

async function saveNode(): Promise<void> {
  savingNode.value = true;
  try {
    const allowed = ['name', 'country', 'region', 'city', 'ip', 'lat', 'lon'];
    const payload: Record<string, unknown> = {};
    for (const key of allowed) {
      if (!Object.prototype.hasOwnProperty.call(nodeDraft.value, key)) continue;
      const value = nodeDraft.value[key];
      payload[key] = key === 'lat' || key === 'lon' ? (value === '' ? null : value) : value;
    }
    node.value = (await updateFirewallNode(payload)) ?? {};
    showNodeDialog.value = false;
    if (chart && chartReady) chart.setOption({ geo: { center: nodeCoord() } });
  } catch (err) {
    errorMessage.value = err instanceof Error ? err.message : '保存失败';
  } finally {
    savingNode.value = false;
  }
}

async function clearStats(): Promise<void> {
  const ok = await confirmDialog.ask({
    title: '清空遥测统计',
    message: '将清空累计计数、访问明细与地域/路径/IP 分布，且不可恢复。封禁与白名单不受影响。',
    confirmText: '清空统计',
    danger: true
  });
  if (!ok) return;
  try {
    await clearFirewallTelemetry();
    await load();
  } catch (err) {
    errorMessage.value = err instanceof Error ? err.message : '清空失败';
  }
}

async function exportData(): Promise<void> {
  try {
    await exportFirewallData(exportType.value, 500);
  } catch (err) {
    errorMessage.value = err instanceof Error ? err.message : '导出失败';
  }
}

watch(autoRefresh, startAutoRefresh);
watch(showTrajectory, refreshLines);
watch(node, () => {
  if (chart && chartReady && !userRoamed) chart.setOption({ geo: { center: nodeCoord() } });
});

onMounted(async () => {
  syncDark();
  darkObserver = new MutationObserver(syncDark);
  darkObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  window.addEventListener('resize', resizeMap);
  await Promise.all([load(true), loadNode()]);
  await initMap();
  refreshLines();
  startAutoRefresh();
});

onUnmounted(() => {
  stopAutoRefresh();
  darkObserver?.disconnect();
  window.removeEventListener('resize', resizeMap);
  chart?.dispose();
  chart = null;
});
</script>

<template>
  <div class="fw-dash">
    <div class="fw-toolbar">
      <div class="fw-toolbar__title">遥测大盘</div>
      <div class="fw-toolbar__actions">
        <label class="fw-toggle">
          <input v-model="autoRefresh" type="checkbox" />
          自动刷新
        </label>
        <label class="fw-toggle">
          <input v-model="showTrajectory" type="checkbox" />
          攻击轨迹
        </label>
        <select v-model="exportType" class="fw-select" aria-label="导出类型">
          <option value="blocks">封禁名单</option>
          <option value="whitelist">白名单</option>
          <option value="records">访问记录</option>
        </select>
        <button type="button" class="fw-btn fw-btn--primary" @click="openWall">全屏大屏 ↗</button>
        <button type="button" class="fw-btn" @click="exportData">导出</button>
        <button v-if="canWrite" type="button" class="fw-btn" @click="openNodeDialog">节点设置</button>
        <button v-if="canWrite" type="button" class="fw-btn fw-btn--danger" @click="clearStats">清空统计</button>
      </div>
    </div>

    <div v-if="errorMessage" class="fw-error" role="alert">{{ errorMessage }}</div>

    <div class="fw-kpis">
      <div class="fw-card fw-kpi">
        <span class="fw-kpi__label">总请求</span>
        <strong class="fw-kpi__value">{{ num(summary.totalRequests) }}</strong>
      </div>
      <div class="fw-card fw-kpi">
        <span class="fw-kpi__label">已拦截</span>
        <strong class="fw-kpi__value is-danger">{{ num(summary.totalBlocked) }}</strong>
      </div>
      <div class="fw-card fw-kpi">
        <span class="fw-kpi__label">拦截率</span>
        <strong class="fw-kpi__value">{{ pct(summary.totalBlocked) }}</strong>
      </div>
      <div class="fw-card fw-kpi">
        <span class="fw-kpi__label">挑战通过率</span>
        <strong class="fw-kpi__value">{{ challengeRate() }}</strong>
      </div>
    </div>

    <div class="fw-main">
      <div class="fw-card fw-map-card">
        <div class="fw-card__head">
          <span>攻击来源分布</span>
          <span class="fw-card__meta">{{ node.region || '—' }} · {{ node.ip || '—' }}</span>
        </div>
        <div ref="mapEl" class="fw-map"></div>
      </div>

      <div class="fw-card fw-log-card">
        <div class="fw-card__head">
          <span>实时访问</span>
          <span class="fw-card__meta">{{ summary.bufferedCount ?? 0 }} 条缓存</span>
        </div>
        <div class="fw-log">
          <div v-if="!records.length" class="fw-empty">暂无访问记录</div>
          <div v-for="(row, index) in [...records].reverse().slice(0, 40)" :key="index" class="fw-log__row">
            <span class="fw-log__flag" :class="{ 'is-blocked': row.blocked }"></span>
            <span class="fw-log__ip">{{ row.ip || '—' }}</span>
            <span class="fw-log__url" :title="String(row.url || '')">{{ row.url || '—' }}</span>
            <span class="fw-log__status" :class="{ 'is-blocked': row.blocked }">{{ row.statusCode ?? '—' }}</span>
          </div>
        </div>
      </div>
    </div>

    <div class="fw-bottom">
      <div class="fw-card fw-rank">
        <div class="fw-card__head">地域排行</div>
        <div class="fw-rank__body">
          <div v-if="!(summary.topRegions || []).length" class="fw-empty">暂无数据</div>
          <div v-for="(item, i) in summary.topRegions || []" :key="`r-${i}`" class="fw-rank__row">
            <span class="fw-rank__name">{{ item.region }}</span>
            <span class="fw-rank__bar"><i :style="{ width: `${rankWidth(item.count)}%` }"></i></span>
            <span class="fw-rank__count">{{ item.count }}</span>
          </div>
        </div>
      </div>
      <div class="fw-card fw-rank">
        <div class="fw-card__head">高频路径</div>
        <div class="fw-rank__body">
          <div v-if="!(summary.topPaths || []).length" class="fw-empty">暂无数据</div>
          <div v-for="(item, i) in summary.topPaths || []" :key="`p-${i}`" class="fw-rank__row">
            <span class="fw-rank__name" :title="item.path">{{ item.path }}</span>
            <span class="fw-rank__bar"><i :style="{ width: `${rankWidth(item.count)}%` }"></i></span>
            <span class="fw-rank__count">{{ item.count }}</span>
          </div>
        </div>
      </div>
      <div class="fw-card fw-rank">
        <div class="fw-card__head">来源 IP</div>
        <div class="fw-rank__body">
          <div v-if="!(summary.topIps || []).length" class="fw-empty">暂无数据</div>
          <div v-for="(item, i) in summary.topIps || []" :key="`i-${i}`" class="fw-rank__row">
            <span class="fw-rank__name">{{ item.ip }}</span>
            <span class="fw-rank__bar"><i :style="{ width: `${rankWidth(item.count)}%` }"></i></span>
            <span class="fw-rank__count">{{ item.count }}</span>
          </div>
        </div>
      </div>
    </div>

    <Teleport to="body">
      <div v-if="showNodeDialog" class="fw-mask" @click.self="showNodeDialog = false">
        <div class="fw-dialog" role="dialog" aria-modal="true" aria-label="节点设置">
          <div class="fw-dialog__head">
            <span>节点设置</span>
            <button type="button" class="fw-dialog__close" aria-label="关闭" @click="showNodeDialog = false">×</button>
          </div>
          <div class="fw-dialog__body">
            <label class="fw-field">
              <span>名称</span>
              <input v-model="nodeDraft.name" type="text" maxlength="100" />
            </label>
            <label class="fw-field">
              <span>国家</span>
              <input v-model="nodeDraft.country" type="text" maxlength="100" />
            </label>
            <label class="fw-field">
              <span>省份</span>
              <input v-model="nodeDraft.region" type="text" maxlength="100" />
            </label>
            <label class="fw-field">
              <span>城市</span>
              <input v-model="nodeDraft.city" type="text" maxlength="100" />
            </label>
            <label class="fw-field">
              <span>公网 IP</span>
              <input v-model="nodeDraft.ip" type="text" maxlength="100" />
            </label>
            <label class="fw-field">
              <span>纬度</span>
              <input v-model="nodeDraft.lat" type="number" step="any" min="-90" max="90" />
            </label>
            <label class="fw-field">
              <span>经度</span>
              <input v-model="nodeDraft.lon" type="number" step="any" min="-180" max="180" />
            </label>
          </div>
          <div class="fw-dialog__foot">
            <button type="button" class="fw-btn" @click="showNodeDialog = false">取消</button>
            <button type="button" class="fw-btn fw-btn--primary" :disabled="savingNode" @click="saveNode">保存</button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.fw-dash {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding-top: 14px;
}

.fw-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
.fw-toolbar__title {
  font-size: 15px;
  font-weight: 700;
  color: var(--mauth-text, inherit);
}
.fw-toolbar__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}
.fw-toggle {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  color: var(--mauth-text-mid, inherit);
}
.fw-toggle input {
  accent-color: var(--mauth-accent, #6366f1);
}
.fw-select,
.fw-btn {
  font: inherit;
  font-size: 12px;
  padding: 5px 10px;
  border-radius: var(--mauth-radius-sm, 6px);
  border: 1px solid var(--mauth-border, rgba(127, 127, 127, 0.3));
  background: var(--mauth-surface, transparent);
  color: var(--mauth-text, inherit);
  cursor: pointer;
}
.fw-btn:hover {
  border-color: var(--mauth-accent, #6366f1);
}
.fw-btn--primary {
  background: var(--mauth-accent, #6366f1);
  color: #fff;
  border-color: transparent;
}
.fw-btn--danger {
  color: #ef4444;
  border-color: rgba(239, 68, 68, 0.4);
}
.fw-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.fw-error {
  padding: 8px 12px;
  border-radius: 8px;
  background: rgba(239, 68, 68, 0.1);
  color: #ef4444;
  font-size: 12px;
}

.fw-card {
  background: var(--mauth-surface, rgba(255, 255, 255, 0.6));
  border: 1px solid var(--mauth-border-soft, rgba(127, 127, 127, 0.18));
  border-radius: 14px;
  backdrop-filter: blur(12px);
  overflow: hidden;
}
.fw-card__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--mauth-border-soft, rgba(127, 127, 127, 0.18));
  font-size: 12px;
  font-weight: 700;
  color: var(--mauth-text-mid, inherit);
}
.fw-card__meta {
  font-size: 11px;
  font-weight: 400;
  opacity: 0.75;
}

.fw-kpis {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
}
.fw-kpi {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 14px 16px;
}
.fw-kpi__label {
  font-size: 12px;
  color: var(--mauth-text-mid, inherit);
}
.fw-kpi__value {
  font-size: 24px;
  line-height: 1.2;
  color: var(--mauth-text, inherit);
}
.fw-kpi__value.is-danger {
  color: #ef4444;
}

.fw-main {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 360px;
  gap: 12px;
}
.fw-map {
  height: 400px;
  width: 100%;
}
.fw-map-card {
  height: 440px;
}
.fw-log-card {
  display: flex;
  flex-direction: column;
  /* 固定高度：日志行数增长时只在内部滚动，不撑高 grid row 连带把地图卡片拉高 */
  height: 440px;
  min-height: 0;
}
.fw-log {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 4px 0;
}
.fw-log__row {
  display: grid;
  grid-template-columns: 6px 110px minmax(0, 1fr) 40px;
  align-items: center;
  gap: 8px;
  padding: 5px 12px;
  font-size: 11px;
  border-bottom: 1px solid var(--mauth-border-soft, rgba(127, 127, 127, 0.12));
}
.fw-log__flag {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #22c55e;
}
.fw-log__flag.is-blocked {
  background: #ef4444;
}
.fw-log__ip {
  font-family: ui-monospace, monospace;
  opacity: 0.85;
}
.fw-log__url {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.fw-log__status {
  text-align: right;
  opacity: 0.75;
}
.fw-log__status.is-blocked {
  color: #ef4444;
  opacity: 1;
}

.fw-bottom {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
}
.fw-rank__body {
  max-height: 220px;
  overflow-y: auto;
  padding: 6px 12px 10px;
}
.fw-rank__row {
  display: grid;
  grid-template-columns: minmax(90px, 1fr) minmax(60px, 1.2fr) 44px;
  align-items: center;
  gap: 8px;
  padding: 5px 0;
  font-size: 11px;
}
.fw-rank__name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.fw-rank__bar {
  height: 5px;
  border-radius: 4px;
  background: var(--mauth-border-soft, rgba(127, 127, 127, 0.18));
  overflow: hidden;
}
.fw-rank__bar i {
  display: block;
  height: 100%;
  border-radius: 4px;
  background: var(--mauth-accent, #6366f1);
}
.fw-rank__count {
  text-align: right;
  opacity: 0.75;
}
.fw-empty {
  padding: 18px 4px;
  text-align: center;
  font-size: 12px;
  opacity: 0.6;
}

.fw-mask {
  position: fixed;
  inset: 0;
  z-index: 2000;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.45);
  backdrop-filter: blur(3px);
}
.fw-dialog {
  width: min(480px, calc(100vw - 32px));
  max-height: calc(100vh - 64px);
  overflow: hidden;
  display: flex;
  flex-direction: column;
  border-radius: 16px;
  background: var(--mauth-surface, #fff);
  border: 1px solid var(--mauth-border, rgba(127, 127, 127, 0.3));
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.28);
}
.fw-dialog__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 18px;
  border-bottom: 1px solid var(--mauth-border-soft, rgba(127, 127, 127, 0.18));
  font-weight: 700;
}
.fw-dialog__close {
  border: 0;
  background: transparent;
  color: var(--mauth-text-mid, inherit);
  font-size: 20px;
  line-height: 1;
  cursor: pointer;
}
.fw-dialog__body {
  padding: 12px 18px;
  overflow-y: auto;
}
.fw-field {
  display: grid;
  grid-template-columns: 100px minmax(0, 1fr);
  align-items: center;
  gap: 10px;
  margin-bottom: 10px;
  font-size: 12px;
}
.fw-field input {
  width: 100%;
  box-sizing: border-box;
  font: inherit;
  font-size: 12px;
  padding: 6px 8px;
  border-radius: var(--mauth-radius-sm, 6px);
  border: 1px solid var(--mauth-border, rgba(127, 127, 127, 0.3));
  background: var(--mauth-surface, transparent);
  color: var(--mauth-text, inherit);
}
.fw-dialog__foot {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  padding: 12px 18px;
  border-top: 1px solid var(--mauth-border-soft, rgba(127, 127, 127, 0.18));
}

@media (max-width: 1000px) {
  .fw-kpis {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .fw-main,
  .fw-bottom {
    grid-template-columns: minmax(0, 1fr);
  }
  .fw-map {
    height: 280px;
  }
  .fw-map-card,
  .fw-log-card {
    height: 320px;
  }
}
</style>

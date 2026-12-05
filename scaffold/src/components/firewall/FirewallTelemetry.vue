<script setup lang="ts">
import { useI18n } from 'vue-i18n';
const { t: __i18nT } = useI18n();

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
import { Globe, MapPin, RefreshCw } from 'lucide-vue-next';
import { chinaGeoCoordMap, globalGeoCoordMap, sourceCoordOf } from '@/utils/firewall-geo';
import worldUrl from '@/assets/maps/world.json?url';
import chinaUrl from '@/assets/maps/china_full.json?url';
import { useAuthStore } from '@/stores/auth';
import { useConfirmStore } from '@/stores/confirm';
import {
  clearFirewallTelemetry,
  detectFirewallNode,
  exportFirewallData,
  firewallChallenge,
  firewallNode,
  firewallPanel,
  firewallRecords,
  firewallSummary,
  updateFirewallNode,
  updateFirewallSettings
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
  lat?: number;
  lon?: number;
  method?: string;
  statusCode?: number;
  blocked?: boolean;
  reason?: string;
  apiName?: string;
  time?: string;
  createdAt?: string;
  timestamp?: number;
}

const auth = useAuthStore();
const confirmDialog = useConfirmStore();
const canWrite = computed(() => auth.hasPermission('admin:firewall:write'));
const canWall = computed(() => auth.hasPermission('admin:firewall:wall'));

const summary = ref<Summary>({});
const records = ref<FireRecord[]>([]);
const challenge = ref<Record<string, unknown>>({});
const node = ref<Record<string, unknown>>({});
const loading = ref(false);
const errorMessage = ref('');
const autoRefresh = ref(true);
const showTrajectory = ref(true);
/** 后端面板值：仅当切换与它不同时才写回，避免加载时反向保存一次 */
let savedTrajectory = true;
let panelReady = false;
const exportType = ref<'blocks' | 'whitelist' | 'records'>('blocks');
const showNodeDialog = ref(false);
const savingNode = ref(false);
const detectingNode = ref(false);
const nodeDraft = ref<Record<string, unknown>>({});
const nodeDetectInfo = ref('');
/** 节点弹窗：定位数据源与切换反馈 */
const activeIpApi = ref('auto');
const savingSource = ref(false);
const IP_SOURCES = [
  { id: 'auto', label: __i18nT('自动选择'), desc: __i18nT('依次尝试可用源，最稳') },
  { id: 'ip-api', label: 'ip-api.com', desc: __i18nT('国内中文归属地，字段最全') },
  { id: 'ipwho', label: 'ipwho.is', desc: __i18nT('免费无 Key，字段齐全') },
  { id: 'ipip', label: __i18nT('国内出口'), desc: __i18nT('ipip.net 视角，无坐标') },
  { id: 'ipify', label: 'ipify', desc: __i18nT('只给 IP，本地库补归属地') }
] as const;
type IpSourceId = (typeof IP_SOURCES)[number]['id'];

let refreshTimer: ReturnType<typeof setInterval> | null = null;
/** 攻击轨迹增量缓冲：与全屏大屏口径一致，逐条流入而非每次 load 全量重画 */
const eventBuffer: FireRecord[] = [];
let lastSeenTs = 0;
let batchTimer: ReturnType<typeof setInterval> | null = null;
let dark = false;
let darkObserver: MutationObserver | null = null;

/** 地图状态（echarts 动态加载，避免进主 bundle） */
const mapEl = ref<HTMLElement | null>(null);
let chart: any = null;
let chartReady = false;
let userRoamed = false;
/** 防御节点在地图上的屏幕像素坐标（HTML overlay 涟漪标记，与全屏大屏一致） */
const nodePixel = ref<[number, number] | null>(null);

/** 中国省份：与 GeoJSON feature.properties.name 完全一致才高亮 */
const CHINA_PROVINCES = [
  '北京市', '天津市', '河北省', '山西省', '内蒙古自治区', '辽宁省', '吉林省', '黑龙江省',
  '上海市', '江苏省', '浙江省', '安徽省', '福建省', '江西省', '山东省', '河南省',
  '湖北省', '湖南省', '广东省', '广西壮族自治区', '海南省', '重庆市', '四川省', '贵州省',
  '云南省', '西藏自治区', '陕西省', '甘肃省', '青海省', '宁夏回族自治区',
  '新疆维吾尔自治区', '台湾省', '香港特别行政区', '澳门特别行政区'
];

/**
 * 中国省份高亮样式（暗色用青色渐变，亮色用靛蓝渐变）
 *
 * 🔴 暗色下底图必须靠这组高亮 + 更亮的边框才能看清，否则整张地图融进背景。
 */
function highlightRegions(): any[] {
  const names = [...CHINA_PROVINCES];
  const country = String(node.value?.country || '');
  if (country && country !== '中国') {
    const map: Record<string, string> = {
      日本: 'Japan', 美国: 'United States', 德国: 'Germany', 俄罗斯: 'Russia',
      英国: 'United Kingdom', 法国: 'France', 新加坡: 'Singapore'
    };
    names.push(map[country] || country);
  }
  return names.map(name => ({
    name,
    itemStyle: {
      areaColor: {
        type: 'linear', x: 0, y: 0, x2: 0, y2: 1,
        colorStops: dark
          ? [{ offset: 0, color: 'rgba(6,182,212,.28)' }, { offset: 1, color: 'rgba(6,182,212,.08)' }]
          : [{ offset: 0, color: 'rgba(99,102,241,.28)' }, { offset: 1, color: 'rgba(165,180,252,.12)' }]
      },
      borderColor: dark ? 'rgba(34,211,238,.65)' : 'rgba(79,70,229,.6)',
      borderWidth: 1.5,
      shadowBlur: 18,
      shadowColor: dark ? 'rgba(6,182,212,.4)' : 'rgba(79,70,229,.2)'
    }
  }));
}

/** 把防御节点经纬度换算成屏幕像素，驱动 HTML 涟漪标记 */
function updateNodePixel(): void {
  if (!chart || !chartReady || !node.value || !Object.keys(node.value).length) return;
  try {
    const px = chart.convertToPixel('geo', nodeCoord());
    if (px && !Number.isNaN(px[0]) && !Number.isNaN(px[1])) nodePixel.value = [px[0], px[1]];
  } catch {
    // 图表未就绪时 convertToPixel 可能抛错，忽略
  }
}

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

/** 路径简化（与全屏大屏 PathList 一致）：去掉 /api/v1 前缀，空路径显示 / */
function simplifyPath(path?: string): string {
  if (!path) return '---';
  const p = String(path).replace(/^\/api\/v1/, '');
  return p === '' ? '/' : p;
}

/** 地域字符串（如「河南-郑州」）→ 经纬度；节点有显式坐标时优先用坐标 */
function coordOf(value?: string, lat?: unknown, lon?: unknown): [number, number] {
  const la = Number(lat);
  const lo = Number(lon);
  if (Number.isFinite(la) && Number.isFinite(lo) && (la !== 0 || lo !== 0)) return [lo, la];
  const base = String(value || __i18nT('中国'))
    .split('-')[0]
    .replace(/省|市|自治区|壮族|回族|维吾尔|特别行政区/g, '');
  return chinaGeoCoordMap[base] || globalGeoCoordMap[base] || globalGeoCoordMap['中国'];
}

function nodeCoord(): [number, number] {
  return coordOf(String(node.value?.region || __i18nT('中国')), node.value?.lat, node.value?.lon);
}

function syncDark(): void {
  dark = document.documentElement.classList.contains('dark');
  // 主题切换时同步刷新地图配色，否则暗色下底图仍是亮色配置（或反之）
  if (chart && chartReady) {
    chart.setOption({
      geo: {
        itemStyle: {
          areaColor: dark ? 'rgba(30,41,59,.85)' : 'rgba(240,244,248,.75)',
          borderColor: dark ? 'rgba(148,163,184,.35)' : 'rgba(148,163,184,.4)'
        },
        emphasis: { itemStyle: { borderColor: dark ? '#22d3ee' : '#4f46e5' } },
        regions: highlightRegions()
      },
      series: [{ name: __i18nT(__i18nT('轨迹')), effect: { color: dark ? '#22d3ee' : '#4f46e5' } }]
    });
    setTimeout(updateNodePixel, 50);
  }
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
        zoom: 1.2,
        center: nodeCoord(),
        label: { show: false },
        itemStyle: {
          // 暗色下底图必须够亮：原 rgba(15,23,42,.55) 与深色面板融在一起，几乎看不见
          areaColor: dark ? 'rgba(30,41,59,.85)' : 'rgba(240,244,248,.75)',
          borderColor: dark ? 'rgba(148,163,184,.35)' : 'rgba(148,163,184,.4)',
          borderWidth: 1
        },
        emphasis: {
          itemStyle: {
            areaColor: dark ? '#0f172a' : '#eef2ff',
            borderColor: dark ? '#22d3ee' : '#4f46e5',
            borderWidth: 2
          }
        },
        regions: highlightRegions()
      },
      series: [
        {
          name: __i18nT(__i18nT('轨迹')),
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
          lineStyle: { width: 1, opacity: 0.25, curveness: 0.3 },
          silent: true,
          data: []
        }
      ]
    });
    chart.on('georoam', () => {
      userRoamed = true;
      updateNodePixel();
    });
    chart.on('finished', updateNodePixel);
    setTimeout(updateNodePixel, 150);
  } catch (err) {
    // 地图是增强展示：加载失败不影响其余遥测数据
    errorMessage.value = `地图加载失败：${err instanceof Error ? err.message : __i18nT('未知错误')}`;
  }
}

/** 记录时间归一（后端遥测字段是 time ISO 字符串） */
function recordTs(row: FireRecord): number {
  const raw = row.time ?? row.createdAt ?? row.timestamp;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  if (typeof raw === 'string' && raw) {
    const t = new Date(raw).getTime();
    return Number.isFinite(t) ? t : 0;
  }
  return 0;
}

/** 把本次快照里的新记录放进缓冲（时间正序，尾部最新） */
function bufferNewEvents(rows: FireRecord[]): void {
  if (!rows.length) return;
  const fresh = rows.filter(r => {
    const ts = recordTs(r);
    return ts > 0 && ts > lastSeenTs;
  });
  if (!fresh.length) return;
  lastSeenTs = Math.max(...fresh.map(recordTs));
  if (showTrajectory.value) eventBuffer.push(...fresh.slice(-6));
}

/** 关闭轨迹时立刻清空画布与缓冲 */
function clearTrajectory(): void {
  eventBuffer.length = 0;
  if (chart && chartReady) chart.setOption({ series: [{ name: __i18nT(__i18nT('轨迹')), data: [] }] });
}

/** 300ms 批量把缓冲里的新事件补成轨迹线，并淘汰 3.5s 前的旧线 */
function startBatchProcessor(): void {
  stopBatchProcessor();
  batchTimer = setInterval(() => {
    if (!chart || !chartReady) return;
    type LineItem = {
      timestamp?: number;
      coords?: Array<[number, number]>;
      lineStyle?: Record<string, unknown>;
      effect?: Record<string, unknown>;
    };
    const lines = (chart.getOption()?.series?.[0]?.data as LineItem[]) || [];
    if (!eventBuffer.length && !lines.length) return;
    const now = Date.now();
    const kept: LineItem[] = lines.filter(l => now - Number(l.timestamp || 0) < 3500);
    if (!showTrajectory.value) {
      if (kept.length) chart.setOption({ series: [{ name: __i18nT(__i18nT('轨迹')), data: [] }] });
      eventBuffer.length = 0;
      return;
    }
    const target = nodeCoord();
    while (eventBuffer.length) {
      const event = eventBuffer.shift();
      if (!event) continue;
      const color = event.blocked ? '#ef4444' : dark ? '#ffffff' : '#6366f1';
      kept.push({
        timestamp: now,
        coords: [sourceCoordOf(event), target],
        lineStyle: { color, opacity: 0.5 },
        effect: { show: true, color: event.blocked ? '#ef4444' : dark ? '#22d3ee' : '#4f46e5', symbolSize: 4, loop: false }
      });
    }
    chart.setOption({ series: [{ name: __i18nT(__i18nT('轨迹')), data: kept }] });
  }, 300);
}

function stopBatchProcessor(): void {
  if (batchTimer) {
    clearInterval(batchTimer);
    batchTimer = null;
  }
}

function resizeMap(): void {
  chart?.resize();
  setTimeout(updateNodePixel, 50);
}

/** 拉取遥测数据（summary / records / challenge） */
async function load(showSpinner = false): Promise<void> {
  if (showSpinner) loading.value = true;
  errorMessage.value = '';
  try {
    const [sum, rows, chal] = await Promise.all([firewallSummary(), firewallRecords(100), firewallChallenge()]);
    summary.value = (sum as Summary) ?? {};
    const next = Array.isArray(rows) ? (rows as FireRecord[]) : [];
    records.value = next;
    bufferNewEvents(next);
    challenge.value = (chal as Record<string, unknown>) ?? {};
  } catch (err) {
    errorMessage.value = err instanceof Error ? err.message : __i18nT('加载失败');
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

/** 读取后端面板配置：轨迹开关以服务端值为准，不再只用本地 ref 默认值 */
async function loadPanel(): Promise<void> {
  try {
    const panel = await firewallPanel();
    if (typeof panel?.showTrajectory === 'boolean') {
      savedTrajectory = panel.showTrajectory;
      showTrajectory.value = panel.showTrajectory;
    }
    // 旧面板值（sohu / ipapi / baidu）与失效的 ipinfo 统一归一为 auto
    const rawSource = String(panel?.activeIpApi || 'auto');
    activeIpApi.value = IP_SOURCES.some(item => item.id === rawSource) ? (rawSource as IpSourceId) : 'auto';
  } catch {
    // 面板配置读取失败：保留本地默认值，大盘其余功能不受影响
  } finally {
    panelReady = true;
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

/** 打开设置先刷新一次服务端节点，避免拿旧值改完把别人刚改的覆盖回去 */
async function openNodeDialog(): Promise<void> {
  await loadNode();
  nodeDraft.value = { ...node.value };
  nodeDetectInfo.value = '';
  showNodeDialog.value = true;
}

/** 自动探测出口 IP：只回填草稿，不覆盖节点名、不落盘，保存仍需人工确认 */
async function detectNode(): Promise<void> {
  detectingNode.value = true;
  nodeDetectInfo.value = '';
  try {
    const info = await detectFirewallNode(activeIpApi.value);
    for (const key of ['ip', 'country', 'region', 'city', 'lat', 'lon']) {
      const value = info[key];
      if (value === undefined || value === null || value === '') continue;
      // 0 不是合法经纬度：探测失败时后端可能给 0，不能拿它覆盖已有坐标
      if ((key === 'lat' || key === 'lon') && Number(value) === 0) continue;
      nodeDraft.value[key] = value;
    }
    const label = IP_SOURCES.find(item => item.id === info.source)?.label || String(info.source || __i18nT('未知源'));
    nodeDetectInfo.value = `已获取 ${String(info.ip || '—')}（来源 ${label}），请确认后保存`;
  } catch (err) {
    nodeDetectInfo.value = `自动获取失败：${err instanceof Error ? err.message : __i18nT('未知错误')}；可手动填写或切换数据源`;
  } finally {
    detectingNode.value = false;
  }
}

/** 切换定位数据源：立即写回服务端，下次自动获取即按新源查询 */
async function selectSource(id: IpSourceId): Promise<void> {
  if (id === activeIpApi.value) return;
  const previous = activeIpApi.value;
  activeIpApi.value = id;
  savingSource.value = true;
  try {
    await updateFirewallSettings({ activeIpApi: id });
    nodeDetectInfo.value = `数据源已切换为 ${IP_SOURCES.find(item => item.id === id)?.label || id}`;
  } catch (err) {
    activeIpApi.value = previous;
    nodeDetectInfo.value = err instanceof Error ? `数据源保存失败：${err.message}` : __i18nT('数据源保存失败，已还原');
  } finally {
    savingSource.value = false;
  }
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
    userRoamed = false;
    if (chart && chartReady) chart.setOption({ geo: { center: nodeCoord(), regions: highlightRegions() } });
    updateNodePixel();
  } catch (err) {
    errorMessage.value = err instanceof Error ? err.message : __i18nT('保存失败');
  } finally {
    savingNode.value = false;
  }
}

async function clearStats(): Promise<void> {
  const ok = await confirmDialog.ask({
    title: __i18nT('清空遥测统计'),
    message: __i18nT('将清空累计计数、访问明细与地域/路径/IP 分布，且不可恢复。封禁与白名单不受影响。'),
    confirmText: __i18nT('清空统计'),
    danger: true
  });
  if (!ok) return;
  try {
    await clearFirewallTelemetry();
    lastSeenTs = 0;
    clearTrajectory();
    await load();
  } catch (err) {
    errorMessage.value = err instanceof Error ? err.message : __i18nT('清空失败');
  }
}

async function exportData(): Promise<void> {
  try {
    await exportFirewallData(exportType.value, 500);
  } catch (err) {
    errorMessage.value = err instanceof Error ? err.message : __i18nT('导出失败');
  }
}

watch(autoRefresh, startAutoRefresh);
watch(showTrajectory, async value => {
  if (!value) clearTrajectory();
  // 加载尚未完成 / 与服务端值相同（含加载回填）：不写回，避免误触发审计
  if (!panelReady || value === savedTrajectory) return;
  // 无 WRITE 权限：保留本地临时切换（只影响本页观察），不尝试写后端
  if (!canWrite.value) return;
  try {
    await updateFirewallSettings({ showTrajectory: value });
    savedTrajectory = value;
  } catch (err) {
    errorMessage.value = `轨迹开关保存失败：${err instanceof Error ? err.message : __i18nT('未知错误')}`;
    showTrajectory.value = savedTrajectory;
  }
});
watch(node, () => {
  if (chart && chartReady && !userRoamed) chart.setOption({ geo: { center: nodeCoord(), regions: highlightRegions() } });
  updateNodePixel();
});

onMounted(async () => {
  syncDark();
  darkObserver = new MutationObserver(syncDark);
  darkObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  window.addEventListener('resize', resizeMap);
  await Promise.all([load(true), loadNode(), loadPanel()]);
  await initMap();
  startBatchProcessor();
  startAutoRefresh();
});

onUnmounted(() => {
  stopAutoRefresh();
  stopBatchProcessor();
  darkObserver?.disconnect();
  window.removeEventListener('resize', resizeMap);
  chart?.dispose();
  chart = null;
});
</script>

<template>
  <div class="fw-dash">
    <div class="fw-toolbar">
      <div class="fw-toolbar__title">{{ __i18nT(__i18nT('遥测大盘')) }}</div>
      <div class="fw-toolbar__actions">
        <!-- 观察类：刷新与轨迹 -->
        <div class="fw-toolbar__group">
          <label class="fw-toggle">
            <input v-model="autoRefresh" type="checkbox" />
            {{ __i18nT(__i18nT('自动刷新')) }}
          </label>
          <label class="fw-toggle" :title="canWrite ? __i18nT('切换会保存到服务端，对所有面板生效') : __i18nT('无写权限：仅本页临时切换')">
            <input v-model="showTrajectory" type="checkbox" />
            {{ __i18nT(__i18nT('攻击轨迹')) }}
          </label>
        </div>
        <!-- 数据类：导出类型与导出 -->
        <div class="fw-toolbar__group">
          <select v-model="exportType" class="fw-select" :aria-label="__i18nT(__i18nT('导出类型'))">
            <option value="blocks">{{ __i18nT(__i18nT('封禁名单')) }}</option>
            <option value="whitelist">{{ __i18nT(__i18nT('白名单')) }}</option>
            <option value="records">{{ __i18nT(__i18nT('访问记录')) }}</option>
          </select>
          <button type="button" class="fw-btn" @click="exportData">{{ __i18nT(__i18nT('导出')) }}</button>
        </div>
        <!-- 操作类：高危操作放最后，和观察控件拉开距离防误点 -->
        <div class="fw-toolbar__group">
          <button v-if="canWall" type="button" class="fw-btn fw-btn--primary" @click="openWall">{{ __i18nT(__i18nT('全屏大屏 ↗')) }}</button>
          <button v-if="canWrite" type="button" class="fw-btn" @click="openNodeDialog">{{ __i18nT(__i18nT('节点设置')) }}</button>
          <button v-if="canWrite" type="button" class="fw-btn fw-btn--danger" @click="clearStats">{{ __i18nT(__i18nT('清空统计')) }}</button>
        </div>
      </div>
    </div>

    <div v-if="errorMessage" class="fw-error" role="alert">{{ errorMessage }}</div>

    <div class="fw-kpis">
      <div class="fw-card fw-kpi">
        <span class="fw-kpi__label">{{ __i18nT(__i18nT('总请求')) }}</span>
        <strong class="fw-kpi__value">{{ num(summary.totalRequests) }}</strong>
      </div>
      <div class="fw-card fw-kpi">
        <span class="fw-kpi__label">{{ __i18nT(__i18nT('已拦截')) }}</span>
        <strong class="fw-kpi__value is-danger">{{ num(summary.totalBlocked) }}</strong>
      </div>
      <div class="fw-card fw-kpi">
        <span class="fw-kpi__label">{{ __i18nT(__i18nT('拦截率')) }}</span>
        <strong class="fw-kpi__value">{{ pct(summary.totalBlocked) }}</strong>
      </div>
      <div class="fw-card fw-kpi">
        <span class="fw-kpi__label">{{ __i18nT(__i18nT('挑战通过率')) }}</span>
        <strong class="fw-kpi__value">{{ challengeRate() }}</strong>
      </div>
    </div>

    <div class="fw-main">
      <div class="fw-card fw-map-card">
        <div class="fw-card__head">
          <span>{{ __i18nT(__i18nT('攻击来源分布')) }}</span>
          <span class="fw-card__meta">{{ node.region || '—' }} · {{ node.ip || '—' }}</span>
        </div>
        <div class="fw-map-wrap">
          <div ref="mapEl" class="fw-map"></div>
          <!-- 背景光晕 + 防御节点涟漪（与全屏大屏一致，绕开 ECharts 多 canvas 同步） -->
          <div class="fw-map-glow"></div>
          <div v-if="nodePixel" class="fw-map-node" :style="{ transform: `translate(${nodePixel[0]}px, ${nodePixel[1]}px)` }">
            <div class="fw-map-node__core">
              <i class="fw-map-node__ripple"></i>
              <i class="fw-map-node__ripple fw-map-node__ripple--delay"></i>
              <i class="fw-map-node__dot"></i>
            </div>
            <div class="fw-map-node__label">
              <span class="fw-map-node__code">{{ String(node.name || 'CORE') }}</span>
              <span>{{ String(node.country || __i18nT('未知')) }} · {{ String(node.region || __i18nT('未知')) }}</span>
            </div>
          </div>
        </div>
      </div>

      <div class="fw-card fw-log-card">
        <div class="fw-card__head">
          <span>{{ __i18nT(__i18nT('实时访问')) }}</span>
          <span class="fw-card__meta">{{ summary.bufferedCount ?? 0 }}{{ __i18nT('条缓存') }}</span>
        </div>
        <div class="fw-log">
          <div v-if="!records.length" class="fw-empty">{{ __i18nT(__i18nT('暂无访问记录')) }}</div>
          <div v-for="(row, index) in [...records].reverse().slice(0, 40)" :key="`${row.time || row.createdAt || ''}-${row.ip || ''}-${index}`" class="fw-log__row">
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
        <div class="fw-card__head">{{ __i18nT(__i18nT('地域排行')) }}</div>
        <div class="fw-rank__body">
          <div v-if="!(summary.topRegions || []).length" class="fw-empty">{{ __i18nT(__i18nT('暂无数据')) }}</div>
          <div v-for="(item, i) in summary.topRegions || []" :key="`r-${i}`" class="fw-rank__row">
            <span class="fw-rank__name">{{ item.region }}</span>
            <span class="fw-rank__bar"><i :style="{ width: `${rankWidth(item.count)}%` }"></i></span>
            <span class="fw-rank__count">{{ item.count }}</span>
          </div>
        </div>
      </div>
      <div class="fw-card fw-rank">
        <div class="fw-card__head">{{ __i18nT(__i18nT('高频路径')) }}</div>
        <div class="fw-rank__body fw-rank__body--path">
          <div v-if="!(summary.topPaths || []).length" class="fw-empty">{{ __i18nT(__i18nT('暂无数据')) }}</div>
          <div v-for="(item, i) in summary.topPaths || []" :key="`p-${i}`" class="fw-path-card">
            <div class="fw-path-card__line">
              <div class="fw-path-card__info">
                <span class="fw-path-card__label">
                  {{ __i18nT(__i18nT('接口')) }}
                  <em v-if="item.apiName">{{ item.apiName }}</em>
                </span>
                <b :title="String(item.path || '')">{{ simplifyPath(item.path) }}</b>
              </div>
              <div class="fw-path-card__hits"><span>{{ __i18nT(__i18nT('次数')) }}</span><b>{{ item.count }}</b></div>
            </div>
            <span class="fw-rank__bar"><i :style="{ width: `${rankWidth(item.count)}%` }"></i></span>
          </div>
        </div>
      </div>
      <div class="fw-card fw-rank">
        <div class="fw-card__head">{{ __i18nT(__i18nT('来源 IP')) }}</div>
        <div class="fw-rank__body">
          <div v-if="!(summary.topIps || []).length" class="fw-empty">{{ __i18nT(__i18nT('暂无数据')) }}</div>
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
        <div class="fw-dialog" role="dialog" aria-modal="true" :aria-label="__i18nT(__i18nT('节点设置'))">
          <div class="fw-dialog__head">
            <div class="fw-dialog__title">
              <span class="fw-dialog__icon"><MapPin :size="18" /></span>
              <div>
                <strong>{{ __i18nT(__i18nT('节点设置')) }}</strong>
                <small>{{ __i18nT(__i18nT('设置地图锚点与定位数据源')) }}</small>
              </div>
            </div>
            <button type="button" class="fw-dialog__close" :aria-label="__i18nT(__i18nT('关闭'))" @click="showNodeDialog = false">×</button>
          </div>
          <div class="fw-dialog__body">
            <div class="fw-dialog__section">
              <div class="fw-dialog__section-head"><Globe :size="14" />{{ __i18nT(__i18nT('定位数据源')) }}</div>
              <div class="fw-dialog__sources">
                <button
                  v-for="source in IP_SOURCES"
                  :key="source.id"
                  type="button"
                  class="fw-dialog__source"
                  :class="{ 'is-active': activeIpApi === source.id }"
                  :disabled="savingSource"
                  @click="selectSource(source.id)"
                >
                  <span class="fw-dialog__source-top">
                    <strong>{{ source.label }}</strong>
                    <i v-if="activeIpApi === source.id" class="fw-dialog__source-dot"></i>
                  </span>
                  <small>{{ source.desc }}</small>
                </button>
              </div>
              <button
                type="button"
                class="fw-btn fw-btn--primary fw-dialog__detect"
                :disabled="detectingNode"
                @click="detectNode"
              >
                <RefreshCw :size="15" :class="{ 'is-spin': detectingNode }" />
                {{ detectingNode ? __i18nT('正在获取…') : __i18nT('自动获取当前 IP') }}
              </button>
              <p v-if="nodeDetectInfo" class="fw-dialog__hint" role="status">{{ nodeDetectInfo }}</p>
            </div>

            <div class="fw-dialog__section">
              <div class="fw-dialog__section-head"><MapPin :size="14" />{{ __i18nT(__i18nT('节点信息')) }}</div>
              <div class="fw-dialog__fields">
                <label class="fw-field">
                  <span>{{ __i18nT(__i18nT('名称')) }}</span>
                  <input v-model="nodeDraft.name" type="text" maxlength="100" :placeholder="__i18nT(__i18nT('例如：核心防御节点'))" />
                </label>
                <label class="fw-field">
                  <span>{{ __i18nT(__i18nT('公网 IP')) }}</span>
                  <input v-model="nodeDraft.ip" type="text" maxlength="100" :placeholder="__i18nT(__i18nT('自动获取或手动填写'))" />
                </label>
                <label class="fw-field">
                  <span>{{ __i18nT(__i18nT('国家')) }}</span>
                  <input v-model="nodeDraft.country" type="text" maxlength="100" />
                </label>
                <label class="fw-field">
                  <span>{{ __i18nT(__i18nT('省份')) }}</span>
                  <input v-model="nodeDraft.region" type="text" maxlength="100" />
                </label>
                <label class="fw-field">
                  <span>{{ __i18nT(__i18nT('城市')) }}</span>
                  <input v-model="nodeDraft.city" type="text" maxlength="100" />
                </label>
                <label class="fw-field">
                  <span>{{ __i18nT(__i18nT('经纬度')) }}</span>
                  <span class="fw-dialog__coord">
                    <input v-model="nodeDraft.lat" type="number" step="any" min="-90" max="90" :placeholder="__i18nT(__i18nT('纬度'))" />
                    <input v-model="nodeDraft.lon" type="number" step="any" min="-180" max="180" :placeholder="__i18nT(__i18nT('经度'))" />
                  </span>
                </label>
              </div>
              <p class="fw-dialog__note">{{ __i18nT(__i18nT('自动获取只回填表单，不会直接保存；确认无误后点「保存」才写入配置。')) }}</p>
            </div>
          </div>
          <div class="fw-dialog__foot">
            <button type="button" class="fw-btn" @click="showNodeDialog = false">{{ __i18nT(__i18nT('取消')) }}</button>
            <button type="button" class="fw-btn fw-btn--primary" :disabled="savingNode" @click="saveNode">
              {{ savingNode ? __i18nT('保存中…') : __i18nT('保存') }}
            </button>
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
.fw-toolbar__group {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding-right: 10px;
  border-right: 1px solid var(--mauth-border);
}
.fw-toolbar__group:last-child {
  padding-right: 0;
  border-right: none;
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
  border: 1px solid var(--mauth-border);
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
  border-bottom: 1px solid var(--mauth-border);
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
.fw-map-wrap {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow: hidden;
}
.fw-map {
  height: 100%;
  width: 100%;
}
.fw-map-card {
  height: 440px;
  display: flex;
  flex-direction: column;
}
.fw-map-glow {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background: radial-gradient(circle at 50% 50%, rgba(6, 182, 212, 0.09), transparent 70%);
}
.fw-map-node {
  position: absolute;
  top: 0;
  left: 0;
  pointer-events: none;
}
.fw-map-node__core {
  position: absolute;
  left: 0;
  top: 0;
  width: 1px;
  height: 1px;
  transform: translate(-50%, -50%);
}
.fw-map-node__ripple {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  border: 2px solid #fbbf24;
  transform: translate(-50%, -50%) scale(0.3);
  animation: fw-node-ripple 2.4s ease-out infinite;
  opacity: 0;
}
.fw-map-node__ripple--delay {
  animation-delay: 1.2s;
}
@keyframes fw-node-ripple {
  0% { transform: translate(-50%, -50%) scale(0.3); opacity: 0.8; }
  100% { transform: translate(-50%, -50%) scale(2.8); opacity: 0; }
}
.fw-map-node__dot {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: #fbbf24;
  transform: translate(-50%, -50%);
  box-shadow: 0 0 14px #fbbf24, 0 0 28px rgba(251, 191, 36, 0.6);
}
.fw-map-node__label {
  position: absolute;
  left: 24px;
  top: 0;
  transform: translateY(-50%);
  white-space: nowrap;
  font-size: 10px;
  font-weight: 700;
  padding: 5px 10px;
  border-radius: 999px;
  border: 1px solid rgba(79, 70, 229, 0.35);
  background: rgba(255, 255, 255, 0.92);
  color: #4f46e5;
  box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.15);
}
:global(.dark) .fw-map-node__label {
  background: rgba(15, 23, 42, 0.9);
  border-color: rgba(34, 211, 238, 0.45);
  color: #22d3ee;
  box-shadow: 0 0 20px rgba(6, 182, 212, 0.15);
}
.fw-map-node__code {
  opacity: 0.55;
  margin-right: 6px;
  font-size: 8px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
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
  background: var(--mauth-border);
  overflow: hidden;
}
.fw-rank__bar i {
  display: block;
  height: 100%;
  border-radius: 4px;
  background: var(--mauth-accent, #6366f1);
}
.fw-rank__body--path {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.fw-path-card {
  border: 1px solid var(--mauth-border);
  background: var(--mauth-surface, transparent);
  border-radius: 10px;
  padding: 9px 10px;
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.fw-path-card__line {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 10px;
}
.fw-path-card__info {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.fw-path-card__label {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 9px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  opacity: 0.65;
}
.fw-path-card__label em {
  padding: 1px 4px;
  border-radius: 4px;
  font-size: 8px;
  font-style: normal;
  font-family: ui-monospace, monospace;
  text-transform: uppercase;
  letter-spacing: 0;
  background: var(--mauth-border);
}
.fw-path-card__info b {
  font-family: ui-monospace, monospace;
  font-size: 11px;
  font-weight: 700;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.fw-path-card__hits {
  text-align: right;
  display: flex;
  flex-direction: column;
  gap: 2px;
  flex-shrink: 0;
}
.fw-path-card__hits span {
  font-size: 9px;
  text-transform: uppercase;
  opacity: 0.65;
}
.fw-path-card__hits b {
  font-family: ui-monospace, monospace;
  font-size: 13px;
  color: var(--mauth-accent, #6366f1);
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
  width: min(560px, calc(100vw - 32px));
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
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 18px 20px;
  border-bottom: 1px solid var(--mauth-border);
}
.fw-dialog__title { display: flex; align-items: center; gap: 10px; }
.fw-dialog__icon {
  display: inline-flex; align-items: center; justify-content: center;
  width: 34px; height: 34px; flex: none;
  border-radius: var(--mauth-radius-lg);
  color: var(--mauth-primary);
  background: var(--mauth-muted, transparent);
}
.fw-dialog__title strong { display: block; font-size: 14px; }
.fw-dialog__title small { display: block; margin-top: 2px; font-size: 11px; font-weight: 400; color: var(--mauth-text-mid, inherit); }
.fw-dialog__close { border: 0; background: transparent; color: var(--mauth-text-mid, inherit); font-size: 20px; line-height: 1; cursor: pointer; }
.fw-dialog__body { padding: 16px 20px; overflow-y: auto; }
.fw-dialog__section { margin-bottom: 18px; }
.fw-dialog__section:last-child { margin-bottom: 0; }
.fw-dialog__section-head { display: flex; align-items: center; gap: 6px; margin-bottom: 10px; font-size: 12px; font-weight: 700; color: var(--mauth-text-strong, inherit); }
.fw-dialog__sources { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.fw-dialog__source {
  display: flex; flex-direction: column; align-items: flex-start; gap: 3px;
  padding: 10px 12px; text-align: left; font: inherit; cursor: pointer;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-lg);
  background: transparent; color: var(--mauth-text, inherit);
  transition: border-color 0.15s, background 0.15s;
}
.fw-dialog__source:hover { border-color: var(--mauth-primary); }
.fw-dialog__source.is-active { border-color: var(--mauth-primary); background: var(--mauth-muted, transparent); }
.fw-dialog__source:disabled { cursor: not-allowed; opacity: 0.7; }
.fw-dialog__source-top { display: flex; align-items: center; justify-content: space-between; gap: 6px; width: 100%; }
.fw-dialog__source strong { font-size: 12px; }
.fw-dialog__source small { font-size: 10px; line-height: 1.4; color: var(--mauth-text-mid, inherit); }
.fw-dialog__source-dot { width: 7px; height: 7px; flex: none; border-radius: 50%; background: var(--mauth-primary); }
.fw-dialog__detect { display: inline-flex; align-items: center; justify-content: center; gap: 7px; width: 100%; margin-top: 10px; }
.fw-dialog__detect .is-spin { animation: fw-dialog-spin 0.8s linear infinite; }
@keyframes fw-dialog-spin { to { transform: rotate(360deg); } }
.fw-dialog__hint { margin: 8px 0 0; font-size: 11px; line-height: 1.5; color: var(--mauth-text-mid, inherit); }
.fw-dialog__fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 12px; }
.fw-field { display: grid; grid-template-columns: 68px minmax(0, 1fr); align-items: center; gap: 8px; margin: 0; font-size: 12px; }
.fw-field input { width: 100%; box-sizing: border-box; font: inherit; font-size: 12px; padding: 7px 9px; border-radius: var(--mauth-radius-md); border: 1px solid var(--mauth-border); background: var(--mauth-surface, transparent); color: var(--mauth-text, inherit); }
.fw-field input:focus { outline: none; border-color: var(--mauth-primary); }
.fw-dialog__coord { display: flex; gap: 6px; min-width: 0; }
.fw-dialog__note { margin: 10px 0 0; font-size: 10px; line-height: 1.5; color: var(--mauth-text-mid, inherit); }
.fw-dialog__foot { display: flex; justify-content: flex-end; gap: 10px; padding: 14px 20px; border-top: 1px solid var(--mauth-border); }

@media (max-width: 1000px) {
  .fw-kpis {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .fw-main,
  .fw-bottom {
    grid-template-columns: minmax(0, 1fr);
  }
  .fw-map-card,
  .fw-log-card {
    height: 320px;
  }
}
</style>

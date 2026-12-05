<script setup lang="ts">
import { useI18n } from 'vue-i18n';
const { t: __i18nT } = useI18n();

/**
 * 防火墙全屏安全大屏（1:1 复刻旧独立防火墙前端 MainLayout + DashboardView）
 *
 * 复刻范围（视觉与交互逐项对齐旧前端）：
 *   · 全屏地图背景 + 中国省份高亮 + 攻击轨迹线（旧 MapChart）
 *   · 左侧 400px 实时访问流水（旧 LogTable）
 *   · 右侧 350px 访问来源排行 / 高频访问路径 / 实时防御建议（旧 RegionList / PathList）
 *   · 暗色扫描线、背景网格、HUD 显隐开关、防御节点涟漪标签
 *
 * 与旧前端的差别（有意为之）：
 *   · 不引入旧项目 auth / router / pinia store / ws；数据来源改为本仓管理后台 API；
 *   · 不引入 Tailwind：用 `.fw-wall` 作用域等价 CSS 还原，色板在组件内自成一套；
 *   · echarts 动态 import、GeoJSON 静态资源按需 fetch，不进主 bundle；
 *   · 🔴 弹窗 Teleport 到 body，z-index 低于全局 confirm(2000)，避免层级冲突。
 *
 * @author yijiu2025
 * @since 2026-12-02
 */
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import {
  Activity,
  ArrowLeft,
  Database,
  Globe,
  Info,
  Layout,
  MapPin,
  Monitor,
  RefreshCw,
  Route,
  Settings2,
  ShieldAlert,
  WifiOff
} from 'lucide-vue-next';
import { chinaGeoCoordMap, globalGeoCoordMap, sourceCoordOf } from '@/utils/firewall-geo';
import worldUrl from '@/assets/maps/world.json?url';
import chinaUrl from '@/assets/maps/china_full.json?url';
import { useAuthStore } from '@/stores/auth';
import {
  detectFirewallNode,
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
  path?: string;
  ip?: string;
  apiName?: string | null;
  count: number;
}
interface Summary {
  totalRequests?: number;
  totalBlocked?: number;
  topRegions?: TopItem[];
  topPaths?: TopItem[];
  topIps?: TopItem[];
}
interface FireRecord {
  id?: string | number;
  /** 后端遥测上报的唯一时间字段（ISO 字符串）。老数据可能带 createdAt/timestamp，读取侧三者都要认 */
  time?: string;
  url?: string;
  ip?: string;
  region?: string;
  city?: string;
  /** GeoIP 上报的来源地经纬度（geo.ll = [lat, lon]），攻击轨迹线的起点 */
  lat?: number;
  lon?: number;
  method?: string;
  statusCode?: number;
  blocked?: boolean;
  reason?: string;
  apiName?: string;
  apiKey?: string;
  createdAt?: string;
  timestamp?: number;
}
/** echarts 实例的最小契约：避免引入 any 债务，同时不把整包类型拉进来 */
interface FwChart {
  setOption(option: Record<string, unknown>): void;
  resize(): void;
  dispose(): void;
  convertToPixel(finder: string, value: unknown): number[] | null;
  on(event: string, handler: () => void): void;
  getOption(): { series?: Array<{ data?: Array<Record<string, unknown>> }> };
}
interface GeoFeatureCollection {
  features: Array<{ properties?: { name?: string } }>;
}

const router = useRouter();
const auth = useAuthStore();
const canWrite = computed(() => auth.hasPermission('admin:firewall:write'));

/* ── 视图状态 ────────────────────────────────────────────── */
/** 旧独立前端默认暗色科技大屏（localStorage theme !== 'light'），提供按钮切换 */
const isDark = ref(true);
const uiVisible = ref(true);
const summary = ref<Summary>({});
const records = ref<FireRecord[]>([]);
const challenge = ref<Record<string, unknown>>({});
const node = ref<Record<string, unknown>>({});
const lastUpdate = ref<Date | null>(null);
const autoRefresh = ref(true);
const showTrajectory = ref(true);
/** 后端面板值：仅当切换与它不同时才写回，避免加载时反向保存一次 */
let savedTrajectory = true;
let panelReady = false;
const errorMessage = ref('');
const showNodeDialog = ref(false);
const savingNode = ref(false);
const nodeDraft = ref<Record<string, unknown>>({});
/** 节点弹窗：定位数据源与自动探测反馈 */
const detectingNode = ref(false);
const savingSource = ref(false);
const nodeHint = ref('');
const activeIpApi = ref('auto');
const IP_SOURCES = [
  { id: 'auto', label: __i18nT('自动选择'), desc: __i18nT('依次尝试可用源，最稳') },
  { id: 'ip-api', label: 'ip-api.com', desc: __i18nT('国内中文归属地，字段最全') },
  { id: 'ipwho', label: 'ipwho.is', desc: __i18nT('免费无 Key，字段齐全') },
  { id: 'ipip', label: __i18nT('国内出口'), desc: __i18nT('ipip.net 视角，无坐标') },
  { id: 'ipify', label: 'ipify', desc: __i18nT('只给 IP，本地库补归属地') }
] as const;
type IpSourceId = (typeof IP_SOURCES)[number]['id'];

let refreshTimer: ReturnType<typeof setInterval> | null = null;
let lastSeenTs = 0;

/* ── 地图状态 ────────────────────────────────────────────── */
const mapRef = ref<HTMLElement | null>(null);
let chart: FwChart | null = null;
let mapReady = false;
let userHasRoamed = false;
const nodePixel = ref<[number, number] | null>(null);
const eventBuffer: FireRecord[] = [];
let batchTimer: ReturnType<typeof setInterval> | null = null;

const chinaProvinces = [
  '北京市', '天津市', '河北省', '山西省', '内蒙古自治区', '辽宁省', '吉林省', '黑龙江省',
  '上海市', '江苏省', '浙江省', '安徽省', '福建省', '江西省', '山东省', '河南省',
  '湖北省', '湖南省', '广东省', '广西壮族自治区', '海南省', '重庆市', '四川省', '贵州省',
  '云南省', '西藏自治区', '陕西省', '甘肃省', '青海省', '宁夏回族自治区',
  '新疆维吾尔自治区', '台湾省', '香港特别行政区', '澳门特别行政区'
];

/* ── 显示函数 ────────────────────────────────────────────── */
function num(value: unknown): string {
  return typeof value === 'number' ? value.toLocaleString('zh-CN') : '—';
}

function blockRate(): string {
  const total = Number(summary.value?.totalRequests) || 0;
  const blocked = Number(summary.value?.totalBlocked) || 0;
  return total ? ((blocked / total) * 100).toFixed(1) : '0.0';
}

function challengeRate(): string {
  const rate = challenge.value?.successRate;
  return typeof rate === 'number' ? `${(rate * 100).toFixed(1)}%` : '—';
}

function clockText(): string {
  return lastUpdate.value
    ? lastUpdate.value.toLocaleTimeString('zh-CN', { hour12: false })
    : '--:--:--';
}

const isErrorStatus = (statusCode?: number): boolean => Boolean(statusCode && statusCode >= 400);

function getMethodClass(method?: string): string {
  const map: Record<string, string> = {
    GET: 'method--get',
    POST: 'method--post',
    PUT: 'method--put',
    DELETE: 'method--delete',
    PATCH: 'method--patch'
  };
  return map[String(method || '')] || 'method--other';
}

function simplifyPath(path?: string): string {
  if (!path) return '---';
  const p = path.replace(/^\/api\/v1/, '');
  return p === '' ? '/' : p;
}

function rankWidth(count: number, list: TopItem[]): string {
  const max = Math.max(1, ...list.map(r => Number(r.count) || 0));
  return `${Math.max(3, Math.round(((Number(count) || 0) / max) * 100))}%`;
}

const regionTop = computed(() => (summary.value.topRegions || []).slice(0, 5));
const pathTop = computed(() => (summary.value.topPaths || []).slice(0, 6));
const logRows = computed(() => [...records.value].reverse().slice(0, 60));
const advice = computed(() =>
  Number(summary.value.totalBlocked) > 0
    ? `检测到当前拦截率为 ${blockRate()}%，建议检查高频拦截 IP 并加入黑名单。`
    : __i18nT('当前系统运行平稳，未检测到异常攻击流量。')
);

/* ── 地图 ────────────────────────────────────────────────── */
function getCoord(data: unknown): [number, number] {
  if (data && typeof data === 'object' && 'lon' in data && 'lat' in data) {
    const obj = data as { lon: unknown; lat: unknown };
    const lo = Number(obj.lon);
    const la = Number(obj.lat);
    if (Number.isFinite(lo) && Number.isFinite(la) && (lo !== 0 || la !== 0)) return [lo, la];
  }
  const name = typeof data === 'string' ? data : (data as { region?: string; name?: string } | null)?.region
    || (data as { name?: string } | null)?.name || __i18nT('中国');
  const base = String(name).split('-')[0].replace(/省|市|自治区|壮族|回族|维吾尔|特别行政区/g, '');
  return chinaGeoCoordMap[base] || globalGeoCoordMap[base] || globalGeoCoordMap['中国'];
}

function getHighlightRegions(): Array<{ name: string; itemStyle: Record<string, unknown> }> {
  const regions = [...chinaProvinces];
  const country = String(node.value?.country || '');
  if (!country || country === '中国') return decorate(regions);
  const countryMap: Record<string, string> = {
    日本: 'Japan', 美国: 'United States', 德国: 'Germany', 俄罗斯: 'Russia',
    英国: 'United Kingdom', 法国: 'France', 新加坡: 'Singapore'
  };
  return decorate([...regions, countryMap[country] || country]);
}

function decorate(names: string[]): Array<{ name: string; itemStyle: Record<string, unknown> }> {
  const dark = isDark.value;
  return names.map(name => ({
    name,
    itemStyle: {
      areaColor: {
        type: 'linear', x: 0, y: 0, x2: 0, y2: 1,
        colorStops: dark
          ? [{ offset: 0, color: 'rgba(6, 182, 212, 0.2)' }, { offset: 1, color: 'rgba(6, 182, 212, 0.05)' }]
          : [{ offset: 0, color: 'rgba(99, 102, 241, 0.25)' }, { offset: 1, color: 'rgba(165, 180, 252, 0.1)' }]
      },
      borderColor: dark ? 'rgba(34, 211, 238, 0.6)' : 'rgba(79, 70, 229, 0.6)',
      borderWidth: 1.5,
      shadowBlur: 20,
      shadowColor: dark ? 'rgba(6, 182, 212, 0.4)' : 'rgba(79, 70, 229, 0.2)'
    }
  }));
}

function updateNodePixel(): void {
  if (!chart || !mapReady || !node.value || Object.keys(node.value).length === 0) return;
  try {
    const px = chart.convertToPixel('geo', getCoord(node.value));
    if (px && !Number.isNaN(px[0]) && !Number.isNaN(px[1])) nodePixel.value = [px[0], px[1]];
  } catch {
    // 图表未就绪时 convertToPixel 可能抛错，忽略
  }
}

async function initMap(): Promise<void> {
  if (!mapRef.value) return;
  try {
    const echarts = await import('echarts');
    chart = echarts.init(mapRef.value) as unknown as FwChart;
    const [worldRes, chinaRes] = await Promise.all([fetch(worldUrl), fetch(chinaUrl)]);
    const world = (await worldRes.json()) as unknown as GeoFeatureCollection;
    const china = (await chinaRes.json()) as unknown as GeoFeatureCollection;
    world.features = world.features.filter(f => f.properties?.name !== 'China');
    world.features.push(...china.features);
    echarts.registerMap('fw-world-china', world as never);
    mapReady = true;

    chart.setOption({
      animation: false,
      backgroundColor: 'transparent',
      geo: {
        map: 'fw-world-china',
        roam: true,
        zoom: 1.2,
        center: getCoord(node.value || __i18nT('中国')),
        label: { show: false },
        itemStyle: {
          areaColor: isDark.value ? 'rgba(15, 23, 42, 0.4)' : 'rgba(240, 244, 248, 0.6)',
          borderColor: isDark.value ? 'rgba(255, 255, 255, 0.05)' : 'rgba(148, 163, 184, 0.3)',
          borderWidth: 1,
          shadowBlur: 0
        },
        emphasis: {
          itemStyle: {
            areaColor: isDark.value ? '#0f172a' : '#eef2ff',
            borderColor: isDark.value ? '#06b6d4' : '#4f46e5',
            borderWidth: 2
          }
        },
        regions: getHighlightRegions()
      },
      series: [{
        name: 'lines', type: 'lines', coordinateSystem: 'geo', geoIndex: 0,
        effect: {
          show: true, period: 3, trailLength: 0.7,
          color: isDark.value ? '#06b6d4' : '#4f46e5', symbolSize: 4, loop: false
        },
        lineStyle: { width: 1, opacity: 0, curveness: 0.3 },
        silent: true, data: []
      }]
    });

    chart.on('georoam', () => {
      userHasRoamed = true;
      updateNodePixel();
    });
    chart.on('finished', updateNodePixel);
    setTimeout(updateNodePixel, 150);
  } catch (err) {
    errorMessage.value = `地图加载失败：${err instanceof Error ? err.message : __i18nT('未知错误')}`;
  }
}

function startBatchProcessor(): void {
  stopBatchProcessor();
  batchTimer = setInterval(() => {
    if (!chart || !mapReady) return;
    const lines = chart.getOption().series?.[0]?.data || [];
    if (!eventBuffer.length && !lines.length) return;
    const now = Date.now();
    const filtered = lines.filter(l => now - Number(l.timestamp || 0) < 3500);
    if (!showTrajectory.value) {
      if (filtered.length) chart.setOption({ series: [{ name: 'lines', data: [] }] });
      eventBuffer.length = 0;
      return;
    }
    while (eventBuffer.length) {
      const event = eventBuffer.shift();
      if (!event) continue;
      const color = event.blocked ? '#ef4444' : isDark.value ? '#ffffff' : '#4f46e5';
      filtered.push({
        timestamp: now,
        // 🔴 起点用 sourceCoordOf(event)：真实经纬度优先，内网/未知来源用确定性伪坐标，
        //    避免都 fallback 到「中国」中心点与节点重合、轨迹线退化成点。
        coords: [sourceCoordOf(event), getCoord(node.value)],
        lineStyle: { color, opacity: 0.1 },
        effect: {
          show: true, period: 3, trailLength: 0.8, color,
          symbolSize: event.blocked ? 5 : 4, loop: false
        }
      });
    }
    chart.setOption({ series: [{ name: 'lines', data: filtered }] });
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

/* ── 数据 ────────────────────────────────────────────────── */
function recordTs(row: FireRecord): number {
  // 🔴 后端遥测记录的时间字段是 `time`（ISO 字符串），不是 createdAt/timestamp。
  //    只认后两者会把所有记录判成 ts=0 → 永远不 > lastSeenTs → eventBuffer 永不填充 → 轨迹动画全无。
  const raw = row.time ?? row.createdAt ?? row.timestamp;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  if (typeof raw === 'string' && raw) {
    const t = new Date(raw).getTime();
    return Number.isFinite(t) ? t : 0;
  }
  return 0;
}

function bufferNewEvents(rows: FireRecord[]): void {
  if (!rows.length) return;
  // 后端记录是时间正序（尾部最新）。取本次快照里时间戳 > 上次水位的记录。
  const fresh = rows.filter(r => {
    const ts = recordTs(r);
    return ts > 0 && ts > lastSeenTs;
  });
  if (!fresh.length) return;
  lastSeenTs = Math.max(...fresh.map(recordTs));
  if (showTrajectory.value) {
    // 一次轮询最多补 6 条，避免冷启动/切后台回来后瞬间灌入 100 条
    eventBuffer.push(...fresh.slice(-6));
  }
}

async function load(showSpinner = false): Promise<void> {
  if (showSpinner) errorMessage.value = '';
  try {
    const [sum, rows, chal] = await Promise.all([
      firewallSummary(), firewallRecords(100), firewallChallenge()
    ]);
    summary.value = (sum as Summary) ?? {};
    const next = Array.isArray(rows) ? (rows as FireRecord[]) : [];
    bufferNewEvents(next);
    records.value = next;
    challenge.value = (chal as Record<string, unknown>) ?? {};
    lastUpdate.value = new Date();
  } catch (err) {
    errorMessage.value = err instanceof Error ? err.message : __i18nT('加载失败');
  }
}

async function loadNode(): Promise<void> {
  try {
    node.value = (await firewallNode()) ?? {};
    if (chart && mapReady) {
      chart.setOption({ geo: { regions: getHighlightRegions(), ...(userHasRoamed ? {} : { center: getCoord(node.value) }) } });
      updateNodePixel();
    }
  } catch {
    // 节点缺失时地图用默认锚点
  }
}

/** 读取后端面板配置：轨迹开关以服务端值为准（大屏持 WALL 即可读） */
async function loadPanel(): Promise<void> {
  try {
    const panel = await firewallPanel();
    if (typeof panel?.showTrajectory === 'boolean') {
      savedTrajectory = panel.showTrajectory;
      showTrajectory.value = panel.showTrajectory;
    }
    // 旧面板值（sohu / ipapi / baidu）已失效：展示上归一为 auto，后端仍兼容旧配置
    const rawSource = String(panel?.activeIpApi || 'auto');
    activeIpApi.value = IP_SOURCES.some(item => item.id === rawSource) ? (rawSource as IpSourceId) : 'auto';
  } catch {
    // 面板配置读取失败：保留本地默认值，大屏其余功能不受影响
  } finally {
    panelReady = true;
  }
}

function startAutoRefresh(): void {
  stopAutoRefresh();
  if (!autoRefresh.value) return;
  refreshTimer = setInterval(() => void load(), 5000);
}

function stopAutoRefresh(): void {
  if (refreshTimer) {
    clearInterval(refreshTimer);
    refreshTimer = null;
  }
}

function toggleTheme(): void {
  isDark.value = !isDark.value;
  if (chart && mapReady) {
    const dark = isDark.value;
    chart.setOption({
      geo: {
        itemStyle: {
          areaColor: dark ? 'rgba(15, 23, 42, 0.4)' : 'rgba(240, 244, 248, 0.6)',
          borderColor: dark ? 'rgba(255, 255, 255, 0.05)' : 'rgba(148, 163, 184, 0.3)'
        },
        emphasis: { itemStyle: { borderColor: dark ? '#06b6d4' : '#4f46e5' } },
        regions: getHighlightRegions()
      },
      series: [{ name: 'lines', effect: { color: dark ? '#06b6d4' : '#4f46e5' } }]
    });
    setTimeout(updateNodePixel, 50);
  }
}

let nodeCenterBackup: [number, number] | null = null;

function openNodeDialog(): void {
  nodeDraft.value = { ...node.value };
  nodeHint.value = '';
  // 记录打开前的地图中心：预览时中心会跟随经纬度改动，取消时要还原视图，
  // 否则「只是打开看了一眼」也会把大屏挪走。
  nodeCenterBackup = null;
  try {
    const geo = (chart?.getOption() as unknown as { geo?: Array<{ center?: number[] }> } | undefined)?.geo?.[0];
    if (geo?.center && geo.center.length === 2) nodeCenterBackup = [geo.center[0], geo.center[1]];
  } catch {
    // 图表未就绪时忽略
  }
  showNodeDialog.value = true;
}

function closeNodeDialog(): void {
  showNodeDialog.value = false;
  if (nodeCenterBackup && chart && mapReady) {
    chart.setOption({ geo: { center: nodeCenterBackup } });
    nodeCenterBackup = null;
    setTimeout(updateNodePixel, 50);
  }
}

// 输入经纬度时实时预览：地图中心跟随，节点像素标签同步移动，改坐标即可看到落点。
watch(
  () => [nodeDraft.value.lat, nodeDraft.value.lon],
  ([lat, lon]) => {
    if (!showNodeDialog.value || !chart || !mapReady) return;
    const la = Number(lat);
    const lo = Number(lon);
    if (!Number.isFinite(la) || !Number.isFinite(lo) || (la === 0 && lo === 0)) return;
    chart.setOption({ geo: { center: [lo, la] } });
    try {
      const px = chart.convertToPixel('geo', [lo, la]);
      if (px && !Number.isNaN(px[0]) && !Number.isNaN(px[1])) nodePixel.value = [px[0], px[1]];
    } catch {
      // 坐标尚未渲染时忽略
    }
  }
);

/** 自动获取当前出口 IP：只回填草稿，不落盘，确认后由用户点保存 */
async function detectNode(): Promise<void> {
  detectingNode.value = true;
  nodeHint.value = '';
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
    nodeHint.value = `已获取 ${String(info.ip || '')}（来源 ${label}），确认后点保存`;
  } catch (err) {
    nodeHint.value = err instanceof Error ? err.message : __i18nT('获取失败，请手动填写或切换数据源');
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
    nodeHint.value = `数据源已切换为 ${IP_SOURCES.find(item => item.id === id)?.label || id}`;
  } catch (err) {
    activeIpApi.value = previous;
    nodeHint.value = err instanceof Error ? `数据源保存失败：${err.message}` : __i18nT('数据源保存失败，已还原');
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
    nodeCenterBackup = null; // 已落库的节点就是新中心，取消备份
    userHasRoamed = false;
    if (chart && mapReady) {
      chart.setOption({ geo: { center: getCoord(node.value), regions: getHighlightRegions() } });
      updateNodePixel();
    }
  } catch (err) {
    errorMessage.value = err instanceof Error ? err.message : __i18nT('保存失败');
  } finally {
    savingNode.value = false;
  }
}

function goBack(): void {
  if (window.opener) window.close();
  else void router.push({ path: '/monitor/firewall' });
}

watch(autoRefresh, startAutoRefresh);
watch(showTrajectory, async value => {
  if (!value && chart && mapReady) chart.setOption({ series: [{ name: 'lines', data: [] }] });
  if (!panelReady || value === savedTrajectory) return;
  // 大屏可能只持 WALL：无 WRITE 时保留本地临时切换，不尝试写后端
  if (!canWrite.value) return;
  try {
    await updateFirewallSettings({ showTrajectory: value });
    savedTrajectory = value;
  } catch (err) {
    errorMessage.value = `轨迹开关保存失败：${err instanceof Error ? err.message : __i18nT('未知错误')}`;
    showTrajectory.value = savedTrajectory;
  }
});

onMounted(async () => {
  window.addEventListener('resize', resizeMap);
  await Promise.all([load(true), loadNode(), loadPanel()]);
  await initMap();
  startBatchProcessor();
  startAutoRefresh();
});

onUnmounted(() => {
  stopAutoRefresh();
  stopBatchProcessor();
  window.removeEventListener('resize', resizeMap);
  chart?.dispose();
  chart = null;
});
</script>

<template>
  <div class="fw-wall" :class="{ dark: isDark }">
    <!-- 背景扫描线（暗色） -->
    <div v-if="isDark" class="fw-wall__scan"><div class="fw-wall__scanline"></div></div>
    <!-- 背景网格 -->
    <div class="fw-wall__mesh"></div>

    <!-- 全屏地图 -->
    <div class="fw-wall__map">
      <div ref="mapRef" class="fw-wall__map-canvas"></div>
      <div
        v-if="nodePixel"
        class="fw-wall__node"
        :style="{ transform: `translate(${nodePixel[0]}px, ${nodePixel[1]}px)` }"
      >
        <div class="fw-wall__node-core">
          <div class="fw-wall__ripple"></div>
          <div class="fw-wall__ripple fw-wall__ripple--delay"></div>
          <div class="fw-wall__node-dot"></div>
        </div>
        <div class="fw-wall__node-label">
          <span class="fw-wall__node-code">{{ String(node.name || 'CORE') }}</span>
          <span>{{ String(node.country || __i18nT('未知')) }} · {{ String(node.region || __i18nT('未知')) }}</span>
        </div>
      </div>
      <div class="fw-wall__glow"></div>
    </div>

    <!-- UI 层 -->
    <div class="fw-wall__ui">
      <!-- 顶部导航：跟着 HUD 一起显隐，隐藏后只留右下角 HUD 按钮可恢复 -->
      <header v-show="uiVisible" class="fw-wall__header">
        <div class="fw-wall__brand">
          <button type="button" class="fw-wall__icon-btn" :title="__i18nT(__i18nT('返回管理后台'))" @click="goBack">
            <ArrowLeft :size="18" />
          </button>
          <div class="fw-wall__brand-mark"><ShieldAlert :size="20" /></div>
          <div class="fw-wall__brand-text">
            <strong>{{ __i18nT(__i18nT('防火墙安全大屏')) }}</strong>
            <span>FIREWALL THREAT INTELLIGENCE</span>
          </div>
        </div>
        <div class="fw-wall__header-stats">
          <div class="fw-wall__hstat">
            <strong class="fw-wall__hstat-value">{{ num(summary.totalRequests) }}</strong>
          </div>
          <div class="fw-wall__hstat fw-wall__hstat--danger">
            <strong class="fw-wall__hstat-value">{{ num(summary.totalBlocked) }}</strong>
          </div>
          <div class="fw-wall__hstat">
            <strong class="fw-wall__hstat-value">{{ blockRate() }}<em>%</em></strong>
          </div>
          <div class="fw-wall__hstat">
            <strong class="fw-wall__hstat-value">{{ challengeRate() }}</strong>
          </div>
        </div>
        <div class="fw-wall__header-actions">
          <span class="fw-wall__live"><i></i>{{ clockText() }}</span>
          <button type="button" class="fw-wall__icon-btn" :title="__i18nT(__i18nT('刷新'))" @click="load(true)"><RefreshCw :size="16" /></button>
          <button type="button" class="fw-wall__icon-btn" :title="__i18nT(__i18nT('切换明暗'))" @click="toggleTheme">
            <Monitor v-if="isDark" :size="16" />
            <Layout v-else :size="16" />
          </button>
          <button
            type="button"
            class="fw-wall__icon-btn"
            :class="{ 'is-active': showTrajectory }"
            :title="`${showTrajectory ? __i18nT('关闭') : __i18nT('开启')}攻击轨迹动画${canWrite ? __i18nT('（保存到服务端）') : __i18nT('（仅本页临时切换）')}`"
            @click="showTrajectory = !showTrajectory"
          >
            <Route :size="16" />
          </button>
          <button v-if="canWrite" type="button" class="fw-wall__icon-btn" :title="__i18nT(__i18nT('节点设置'))" @click="openNodeDialog">
            <Settings2 :size="16" />
          </button>
        </div>
      </header>

      <!-- HUD 隐藏时的独立数字条：只留观察用的四个数，不恢复整排控件 -->
      <div v-if="!uiVisible" class="fw-wall__hud-stats" :aria-label="__i18nT(__i18nT('防火墙关键指标'))">
        <span class="fw-wall__hud-stat" :title="`总请求 ${num(summary.totalRequests)}`">{{ num(summary.totalRequests) }}</span>
        <i></i>
        <span class="fw-wall__hud-stat is-danger" :title="`已拦截 ${num(summary.totalBlocked)}`">{{ num(summary.totalBlocked) }}</span>
        <i></i>
        <span class="fw-wall__hud-stat" :title="`拦截率 ${blockRate()}%`">{{ blockRate() }}<em>%</em></span>
        <i></i>
        <span class="fw-wall__hud-stat" :title="`挑战通过 ${challengeRate()}`">{{ challengeRate() }}</span>
      </div>

      <div v-if="errorMessage" class="fw-wall__error" role="alert">{{ errorMessage }}</div>

      <!-- 页面内容 -->
      <div v-show="uiVisible" class="fw-wall__content">
        <!-- 左：实时访问流水 -->
        <div class="fw-wall__left">
          <section class="fw-wall__card fw-wall__card--stream">
            <div class="fw-wall__card-head">
              <h2><Activity :size="16" />{{ __i18nT(__i18nT('实时访问流水')) }}</h2>
              <div class="fw-wall__dots"><i></i><i></i></div>
            </div>
            <div class="fw-wall__table-head">
              <span class="fw-wall__col-method">{{ __i18nT(__i18nT('方法')) }}</span>
              <span class="fw-wall__col-url">{{ __i18nT(__i18nT('接口 / 执行者')) }}</span>
              <span class="fw-wall__col-region">{{ __i18nT(__i18nT('区域')) }}</span>
              <span class="fw-wall__col-status">{{ __i18nT(__i18nT('状态')) }}</span>
            </div>
            <div class="fw-wall__table-body">
              <div
                v-for="log in logRows"
                :key="log.id || `${log.time || log.createdAt || ''}-${log.ip}`"
                class="fw-wall__log-row"
                :class="{ 'is-bad': log.blocked || isErrorStatus(log.statusCode) }"
              >
                <span class="fw-wall__col-method"><i class="fw-wall__method" :class="getMethodClass(log.method)">{{ log.method }}</i></span>
                <span class="fw-wall__col-url">
                  <span class="fw-wall__log-main">
                    <b :title="log.url">{{ log.url || '—' }}</b>
                    <em v-if="log.apiName || log.apiKey">{{ log.apiName || log.apiKey }}</em>
                  </span>
                  <small>{{ log.ip || '—' }}</small>
                </span>
                <span class="fw-wall__col-region">{{ log.region || __i18nT('未知') }}</span>
                <span class="fw-wall__col-status" :class="log.blocked || isErrorStatus(log.statusCode) ? 'is-bad' : 'is-ok'">
                  <ShieldAlert v-if="log.blocked" :size="12" />
                  {{ log.statusCode || (log.blocked ? 403 : 200) }}
                </span>
              </div>
              <div v-if="!logRows.length" class="fw-wall__empty">
                <WifiOff :size="48" />
                <p>{{ __i18nT(__i18nT('系统就绪。等待流量接入...')) }}</p>
              </div>
            </div>
          </section>
        </div>

        <!-- 中：留空给地图 -->
        <div class="fw-wall__center"></div>

        <!-- 右：分析图表 -->
        <div class="fw-wall__right">
          <section class="fw-wall__card fw-wall__card--region">
            <div class="fw-wall__card-head">
              <h2><MapPin :size="13" />{{ __i18nT(__i18nT('访问来源排行')) }}</h2>
            </div>
            <div class="fw-wall__card-body">
              <div v-for="(item, index) in regionTop" :key="item.region" class="fw-wall__region-row" :style="{ animationDelay: `${index * 100}ms` }">
                <div class="fw-wall__region-line">
                  <span class="fw-wall__region-name"><i>{{ String(index + 1).padStart(2, '0') }}</i>{{ item.region }}</span>
                  <span class="fw-wall__region-count"><b>{{ item.count }}</b><em>{{ __i18nT(__i18nT('次访问')) }}</em></span>
                </div>
                <div class="fw-wall__track">
                  <div class="fw-wall__bar" :style="{ width: rankWidth(item.count, regionTop || []), background: isDark ? `linear-gradient(90deg, transparent, ${['#06b6d4','#6366f1','#8b5cf6','#ec4899','#f59e0b'][index % 5]})` : ['#4f46e5','#6366f1','#8b5cf6','#a855f7','#d946ef'][index % 5] }"></div>
                </div>
              </div>
              <div v-if="!regionTop.length" class="fw-wall__empty-small"><Globe :size="32" /><span>{{ __i18nT(__i18nT('正在等待全球流量数据...')) }}</span></div>
            </div>
          </section>

          <section class="fw-wall__card fw-wall__card--path">
            <div class="fw-wall__card-head">
              <h2><Database :size="13" />{{ __i18nT(__i18nT('高频访问路径')) }}</h2>
            </div>
            <div class="fw-wall__card-body">
              <div v-for="(item, index) in pathTop" :key="`${item.path}-${index}`" class="fw-wall__path-row" :style="{ animationDelay: `${index * 80}ms` }">
                <div class="fw-wall__path-line">
                  <div class="fw-wall__path-info">
                    <span class="fw-wall__path-label">{{ __i18nT(__i18nT('接口')) }}<em v-if="item.apiName">{{ item.apiName }}</em></span>
                    <b :title="item.path">{{ simplifyPath(item.path) }}</b>
                  </div>
                  <div class="fw-wall__path-hits"><span>{{ __i18nT(__i18nT('次数')) }}</span><b>{{ item.count }}</b></div>
                </div>
                <div class="fw-wall__track fw-wall__track--slim">
                  <div class="fw-wall__bar" :style="{ width: rankWidth(item.count, pathTop || []) }"></div>
                </div>
              </div>
              <div v-if="!pathTop.length" class="fw-wall__empty-small"><Database :size="32" /><span>{{ __i18nT(__i18nT('暂无实时流量')) }}</span></div>
            </div>
          </section>

          <section class="fw-wall__card fw-wall__card--advice">
            <div class="fw-wall__advice-head"><Info :size="16" />{{ __i18nT(__i18nT('实时防御建议')) }}</div>
            <p>{{ advice }}</p>
          </section>
        </div>
      </div>

      <!-- HUD 显隐 -->
      <button
        type="button"
        class="fw-wall__hud"
        :title="uiVisible ? __i18nT('隐藏面板') : __i18nT('显示面板')"
        @click="uiVisible = !uiVisible"
      >
        <Monitor v-if="uiVisible" :size="22" />
        <Layout v-else :size="22" />
      </button>
    </div>

    <!-- 节点设置弹窗：Teleport 到 body，避免被 overflow 容器裁切 -->
    <Teleport to="body">
      <div v-if="showNodeDialog" class="fw-wall__mask" :class="{ dark: isDark }" @click.self="closeNodeDialog">
        <div class="fw-wall__dialog" role="dialog" aria-modal="true" :aria-label="__i18nT(__i18nT('节点设置'))">
          <div class="fw-wall__dialog-head">
            <div class="fw-wall__dialog-title">
              <span class="fw-wall__dialog-icon"><MapPin :size="18" /></span>
              <div>
                <strong>{{ __i18nT(__i18nT('防御节点定位')) }}</strong>
                <small>{{ __i18nT(__i18nT('设置大屏地图锚点与定位数据源')) }}</small>
              </div>
            </div>
            <button type="button" :aria-label="__i18nT(__i18nT('关闭'))" @click="closeNodeDialog">×</button>
          </div>

          <div class="fw-wall__dialog-body">
            <div class="fw-wall__section">
              <div class="fw-wall__section-head"><Globe :size="14" />{{ __i18nT(__i18nT('定位数据源')) }}</div>
              <div class="fw-wall__source-grid">
                <button
                  v-for="source in IP_SOURCES"
                  :key="source.id"
                  type="button"
                  class="fw-wall__source"
                  :class="{ 'is-active': activeIpApi === source.id }"
                  :disabled="savingSource"
                  @click="selectSource(source.id)"
                >
                  <span class="fw-wall__source-top">
                    <strong>{{ source.label }}</strong>
                    <i v-if="activeIpApi === source.id" class="fw-wall__source-dot"></i>
                  </span>
                  <small>{{ source.desc }}</small>
                </button>
              </div>
              <button type="button" class="fw-wall__detect" :disabled="detectingNode" @click="detectNode">
                <RefreshCw :size="15" :class="{ 'is-spin': detectingNode }" />
                {{ detectingNode ? __i18nT('正在获取…') : __i18nT('自动获取当前 IP') }}
              </button>
              <p v-if="nodeHint" class="fw-wall__hint" role="status">{{ nodeHint }}</p>
            </div>

            <div class="fw-wall__section">
              <div class="fw-wall__section-head"><MapPin :size="14" />{{ __i18nT(__i18nT('节点信息')) }}</div>
              <div class="fw-wall__fields">
                <label><span>{{ __i18nT(__i18nT('名称')) }}</span><input v-model="nodeDraft.name" type="text" maxlength="100" :placeholder="__i18nT(__i18nT('例如：主节点'))" /></label>
                <label><span>{{ __i18nT(__i18nT('公网 IP')) }}</span><input v-model="nodeDraft.ip" type="text" maxlength="100" :placeholder="__i18nT(__i18nT('自动获取或手动填写'))" /></label>
                <label><span>{{ __i18nT(__i18nT('国家')) }}</span><input v-model="nodeDraft.country" type="text" maxlength="100" /></label>
                <label><span>{{ __i18nT(__i18nT('省份')) }}</span><input v-model="nodeDraft.region" type="text" maxlength="100" /></label>
                <label><span>{{ __i18nT(__i18nT('城市')) }}</span><input v-model="nodeDraft.city" type="text" maxlength="100" /></label>
                <label>
                  <span>{{ __i18nT(__i18nT('经纬度')) }}</span>
                  <span class="fw-wall__coord">
                    <input v-model="nodeDraft.lat" type="number" step="any" min="-90" max="90" :placeholder="__i18nT(__i18nT('纬度'))" />
                    <input v-model="nodeDraft.lon" type="number" step="any" min="-180" max="180" :placeholder="__i18nT(__i18nT('经度'))" />
                  </span>
                </label>
              </div>
              <p class="fw-wall__note">{{ __i18nT(__i18nT('自动获取只回填表单，不会直接保存；确认无误后点「保存」才写入配置。')) }}</p>
            </div>
          </div>

          <div class="fw-wall__dialog-foot">
            <button type="button" @click="closeNodeDialog">{{ __i18nT(__i18nT('取消')) }}</button>
            <button type="button" class="is-primary" :disabled="savingNode" @click="saveNode">
              {{ savingNode ? __i18nT('保存中…') : __i18nT('保存') }}
            </button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
/* ── 作用域色板：与旧前端 Tailwind slate/indigo/cyan 等价 ── */
.fw-wall {
  --fw-bg: #f1f5f9;
  --fw-text: #0f172a;
  --fw-slate-700: #334155;
  --fw-slate-600: #475569;
  --fw-slate-500: #64748b;
  --fw-slate-400: #94a3b8;
  --fw-slate-200: #e2e8f0;
  --fw-slate-100: #f1f5f9;
  --fw-indigo: #4f46e5;
  --fw-cyan: #06b6d4;
  --fw-card-bg: rgba(255, 255, 255, 0.8);
  --fw-card-border: #e2e8f0;
  --fw-inset: rgba(255, 255, 255, 0.9);
  position: fixed;
  inset: 0;
  z-index: 1100;
  overflow: hidden;
  background: var(--fw-bg);
  color: var(--fw-text);
  font-family: 'Outfit', 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
  transition: background 0.5s, color 0.5s;
}
.fw-wall.dark {
  --fw-bg: #020617;
  --fw-text: #e2e8f0;
  --fw-slate-700: #cbd5e1;
  --fw-slate-600: #94a3b8;
  --fw-slate-500: #64748b;
  --fw-slate-400: #475569;
  --fw-slate-200: rgba(255, 255, 255, 0.05);
  --fw-slate-100: rgba(255, 255, 255, 0.05);
  --fw-indigo: #818cf8;
  --fw-cyan: #22d3ee;
  --fw-card-bg: rgba(2, 6, 23, 0.6);
  --fw-card-border: rgba(255, 255, 255, 0.05);
  --fw-inset: rgba(15, 23, 42, 0.6);
}

/* 扫描线 */
.fw-wall__scan { position: fixed; inset: 0; pointer-events: none; opacity: 0.2; overflow: hidden; z-index: 60; }
.fw-wall__scanline {
  position: absolute; left: 0; right: 0; height: 120px;
  background: linear-gradient(180deg, transparent, rgba(6, 182, 212, 0.15), transparent);
  animation: fwScan 8s linear infinite;
}
@keyframes fwScan { 0% { top: -120px; } 100% { top: 100%; } }

/* 背景网格 */
.fw-wall__mesh {
  position: absolute; inset: 0; z-index: 1; pointer-events: none; opacity: 0.5;
  background-image:
    linear-gradient(to right, rgba(99, 102, 241, 0.06) 1px, transparent 1px),
    linear-gradient(to bottom, rgba(99, 102, 241, 0.06) 1px, transparent 1px);
  background-size: 48px 48px;
}
.fw-wall.dark .fw-wall__mesh { opacity: 0.35; }

/* 地图 */
.fw-wall__map { position: absolute; inset: 0; z-index: 0; overflow: hidden; }
.fw-wall__map-canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
.fw-wall__glow {
  position: absolute; inset: 0; pointer-events: none;
  background: radial-gradient(circle at 50% 50%, rgba(6, 182, 212, 0.07), transparent 70%);
}
.fw-wall__node { position: absolute; top: 0; left: 0; pointer-events: none; }
.fw-wall__node-core {
  position: absolute; left: 0; top: 0; width: 1px; height: 1px;
  transform: translate(-50%, -50%);
}
.fw-wall__ripple {
  position: absolute; left: 50%; top: 50%; width: 28px; height: 28px;
  border-radius: 50%; border: 2px solid #fbbf24;
  transform: translate(-50%, -50%) scale(0.3);
  animation: fwRipple 2.4s ease-out infinite; opacity: 0;
}
.fw-wall__ripple--delay { animation-delay: 1.2s; }
.fw-wall__node-dot {
  position: absolute; left: 50%; top: 50%; width: 14px; height: 14px;
  border-radius: 50%; background: #fbbf24;
  transform: translate(-50%, -50%);
  box-shadow: 0 0 15px #fbbf24, 0 0 30px rgba(251, 191, 36, 0.6);
}
@keyframes fwRipple {
  0% { transform: translate(-50%, -50%) scale(0.3); opacity: 0.8; }
  100% { transform: translate(-50%, -50%) scale(2.8); opacity: 0; }
}
.fw-wall__node-label {
  position: absolute; left: 26px; top: 0; transform: translateY(-50%);
  white-space: nowrap; font-size: 11px; font-weight: 700;
  padding: 6px 12px; border-radius: 999px; border: 1px solid;
  backdrop-filter: blur(12px); box-shadow: 0 20px 40px -12px rgba(0, 0, 0, 0.3);
  background: rgba(255, 255, 255, 0.9);
  border-color: rgba(79, 70, 229, 0.3); color: #4f46e5;
}
.fw-wall.dark .fw-wall__node-label {
  background: rgba(15, 23, 42, 0.85);
  border-color: rgba(6, 182, 212, 0.4); color: #22d3ee;
  box-shadow: 0 0 20px rgba(6, 182, 212, 0.15);
}
.fw-wall__node-code { opacity: 0.5; margin-right: 8px; font-size: 9px; letter-spacing: 0.12em; text-transform: uppercase; }

/* UI 层 */
.fw-wall__ui {
  position: absolute; inset: 0; z-index: 10; pointer-events: none;
  display: flex; flex-direction: column; padding: 16px;
}
.fw-wall__header {
  pointer-events: auto; display: flex; align-items: center; justify-content: space-between;
  gap: 16px; padding: 10px 18px; border-radius: 20px; flex-shrink: 0;
  backdrop-filter: blur(20px); box-shadow: 0 25px 50px -20px rgba(0, 0, 0, 0.25);
  background: var(--fw-card-bg); border: 1px solid var(--fw-card-border);
  transition: background 0.5s, border-color 0.5s;
}
.fw-wall__brand { display: flex; align-items: center; gap: 12px; min-width: 260px; }
.fw-wall__brand-mark {
  width: 38px; height: 38px; border-radius: 12px; display: flex; align-items: center; justify-content: center;
  background: linear-gradient(135deg, rgba(79, 70, 229, 0.2), rgba(6, 182, 212, 0.2)); color: var(--fw-indigo);
}
.fw-wall__brand-text { display: flex; flex-direction: column; gap: 2px; }
.fw-wall__brand-text strong { font-size: 15px; letter-spacing: 0.02em; }
.fw-wall__brand-text span { font-size: 8px; letter-spacing: 0.18em; color: var(--fw-slate-400); text-transform: uppercase; }
.fw-wall__header-stats { display: flex; align-items: center; gap: 0; }
.fw-wall__hstat {
  display: flex; align-items: center; justify-content: center;
  padding: 4px 16px; position: relative; min-width: 82px;
}
.fw-wall__hstat + .fw-wall__hstat::before {
  content: ''; position: absolute; left: 0; top: 25%; bottom: 25%;
  width: 1px; background: var(--fw-card-border);
}
/* 顶部只留数字、弱化视觉权重：纯色 + 低透明度，不再用大字号渐变发光抢注意力 */
.fw-wall__hstat-value {
  font-size: 22px; line-height: 1; font-weight: 600; letter-spacing: 0.01em;
  font-variant-numeric: tabular-nums;
  color: var(--fw-slate-400); opacity: 0.72;
}
.fw-wall__hstat-value em { font-size: 12px; font-style: normal; margin-left: 1px; opacity: 0.75; }
.fw-wall__hstat--danger .fw-wall__hstat-value { color: #f87171; opacity: 0.72; }
.fw-wall__header-actions { display: flex; align-items: center; gap: 8px; min-width: 260px; justify-content: flex-end; }
.fw-wall__live { display: inline-flex; align-items: center; gap: 6px; font-size: 11px; font-variant-numeric: tabular-nums; color: var(--fw-slate-500); }
.fw-wall__live i { width: 7px; height: 7px; border-radius: 50%; background: #22c55e; box-shadow: 0 0 8px #22c55e; animation: fwPulse 1.5s ease-in-out infinite; }
@keyframes fwPulse { 50% { opacity: 0.4; } }
.fw-wall__icon-btn {
  width: 34px; height: 34px; border-radius: 10px; display: inline-flex; align-items: center; justify-content: center;
  border: 1px solid var(--fw-card-border); background: var(--fw-inset); color: var(--fw-slate-600);
  cursor: pointer; transition: all 0.2s;
}
.fw-wall__icon-btn:hover { color: var(--fw-indigo); border-color: var(--fw-indigo); }
.fw-wall__icon-btn.is-active { color: var(--fw-cyan); border-color: var(--fw-cyan); background: rgba(6, 182, 212, 0.1); }

.fw-wall__error {
  pointer-events: auto; margin-top: 10px; padding: 8px 14px; border-radius: 10px;
  background: rgba(239, 68, 68, 0.12); color: #ef4444; font-size: 12px; flex-shrink: 0;
}

/* 内容 */
.fw-wall__content { flex: 1; display: flex; gap: 16px; min-height: 0; padding-top: 16px; }
.fw-wall__left { width: 400px; flex-shrink: 0; display: flex; flex-direction: column; gap: 16px; pointer-events: auto; min-height: 0; }
.fw-wall__center { flex: 1; }
.fw-wall__right { width: 350px; flex-shrink: 0; display: flex; flex-direction: column; gap: 16px; pointer-events: auto; padding-bottom: 72px; min-height: 0; overflow-y: auto; }

.fw-wall__card {
  border-radius: 24px; backdrop-filter: blur(20px); box-shadow: 0 25px 50px -20px rgba(0, 0, 0, 0.3);
  background: var(--fw-card-bg); border: 1px solid var(--fw-card-border);
  display: flex; flex-direction: column; overflow: hidden;
  transition: background 0.5s, border-color 0.5s;
}
.fw-wall__card-head {
  display: flex; align-items: center; justify-content: space-between;
  padding: 14px 16px; border-bottom: 1px solid var(--fw-card-border); flex-shrink: 0;
}
.fw-wall__card-head h2 {
  display: flex; align-items: center; gap: 8px; margin: 0;
  font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.14em; color: var(--fw-slate-500);
}
.fw-wall__card-head h2 :deep(svg) { color: var(--fw-indigo); }
.fw-wall__dots { display: flex; gap: 4px; }
.fw-wall__dots i { width: 6px; height: 6px; border-radius: 50%; background: #22c55e; }
.fw-wall__dots i:last-child { background: rgba(34, 197, 94, 0.5); }

/* 日志表 */
.fw-wall__card--stream { flex: 1; min-height: 0; }
.fw-wall__table-head {
  display: flex; align-items: center; padding: 10px 16px;
  font-size: 9px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.12em;
  color: var(--fw-slate-400); border-bottom: 1px solid var(--fw-card-border);
  background: var(--fw-slate-100); flex-shrink: 0;
}
.fw-wall__col-method { width: 62px; flex-shrink: 0; }
.fw-wall__col-url { flex: 1; min-width: 0; padding-right: 16px; }
.fw-wall__col-region { width: 56px; flex-shrink: 0; text-align: right; }
.fw-wall__col-status { width: 52px; flex-shrink: 0; text-align: right; }
.fw-wall__table-body { flex: 1; min-height: 0; overflow-y: auto; padding: 8px; display: flex; flex-direction: column; gap: 4px; }
.fw-wall__log-row {
  display: flex; align-items: center; padding: 8px 12px; border-radius: 10px; border: 1px solid transparent;
  font-size: 11px; font-family: ui-monospace, 'SFMono-Regular', Menlo, monospace; color: var(--fw-slate-600);
  animation: fwSlideIn 0.4s cubic-bezier(0.16, 1, 0.3, 1) forwards; transition: all 0.2s;
}
.fw-wall__log-row:hover { background: var(--fw-slate-100); border-color: var(--fw-card-border); }
.fw-wall__log-row.is-bad {
  background: rgba(239, 68, 68, 0.08); color: #ef4444;
  box-shadow: inset 4px 0 0 #ef4444; border-color: transparent;
}
.fw-wall.dark .fw-wall__log-row:not(.is-bad) { color: #cbd5e1; }
.fw-wall.dark .fw-wall__log-row.is-bad { background: rgba(239, 68, 68, 0.1); color: #fecaca; }
@keyframes fwSlideIn {
  from { opacity: 0; transform: translateY(-8px); filter: blur(4px); }
  to { opacity: 1; transform: translateY(0); filter: blur(0); }
}
.fw-wall__method { display: inline-block; padding: 2px 5px; border-radius: 4px; font-size: 9px; font-weight: 700; font-style: normal; }
.method--get { background: rgba(16, 185, 129, 0.12); color: #34d399; }
.method--post { background: rgba(59, 130, 246, 0.12); color: #60a5fa; }
.method--put { background: rgba(245, 158, 11, 0.12); color: #fbbf24; }
.method--delete { background: rgba(239, 68, 68, 0.12); color: #f87171; }
.method--patch { background: rgba(168, 85, 247, 0.12); color: #c084fc; }
.method--other { background: rgba(100, 116, 139, 0.12); color: var(--fw-slate-400); }
.fw-wall__log-main { display: flex; align-items: center; gap: 6px; min-width: 0; }
.fw-wall__log-main b { font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.fw-wall__log-main em {
  flex-shrink: 0; padding: 1px 4px; border-radius: 4px; font-size: 8px; font-style: normal;
  text-transform: uppercase; letter-spacing: -0.02em; color: var(--fw-slate-400); background: var(--fw-slate-100);
}
.fw-wall__col-url small { display: block; margin-top: 2px; font-size: 9px; opacity: 0.6; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.fw-wall__col-status { font-weight: 700; }
.fw-wall__col-status.is-ok { color: #10b981; }
.fw-wall__col-status.is-bad { color: #ef4444; display: flex; align-items: center; justify-content: flex-end; gap: 3px; }
.fw-wall__empty {
  display: flex; flex: 1; flex-direction: column; align-items: center; justify-content: center;
  gap: 8px; opacity: 0.2; color: var(--fw-indigo); padding: 40px 0;
}
.fw-wall__empty p { font-size: 12px; font-weight: 500; text-transform: uppercase; letter-spacing: -0.04em; margin: 0; color: var(--fw-slate-600); }

/* 排行 */
.fw-wall__card--region { min-height: 280px; flex-shrink: 0; }
.fw-wall__card--path { min-height: 350px; flex-shrink: 0; }
.fw-wall__card-body { padding: 8px; display: flex; flex-direction: column; gap: 12px; overflow-y: auto; }
.fw-wall__region-row { animation: fwSlideRight 0.5s ease-out forwards; padding: 2px; }
@keyframes fwSlideRight { from { opacity: 0; transform: translateX(-10px); } to { opacity: 1; transform: translateX(0); } }
.fw-wall__region-line { display: flex; align-items: flex-end; justify-content: space-between; padding: 0 4px; margin-bottom: 6px; }
.fw-wall__region-name { display: flex; align-items: center; gap: 8px; font-size: 12px; font-weight: 700; }
.fw-wall__region-name i {
  width: 20px; height: 20px; border-radius: 6px; display: flex; align-items: center; justify-content: center;
  font-size: 10px; font-style: normal; border: 1px solid var(--fw-card-border); background: var(--fw-slate-100); color: var(--fw-slate-400);
}
.fw-wall__region-count { display: flex; align-items: baseline; gap: 4px; }
.fw-wall__region-count b { font-size: 14px; font-family: ui-monospace, monospace; color: var(--fw-indigo); }
.fw-wall__region-count em { font-size: 9px; font-style: normal; text-transform: uppercase; font-weight: 700; color: var(--fw-slate-400); }
.fw-wall__track { height: 6px; width: 100%; border-radius: 999px; overflow: hidden; border: 1px solid var(--fw-card-border); background: var(--fw-slate-100); }
.fw-wall__track--slim { height: 4px; border: 0; }
.fw-wall__bar { height: 100%; border-radius: 999px; background: var(--fw-indigo); transition: width 1s ease-out; position: relative; }
.fw-wall__bar::after { content: ''; position: absolute; inset: 0; background: rgba(255, 255, 255, 0.2); animation: fwPulse 2s ease-in-out infinite; }
.fw-wall__path-row {
  border-radius: 12px; border: 1px solid var(--fw-card-border); padding: 12px;
  background: var(--fw-inset); animation: fwFadeIn 0.4s ease-out forwards;
}
@keyframes fwFadeIn { from { opacity: 0; transform: translateY(5px); } to { opacity: 1; transform: translateY(0); } }
.fw-wall__path-line { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; margin-bottom: 8px; }
.fw-wall__path-info { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.fw-wall__path-label { display: flex; align-items: center; gap: 6px; font-size: 10px; font-weight: 700; text-transform: uppercase; color: var(--fw-slate-400); }
.fw-wall__path-label em { padding: 1px 4px; border-radius: 4px; font-size: 8px; font-style: normal; font-family: ui-monospace, monospace; text-transform: uppercase; background: var(--fw-slate-100); }
.fw-wall__path-info b { font-size: 12px; font-family: ui-monospace, monospace; font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.fw-wall__path-hits { text-align: right; display: flex; flex-direction: column; gap: 2px; }
.fw-wall__path-hits span { font-size: 10px; font-weight: 700; text-transform: uppercase; color: var(--fw-slate-400); }
.fw-wall__path-hits b { font-size: 14px; font-family: ui-monospace, monospace; color: var(--fw-indigo); }
.fw-wall__empty-small { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; padding: 32px 0; opacity: 0.2; }
.fw-wall__empty-small span { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; }

/* 防御建议 */
.fw-wall__card--advice {
  padding: 20px; flex-shrink: 0;
  background: linear-gradient(135deg, rgba(79, 70, 229, 0.1), transparent);
}
.fw-wall.dark .fw-wall__card--advice { background: linear-gradient(135deg, rgba(79, 70, 229, 0.1), transparent); }
.fw-wall__advice-head { display: flex; align-items: center; gap: 10px; margin-bottom: 8px; color: var(--fw-indigo); }
.fw-wall__advice-head + p { font-size: 11px; line-height: 1.7; margin: 0; color: var(--fw-slate-600); }

/* HUD 隐藏时的独立数字条：紧凑胶囊，pointer-events 关闭，不挡地图交互 */
.fw-wall__hud-stats {
  pointer-events: none; align-self: center; flex-shrink: 0;
  display: inline-flex; align-items: center; gap: 20px;
  padding: 12px 28px; border-radius: 50%;
  border: 1px solid var(--fw-card-border); background: var(--fw-card-bg);
  backdrop-filter: blur(14px); box-shadow: var(--e2);
  opacity: 0.9;
}
.fw-wall__hud-stat {
  font-size: 30px; font-weight: 800; line-height: 1; letter-spacing: -0.01em;
  font-variant-numeric: tabular-nums; color: var(--fw-slate-400);
  text-shadow: var(--e1);
}
.fw-wall__hud-stat.is-danger { color: var(--mauth-danger); text-shadow: var(--e1); }
.fw-wall__hud-stat em { font-size: 15px; font-style: normal; margin-left: 2px; opacity: 0.7; }
.fw-wall__hud-stats i {
  width: 6px; height: 6px; border-radius: 50%;
  background: var(--fw-slate-600); opacity: 0.5;
}
/* HUD */
.fw-wall__hud {
  position: fixed; right: 24px; bottom: 24px; z-index: 20; pointer-events: auto;
  width: 52px; height: 52px; border-radius: 50%; display: flex; align-items: center; justify-content: center;
  border: 1px solid var(--fw-card-border); background: var(--fw-card-bg); backdrop-filter: blur(20px);
  color: var(--fw-indigo); cursor: pointer; box-shadow: 0 25px 50px -20px rgba(0, 0, 0, 0.3); transition: all 0.2s;
}
.fw-wall__hud:hover { transform: scale(1.08); border-color: var(--fw-indigo); }

/* 滚动条 */
.fw-wall__left ::-webkit-scrollbar,
.fw-wall__right ::-webkit-scrollbar,
.fw-wall__card-body ::-webkit-scrollbar { width: 4px; }
.fw-wall__left ::-webkit-scrollbar-thumb,
.fw-wall__right ::-webkit-scrollbar-thumb,
.fw-wall__card-body ::-webkit-scrollbar-thumb { background: rgba(100, 100, 100, 0.2); border-radius: 10px; }
.fw-wall.dark ::-webkit-scrollbar-thumb { background: rgba(255, 255, 255, 0.1); }

/* 弹窗（层级低于全局 confirm 2000） */
.fw-wall__mask {
  /* Teleport 到 body，脱离 .fw-wall 作用域：在此重挂色板，下方选择器才能取到组件内变量 */
  --fw-text: #0f172a;
  --fw-slate-700: #334155;
  --fw-slate-600: #475569;
  --fw-slate-500: #64748b;
  --fw-slate-400: #94a3b8;
  --fw-slate-200: #e2e8f0;
  --fw-slate-100: #f1f5f9;
  --fw-indigo: #4f46e5;
  --fw-card-bg: #fff;
  --fw-inset: rgba(255, 255, 255, 0.9);
  --fw-on-primary: #fff;
  --fw-shadow: 0 24px 64px rgba(0, 0, 0, 0.28);
  position: fixed; inset: 0; z-index: 1500; display: flex; align-items: center; justify-content: center;
  background: rgba(0, 0, 0, 0.45); backdrop-filter: blur(3px);
}
.fw-wall__mask.dark {
  --fw-text: #e2e8f0;
  --fw-slate-700: #cbd5e1;
  --fw-slate-600: #94a3b8;
  --fw-slate-500: #64748b;
  --fw-slate-400: #475569;
  --fw-slate-200: rgba(255, 255, 255, 0.08);
  --fw-slate-100: rgba(255, 255, 255, 0.05);
  --fw-indigo: #818cf8;
  --fw-card-bg: #0f172a;
  --fw-inset: rgba(15, 23, 42, 0.6);
  --fw-shadow: 0 24px 64px rgba(0, 0, 0, 0.5);
}
.fw-wall__dialog {
  width: min(560px, calc(100vw - 32px)); max-height: calc(100vh - 64px); overflow: hidden;
  display: flex; flex-direction: column; border-radius: var(--mauth-radius-xl);
  background: var(--fw-card-bg); color: var(--fw-text); box-shadow: var(--fw-shadow);
}
.fw-wall__dialog-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding: 18px 20px; border-bottom: 1px solid var(--fw-slate-200); }
.fw-wall__dialog-title { display: flex; align-items: center; gap: 10px; }
.fw-wall__dialog-icon { display: inline-flex; align-items: center; justify-content: center; width: 34px; height: 34px; flex: none; border-radius: var(--mauth-radius-lg); color: var(--fw-indigo); background: var(--fw-slate-100); }
.fw-wall__dialog-title strong { display: block; font-size: 14px; }
.fw-wall__dialog-title small { display: block; margin-top: 2px; font-size: 11px; font-weight: 400; color: var(--fw-slate-500); }
.fw-wall__dialog-head > button { border: 0; background: transparent; font-size: 20px; line-height: 1; cursor: pointer; color: var(--fw-slate-400); padding: 0 2px; }
.fw-wall__dialog-body { padding: 16px 20px; overflow-y: auto; }
.fw-wall__section { margin-bottom: 18px; }
.fw-wall__section:last-child { margin-bottom: 0; }
.fw-wall__section-head { display: flex; align-items: center; gap: 6px; margin-bottom: 10px; font-size: 12px; font-weight: 700; color: var(--fw-slate-700); }
.fw-wall__source-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.fw-wall__source { display: flex; flex-direction: column; align-items: flex-start; gap: 3px; padding: 10px 12px; text-align: left; font: inherit; cursor: pointer; border: 1px solid var(--fw-slate-200); border-radius: var(--mauth-radius-lg); background: transparent; color: var(--fw-text); transition: border-color 0.15s, background 0.15s; }
.fw-wall__source:hover { border-color: var(--fw-indigo); }
.fw-wall__source.is-active { border-color: var(--fw-indigo); background: var(--fw-slate-100); }
.fw-wall__source:disabled { cursor: not-allowed; opacity: 0.7; }
.fw-wall__source-top { display: flex; align-items: center; justify-content: space-between; gap: 6px; width: 100%; }
.fw-wall__source strong { font-size: 12px; }
.fw-wall__source small { font-size: 10px; line-height: 1.4; color: var(--fw-slate-500); }
.fw-wall__source-dot { width: 7px; height: 7px; flex: none; border-radius: 50%; background: var(--fw-indigo); }
.fw-wall__detect { display: inline-flex; align-items: center; justify-content: center; gap: 7px; width: 100%; margin-top: 10px; padding: 10px 14px; font: inherit; font-size: 12px; font-weight: 700; color: var(--fw-on-primary); background: var(--fw-indigo); border: 0; border-radius: var(--mauth-radius-lg); cursor: pointer; transition: filter 0.15s, transform 0.1s; }
.fw-wall__detect:hover { filter: brightness(1.08); }
.fw-wall__detect:active { transform: scale(0.99); }
.fw-wall__detect:disabled { opacity: 0.6; cursor: not-allowed; }
.fw-wall__detect .is-spin { animation: fw-spin 0.8s linear infinite; }
@keyframes fw-spin { to { transform: rotate(360deg); } }
.fw-wall__hint { margin: 8px 0 0; padding: 8px 10px; border-radius: var(--mauth-radius-md); background: var(--fw-slate-100); color: var(--fw-slate-600); font-size: 11px; line-height: 1.5; }
.fw-wall__fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 12px; }
.fw-wall__fields label { display: grid; grid-template-columns: 68px minmax(0, 1fr); align-items: center; gap: 8px; font-size: 12px; }
.fw-wall__fields input { width: 100%; box-sizing: border-box; font: inherit; font-size: 12px; padding: 7px 9px; border-radius: var(--mauth-radius-md); border: 1px solid var(--fw-slate-200); background: var(--fw-inset); color: var(--fw-text); }
.fw-wall__fields input:focus { outline: none; border-color: var(--fw-indigo); }
.fw-wall__coord { display: flex; gap: 6px; min-width: 0; }
.fw-wall__note { margin: 10px 0 0; font-size: 10px; line-height: 1.5; color: var(--fw-slate-400); }
.fw-wall__dialog-foot { display: flex; justify-content: flex-end; gap: 10px; padding: 14px 20px; border-top: 1px solid var(--fw-slate-200); }
.fw-wall__dialog-foot button { font: inherit; font-size: 12px; padding: 8px 16px; border-radius: var(--mauth-radius-md); border: 1px solid var(--fw-slate-200); background: transparent; color: var(--fw-text); cursor: pointer; }
.fw-wall__dialog-foot .is-primary { color: var(--fw-on-primary); background: var(--fw-indigo); border-color: transparent; }
.fw-wall__dialog-foot button:disabled { opacity: 0.5; cursor: not-allowed; }

/* 自适应：窄屏折叠左右卡片 */
@media (max-width: 1200px) {
  .fw-wall__left { width: 320px; }
  .fw-wall__right { width: 300px; }
  .fw-wall__hstat { padding: 2px 14px; min-width: auto; }
  .fw-wall__hstat-value { font-size: 25px; }
}
@media (max-width: 900px) {
  .fw-wall__hstat { padding: 2px 9px; }
  .fw-wall__hstat-value { font-size: 20px; }
  .fw-wall__hstat-unit { display: none; }
}
@media (max-width: 900px) {
  .fw-wall__left { width: 260px; }
  .fw-wall__right { width: 240px; }
  .fw-wall__brand-text span, .fw-wall__live { display: none; }
}
</style>

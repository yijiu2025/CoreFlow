<script setup lang="ts">
/**
 * 登录脉搏 · 半屏详情抽屉
 *
 * 紧凑卡（134px）点击后从底部滑出：大号 KPI + 环比、可交互折线图（滑动查看每日数据）、
 * 峰值/均值/范围三联、归档提示、查看完整日志 CTA。
 *
 * 🔴 三条弹窗铁律：
 *   ① `v-mask-close` 必须是**函数**（写赋值表达式会在渲染时即求值，弹窗瞬间消失）；
 *   ② 节点用 `<Teleport to="body">` 送到 body，不能嵌在 overflow 容器里（会被裁切）；
 *   ③ z-index 1100 —— 高于手机 TabBar（60）、低于全局确认框（2000），
 *      抽屉里若触发 confirm.ask() 不会被盖。
 *
 * 数据口径：全部由宿主（default/mobile/dashboard）算好传入，本组件只画不发请求；
 * `series` 已补零、已升序，本组件只做坐标映射，不排序不补零。
 *
 * @author yijiu2025
 * @since 2026-12-04
 */
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { ArrowRight, Info, X } from 'lucide-vue-next';
import type { LogStats } from '@/api/types';

const { t } = useI18n();

type PulseRange = '24h' | '7d' | '30d';

const props = defineProps<{
  open: boolean;
  range: PulseRange;
  stats: LogStats | null;
  total: number;
  delta: number | null;
  fresh: boolean;
  peak: number;
  mean: number;
  rangeText: string;
  archiveNote: string;
  compareText: string;
  loading: boolean;
}>();

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'switch-range', value: PulseRange): void;
}>();

const RANGES: Array<{ value: PulseRange; label: string }> = [
  { value: '24h', label: t('24 小时') },
  { value: '7d', label: t('7 天') },
  { value: '30d', label: t('30 天') }
];

/* ── 图表几何 ────────────────────────────────────────────────── */
const VIEW_W = 310;
const VIEW_H = 80;
const PAD_TOP = 10;
const PAD_BOTTOM = 5;

interface PlotPoint {
  x: number;
  y: number;
  label: string;
  total: number;
  failed: number;
}

/** 桶名 → 轴标签，口径与 LoginPulseCard.labelOf 一致：小时档只留 HH:mm，日期档 MM-DD */
function labelOf(bucket: string): string {
  return bucket.includes(':') ? bucket.slice(6) : bucket.replace('-', '/');
}

const points = computed<PlotPoint[]>(() => {
  const series = props.stats?.series ?? [];
  if (!series.length) return [];
  const max = Math.max(1, ...series.map(s => Number(s.total || 0)));
  const usable = VIEW_H - PAD_TOP - PAD_BOTTOM;
  return series.map((s, i) => {
    const total = Number(s.total || 0);
    return {
      x: series.length === 1 ? VIEW_W / 2 : (i / (series.length - 1)) * VIEW_W,
      y: PAD_TOP + usable - (total / max) * usable,
      label: labelOf(s.bucket || s.date),
      total,
      failed: Number(s.failed || 0)
    };
  });
});

/** 平滑曲线（Catmull-Rom → 三次贝塞尔），控制点钳制在画布内 */
function smoothPath(list: PlotPoint[]): string {
  if (!list.length) return '';
  if (list.length === 1) return `M ${list[0].x.toFixed(1)} ${list[0].y.toFixed(1)}`;
  const bottom = VIEW_H - PAD_BOTTOM;
  const k = 0.2;
  let d = `M ${list[0].x.toFixed(1)} ${list[0].y.toFixed(1)}`;
  for (let i = 0; i < list.length - 1; i++) {
    const p0 = list[i === 0 ? i : i - 1];
    const p1 = list[i];
    const p2 = list[i + 1];
    const p3 = list[i + 2 < list.length ? i + 2 : i + 1];
    const c1x = p1.x + (p2.x - p0.x) * k;
    const c1y = Math.min(bottom, Math.max(2, p1.y + (p2.y - p0.y) * k));
    const c2x = p2.x - (p3.x - p1.x) * k;
    const c2y = Math.min(bottom, Math.max(2, p2.y - (p3.y - p1.y) * k));
    d += ` C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

const linePath = computed(() => smoothPath(points.value));
const areaPath = computed(() => {
  const d = linePath.value;
  if (!d) return '';
  return `${d} L ${VIEW_W} ${VIEW_H - PAD_BOTTOM} L 0 ${VIEW_H - PAD_BOTTOM} Z`;
});

/** 当前准星：默认落在峰值，滑动/点击切换 */
const activeIndex = ref(0);
watch(
  () => [props.open, props.range, props.stats] as const,
  () => {
    const list = points.value;
    let best = 0;
    list.forEach((p, i) => {
      if (p.total >= list[best].total) best = i;
    });
    activeIndex.value = best;
  },
  { immediate: true }
);
const activePoint = computed<PlotPoint | null>(() => points.value[activeIndex.value] ?? null);

function onChartPointer(event: PointerEvent): void {
  const host = event.currentTarget as HTMLElement;
  const rect = host.getBoundingClientRect();
  const list = points.value;
  if (!list.length || !rect.width) return;
  const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
  activeIndex.value = Math.round(ratio * (list.length - 1));
}

/** X 轴刻度：首 / 1/3 / 2/3 / 末 */
const axisLabels = computed(() => {
  const list = points.value;
  if (!list.length) return ['', '', '', ''];
  const at = (i: number) => list[Math.min(list.length - 1, Math.round(i * (list.length - 1)))]?.label ?? '';
  return [at(0), at(1 / 3), at(2 / 3), list[list.length - 1].label];
});

/** 环比徽标：新增蓝 / 涨绿 / 跌红 / 持平灰 */
const badgeClass = computed(() =>
  props.fresh ? 'is-new' : props.delta && props.delta > 0 ? 'is-up' : props.delta && props.delta < 0 ? 'is-down' : 'is-flat'
);
const badgeText = computed(() => {
  if (props.fresh) return t('新增');
  const v = props.delta ?? 0;
  const abs = Math.abs(v);
  const sign = v > 0 ? '+' : v < 0 ? '−' : '±';
  return `${sign}${Number.isInteger(abs) ? abs : abs.toFixed(1)}%`;
});
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="pulse-sheet-mask" v-mask-close="() => emit('close')">
      <div class="pulse-sheet" role="dialog" aria-modal="true" :aria-label="t('登录脉搏详情')">
        <!-- 抓手 + 关闭 -->
        <div class="ps-handle-row">
          <span class="ps-grabber" aria-hidden="true"></span>
          <button class="ps-close" type="button" :aria-label="t('关闭')" @click="emit('close')">
            <X :size="16" />
          </button>
        </div>

        <header class="ps-header">
          <div>
            <h2 class="ps-title">{{ t('登录脉搏详情') }}</h2>
            <p class="ps-subtitle">{{ t('统计周期') }}：{{ rangeText }}</p>
          </div>
          <div class="ps-seg" role="radiogroup" :aria-label="t('统计时间范围')">
            <button
              v-for="item in RANGES"
              :key="item.value"
              type="button"
              role="radio"
              :aria-checked="range === item.value"
              :class="{ 'is-on': range === item.value }"
              @click="emit('switch-range', item.value)"
            >
              {{ item.label }}
            </button>
          </div>
        </header>

        <!-- 大号 KPI -->
        <div class="ps-kpi">
          <p class="ps-kpi__value">
            <span class="tabular">{{ stats ? total : '—' }}</span>
            <small>{{ t('次') }}</small>
          </p>
          <div class="ps-kpi__trend">
            <span class="ps-badge" :class="badgeClass"><i aria-hidden="true"></i>{{ badgeText }}</span>
            <span class="ps-kpi__compare">{{ compareText }}</span>
          </div>
        </div>

        <!-- 可交互折线图 -->
        <div class="ps-chart">
          <div class="ps-chart__readout">
            <span class="ps-chart__date">{{ activePoint?.label ?? t('暂无数据') }}</span>
            <span class="ps-chart__val tabular">
              {{ activePoint ? `${activePoint.total} ${t('次')}` : `${t('峰值')} ${peak} ${t('次')}` }}
            </span>
          </div>
          <div class="ps-chart__canvas" :class="{ 'is-loading': loading }" @pointermove="onChartPointer" @pointerdown="onChartPointer">
            <svg :viewBox="`0 0 ${VIEW_W} ${VIEW_H}`" preserveAspectRatio="none" role="img" :aria-label="`${t('登录脉搏')} ${rangeText}`">
              <defs>
                <linearGradient id="ps-area-grad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stop-color="var(--mauth-primary)" stop-opacity="0.26" />
                  <stop offset="100%" stop-color="var(--mauth-primary)" stop-opacity="0.01" />
                </linearGradient>
              </defs>
              <line x1="0" :y1="PAD_TOP" :x2="VIEW_W" :y2="PAD_TOP" class="ps-grid" />
              <line x1="0" :y1="VIEW_H / 2" :x2="VIEW_W" :y2="VIEW_H / 2" class="ps-grid" />
              <line x1="0" :y1="VIEW_H - PAD_BOTTOM" :x2="VIEW_W" :y2="VIEW_H - PAD_BOTTOM" class="ps-base" />
              <path v-if="areaPath" :d="areaPath" fill="url(#ps-area-grad)" />
              <path v-if="linePath" :d="linePath" class="ps-line" />
              <template v-if="activePoint">
                <line :x1="activePoint.x" :y1="PAD_TOP" :x2="activePoint.x" :y2="VIEW_H - PAD_BOTTOM" class="ps-cursor" />
                <circle :cx="activePoint.x" :cy="activePoint.y" r="6" class="ps-dot-halo" />
                <circle :cx="activePoint.x" :cy="activePoint.y" r="3" class="ps-dot" />
              </template>
            </svg>
          </div>
          <div class="ps-chart__axis">
            <span v-for="(label, i) in axisLabels" :key="i">{{ label }}</span>
          </div>
        </div>

        <!-- 三联表 -->
        <dl class="ps-triple">
          <div><dt>{{ t('峰值') }}</dt><dd class="tabular">{{ peak }}</dd></div>
          <div><dt>{{ t('均值') }}</dt><dd class="tabular">{{ mean }}</dd></div>
          <div><dt>{{ t('范围') }}</dt><dd class="ps-triple__scope">{{ rangeText }}</dd></div>
        </dl>

        <!-- 归档提示 -->
        <p v-if="archiveNote" class="ps-archive">
          <Info :size="14" />
          <span>{{ archiveNote }}</span>
        </p>

        <!-- CTA -->
        <router-link to="/monitor/login-log" class="ps-cta" @click="emit('close')">
          <span>{{ t('查看完整登录日志') }}</span>
          <ArrowRight :size="16" />
        </router-link>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
/* 遮罩：高于 TabBar(60)/普通业务弹窗，低于全局确认框(2000) */
.pulse-sheet-mask {
  position: fixed;
  inset: 0;
  z-index: 1100;
  background: var(--mauth-overlay);
  backdrop-filter: blur(3px) saturate(120%);
  -webkit-backdrop-filter: blur(3px) saturate(120%);
  display: flex;
  align-items: flex-end;
  justify-content: center;
  animation: ps-mask-in 0.18s var(--ease-out) both;
}

.pulse-sheet {
  width: 100%;
  max-height: 86dvh;
  overflow-y: auto;
  padding: 8px 18px calc(20px + env(safe-area-inset-bottom, 0px));
  border-top: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-lg) var(--mauth-radius-lg) 0 0;
  background: var(--mauth-surface);
  box-shadow: var(--e3);
  animation: ps-slide-up 0.32s var(--ease-out) both;
}

/* 🔴 必须把**整个选择器**包进 `:global()`。
   写成 `:global(body[data-glass='1']) .pulse-sheet` 时，Vue scoped 编译会把 `:global()` 之外的
   后代部分 `.pulse-sheet` 丢掉，最终注入的是 `body[data-glass='1'] { … }` —— 整条规则落到 body 自己身上：
     ① body 拿到 `backdrop-filter` ⇒ 给所有 `position: fixed` 后代**创建包含块**，
        `.gl-tabbar` 与 `.gl-stage::before` 不再锚视口，改锚 body 盒子，跟着文档一起滚走
        （实测 tabbarTop = 772 - scrollY，滚到 900 时已是 -128，TabBar 满屏乱飘）；
     ② body 背景被覆盖成 `surface 84%` 的半透明白，页面底色不再是 `--mauth-bg`
        ⇒ 「页面蓝 / 卡片白」之外又多一层白罩，是颜色不统一的真实来源之一；
     ③ 整页 `backdrop-filter: blur(28px)` 每帧重算全屏模糊，是移动端滚动掉帧的主因。
   这个 style 模块只在工作台被 import，所以现象是「工作台 TabBar 乱飘、业务页正常」，
   极易误判成 glass.css 的问题。 */
:global(body[data-glass='1'] .pulse-sheet) {
  --ps-blur: 28px;
  --ps-sat: 180%;
  border-top-color: color-mix(in srgb, var(--mauth-plate-ink) 22%, transparent);
  background: color-mix(in srgb, var(--mauth-surface) 84%, transparent);
  -webkit-backdrop-filter: blur(var(--ps-blur)) saturate(var(--ps-sat));
  backdrop-filter: blur(var(--ps-blur)) saturate(var(--ps-sat));
}

.ps-handle-row {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  height: 30px;
}

.ps-grabber {
  position: absolute;
  left: 50%;
  transform: translateX(-50%);
  width: 38px;
  height: 4px;
  border-radius: 999px;
  background: var(--mauth-border);
}

.ps-close {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border: 0;
  border-radius: 50%;
  background: var(--mauth-hover);
  color: var(--mauth-text-soft);
  cursor: pointer;
}

.ps-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  margin: 6px 0 16px;
}

.ps-title {
  margin: 0;
  font-size: 16px;
  font-weight: 700;
  color: var(--mauth-text);
}

.ps-subtitle {
  margin: 3px 0 0;
  font-size: 11px;
  color: var(--mauth-text-faint);
}

.ps-seg {
  display: inline-flex;
  flex: none;
  gap: 2px;
  padding: 3px;
  border-radius: 999px;
  background: var(--mauth-hover);
}

.ps-seg button {
  border: 0;
  border-radius: 999px;
  padding: 4px 9px;
  background: transparent;
  color: var(--mauth-text-soft);
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
}

.ps-seg button.is-on {
  background: var(--mauth-primary);
  color: var(--mauth-on-primary, var(--mauth-surface));
}

.ps-kpi {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 16px;
}

.ps-kpi__value {
  display: flex;
  align-items: baseline;
  gap: 5px;
  margin: 0;
  font-size: 38px;
  font-weight: 800;
  line-height: 1;
  letter-spacing: -0.03em;
  color: var(--mauth-text);
}

.ps-kpi__value small {
  font-size: 12px;
  font-weight: 500;
  color: var(--mauth-text-faint);
}

.ps-kpi__trend {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 4px;
}

.ps-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 9px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 700;
}

.ps-badge i {
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: currentColor;
}

.ps-badge.is-new,
.ps-badge.is-up {
  color: var(--mauth-primary);
  background: var(--mauth-primary-soft);
}

.ps-badge.is-down {
  color: var(--mauth-danger);
  background: var(--mauth-danger-soft);
}

.ps-badge.is-flat {
  color: var(--mauth-text-soft);
  background: var(--mauth-hover);
}

.ps-kpi__compare {
  font-size: 11px;
  color: var(--mauth-text-faint);
}

.ps-chart {
  padding: 11px 12px 9px;
  border: 1px solid var(--mauth-border);
  border-radius: 14px;
  background: var(--mauth-surface-2);
  margin-bottom: 12px;
}

.ps-chart__readout {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 6px;
  font-size: 11px;
}

.ps-chart__date {
  color: var(--mauth-text-soft);
  font-weight: 600;
}

.ps-chart__val {
  color: var(--mauth-primary);
  font-weight: 700;
}

.ps-chart__canvas {
  height: 86px;
  cursor: crosshair;
  touch-action: pan-y;
  transition: opacity 0.18s var(--ease);
}

.ps-chart__canvas.is-loading {
  opacity: 0.5;
  pointer-events: none;
}

.ps-chart__canvas svg {
  display: block;
  width: 100%;
  height: 100%;
  overflow: visible;
}

.ps-grid {
  stroke: var(--mauth-border);
  stroke-width: 1;
  stroke-dasharray: 3 3;
}

.ps-base {
  stroke: var(--mauth-border-strong);
  stroke-width: 1;
}

.ps-area {
  fill: color-mix(in srgb, var(--mauth-primary) 14%, transparent);
}

.ps-line {
  fill: none;
  stroke: var(--mauth-primary);
  stroke-width: 2.4;
  stroke-linecap: round;
  stroke-linejoin: round;
  vector-effect: non-scaling-stroke;
}

.ps-cursor {
  stroke: var(--mauth-primary);
  stroke-width: 1;
  stroke-dasharray: 2 2;
  opacity: 0.55;
}

.ps-dot-halo {
  fill: var(--mauth-primary);
  opacity: 0.18;
}

.ps-dot {
  fill: var(--mauth-surface);
  stroke: var(--mauth-primary);
  stroke-width: 2;
}

.ps-chart__axis {
  display: flex;
  justify-content: space-between;
  margin-top: 5px;
  font-size: 10px;
  color: var(--mauth-text-faint);
  font-variant-numeric: tabular-nums;
}

.ps-triple {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  margin: 0 0 12px;
}

.ps-triple > div {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 9px 6px;
  border: 1px solid var(--mauth-border);
  border-radius: 12px;
  background: var(--mauth-surface-2);
  text-align: center;
}

.ps-triple dt {
  font-size: 10.5px;
  color: var(--mauth-text-faint);
}

.ps-triple dd {
  margin: 0;
  font-size: 15px;
  font-weight: 800;
  color: var(--mauth-text);
}

.ps-triple dd.ps-triple__scope {
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
}

.ps-archive {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin: 0 0 14px;
  padding: 8px 11px;
  border: 1px solid color-mix(in srgb, var(--mauth-warning) 30%, transparent);
  border-radius: 10px;
  background: color-mix(in srgb, var(--mauth-warning) 9%, transparent);
  color: var(--mauth-warning);
  font-size: 11px;
  line-height: 1.45;
}

.ps-archive svg {
  flex: none;
  margin-top: 1px;
}

.ps-cta {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 44px;
  border-radius: 999px;
  background: var(--mauth-primary);
  color: var(--mauth-on-primary, var(--mauth-surface));
  font-size: 13.5px;
  font-weight: 700;
  text-decoration: none;
}

.ps-cta:active {
  opacity: 0.9;
}

.tabular {
  font-variant-numeric: tabular-nums;
  font-feature-settings: 'tnum';
}

@keyframes ps-mask-in {
  from { opacity: 0; }
}

@keyframes ps-slide-up {
  from { transform: translateY(100%); }
}

@media (prefers-reduced-motion: reduce) {
  .pulse-sheet-mask,
  .pulse-sheet {
    animation: none;
  }
}
</style>

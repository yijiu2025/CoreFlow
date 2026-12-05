<script setup lang="ts">
/**
 * default · mobile · 工作台版式（苹果毛玻璃 / Liquid Glass）
 *
 * 🔴 独立类名空间 `.gd-*` 是刻意的：pocket 包的微信壳用 `.wx .wxbody .pulse` /
 *    `.wx[data-page='dashboard'] .dash__head` 这类选择器改写工作台外观。本版式若沿用
 *    `.dash` / `.pulse` / `.bento`，在 pocket 手机上会被那套规则整片覆盖，毛玻璃
 *    刚画出来就被打回灰白 cell。换成 `.gd-*` 后两套视觉各走各的，互不命中。
 *
 * 数据口径与标准版式一致：统计（问候语 / 趋势柱 / 刻度环端点）由容器算好放在
 * `ctx` 里，版式只画。唯一的例外是登录脉搏——它是主卡、自带 24h/7d/30d 时间档，
 * 与 `LoginPulseCard` 同源调用 `loginLogStats`，口径逐行对齐（补零序列不再排序、
 * 均值分母取整档桶数、上期为 0 只说"新增"、两期皆空才是持平）。
 *
 * 契约见 `theme/views/dashboard.ts`。
 *
 * @author yijiu2025
 * @since 2026-12-03
 */
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import { Activity, ArrowRight, ChevronRight, RefreshCw, ShieldCheck, Users } from 'lucide-vue-next';
import { loginLogStats } from '@/api/monitor';
import type { LogStats } from '@/api/types';
import AppIcon from '@/components/ui/AppIcon.vue';
import Odometer from '@/components/ui/Odometer.vue';
import type { DashboardViewContext } from '@/theme/views/dashboard';
import LoginPulseSheet from './LoginPulseSheet.vue';

const { t } = useI18n();
const router = useRouter();
const props = defineProps<{ ctx: DashboardViewContext }>();

/** 卡片导航：在线用户带筛选进用户列表；今日操作进操作日志 */
function openOnlineUsers(): void {
  void router.push({ path: '/system/user', query: { online: '1' } });
}
function openTodayOps(): void {
  void router.push('/monitor/oper-log');
}

const {
  data,
  loading,
  errorMessage,
  userName,
  greeting,
  today,
  statusLine,
  trendBars,
  trendPeakIndex,
  onlineCount,
  trendMax,
  trendHover,
  resources,
  shortcuts,
  load,
  ago,
  initial
} = props.ctx;

/* ── 登录脉搏（口径与 LoginPulseCard 一致） ────────────────────────── */

type PulseRange = '24h' | '7d' | '30d';

const RANGES: Array<{ value: PulseRange; label: string; short: string; text: string }> = [
  { value: '24h', label: t('24 小时'), short: t('24h'), text: t('近 24 小时') },
  { value: '7d', label: t('7 天'), short: t('7d'), text: t('近 7 天') },
  { value: '30d', label: t('30 天'), short: t('30d'), text: t('近 30 天') }
];

const range = ref<PulseRange>('24h');
/** 读数跟着**数据**走，不跟着点击走：换档后旧读数保留，直到新响应回来 */
const statsRange = ref<PulseRange>('24h');
const stats = ref<LogStats | null>(null);
const pulseLoading = ref(false);
const pulseError = ref('');
/** 请求序号：快速切档时旧响应不得覆盖新响应 */
let requestId = 0;

const rangeText = computed(() => RANGES.find(item => item.value === statsRange.value)?.text || '');
const values = computed(() => stats.value?.series.map(item => Number(item.total || 0)) ?? []);
const total = computed(() => Number(stats.value?.total ?? 0));
const peak = computed(() => (values.value.length ? Math.max(...values.value) : 0));
/** 均值分母是整档桶数（序列已补零），不是"有数据的桶数" */
const mean = computed(() => {
  const list = values.value;
  if (!list.length) return 0;
  const raw = list.reduce((acc, v) => acc + v, 0) / list.length;
  return raw < 1 ? Math.round(raw * 100) / 100 : Math.round(raw * 10) / 10;
});
const prevTotal = computed(() => Number(stats.value?.prevTotal ?? 0));
/** 上期为 0 且本期有量才叫"新增"；两期皆空是持平，不是新增 */
const fresh = computed(() => prevTotal.value === 0 && total.value > 0);
const delta = computed(() => {
  if (fresh.value) return null;
  if (prevTotal.value === 0) return 0;
  return Math.round(((total.value - prevTotal.value) / prevTotal.value) * 1000) / 10;
});
const isEmpty = computed(() => !pulseLoading.value && !!stats.value && total.value === 0);
const archiveNote = computed(() => {
  const archived = Number(stats.value?.archivedTotal ?? 0);
  return archived ? `其中 ${archived} 次来自已清理日志的归档统计（明细已不可查看）` : '';
});

/** 环比文案（卡片徽标用）：新增/涨/跌/持平四态，整数不带小数点 */
const deltaText = computed(() => {
  const v = delta.value;
  if (v === null) return t('新增');
  const abs = Math.abs(v);
  const sign = v > 0 ? '+' : v < 0 ? '−' : '±';
  return `${sign}${Number.isInteger(abs) ? abs : abs.toFixed(1)}%`;
});
/** 副提示文案：上期有量才报"较上期±x%"，上期为空说"较上一周期" */
const compareText = computed(() => {
  if (prevTotal.value === 0) return t('较上一周期');
  return `${t('较上一周期')} ${deltaText.value}`;
});

/** 详情抽屉开关 */
const sheetOpen = ref(false);
function openSheet(): void {
  sheetOpen.value = true;
}

/**
 * 迷你趋势条（手机端专用）
 *
 * 手机版把 150px 的大图表压成 34px 的 sparkline：一张卡里塞下「读数 + 趋势 +
 * 动作」，主卡高度从 ~330px 降到 ~180px，工作台首屏能多露出一张卡。
 * viewBox 固定 200×34 + preserveAspectRatio=none 让它随卡片宽度拉伸；
 * `vector-effect: non-scaling-stroke` 保证拉伸后线宽仍是 2px。
 */
/** 平滑迷你折线：118×46 匹配卡片槽位比例，保证峰值圆点 1:1 不变形 */
const SPARK_W = 118;
const SPARK_H = 46;
const SPARK_PAD = 4;
const sparkCoords = computed(() => {
  const list = values.value;
  if (!list.length) return [];
  const top = Math.max(1, ...list);
  const n = list.length;
  const usableW = SPARK_W - SPARK_PAD * 2;
  const usableH = SPARK_H - SPARK_PAD * 2;
  return list.map((v, i) => ({
    x: n <= 1 ? SPARK_W / 2 : SPARK_PAD + (i / (n - 1)) * usableW,
    y: SPARK_PAD + usableH - (v / top) * usableH,
    v
  }));
});
const sparkLinePath = computed(() => {
  const list = sparkCoords.value;
  if (!list.length) return '';
  if (list.length === 1) return `M ${list[0].x.toFixed(1)} ${list[0].y.toFixed(1)}`;
  const bottom = SPARK_H - SPARK_PAD;
  const k = 0.2;
  let d = `M ${list[0].x.toFixed(1)} ${list[0].y.toFixed(1)}`;
  for (let i = 0; i < list.length - 1; i++) {
    const p0 = list[i === 0 ? i : i - 1];
    const p1 = list[i];
    const p2 = list[i + 1];
    const p3 = list[i + 2 < list.length ? i + 2 : i + 1];
    const c1x = p1.x + (p2.x - p0.x) * k;
    const c1y = Math.min(bottom, Math.max(SPARK_PAD, p1.y + (p2.y - p0.y) * k));
    const c2x = p2.x - (p3.x - p1.x) * k;
    const c2y = Math.min(bottom, Math.max(SPARK_PAD, p2.y - (p3.y - p1.y) * k));
    d += ` C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
});
/** 折线下的渐变填充区 */
const sparkAreaPath = computed(() => {
  const list = sparkCoords.value;
  const d = sparkLinePath.value;
  if (!d || list.length < 2) return '';
  return `${d} L ${list[list.length - 1].x.toFixed(1)} ${SPARK_H} L ${list[0].x.toFixed(1)} ${SPARK_H} Z`;
});
/** 峰值点位（用于展示光晕圆点） */
const sparkPeak = computed(() => {
  const list = sparkCoords.value;
  if (!list.length) return null;
  let best = list[0];
  for (const pt of list) {
    if (pt.v >= best.v) best = pt;
  }
  return best;
});

async function loadPulse(): Promise<void> {
  const ticket = ++requestId;
  const wanted = range.value;
  pulseLoading.value = true;
  pulseError.value = '';
  try {
    const result = await loginLogStats(wanted);
    if (ticket !== requestId) return;
    stats.value = result;
    statsRange.value = wanted;
  } catch (err) {
    if (ticket !== requestId) return;
    pulseError.value = err instanceof Error ? err.message : t('登录脉搏加载失败');
  } finally {
    if (ticket === requestId) pulseLoading.value = false;
  }
}

async function switchRange(value: PulseRange): Promise<void> {
  if (value === range.value) return;
  range.value = value;
  await loadPulse();
}

loadPulse();
</script>

<template>
  <div class="gd ag-stage">
    <!-- ── 页头：问候 + 玻璃状态条 ────────────────────────────────── -->
    <header class="gd-head">
      <div class="gd-head__copy">
        <p class="gd-head__date">{{ today }}</p>
        <h2 class="gd-head__greet">{{ greeting }}，{{ userName }}</h2>
      </div>
      <button class="gd-head__refresh" type="button" :disabled="loading" @click="load">
        <RefreshCw :size="15" :class="{ 'is-spin': loading }" />
        {{ loading ? t('刷新中…') : t('刷新') }}
      </button>
    </header>

    <p class="ag-note gd-status">
      <ShieldCheck :size="15" class="gd-status__ico" />
      <span>{{ statusLine || t('正在读取系统状态…') }}</span>
    </p>

    <p v-if="errorMessage" class="gd-err" role="alert">{{ errorMessage }}</p>

    <div v-if="loading && !data" class="gd-skel">
      <div v-for="n in 4" :key="n" class="gd-skel__row"></div>
    </div>

    <div v-else-if="data" class="gd-grid">
      <!-- ── 主卡：登录脉搏（紧凑卡，整卡可点拉起详情抽屉）───────── -->
      <section
        class="ag-card gd-hero"
        role="button"
        tabindex="0"
        :aria-label="t('登录脉搏详情')"
        @click="openSheet"
        @keydown.enter="openSheet"
        @keydown.space.prevent="openSheet"
      >
        <header class="gd-hero__head">
          <h3 id="gd-pulse-title" class="gd-title">
            <span class="gd-hero__live" aria-hidden="true"></span>
            {{ t('登录脉搏') }}
            <ChevronRight :size="15" class="gd-hero__chev" />
          </h3>
          <!-- 分段器阻止冒泡：切档只更新卡内读数，不展开抽屉 -->
          <div
            class="ag-seg gd-seg gd-hero__seg"
            role="radiogroup"
            :aria-label="t('统计时间范围')"
            @click.stop
          >
            <button
              v-for="item in RANGES"
              :key="item.value"
              type="button"
              role="radio"
              :aria-checked="range === item.value"
              :class="{ 'is-on': range === item.value }"
              @click="switchRange(item.value)"
            >
              {{ item.short }}
            </button>
          </div>
        </header>

        <!-- 下半行：左读数 + 右迷你折线；等宽数字消除滚动裁切 -->
        <div class="gd-hero__body">
          <div class="gd-hero__metric">
            <p class="gd-hero__figure">
              <span class="gd-hero__num tabular">{{ stats ? total : '—' }}</span>
              <small class="gd-hero__unit">{{ t('次') }}</small>
              <span
                v-if="stats"
                class="gd-hero__badge"
                :class="fresh ? 'is-new' : (delta ?? 0) > 0 ? 'is-up' : (delta ?? 0) < 0 ? 'is-down' : 'is-flat'"
              >
                <i aria-hidden="true"></i>{{ fresh ? t('新增') : deltaText }}
              </span>
            </p>
            <p class="gd-hero__hint">
              {{ compareText }}<span aria-hidden="true"> · </span><span class="gd-hero__tap">{{ t('点击展开详情') }}</span>
            </p>
          </div>
          <div class="gd-hero__spark">
            <svg
              v-if="sparkLinePath && !isEmpty"
              class="gd-spark"
              :viewBox="`0 0 ${SPARK_W} ${SPARK_H}`"
              preserveAspectRatio="none"
              role="img"
              :aria-label="`${t('登录脉搏')} ${rangeText}`"
            >
              <defs>
                <linearGradient id="gd-spark-grad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stop-color="var(--mauth-primary)" stop-opacity="0.28" />
                  <stop offset="100%" stop-color="var(--mauth-primary)" stop-opacity="0.01" />
                </linearGradient>
              </defs>
              <path v-if="sparkAreaPath" fill="url(#gd-spark-grad)" :d="sparkAreaPath" />
              <path class="gd-spark__line" :d="sparkLinePath" />
              <template v-if="sparkPeak">
                <circle :cx="sparkPeak.x" :cy="sparkPeak.y" r="5" class="gd-spark__halo" />
                <circle :cx="sparkPeak.x" :cy="sparkPeak.y" r="2.4" class="gd-spark__dot" />
              </template>
            </svg>
            <span v-else-if="isEmpty" class="gd-hero__spark-empty">{{ t('暂无记录') }}</span>
          </div>
        </div>
        <p v-if="pulseError" class="gd-err" role="alert">{{ pulseError }}</p>
      </section>

      <!-- ── 双指标：在线用户 / 今日操作 ──────────────────────────── -->
      <div class="gd-pair">
        <section class="ag-card gd-metric gd-metric--link" role="button" tabindex="0" @click="openOnlineUsers" @keydown.enter="openOnlineUsers">
          <div class="gd-metric__top">
            <span>{{ t('在线用户') }} <ChevronRight :size="12" class="gd-metric__go" /></span>
            <span class="gd-metric__ico"><Users :size="15" /></span>
          </div>
          <p class="gd-metric__val ag-figure">
            <Odometer :value="onlineCount" /><small>{{ t('人') }}</small>
          </p>
          <div class="gd-metric__foot">
            <span>{{ data.onlineUsers === null ? t('近 24 小时登录') : t('当前有会话') }}</span>
            <span v-if="data.logDataLocked || data.onlineUsers === null" class="mono">
              {{ t('共') }}{{ data.users }}{{ t('个账号') }}
            </span>
            <span v-else class="mono">{{ t('近 24h 活跃') }}{{ data.activeUsers }}</span>
          </div>
        </section>

        <section class="ag-card gd-metric gd-metric--link" role="button" tabindex="0" @click="openTodayOps" @keydown.enter="openTodayOps">
          <div class="gd-metric__top">
            <span>{{ t('今日操作') }} <ChevronRight :size="12" class="gd-metric__go" /></span>
            <span class="gd-metric__ico"><Activity :size="15" /></span>
          </div>
          <p v-if="data.logDataLocked" class="gd-metric__val ag-figure">
            —<small>{{ t('无权限') }}</small>
          </p>
          <p v-else class="gd-metric__val ag-figure">
            <Odometer :value="data.todayOps" /><small>{{ t('次') }}</small>
          </p>
          <div class="gd-metric__foot">
            <span>{{ data.logDataLocked ? t('需要日志权限') : t('成功率') }}</span>
            <span class="mono" :class="data.logDataLocked ? '' : 'is-ok'">
              {{ data.logDataLocked ? '—' : `${data.successRate}%` }}
            </span>
          </div>
        </section>
      </div>

      <!-- ── 近 7 天操作量 ────────────────────────────────────────── -->
      <section class="ag-card gd-panel">
        <header class="gd-panel__head">
          <h3 class="gd-title">{{ t('近 7 天操作量') }}</h3>
          <span class="gd-panel__meta mono">{{ t('峰值') }}{{ trendMax }}</span>
        </header>
        <div v-if="trendBars.length" class="gd-bars" @pointerleave="trendHover = null">
          <div class="gd-bars__plot" role="img" :aria-label="`${t('近 7 天操作量')} ${trendMax}`">
            <div
              v-for="(bar, i) in trendBars"
              :key="bar.bucket"
              :class="['gd-bars__slot', { 'is-hover': trendHover === i }]"
              @pointerenter="trendHover = i"
              @click="trendHover = trendHover === i ? null : i"
            >
              <span
                v-if="trendHover === i || (trendHover === null && i === trendPeakIndex && bar.total > 0)"
                class="gd-bars__readout mono"
              >
                {{ bar.total }}
              </span>
              <div :class="['gd-bars__col', { 'is-today': bar.isToday }]" :style="{ height: bar.height }">
                <span v-if="bar.failed > 0" class="gd-bars__failed" :style="{ height: `${bar.failedShare}%` }"></span>
              </div>
            </div>
          </div>
          <div class="gd-bars__labels">
            <span
              v-for="(bar, i) in trendBars"
              :key="`l${bar.bucket}`"
              :class="{ 'is-today': bar.isToday || i === trendBars.length - 1 }"
            >
              {{ bar.isToday || i === trendBars.length - 1 ? t('今天') : bar.label.replace('-', '/') }}
            </span>
          </div>
        </div>
        <div v-else class="gd-empty">
          {{ data?.logDataLocked ? t('需要「日志查看」权限才能看到操作趋势') : t('近 7 天没有操作记录') }}
        </div>
      </section>

      <!-- ── 系统资源 ─────────────────────────────────────────────── -->
      <section class="ag-card gd-panel">
        <header class="gd-panel__head">
          <h3 class="gd-title">{{ t('系统资源') }}</h3>
          <span class="gd-panel__meta">{{ t('当前台账') }}</span>
        </header>
        <dl class="gd-res">
          <div v-for="item in resources" :key="item.label">
            <dt>{{ item.label }}</dt>
            <dd class="mono">{{ item.value }}</dd>
          </div>
        </dl>
      </section>

      <!-- ── 最近登录 ─────────────────────────────────────────────── -->
      <section class="ag-card gd-panel">
        <header class="gd-panel__head">
          <h3 class="gd-title">{{ t('最近登录') }}</h3>
          <router-link to="/monitor/login-log" class="gd-panel__link">
            {{ t('全部') }}<ArrowRight :size="12" />
          </router-link>
        </header>
        <ul v-if="data.recentLogins.length" class="gd-recent">
          <li v-for="item in data.recentLogins" :key="item.id" class="gd-recent__item">
            <span class="gd-recent__avatar" aria-hidden="true">{{ initial(item.username) }}</span>
            <span class="gd-recent__body">
              <span class="gd-recent__user">{{ item.username || t('未知账号') }}</span>
              <span class="gd-recent__meta mono">{{ item.ip }}{{ item.location ? ` · ${item.location}` : '' }}</span>
            </span>
            <span class="gd-recent__time mono" :title="new Date(item.created_at).toLocaleString('zh-CN')">
              {{ ago(item.created_at) }}
            </span>
          </li>
        </ul>
        <div v-else class="gd-empty">
          {{ data?.logDataLocked ? t('需要「日志查看」权限才能看到登录明细') : t('暂无登录记录') }}
        </div>
      </section>

      <!-- ── 常用入口：玻璃瓦片 ───────────────────────────────────── -->
      <section class="ag-card gd-panel">
        <header class="gd-panel__head">
          <h3 class="gd-title">{{ t('常用入口') }}</h3>
          <span class="gd-panel__meta">{{ t('按权限可见的页面') }}</span>
        </header>
        <div v-if="shortcuts.length > 0" class="gd-quick">
          <router-link v-for="item in shortcuts" :key="item.path" :to="item.path" class="gd-tile">
            <span class="gd-tile__ico"><AppIcon :name="item.icon" :size="19" /></span>
            <span class="gd-tile__body">
              <span class="gd-tile__label">{{ item.label }}</span>
              <span class="gd-tile__sub">{{ item.sub }}</span>
            </span>
            <ArrowRight :size="14" class="gd-tile__go" />
          </router-link>
        </div>
        <div v-else class="gd-empty">{{ t('当前账号没有可进入的管理页面，请联系管理员授权') }}</div>
      </section>
    </div>

    <!-- 详情抽屉：Teleport 到 body，不受本页 overflow 裁切 -->
    <LoginPulseSheet
      :open="sheetOpen"
      :range="range"
      :stats="stats"
      :total="total"
      :delta="delta"
      :fresh="fresh"
      :peak="peak"
      :mean="mean"
      :range-text="rangeText"
      :archive-note="archiveNote"
      :compare-text="compareText"
      :loading="pulseLoading"
      @close="sheetOpen = false"
      @switch-range="switchRange"
    />
  </div>
</template>

<style scoped>
/* 双指标卡片：可点击进详情 */
.gd-metric--link {
  cursor: pointer;
  transition: transform 0.15s var(--ease);
}

.gd-metric--link:active {
  transform: scale(0.985);
}

.gd-metric__go {
  display: inline-block;
  vertical-align: -2px;
  margin-left: 2px;
  color: var(--mauth-primary);
}
/* 本文件所有规则都落在 `.gd-*` 上；`.ag-*` 由 apple-glass.css 全局提供。
   🔴 不要写 #hex / rgb() / hsl()：样式守卫对颜色字面量判新增违规，一律
      `var(--mauth-*)` 或 `color-mix(in srgb, var(--mauth-*) …, transparent)`。 */

.gd {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 4px 0 8px;
  color: var(--mauth-text);
}

/*
 * 🔴 取消嵌套舞台的「整页至少一屏」。
 *
 * 本模板根是 `<div class="gd ag-stage">`，嵌在玻璃外壳 `.gl-stage` 里。
 * `glass.css` 把 `min-height: 100dvh` 同时挂给了 `.gl-stage` **和** `.gl-stage .ag-stage`
 * —— 两层 100dvh 叠加：外层已经撑满一屏，内层再要一屏，于是 `.gl-body` 的
 * `padding: 18px … 104px`（122px）会被顶出额外的空白滚动；内容一少（空态 / 报错态）
 * 就直接露出导航栏下方那一整条空白带。
 *
 * 「整页至少一屏」只该由**外层** `.gl-stage` 一层负责，这里显式清零。
 * 选择器写成 `.gd.ag-stage`（两个类）是为了压过 `glass.css` 的
 * `.gl-stage .ag-stage`（同为 0,2,0）—— 加上 scoped 属性后是 0,3,0，稳赢。
 * 只写在 `.gd` 上会被 glass.css 覆盖掉，所以这条不能省。
 */
.gd.ag-stage {
  min-height: 0;
}

/* ── 页头 ───────────────────────────────────────────────────────── */
.gd-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px;
}

.gd-head__date {
  margin: 0 0 6px;
  font-size: 12px;
  letter-spacing: 0.02em;
  color: var(--mauth-text-faint);
}

.gd-head__greet {
  margin: 0;
  font-size: clamp(21px, 5.6vw, 27px);
  font-weight: 700;
  letter-spacing: -0.03em;
  line-height: 1.2;
}

.gd-head__refresh {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 5px;
  height: 32px;
  padding: 0 12px;
  border: 1px solid color-mix(in srgb, var(--mauth-surface) 72%, transparent);
  border-radius: 999px;
  background: color-mix(in srgb, var(--mauth-surface) 56%, transparent);
  -webkit-backdrop-filter: blur(14px) saturate(175%);
  backdrop-filter: blur(14px) saturate(175%);
  color: var(--mauth-text-soft);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  box-shadow: inset 0 1px 0 color-mix(in srgb, var(--mauth-surface) 88%, transparent);
}

.gd-head__refresh:disabled {
  cursor: wait;
  opacity: 0.6;
}

.gd-status {
  min-height: 40px;
  color: var(--mauth-text-mid);
}

.gd-status__ico {
  flex: none;
  color: var(--mauth-success);
}

.gd-err {
  margin: 0;
  padding: 9px 13px;
  border-radius: var(--ag-radius-sm);
  background: color-mix(in srgb, var(--mauth-danger) 12%, transparent);
  color: var(--mauth-danger);
  font-size: 12px;
}

/* ── 骨架屏 ─────────────────────────────────────────────────────── */
.gd-skel {
  display: grid;
  gap: 12px;
}

.gd-skel__row {
  height: 108px;
  border-radius: var(--ag-radius);
  background: color-mix(in srgb, var(--mauth-surface) 52%, transparent);
  animation: gd-pulse 1.4s ease-in-out infinite alternate;
}

.gd-skel__row:nth-child(2) {
  animation-delay: 0.15s;
}
.gd-skel__row:nth-child(3) {
  animation-delay: 0.3s;
}
.gd-skel__row:nth-child(4) {
  animation-delay: 0.45s;
}

@keyframes gd-pulse {
  to {
    opacity: 0.55;
  }
}

/* ── 网格 ───────────────────────────────────────────────────────── */
.gd-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
}

/* 所有 .ag-card 在本页统一内间距与最小宽度（材质由全局层负责） */
.gd-hero,
.gd-metric,
.gd-panel {
  min-width: 0;
  padding: 18px;
}

/* ── 主卡：登录脉搏（134px 紧凑卡，整卡可点拉起详情抽屉） ─────────── */
.gd-hero {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 12px;
  min-height: 134px;
  padding: 14px 15px;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  transition:
    transform 0.18s var(--ease),
    border-color 0.2s var(--ease),
    box-shadow 0.2s var(--ease);
}

.gd-hero:active {
  transform: scale(0.985);
}

.gd-hero__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.gd-title {
  margin: 0;
  font-size: 14.5px;
  font-weight: 700;
  letter-spacing: -0.015em;
}

.gd-hero__live {
  display: inline-block;
  width: 7px;
  height: 7px;
  margin-right: 2px;
  border-radius: 999px;
  background: var(--mauth-primary);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--mauth-primary) 16%, transparent);
  vertical-align: 1px;
}

.gd-hero__chev {
  margin-left: 2px;
  color: var(--mauth-text-faint);
  vertical-align: -2px;
  transition:
    transform 0.2s var(--ease),
    color 0.2s var(--ease);
}

.gd-hero:active .gd-hero__chev {
  transform: translateX(2px);
  color: var(--mauth-primary);
}

.gd-seg {
  flex-wrap: nowrap;
}

/* 胶囊开关缩到卡片高度，玻璃材质仍由 .ag-seg 提供 */
.gd-hero__seg {
  gap: 1px;
  padding: 2px;
}

.gd-hero__seg button {
  min-width: 30px;
  height: 22px;
  padding: 0 6px;
  font-size: 10.5px;
}

.gd-hero__body {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 10px;
}

.gd-hero__metric {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.gd-hero__figure {
  display: flex;
  align-items: baseline;
  gap: 4px;
  margin: 0;
}

.gd-hero__num {
  font-size: 32px;
  font-weight: 800;
  line-height: 1;
  letter-spacing: -0.03em;
  color: var(--mauth-text);
  font-variant-numeric: tabular-nums;
}

.gd-hero__unit {
  font-size: 12px;
  font-weight: 500;
  color: var(--mauth-text-faint);
}

.gd-hero__badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-left: 4px;
  padding: 2px 7px;
  border-radius: 6px;
  font-size: 10.5px;
  font-weight: 700;
  line-height: 1.2;
  white-space: nowrap;
}

.gd-hero__badge i {
  width: 4px;
  height: 4px;
  border-radius: 999px;
  background: currentColor;
}

.gd-hero__badge.is-new {
  background: var(--mauth-primary-soft);
  color: var(--mauth-primary);
}

.gd-hero__badge.is-up {
  background: var(--mauth-success-soft);
  color: var(--mauth-success);
}

.gd-hero__badge.is-down {
  background: var(--mauth-danger-soft);
  color: var(--mauth-danger);
}

.gd-hero__badge.is-flat {
  background: var(--mauth-hover);
  color: var(--mauth-text-soft);
}

.gd-hero__hint {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  overflow: hidden;
  margin: 7px 0 0;
  color: var(--mauth-text-faint);
  font-size: 11px;
  white-space: nowrap;
}

.gd-hero__hint > span:first-child {
  overflow: hidden;
  text-overflow: ellipsis;
}

.gd-hero__tap {
  color: var(--mauth-primary);
  font-weight: 600;
}

.gd-hero__spark {
  flex: none;
  width: 118px;
  height: 46px;
}

.gd-spark {
  display: block;
  width: 100%;
  height: 100%;
  overflow: visible;
}

.gd-spark__line {
  fill: none;
  stroke: var(--mauth-primary);
  stroke-width: 2.1;
  stroke-linecap: round;
  stroke-linejoin: round;
  vector-effect: non-scaling-stroke;
}

.gd-spark__halo {
  fill: var(--mauth-primary);
  opacity: 0.2;
}

.gd-spark__dot {
  fill: var(--mauth-surface);
  stroke: var(--mauth-primary);
  stroke-width: 1.8;
}

.gd-hero__spark-empty {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  width: 100%;
  height: 100%;
  color: var(--mauth-text-faint);
  font-size: 11px;
}

.gd-empty {
  padding: 14px 0;
  color: var(--mauth-text-faint);
  font-size: 12.5px;
  text-align: center;
}

.is-spin {
  animation: gd-spin 0.9s linear infinite;
}

@keyframes gd-spin {
  to {
    transform: rotate(360deg);
  }
}

.tabular {
  font-variant-numeric: tabular-nums;
  font-feature-settings: 'tnum';
}

/* ── 双指标卡 ───────────────────────────────────────────────────── */
.gd-pair {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}

.gd-metric {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.gd-metric__top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--mauth-text-mid);
}

.gd-metric__ico {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: var(--ag-radius-sm);
  background: color-mix(in srgb, var(--mauth-primary) 9%, transparent);
  color: var(--mauth-primary);
}

.gd-metric__val {
  font-size: 34px;
}

.gd-metric__foot {
  display: flex;
  flex-direction: column;
  gap: 3px;
  font-size: 11px;
  color: var(--mauth-text-faint);
}

.gd-metric__foot .is-ok {
  font-weight: 650;
  color: var(--mauth-dash-rate, var(--mauth-primary));
}

/* ── 玻璃面板 ───────────────────────────────────────────────────── */
.gd-panel {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.gd-panel__head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}

.gd-panel__meta {
  font-size: 11px;
  color: var(--mauth-text-faint);
  white-space: nowrap;
}

.gd-panel__link {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  font-size: 11.5px;
  color: var(--mauth-text-soft);
  text-decoration: none;
}

/* ── 近 7 天柱状图 ──────────────────────────────────────────────── */
.gd-bars {
  display: flex;
  flex-direction: column;
  gap: 8px;
  height: 132px;
}

.gd-bars__plot {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: minmax(0, 1fr);
  gap: 8px;
  align-items: end;
  padding-top: 20px;
  background: linear-gradient(var(--mauth-border) 1px, transparent 1px) 0 100% / 100% 25% repeat-y;
}

.gd-bars__slot {
  position: relative;
  height: 100%;
  display: flex;
  align-items: flex-end;
  justify-content: center;
}

.gd-bars__col {
  position: relative;
  width: min(100%, 34px);
  border-radius: 9px 9px 4px 4px;
  overflow: hidden;
  transform-origin: 50% 100%;
  background: linear-gradient(
    180deg,
    color-mix(in srgb, var(--mauth-text) 20%, transparent),
    color-mix(in srgb, var(--mauth-text) 12%, transparent)
  );
  animation: gd-grow 0.7s var(--ease-out) both;
}

.gd-bars__slot.is-hover .gd-bars__col {
  background: linear-gradient(
    180deg,
    color-mix(in srgb, var(--mauth-text) 34%, transparent),
    color-mix(in srgb, var(--mauth-text) 22%, transparent)
  );
}

.gd-bars__col.is-today {
  background:
    repeating-linear-gradient(
      135deg,
      color-mix(in srgb, var(--mauth-dash-today, var(--mauth-primary)) 18%, transparent) 0 1.5px,
      transparent 1.5px 6px
    ),
    linear-gradient(
      180deg,
      var(--mauth-dash-today, var(--mauth-primary)),
      color-mix(in srgb, var(--mauth-dash-today, var(--mauth-primary)) 72%, var(--mauth-surface))
    );
  box-shadow: 0 6px 18px color-mix(in srgb, var(--mauth-dash-today, var(--mauth-primary)) 12%, transparent);
}

.gd-bars__failed {
  position: absolute;
  inset: 0 0 auto 0;
  background: var(--mauth-danger);
  opacity: 0.78;
}

.gd-bars__readout {
  position: absolute;
  top: 0;
  left: 50%;
  translate: -50% 0;
  font-size: 10.5px;
  font-weight: 650;
  color: var(--mauth-text);
}

.gd-bars__labels {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: minmax(0, 1fr);
  gap: 8px;
}

.gd-bars__labels span {
  text-align: center;
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--mauth-text-faint);
}

.gd-bars__labels span.is-today {
  color: var(--mauth-dash-today, var(--mauth-primary));
  font-weight: 700;
}

@keyframes gd-grow {
  from {
    transform: scaleY(0);
  }
}

/* ── 系统资源 ───────────────────────────────────────────────────── */
.gd-res {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px 12px;
  margin: 2px 0 0;
}

.gd-res dt {
  font-size: 11px;
  color: var(--mauth-text-faint);
}

.gd-res dd {
  margin: 5px 0 0;
  font-size: 21px;
  font-weight: 660;
  letter-spacing: -0.02em;
}

/* ── 最近登录 ───────────────────────────────────────────────────── */
.gd-recent {
  list-style: none;
  margin: -4px 0 0;
  padding: 0;
}

.gd-recent__item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 0;
}

.gd-recent__item + .gd-recent__item {
  border-top: 1px solid color-mix(in srgb, var(--mauth-border) 80%, transparent);
}

.gd-recent__avatar {
  display: grid;
  place-items: center;
  flex: none;
  width: 30px;
  height: 30px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--mauth-primary) 11%, transparent);
  color: var(--mauth-primary);
  font-size: 12px;
  font-weight: 620;
}

.gd-recent__body {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
  flex: 1;
}

.gd-recent__user {
  font-size: 12.5px;
  font-weight: 550;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.gd-recent__meta {
  font-size: 11px;
  color: var(--mauth-text-faint);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.gd-recent__time {
  flex: none;
  font-size: 10.5px;
  color: var(--mauth-text-faint);
}

/* ── 常用入口：玻璃瓦片 ─────────────────────────────────────────── */
.gd-quick {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 9px;
}

.gd-tile {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
  padding: 11px;
  border: 1px solid color-mix(in srgb, var(--mauth-surface) 70%, transparent);
  border-radius: var(--ag-radius-sm);
  background: color-mix(in srgb, var(--mauth-surface) 46%, transparent);
  color: inherit;
  text-decoration: none;
  transition:
    background 0.18s var(--ease),
    transform 0.18s var(--ease);
}

:global(.dark) .gd-tile {
  border-color: color-mix(in srgb, var(--mauth-plate-ink) 11%, transparent);
  background: color-mix(in srgb, var(--mauth-plate-ink) 5%, transparent);
}

:global(.dark) .gd-tile:active {
  background: color-mix(in srgb, var(--mauth-plate-ink) 11%, transparent);
}

.gd-tile:active {
  background: color-mix(in srgb, var(--mauth-surface) 74%, transparent);
  transform: scale(0.98);
}

.gd-tile__ico {
  display: grid;
  place-items: center;
  flex: none;
  width: 34px;
  height: 34px;
  border-radius: 11px;
  background: color-mix(in srgb, var(--mauth-primary) 11%, transparent);
  color: var(--mauth-primary);
}

.gd-tile__body {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
  flex: 1;
}

.gd-tile__label {
  font-size: 12.5px;
  font-weight: 640;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.gd-tile__sub {
  font-size: 10.5px;
  color: var(--mauth-text-faint);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.gd-tile__go {
  flex: none;
  color: var(--mauth-text-faint);
}

/* ── 降低动效偏好 ───────────────────────────────────────────────── */
@media (prefers-reduced-motion: reduce) {
  .gd-skel__row,
  .gd-bars__col,
  .is-spin {
    animation: none;
  }

  .gd-tile,
  .gd-hero,
  .gd-hero__chev {
    transition: none;
  }
}
</style>

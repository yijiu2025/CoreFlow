<script setup lang="ts">
import { useI18n } from 'vue-i18n';
const { t: t } = useI18n();

/**
 * 珍珠玻璃 · 防火墙监控版式
 *
 * 版式只负责"长什么样"：汇总、挑战与封禁名单都来自容器（`views/monitor/Firewall.vue`），
 * 契约见 `theme/views/firewall.ts`。这里一行请求都没有。
 *
 * 观察性：监控首页同一次 summary 接口里带着 `topRegions / topPaths / topIps` 三份分布，
 * 这里把它们与拦截率、挑战链路一并展示；封禁不用大表占满首页，改为
 * 「最近封禁」紧凑列表 + 跳转到安全策略黑名单区的入口。
 *
 * 版式细节：
 * - 观察区固定两列、同行等高：挑战链路与地域榜一行，路径榜与 IP 榜一行，不再高矮参差。
 * - 「最近封禁」空状态用自定义紧凑样式，不再复用全局 `.empty`（它自带 40px 上下 padding，
 *   会把整块面板撑出一大片空白）；"查看全部与解封"收进标题栏，省掉一整行 footer。
 *
 * @author yijiu2025
 * @since 2026-11-15
 */
import { computed } from 'vue';
import { RefreshCw, ShieldCheck } from 'lucide-vue-next';
import type { FirewallRankRow, FirewallViewContext } from '@/theme/views/firewall';

const props = defineProps<{ ctx: FirewallViewContext }>();

/*
 * 把 ctx 平铺回模板原来的名字 —— 解构出来的是同一个 Ref（不是快照），响应性不变。
 */
const {
  summary,
  blocks,
  total,
  challenge,
  loading,
  errorMessage,
  num,
  blockRate,
  challengeRate,
  load,
  goBlacklist
} = props.ctx;

/** TOP 榜只取前 6：再多就成数据墙，反而看不出谁在打我们 */
const TOP_N = 6;
const topRegions = computed(() => (summary.value?.topRegions || []).slice(0, TOP_N));
const topPaths = computed(() => (summary.value?.topPaths || []).slice(0, TOP_N));
const topIps = computed(() => (summary.value?.topIps || []).slice(0, TOP_N));

/** 条形按各榜自己的最大值归一，避免 IP 榜量级大把地域榜压成一条缝 */
function maxOf(rows: FirewallRankRow[]): number {
  return Math.max(1, ...rows.map(row => Number(row.count) || 0));
}
const regionMax = computed(() => maxOf(topRegions.value));
const pathMax = computed(() => maxOf(topPaths.value));
const ipMax = computed(() => maxOf(topIps.value));

/** 只给宽度：颜色交给 CSS 渐变，避免内联样式把渐变盖掉 */
function barStyle(count: number, max: number): Record<string, string> {
  return {
    width: `${Math.max(3, Math.round(((Number(count) || 0) / max) * 100))}%`
  };
}
</script>

<template>
  <div>
    <div class="page__head">
      <h2 class="page__title">{{ t('防火墙监控') }}</h2>
      <span class="page__sub">{{ t('共') }}{{ total }}{{ t('次拦截 · 仅查看') }}</span>
    </div>

    <div class="toolbar">
      <span class="toolbar__spacer"></span>
      <button class="btn btn--sm" type="button" :disabled="loading" @click="load"><RefreshCw :size="15" /> {{ t('刷新') }}</button>
    </div>

    <p v-if="errorMessage" class="tag tag--off">{{ errorMessage }}</p>

    <div class="stats">
      <div class="stat">
        <div class="stat__label">{{ t('总请求') }}</div>
        <div class="stat__value">{{ num(summary.totalRequests) }}</div>
      </div>
      <div class="stat">
        <div class="stat__label">{{ t('已拦截') }}</div>
        <div class="stat__value">{{ num(summary.totalBlocked) }}</div>
      </div>
      <div class="stat stat--accent">
        <div class="stat__label">{{ t('拦截率') }}</div>
        <div class="stat__value">{{ blockRate() }}<small>%</small></div>
      </div>
      <div class="stat">
        <div class="stat__label">{{ t('缓冲区记录') }}</div>
        <div class="stat__value">{{ num(summary.bufferedCount) }}</div>
      </div>
      <div class="stat">
        <div class="stat__label">{{ t('生效封禁') }}</div>
        <div class="stat__value">{{ total }}</div>
      </div>
      <div class="stat stat--accent">
        <div class="stat__label">{{ t('挑战通过率') }}</div>
        <div class="stat__value">{{ challengeRate() }}</div>
      </div>
    </div>

    <!-- 观察区：挑战链路 + 三个 TOP 分布，数据都来自 summary/challenge，不额外请求 -->
    <div class="fw-observe">
      <section class="panel">
        <header class="panel__head">
          <span class="panel__title">{{ t('人机挑战链路') }}</span>
          <span class="panel__meta">{{ challenge?.source === 'redis' ? t('全实例') : t('本实例') }}</span>
        </header>
        <div class="fw-challenge">
          <div class="fw-challenge__item">
            <span>{{ t('签发') }}</span>
            <strong>{{ num(challenge?.issued) }}</strong>
          </div>
          <div class="fw-challenge__item">
            <span>{{ t('通过') }}</span>
            <strong class="is-ok">{{ num(challenge?.verified) }}</strong>
          </div>
          <div class="fw-challenge__item">
            <span>{{ t('失败') }}</span>
            <strong class="is-bad">{{ num(challenge?.failed) }}</strong>
          </div>
        </div>
      </section>

      <section class="panel">
        <header class="panel__head">
          <span class="panel__title">{{ t('攻击来源地域 TOP') }}</span>
        </header>
        <div class="fw-rank">
          <div v-for="(row, i) in topRegions" :key="String(row.region ?? i)" class="fw-rank__row">
            <span class="fw-rank__no">{{ i + 1 }}</span>
            <span class="fw-rank__name">{{ row.region || t('未知') }}</span>
            <span class="fw-rank__bar"><i :style="barStyle(row.count, regionMax)"></i></span>
            <span class="fw-rank__count mono">{{ num(row.count) }}</span>
          </div>
          <div v-if="!topRegions.length" class="fw-rank__empty">{{ t('暂无数据') }}</div>
        </div>
      </section>

      <section class="panel">
        <header class="panel__head">
          <span class="panel__title">{{ t('高频路径 TOP') }}</span>
        </header>
        <div class="fw-rank">
          <div v-for="(row, i) in topPaths" :key="String(row.path ?? i)" class="fw-rank__row">
            <span class="fw-rank__no">{{ i + 1 }}</span>
            <span class="fw-rank__name mono">{{ row.path || '—' }}</span>
            <span class="fw-rank__bar"><i :style="barStyle(row.count, pathMax)"></i></span>
            <span class="fw-rank__count mono">{{ num(row.count) }}</span>
          </div>
          <div v-if="!topPaths.length" class="fw-rank__empty">{{ t('暂无数据') }}</div>
        </div>
      </section>

      <section class="panel">
        <header class="panel__head">
          <span class="panel__title">{{ t('访问 IP TOP') }}</span>
        </header>
        <div class="fw-rank">
          <div v-for="(row, i) in topIps" :key="String(row.ip ?? i)" class="fw-rank__row">
            <span class="fw-rank__no">{{ i + 1 }}</span>
            <span class="fw-rank__name mono">{{ row.ip || '—' }}</span>
            <span class="fw-rank__bar"><i :style="barStyle(row.count, ipMax)"></i></span>
            <span class="fw-rank__count mono">{{ num(row.count) }}</span>
          </div>
          <div v-if="!topIps.length" class="fw-rank__empty">{{ t('暂无数据') }}</div>
        </div>
      </section>
    </div>

    <!-- 最近封禁：紧凑列表 + 自定义空状态；完整名单与解封在安全策略黑名单区 -->
    <section class="panel" style="margin-top: 14px">
      <header class="panel__head">
        <span class="panel__title">{{ t('最近封禁') }}</span>
        <span class="panel__meta">{{ total }}{{ t('条生效中 · 显示前 8 条') }}</span>
        <button type="button" class="fw-recent__link" @click="goBlacklist">{{ t('查看全部与解封 ›') }}</button>
      </header>
      <div class="fw-recent">
        <template v-if="blocks.length">
          <div
            v-for="(row, index) in blocks.slice(0, 8)"
            :key="String(row.id ?? index)"
            class="fw-recent__row"
          >
            <span class="fw-recent__kind">{{ String(row.kind || row.dimension || 'ip') }}</span>
            <span class="fw-recent__value mono">{{ String(row.value ?? row.key ?? '—') }}</span>
            <span class="fw-recent__reason">{{ String(row.reason || '—') }}</span>
            <span class="fw-recent__left mono">{{ row.remainingSeconds ? `${row.remainingSeconds}s` : '—' }}</span>
          </div>
        </template>
        <div v-else-if="!loading" class="fw-recent__empty">
          <span class="fw-recent__empty-icon"><ShieldCheck :size="22" /></span>
          <span class="fw-recent__empty-title">暂无生效封禁</span>
          <span class="fw-recent__empty-sub">当前没有需要拦截的 IP 或路径，防护策略正常运行</span>
        </div>
        <div v-else class="fw-recent__empty">
          <span class="fw-recent__empty-sub">加载中…</span>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
/* 顶部读数：数字放大成为视觉锚点，标签退到辅助层 */
.stat__label {
  font-size: 11px;
  letter-spacing: 0.02em;
}
.stat__value {
  margin-top: 8px;
  font-size: 28px;
  font-weight: 700;
  line-height: 1.15;
  letter-spacing: -0.02em;
  font-variant-numeric: tabular-nums;
}
.stat--accent .stat__value {
  color: var(--mauth-primary);
}
.stat__value small {
  margin-left: 2px;
  font-size: 0.5em;
  font-weight: 600;
  opacity: 0.75;
}

/* 观察区：固定两列、同行等高，不再高矮参差 */
.fw-observe {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 320px), 1fr));
  gap: 14px;
  align-items: stretch;
  margin-top: 14px;
}
.fw-observe .panel {
  display: flex;
  min-width: 0;
  flex-direction: column;
}
.fw-observe .panel__head {
  flex: none;
}

/* 挑战链路：三段等宽 + 竖线分隔，数字放大撑起面板 */
.fw-challenge {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  flex: 1;
  align-content: center;
  padding: 20px 16px;
}
.fw-challenge__item {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
}
.fw-challenge__item + .fw-challenge__item::before {
  content: '';
  position: absolute;
  left: 0;
  top: 8%;
  height: 84%;
  width: 1px;
  background: var(--mauth-border);
}
.fw-challenge__item span {
  font-size: 11px;
  color: var(--mauth-text-mid, inherit);
}
.fw-challenge__item strong {
  font-size: 26px;
  font-weight: 700;
  line-height: 1;
  font-variant-numeric: tabular-nums;
}
.fw-challenge__item .is-ok {
  color: var(--mauth-success);
}
.fw-challenge__item .is-bad {
  color: var(--mauth-danger);
}

/* TOP 榜：序号徽章 + 渐变条，前三名用强调色 */
.fw-rank {
  flex: 1;
  padding: 8px 14px 12px;
}
.fw-rank__row {
  display: grid;
  grid-template-columns: 24px minmax(0, 1fr) 96px 56px;
  align-items: center;
  gap: 10px;
  padding: 8px 0;
  border-bottom: 1px solid var(--mauth-border);
  font-size: 12px;
}
.fw-rank__row:last-child {
  border-bottom: none;
}
.fw-rank__no {
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  border-radius: var(--mauth-radius-sm);
  background: var(--mauth-hover);
  color: var(--mauth-text-mid, inherit);
  font-size: 11px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.fw-rank__row:nth-child(-n + 3) .fw-rank__no {
  background: color-mix(in srgb, var(--mauth-primary) 18%, transparent);
  color: var(--mauth-primary);
}
.fw-rank__name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.fw-rank__bar {
  display: block;
  height: 7px;
  border-radius: var(--mauth-radius-xs);
  overflow: hidden;
  background: var(--mauth-border);
}
.fw-rank__bar i {
  display: block;
  height: 100%;
  border-radius: var(--mauth-radius-xs);
  background: linear-gradient(
    90deg,
    color-mix(in srgb, var(--mauth-primary) 50%, transparent),
    var(--mauth-primary)
  );
}
.fw-rank__count {
  text-align: right;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.fw-rank__empty {
  display: grid;
  place-items: center;
  min-height: 72px;
  color: var(--mauth-text-faint, inherit);
  font-size: 12px;
}

/* 最近封禁：紧凑列表 + 自定义空状态（不复用全局 .empty 的 40px padding） */
.fw-recent {
  padding: 6px 14px 10px;
}
.fw-recent__row {
  display: grid;
  grid-template-columns: 72px minmax(0, 1.4fr) minmax(0, 1fr) 64px;
  align-items: center;
  gap: 10px;
  padding: 9px 0;
  border-bottom: 1px solid var(--mauth-border);
  font-size: 12px;
}
.fw-recent__row:last-child {
  border-bottom: none;
}
.fw-recent__kind {
  justify-self: start;
  padding: 2px 8px;
  border-radius: var(--mauth-radius-xs);
  background: var(--mauth-hover);
  color: var(--mauth-text-mid, inherit);
  font-size: 11px;
}
.fw-recent__value,
.fw-recent__reason {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.fw-recent__reason {
  color: var(--mauth-text-mid, inherit);
}
.fw-recent__left {
  text-align: right;
  font-variant-numeric: tabular-nums;
}
.fw-recent__link {
  margin-left: auto;
  padding: 4px 0;
  border: 0;
  background: none;
  color: var(--mauth-primary);
  font-size: 12px;
  cursor: pointer;
}
.fw-recent__link:hover {
  text-decoration: underline;
}
.fw-recent__empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 96px;
  padding: 16px;
  color: var(--mauth-text-faint, inherit);
}
.fw-recent__empty-icon {
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  margin-bottom: 2px;
  border-radius: var(--mauth-radius-sm);
  background: color-mix(in srgb, var(--mauth-success) 12%, transparent);
  color: var(--mauth-success);
}
.fw-recent__empty-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--mauth-text-mid, inherit);
}
.fw-recent__empty-sub {
  font-size: 11px;
}

</style>

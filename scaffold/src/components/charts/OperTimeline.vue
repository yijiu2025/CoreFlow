<script setup lang="ts">
import { useI18n } from 'vue-i18n';
const { t: t } = useI18n();

/**
 * 当日操作泳道（模块 × 小时）
 *
 * 后端 `GET /api/admin/v1/oper-logs/timeline` 把当天操作按「模块 × 小时」聚合：
 * 每条泳道是一个模块，块按小时落在 00:00–24:00 的轨道上，失败的块叠红色。
 *
 * 与热力格 / 趋势曲线的分工：
 *   · 热力格回答「星期几的几点最忙」（跨多天的节律）；
 *   · 趋势曲线回答「总量起落」；
 *   · 泳道回答「**今天**哪个模块在什么时刻动手、有没有失败」—— 粒度到小时、
 *     按模块分道，用于复盘当天的一次集中操作。
 *
 * 🔴 块宽固定 1 小时（后端按小时分桶），不做非线性缩放 —— 泳道的价值在「对齐到钟点」，
 *    缩放会破坏与其它道的可比性。高度用「相对该道最大值」归一，避免某道一次批量导入
 *    把其它道压成一条线。
 *
 * @author yijiu2025
 * @since 2026-12-03
 */
import { computed } from 'vue';
import type { OperTimelineBlock, OperTimelineData, OperTimelineLane } from '@/theme/views/oper-log';

const props = withDefaults(
  defineProps<{
    data: OperTimelineData | null;
    loading?: boolean;
  }>(),
  { loading: false }
);

/** 一天的秒数 */
const DAY_SEC = 86400;
/** 小时刻度（每 3 小时标一次，与热力格同一口径） */
const HOUR_TICKS = [0, 3, 6, 9, 12, 15, 18, 21];

/** 每条道的峰值块计数（高度归一的分母） */
function laneMax(lane: OperTimelineLane): number {
  let max = 0;
  for (const block of lane.blocks) max = Math.max(max, Number(block.count || 0));
  return max;
}

/** 块 → 绝对定位样式（左 / 宽按小时比例，高按该道峰值归一） */
function blockStyle(block: OperTimelineBlock, max: number): Record<string, string> {
  const start = Math.max(0, Math.min(DAY_SEC, Number(block.startSec) || 0));
  const end = Math.max(start, Math.min(DAY_SEC, Number(block.endSec) || start));
  const count = Number(block.count || 0);
  const ratio = max > 0 ? count / max : 0;
  return {
    left: `${(start / DAY_SEC) * 100}%`,
    width: `${((end - start) / DAY_SEC) * 100}%`,
    height: `${Math.max(14, ratio * 100)}%`
  };
}

/** 「当前时刻」竖线位置（仅今天有值；非今天后端给 null） */
const nowLeft = computed(() => {
  const sec = props.data?.nowSec;
  if (sec == null || sec < 0 || sec > DAY_SEC) return null;
  return `${(sec / DAY_SEC) * 100}%`;
});

/** 块悬停文案（点名模块外的信息：几点、多少次、其中失败多少） */
function blockTitle(block: OperTimelineBlock): string {
  const hour = Math.floor((Number(block.startSec) || 0) / 3600);
  const failed = Number(block.failed || 0);
  return `${String(hour).padStart(2, '0')}:00–${String(hour + 1).padStart(2, '0')}:00 · ${block.count || 0} 次${failed ? ` · 失败 ${failed}` : ''}`;
}

/** 小时刻度的小时刻度（0..23，整点细线） */
const HOURS = Array.from({ length: 24 }, (_, i) => i);
</script>

<template>
  <div class="tl">
    <div v-if="loading" class="tl__hint">{{ t('泳道加载中…') }}</div>
    <template v-else-if="data && data.lanes.length">
      <!-- 时刻轴：24 等分，每 3 小时标注一次 -->
      <div class="tl__axis">
        <span class="tl__axis-spacer"></span>
        <div class="tl__track">
          <span v-for="h in HOURS" :key="h" class="tl__tick" :class="{ 'is-label': HOUR_TICKS.includes(h) }">
            <i v-if="HOUR_TICKS.includes(h)">{{ String(h).padStart(2, '0') }}</i>
          </span>
          <span v-if="nowLeft" class="tl__now" :style="{ left: nowLeft }" :title="t('当前时刻')"></span>
        </div>
        <span class="tl__axis-count">{{ t('次数') }}</span>
      </div>

      <!-- 每模块一道 -->
      <div v-for="lane in data.lanes" :key="lane.module" class="tl__lane">
        <span class="tl__lane-name" :title="lane.module">{{ lane.module }}</span>
        <div class="tl__track tl__track--lane">
          <span v-for="h in HOURS" :key="h" class="tl__grid"></span>
          <span
            v-for="(block, i) in lane.blocks"
            :key="i"
            class="tl__block"
            :class="{ 'has-fail': Number(block.failed) > 0 }"
            :style="blockStyle(block, laneMax(lane))"
            :title="blockTitle(block)"
          ></span>
          <span v-if="nowLeft" class="tl__now" :style="{ left: nowLeft }"></span>
        </div>
        <span class="tl__lane-count">{{ lane.count }}</span>
      </div>
    </template>
    <div v-else class="tl__hint">{{ data ? '这一天没有操作记录' : '泳道尚未加载' }}</div>
  </div>
</template>

<style scoped>
.tl {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}

.tl__axis,
.tl__lane {
  display: grid;
  grid-template-columns: 84px minmax(0, 1fr) 44px;
  align-items: center;
  gap: 10px;
}

.tl__axis {
  font-size: 10.5px;
  color: var(--mauth-text-faint);
}

.tl__axis-count {
  text-align: right;
}

.tl__track {
  position: relative;
  display: grid;
  grid-template-columns: repeat(24, minmax(0, 1fr));
  height: 12px;
}

.tl__track--lane {
  height: 34px;
  border-radius: var(--mauth-radius-sm);
  background: var(--mauth-hover);
}

.tl__tick {
  position: relative;
  border-left: 1px solid var(--mauth-border);
}

.tl__tick.is-label i {
  position: absolute;
  top: -1px;
  left: 2px;
  font-style: normal;
  white-space: nowrap;
}

.tl__grid {
  border-left: 1px solid var(--mauth-border);
  opacity: 0.5;
}

.tl__block {
  position: absolute;
  bottom: 0;
  min-width: 2px;
  border-radius: var(--mauth-radius-sm);
  background: var(--mauth-primary);
  opacity: 0.85;
  transition: opacity 0.16s var(--ease);
}

.tl__block:hover {
  opacity: 1;
}

/* 失败块叠红色：深浅仍表达"多不多"，红色表达"坏不坏"，两种语义不打架 */
.tl__block.has-fail {
  background: var(--mauth-danger);
}

.tl__now {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 2px;
  background: var(--mauth-text);
  opacity: 0.6;
  pointer-events: none;
}

.tl__lane-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11.5px;
  color: var(--mauth-text-soft);
}

.tl__lane-count {
  text-align: right;
  font-family: var(--font-mono);
  font-size: 11.5px;
  color: var(--mauth-text-mid);
}

.tl__hint {
  padding: 24px 0;
  text-align: center;
  font-size: 12px;
  color: var(--mauth-text-faint);
}
</style>

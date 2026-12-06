<script setup lang="ts">
import { useI18n } from 'vue-i18n';
const { t: t } = useI18n();

/**
 * 珍珠玻璃 · 操作日志版式
 *
 * 版式只负责"长什么样"：概览读数、7×24 热力、明细都由容器算好
 * （`views/monitor/OperLog.vue`），契约见 `theme/views/oper-log.ts`。
 *
 * @author yijiu2025
 * @since 2026-11-15
 */
import { ChevronDown, ChevronLeft, ChevronRight, Download, Eye, RefreshCw, Search, SlidersHorizontal, Trash2 } from 'lucide-vue-next';
import LogPurgeDialog from '@/components/business/LogPurgeDialog.vue';
import HeatGrid from '@/components/charts/HeatGrid.vue';
import CalendarHeat from '@/components/charts/CalendarHeat.vue';
import TrendChart from '@/components/charts/TrendChart.vue';
import OperTimeline from '@/components/charts/OperTimeline.vue';
import OperLogDetailDialog from '@/components/business/OperLogDetailDialog.vue';
import { hasLogFilter } from '@/utils/logFilters';
import { summarizeOperEvent } from '@/utils/operLogSummary';
import type { OperLogViewContext } from '@/theme/views/oper-log';

const props = defineProps<{ ctx: OperLogViewContext }>();

/*
 * 把 ctx 平铺回模板原来的名字 —— 搬迁前模板用的是这些名字，逐字保留就不用逐行改。
 * 解构出来的是**同一个 Ref**（不是快照），响应性与 `.value` 写法都不变。
 */
const {
  device,
  rows,
  activeRow,
  total,
  loading,
  errorMessage,
  stats,
  heat,
  HEAT_DAYS,
  heatWindow,
  heatOffset,
  yearSeries,
  yearLoading,
  view,
  heatHidden,
  timeline,
  timelineDate,
  timelineLoading,
  query,
  timeWindow,
  advancedOpen,
  advancedCount,
  purgeFilters,
  purgeMatched,
  filters,
  canRead,
  canRemove,
  pageCount,
  heatRangeLabel,
  seriesValues,
  seriesFailed,
  seriesLabels,
  shortDevice,
  timeParts,
  load,
  switchView,
  loadTimeline,
  removeOne,
  switchWindow,
  shiftHeat,
  toggleHeat,
  search,
  turnPage,
  exportCsv,
  applyTimeWindow,
  resetFilters,
  openPurge,
  onPurged
} = props.ctx;
</script>

<template>
  <div>
    <div class="page__head">
      <h2 class="page__title">{{ t('操作日志') }}</h2>
      <span class="page__sub">{{ t('共') }}{{ total }}{{ t('条') }}</span>
    </div>

    <div class="stats">
      <div class="stat">
        <div class="stat__label">{{ t('总次数') }}</div>
        <div class="stat__value">{{ stats?.total ?? 0 }}</div>
      </div>
      <div class="stat">
        <div class="stat__label">{{ t('成功率') }}</div>
        <div class="stat__value">{{ stats?.successRate ?? 100 }}<small>%</small></div>
      </div>
      <div class="stat">
        <div class="stat__label">{{ t('失败') }}</div>
        <div class="stat__value">{{ stats?.failed ?? 0 }}</div>
      </div>
      <div class="stat">
        <div class="stat__label">{{ t('活跃账号') }}</div>
        <div class="stat__value">{{ stats?.activeUsers ?? 0 }}</div>
      </div>
    </div>

    <section class="panel" style="margin-top: 14px">
      <header class="panel__head oper-head">
        <div class="oper-head__info">
          <span class="panel__title">
          {{
            view === 'timeline'
              ? t('当日操作泳道（模块 × 小时）')
              : view === 'heat'
                ? heatWindow === 'year'
                  ? t('操作热力（周 × 星期）')
                  : t('操作热力（星期 × 小时）')
                : t('操作与失败趋势')
          }}
          <i v-if="view === 'timeline'" class="panel__sub">{{ timeline?.date || t('今天') }}{{ t('· 按模块分道') }}</i>
          <i v-else class="panel__sub">{{ heatWindow === 'year' ? t('近一年') : `近 ${HEAT_DAYS} 天` }} · {{ heatRangeLabel }}</i>
          </span>
        </div>
        <div class="oper-head__tools">
          <span v-if="view === 'timeline'" class="view-switch heat-nav">
          <input
            type="date"
            class="input"
            style="width: 148px"
            :value="timelineDate || timeline?.date || ''"
            :title="t('选择要查看的日期（空 = 今天）')"
            @change="loadTimeline(($event.target as HTMLInputElement).value)"
          />
          <button class="btn btn--sm" type="button" :disabled="timelineLoading" @click="loadTimeline('')">{{ t('今天') }}</button>
        </span>
        <span v-else-if="view === 'heat'" class="view-switch heat-nav">
          <!-- 翻页：向过去逐段走，到最新一段时「下一段」禁用（未来没有数据可看） -->
          <button
            class="btn btn--sm btn--icon"
            type="button"
            :title="t('上一段')"
            :aria-label="t('上一段')"
            :disabled="loading || yearLoading"
            @click="shiftHeat(-1)"
          >
            <ChevronLeft :size="15" />
          </button>
          <button
            class="btn btn--sm btn--icon"
            type="button"
            :title="t('下一段')"
            :aria-label="t('下一段')"
            :disabled="heatOffset === 0 || loading || yearLoading"
            @click="shiftHeat(1)"
          >
            <ChevronRight :size="15" />
          </button>
          <button
            class="btn btn--sm"
            type="button"
            :class="{ 'btn--primary': heatWindow === '7d' }"
            @click="switchWindow('7d')"
          >
            {{ t('7 天') }}
          </button>
          <button
            class="btn btn--sm"
            type="button"
            :class="{ 'btn--primary': heatWindow === 'year' }"
            @click="switchWindow('year')"
          >
            {{ t('一年') }}
          </button>
          <button
            v-if="heatOffset > 0"
            class="btn btn--ghost btn--sm"
            type="button"
            :title="t('回到最新')"
            @click="shiftHeat(heatOffset)"
          >
            {{ t('最新') }}
          </button>
        </span>
        <span class="view-switch">
          <button
            class="btn btn--sm"
            type="button"
            :class="{ 'btn--primary': view === 'heat' }"
            @click="switchView('heat')"
          >
            {{ t('热力') }}
          </button>
          <button
            class="btn btn--sm"
            type="button"
            :class="{ 'btn--primary': view === 'trend' }"
            @click="switchView('trend')"
          >
            {{ t('趋势') }}
          </button>
          <button
            class="btn btn--sm"
            type="button"
            :class="{ 'btn--primary': view === 'timeline' }"
            :title="t('今天哪些模块在什么时刻动手，按小时分道')"
            @click="switchView('timeline')"
          >
            {{ t('泳道') }}
          </button>
        </span>
        <button
          class="btn btn--ghost btn--sm oper-hide"
          type="button"
          :aria-expanded="!heatHidden"
          :title="heatHidden ? t('显示热力图') : t('隐藏热力图')"
          @click="toggleHeat"
        >
          {{ heatHidden ? t('显示') : t('隐藏') }}
        </button>
        </div>
      </header>
      <div v-show="!heatHidden" class="panel__body">
        <OperTimeline
          v-if="view === 'timeline'"
          :data="timeline"
          :loading="timelineLoading"
        />
        <HeatGrid
          v-else-if="view === 'heat' && heatWindow === '7d'"
          :cells="heat?.cells ?? []"
          :loading="loading"
          :unit="t('次')"
          :window-label="heatRangeLabel"
        />
        <CalendarHeat
          v-else-if="view === 'heat'"
          :days="yearSeries"
          :loading="yearLoading"
          :unit="t('次')"
          :window-label="heatRangeLabel"
        />
        <TrendChart
          v-else
          :values="seriesValues"
          :secondary="seriesFailed"
          :labels="seriesLabels"
          :height="236"
          :unit="t(' 次')"
          :primary-label="t('操作')"
          :secondary-label="t('失败')"
          :dots="false"
        />
      </div>
    </section>

    <div class="toolbar" style="margin-top: 14px">
      <!--
        190px 装不下「操作者 / 事件 / IP / 路径 / 设备码」，而原生 placeholder 在失焦时
        只会被硬裁掉（CSS 没有办法让 placeholder 自己左右滚动）。所以提示文案另画一层：
        输入框宽度照旧 190px，提示层压在它的内容盒上，鼠标悬停时整句横向滚一遍。
      -->
      <span class="kw-wrap">
        <input
          v-model="query.keyword"
          class="input kw-input"
          style="width: 190px"
          :placeholder="t('操作者 / 事件 / IP / 路径 / 设备码')"
          @keyup.enter="search"
        />
        <span class="kw-ph" aria-hidden="true">
          <span class="kw-ph__text">{{ t('操作者 / 事件 / IP / 路径 / 设备码') }}</span>
        </span>
      </span>
      <select v-model.number="query.status" class="select" style="width: 100px">
        <option :value="null">{{ t('全部结果') }}</option>
        <option :value="1">{{ t('成功') }}</option>
        <option :value="0">{{ t('失败') }}</option>
      </select>
      <!--
          一个时间控件同时约束列表 / 导出 / 删除与统计图。
          原来这里是两个：一个只作用于图表（选"7 天"表格里一条没少），一个是精确起止
          只作用于列表 —— 两个都叫"时间"，行为却不同。
        -->
      <select v-model="timeWindow" class="select" style="width: 116px" @change="applyTimeWindow">
        <option value="all">{{ t('全部时间') }}</option>
        <option value="24h">{{ t('近 24 小时') }}</option>
        <option value="7d">{{ t('近 7 天') }}</option>
        <option value="30d">{{ t('近 30 天') }}</option>
        <option value="custom">{{ t('自定义时间') }}</option>
      </select>
      <button class="btn btn--sm" type="button" @click="search"><Search :size="15" /> {{ t('查询') }}</button>

      <!--
          精确条件（账号 / IP / 操作码 / 起止）收进「高级」：它们和关键词是同一件事的
          不同粒度，并排放两行会让工具栏看起来有一整套重复的筛选项。
          收起时用数字徽标提醒"里面还有条件在生效"，避免条件藏起来看不见。
        -->
      <button
        class="btn btn--ghost btn--sm"
        type="button"
        :aria-expanded="advancedOpen"
        @click="advancedOpen = !advancedOpen"
      >
        <SlidersHorizontal :size="15" /> {{ t('高级') }}
        <span v-if="advancedCount" class="tag tag--info">{{ advancedCount }}</span>
        <ChevronDown :size="13" class="adv-caret" :class="{ 'is-open': advancedOpen }" />
      </button>
      <button class="btn btn--ghost btn--sm" type="button" @click="resetFilters">{{ t('清空') }}</button>

      <span class="toolbar__actions">
        <!-- 刷新放在动作组首位：它是"重查一遍"，与导出/删除同属动作，不跟筛选项混排 -->
        <button class="btn btn--sm" type="button" :disabled="loading" @click="load">
          <RefreshCw :size="15" /> {{ t('刷新') }}
        </button>
        <button
          v-if="canRead"
          class="btn btn--sm"
          type="button"
          :title="t('按当前筛选条件导出 CSV（与列表同口径）')"
          @click="exportCsv"
        >
          <Download :size="15" /> {{ t('导出') }}
        </button>
        <button
          v-if="canRemove"
          class="btn btn--danger btn--sm"
          type="button"
          :disabled="total === 0"
          :title="hasLogFilter(filters) ? t('按当前筛选条件删除日志') : t('没有筛选条件：将删除全部日志（仍需二次验证）')"
          @click="openPurge"
        >
          <Trash2 :size="15" /> {{ hasLogFilter(filters) ? t('删除日志') : t('删除全部') }}
        </button>
      </span>
    </div>

    <!-- 高级筛选：默认收起 -->
    <div v-if="advancedOpen" class="toolbar toolbar--filters">
      <input
        v-model="query.username"
        class="input"
        style="width: 150px"
        :placeholder="t('操作者账号（模糊）')"
        @keyup.enter="search"
      />
      <input
        v-model="query.ip"
        class="input"
        style="width: 160px"
        :placeholder="t('IP 前缀，如 192.168')"
        @keyup.enter="search"
      />
      <input
        v-model="query.deviceId"
        class="input"
        style="width: 200px"
        :placeholder="t('设备码（含片段即可）')"
        :title="t('按设备码子串匹配，如 WEB-DaBOS 或整串；用于把同一台设备上的操作串起来')"
        @keyup.enter="search"
      />
      <input
        v-model="query.action"
        class="input"
        style="width: 150px"
        :placeholder="t('操作码（精确）')"
        :title="t('精确匹配事件码，如 PERMISSION_CHANGE')"
        @keyup.enter="search"
      />
      <span class="filter-sep"></span>
      <input
        v-model="query.startTime"
        class="input"
        style="width: 180px"
        type="datetime-local"
        :disabled="timeWindow !== 'custom'"
        :title="timeWindow === 'custom' ? '' : t('请先把时间选为「自定义时间」')"
        @change="search"
      />
      <span class="filter-tilde">~</span>
      <input
        v-model="query.endTime"
        class="input"
        style="width: 180px"
        type="datetime-local"
        :disabled="timeWindow !== 'custom'"
        :title="timeWindow === 'custom' ? '' : t('请先把时间选为「自定义时间」')"
        @change="search"
      />

    </div>

    <p v-if="errorMessage" class="tag tag--off">{{ errorMessage }}</p>

    <section class="panel">
      <div v-if="device !== 'mobile'" class="table-wrap">
        <table class="table oper-table">
          <colgroup>
            <col style="width: 132px" />
            <col style="width: 72px" />
            <col style="width: 76px" />
            <!-- 事件列是主列：120px 装不下「修改 Notice/config/testEmail: requireLogin…」，
                 摘要会被压成省略号后再挤到路径列上 -->
            <col style="width: 190px" />
            <!-- 事件码单独一列：和摘要挤在同一格必然折成两行 -->
            <col style="width: 112px" />
            <col style="width: 136px" />
            <!-- 结果列 62：`tag` 高 22、左右各 8px 内边距，「成功」两字共 40px，
                 52px 减去单元格左右 10px 只剩 32 ⇒ 标签被截成「成」 -->
            <col style="width: 62px" />
            <col style="width: 118px" />
            <col style="width: 68px" />
          </colgroup>
          <thead>
            <tr>
              <th>{{ t('时间') }}</th>
              <!-- 这列恒是「谁点的按钮」，不是"这条日志关于谁"。被操作对象见详情弹窗的
                   「被操作账号」一格 —— 表头写清，避免把被改的人当成操作者读 -->
              <th :title="t('发起这次操作的人（audit_logs.user_id）')">{{ t('操作者') }}</th>
              <th>{{ t('模块') }}</th>
              <th>{{ t('事件') }}</th>
              <th :title="t('后端事件码（audit_logs.event）')">{{ t('动作') }}</th>
              <th>{{ t('路径') }}</th>
              <th>{{ t('结果') }}</th>
              <th>{{ t('来源') }}</th>
              <th class="oper-col-act">{{ t('详情') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in rows" :key="row.id" class="oper-row" @click="activeRow = row">
              <!-- 时间两行（日期 / 时分秒）：单行 14 个字符要 141px，会挤掉路径列 -->
              <td class="mono oper-time" :title="`${timeParts(row.created_at).date} ${timeParts(row.created_at).time}`">
                <span>{{ timeParts(row.created_at).date }}</span>
                <span class="oper-time__hms">{{ timeParts(row.created_at).time }}</span>
              </td>
              <!-- 悬停显示邮箱/uid：列表列宽有限，账号名重名时靠它区分 -->
              <!--
                没有操作者 ≠ 数据缺失：`guard` 的「放宽被拒」是**启动期**从 DB/代码同步配置时
                判定的（`guard-config.js` 里 `userId: null`），那时没有请求上下文。
                显示「系统」并说明原因，比一个 `—` 更像"查清楚了"。
              -->
              <td
                class="oper-actor"
                :title="row.email || row.uid || (row.user_id ? '' : t('系统事件：启动期配置同步，无关联账号'))"
              >
                {{ row.username || (row.user_id ? '—' : t('系统')) }}
              </td>
              <td class="oper-module" :title="row.module">{{ row.module }}</td>
              <!--
                事件列：**中文摘要为主、事件码为辅**。
                原先反过来（`DEPT_UPDATE` 在上、`deptId=5, name=…` 在下），扫表时
                满屏都是大写码，看不出到底做了什么；码对排查有用，但它是次要信息。
              -->
              <td class="oper-event">
                <span class="oper-event__summary" :title="summarizeOperEvent(row)">{{
                  summarizeOperEvent(row)
                }}</span>
              </td>
              <!-- 事件码独立成列：等宽小字，扫表时可以只看它对齐后端日志 -->
              <td class="mono oper-event__code" :title="row.action">{{ row.action }}</td>
              <!-- 方法徽标进路径列：扫表时能直接分出读/写，不额外占一列。
                   路径按 300px 截断（完整值在 title 与详情弹窗里）—— 9 列表格里
                   一条长 API 路径会把 IP 与详情按钮顶出容器 -->
              <td class="mono oper-pathcell">
                <span v-if="row.method" class="oper-method" :data-method="row.method.toUpperCase()">{{
                  row.method
                }}</span>
                <span class="oper-pathtext" :title="row.path">{{ row.path || '—' }}</span>
              </td>
              <td>
                <span class="tag" :class="row.status === 1 ? 'tag--ok' : 'tag--off'">{{
                  row.status === 1 ? t('成功') : t('失败')
                }}</span>
              </td>
              <!-- 来源 = IP + 设备码缩写：不额外加列（表格已经 8 列），
                   完整设备码在 title 与详情弹窗里，这里只用来快速分辨"是不是同一台机器" -->
              <td class="oper-origin">
                <span class="mono">{{ row.ip || '—' }}</span>
                <span v-if="row.device_id" class="mono oper-origin__dev" :title="row.device_id">{{
                  shortDevice(row.device_id)
                }}</span>
              </td>
              <td class="oper-col-act">
                <button
                  class="oper-open"
                  type="button"
                  :aria-label="`查看 #${row.id} 的操作详情`"
                  @click.stop="activeRow = row"
                >
                  <Eye :size="14" /> {{ t('详情') }}
                </button>
              </td>
            </tr>
            <tr v-if="!loading && rows.length === 0">
              <td colspan="9"><div class="empty">{{ t('该条件下没有操作记录') }}</div></td>
            </tr>
          </tbody>
        </table>
      </div>

      <!--
        手机端：一条记录一张卡，整行可点开详情。
        摘要（中文动词）比事件码重要，所以它占标题行；时间与操作者压进副标题；
        「结果」用小胶囊贴在标题右端 —— 扫一眼先看成功/失败。
      -->
      <ul v-else class="mlist">
        <li
          v-for="row in rows"
          :key="row.id"
          class="mcard is-tappable"
          role="button"
          tabindex="0"
          @click="activeRow = row"
          @keydown.enter.prevent="activeRow = row"
        >
          <div class="mcard__head">
            <div class="mcard__main">
              <span class="mcard__title">
                <span class="mcard__title-text">{{ summarizeOperEvent(row) }}</span>
              </span>
              <span class="mcard__sub mono">
                {{ timeParts(row.created_at).date }} {{ timeParts(row.created_at).time }}
                · {{ row.username || '—' }}
                <template v-if="row.module"> · {{ row.module }}</template>
              </span>
              <span class="mcard__meta">
                <span class="mono">{{ row.ip || '无 IP' }}</span>
                <span v-if="row.device_id" class="mono">{{ shortDevice(row.device_id) }}</span>
                <span class="mono">{{ row.action }}</span>
              </span>
            </div>
            <span class="tag" :class="row.status === 1 ? 'tag--ok' : 'tag--off'">
              {{ row.status === 1 ? '成功' : '失败' }}
            </span>
          </div>
        </li>
        <li v-if="loading" class="mlist__hint">加载中…</li>
        <li v-else-if="rows.length === 0" class="mlist__hint">该条件下没有操作记录</li>
      </ul>

      <div class="pager">
        <span class="mono">第 {{ query.pageNum }} / {{ pageCount }} 页</span>
        <button class="btn btn--sm" type="button" :disabled="query.pageNum <= 1" @click="turnPage(-1)">上一页</button>
        <button class="btn btn--sm" type="button" :disabled="query.pageNum >= pageCount" @click="turnPage(1)">
          下一页
        </button>
      </div>
    </section>

    <!-- 详情弹窗：details 载荷在这里展开，列表只负责指路；有删除权限时弹窗内出现单条删除 -->
    <OperLogDetailDialog
      :row="activeRow"
      :can-remove="canRemove"
      @remove="removeOne"
      @close="activeRow = null"
    />

    <LogPurgeDialog
      :scope="'oper'"
      :filters="purgeFilters"
      :matched="purgeMatched"
      @close="purgeFilters = null"
      @done="onPurged"
    />

  </div>
</template>

<style scoped>
.pager {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  padding: 12px 16px;
  border-top: 1px solid var(--mauth-border);
  color: var(--mauth-text-soft);
  font-size: 12px;
}

/* 整行可点：详情入口不该只有一个 14px 的按钮 */
.oper-row {
  cursor: pointer;
}

/* 方法徽标：读请求中性色，写请求用主色 —— 日志里真正要分的就是这两类 */
.oper-method {
  display: inline-block;
  margin-right: 6px;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--mauth-hover);
  color: var(--mauth-text-soft);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.02em;
  vertical-align: 1px;
}

.oper-method[data-method='POST'],
.oper-method[data-method='PUT'],
.oper-method[data-method='PATCH'],
.oper-method[data-method='DELETE'] {
  background: var(--mauth-primary-soft);
  color: var(--mauth-primary);
}

.oper-open {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 26px;
  padding: 0 9px;
  border: 1px solid var(--mauth-border-strong);
  border-radius: 999px;
  background: transparent;
  color: var(--mauth-text-soft);
  font-size: 11.5px;
  cursor: pointer;
  transition:
    background 0.16s var(--ease),
    color 0.16s var(--ease);
}

.oper-open:hover {
  background: var(--mauth-surface);
  color: var(--mauth-text);
}

/* 详情列右对齐并收窄：它只是一个入口，不该和其它数据列抢宽度。
   刻意**不用**全局 `.col-actions`（吸右）—— 这张表刚好比容器宽一点，
   吸右会把 IP 列压在下面；整行本来就能点开详情，不需要悬停时也钉在右侧。 */
/* ── 面板头：信息行 + 控制行两层 ───────────────────────────────
   原来标题、副标、三组按钮（窗口/视图/隐藏）全塞在一个 flex 行里，窄屏下
   挤成 3~4 行、按钮被压字。拆成两层后：标题单独一行，所有控制项收进
   第二行并允许横向滚动 —— 无论桌面还是手机，同一组内的按钮永远对齐在一行。 */
.oper-head {
  flex-wrap: wrap;
  row-gap: 10px;
}

.oper-head__info {
  flex: 1 1 100%;
  min-width: 0;
}

/* 窗口标签挂在标题上而不是新造一个全局类：它属于标题，不是独立区块 */
.panel__sub {
  margin-left: 8px;
  font-size: 11.5px;
  font-style: normal;
  font-weight: 500;
  color: var(--mauth-text-faint);
}

/* 控制行：不换行（组内按钮必须同一行），窄屏靠横向滚动而不是折行压字 */
.oper-head__tools {
  display: flex;
  flex: 1 1 100%;
  align-items: center;
  flex-wrap: nowrap;
  gap: 8px;
  overflow-x: auto;
  padding-bottom: 2px;
  scrollbar-width: thin;
  -webkit-overflow-scrolling: touch;
}

/* 控制组内的按钮不能被 flex 挤压变形/折字 */
.oper-head__tools .view-switch {
  flex: 0 0 auto;
  flex-wrap: nowrap;
  gap: 6px;
}

.oper-head__tools .btn {
  white-space: nowrap;
  flex: 0 0 auto;
}

/* 🔴 图1「按钮没对齐」：date input 用 --control-h（36px）、btn--sm 用 -6px（30px），
   并排时上下错位 6px。面板头内的 input 统一压到 btn--sm 同高，视觉上齐平。 */
.oper-head__tools .input {
  height: calc(var(--control-h) - 6px);
  flex: 0 0 auto;
}

/* 视图切换（热力/趋势/泳道）与窗口切换（7天/一年）之间留一条分隔，
   两组按钮视觉上分层，一眼能分清"看什么"与"看多久" */
.oper-head__tools > .view-switch + .view-switch {
  padding-left: 10px;
  border-left: 1px solid var(--mauth-border);
}

/* 视图切换 */
.view-switch {
  display: inline-flex;
  gap: 6px;
}

/* ── 关键词输入：190px 装不下完整提示 ────────────────────────────
   原生 placeholder 失焦时只会被硬裁掉，没有任何 CSS 能让它左右滚动，所以提示
   文案由 `.kw-ph` 单独承载：用 inset 对齐 input 的内容盒（1px 边框 + 10px 内边距），
   因此不需要知道输入框的具体宽度；宽度仍由 input 上的 190px 决定，不会被拉宽。 */
.kw-wrap {
  position: relative;
  display: inline-flex;
  flex: 0 0 auto; /* 工具栏是 flex-wrap，别让提示层把输入框挤窄 */
}

/* 原生 placeholder 只保留两个职责：`:placeholder-shown` 空值判定、读屏朗读。
   视觉上交给下面那层可滚动的 `.kw-ph`。 */
.kw-input::placeholder {
  color: transparent;
}

.kw-ph {
  position: absolute;
  inset: 1px 11px;
  display: flex;
  align-items: center;
  overflow: hidden;
  pointer-events: none; /* 提示层不挡点击，聚焦与选词都落在 input 上 */
  container-type: inline-size; /* 子元素的 100cqw = 可视宽度，滚动量跟着宽度自动走 */
  color: var(--mauth-text-faint);
}

/* 聚焦或有值时让位。聚焦也必须收起来：原生 placeholder 是画在光标下面的，
   而这一层是绝对定位、必然盖在光标上面 —— 不收就会挡住闪烁的插入符。 */
.kw-input:focus ~ .kw-ph,
.kw-input:not(:placeholder-shown) ~ .kw-ph {
  display: none;
}

.kw-ph__text {
  flex: 0 0 auto; /* 不能被 flex 压窄，否则 translateX(-100%) 的基准就不是文字宽度 */
  white-space: nowrap;
}

/* 悬停滚一遍：0 → 末尾 → 回到 0（两次 alternate），读完就停，不做无限跑马灯。
   `min(0px, …)` 是兜底：万一提示短到装得下，位移取 0，不会往右滚出空白。 */
.kw-wrap:hover .kw-ph__text {
  animation: kw-ph-scroll 3.2s ease-in-out 0.15s 2 alternate both;
}

@keyframes kw-ph-scroll {
  from {
    transform: translateX(0);
  }

  to {
    transform: translateX(min(0px, calc(100cqw - 100%)));
  }
}

/* 系统开了「减少动态效果」就不滚，保持静态裁切 */
@media (prefers-reduced-motion: reduce) {
  .kw-wrap:hover .kw-ph__text {
    animation: none;
  }
}

/* 筛选行：与主工具栏同宽分段，用一条上边框把它和"查询/刷新/导出"分开 */
.toolbar--filters {
  margin-top: 8px;
  padding-top: 10px;
  border-top: 1px dashed var(--mauth-border);
}

/* 高级面板的展开箭头：收起朝下、展开朝上（旋转比换图标省一次重渲染） */
.adv-caret {
  transition: transform 0.16s var(--ease);
}

.adv-caret.is-open {
  transform: rotate(180deg);
}

.filter-hint {
  font-size: 11.5px;
  color: var(--mauth-text-faint);
}

/* 非「自定义」时起止框锁定：它们是时间档位的产物，不是第二个时间筛选项 */
.toolbar--filters input[type='datetime-local']:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.filter-sep {
  width: 1px;
  height: 18px;
  background: var(--mauth-border);
}

.filter-tilde {
  color: var(--mauth-text-faint);
  font-size: 12px;
}

.oper-col-act {
  width: 1%;
  text-align: left;
  white-space: nowrap;
}

/* 时间两行：日期 / 时分秒（单行要 141px，两行 90px 就够） */
.oper-time {
  /*
   * 🔴 不要给 `<td>` 写 `display: flex`：一旦 td 变成 flex 容器，它就不再是
   *    table-cell，`vertical-align: middle` 完全失效 —— 表现就是"时间没竖直居中"。
   *    这里只用 inline 排布（两个 span 天然一行），竖直居中交给单元格本身。
   */
  line-height: 1.25;
  font-size: 11.5px;
  /* 日期与时分秒一行：两行会把行高抬高，读起来像两条记录 */
  white-space: nowrap;
}

.oper-time__hms {
  margin-left: 6px;
  color: var(--mauth-text-soft);
}

/* 9 列表格：单元格内边距比全局 16px 收窄到 10px，否则长路径会把
   IP 与详情按钮一起顶出容器（`.table-wrap` 虽有横向滚动，但被切一半更难看） */
.oper-table th,
.oper-table td {
  padding: 0 10px;
}

/*
 * 🔴 行高必须交给内容，不能沿用全局的固定 `height: var(--row-h)`
 *
 * `.table td { height: 44px }` 是**固定值**：只要某格内容比它高（时间 + 事件码、
 * 两行来源），文字就会溢出到下一行，而边框仍画在固定高度处 —— 视觉上就是
 * "分割线断开、每行没对齐"。这里改成 auto + 统一上下内边距，行高由内容决定，
 * 边框永远落在本行底部。
 */
.oper-table td {
  height: auto;
  padding-top: 7px;
  padding-bottom: 7px;
  vertical-align: middle;
}

/* 行与行之间的线画在 tr 上：单靠每个 td 的 border 在内容高度不一时会拼不齐 */
.oper-table tbody tr {
  border-bottom: 1px solid color-mix(in srgb, var(--mauth-border) 78%, transparent);
}

.oper-table tbody td {
  border-bottom: 0;
}

/* 事件列：摘要一行截断（全文进 title），事件码一行小字垫在下方 —— 行高才稳定 */
/* 操作者是正文内容，不是链接/强调：整列发蓝会让人以为可以点 */
.oper-actor {
  color: var(--mauth-text);
}

.oper-event {
  vertical-align: middle;
}

/* 摘要为主：正文色、可读字号，最多两行 */
.oper-event__summary {
  /* 单行 + 省略号：两行会让行高参差，扫表时很难对齐；全文在 title 里 */
  display: block;
  -webkit-line-clamp: 1;
  white-space: nowrap;
  text-overflow: ellipsis;
  /* 限宽交给列宽决定：写死 320px 会在 236px 的列里溢出到路径列 */
  max-width: 100%;
  overflow: hidden;
  font-family: inherit;
  font-size: 12.5px;
  line-height: 1.5;
  color: var(--mauth-text);
}

/* 事件码现在是独立列（td）：等宽小字，长码截断 + title */
.oper-event__code {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 10.5px;
  letter-spacing: 0.02em;
  color: var(--mauth-text-faint);
}

/* 模块名最多 6-8 个字符（admin / posecraft），给固定宽度免得它撑走整列 */
.oper-module {
  max-width: 76px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 来源列两行：IP 在上、设备码缩写在下。
   设备码给固定宽度 + 省略号，不参与表格自动布局的宽度竞争 */
.oper-origin {
  vertical-align: middle;
}

.oper-origin > span {
  display: block;
  white-space: nowrap;
}

.oper-origin__dev {
  max-width: 116px;
  overflow: hidden;
  text-overflow: ellipsis;
  margin-top: 2px;
  font-size: 10.5px;
  color: var(--mauth-text-faint);
}

.oper-origin__dev.is-empty {
  opacity: 0.7;
}

.oper-table tbody td {
  height: auto;
  padding-top: 7px;
  padding-bottom: 7px;
}

/* 路径截断：`max-width` 写在单元格上在 auto 布局里不稳，套一层行内块才可靠。
   宽度给**像素**而不是 100% - 百分比在 auto 表格里会退回内容宽度（等于没限制）。 */
.oper-pathtext {
  display: inline-block;
  max-width: 180px;
  overflow: hidden;
  text-overflow: ellipsis;
  vertical-align: bottom;
}
</style>

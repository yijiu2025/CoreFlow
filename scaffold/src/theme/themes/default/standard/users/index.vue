<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
const { t: t } = useI18n();

/**
 * 珍珠玻璃 · 用户管理版式
 *
 * 版式只负责"长什么样"：左侧部门树、筛选条、表格 / 卡片、批量条、四个弹窗都由
 * 容器算好（`views/system/Users.vue`），契约见 `theme/views/users.ts`。
 * 「能不能删 / 能不能改」的判断全在容器（`can*` 与 `verdictOf/hintOf`），版式只显示结论。
 *
 * @author yijiu2025
 * @since 2026-11-15
 */
import { Check, Download, Pencil, Plus, Radio, Search, ShieldAlert, ShieldCheck, SlidersHorizontal, Upload, UserCheck, UserX, X } from 'lucide-vue-next';
import AppIcon from '@/components/ui/AppIcon.vue';
import GrantHistoryDialog from '@/components/business/GrantHistoryDialog.vue';
import BatchGrantDialog from '@/components/business/BatchGrantDialog.vue';
import UserDangerDialog from '@/components/business/UserDangerDialog.vue';
import UserEditDialog from '@/components/business/UserEditDialog.vue';
import UserImportDialog from '@/components/business/UserImportDialog.vue';
import type { UsersViewContext } from '@/theme/views/users';
import type { UserRow } from '@/api/types';

const props = defineProps<{ ctx: UsersViewContext }>();

/*
 * 把 ctx 平铺回模板原来的名字 —— 搬迁前模板用的是这些名字，逐字保留就不用逐行改。
 * 解构出来的是**同一个 Ref**（不是快照），响应性与 `.value` 写法都不变。
 */
const {
  device, rows, total, loading, errorMessage, query, options, filterMode, collapsedDept,
  deptFlat, currentDeptName, selected, allSelected, someSelected, selectedUsers,
  grantTarget, dangerTarget, batchOpen, importOpen, editingTarget, dialogOpen, pageCount,
  grantAdjustable, canCreate, canUpdate, canExport, canImport, canGrants, canRead,
  canDeleteUser, canTempPassword, canDeactivateApp, canOpenDanger,
  verdictOf, hintOf, deletionHint, initialOf, toggleDept, switchFilterMode, pickDept, openProfile,
  load, search, resetQuery, toggleNoRole, toggleOnline, turnPage, toggleSelect, toggleSelectAll, openGrants, openDanger,
  refreshAfterDanger, onImported, adjustFromGrants, onBatchDone, openCreate, openEdit,
  onUserSaved, toggleStatus, exportCsv
} = props.ctx;

/**
 * 手机端筛选抽屉：把次级筛选（应用 / 状态 / 无角色 / 部门模式）收进一个按钮，
 * 工具栏只留搜索框 + 筛选入口 + 主操作。判据用 device，桌面端完全走原工具栏。
 */
const filterOpen = ref(false);
const activeFilterCount = computed(() => {
  let n = 0;
  if (query.appId) n++;
  if (query.status !== null) n++;
  if (query.noRole) n++;
  if (query.online) n++;
  if (query.onlineApp) n++;
  if (filterMode.value === 'dept' && query.deptId !== null) n++;
  return n;
});

/** 桌面筛选浮层：与手机抽屉共用 activeFilterCount，但用「点外部关闭」的下拉面板 */
const filterPopoverOpen = ref(false);
const filterPopoverRef = ref<HTMLElement | null>(null);

/** 触发按钮与面板同在容器内，点按钮 / 面板不会误关，点页面别处才关 */
function onDocClick(e: MouseEvent): void {
  if (!filterPopoverOpen.value) return;
  const el = filterPopoverRef.value;
  if (el && e.target instanceof Node && !el.contains(e.target)) {
    filterPopoverOpen.value = false;
  }
}
onMounted(() => document.addEventListener('click', onDocClick));
onBeforeUnmount(() => document.removeEventListener('click', onDocClick));

/** 面板「完成」：下拉框的改动在关闭时统一查询，避开 v-model 与查询的时序竞争 */
function finishFilter(): void {
  search();
  filterPopoverOpen.value = false;
}

/**
 * 在线状态列的相对时间：无有效会话时回落到最近登录时间。
 * 与工作台 ago() 同口径（刚刚 / N 分钟前 / N 小时前 / N 天前），
 * 版式层不 import 业务视图，所以独立一份。
 */
function lastSeen(iso: string | null | undefined): string {
  if (!iso) return t('从未登录');
  const time = new Date(iso).getTime();
  if (Number.isNaN(time)) return '—';
  const diff = Date.now() - time;
  if (diff < 60000) return t('刚刚');
  const minutes = Math.floor(diff / 60000);
  if (minutes < 60) return `${minutes} ${t('分钟前')}`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} ${t('小时前')}`;
  return `${Math.floor(hours / 24)} ${t('天前')}`;
}

/** 应用 id → 中文名（候选来自 userOptions().apps），找不到就原样展示 */
function appNameOf(id: string | null | undefined): string {
  if (!id) return '';
  return options.value?.apps?.find(app => app.id === id)?.label || id;
}

/** 在线状态列文案：在线带来源应用，离线带最近登录应用 */
function onlineText(row: UserRow): string {
  if (row.online) {
    const apps = row.onlineApps?.length ? row.onlineApps.map(appNameOf).join(' / ') : '';
    return apps ? `在线 · ${apps}` : t('在线');
  }
  const when = lastSeen(row.lastActiveAt);
  return row.lastLoginApp ? `${when} · ${appNameOf(row.lastLoginApp)}` : when;
}
</script>

<template>
  <div>
    <div class="page__head">
      <h2 class="page__title">{{ t('用户管理') }}</h2>
      <span class="page__sub">{{ t('共') }}{{ total }}{{ t('人') }}</span>
    </div>

    <!--
      工具栏通栏（100% 宽），**不放在右侧主列里**：部门树只在「按部门」时出现，
      若工具栏与它同列，切模式时整行会横向平移；放在这里则宽度恒定、位置恒定，
      部门树出现时只在下方让出左侧一列。
    -->
    <!--
      手机端工具栏：搜索框 + 筛选入口 + 主操作（其余筛选收进抽屉）。
      桌面端完全走下面那条原工具栏 —— 判据用 device，不用 CSS 隐藏，
      避免桌面端 DOM 里还留着两套控件导致守卫 / 事件重复。
    -->
    <div v-if="device === 'mobile'" class="toolbar toolbar--mobile">
      <input
        v-model="query.keyword"
        class="input user-search"
        :placeholder="t('账号 / 邮箱 / 设备码')"
        :title="t('账号、邮箱、设备码（含片段）任一项匹配')"
        @keyup.enter="search"
      />
      <button
        class="btn btn--sm toolbar-filter-btn"
        type="button"
        :aria-expanded="filterOpen"
        :aria-label="t('筛选')"
        @click="filterOpen = true"
      >
        <SlidersHorizontal :size="15" />
        <span>{{ t('筛选') }}</span>
        <span v-if="activeFilterCount" class="filter-badge">{{ activeFilterCount }}</span>
      </button>
      <button
        v-if="canCreate"
        class="btn btn--primary btn--sm toolbar-create-btn"
        type="button"
        @click="openCreate"
      >
        <Plus :size="15" /> {{ t('新建') }}
      </button>
    </div>

    <!-- 筛选抽屉（手机端）：遮罩 + 底部面板，点遮罩 / 关闭按钮收起 -->
    <Teleport to="body">
      <Transition name="filter-sheet">
        <div v-if="device === 'mobile' && filterOpen" class="filter-sheet-mask" v-mask-close="() => (filterOpen = false)">
          <div class="filter-sheet" role="dialog" :aria-label="t('筛选条件')" @click.stop>
            <header class="filter-sheet__head">
              <span class="filter-sheet__grip"></span>
              <h3>{{ t('筛选条件') }}</h3>
              <button class="filter-sheet__close" type="button" :aria-label="t('关闭')" @click="filterOpen = false">
                <X :size="18" />
              </button>
            </header>

            <div class="filter-sheet__body">
              <div class="filter-sheet__field">
                <label>{{ t('筛选方式') }}</label>
                <div class="tabbar">
                  <button type="button" class="tab" :class="{ 'is-on': filterMode === 'all' }" @click="switchFilterMode('all')">
                    {{ t('全部用户') }}
                  </button>
                  <button type="button" class="tab" :class="{ 'is-on': filterMode === 'dept' }" @click="switchFilterMode('dept')">
                    {{ t('按部门') }}
                  </button>
                </div>
              </div>

              <div v-if="options.apps?.length" class="filter-sheet__field">
                <label>{{ t('应用') }}</label>
                <select v-model="query.appId" class="select">
                  <option :value="null">{{ t('全部应用') }}</option>
                  <option v-for="app in options.apps" :key="app.id" :value="app.id">{{ app.label }}</option>
                </select>
              </div>

              <div v-if="options.apps?.length" class="filter-sheet__field">
                <label>{{ t('在线应用') }}</label>
                <select v-model="query.onlineApp" class="select">
                  <option :value="null">{{ t('全部') }}</option>
                  <option v-for="app in options.apps" :key="app.id" :value="app.id">{{ app.label }}</option>
                </select>
              </div>

              <div class="filter-sheet__field">
                <label>{{ t('状态') }}</label>
                <select v-model.number="query.status" class="select">
                  <option :value="null">{{ t('全部状态') }}</option>
                  <option :value="1">{{ t('正常') }}</option>
                  <option :value="0">{{ t('冻结') }}</option>
                  <option :value="-2">{{ t('待注销') }}</option>
                  <option :value="-1">{{ t('注销') }}</option>
                </select>
              </div>

              <button
                class="filter-sheet__toggle"
                type="button"
                :aria-pressed="query.noRole"
                @click="toggleNoRole"
              >
                <ShieldAlert :size="17" />
                <span>{{ t('只看无角色账号') }}</span>
                <span class="filter-sheet__check" :class="{ 'is-on': query.noRole }">
                  <Check v-if="query.noRole" :size="14" />
                </span>
              </button>

              <button
                class="filter-sheet__toggle"
                type="button"
                :aria-pressed="query.online"
                @click="toggleOnline"
              >
                <Radio :size="17" />
                <span>{{ t('只看在线用户') }}</span>
                <span class="filter-sheet__check" :class="{ 'is-on': query.online }">
                  <Check v-if="query.online" :size="14" />
                </span>
              </button>

              <div class="filter-sheet__secondary">
                <button v-if="canImport" class="btn btn--sm" type="button" @click="importOpen = true; filterOpen = false">
                  <Upload :size="15" /> {{ t('导入') }}
                </button>
                <button v-if="canExport" class="btn btn--sm" type="button" @click="exportCsv; filterOpen = false">
                  <Download :size="15" /> {{ t('导出') }}
                </button>
              </div>
            </div>

            <footer class="filter-sheet__foot">
              <button class="btn btn--ghost" type="button" @click="resetQuery">{{ t('清空') }}</button>
              <button class="btn btn--primary" type="button" @click="search(); filterOpen = false">
                <Search :size="16" /> {{ t('查询') }}
              </button>
            </footer>
          </div>
        </div>
      </Transition>
    </Teleport>

    <!-- 桌面端原工具栏 -->
    <div v-if="device !== 'mobile'" class="toolbar">
      <!-- 筛选方式（全部用户 / 按部门）已收进「筛选」浮层 -->
      <!--
        一个框搜三样：账号 / 邮箱 / 设备码（后端 `keyword` 三选一命中）。
        设备码原本是第二个输入框 —— 但用户并不知道自己想找的是"人"还是"机器"，
        分成两个框只会让人先猜一次；合并后输入什么都能找到。
      -->
      <input
        v-model="query.keyword"
        class="input user-search"
        :placeholder="t('账号 / 邮箱 / 设备码')"
        :title="t('账号、邮箱、设备码（含片段）任一项匹配；设备码会连同历史会话一起找')"
        @keyup.enter="search"
      />
      <!-- 次级筛选全部收进这个下拉：基础 / 应用 / 账号状态三组，不再一排挤 8 个控件 -->
      <div ref="filterPopoverRef" class="filter-popover">
        <button
          class="btn btn--sm filter-trigger"
          type="button"
          :aria-expanded="filterPopoverOpen"
          @click="filterPopoverOpen = !filterPopoverOpen"
        >
          <SlidersHorizontal :size="15" />
          <span>{{ t('筛选') }}</span>
          <span v-if="activeFilterCount" class="filter-badge">{{ activeFilterCount }}</span>
        </button>

        <div v-if="filterPopoverOpen" class="filter-popover__panel" role="dialog" :aria-label="t('筛选条件')">
          <header class="filter-popover__head">
            <span>{{ t('筛选条件') }}</span>
            <button
              class="filter-popover__close"
              type="button"
              :aria-label="t('关闭')"
              @click="filterPopoverOpen = false"
            >
              <X :size="16" />
            </button>
          </header>

          <div class="filter-popover__body">
            <div class="filter-popover__field">
              <label>{{ t('筛选方式') }}</label>
              <div class="tabbar">
                <button type="button" class="tab" :class="{ 'is-on': filterMode === 'all' }" @click="switchFilterMode('all')">
                  {{ t('全部用户') }}
                </button>
                <button type="button" class="tab" :class="{ 'is-on': filterMode === 'dept' }" @click="switchFilterMode('dept')">
                  {{ t('按部门') }}
                </button>
              </div>
            </div>

            <div v-if="options.apps?.length" class="filter-popover__field">
              <label>{{ t('所属应用') }} <small>{{ t('账号归属') }}</small></label>
              <select v-model="query.appId" class="select">
                <option :value="null">{{ t('全部应用') }}</option>
                <option v-for="app in options.apps" :key="app.id" :value="app.id">{{ app.label }}</option>
              </select>
            </div>

            <div v-if="options.apps?.length" class="filter-popover__field">
              <label>{{ t('在线应用') }} <small>{{ t('在线会话来源') }}</small></label>
              <select v-model="query.onlineApp" class="select">
                <option :value="null">{{ t('全部') }}</option>
                <option v-for="app in options.apps" :key="app.id" :value="app.id">{{ app.label }}</option>
              </select>
            </div>

            <div class="filter-popover__field">
              <label>{{ t('状态') }}</label>
              <select v-model.number="query.status" class="select">
                <option :value="null">{{ t('全部状态') }}</option>
                <option :value="1">{{ t('正常') }}</option>
                <option :value="0">{{ t('冻结') }}</option>
                <option :value="-2">{{ t('待注销') }}</option>
                <option :value="-1">{{ t('注销') }}</option>
              </select>
            </div>

            <button class="filter-popover__toggle" type="button" :aria-pressed="query.noRole" @click="toggleNoRole">
              <ShieldAlert :size="16" />
              <span>{{ t('只看无角色账号') }}</span>
              <span class="filter-sheet__check" :class="{ 'is-on': query.noRole }">
                <Check v-if="query.noRole" :size="13" />
              </span>
            </button>

            <button class="filter-popover__toggle" type="button" :aria-pressed="query.online" @click="toggleOnline">
              <Radio :size="16" />
              <span>{{ t('只看在线用户') }}</span>
              <span class="filter-sheet__check" :class="{ 'is-on': query.online }">
                <Check v-if="query.online" :size="13" />
              </span>
            </button>
          </div>

          <footer class="filter-popover__foot">
            <button class="btn btn--ghost" type="button" @click="resetQuery">{{ t('清空') }}</button>
            <button class="btn btn--primary" type="button" @click="finishFilter">{{ t('完成') }}</button>
          </footer>
        </div>
      </div>

      <!--
        操作组整块靠右。不用 `toolbar__spacer` 撑开：换行时撑开的空白会把
        下一个按钮顶到**行首**（实测「新建用户」会孤零零落到左侧），
        而整组带 `margin-left:auto` 换行后依然贴右，视觉上始终是一组操作。
      -->
      <div class="toolbar__actions">
        <button
          v-if="canUpdate && selected.size > 0"
          class="btn btn--primary btn--sm"
          type="button"
          @click="batchOpen = true"
        >
          <ShieldCheck :size="15" />{{ t('批量授权（') }}{{ selected.size }}）
        </button>
        <button
          v-if="canImport"
          class="btn btn--sm"
          type="button"
          :title="t('按 CSV 批量创建账号')"
          @click="importOpen = true"
        >
          <Upload :size="15" /> {{ t('导入') }}
        </button>
        <button
          v-if="canExport"
          class="btn btn--sm"
          type="button"
          :title="t('按当前筛选条件导出 CSV')"
          @click="exportCsv"
        >
          <Download :size="15" /> {{ t('导出') }}
        </button>
        <button
          v-if="canCreate"
          class="btn btn--primary btn--sm"
          type="button"
          @click="openCreate"
        >
          <Plus :size="15" /> {{ t('新建用户') }}
        </button>
      </div>
    </div>

    <div class="users-body">
      <!-- 部门树：只有「按部门」模式才出现（不占工具栏的位置，工具栏在它上方通栏） -->
      <aside v-if="filterMode === 'dept'" class="dept" :aria-label="t('部门筛选')">
        <header class="dept__head">
          <span class="dept__title">{{ t('部门') }}</span>
          <span v-if="query.deptId !== null" class="dept__current">{{ currentDeptName }}</span>
        </header>
        <div class="dept__list" role="tree">
          <button
            type="button"
            role="treeitem"
            :aria-selected="query.deptId === null"
            :class="['dept__item', { 'is-on': query.deptId === null }]"
            @click="pickDept(null)"
          >
            <span class="dept__name">{{ t('全部用户') }}</span>
          </button>
          <div v-for="item in deptFlat" :key="item.node.id" class="dept__row">
            <button
              v-if="item.hasChildren"
              type="button"
              class="dept__twist"
              :aria-label="collapsedDept.has(item.node.id) ? t('展开') : t('收起')"
              :aria-expanded="!collapsedDept.has(item.node.id)"
              :style="{ marginLeft: `${2 + item.depth * 14}px` }"
              @click.stop="toggleDept(item.node.id)"
            >
              <AppIcon name="chevronRight" :size="12" :class="{ 'is-open': !collapsedDept.has(item.node.id) }" />
            </button>
            <span v-else class="dept__twist is-leaf" :style="{ marginLeft: `${2 + item.depth * 14}px` }" />
            <button
              type="button"
              role="treeitem"
              :aria-selected="query.deptId === item.node.id"
              :class="['dept__item', { 'is-on': query.deptId === item.node.id }]"
              @click="pickDept(item.node.id)"
            >
              <span class="dept__name">{{ item.node.name }}</span>
            </button>
          </div>
          <p v-if="deptFlat.length === 0" class="dept__empty">{{ t('暂无部门') }}</p>
        </div>
      </aside>

      <div class="users-body__main">
        <p v-if="errorMessage" class="tag tag--off">{{ errorMessage }}</p>

        <section class="panel">
          <div v-if="device !== 'mobile'" class="table-wrap">
            <table class="table">
              <colgroup>
                <col style="width: 36px" />
                <col style="width: 95px" />
                <col style="width: 122px" />
                <col style="width: 78px" />
                <col style="width: 52px" />
                <col style="width: 110px" />
                <col style="width: 70px" />
                <col style="width: 58px" />
                <col style="width: 150px" />
                <col style="width: 168px" />
              </colgroup>
              <thead>
                <tr>
                  <th class="col-check">
                    <input
                      type="checkbox"
                      :checked="allSelected"
                      :indeterminate.prop="someSelected"
                      :aria-label="t('全选本页')"
                      @change="toggleSelectAll"
                    />
                  </th>
                  <th>{{ t('账号') }}</th>
                  <th>{{ t('邮箱') }}</th>
                  <th>{{ t('部门') }}</th>
                  <!-- 职级决定"能不能动这一行"（见 manageable），也是灰行的解释 -->
                  <th>{{ t('职级') }}</th>
                  <th>{{ t('角色') }}</th>
                  <th>{{ t('岗位') }}</th>
                  <th>{{ t('状态') }}</th>
                  <th>{{ t('在线状态') }}</th>
                  <th class="col-actions">{{ t('操作') }}</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="row in rows"
                  :key="row.id"
                  :class="{ 'is-picked': selected.has(row.id), 'is-locked': row.manageable === false }"
                  class="row-clickable"
                  @click="openProfile(row)"
                >
                  <!-- 勾选不该连带打开详情抽屉：click 冒泡到 tr 上会触发 openProfile -->
                  <td class="col-check" @click.stop>
                    <input
                      type="checkbox"
                      :checked="selected.has(row.id)"
                      :aria-label="`选择 ${row.username}`"
                      @change="toggleSelect(row.id)"
                    />
                  </td>
                  <td>{{ row.username }}</td>
                  <td>{{ row.email || '—' }}</td>
                  <td>{{ row.dept_name || '—' }}</td>
                  <td class="mono">{{ row.rank_level ?? 0 }}</td>
                  <td>
                    <!-- 无角色不是"没填"，是"对非超管不存在"：必须显式标出来，否则看着像数据缺失 -->
                    <span
                      v-if="!row.role_names"
                      class="tag tag--warn"
                      :title="t('没有任何有效角色：非超管看不到该账号，需要补授权')"
                      >{{ t('无角色') }}</span
                    >
                    <template v-else>{{ row.role_names }}</template>
                  </td>
                  <td>{{ row.post_names || '—' }}</td>
                  <td>
                    <!-- 待执行删除：必须在列表里看得见，否则管理员会以为没删成功又点一次 -->
                    <span
                      v-if="row.deletion"
                      class="tag tag--warn"
                      :title="`${row.deletion.scope === 'all' ? '账号删除' : row.deletion.app_id + ' 注销'} · 到期 ${row.deletion.scheduled_at}`"
                    >
                      待注销 · {{ deletionHint(row.deletion.scheduled_at) }}
                    </span>
                    <span v-else-if="row.status === -2" class="tag tag--warn">待注销</span>
                    <span v-else class="tag" :class="row.status === 1 ? 'tag--ok' : 'tag--off'">
                      {{ row.status === 1 ? '正常' : row.status === 0 ? '冻结' : '注销' }}
                    </span>
                  </td>
                  <td>
                    <span v-if="row.online" class="on-dot on-dot--live" :title="onlineText(row)">
                      <i class="on-dot__bulb" aria-hidden="true" /><span class="on-dot__text">{{ onlineText(row) }}</span>
                    </span>
                    <span v-else class="on-dot" :title="onlineText(row)">
                      <span class="on-dot__text">{{ onlineText(row) }}</span>
                    </span>
                  </td>
                  <td class="col-actions" @click.stop>
                    <button
                      v-if="canGrants"
                      class="btn btn--ghost btn--sm btn--icon"
                      type="button"
                      title="授权记录"
                      aria-label="授权记录"
                      @click="openGrants(row)"
                    >
                      <ShieldCheck :size="14" />
                    </button>
                    <!--
                  高危入口：删除账号 / 注销应用账号 / 临时密码。
                  按 isSuper + 权限码隐藏（普通管理员不显示），服务端才是闸门。
                -->
                    <button
                      v-if="canOpenDanger && !row.deletion"
                      class="btn btn--ghost btn--sm btn--icon danger-trigger"
                      type="button"
                      :disabled="!verdictOf(row).ok"
                      :title="
                        verdictOf(row).ok ? '账号高危操作（删除 / 应用注销 / 临时密码）' : hintOf(row, '高危操作')
                      "
                      aria-label="高危操作"
                      @click="openDanger(row)"
                    >
                      <ShieldAlert :size="14" />
                    </button>
                    <button
                      v-else-if="canOpenDanger && row.deletion"
                      class="btn btn--ghost btn--sm btn--icon danger-trigger"
                      type="button"
                      title="查看/撤销待执行的注销"
                      aria-label="查看待执行注销"
                      @click="openDanger(row)"
                    >
                      <ShieldAlert :size="14" />
                    </button>
                    <button
                      v-if="canUpdate"
                      class="btn btn--ghost btn--sm btn--icon"
                      type="button"
                      :disabled="!verdictOf(row).ok"
                      :title="hintOf(row, '编辑')"
                      aria-label="编辑"
                      @click="openEdit(row)"
                    >
                      <Pencil :size="14" />
                    </button>
                    <button
                      v-if="canUpdate"
                      class="btn btn--ghost btn--sm btn--icon"
                      type="button"
                      :disabled="!verdictOf(row).ok"
                      :title="hintOf(row, row.status === 1 ? '冻结' : '启用')"
                      :aria-label="row.status === 1 ? '冻结' : '启用'"
                      @click="toggleStatus(row)"
                    >
                      <UserX v-if="row.status === 1" :size="14" />
                      <UserCheck v-else :size="14" />
                    </button>
                  </td>
                </tr>
                <tr v-if="!loading && rows.length === 0">
                  <td colspan="10">
                    <div class="empty">没有符合条件的用户</div>
                  </td>
                </tr>
                <tr v-if="loading">
                  <td colspan="10"><div class="empty">加载中…</div></td>
                </tr>
              </tbody>
            </table>
          </div>

          <!--
            手机端：一条一行。桌面表格在手机上会退化成「每行 6 个 label/value」的卡片，
            一屏只放得下一个人；这里只留「谁 + 怎么联系 + 是否可用」，
            其余信息点进详情页看（压栈，可返回）。
          -->
          <ul v-else class="mlist">
            <li
              v-for="row in rows"
              :key="row.id"
              class="m-user"
              role="button"
              tabindex="0"
              :aria-label="`${row.username}，${row.status === 1 ? '正常' : '冻结'}，查看详情`"
              @click="openProfile(row)"
              @keydown.enter.prevent="openProfile(row)"
            >
              <span class="m-user__avatar">
                <img v-if="row.avatar" :src="row.avatar" alt="" />
                <span v-else>{{ initialOf(row) }}</span>
              </span>
              <span class="m-user__main">
                <span class="m-user__name">{{ row.username }}</span>
                <span class="m-user__meta">
                  <span class="m-user__addr">{{ row.email || row.uid }}</span>
                  <em v-if="row.online" class="m-user__live" :title="onlineText(row)">{{ onlineText(row) }}</em>
                  <em v-else class="m-user__away" :title="onlineText(row)">{{ onlineText(row) }}</em>
                </span>
              </span>
              <span :class="['m-user__state', row.status === 1 ? 'is-on' : 'is-off']">
                {{ row.status === 1 ? '正常' : '冻结' }}
              </span>
              <AppIcon name="chevronRight" :size="14" class="m-user__arrow" />
            </li>
            <li v-if="loading" class="mlist__hint">加载中…</li>
            <li v-else-if="rows.length === 0" class="mlist__hint">没有符合条件的用户</li>
          </ul>

          <div class="pager">
            <span class="mono">第 {{ query.pageNum }} / {{ pageCount }} 页</span>
            <button class="btn btn--sm" type="button" :disabled="query.pageNum <= 1" @click="turnPage(-1)">
              上一页
            </button>
            <button class="btn btn--sm" type="button" :disabled="query.pageNum >= pageCount" @click="turnPage(1)">
              下一页
            </button>
          </div>
        </section>
      </div>
    </div>

    <!-- 用户详情走独立页面（`/system/user/:id`），这里不再挂抽屉 -->

    <!-- 用户表单：新建 / 编辑共用，详情页也用同一个组件（见 UserEditDialog） -->
    <UserEditDialog
      :open="dialogOpen"
      :target="editingTarget"
      :options="options"
      @close="dialogOpen = false"
      @saved="onUserSaved"
    />

    <!-- 授权记录：单个用户的时间线 -->
    <GrantHistoryDialog
      :user-id="grantTarget?.id ?? null"
      :username="grantTarget?.username ?? ''"
      :adjustable="grantAdjustable"
      @close="grantTarget = null"
      @adjust="adjustFromGrants"
    />

    <!-- 账号高危操作：删除（缓冲期）/ 应用注销 / 临时密码 -->
    <UserDangerDialog
      :user-id="dangerTarget?.id ?? null"
      :username="dangerTarget?.username ?? ''"
      :can-delete="canDeleteUser"
      :can-deactivate-app="canDeactivateApp"
      :can-temp="canTempPassword"
      @close="dangerTarget = null"
      @changed="refreshAfterDanger"
    />

    <!-- 批量导入：CSV 在浏览器解析成行，逐行结果回显 -->
    <UserImportDialog :open="importOpen" @close="importOpen = false" @done="onImported" />

    <!-- 批量授权：追加 / 移除同一组角色 -->
    <BatchGrantDialog
      v-if="batchOpen"
      :users="selectedUsers"
      :roles="options.roles"
      @close="batchOpen = false"
      @done="onBatchDone"
    />

  </div>
</template>

<style scoped>
/* 在线状态列：绿点 + 在线 / 灰字 + 相对时间，与看板在线口径同源 */
.on-dot {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  max-width: 100%;
  overflow: hidden;
  color: var(--mauth-text-soft);
  font-size: 12px;
  white-space: nowrap;
}

.on-dot__text {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

.on-dot--live {
  color: var(--mauth-tag-ok-ink, var(--mauth-success));
}

.on-dot__bulb {
  width: 6px;
  height: 6px;
  flex: 0 0 6px;
  border-radius: 50%;
  background: var(--mauth-success);
}

.m-user__live,
.m-user__away {
  flex: 0 1 auto;
  max-width: 130px;
  overflow: hidden;
  text-overflow: ellipsis;
  font-style: normal;
  font-size: 11px;
}

.m-user__live {
  color: var(--mauth-tag-ok-ink, var(--mauth-success));
}

.m-user__away {
  color: var(--mauth-text-soft);
}

/* 合并后的搜索框（账号 / 邮箱 / 设备码）：比原来两个框省约 200px，一行更从容 */
.user-search {
  width: 260px;
}

/* 勾选列：只放下复选框，宽度收到最小 */
.col-check {
  width: 36px;
  padding-right: 0;
}

.col-check input {
  accent-color: var(--mauth-primary);
  cursor: pointer;
}

/* 选中行：左侧一条主色提示，便于在长列表里找回自己勾了哪几行 */
.table tbody tr.is-picked {
  background: var(--mauth-primary-soft);
}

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

/* 高危入口：常态低调，只在悬停时泛红 —— 常红会让人对红色麻木 */
.danger-trigger:hover:not(:disabled) {
  color: color-mix(in srgb, var(--mauth-danger) 78%, var(--mauth-text));
  border-color: color-mix(in srgb, #ef4444 45%, var(--mauth-border-strong));
}

/* ── 左树右表 ── */
.users-body {
  display: flex;
  align-items: flex-start;
  gap: 14px;
}

/* 操作按钮组：整组靠右，换行时也整组一起走（见模板注释） */
.toolbar__actions {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-left: auto;
  flex: none;
}

.dept {
  flex: none;
  width: 188px;
  padding: 6px;
  border: 1px solid var(--mauth-border);
  border-radius: 10px;
  background: var(--mauth-surface);
}

.dept__head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 10px 8px;
}

.dept__title {
  font-size: 10.5px;
  letter-spacing: 0.1em;
  color: var(--mauth-text-faint);
}

.dept__current {
  max-width: 92px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11px;
  color: var(--mauth-text-mid);
}

.dept__list {
  display: flex;
  flex-direction: column;
  gap: 1px;
  max-height: 560px;
  overflow-y: auto;
}

.dept__item {
  display: flex;
  align-items: center;
  width: 100%;
  padding: 6px 10px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  text-align: left;
  font-size: 12.5px;
  line-height: 1.5;
  color: var(--mauth-text-mid);
  cursor: pointer;
  transition:
    background 0.15s var(--ease),
    color 0.15s var(--ease);
}

.dept__item:hover {
  background: var(--mauth-surface-2);
  color: var(--mauth-text);
}

/*
 * 选中：主色浅底 + 主色文字。
 * 不用左侧那道竖条 —— 圆角行 + 直角竖条在视觉上对不齐，像贴了张标签。
 * 浅底用的是 `--mauth-primary-soft`，换主题色时跟着变。
 */
.dept__item.is-on {
  background: var(--mauth-primary-soft);
  color: var(--mauth-primary);
  font-weight: 650;
}

.dept__name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dept__empty {
  margin: 0;
  padding: 8px 10px;
  font-size: 12px;
  color: var(--mauth-text-faint);
}

.users-body__main {
  flex: 1;
  min-width: 0;
}

/* 整行可点开详情；操作列自己 @click.stop */
.row-clickable {
  cursor: pointer;
}

.row-clickable:hover td {

/* 职级不高于自己的账号：能看见、能点开详情，但按钮全部禁用（见 Users.vue 的 verdictOf） */
.is-locked > td {
  opacity: 0.6;
}

.is-locked > td.col-actions {
  opacity: 1;
}

  background: var(--mauth-surface-2);
}

@media (max-width: 900px) {
  .users-body {
    flex-direction: column;
  }

  .dept {
    width: 100%;
  }

  .dept__list {
    max-height: 160px;
  }
}

/* 树行：折叠箭头 + 名称按钮同排 */
.dept__row {
  display: flex;
  align-items: center;
  gap: 2px;
}

.dept__twist {
  display: grid;
  place-items: center;
  flex: none;
  width: 16px;
  height: 16px;
  padding: 0;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--mauth-text-faint);
  cursor: pointer;
}

.dept__twist:hover {
  background: var(--mauth-surface-2);
  color: var(--mauth-text);
}

.dept__twist.is-leaf {
  cursor: default;
}

.dept__twist :deep(svg) {
  transition: transform 0.15s var(--ease);
}

.dept__twist :deep(svg.is-open) {
  transform: rotate(90deg);
}

.dept__row .dept__item {
  flex: 1;
  min-width: 0;
}
/* ── 手机端：一条一行的精简列表 ────────────────────────────────
   目标是"扫一眼知道有谁"，不是"在一屏里塞下所有字段"：
   头像 + 账号 + 邮箱（放不下就省略）+ 状态，点整行进详情页看全。 */
.m-user {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 56px;
  padding: 8px 12px;
  border-bottom: 1px solid color-mix(in srgb, var(--mauth-border) 78%, transparent);
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  transition: background 0.14s var(--ease);
}

.m-user:last-child {
  border-bottom: 0;
}

/* 手指按下就变色：手机上等 300ms 的 hover 才给反馈，等于没有反馈 */
.m-user:active {
  background: var(--mauth-press);
}

.m-user:focus-visible {
  outline: 2px solid var(--mauth-focus);
  outline-offset: -2px;
}

.m-user__avatar {
  display: grid;
  place-items: center;
  flex: none;
  width: 34px;
  height: 34px;
  overflow: hidden;
  border-radius: 50%;
  background: var(--mauth-primary-soft);
  color: var(--mauth-primary);
  font-size: 13px;
  font-weight: 600;
}

.m-user__avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

/* 🔴 min-width: 0 不能省：flex 子项默认不收缩，长邮箱会把状态和箭头挤出屏幕 */
.m-user__main {
  display: flex;
  align-items: baseline;
  gap: 8px;
  flex: 1;
  min-width: 0;
}

.m-user__name {
  flex: none;
  max-width: 48%;
  overflow: hidden;
  font-size: 13.5px;
  font-weight: 600;
  color: var(--mauth-text);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.m-user__meta {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  overflow: hidden;
  font-size: 12px;
  color: var(--mauth-text-faint);
  white-space: nowrap;
}

.m-user__addr {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* 状态只留一个点 + 两个字：正常＝灰字绿点（不抢注意力），冻结＝红字红点 */
.m-user__state {
  display: inline-flex;
  align-items: center;
  flex: none;
  gap: 4px;
  font-size: 11.5px;
  color: var(--mauth-text-faint);
}

.m-user__state::before {
  content: '';
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
}

.m-user__state.is-on::before {
  background: var(--mauth-success);
}

.m-user__state.is-off {
  color: var(--mauth-danger);
}

.m-user__arrow {
  flex: none;
  color: var(--mauth-text-faint);
  opacity: 0.7;
}

/* ── 桌面端筛选浮层：工具栏只留搜索 + 筛选 + 操作，次级条件收进下拉 ───────── */
.filter-popover {
  position: relative;
  flex: none;
}

.filter-trigger {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
}

.filter-popover__panel {
  position: absolute;
  top: calc(100% + 8px);
  left: 0;
  z-index: var(--z-picker-anchor, 1200);
  width: 316px;
  max-height: min(72vh, 560px);
  overflow-y: auto;
  border: 1px solid var(--mauth-border-strong);
  border-radius: var(--mauth-radius-md);
  background: var(--mauth-surface);
  box-shadow: var(--e2);
}

.filter-popover__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 14px;
  border-bottom: 1px solid var(--mauth-border);
  font-size: 13px;
  font-weight: 650;
  color: var(--mauth-text);
}

.filter-popover__close {
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  border: 0;
  border-radius: var(--mauth-radius-sm);
  background: transparent;
  color: var(--mauth-text-soft);
  cursor: pointer;
}

.filter-popover__close:hover {
  background: var(--mauth-hover);
  color: var(--mauth-text);
}

.filter-popover__body {
  display: grid;
  gap: 14px;
  padding: 14px;
}

.filter-popover__field {
  display: grid;
  gap: 7px;
}

.filter-popover__field label {
  display: flex;
  align-items: baseline;
  gap: 6px;
  font-size: 12px;
  font-weight: 600;
  color: var(--mauth-text-soft);
}

/* 两个「应用」字段用副标签点破差异：一个是账号归属，一个是在线会话来源 */
.filter-popover__field label small {
  font-size: 10.5px;
  font-weight: 400;
  color: var(--mauth-text-faint);
}

.filter-popover__field .select,
.filter-popover__field .tabbar {
  width: 100%;
}

.filter-popover__toggle {
  display: flex;
  align-items: center;
  gap: 9px;
  min-height: 36px;
  padding: 0 2px;
  border: 0;
  background: none;
  color: var(--mauth-text);
  font: inherit;
  font-size: 12.5px;
  cursor: pointer;
}

.filter-popover__foot {
  display: flex;
  gap: 8px;
  padding: 12px 14px;
  border-top: 1px solid var(--mauth-border);
}

.filter-popover__foot .btn {
  flex: 1;
}

/* ── 手机端工具栏 / 筛选抽屉 ─────────────────────────────────────────── */
.toolbar--mobile {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto;
  align-items: center;
  gap: 8px;
}

.toolbar--mobile .user-search {
  width: 100%;
  min-width: 0;
}

.toolbar-filter-btn {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  white-space: nowrap;
}

.filter-badge {
  display: inline-grid;
  place-items: center;
  min-width: 17px;
  height: 17px;
  padding: 0 4px;
  border-radius: var(--gl-pill, 999px);
  background: var(--mauth-primary);
  color: var(--mauth-on-primary, #fff);
  font-size: 10px;
  font-weight: 700;
  line-height: 1;
}

.toolbar-create-btn {
  white-space: nowrap;
}

/* Teleport 到 body，scoped 属性仍生效（Vue 会给 Teleport 内容带上同一 scope id） */
.filter-sheet-mask {
  position: fixed;
  inset: 0;
  z-index: 1200;
  display: flex;
  align-items: flex-end;
  background: var(--mauth-overlay, rgba(0, 0, 0, 0.34));
  -webkit-backdrop-filter: blur(4px);
  backdrop-filter: blur(4px);
}

.filter-sheet {
  width: 100%;
  max-height: 82vh;
  overflow-y: auto;
  padding-bottom: env(safe-area-inset-bottom, 0px);
  border-top: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-lg) var(--mauth-radius-lg) 0 0;
  background: var(--mauth-surface);
  box-shadow: var(--e3);
}

.filter-sheet__head {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 18px 16px 10px;
}

.filter-sheet__grip {
  position: absolute;
  top: 7px;
  left: 50%;
  width: 36px;
  height: 4px;
  border-radius: var(--gl-pill, 999px);
  background: var(--mauth-border-strong);
  transform: translateX(-50%);
}

.filter-sheet__head h3 {
  margin: 0;
  font-size: 16px;
  font-weight: 650;
  color: var(--mauth-text);
}

.filter-sheet__close {
  position: absolute;
  top: 14px;
  right: 14px;
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border: 0;
  border-radius: 50%;
  background: var(--mauth-hover);
  color: var(--mauth-text-soft);
  cursor: pointer;
}

.filter-sheet__body {
  display: grid;
  gap: 14px;
  padding: 6px 16px 14px;
}

.filter-sheet__field {
  display: grid;
  gap: 7px;
}

.filter-sheet__field label {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--mauth-text-soft);
}

.filter-sheet__field .select,
.filter-sheet__field .tabbar {
  width: 100%;
}

.filter-sheet__toggle {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 44px;
  padding: 0 2px;
  border: 0;
  background: none;
  color: var(--mauth-text);
  font: inherit;
  font-size: 13.5px;
  cursor: pointer;
}

.filter-sheet__check {
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  margin-left: auto;
  border: 1.5px solid var(--mauth-border-strong);
  border-radius: 6px;
  color: var(--mauth-on-primary, #fff);
}

.filter-sheet__check.is-on {
  border-color: var(--mauth-primary);
  background: var(--mauth-primary);
}

.filter-sheet__secondary {
  display: flex;
  gap: 8px;
  padding-top: 4px;
  border-top: 1px solid var(--mauth-border);
}

.filter-sheet__foot {
  display: flex;
  gap: 10px;
  padding: 12px 16px;
  border-top: 1px solid var(--mauth-border);
}

.filter-sheet__foot .btn {
  flex: 1;
  min-height: 40px;
}

.filter-sheet-enter-active,
.filter-sheet-leave-active {
  transition: opacity 0.18s var(--ease);
}

.filter-sheet-enter-active .filter-sheet,
.filter-sheet-leave-active .filter-sheet {
  transition: transform 0.22s var(--ease);
}

.filter-sheet-enter-from,
.filter-sheet-leave-to {
  opacity: 0;
}

.filter-sheet-enter-from .filter-sheet,
.filter-sheet-leave-to .filter-sheet {
  transform: translateY(100%);
}

/* 窄屏：部门树从"左侧一列"变成"列表上方一块"，否则 188px 会把列表压成一条 */
@media (max-width: 820px) {
  .users-body {
    display: block;
  }

  .dept {
    width: auto;
    max-height: 168px;
    margin-bottom: 10px;
    overflow-y: auto;
  }
}
</style>

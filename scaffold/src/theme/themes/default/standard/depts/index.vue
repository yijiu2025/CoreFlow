<script setup lang="ts">
import { useI18n } from 'vue-i18n';
const { t: t } = useI18n();

/**
 * 珍珠玻璃 · 部门管理版式
 *
 * 版式只负责"长什么样"：树形列表 / 组织架构画布、成员条、变更溯源与表单弹窗都由
 * 容器算好（`views/system/Depts.vue`），契约见 `theme/views/depts.ts`。
 * 展平、过滤、折叠、成员累加只算一次，版式不各自 walk 一遍树。
 *
 * @author yijiu2025
 * @since 2026-11-15
 */
import { computed, ref } from 'vue';
import {
  Check,
  ChevronRight,
  Filter,
  History,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X
} from 'lucide-vue-next';
import UserPicker from '@/components/ui/UserPicker.vue';
import DeptHistoryDialog from '@/components/business/DeptHistoryDialog.vue';
import ReadOnlyTag from '@/components/ui/ReadOnlyTag.vue';
import type { DeptsViewContext } from '@/theme/views/depts';

const props = defineProps<{ ctx: DeptsViewContext }>();

/*
 * 把 ctx 平铺回模板原来的名字 —— 搬迁前模板用的是这些名字，逐字保留就不用逐行改。
 * 解构出来的是**同一个 Ref**（不是快照），响应性与 `.value` 写法都不变。
 */
const {
  device,
  canvas,
  trees,
  loading,
  errorMessage,
  collapsed,
  altView,
  selectedId,
  query,
  dialogOpen,
  submitting,
  historyTarget,
  editingId,
  form,
  errors,
  filtering,
  rows,
  summary,
  selectedPath,
  selected,
  members,
  membersTotal,
  membersLoading,
  parentOptions,
  canCreate,
  canUpdate,
  canDelete,
  load,
  barWidth,
  membersOf,
  descendantsOf,
  toggle,
  expandAll,
  collapseAll,
  openCreate,
  openEdit,
  onLeaderPicked,
  submit,
  remove
} = props.ctx;

/*
 * 版式自己的瞬时 UI 状态：筛选抽屉 / 「···」动作面板 / 手机卡片内的小菜单。
 * 这些不进 ctx —— 它们只描述"此刻面板开没开"，不属于容器算出来的业务数据。
 */
const filterOpen = ref(false);
const moreOpen = ref(false);
const cardMenuId = ref<number | null>(null);

/** 抽屉里生效的条件数（状态是唯一收进抽屉的条件；关键词仍走搜索框即时过滤）；query 为 reactive 对象 */
const activeFilterCount = computed(() => (query.status === '' || query.status == null ? 0 : 1));

/** 空态与抽屉共用的重置入口：关键词和状态一起清，避免"清了却还有条件" */
function resetFilters() {
  query.keyword = '';
  query.status = '';
  cardMenuId.value = null;
}
</script>

<template>
  <div>
    <div class="page__head">
      <h2 class="page__title">{{ t('部门管理') }}</h2>
      <ReadOnlyTag code="admin:dept:update" :scope="t('部门')" />
    </div>

    <!--
      读数：4 张卡压成 2 张主卡。「最大层级 / 停用部门」不再是独立卡片，
      而是并入「部门总数」的副行 —— 它们是同一棵树的注脚，不值得各占一格。
      组织架构视图不显示这一排 —— 画布右上角的"部门读数"面板已经是同口径数字。
    -->
    <div v-if="altView === 'table'" class="stats dept-stats">
      <div class="stat">
        <div class="stat__label">{{ t('部门总数') }}</div>
        <div class="stat__value">{{ summary.count }}</div>
        <div class="stat__hint">
          {{ summary.roots }}{{ t('个顶级') }} · {{ t('最大层级') }} {{ summary.depth }} · {{ t('停用') }} {{ summary.disabled }}
        </div>
      </div>
      <div class="stat">
        <div class="stat__label">{{ t('成员合计') }}</div>
        <div class="stat__value">{{ summary.members }}</div>
      </div>
    </div>

    <!-- 桌面：视图切换与搜索/操作同一 toolbar 行，tab 是紧凑分段控件（改造前的形态） -->
    <template v-if="device !== 'mobile'">
      <div class="toolbar dept-bar">
        <div class="tabbar" role="tablist" :aria-label="t('视图')">
          <button
            type="button"
            role="tab"
            :aria-selected="altView === 'table'"
            :class="['tab', { 'is-on': altView === 'table' }]"
            @click="altView = 'table'"
          >
            {{ t('列表') }}
          </button>
          <button
            type="button"
            role="tab"
            :aria-selected="altView === 'canvas'"
            :class="['tab', { 'is-on': altView === 'canvas' }]"
            @click="altView = 'canvas'"
          >
            {{ t('组织架构') }}
          </button>
        </div>
        <template v-if="altView === 'table'">
          <span class="input-wrap">
            <Search :size="14" class="input-wrap__icon" />
            <input v-model="query.keyword" class="input" style="width: 220px" :placeholder="t('部门名称 / 负责人 / 电话')" />
          </span>
          <select v-model="query.status" class="select" style="width: 118px">
            <option value="">{{ t('全部状态') }}</option>
            <option :value="1">{{ t('启用') }}</option>
            <option :value="0">{{ t('停用') }}</option>
          </select>
          <button
            v-if="query.keyword || query.status !== ''"
            class="btn btn--ghost btn--sm"
            type="button"
            @click="
              query.keyword = '';
              query.status = '';
            "
          >
            {{ t('清空') }}
          </button>
          <span class="toolbar__group">
            <button class="btn btn--sm" type="button" @click="expandAll">{{ t('展开') }}</button>
            <button class="btn btn--sm" type="button" @click="collapseAll">{{ t('收起') }}</button>
          </span>
          <span class="toolbar__spacer"></span>
          <button class="btn btn--sm dept-refresh" type="button" :disabled="loading" @click="load">
            <RefreshCw :size="15" :class="{ 'is-spinning': loading }" /> {{ t('刷新') }}
          </button>
          <button v-if="canCreate" class="btn btn--primary btn--sm" type="button" @click="openCreate()">
            <Plus :size="15" /> {{ t('新建部门') }}
          </button>
        </template>
      </div>
    </template>

    <!-- 手机：tab 独立成行、通栏横滑；搜索筛选单独一行，操作下沉到底栏 -->
    <template v-else>
    <!--
      视图 tab 独立成行、通栏横滑，不再和搜索框挤在一起。
      必须始终渲染（组织架构视图也要靠它切回列表），所以不挂 v-if。
    -->
    <div class="tabbar dept-tabs" role="tablist" :aria-label="t('视图')">
      <button
        type="button"
        role="tab"
        :aria-selected="altView === 'table'"
        :class="['tab', { 'is-on': altView === 'table' }]"
        @click="altView = 'table'"
      >
        {{ t('列表') }}
      </button>
      <button
        type="button"
        role="tab"
        :aria-selected="altView === 'canvas'"
        :class="['tab', { 'is-on': altView === 'canvas' }]"
        @click="altView = 'canvas'"
      >
        {{ t('组织架构') }}
      </button>
    </div>

    <!--
      搜索 + 筛选单独一行：搜索框吃掉剩余宽度，状态收进筛选抽屉。
      展开 / 收起 / 刷新 / 新建：手机下沉到「···」与底部固定栏，桌面仍留在这行右侧。
    -->
    <div v-if="altView === 'table'" class="toolbar dept-bar">
      <span class="input-wrap dept-search">
        <Search :size="14" class="input-wrap__icon" />
        <input v-model="query.keyword" class="input" :placeholder="t('部门名称 / 负责人 / 电话')" />
      </span>
      <button
        class="btn btn--sm dept-filter-btn"
        :class="{ 'btn--primary': activeFilterCount > 0 }"
        type="button"
        :aria-expanded="filterOpen"
        :aria-label="t('筛选')"
        @click="filterOpen = true"
      >
        <Filter :size="15" aria-hidden="true" />
        <span>{{ t('筛选') }}</span>
        <span v-if="activeFilterCount" class="dept-filter-badge">{{ activeFilterCount }}</span>
      </button>
      <template v-if="device !== 'mobile'">
        <span class="toolbar__spacer"></span>
        <span class="toolbar__group">
          <button class="btn btn--sm" type="button" @click="expandAll">{{ t('展开') }}</button>
          <button class="btn btn--sm" type="button" @click="collapseAll">{{ t('收起') }}</button>
        </span>
        <!-- 刷新：桌面保留实边框 + 图标文字，与其它页同一形态 -->
        <button class="btn btn--sm dept-refresh" type="button" :disabled="loading" @click="load">
          <RefreshCw :size="15" :class="{ 'is-spinning': loading }" /> {{ t('刷新') }}
        </button>
        <button v-if="canCreate" class="btn btn--primary btn--sm" type="button" @click="openCreate()">
          <Plus :size="15" /> {{ t('新建部门') }}
        </button>
      </template>
    </div>
    </template>

    <p v-if="errorMessage" class="tag tag--off">{{ errorMessage }}</p>

    <section
      v-if="altView === 'table'"
      class="panel"
      :class="{ 'dept-list--pad': device === 'mobile' }"
    >
      <div v-if="device !== 'mobile'" class="table-wrap">
        <table class="table dept-table">
          <thead>
            <tr>
              <th>部门</th>
              <th class="dept-col-members">成员</th>
              <th class="dept-col-status">状态</th>
              <th class="col-actions">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="item in rows" :key="item.node.id" class="dept-row">
              <td>
                <div class="dept-cell">
                  <!-- 层级引导线：每深一层一条竖线，比纯缩进更容易看清从属 -->
                  <span v-for="d in item.depth" :key="d" class="dept-guide" aria-hidden="true"></span>
                  <button
                    v-if="item.hasChildren"
                    class="dept-toggle"
                    type="button"
                    :aria-expanded="filtering || !collapsed.has(item.node.id)"
                    :aria-label="`展开或收起 ${item.node.name}`"
                    @click="toggle(item.node.id)"
                  >
                    <ChevronRight :size="14" :class="{ 'is-open': filtering || !collapsed.has(item.node.id) }" />
                  </button>
                  <span v-else class="dept-toggle is-empty"></span>

                  <span class="dept-cell__body">
                    <span class="dept-cell__title">
                      {{ item.node.name }}
                      <span v-if="item.hasChildren" class="dept-badge">{{ item.node.children.length }}</span>
                    </span>
                    <!-- 次要信息压到第二行：列少一半，扫视成本低一半 -->
                    <span class="dept-cell__sub">
                      {{ item.node.leader || '未指定负责人' }}
                      <template v-if="item.node.phone"> · {{ item.node.phone }}</template>
                      <template v-if="item.node.email"> · {{ item.node.email }}</template>
                    </span>
                  </span>
                </div>
              </td>
              <td class="dept-col-members">
                <div class="dept-members">
                  <span class="dept-members__num tnum">{{ membersOf(item.node) }}</span>
                  <span class="dept-members__hint">直属 {{ item.node.user_count }}</span>
                  <span class="dept-members__bar" aria-hidden="true">
                    <i :style="{ width: barWidth(item.node) }"></i>
                  </span>
                </div>
              </td>
              <td class="dept-col-status">
                <span class="tag" :class="item.node.status === 1 ? 'tag--ok' : 'tag--off'">
                  {{ item.node.status === 1 ? '启用' : '停用' }}
                </span>
              </td>
              <td class="col-actions">
                <button
                  v-if="canCreate"
                  class="btn btn--ghost btn--sm btn--icon"
                  type="button"
                  title="新增下级部门"
                  aria-label="新增下级部门"
                  @click="openCreate(item.node)"
                >
                  <Plus :size="14" />
                </button>
                <button
                  v-if="canUpdate"
                  class="btn btn--ghost btn--sm btn--icon"
                  type="button"
                  title="编辑"
                  aria-label="编辑"
                  @click="openEdit(item.node)"
                >
                  <Pencil :size="14" />
                </button>
                <button
                  class="btn btn--ghost btn--sm btn--icon"
                  type="button"
                  title="变更历史（谁在什么时候改了什么）"
                  aria-label="变更历史"
                  @click="historyTarget = item.node"
                >
                  <History :size="14" />
                </button>
                <button
                  v-if="canDelete"
                  class="btn btn--danger btn--sm btn--icon"
                  type="button"
                  title="删除"
                  aria-label="删除"
                  @click="remove(item.node)"
                >
                  <Trash2 :size="14" />
                </button>
              </td>
            </tr>
            <tr v-if="!loading && rows.length === 0">
              <td colspan="4">
                <div class="empty dept-empty">
                  <span>{{ filtering ? '没有匹配的部门' : '暂无部门' }}</span>
                  <button
                    v-if="filtering"
                    class="btn btn--sm dept-empty__reset"
                    type="button"
                    @click="resetFilters"
                  >
                    {{ t('清空筛选') }}
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <!--
        手机端：一行一张"缩进卡片"。
        层级仍靠缩进表达（每层 12px），展开箭头留在名字左边，
        成员数与状态压进标题行；操作收敛为「编辑 + ···」，少数次级动作不再常驻。
      -->
      <ul v-else class="mlist">
        <li v-for="item in rows" :key="item.node.id" class="mcard">
          <div class="mcard__head">
            <div class="mcard__main">
              <span class="mcard__title" :style="{ paddingLeft: `${item.depth * 12}px` }">
                <button
                  v-if="item.hasChildren"
                  class="mgroup__twist"
                  type="button"
                  :aria-expanded="filtering || !collapsed.has(item.node.id)"
                  :aria-label="`展开或收起 ${item.node.name}`"
                  @click="toggle(item.node.id)"
                >
                  <ChevronRight :size="14" :class="{ 'is-open': filtering || !collapsed.has(item.node.id) }" />
                </button>
                <span v-else class="mcard__indent" aria-hidden="true"></span>
                <span class="mcard__title-text">{{ item.node.name }}</span>
                <span v-if="item.hasChildren" class="dept-badge">{{ item.node.children.length }}</span>
                <span class="tag" :class="item.node.status === 1 ? 'tag--ok' : 'tag--off'">
                  {{ item.node.status === 1 ? '启用' : '停用' }}
                </span>
              </span>
              <span class="mcard__sub" :style="{ paddingLeft: `${12 + item.depth * 12}px` }">
                {{ item.node.leader || '未指定负责人' }}
                <template v-if="item.node.phone"> · {{ item.node.phone }}</template>
              </span>
              <span class="mcard__meta" :style="{ paddingLeft: `${12 + item.depth * 12}px` }">
                <span>直属 <b class="tnum">{{ item.node.user_count }}</b> 人</span>
                <span>含下级 <b class="tnum">{{ membersOf(item.node) }}</b> 人</span>
              </span>
            </div>
          </div>
          <!--
            手机卡片操作收敛：默认只外显「编辑」，其余（下级 / 历史 / 删除）进卡片内「···」。
            删除仍是 danger 色，但不再以红按钮抢整卡的注意力；桌面表格的操作列保持原样。
          -->
          <div class="mcard__acts">
            <button
              v-if="canUpdate"
              class="btn btn--sm"
              type="button"
              @click="openEdit(item.node)"
            >
              <Pencil :size="13" /> 编辑
            </button>
            <div class="dept-card-more">
              <button
                class="btn btn--sm btn--icon btn--bare dept-card-more__btn"
                type="button"
                :aria-expanded="cardMenuId === item.node.id"
                :aria-label="t('更多操作')"
                @click="cardMenuId = cardMenuId === item.node.id ? null : item.node.id"
              >
                <MoreHorizontal :size="15" />
              </button>
              <div v-if="cardMenuId === item.node.id" class="dept-card-menu" role="menu">
                <button
                  v-if="canCreate"
                  class="btn btn--sm btn--bare dept-card-menu__item"
                  type="button"
                  role="menuitem"
                  @click="
                    cardMenuId = null;
                    openCreate(item.node);
                  "
                >
                  <Plus :size="13" /> {{ t('下级') }}
                </button>
                <button
                  class="btn btn--sm btn--bare dept-card-menu__item"
                  type="button"
                  role="menuitem"
                  @click="
                    cardMenuId = null;
                    historyTarget = item.node;
                  "
                >
                  <History :size="13" /> {{ t('历史') }}
                </button>
                <button
                  v-if="canDelete"
                  class="btn btn--sm btn--danger btn--bare dept-card-menu__item"
                  type="button"
                  role="menuitem"
                  @click="
                    cardMenuId = null;
                    remove(item.node);
                  "
                >
                  <Trash2 :size="13" /> {{ t('删除') }}
                </button>
              </div>
            </div>
          </div>
        </li>
        <li v-if="!loading && rows.length === 0" class="mlist__hint dept-empty">
          <span>{{ filtering ? '没有匹配的部门' : '暂无部门' }}</span>
          <button
            v-if="filtering"
            class="btn btn--sm dept-empty__reset"
            type="button"
            @click="resetFilters"
          >
            {{ t('清空筛选') }}
          </button>
        </li>
      </ul>
    </section>

    <!-- 组织架构画布：拖拽平移 / 滚轮缩放，四角浮动面板 -->
    <section v-if="altView === 'canvas'">
      <component :is="canvas"
        :tree="trees"
        :selected-id="selectedId"
        :creatable="canCreate"
        @select="selectedId = $event.id"
        @create="openCreate"
        @refresh="load"
      >
        <template #tl>
          <section v-if="selected" class="org-card m-float">
            <span class="dept-eyebrow">{{
              selectedPath
                ?.slice(0, -1)
                .map(d => d.name)
                .join(' / ') || '根部门'
            }}</span>
            <h2 class="org-card-title">{{ selected.name }}</h2>
            <dl class="org-card-rows">
              <dt>负责人</dt>
              <dd>{{ selected.leader || '—' }}</dd>
              <dt>电话</dt>
              <dd class="tnum">{{ selected.phone || '—' }}</dd>
              <dt>邮箱</dt>
              <dd>{{ selected.email || '—' }}</dd>
              <dt>状态</dt>
              <dd>
                <span class="tag" :class="selected.status === 1 ? 'tag--ok' : 'tag--off'">
                  {{ selected.status === 1 ? '启用' : '停用' }}
                </span>
              </dd>
            </dl>
          </section>
        </template>

        <template #tr>
          <section v-if="selected" class="org-card m-float">
            <span class="dept-eyebrow">部门读数</span>
            <dl class="org-card-rows">
              <dt>本部门</dt>
              <dd class="tnum">{{ selected.user_count }} 人</dd>
              <dt>含下级</dt>
              <dd class="tnum">{{ membersOf(selected) }} 人</dd>
              <dt>下级部门</dt>
              <dd class="tnum">{{ descendantsOf(selected) }} 个</dd>
              <dt>层级</dt>
              <dd class="tnum">第 {{ selectedPath?.length ?? 1 }} 层</dd>
            </dl>
          </section>
        </template>

        <template #bl>
          <section v-if="selected" class="org-card m-float">
            <span class="dept-eyebrow">成员 · 共 {{ membersTotal }} 人</span>
            <ul class="dept-members">
              <li v-for="u in members" :key="u.id">
                <span class="dept-members__name">{{ u.username }}</span>
                <span class="dept-members__meta">{{ u.email || '—' }}</span>
              </li>
              <li v-if="!members.length" class="dept-members__empty">
                {{ membersLoading ? '加载中…' : '暂无直属成员' }}
              </li>
            </ul>
          </section>
        </template>

        <template #br>
          <!--
            🔴 面板不能整体挂在 `v-if="selected"` 上：组织架构视图里没选中任何节点
            （包括"一个部门都还没有"的首次使用）时，就没有任何新建入口，只能切回列表页。
            所以「新建部门」（根级）常驻；「新增下级 / 编辑 / 删除」才依赖选中项。
          -->
          <section v-if="canCreate || selected" class="org-card org-actions m-float">
            <button
              v-if="canCreate"
              class="btn btn--primary btn--sm"
              type="button"
              @click="openCreate()"
            >
              <Plus :size="14" /> 新建部门
            </button>
            <button
              v-if="selected && canCreate"
              class="btn btn--ghost btn--sm"
              type="button"
              @click="openCreate(selected)"
            >
              <Plus :size="14" /> 新增下级
            </button>
            <button
              v-if="selected && canUpdate"
              class="btn btn--ghost btn--sm"
              type="button"
              @click="openEdit(selected)"
            >
              <Pencil :size="14" /> 编辑
            </button>
            <button
              v-if="selected && canDelete"
              class="btn btn--danger btn--sm"
              type="button"
              @click="remove(selected)"
            >
              <Trash2 :size="14" /> 删除
            </button>
          </section>
        </template>
      </component>
    </section>

    <div v-if="dialogOpen" class="modal-mask" v-mask-close="() => (dialogOpen = false)">
      <div class="modal modal--sm">
        <header class="modal__head">
          <span class="modal__title">{{ editingId ? '编辑部门' : '新建部门' }}</span>
        </header>
        <div class="modal__body">
          <label class="field">
            <span class="field__label">上级部门</span>
            <select v-model.number="form.parentId" class="select">
              <option :value="0">无（顶级部门）</option>
              <option v-for="opt in parentOptions" :key="opt.id" :value="opt.id">
                {{ '　'.repeat(opt.depth) }}{{ opt.label }}
              </option>
            </select>

          </label>
          <label class="field">
            <span class="field__label">部门名称 *</span>
            <input v-model="form.name" class="input" maxlength="50" placeholder="如：研发中心" />
            <span v-if="errors.name" class="field__error">{{ errors.name }}</span>
          </label>
          <div class="field">
            <span class="field__label">负责人</span>
            <!--
              必须从系统账号里选（`strict`）：负责人要能反查到具体的人 ——
              部门邮箱由他带出、通知发给他、离职时也要能一眼看出哪个部门要换人。
              允许手打名字的结果是"名单上有个查无此人的负责人"，比留空更糟。
            -->
            <UserPicker
              v-model="form.leader"
              v-model:id="form.leaderUserId"
              strict
              :maxlength="50"
              placeholder="搜索账号或邮箱选人"
              @pick="onLeaderPicked"
            />

          </div>
          <label class="field">
            <span class="field__label">联系电话</span>
            <input v-model="form.phone" class="input" maxlength="20" placeholder="选填" />
            <span v-if="errors.phone" class="field__error">{{ errors.phone }}</span>
          </label>
          <label class="field">
            <span class="field__label">邮箱</span>
            <!--
              邮箱属于负责人，不另填一份：手填的地址系统里可能查无此人，
              既发不出通知也反查不到人。选完负责人自动带出，他只绑了手机号就留空。
            -->
            <input
              v-model="form.email"
              class="input"
              type="email"
              readonly
              :disabled="!form.leaderUserId"
              :placeholder="form.leaderUserId ? '取自负责人账号' : '选择负责人后自动带出'"
            />
            <span class="field__hint">
              {{ form.leaderUserId ? '来自负责人账号；为空说明该账号还没绑邮箱，可在用户管理里补' : '选好负责人后自动带出' }}
            </span>
            <span v-if="errors.email" class="field__error">{{ errors.email }}</span>
          </label>
          <label class="field">
            <span class="field__label">显示排序</span>
            <input v-model.number="form.sort" class="input" type="number" min="0" max="9999" />
          </label>
          <label class="field">
            <span class="field__label">状态</span>
            <select v-model.number="form.status" class="select">
              <option :value="1">启用</option>
              <option :value="0">停用</option>
            </select>
          </label>
        </div>
        <footer class="modal__foot">
          <button class="btn btn--ghost" type="button" @click="dialogOpen = false">取消</button>
          <button class="btn btn--primary" type="button" :disabled="submitting" @click="submit">
            {{ submitting ? '保存中…' : '保存' }}
          </button>
        </footer>
      </div>
    </div>

    <!-- 变更历史：谁在什么时候把这棵树改成了什么样 -->
    <DeptHistoryDialog
      :dept-id="historyTarget?.id ?? null"
      :dept-name="historyTarget?.name ?? ''"
      @close="historyTarget = null"
    />

    <!--
      手机底部固定操作栏：主动作（新建）常驻拇指区，次级动作收进右侧「···」。
      形态照 UserProfileDrawer 的 .page-actions；桌面端不渲染，动作回到工具栏右侧。
    -->
    <footer v-if="device === 'mobile' && altView === 'table'" class="dept-actions">
      <button
        v-if="canCreate"
        class="btn btn--primary dept-actions__main"
        type="button"
        @click="openCreate()"
      >
        <Plus :size="16" /> {{ t('新建部门') }}
      </button>
      <button
        class="btn dept-actions__more"
        type="button"
        :aria-expanded="moreOpen"
        :aria-label="t('更多操作')"
        @click="moreOpen = true"
      >
        <MoreHorizontal :size="18" />
      </button>
    </footer>

    <!-- 手机「···」：展开 / 收起 / 刷新 / 筛选，底部 action sheet -->
    <Teleport to="body">
      <Transition name="dept-sheet">
        <div v-if="device === 'mobile' && moreOpen" class="dept-sheet-mask" v-mask-close="() => (moreOpen = false)">
          <div class="dept-sheet" role="dialog" aria-modal="true" :aria-label="t('更多操作')" @click.stop>
            <header class="dept-sheet__head">
              <h3>{{ t('更多操作') }}</h3>
              <button class="dept-sheet__close" type="button" :aria-label="t('关闭')" @click="moreOpen = false">
                <X :size="18" aria-hidden="true" />
              </button>
            </header>
            <div class="dept-sheet__body">
              <button class="btn dept-sheet__item" type="button" @click="moreOpen = false; expandAll()">
                {{ t('展开全部') }}
              </button>
              <button class="btn dept-sheet__item" type="button" @click="moreOpen = false; collapseAll()">
                {{ t('收起全部') }}
              </button>
              <button class="btn dept-sheet__item" type="button" :disabled="loading" @click="moreOpen = false; load()">
                <RefreshCw :size="15" :class="{ 'is-spinning': loading }" :aria-hidden="true" /> {{ t('刷新') }}
              </button>
              <button class="btn dept-sheet__item" type="button" @click="moreOpen = false; filterOpen = true">
                <Filter :size="15" aria-hidden="true" /> {{ t('筛选') }}
                <span v-if="activeFilterCount" class="dept-filter-badge">{{ activeFilterCount }}</span>
              </button>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>

    <!-- 筛选抽屉：状态从工具栏搬到这里；手机贴底 sheet，桌面居中 modal -->
    <Teleport to="body">
      <Transition name="dept-sheet">
        <div
          v-if="filterOpen"
          class="dept-sheet-mask"
          :class="{ 'dept-sheet-mask--center': device !== 'mobile' }"
          v-mask-close="() => (filterOpen = false)"
        >
          <div
            class="dept-sheet"
            :class="{ 'dept-sheet--modal': device !== 'mobile' }"
            role="dialog"
            aria-modal="true"
            :aria-label="t('筛选条件')"
            @click.stop
          >
            <header class="dept-sheet__head">
              <h3>{{ t('筛选条件') }}</h3>
              <button class="dept-sheet__close" type="button" :aria-label="t('关闭')" @click="filterOpen = false">
                <X :size="18" aria-hidden="true" />
              </button>
            </header>
            <div class="dept-sheet__meta">
              <span>{{ t('已选') }} {{ activeFilterCount }} {{ t('项') }}</span>
              <button
                v-if="activeFilterCount"
                class="btn btn--sm dept-sheet__reset"
                type="button"
                @click="resetFilters"
              >
                {{ t('重置') }}
              </button>
            </div>
            <div class="dept-sheet__body">
              <label class="dept-sheet__field">
                <span>{{ t('状态') }}</span>
                <!-- 手机：原生 select 的弹出层会脱离贴底抽屉、压到屏幕底栏，改成分段胶囊就地选择 -->
                <div v-if="device === 'mobile'" class="dept-seg" role="radiogroup" :aria-label="t('状态')">
                  <button
                    class="dept-seg__item"
                    :class="{ 'is-on': query.status === '' }"
                    type="button"
                    role="radio"
                    :aria-checked="query.status === ''"
                    @click="query.status = ''"
                  >
                    {{ t('全部状态') }}
                  </button>
                  <button
                    class="dept-seg__item"
                    :class="{ 'is-on': query.status === 1 }"
                    type="button"
                    role="radio"
                    :aria-checked="query.status === 1"
                    @click="query.status = 1"
                  >
                    {{ t('启用') }}
                  </button>
                  <button
                    class="dept-seg__item"
                    :class="{ 'is-on': query.status === 0 }"
                    type="button"
                    role="radio"
                    :aria-checked="query.status === 0"
                    @click="query.status = 0"
                  >
                    {{ t('停用') }}
                  </button>
                </div>
                <select v-else v-model="query.status" class="select">
                  <option value="">{{ t('全部状态') }}</option>
                  <option :value="1">{{ t('启用') }}</option>
                  <option :value="0">{{ t('停用') }}</option>
                </select>
              </label>
            </div>
            <footer class="dept-sheet__foot">
              <button class="btn btn--primary dept-sheet__done" type="button" @click="filterOpen = false">
                <Check :size="16" aria-hidden="true" /> {{ t('完成') }}
              </button>
            </footer>
          </div>
        </div>
      </Transition>
    </Teleport>

  </div>
</template>

<style scoped>
/* 部门列：引导线 + 折叠箭头 + 两行正文（名称 / 负责人·电话·邮箱） */
.dept-cell {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: var(--row-h);
}

.dept-cell__body {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.dept-cell__title {
  display: flex;
  align-items: center;
  gap: 6px;
  font-weight: 550;
  letter-spacing: -0.01em;
}

/* 次要信息压到第二行：比多两列更容易扫，也扛得住窄屏 */
.dept-cell__sub {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11.5px;
  color: var(--mauth-text-faint);
}

/* 2 张主卡通栏等分；被并进副行的「最大层级 / 停用」允许换行，不把卡撑高 */
.dept-stats {
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  margin-bottom: 2px;
}

.dept-stats .stat__hint {
  line-height: 1.4;
  white-space: normal;
}

/* 手机端 tab 才独立成行、通栏横滑；桌面恢复全局 .tabbar 紧凑形态，与搜索同排 */
@media (max-width: 820px) {
  /* 🔴 这里**只管排版，不管配色** —— 与 roles-tabs 同一口径。
     早先给 `.is-on` 写了 `primary-soft` 底 + `primary` 描边，把 pocket 的
     「文字 + 2px 下划线」强行套成蓝底蓝框的小方块（看着像输入框），
     default / glass 也被多套一层框；而且这几条权重与主题 kit 打平（都是四个类），
     靠"后注入"才赢下来，随时可能随打包顺序反转，所以整段删掉。
     `overflow-x: auto` 改成 `visible`：auto 会裁掉胶囊的圆角与阴影。 */
  .dept-tabs {
    width: 100%;
    margin-top: 12px;
    margin-bottom: 8px;
    overflow: visible;
  }

  .dept-tabs .tab {
    flex: 1 1 0;
    justify-content: center;
    min-width: 0;
  }
}

/* 搜索 / 筛选行：搜索框吃掉剩余宽度，写死的 220px 已移除 */
.dept-bar {
  align-items: center;
  row-gap: 8px;
}

.dept-search {
  flex: 1 1 auto;
  width: auto;
  min-width: 0;
}

.dept-search .input {
  width: 100%;
}

.dept-filter-btn {
  flex: none;
  gap: 5px;
  white-space: nowrap;
}

.dept-filter-badge {
  display: inline-grid;
  place-items: center;
  min-width: 17px;
  height: 17px;
  padding: 0 4px;
  border-radius: var(--mauth-radius-sm);
  background: var(--mauth-primary);
  color: var(--mauth-on-primary);
  font-size: 10px;
  font-weight: 700;
  line-height: 1;
}

/* 按钮自身已高亮时，角标反色，避免主色底上叠主色角标 */
.btn--primary .dept-filter-badge {
  background: var(--mauth-surface);
  color: var(--mauth-primary);
}

/* 手机底部固定栏占位：列表区/表格区都要给，避免最后一行被操作栏盖住 */
.dept-list--pad {
  padding-bottom: calc(var(--control-h) + 40px + env(safe-area-inset-bottom));
}

/* 空态：文案 + 清空筛选入口，两态共用 */
.dept-empty {
  display: grid;
  justify-items: center;
  gap: 8px;
  padding: 16px;
}

.dept-empty__reset {
  min-height: var(--control-h);
}

/* ── 手机底部固定栏（形态照 UserProfileDrawer .page-actions） ────── */
.dept-actions {
  position: fixed;
  inset: auto 0 0;
  z-index: 20;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 14px calc(10px + env(safe-area-inset-bottom));
  background: var(--mauth-surface);
  border-top: 1px solid var(--mauth-border);
  box-shadow: var(--e1);
}

.dept-actions__main {
  flex: 1;
  min-height: var(--control-h);
}

.dept-actions__more {
  flex: none;
  width: var(--control-h);
  height: var(--control-h);
  min-height: var(--control-h);
  padding: 0;
  justify-content: center;
}

/* ── 手机卡片内「···」小菜单 ────────────────────────────────────── */
.dept-card-more {
  position: relative;
  margin-left: auto;
}

/* 常驻但极轻：它只是个入口，不该在每张卡上留一个方块描边。
   `.btn--bare` 已经把底/边/影摘掉，这里只补字色与 hover（见 components.css）。 */
.dept-card-more__btn {
  width: var(--control-h);
  height: var(--control-h);
  justify-content: center;
  color: var(--mauth-text-faint);
}

.dept-card-more__btn:hover:not(:disabled) {
  background: var(--mauth-hover);
  color: var(--mauth-text-mid);
}

.dept-card-menu {
  position: absolute;
  right: 0;
  bottom: calc(100% + 4px);
  z-index: 30;
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 120px;
  padding: 6px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-md);
  background: var(--mauth-surface);
  box-shadow: var(--e1);
}

/* 菜单里是「行」不是「带框的按钮」：`.btn` 的描边会把 popover 切成一摞小方块 */
.dept-card-menu__item {
  justify-content: flex-start;
  min-height: var(--control-h);
  color: var(--mauth-text);
}

.dept-card-menu__item:hover:not(:disabled) {
  background: var(--mauth-hover);
}

.dept-card-menu__item.btn--danger {
  color: var(--mauth-danger);
}

.dept-card-menu__item.btn--danger:hover:not(:disabled) {
  background: var(--mauth-danger-soft);
}

/* ── 筛选抽屉 / 更多面板（手机贴底 sheet，桌面居中 modal） ────────── */
.dept-sheet-mask {
  position: fixed;
  inset: 0;
  z-index: 1200;
  display: flex;
  align-items: flex-end;
  background: color-mix(in srgb, var(--mauth-text) 34%, transparent);
  -webkit-backdrop-filter: blur(4px);
  backdrop-filter: blur(4px);
}

.dept-sheet-mask--center {
  align-items: center;
  justify-content: center;
}

.dept-sheet {
  width: 100%;
  max-height: 82vh;
  overflow-y: auto;
  padding-bottom: env(safe-area-inset-bottom);
  border-top: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-lg) var(--mauth-radius-lg) 0 0;
  background: var(--mauth-surface);
  box-shadow: var(--e1);
}

.dept-sheet--modal {
  width: min(420px, calc(100% - 32px));
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-lg);
}

.dept-sheet__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 16px 8px;
}

.dept-sheet__head h3 {
  margin: 0;
  font-size: 15px;
  color: var(--mauth-text);
}

.dept-sheet__close {
  display: grid;
  place-items: center;
  width: var(--control-h);
  height: var(--control-h);
  padding: 0;
  border: 0;
  border-radius: var(--mauth-radius-sm);
  background: none;
  color: var(--mauth-text-mid);
  cursor: pointer;
}

.dept-sheet__meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 0 16px 8px;
  font-size: 12px;
  color: var(--mauth-text-faint);
}

.dept-sheet__reset {
  color: var(--mauth-primary);
}

.dept-sheet__body {
  display: grid;
  gap: 12px;
  padding: 8px 16px 16px;
}

.dept-sheet__field {
  display: grid;
  gap: 6px;
  font-size: 12px;
  color: var(--mauth-text-mid);
}

.dept-sheet__field .select {
  width: 100%;
}

/* 手机端状态选择：原生 select 的浮层会脱离贴底抽屉压到屏幕底栏，改成等分胶囊就地选择 */
.dept-seg {
  display: flex;
  gap: 4px;
  width: 100%;
  padding: 3px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-sm);
  background: var(--mauth-surface-2);
}

.dept-seg__item {
  flex: 1 1 0;
  min-width: 0;
  height: var(--control-h);
  padding: 0 8px;
  border: 1px solid transparent;
  border-radius: var(--mauth-radius-xs);
  background: transparent;
  color: var(--mauth-text-mid);
  font: inherit;
  font-size: 12px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  cursor: pointer;
  transition:
    background 0.16s var(--ease),
    color 0.16s var(--ease),
    border-color 0.16s var(--ease);
}

.dept-seg__item.is-on {
  border-color: var(--mauth-primary);
  background: var(--mauth-primary-soft);
  color: var(--mauth-primary);
  font-weight: 600;
}

.dept-sheet__item {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  width: 100%;
  min-height: var(--control-h);
}

.dept-sheet__foot {
  display: flex;
  padding: 0 16px 16px;
}

.dept-sheet__done {
  flex: 1;
  min-height: var(--control-h);
}

.dept-sheet-enter-active,
.dept-sheet-leave-active {
  transition: opacity 0.18s ease;
}

.dept-sheet-enter-from,
.dept-sheet-leave-to {
  opacity: 0;
}

/*
 * 刷新中的旋转：点击之后图标必须动起来，否则"点了没反应"与"正在加载"分不清。
 * 0.9s 一圈偏慢但足够稳；减少动效偏好下直接停转。
 */
.dept-refresh .is-spinning {
  animation: dept-spin 0.9s linear infinite;
}

@keyframes dept-spin {
  to {
    transform: rotate(360deg);
  }
}

@media (prefers-reduced-motion: reduce) {
  .dept-refresh .is-spinning {
    animation: none;
  }
}

.dept-col-members {
  width: 172px;
}

.dept-col-status {
  width: 86px;
}

.dept-members {
  display: flex;
  align-items: center;
  gap: 8px;
}

.dept-members__num {
  min-width: 24px;
  font-size: 13px;
  font-weight: 620;
}

.dept-members__hint {
  font-size: 11px;
  color: var(--mauth-text-faint);
  white-space: nowrap;
}

/* 迷你占比条：同一棵树内横向可比，比一串数字更快看出"哪里人多" */
.dept-members__bar {
  flex: 1;
  min-width: 30px;
  height: 4px;
  border-radius: 999px;
  background: var(--mauth-hover);
  overflow: hidden;
}

.dept-members__bar i {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--mauth-primary);
  opacity: 0.72;
}

/* 层级引导线：每深一层多一条竖虚线，比纯缩进更容易看清从属关系 */
.dept-guide {
  align-self: stretch;
  width: 16px;
  margin-right: 2px;
  border-left: 1px dashed var(--mauth-border-strong);
}

/* 下级数量徽标（只在有子部门时出现） */
.dept-badge {
  flex: none;
  min-width: 18px;
  padding: 0 6px;
  border-radius: 999px;
  background: var(--mauth-surface-2);
  color: var(--mauth-text-faint);
  font-size: 10.5px;
  font-variant-numeric: tabular-nums;
  text-align: center;
  line-height: 17px;
}

.dept-toggle {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  padding: 0;
  border: 0;
  border-radius: 5px;
  background: none;
  color: var(--mauth-text-mid);
  cursor: pointer;
}

.dept-toggle:hover {
  background: var(--mauth-hover);
  color: var(--mauth-text);
}

.dept-toggle.is-empty {
  cursor: default;
}

.dept-toggle svg {
  transition: transform 0.16s ease;
}

.dept-toggle svg.is-open {
  transform: rotate(90deg);
}

/* 工具条右侧的成组按钮：组内紧凑，与其他组之间留白 */
.toolbar__group {
  display: inline-flex;
  gap: 4px;
}

.dept-eyebrow {
  font-size: 11px;
  letter-spacing: 0.06em;
  color: var(--mauth-text-faint);
}

.dept-members {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 4px 0 0;
  padding: 0;
  list-style: none;
}

.dept-members li {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  font-size: 12.5px;
}

.dept-members__name {
  font-weight: 500;
}

.dept-members__meta {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11.5px;
  color: var(--mauth-text-faint);
}

.dept-members__empty {
  font-size: 12.5px;
  color: var(--mauth-text-faint);
}
</style>

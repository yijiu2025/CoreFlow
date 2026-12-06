<script setup lang="ts">
import { useI18n } from 'vue-i18n';
const { t: t } = useI18n();

/**
 * 珍珠玻璃 · 菜单管理版式
 *
 * 版式只负责"长什么样"：树形表格 / 导航星系、表单弹窗都由容器算好数据
 * （`views/system/Menus.vue`），契约见 `theme/views/menus.ts`。
 * 展平、可折叠集合、上级候选都只有容器算一次，版式不各自 walk 树。
 *
 * @author yijiu2025
 * @since 2026-11-15
 */
import { computed, ref } from 'vue';
import {
  Check,
  Filter,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  X
} from 'lucide-vue-next';
import AppIcon from '@/components/ui/AppIcon.vue';
import AppSwitch from '@/components/ui/AppSwitch.vue';
import ReadOnlyTag from '@/components/ui/ReadOnlyTag.vue';
import type { MenusViewContext } from '@/theme/views/menus';

const props = defineProps<{ ctx: MenusViewContext }>();

/*
 * 把 ctx 平铺回模板原来的名字 —— 搬迁前模板用的是这些名字，逐字保留就不用逐行改。
 * 解构出来的是**同一个 Ref**（不是快照），响应性与 `.value` 写法都不变。
 */
const {
  device,
  permissionOptions,
  apps,
  appFilter,
  writableApps,
  currentAppWritable,
  starMap,
  altView,
  trees,
  loading,
  errorMessage,
  dialogOpen,
  editingId,
  form,
  expandableIds,
  allCollapsed,
  totalCount,
  flat,
  parentOptions,
  TYPE_TEXT,
  dialogTitle,
  iconOptions,
  permissionWarning,
  canCreate,
  canUpdate,
  canDelete,
  appLabelOf,
  toggleCollapse,
  toggleAll,
  onAppChange,
  openCreate,
  openEdit,
  refreshAll,
  submit,
  remove,
  toggleVisible,
  onPickApp
} = props.ctx;

/*
 * 版式自己的瞬时 UI 状态：筛选抽屉 / 「···」动作面板 / 手机卡片内的小菜单。
 * 这些不进 ctx —— 它们只描述"此刻面板开没开"，不属于容器算出来的业务数据。
 */
const filterOpen = ref(false);
const moreOpen = ref(false);
const cardMenuId = ref<number | null>(null);

/** 抽屉里生效的条件数（应用是唯一收进抽屉的条件） */
const activeFilterCount = computed(() => (appFilter.value === '' || appFilter.value == null ? 0 : 1));

/** 空态判定：当前应用筛选是否生效 */
const filtering = computed(() => !!(appFilter.value && appFilter.value !== ''));

/** 空态与抽屉共用的重置入口：应用条件清回「全部」 */
function resetFilters() {
  cardMenuId.value = null;
  // 应用筛选必须走 onPickApp（switchApp 内有"值没变就 return"的防重复请求守卫）；
  // 直接改 appFilter.value 不会重新加载树，所以这里造一个 value='' 的 change 事件。
  onPickApp({ target: { value: '' } } as unknown as Event);
}
</script>

<template>
  <div>
    <div class="page__head">
      <h2 class="page__title">{{ t('菜单管理') }}</h2>
      <span class="page__sub">{{ t('共') }}{{ totalCount }}{{ t('项') }}</span>
      <ReadOnlyTag code="admin:menu:update" :scope="t('菜单')" />
    </div>

    <!-- 桌面：视图切换与应用分档/动作同一 filterbar 行，tab 是紧凑分段控件（改造前的形态） -->
    <template v-if="device !== 'mobile'">
      <div class="filterbar">
        <div class="tabbar filterbar__views" role="tablist" :aria-label="t('视图')">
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
            :aria-selected="altView === 'star'"
            :class="['tab', { 'is-on': altView === 'star' }]"
            @click="altView = 'star'"
          >
            {{ t('导航星系') }}
          </button>
        </div>
        <select
          v-if="altView === 'table'"
          :value="appFilter"
          class="select filterbar__app"
          :aria-label="t('按应用筛选')"
          @change="onPickApp"
        >
          <option value="">{{ t('全部应用（') }}{{ totalCount }}）</option>
          <option v-for="app in apps" :key="app.id" :value="app.id">
            {{ app.name }}{{ app.writable === false ? t('（只读）') : '' }}
          </option>
        </select>
        <button
          v-if="altView === 'table' && expandableIds.length > 0"
          class="btn btn--sm"
          type="button"
          @click="toggleAll"
        >
          <AppIcon name="chevronRight" :size="14" :class="{ 'is-open': !allCollapsed }" />
          {{ allCollapsed ? t('展开全部') : t('折叠全部') }}
        </button>
        <div class="filterbar__actions">
          <button class="btn btn--sm" type="button" :disabled="loading" @click="refreshAll">
            <RefreshCw :size="15" /> {{ t('刷新') }}
          </button>
          <button
            v-if="altView === 'table' && canCreate"
            class="btn btn--primary btn--sm"
            type="button"
            :disabled="!currentAppWritable"
            :title="currentAppWritable ? '' : t('你没有该应用的管理权限')"
            @click="openCreate()"
          >
            <Plus :size="15" /> {{ t('新建菜单') }}
          </button>
        </div>
      </div>
    </template>

    <!-- 手机：tab 独立成行、通栏横滑；搜索筛选单独一行，操作下沉到底栏 -->
    <template v-else>
    <!--
      视图 tab 独立成行、通栏横滑，不再和筛选/动作挤在一起。
      必须始终渲染（导航星系视图也要靠它切回列表），所以不挂 v-if。
    -->
    <div class="tabbar menus-tabs" role="tablist" :aria-label="t('视图')">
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
        :aria-selected="altView === 'star'"
        :class="['tab', { 'is-on': altView === 'star' }]"
        @click="altView = 'star'"
      >
        {{ t('导航星系') }}
      </button>
    </div>

    <!--
      搜索 + 筛选单独一行：本页没有独立的关键词搜索（菜单靠树形 + 应用分档定位），
      搜索位让给筛选按钮吃掉剩余宽度；应用分档收进筛选抽屉。
      展开收起 / 刷新 / 新建：手机下沉到「···」与底部固定栏，桌面仍留在这行右侧。
    -->
    <div v-if="altView === 'table'" class="toolbar menus-bar">
      <span class="menus-search-spacer"></span>
      <button
        class="btn btn--sm menus-filter-btn"
        :class="{ 'btn--primary': activeFilterCount > 0 }"
        type="button"
        :aria-expanded="filterOpen"
        :aria-label="t('筛选')"
        @click="filterOpen = true"
      >
        <Filter :size="15" aria-hidden="true" />
        <span>{{ t('筛选') }}</span>
        <span v-if="activeFilterCount" class="menus-filter-badge">{{ activeFilterCount }}</span>
      </button>
      <template v-if="device !== 'mobile'">
        <span class="toolbar__spacer"></span>
        <!-- 折叠全部：改的是"这张表怎么显示"，与视图切换同类，留在左侧控件区末尾 -->
        <button
          v-if="expandableIds.length > 0"
          class="btn btn--sm"
          type="button"
          @click="toggleAll"
        >
          <AppIcon name="chevronRight" :size="14" :class="{ 'is-open': !allCollapsed }" />
          {{ allCollapsed ? t('展开全部') : t('折叠全部') }}
        </button>
        <button class="btn btn--sm menus-refresh" type="button" :disabled="loading" @click="refreshAll">
          <RefreshCw :size="15" :class="{ 'is-spinning': loading }" /> {{ t('刷新') }}
        </button>
        <button
          v-if="canCreate"
          class="btn btn--primary btn--sm"
          type="button"
          :disabled="!currentAppWritable"
          :title="currentAppWritable ? '' : t('你没有该应用的管理权限')"
          @click="openCreate()"
        >
          <Plus :size="15" /> {{ t('新建菜单') }}
        </button>
      </template>
    </div>
    </template>

    <p v-if="errorMessage" class="tag tag--off">{{ errorMessage }}</p>

    <section
      v-if="altView === 'table'"
      class="panel"
      :class="{ 'menus-list--pad': device === 'mobile' }"
    >
      <div v-if="device !== 'mobile'" class="table-wrap">
        <table class="table">
          <colgroup>
            <col style="width: 148px" />
            <col style="width: 58px" />
            <col style="width: 120px" />
            <col style="width: 148px" />
            <col style="width: 58px" />
            <col style="width: 58px" />
            <col style="width: 58px" />
            <col style="width: 130px" />
          </colgroup>
          <thead>
            <tr>
              <th>{{ t('名称') }}</th>
              <th>{{ t('类型') }}</th>
              <th>{{ t('路由') }}</th>
              <th>{{ t('权限码') }}</th>
              <th>{{ t('排序') }}</th>
              <th>{{ t('显示') }}</th>
              <th>{{ t('状态') }}</th>
              <th class="col-actions">{{ t('操作') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="item in flat" :key="item.node.id">
              <!--
                名称列带折叠箭头：目录/页面有子项时可收起来。
                没有子项的节点也放一个同宽占位，否则同一层的名字会左右错位。
              -->
              <td :style="{ paddingLeft: `${10 + item.depth * 18}px` }">
                <div class="menu-cell">
                  <button
                    v-if="item.hasChildren"
                    class="menu-twist"
                    type="button"
                    :aria-expanded="!item.isCollapsed"
                    :aria-label="item.isCollapsed ? `展开 ${item.node.name}` : `收起 ${item.node.name}`"
                    @click="toggleCollapse(item.node.id)"
                  >
                    <AppIcon name="chevronRight" :size="12" :class="{ 'is-open': !item.isCollapsed }" />
                  </button>
                  <span v-else class="menu-twist is-leaf" aria-hidden="true" />
                  <span class="menu-name" :class="{ 'is-btn': item.node.type === 'btn' }">{{ item.node.name }}</span>
                  <span v-if="appFilter === '' && item.depth === 0" class="tag tag--info app-tag">
                    {{ appLabelOf(item.node.app_id) }}
                  </span>
                  <span v-if="item.hasChildren" class="menu-count" :title="`${item.node.children?.length} 个子项`">
                    {{ item.node.children?.length }}
                  </span>
                </div>
              </td>
              <td>
                <span :class="['tag', item.node.type === 'btn' ? 'tag--off' : 'tag--info']">{{
                  TYPE_TEXT[item.node.type]
                }}</span>
              </td>
              <td class="mono">{{ item.node.path || '—' }}</td>
              <td class="mono">{{ item.node.permission || '—' }}</td>
              <td class="mono">{{ item.node.sort }}</td>
              <td>
                <!--
                  所有类型（含按钮）都由「显示」开关控制是否展示：
                  目录/页面 = 侧栏是否出现；按钮 = 是否出现在页面工具栏。
                  置 0 是"下架"，授权原样保留，重新打开即恢复。
                -->
                <AppSwitch
                  :model-value="item.node.visible === 1"
                  :label="`显示 ${item.node.name}`"
                  :disabled="!canUpdate"
                  @update:model-value="value => toggleVisible(item.node, value)"
                />
              </td>
              <td>
                <!-- 状态是记录（正常 / 停用），不是开关；停用后连授权都判否 -->
                <span :class="['tag', item.node.status === 1 ? 'tag--ok' : 'tag--off']">
                  {{ item.node.status === 1 ? t('正常') : t('停用') }}
                </span>
              </td>
              <td class="col-actions">
                <button
                  v-if="canCreate && item.node.type !== 'btn'"
                  class="btn btn--ghost btn--sm btn--icon"
                  type="button"
                  :title="`在「${item.node.name}」下新增${item.node.type === 'menu' ? t('按钮') : t('页面')}`"
                  :aria-label="`在「${item.node.name}」下新增${item.node.type === 'menu' ? t('按钮') : t('页面')}`"
                  @click="openCreate(item.node)"
                >
                  <Plus :size="15" />
                </button>
                <button
                  v-if="canUpdate"
                  class="btn btn--ghost btn--sm btn--icon"
                  type="button"
                  :title="t('编辑')"
                  :aria-label="t('编辑')"
                  @click="openEdit(item.node)"
                >
                  <Pencil :size="15" />
                </button>
                <button
                  v-if="canDelete"
                  class="btn btn--ghost btn--sm btn--icon is-danger"
                  type="button"
                  :title="t('删除')"
                  :aria-label="t('删除')"
                  @click="remove(item.node)"
                >
                  <Trash2 :size="15" />
                </button>
              </td>
            </tr>
            <tr v-if="!loading && flat.length === 0">
              <td colspan="8">
                <div class="empty menus-empty">
                  <span>{{ filtering ? '没有匹配的菜单' : t('暂无菜单') }}</span>
                  <button
                    v-if="filtering"
                    class="btn btn--sm menus-empty__reset"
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
        手机端：缩进卡片。层级靠缩进（每层 14px）+ 折叠箭头表达，
        「显示」开关留在右侧（它是这一屏最常点的控件），其余字段压成一行副标题。
      -->
      <ul v-else class="mlist">
        <li v-for="item in flat" :key="item.node.id" class="mcard">
          <div class="mcard__head">
            <div class="mcard__main">
              <span class="mcard__title" :style="{ paddingLeft: `${item.depth * 14}px` }">
                <button
                  v-if="item.hasChildren"
                  class="mgroup__twist"
                  type="button"
                  :aria-expanded="!item.isCollapsed"
                  :aria-label="item.isCollapsed ? `展开 ${item.node.name}` : `收起 ${item.node.name}`"
                  @click="toggleCollapse(item.node.id)"
                >
                  <AppIcon name="chevronRight" :size="12" :class="{ 'is-open': !item.isCollapsed }" />
                </button>
                <span v-else class="mcard__indent" aria-hidden="true"></span>
                <span class="mcard__title-text" :class="{ 'menu-name--btn': item.node.type === 'btn' }">
                  {{ item.node.name }}
                </span>
                <span :class="['tag', item.node.type === 'btn' ? 'tag--off' : 'tag--info']">
                  {{ TYPE_TEXT[item.node.type] }}
                </span>
                <span v-if="item.hasChildren" class="menu-count">{{ item.node.children?.length }}</span>
              </span>
              <span class="mcard__sub mono" :style="{ paddingLeft: `${20 + item.depth * 14}px` }">
                {{ item.node.path || t('无路由') }} · {{ item.node.permission || t('无权限码') }}
              </span>
              <span class="mcard__meta" :style="{ paddingLeft: `${20 + item.depth * 14}px` }">
                <span>{{ t('排序') }}{{ item.node.sort }}</span>
                <span v-if="appFilter === '' && item.depth === 0">{{ appLabelOf(item.node.app_id) }}</span>
                <span :class="['tag', item.node.status === 1 ? 'tag--ok' : 'tag--off']">
                  {{ item.node.status === 1 ? t('正常') : t('停用') }}
                </span>
              </span>
            </div>
            <!-- 显示开关：数据状态（不是操作），独立留在卡片头右侧，与下方操作区视觉分层 -->
            <span class="menus-switch">
              <AppSwitch
                :model-value="item.node.visible === 1"
                :label="`显示 ${item.node.name}`"
                :disabled="!canUpdate"
                @update:model-value="value => toggleVisible(item.node, value)"
              />
            </span>
          </div>
          <!--
            手机卡片操作收敛：默认只外显「编辑」，下级 / 删除进卡片内「···」。
            「显示」开关是数据状态（不是操作），仍留在卡片头右侧，与操作区视觉分层。
            删除仍是 danger 色，但不再以红按钮抢整卡注意力；桌面表格操作列保持原样。
          -->
          <div v-if="canCreate || canUpdate || canDelete" class="mcard__acts">
            <button
              v-if="canUpdate"
              class="btn btn--sm"
              type="button"
              @click="openEdit(item.node)"
            >
              <Pencil :size="13" /> {{ t('编辑') }}
            </button>
            <div class="menus-card-more">
              <button
                class="btn btn--sm btn--icon btn--bare menus-card-more__btn"
                type="button"
                :aria-expanded="cardMenuId === item.node.id"
                :aria-label="t('更多操作')"
                @click="cardMenuId = cardMenuId === item.node.id ? null : item.node.id"
              >
                <MoreHorizontal :size="15" />
              </button>
              <div v-if="cardMenuId === item.node.id" class="menus-card-menu" role="menu">
                <button
                  v-if="canCreate && item.node.type !== 'btn'"
                  class="btn btn--sm btn--bare menus-card-menu__item"
                  type="button"
                  role="menuitem"
                  @click="
                    cardMenuId = null;
                    openCreate(item.node);
                  "
                >
                  <Plus :size="13" /> {{ item.node.type === 'menu' ? t('按钮') : t('下级') }}
                </button>
                <button
                  v-if="canDelete"
                  class="btn btn--sm btn--danger btn--bare menus-card-menu__item"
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
        <li v-if="!loading && flat.length === 0" class="mlist__hint menus-empty">
          <span>{{ filtering ? '没有匹配的菜单' : t('暂无菜单') }}</span>
          <button
            v-if="filtering"
            class="btn btn--sm menus-empty__reset"
            type="button"
            @click="resetFilters"
          >
            {{ t('清空筛选') }}
          </button>
        </li>
      </ul>
    </section>

    <!-- 导航星系：目录 / 页面 / 按钮的三层星图（复用同一份菜单树） -->
    <section v-if="altView === 'star'">
      <component
        :is="starMap"
        :tree="trees"
        :compact="device === 'mobile'"
        @edit="openEdit"
        @create="openCreate"
      />
    </section>

    <div v-if="dialogOpen" class="modal-mask" v-mask-close="() => (dialogOpen = false)">
      <div class="modal modal--sm">
        <header class="modal__head">
          <span class="modal__title">{{ dialogTitle }}</span>
        </header>
        <div class="modal__body">
          <!--
            归属应用决定权限码的命名空间。新建时可选；已有节点禁用 ——
            换应用要连父子一起换，单条换会造出跨应用的父子关系。
          -->
          <label class="field">
            <span class="field__label">{{ t('归属应用') }}</span>
            <select v-model="form.appId" class="select" :disabled="editingId !== null" @change="onAppChange">
              <option v-for="app in writableApps" :key="app.id" :value="app.id">{{ app.name }}</option>
            </select>

          </label>
          <label class="field">
            <span class="field__label">{{ t('上级菜单') }}</span>
            <select v-model.number="form.parentId" class="select">
              <option :value="0">{{ t('（根节点）') }}</option>
              <option v-for="item in parentOptions" :key="item.id" :value="item.id">
                {{ '　'.repeat(item.depth) }}{{ item.name }}
              </option>
            </select>
          </label>
          <label class="field">
            <span class="field__label">{{ t('名称') }}</span>
            <input
              v-model="form.name"
              class="input"
              maxlength="50"
              :placeholder="form.type === 'btn' ? t('如：新增用户') : ''"
            />
          </label>
          <label class="field">
            <span class="field__label">{{ t('类型') }}</span>
            <select v-model="form.type" class="select">
              <option value="dir">{{ t('目录') }}</option>
              <option value="menu">{{ t('页面') }}</option>
              <option value="btn">{{ t('按钮') }}</option>
            </select>
          </label>
          <label v-if="form.type !== 'btn'" class="field">
            <span class="field__label">{{ t('图标') }}</span>
            <div class="icon-pick">
              <span class="icon-pick__preview"><AppIcon :name="form.icon" :size="16" /></span>
              <select v-model="form.icon" class="select">
                <option v-for="name in iconOptions" :key="name" :value="name">{{ name }}</option>
              </select>
            </div>
          </label>
          <label v-if="form.type !== 'btn'" class="field">
            <span class="field__label">{{ t('路由') }}</span>
            <input v-model="form.path" class="input" maxlength="200" placeholder="/system/user" />
          </label>
          <label v-if="form.type === 'menu'" class="field">
            <span class="field__label">{{ t('视图键') }}</span>
            <input v-model="form.component" class="input" maxlength="200" />
          </label>
          <label class="field">
            <span class="field__label">{{ t('权限码') }}{{ form.type === 'btn' ? t('（按钮必填）') : '' }}</span>
            <input
              v-model="form.permission"
              class="input"
              maxlength="100"
              list="menu-permission-options"
              :placeholder="form.type === 'btn' ? 'admin:user:create' : 'admin:user:read'"
            />
            <datalist id="menu-permission-options">
              <option v-for="item in permissionOptions" :key="item.code" :value="item.code">
                {{ item.label }}
              </option>
            </datalist>
            <span v-if="permissionWarning" class="field__error">{{ permissionWarning }}</span>

          </label>
          <label class="field">
            <span class="field__label">{{ t('排序') }}</span>
            <input v-model.number="form.sort" class="input" type="number" min="0" />
          </label>
          <label v-if="form.type !== 'btn'" class="field">
            <span class="field__label">{{ t('显示') }}</span>
            <select v-model.number="form.visible" class="select">
              <option :value="1">{{ t('显示') }}</option>
              <option :value="0">{{ t('隐藏（所有角色都不显示）') }}</option>
            </select>
          </label>
          <label class="field">
            <span class="field__label">{{ t('状态') }}</span>
            <select v-model.number="form.status" class="select">
              <option :value="1">{{ t('启用') }}</option>
              <option :value="0">{{ t('停用') }}</option>
            </select>
          </label>
        </div>
        <footer class="modal__foot">
          <button class="btn btn--ghost" type="button" @click="dialogOpen = false">{{ t('取消') }}</button>
          <button class="btn btn--primary" type="button" @click="submit">{{ t('保存') }}</button>
        </footer>
      </div>
    </div>

    <!--
      手机底部固定操作栏：主动作（新建）常驻拇指区，次级动作收进右侧「···」。
      桌面端不渲染，动作回到工具栏右侧。
    -->
    <footer v-if="device === 'mobile' && altView === 'table'" class="menus-actions">
      <button
        v-if="canCreate"
        class="btn btn--primary menus-actions__main"
        type="button"
        :disabled="!currentAppWritable"
        :title="currentAppWritable ? '' : t('你没有该应用的管理权限')"
        @click="openCreate()"
      >
        <Plus :size="16" /> {{ t('新建菜单') }}
      </button>
      <button
        class="btn menus-actions__more"
        type="button"
        :aria-expanded="moreOpen"
        :aria-label="t('更多操作')"
        @click="moreOpen = true"
      >
        <MoreHorizontal :size="18" />
      </button>
    </footer>

    <!-- 手机「···」：折叠全部 / 刷新 / 筛选，底部 action sheet -->
    <Teleport to="body">
      <Transition name="menus-sheet">
        <div v-if="device === 'mobile' && moreOpen" class="menus-sheet-mask" v-mask-close="() => (moreOpen = false)">
          <div class="menus-sheet" role="dialog" aria-modal="true" :aria-label="t('更多操作')" @click.stop>
            <header class="menus-sheet__head">
              <h3>{{ t('更多操作') }}</h3>
              <button class="menus-sheet__close" type="button" :aria-label="t('关闭')" @click="moreOpen = false">
                <X :size="18" aria-hidden="true" />
              </button>
            </header>
            <div class="menus-sheet__body">
              <button
                v-if="expandableIds.length > 0"
                class="btn menus-sheet__item"
                type="button"
                @click="moreOpen = false; toggleAll()"
              >
                <AppIcon name="chevronRight" :size="15" :class="{ 'is-open': !allCollapsed }" />
                {{ allCollapsed ? t('展开全部') : t('折叠全部') }}
              </button>
              <button class="btn menus-sheet__item" type="button" :disabled="loading" @click="moreOpen = false; refreshAll()">
                <RefreshCw :size="15" :class="{ 'is-spinning': loading }" :aria-hidden="true" /> {{ t('刷新') }}
              </button>
              <button class="btn menus-sheet__item" type="button" @click="moreOpen = false; filterOpen = true">
                <Filter :size="15" aria-hidden="true" /> {{ t('筛选') }}
                <span v-if="activeFilterCount" class="menus-filter-badge">{{ activeFilterCount }}</span>
              </button>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>

    <!-- 筛选抽屉：应用分档搬到这里；手机贴底 sheet，桌面居中 modal -->
    <Teleport to="body">
      <Transition name="menus-sheet">
        <div
          v-if="filterOpen"
          class="menus-sheet-mask"
          :class="{ 'menus-sheet-mask--center': device !== 'mobile' }"
          v-mask-close="() => (filterOpen = false)"
        >
          <div
            class="menus-sheet"
            :class="{ 'menus-sheet--modal': device !== 'mobile' }"
            role="dialog"
            aria-modal="true"
            :aria-label="t('筛选条件')"
            @click.stop
          >
            <header class="menus-sheet__head">
              <h3>{{ t('筛选条件') }}</h3>
              <button class="menus-sheet__close" type="button" :aria-label="t('关闭')" @click="filterOpen = false">
                <X :size="18" aria-hidden="true" />
              </button>
            </header>
            <div class="menus-sheet__meta">
              <span>{{ t('已选') }} {{ activeFilterCount }} {{ t('项') }}</span>
              <button
                v-if="activeFilterCount"
                class="btn btn--sm menus-sheet__reset"
                type="button"
                @click="resetFilters"
              >
                {{ t('重置') }}
              </button>
            </div>
            <div class="menus-sheet__body">
              <label class="menus-sheet__field">
                <span>{{ t('所属应用') }}</span>
                <!--
                  刻意用 :value + onPickApp 而非 v-model：switchApp 里有"值没变就 return"
                  的防重复请求守卫，v-model 会先改值让守卫永远命中、树不再重新加载。
                -->
                <select
                  :value="appFilter"
                  class="select"
                  :aria-label="t('按应用筛选')"
                  @change="onPickApp"
                >
                  <option value="">{{ t('全部应用（') }}{{ totalCount }}）</option>
                  <option v-for="app in apps" :key="app.id" :value="app.id">
                    {{ app.name }}{{ app.writable === false ? t('（只读）') : '' }}
                  </option>
                </select>
              </label>
            </div>
            <footer class="menus-sheet__foot">
              <button class="btn btn--primary menus-sheet__done" type="button" @click="filterOpen = false">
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
/* 筛选条骨架在 components.css（`.filterbar`），这里只钉应用下拉的宽度：
   最长的应用名是「RetroWeb 逆合成工作台」，200px 才不截断。
   手机分支不走这个类，仍用 .menus-bar / 筛选抽屉。 */
.filterbar__app {
  flex: 0 0 200px;
}

/* 手机端 tab 才独立成行、通栏横滑；桌面恢复全局 .tabbar 紧凑形态，与筛选同排 */
@media (max-width: 820px) {
  /* 🔴 这里**只管排版，不管配色** —— 与 roles-tabs 同一口径。
     早先给 `.is-on` 写了 `primary-soft` 底 + `primary` 描边，把 pocket 的
     「文字 + 2px 下划线」强行套成蓝底蓝框的小方块（看着像输入框），
     default / glass 也被多套一层框；而且这几条权重与主题 kit 打平（都是四个类），
     靠"后注入"才赢下来，随时可能随打包顺序反转，所以整段删掉。
     `overflow-x: auto` 改成 `visible`：auto 会裁掉胶囊的圆角与阴影。 */
  .menus-tabs {
    width: 100%;
    margin-top: 12px;
    margin-bottom: 8px;
    overflow: visible;
  }

  .menus-tabs .tab {
    flex: 1 1 0;
    justify-content: center;
    min-width: 0;
  }
}

/* 搜索 / 筛选行：本页无关键词搜索，搜索位由筛选按钮右侧占位吃掉剩余宽度 */
.menus-bar {
  align-items: center;
  row-gap: 8px;
}

.menus-search-spacer {
  flex: 1 1 auto;
  min-width: 0;
}

.menus-filter-btn {
  flex: none;
  gap: 5px;
  white-space: nowrap;
}

.menus-filter-badge {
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

.btn--primary .menus-filter-badge {
  background: var(--mauth-surface);
  color: var(--mauth-primary);
}

/* 手机底部固定栏占位，避免最后一行被盖住 */
.menus-list--pad {
  padding-bottom: calc(var(--control-h) + 40px + env(safe-area-inset-bottom));
}

.menus-empty {
  display: grid;
  justify-items: center;
  gap: 8px;
  padding: 16px;
}

.menus-empty__reset {
  min-height: var(--control-h);
}

/* ── 手机底部固定栏 ─────────────────────────────── */
.menus-actions {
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

.menus-actions__main {
  flex: 1;
  min-height: var(--control-h);
}

.menus-actions__more {
  flex: none;
  width: var(--control-h);
  height: var(--control-h);
  min-height: var(--control-h);
  padding: 0;
  justify-content: center;
}

/* ── 手机卡片内「···」小菜单 ─────────────────────── */
.menus-card-more {
  position: relative;
  margin-left: auto;
}

/* 常驻但极轻：它只是个入口，不该在每张卡上留一个方块描边。
   `.btn--bare` 已经把底/边/影摘掉，这里只补字色与 hover（见 components.css）。 */
.menus-card-more__btn {
  width: var(--control-h);
  height: var(--control-h);
  justify-content: center;
  color: var(--mauth-text-faint);
}

.menus-card-more__btn:hover:not(:disabled) {
  background: var(--mauth-hover);
  color: var(--mauth-text-mid);
}

.menus-card-menu {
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
.menus-card-menu__item {
  justify-content: flex-start;
  min-height: var(--control-h);
  color: var(--mauth-text);
}

.menus-card-menu__item:hover:not(:disabled) {
  background: var(--mauth-hover);
}

.menus-card-menu__item.btn--danger {
  color: var(--mauth-danger);
}

.menus-card-menu__item.btn--danger:hover:not(:disabled) {
  background: var(--mauth-danger-soft);
}

/* 显示开关：数据状态，加淡底胶囊与操作区拉开层次 */
.menus-switch {
  display: inline-grid;
  place-items: center;
  flex: none;
  padding: 2px 4px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-sm);
  background: var(--mauth-surface-2);
}

/* ── 筛选抽屉 / 更多面板（手机贴底 sheet，桌面居中 modal） ────────── */
.menus-sheet-mask {
  position: fixed;
  inset: 0;
  z-index: 1200;
  display: flex;
  align-items: flex-end;
  background: color-mix(in srgb, var(--mauth-text) 34%, transparent);
  -webkit-backdrop-filter: blur(4px);
  backdrop-filter: blur(4px);
}

.menus-sheet-mask--center {
  align-items: center;
  justify-content: center;
}

.menus-sheet {
  width: 100%;
  max-height: 82vh;
  overflow-y: auto;
  padding-bottom: env(safe-area-inset-bottom);
  border-top: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-lg) var(--mauth-radius-lg) 0 0;
  background: var(--mauth-surface);
  box-shadow: var(--e1);
}

.menus-sheet--modal {
  width: min(420px, calc(100% - 32px));
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-lg);
}

.menus-sheet__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 16px 8px;
}

.menus-sheet__head h3 {
  margin: 0;
  font-size: 15px;
  color: var(--mauth-text);
}

.menus-sheet__close {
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

.menus-sheet__meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 0 16px 8px;
  font-size: 12px;
  color: var(--mauth-text-faint);
}

.menus-sheet__reset {
  color: var(--mauth-primary);
}

.menus-sheet__body {
  display: grid;
  gap: 12px;
  padding: 8px 16px 16px;
}

.menus-sheet__field {
  display: grid;
  gap: 6px;
  font-size: 12px;
  color: var(--mauth-text-mid);
}

.menus-sheet__field .select {
  width: 100%;
}

.menus-sheet__item {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  width: 100%;
  min-height: var(--control-h);
}

.menus-sheet__foot {
  display: flex;
  padding: 0 16px 16px;
}

.menus-sheet__done {
  flex: 1;
  min-height: var(--control-h);
}

.menus-sheet-enter-active,
.menus-sheet-leave-active {
  transition: opacity 0.18s ease;
}

.menus-sheet-enter-from,
.menus-sheet-leave-to {
  opacity: 0;
}

/* 刷新中的旋转：点击之后图标必须动起来 */
.menus-refresh .is-spinning {
  animation: menus-spin 0.9s linear infinite;
}

@keyframes menus-spin {
  to {
    transform: rotate(360deg);
  }
}

@media (prefers-reduced-motion: reduce) {
  .menus-refresh .is-spinning {
    animation: none;
  }
}

/* 顶层行标注归属应用（"全部"视图下才有意义，分档后冗余） */
.app-tag {
  margin-left: 6px;
  flex: none;
}

/* 图标选择：左边实时预览，右边下拉 —— 选之前就能看见长什么样 */
.icon-pick {
  display: flex;
  align-items: center;
  gap: 8px;
}

.icon-pick__preview {
  display: grid;
  place-items: center;
  flex: none;
  width: 36px;
  height: 36px;
  border: 1px solid var(--mauth-border-strong);
  border-radius: var(--mauth-radius-xs);
  background: var(--mauth-surface-2);
  color: var(--mauth-text-mid);
}

.icon-pick .select {
  flex: 1;
  min-width: 0;
}

/* 操作列三个图标按钮：删除单独给红色，其余保持幽灵态 */
.btn--icon.is-danger:hover:not(:disabled) {
  color: var(--mauth-danger);
  border-color: color-mix(in srgb, var(--mauth-danger) 34%, transparent);
  background: var(--mauth-danger-soft);
}

/* ── 树形行：折叠箭头 + 名称 + 子项计数 ───────────────────────── */

.menu-cell {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.menu-twist {
  display: grid;
  place-items: center;
  flex: none;
  width: 20px;
  height: 20px;
  padding: 0;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: var(--mauth-text-faint);
  cursor: pointer;
  transition:
    background 0.16s var(--ease),
    color 0.16s var(--ease);
}

.menu-twist:hover {
  background: var(--mauth-hover);
  color: var(--mauth-text);
}

/* 叶子节点的同宽占位：不显示但占位，保证同层名字左边缘对齐 */
.menu-twist.is-leaf {
  cursor: default;
  pointer-events: none;
}

/* 箭头旋转 90° = 已展开（与用户页的部门树同一语义） */
.menu-twist :deep(svg),
.toolbar :deep(svg) {
  transition: transform 0.16s var(--ease);
}

.menu-twist :deep(svg.is-open),
.toolbar :deep(svg.is-open) {
  transform: rotate(90deg);
}

.menu-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 按钮行弱化：它是"权限点"而不是导航项，不该和目录/页面抢注意力 */
.menu-name.is-btn {
  color: var(--mauth-text-mid);
}

/* 子项数：折叠后仍看得出藏了几个 */
.menu-count {
  flex: none;
  min-width: 18px;
  padding: 0 6px;
  border-radius: 999px;
  background: var(--mauth-hover);
  color: var(--mauth-text-faint);
  font-size: 10.5px;
  line-height: 16px;
  text-align: center;
}
</style>

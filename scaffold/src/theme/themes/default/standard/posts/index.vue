<script setup lang="ts">
import { useI18n } from 'vue-i18n';
const { t: t } = useI18n();

/**
 * 珍珠玻璃 · 岗位管理版式
 *
 * 版式只负责"长什么样"：数据、分页、增删改全在容器（`views/system/Posts.vue`），
 * 契约见 `theme/views/posts.ts`。这里一行请求、一个 store 都没有。
 *
 * 「表格 vs 卡片」两态留在同一份实现里（按 `ctx.device` 切）：手机端不是另一套页面，
 * 只是把一行折成一张卡，拆成两份只会让两边的字段顺序慢慢漂移。`mobile/` 目录转发到
 * 这里，正是这个理由。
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
  Search,
  Trash2,
  X
} from 'lucide-vue-next';
import ReadOnlyTag from '@/components/ui/ReadOnlyTag.vue';
import type { PostsViewContext } from '@/theme/views/posts';

const props = defineProps<{ ctx: PostsViewContext }>();

/*
 * 把 ctx 平铺回模板原来的名字 —— 搬迁前模板用的是这些名字，逐字保留就不用逐行改。
 * 解构出来的是**同一个 Ref**（不是快照），所以响应性与 `.value` 写法都不变；
 * `ladder: PostLadder` 是给模板里的组件标签换个别名。
 */
const {
  list,
  altView,
  device,
  ladderPosts,
  ladder: PostLadder,
  canCreate,
  canUpdate,
  canDelete,
  dialogOpen,
  editingId,
  form,
  openCreate,
  openEdit,
  editFromLadder,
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

/** 抽屉里生效的条件数（状态是唯一收进抽屉的条件；关键词仍走搜索框） */
const activeFilterCount = computed(() => (list.query.status === '' || list.query.status == null ? 0 : 1));

/** 空态判定：关键词或状态任一生效即视为筛选中 */
const filtering = computed(() => !!(list.query.keyword || (list.query.status !== '' && list.query.status != null)));

/** 空态与抽屉共用的重置入口：关键词和状态一起清，避免"清了却还有条件" */
function resetFilters() {
  list.query.keyword = '';
  list.query.status = '';
  cardMenuId.value = null;
  list.search();
}
</script>

<template>
  <div>
    <div class="page__head">
      <h2 class="page__title">{{ t('岗位管理') }}</h2>
      <span class="page__sub">{{ t('共') }}{{ list.total.value }}{{ t('个岗位') }}</span>
      <ReadOnlyTag code="admin:post:update" :scope="t('岗位')" />
    </div>

    <!-- 桌面：视图切换与搜索/操作同一 toolbar 行，tab 是紧凑分段控件（改造前的形态） -->
    <template v-if="device !== 'mobile'">
      <div class="toolbar posts-bar">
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
            :aria-selected="altView === 'ladder'"
            :class="['tab', { 'is-on': altView === 'ladder' }]"
            @click="altView = 'ladder'"
          >
            {{ t('岗位阶梯') }}
          </button>
        </div>
        <template v-if="altView === 'table'">
          <input
            v-model="list.query.keyword"
            class="input"
            style="width: 200px"
            :placeholder="t('编码 / 名称')"
            @keyup.enter="list.search"
          />
          <button class="btn btn--sm" type="button" @click="list.search">{{ t('查询') }}</button>
          <span class="toolbar__spacer"></span>
          <button class="btn btn--sm" type="button" :disabled="list.loading.value" @click="list.load">
            <RefreshCw :size="15" /> {{ t('刷新') }}
          </button>
          <button v-if="canCreate" class="btn btn--primary btn--sm" type="button" @click="openCreate">
            <Plus :size="15" /> {{ t('新建岗位') }}
          </button>
        </template>
      </div>
    </template>

    <!-- 手机：tab 独立成行、通栏横滑；搜索筛选单独一行，操作下沉到底栏 -->
    <template v-else>
    <!--
      视图 tab 独立成行、通栏横滑，不再和搜索框挤在一起。
      必须始终渲染（岗位阶梯视图也要靠它切回列表），所以不挂 v-if。
    -->
    <div class="tabbar posts-tabs" role="tablist" :aria-label="t('视图')">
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
        :aria-selected="altView === 'ladder'"
        :class="['tab', { 'is-on': altView === 'ladder' }]"
        @click="altView = 'ladder'"
      >
        {{ t('岗位阶梯') }}
      </button>
    </div>

    <!--
      搜索 + 筛选单独一行：搜索框吃掉剩余宽度，状态收进筛选抽屉。
      查询并入搜索框右侧图标按钮；刷新 / 新建手机下沉，桌面仍留在这行右侧。
    -->
    <div v-if="altView === 'table'" class="toolbar posts-bar">
      <span class="input-wrap posts-search">
        <Search :size="14" class="input-wrap__icon" />
        <input
          v-model="list.query.keyword"
          class="input"
          :placeholder="t('编码 / 名称')"
          @keyup.enter="list.search"
        />
        <button
          class="posts-search__go"
          type="button"
          :aria-label="t('查询')"
          @click="list.search"
        >
          <Search :size="14" />
        </button>
      </span>
      <button
        class="btn btn--sm posts-filter-btn"
        :class="{ 'btn--primary': activeFilterCount > 0 }"
        type="button"
        :aria-expanded="filterOpen"
        :aria-label="t('筛选')"
        @click="filterOpen = true"
      >
        <Filter :size="15" aria-hidden="true" />
        <span>{{ t('筛选') }}</span>
        <span v-if="activeFilterCount" class="posts-filter-badge">{{ activeFilterCount }}</span>
      </button>
      <template v-if="device !== 'mobile'">
        <span class="toolbar__spacer"></span>
        <button class="btn btn--sm posts-refresh" type="button" :disabled="list.loading.value" @click="list.load">
          <RefreshCw :size="15" :class="{ 'is-spinning': list.loading.value }" /> {{ t('刷新') }}
        </button>
        <button v-if="canCreate" class="btn btn--primary btn--sm" type="button" @click="openCreate">
          <Plus :size="15" /> {{ t('新建岗位') }}
        </button>
      </template>
    </div>
    </template>

    <p v-if="list.errorMessage.value" class="tag tag--off">{{ list.errorMessage.value }}</p>

    <section
      v-if="altView === 'table'"
      class="panel"
      :class="{ 'posts-list--pad': device === 'mobile' }"
    >
      <div v-if="device !== 'mobile'" class="table-wrap">
        <table class="table">
          <colgroup>
            <col style="width: 140px" />
            <col style="width: 130px" />
            <col style="width: 58px" />
            <col style="width: 58px" />
            <col style="width: 58px" />
            <col style="width: 137px" />
            <col style="width: 168px" />
          </colgroup>
          <thead>
            <tr>
              <th>名称</th>
              <th>编码</th>
              <th>在岗</th>
              <th>排序</th>
              <th>状态</th>
              <th>备注</th>
              <th class="col-actions">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in list.rows.value" :key="row.id">
              <td>{{ row.post_name }}</td>
              <td class="mono">{{ row.post_code }}</td>
              <td class="mono">{{ row.user_count }}</td>
              <td class="mono">{{ row.sort }}</td>
              <td>
                <span class="tag" :class="row.status === 1 ? 'tag--ok' : 'tag--off'">{{
                  row.status === 1 ? '启用' : '停用'
                }}</span>
              </td>
              <td>{{ row.remark || '—' }}</td>
              <td class="col-actions">
                <button
                  v-if="canUpdate"
                  class="btn btn--ghost btn--sm"
                  type="button"
                  @click="openEdit(row)"
                >
                  <Pencil :size="14" /> 编辑
                </button>
                <button
                  v-if="canDelete"
                  class="btn btn--danger btn--sm"
                  type="button"
                  @click="remove(row)"
                >
                  <Trash2 :size="14" /> 删除
                </button>
              </td>
            </tr>
            <tr v-if="!list.loading.value && list.rows.value.length === 0">
              <td colspan="7">
                <div class="empty posts-empty">
                  <span>{{ filtering ? '没有匹配的岗位' : '暂无岗位' }}</span>
                  <button
                    v-if="filtering"
                    class="btn btn--sm posts-empty__reset"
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
        手机端：一张卡一个岗位。
        标题行放「名称 + 在岗人数」，第二行是编码与备注（放不下就省略），
        操作整行铺开 —— 表格在 390px 上会退化成每个单元格一行 label，一屏只看得下一个人。
      -->
      <ul v-else class="mlist">
        <li v-for="row in list.rows.value" :key="row.id" class="mcard">
          <div class="mcard__head">
            <div class="mcard__main">
              <span class="mcard__title">
                <span class="mcard__title-text">{{ row.post_name }}</span>
                <span class="tag" :class="row.status === 1 ? 'tag--ok' : 'tag--off'">
                  {{ row.status === 1 ? '启用' : '停用' }}
                </span>
              </span>
              <span class="mcard__sub mono">{{ row.post_code }} · 排序 {{ row.sort }}</span>
            </div>
            <span class="mcard__meta">
              <span><b class="tnum">{{ row.user_count }}</b> 人在岗</span>
            </span>
          </div>
          <span v-if="row.remark" class="mcard__sub">{{ row.remark }}</span>
          <!--
            手机卡片操作收敛：默认只外显「编辑」，删除进卡片内「···」。
            删除仍是 danger 色，但不再以红按钮抢整卡的注意力；桌面表格操作列保持原样。
          -->
          <div v-if="canUpdate || canDelete" class="mcard__acts">
            <button
              v-if="canUpdate"
              class="btn btn--sm"
              type="button"
              @click="openEdit(row)"
            >
              <Pencil :size="13" /> 编辑
            </button>
            <div class="posts-card-more">
              <button
                class="btn btn--sm btn--icon btn--bare posts-card-more__btn"
                type="button"
                :aria-expanded="cardMenuId === row.id"
                :aria-label="t('更多操作')"
                @click="cardMenuId = cardMenuId === row.id ? null : row.id"
              >
                <MoreHorizontal :size="15" />
              </button>
              <div v-if="cardMenuId === row.id" class="posts-card-menu" role="menu">
                <button
                  v-if="canDelete"
                  class="btn btn--sm btn--danger btn--bare posts-card-menu__item"
                  type="button"
                  role="menuitem"
                  @click="
                    cardMenuId = null;
                    remove(row);
                  "
                >
                  <Trash2 :size="13" /> {{ t('删除') }}
                </button>
              </div>
            </div>
          </div>
        </li>
        <li v-if="!list.loading.value && list.rows.value.length === 0" class="mlist__hint posts-empty">
          <span>{{ filtering ? '没有匹配的岗位' : '暂无岗位' }}</span>
          <button
            v-if="filtering"
            class="btn btn--sm posts-empty__reset"
            type="button"
            @click="resetFilters"
          >
            {{ t('清空筛选') }}
          </button>
        </li>
      </ul>

      <div class="pager">
        <span class="mono">第 {{ list.query.pageNum }} / {{ list.pageCount.value }} 页</span>
        <button class="btn btn--sm" type="button" :disabled="list.query.pageNum <= 1" @click="list.turnPage(-1)">
          上一页
        </button>
        <button
          class="btn btn--sm"
          type="button"
          :disabled="list.query.pageNum >= list.pageCount.value"
          @click="list.turnPage(1)"
        >
          下一页
        </button>
      </div>
    </section>

    <!-- 岗位阶梯：按 sort 自左下向右上铺开的台阶 + 在岗成员 -->
    <section v-if="altView === 'ladder'">
      <!--
        阶梯是容器经 ctx 传进来的异步组件（版式不该知道它从哪个文件来）。
        用 <component :is> 而不是 <PostLadder>：静态组件自检关卡只认本文件里
        import 过的名字，动态组件走 is 绑定，才是"版式不认识业务组件"的正确写法。
      -->
      <component
        :is="PostLadder"
        :posts="ladderPosts"
        :loading="list.loading.value"
        :compact="device === 'mobile'"
        @edit="editFromLadder"
      />
    </section>

    <div v-if="dialogOpen" class="modal-mask" v-mask-close="() => (dialogOpen = false)">
      <div class="modal modal--sm">
        <header class="modal__head">
          <span class="modal__title">{{ editingId ? '编辑岗位' : '新建岗位' }}</span>
        </header>
        <div class="modal__body">
          <label class="field">
            <span class="field__label">岗位编码</span>
            <input v-model="form.postCode" class="input" maxlength="50" :disabled="!!editingId" />
          </label>
          <label class="field">
            <span class="field__label">岗位名称</span>
            <input v-model="form.postName" class="input" maxlength="50" />
          </label>
          <label class="field">
            <span class="field__label">排序 / 层级</span>
            <input v-model.number="form.sort" class="input" type="number" min="0" />
            <!--
              层级没有单独字段：**排序数字相同 = 同一级**。财务总经理与研发总经理都填 1，
              在阶梯里就并排在同一层；填 1 和 2 则是上下两级。多一个"职级"字段就多一处
              会不一致（职级改了、排序没改，阶梯与列表各说一套）。
            -->

          </label>
          <label class="field">
            <span class="field__label">状态</span>
            <select v-model.number="form.status" class="select">
              <option :value="1">启用</option>
              <option :value="0">停用</option>
            </select>
          </label>
          <label class="field">
            <span class="field__label">备注</span>
            <input v-model="form.remark" class="input" maxlength="255" />
          </label>
        </div>
        <footer class="modal__foot">
          <button class="btn btn--ghost" type="button" @click="dialogOpen = false">取消</button>
          <button class="btn btn--primary" type="button" @click="submit">保存</button>
        </footer>
      </div>
    </div>

    <!--
      手机底部固定操作栏：主动作（新建）常驻拇指区，次级动作收进右侧「···」。
      桌面端不渲染，动作回到工具栏右侧。
    -->
    <footer v-if="device === 'mobile' && altView === 'table'" class="posts-actions">
      <button
        v-if="canCreate"
        class="btn btn--primary posts-actions__main"
        type="button"
        @click="openCreate"
      >
        <Plus :size="16" /> {{ t('新建岗位') }}
      </button>
      <button
        class="btn posts-actions__more"
        type="button"
        :aria-expanded="moreOpen"
        :aria-label="t('更多操作')"
        @click="moreOpen = true"
      >
        <MoreHorizontal :size="18" />
      </button>
    </footer>

    <!-- 手机「···」：刷新 / 筛选，底部 action sheet -->
    <Teleport to="body">
      <Transition name="posts-sheet">
        <div v-if="device === 'mobile' && moreOpen" class="posts-sheet-mask" v-mask-close="() => (moreOpen = false)">
          <div class="posts-sheet" role="dialog" aria-modal="true" :aria-label="t('更多操作')" @click.stop>
            <header class="posts-sheet__head">
              <h3>{{ t('更多操作') }}</h3>
              <button class="posts-sheet__close" type="button" :aria-label="t('关闭')" @click="moreOpen = false">
                <X :size="18" aria-hidden="true" />
              </button>
            </header>
            <div class="posts-sheet__body">
              <button class="btn posts-sheet__item" type="button" :disabled="list.loading.value" @click="moreOpen = false; list.load()">
                <RefreshCw :size="15" :class="{ 'is-spinning': list.loading.value }" :aria-hidden="true" /> {{ t('刷新') }}
              </button>
              <button class="btn posts-sheet__item" type="button" @click="moreOpen = false; filterOpen = true">
                <Filter :size="15" aria-hidden="true" /> {{ t('筛选') }}
                <span v-if="activeFilterCount" class="posts-filter-badge">{{ activeFilterCount }}</span>
              </button>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>

    <!-- 筛选抽屉：状态从工具栏搬到这里；手机贴底 sheet，桌面居中 modal -->
    <Teleport to="body">
      <Transition name="posts-sheet">
        <div
          v-if="filterOpen"
          class="posts-sheet-mask"
          :class="{ 'posts-sheet-mask--center': device !== 'mobile' }"
          v-mask-close="() => (filterOpen = false)"
        >
          <div
            class="posts-sheet"
            :class="{ 'posts-sheet--modal': device !== 'mobile' }"
            role="dialog"
            aria-modal="true"
            :aria-label="t('筛选条件')"
            @click.stop
          >
            <header class="posts-sheet__head">
              <h3>{{ t('筛选条件') }}</h3>
              <button class="posts-sheet__close" type="button" :aria-label="t('关闭')" @click="filterOpen = false">
                <X :size="18" aria-hidden="true" />
              </button>
            </header>
            <div class="posts-sheet__meta">
              <span>{{ t('已选') }} {{ activeFilterCount }} {{ t('项') }}</span>
              <button
                v-if="activeFilterCount"
                class="btn btn--sm posts-sheet__reset"
                type="button"
                @click="resetFilters"
              >
                {{ t('重置') }}
              </button>
            </div>
            <div class="posts-sheet__body">
              <label class="posts-sheet__field">
                <span>{{ t('状态') }}</span>
                <select v-model="list.query.status" class="select" @change="list.search">
                  <option value="">{{ t('全部状态') }}</option>
                  <option :value="1">{{ t('启用') }}</option>
                  <option :value="0">{{ t('停用') }}</option>
                </select>
              </label>
            </div>
            <footer class="posts-sheet__foot">
              <button class="btn btn--primary posts-sheet__done" type="button" @click="filterOpen = false">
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

/* 手机端 tab 才独立成行、通栏横滑；桌面恢复全局 .tabbar 紧凑形态，与搜索同排 */
@media (max-width: 820px) {
  /* 🔴 这里**只管排版，不管配色** —— 与 roles-tabs 同一口径。
     早先给 `.is-on` 写了 `primary-soft` 底 + `primary` 描边，把 pocket 的
     「文字 + 2px 下划线」强行套成蓝底蓝框的小方块（看着像输入框），
     default / glass 也被多套一层框；而且这几条权重与主题 kit 打平（都是四个类），
     靠"后注入"才赢下来，随时可能随打包顺序反转，所以整段删掉。
     `overflow-x: auto` 改成 `visible`：auto 会裁掉胶囊的圆角与阴影。 */
  .posts-tabs {
    width: 100%;
    margin-top: 12px;
    margin-bottom: 8px;
    overflow: visible;
  }

  .posts-tabs .tab {
    flex: 1 1 0;
    justify-content: center;
    min-width: 0;
  }
}

/* 搜索 / 筛选行：搜索框吃掉剩余宽度 */
.posts-bar {
  align-items: center;
  row-gap: 8px;
}

.posts-search {
  position: relative;
  flex: 1 1 auto;
  width: auto;
  min-width: 0;
}

.posts-search .input {
  width: 100%;
  padding-right: calc(var(--control-h) - 2px);
}

/* 查询并入搜索框右侧：不再单独占工具栏 */
.posts-search__go {
  position: absolute;
  right: 3px;
  top: 50%;
  transform: translateY(-50%);
  display: grid;
  place-items: center;
  width: calc(var(--control-h) - 8px);
  height: calc(var(--control-h) - 8px);
  padding: 0;
  border: 0;
  border-radius: var(--mauth-radius-sm);
  background: none;
  color: var(--mauth-text-mid);
  cursor: pointer;
}

.posts-search__go:hover {
  background: var(--mauth-hover);
  color: var(--mauth-primary);
}

.posts-filter-btn {
  flex: none;
  gap: 5px;
  white-space: nowrap;
}

.posts-filter-badge {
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

.btn--primary .posts-filter-badge {
  background: var(--mauth-surface);
  color: var(--mauth-primary);
}

/* 手机底部固定栏占位，避免最后一行被盖住 */
.posts-list--pad {
  padding-bottom: calc(var(--control-h) + 40px + env(safe-area-inset-bottom));
}

.posts-empty {
  display: grid;
  justify-items: center;
  gap: 8px;
  padding: 16px;
}

.posts-empty__reset {
  min-height: var(--control-h);
}

/* ── 手机底部固定栏 ─────────────────────────────── */
.posts-actions {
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

.posts-actions__main {
  flex: 1;
  min-height: var(--control-h);
}

.posts-actions__more {
  flex: none;
  width: var(--control-h);
  height: var(--control-h);
  min-height: var(--control-h);
  padding: 0;
  justify-content: center;
}

/* ── 手机卡片内「···」小菜单 ─────────────────────── */
.posts-card-more {
  position: relative;
  margin-left: auto;
}

/* 常驻但极轻：它只是个入口，不该在每张卡上留一个方块描边。
   `.btn--bare` 已经把底/边/影摘掉，这里只补字色与 hover（见 components.css）。 */
.posts-card-more__btn {
  width: var(--control-h);
  height: var(--control-h);
  justify-content: center;
  color: var(--mauth-text-faint);
}

.posts-card-more__btn:hover:not(:disabled) {
  background: var(--mauth-hover);
  color: var(--mauth-text-mid);
}

.posts-card-menu {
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
.posts-card-menu__item {
  justify-content: flex-start;
  min-height: var(--control-h);
  color: var(--mauth-text);
}

.posts-card-menu__item:hover:not(:disabled) {
  background: var(--mauth-hover);
}

.posts-card-menu__item.btn--danger {
  color: var(--mauth-danger);
}

.posts-card-menu__item.btn--danger:hover:not(:disabled) {
  background: var(--mauth-danger-soft);
}

/* ── 筛选抽屉 / 更多面板（手机贴底 sheet，桌面居中 modal） ────────── */
.posts-sheet-mask {
  position: fixed;
  inset: 0;
  z-index: 1200;
  display: flex;
  align-items: flex-end;
  background: color-mix(in srgb, var(--mauth-text) 34%, transparent);
  -webkit-backdrop-filter: blur(4px);
  backdrop-filter: blur(4px);
}

.posts-sheet-mask--center {
  align-items: center;
  justify-content: center;
}

.posts-sheet {
  width: 100%;
  max-height: 82vh;
  overflow-y: auto;
  padding-bottom: env(safe-area-inset-bottom);
  border-top: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-lg) var(--mauth-radius-lg) 0 0;
  background: var(--mauth-surface);
  box-shadow: var(--e1);
}

.posts-sheet--modal {
  width: min(420px, calc(100% - 32px));
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-lg);
}

.posts-sheet__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 16px 8px;
}

.posts-sheet__head h3 {
  margin: 0;
  font-size: 15px;
  color: var(--mauth-text);
}

.posts-sheet__close {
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

.posts-sheet__meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 0 16px 8px;
  font-size: 12px;
  color: var(--mauth-text-faint);
}

.posts-sheet__reset {
  color: var(--mauth-primary);
}

.posts-sheet__body {
  display: grid;
  gap: 12px;
  padding: 8px 16px 16px;
}

.posts-sheet__field {
  display: grid;
  gap: 6px;
  font-size: 12px;
  color: var(--mauth-text-mid);
}

.posts-sheet__field .select {
  width: 100%;
}

.posts-sheet__item {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  width: 100%;
  min-height: var(--control-h);
}

.posts-sheet__foot {
  display: flex;
  padding: 0 16px 16px;
}

.posts-sheet__done {
  flex: 1;
  min-height: var(--control-h);
}

.posts-sheet-enter-active,
.posts-sheet-leave-active {
  transition: opacity 0.18s ease;
}

.posts-sheet-enter-from,
.posts-sheet-leave-to {
  opacity: 0;
}

/* 刷新中的旋转：点击之后图标必须动起来 */
.posts-refresh .is-spinning {
  animation: posts-spin 0.9s linear infinite;
}

@keyframes posts-spin {
  to {
    transform: rotate(360deg);
  }
}

@media (prefers-reduced-motion: reduce) {
  .posts-refresh .is-spinning {
    animation: none;
  }
}
</style>

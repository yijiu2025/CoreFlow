<script setup lang="ts">
/**
 * 集合管理 · 版式（桌面端）· 装配页
 *
 * 一棵可拖拽、可无限下钻的树。拖拽只做两件事：移动父级（`dropOn`）、同级排序（`reorder`），
 * 判定（能不能拖、拖哪算非法）全在容器里 —— 版式只报"谁被拖起 / 落在谁身上"。
 *
 * 结构拆分：
 *   · 本文件：页头 + 错误/空态 + 树行渲染与拖拽/改名事件绑定 + 弹窗开关状态；
 *   · `CollectionFormDialog`：新建 / + 子集 / 改封面 / 改说明 四合一表单弹窗；
 *   · `CollectionPreviewDialog`：只读预览（封面 + 说明 + 条目列表），数据加载在弹窗内；
 *   · `styles/page.css`：页面骨架与树；`styles/dialog.css`：弹窗与封面编辑器（子组件共用）。
 *
 * 弹窗三条（成文约定，别漏）：
 *   ① 子组件内 `<Teleport to="body">` —— `.cols` 里卡片带 overflow，留里面会被裁；
 *   ② 挂到 body 后不继承字号刻度，`.c-mask` 上重定义一遍；
 *   ③ 聚合布尔 `anyDialogOpen` 驱动滚动锁 + Esc —— 避免嵌套/多源监听重复累加锁计数。
 *
 * @author yijiu2025
 * @since 2026-12-07
 */
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import type { CollectionRow, CollectionsViewContext } from '@/theme/views/collections';
import CollectionFormDialog from './components/CollectionFormDialog.vue';
import CollectionPreviewDialog from './components/CollectionPreviewDialog.vue';

const props = defineProps<{ ctx: CollectionsViewContext }>();

const {
  rows,
  loading,
  error,
  busy,
  canManage,
  editingId,
  editingName,
  draggingId,
  dropTargetId,
  startRename,
  commitRename,
  cancelRename,
  remove,
  startDrag,
  hoverDrop,
  dropOn,
  reorder,
  openCollection,
  refresh
} = props.ctx;

/* ── 弹窗开关（纯 UI 状态） ──────────────────────────────────────────── */

type FormMode = 'create' | 'child' | 'cover' | 'doc';

interface FormState {
  mode: FormMode;
  row: CollectionRow | null;
}

/** 表单弹窗状态（`null` = 关闭；`row` 为改封面 / 改说明的目标行） */
const formState = ref<FormState | null>(null);
/** 预览弹窗目标行（`null` = 关闭） */
const previewRow = ref<CollectionRow | null>(null);

function openCreate(): void {
  formState.value = { mode: 'create', row: null };
}

function openChild(row: CollectionRow): void {
  formState.value = { mode: 'child', row };
}

function openEditCover(row: CollectionRow): void {
  formState.value = { mode: 'cover', row };
}

function openEditDoc(row: CollectionRow): void {
  formState.value = { mode: 'doc', row };
}

function closeForm(): void {
  formState.value = null;
}

function openPreview(row: CollectionRow): void {
  // 清掉上次请求残留的页面级错误，避免预览弹窗刚开就顶着旧红字
  error.value = '';
  previewRow.value = row;
}

function closePreview(): void {
  previewRow.value = null;
}

/** 从预览进库浏览（唯一保留导航的入口，且由用户显式点） */
function goToLibrary(row: CollectionRow): void {
  closePreview();
  openCollection(row);
}

/* ── 浮层共用：Esc + 锁滚动 ──────────────────────────────────────────── */

let scrollLocks = 0;
let scrollBefore = '';

function lockScroll(): void {
  if (scrollLocks === 0) {
    scrollBefore = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  }
  scrollLocks += 1;
}

function unlockScroll(): void {
  scrollLocks = Math.max(0, scrollLocks - 1);
  if (scrollLocks === 0) document.body.style.overflow = scrollBefore;
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape') return;
  if (previewRow.value) closePreview();
  else if (formState.value) closeForm();
}

/**
 * 聚合布尔：只在「有 ↔ 无」弹窗翻转时加/解锁，监听逐个 ref 会把嵌套弹窗重复计锁。
 * `immediate: true` 必须有 —— 挂载时可能已有弹窗打开。
 */
const anyDialogOpen = computed(() => previewRow.value !== null || formState.value !== null);

watch(
  anyDialogOpen,
  open => {
    if (open) {
      lockScroll();
      document.addEventListener('keydown', onKeydown);
    } else {
      unlockScroll();
      document.removeEventListener('keydown', onKeydown);
    }
  },
  { immediate: true }
);

onBeforeUnmount(() => {
  if (scrollLocks > 0) unlockScroll();
  document.removeEventListener('keydown', onKeydown);
});
</script>

<template>
  <div class="cols" data-mauth-view="default">
    <div class="page-head">
      <div>
        <h1>集合管理</h1>
      </div>
      <div class="cols__head-actions">
        <button class="btn btn--ghost" type="button" :disabled="loading" @click="refresh">刷新</button>
        <button v-if="canManage" class="btn btn--primary" type="button" @click="openCreate">+ 新建集合</button>
      </div>
    </div>

    <!-- 失败与空树分开画：请求失败时 `rows` 也是空的，否则会同时出现红字和
         「还没有集合」，把"没读到"说成"你还没建"。 -->
    <div v-if="error" class="panel empty cols__error">
      <strong>{{ error }}</strong>
      <button class="btn btn--ghost" type="button" :disabled="loading" @click="refresh">重试</button>
    </div>

    <!-- 树 -->
    <section class="panel cols__tree">
      <div
        v-if="canManage"
        class="cols__root"
        :class="{ 'cols__root--drop': dropTargetId === null && draggingId != null }"
        @dragover.prevent="hoverDrop(null)"
        @dragleave="hoverDrop(null)"
        @drop.prevent="dropOn(null)"
      >
        拖到这里 = 移到顶层
      </div>

      <p v-if="!error && loading && !rows.length" class="empty">正在读取集合…</p>

      <div v-else-if="!error && !rows.length" class="empty">
        <strong>还没有集合</strong>
      </div>

      <ul v-else class="tree">
        <li
          v-for="row in rows"
          :key="row.id"
          class="tree__row"
          :class="{
            'tree__row--dragging': draggingId === row.id,
            'tree__row--drop': dropTargetId === row.id && draggingId !== row.id
          }"
          :style="{ paddingLeft: `${10 + row.depth * 20}px` }"
          :draggable="canManage"
          @dragstart="canManage && startDrag(row)"
          @dragend="canManage && hoverDrop(null)"
          @dragover.prevent="canManage && hoverDrop(row.id)"
          @dragleave="canManage && hoverDrop(null)"
          @drop.stop.prevent="canManage && dropOn(row.id)"
        >
          <span v-if="canManage" class="tree__grip" aria-hidden="true">⋮⋮</span>
          <template v-if="editingId === row.id">
            <input
              v-model="editingName"
              class="input tree__rename"
              maxlength="100"
              @keydown.enter.prevent="commitRename"
              @keydown.esc="cancelRename"
            />
            <button class="btn btn--primary" type="button" :disabled="busy" @click="commitRename">保存</button>
            <button class="btn btn--ghost" type="button" @click="cancelRename">取消</button>
          </template>

          <template v-else>
            <span class="tree__name">{{ row.name }}</span>
            <span class="badge badge--muted">{{ row.itemCount }} 条</span>

            <span class="tree__actions">
              <button class="btn btn--ghost" type="button" @click="openPreview(row)">查看</button>
              <template v-if="canManage">
                <button class="btn btn--ghost" type="button" @click="openEditCover(row)">封面</button>
                <button class="btn btn--ghost" type="button" @click="openEditDoc(row)">说明</button>
                <button v-if="row.canAddChild" class="btn btn--ghost" type="button" @click="openChild(row)">
                  + 子集
                </button>
                <button class="btn btn--ghost" type="button" @click="startRename(row)">改名</button>
                <button class="btn btn--ghost" type="button" :disabled="busy" @click="reorder(row, -1)">↑</button>
                <button class="btn btn--ghost" type="button" :disabled="busy" @click="reorder(row, 1)">↓</button>
                <button class="btn btn--danger" type="button" :disabled="busy" @click="remove(row)">删除</button>
              </template>
            </span>
          </template>
        </li>
      </ul>

      <p v-if="canManage && rows.length" class="cols__help hint">拖拽行可以改父级或排序；任意层级都能继续挂子集</p>
    </section>

    <!-- 弹窗：新建 / + 子集 / 改封面 / 改说明 -->
    <CollectionFormDialog v-if="formState" :ctx="ctx" :mode="formState.mode" :row="formState.row" @close="closeForm" />

    <!-- 弹窗：只读预览（封面 + 说明 + 条目列表） -->
    <CollectionPreviewDialog
      v-if="previewRow"
      :key="previewRow.id"
      :ctx="ctx"
      :row="previewRow"
      @close="closePreview"
      @go-library="goToLibrary"
    />
  </div>
</template>

<style scoped src="./styles/page.css"></style>

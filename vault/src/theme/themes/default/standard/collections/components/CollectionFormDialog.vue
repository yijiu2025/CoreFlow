<script setup lang="ts">
/**
 * 集合管理 · 集合表单弹窗（新建 / + 子集 / 改封面 / 改说明 四合一）
 *
 * 封面统一复用公用 `shared/CoverDialog.vue`：改封面模式直接就是封面弹窗；
 * 新建 / 子集模式在表单里点「设置封面」弹出同一个弹窗，保存回写草稿 `cover`。
 *
 * @author yijiu2025
 * @since 2026-12-17
 */
import { computed, ref } from 'vue';
import { onMaskClick, onMaskPointerDown } from '@/utils/mask-click';
import type { CollectionDraft, CollectionRow, CollectionsViewContext } from '@/theme/views/collections';
import CoverDialog from '../../shared/CoverDialog.vue';
import type { CoverDialogTarget } from '../../shared/cover-dialog';

/* ── 1. Props & Emits ────────────────────────────────────────────────── */

const props = defineProps<{
  ctx: CollectionsViewContext;
  /** 弹窗模式：新建顶层 / 新建子集 / 改封面 / 改说明 */
  mode: 'create' | 'child' | 'cover' | 'doc';
  /** 改封面 / 改说明时的目标行（新建时为空） */
  row?: CollectionRow | null;
}>();

const emit = defineEmits<{
  /** 关闭弹窗（取消 / × / 遮罩 / 成功提交后由父级卸载） */
  (e: 'close'): void;
}>();

/* ── 2. 目录下拉选项 ─────────────────────────────────────────────────── */

/** 全部集合（宿主已扁平化） */
const rows = computed(() => props.ctx.rows.value);

const parentOptions = computed(() => [
  { value: '', label: '顶层（不挂在任何集合下）' },
  ...rows.value.map(row => ({ value: String(row.id), label: `${'— '.repeat(row.depth)}${row.name}` }))
]);

/* ── 3. 表单草稿 ─────────────────────────────────────────────────────── */

/** 初始草稿：按模式决定是否回填封面 / 说明 */
function initialDraft(): CollectionDraft {
  const row = props.row;
  if (props.mode === 'doc' && row) {
    return {
      name: row.name,
      parentId: row.id,
      cover: row.cover,
      coverPosition: row.coverPosition || '',
      docMd: row.docMd
    };
  }
  if (props.mode === 'child' && row) {
    return { name: '', parentId: row.id, cover: '', coverPosition: '', docMd: '' };
  }
  return { name: '', parentId: null, cover: '', coverPosition: '', docMd: '' };
}

const draft = ref<CollectionDraft>(initialDraft());
/** 表单内封面弹窗是否打开（新建 / 子集模式） */
const coverOpen = ref(false);

/** 下拉框 v-model：空串 ↔ null（顶层），其余字符串 ↔ 数字 id */
const parentSelectModel = computed<string>({
  get: () => (draft.value.parentId == null ? '' : String(draft.value.parentId)),
  set: value => {
    draft.value = { ...draft.value, parentId: value ? Number(value) : null };
  }
});

/** 弹窗标题 */
const title = computed(() => {
  if (props.mode === 'doc') return '编辑集合说明';
  if (props.mode === 'cover') return `设置封面 · ${props.row?.name ?? ''}`;
  return props.mode === 'child' ? '新建子集' : '新建集合';
});

/** 提交按钮文案 */
const submitLabel = computed(() => {
  if (props.ctx.busy.value) return '保存中…';
  if (props.mode === 'doc') return '保存说明';
  return '创建';
});

/** 封面值 → 弹窗目标（HTML 落代码页、URL 落 URL 页） */
function targetOf(rawValue: string, position = ''): CoverDialogTarget[] {
  const raw = String(rawValue || '').trim();
  const isHtml = raw.startsWith('<');
  return [{ key: 'cover', label: '封面', html: isHtml ? raw : '', url: isHtml ? '' : raw, position }];
}

/** 改封面模式：弹窗直接编辑该行封面（含显示位置） */
const rowTargets = computed<CoverDialogTarget[]>(() =>
  targetOf(props.row?.cover ?? '', props.row?.coverPosition ?? '')
);
/** 新建 / 子集模式：弹窗编辑草稿封面（含显示位置） */
const draftTargets = computed<CoverDialogTarget[]>(() => targetOf(draft.value.cover, draft.value.coverPosition));

/** 封面现值摘要 */
function summaryOf(rawValue: string): string {
  const raw = String(rawValue || '').trim();
  if (!raw) return '未设置（使用默认流光占位）';
  return raw.startsWith('<') ? '自包含 HTML' : '图片 URL';
}

/* ── 4. 提交 ─────────────────────────────────────────────────────────── */

const formError = ref('');

/** 关闭：清掉残留错误并通知父级卸载 */
function close(): void {
  if (props.ctx.busy.value) return;
  formError.value = '';
  emit('close');
}

/**
 * 改封面模式：保存 / 清除封面（图片型封面一并保存显示位置）
 *
 * @param payload 弹窗回传的封面值（图片型封面带 `position`）
 * @returns 无
 */
async function saveRowCover(payload: { key: string; value: string; position?: string }): Promise<void> {
  if (!props.row) return;
  formError.value = '';
  const value = String(payload.value || '').trim();
  const patch: { cover: string; coverPosition?: string } = { cover: value };
  // 清除封面时位置一并归零；HTML 等自包含封面不传 position → 保留原位置
  if (!value) patch.coverPosition = '';
  else if (payload.position !== undefined) patch.coverPosition = payload.position;
  const ok = await props.ctx.updateCollection(props.row.id, patch);
  if (ok) emit('close');
}

/** 草稿封面弹窗保存：回写 cover，图片型封面一并回写显示位置 */
function onDraftSave(payload: { key: string; value: string; position?: string }): void {
  draft.value = {
    ...draft.value,
    cover: payload.value,
    coverPosition: payload.position !== undefined ? payload.position : draft.value.coverPosition
  };
  coverOpen.value = false;
}

/** 草稿封面弹窗清除：清空 cover 并把显示位置归零 */
function onDraftClear(): void {
  draft.value = { ...draft.value, cover: '', coverPosition: '' };
  coverOpen.value = false;
}

/** 提交新建 / 改说明 */
async function submit(): Promise<void> {
  formError.value = '';
  const name = draft.value.name.trim();
  if (!name) {
    formError.value = '集合名不能为空';
    return;
  }
  const ctx = props.ctx;
  if (props.mode === 'doc' && props.row) {
    const ok = await ctx.updateCollection(props.row.id, { docMd: draft.value.docMd });
    if (ok) emit('close');
    return;
  }
  const ok = await ctx.createCollection({
    name,
    parentId: draft.value.parentId,
    cover: draft.value.cover.trim(),
    coverPosition: draft.value.coverPosition,
    docMd: draft.value.docMd
  });
  if (ok) emit('close');
}
</script>

<template>
  <!-- 改封面模式：直接复用公用封面设置弹窗 -->
  <CoverDialog
    v-if="mode === 'cover'"
    :title="title"
    :targets="rowTargets"
    :busy="ctx.busy.value"
    :error="ctx.error.value"
    @close="close"
    @save="saveRowCover"
    @clear="saveRowCover({ key: $event, value: '' })"
  />

  <Teleport v-else to="body">
    <div class="c-mask" @pointerdown="onMaskPointerDown" @click="onMaskClick($event, close)">
      <div class="c-modal" role="dialog" aria-modal="true" :aria-label="title">
        <div class="c-modal__head">
          <strong>{{ title }}</strong>
          <button class="c-modal__close" type="button" aria-label="关闭" title="关闭" @click="close">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              aria-hidden="true"
            >
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>

        <div class="c-modal__body">
          <div v-if="mode === 'create' || mode === 'child'" class="c-field">
            <label class="c-label" for="cols-name">集合名</label>
            <input id="cols-name" v-model="draft.name" class="input" maxlength="100" placeholder="如：动效素材" />
          </div>

          <div v-if="mode === 'create' || mode === 'child'" class="c-field">
            <label class="c-label" for="cols-parent">存放目录</label>
            <div class="c-select-wrap">
              <select id="cols-parent" v-model="parentSelectModel" class="input c-select">
                <option v-for="opt in parentOptions" :key="opt.value" :value="opt.value">
                  {{ opt.label }}
                </option>
              </select>
              <svg
                class="c-select__arrow"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="M6 9l6 6 6-6" />
              </svg>
            </div>
          </div>

          <!-- 封面：复用公用封面设置弹窗 -->
          <div v-if="mode !== 'doc'" class="c-field">
            <span class="c-label">封面</span>
            <div class="c-coversum">
              <span class="c-coversum__state">{{ summaryOf(draft.cover) }}</span>
              <button class="btn btn--ghost" type="button" @click="coverOpen = true">设置封面</button>
            </div>
          </div>

          <!-- 集合说明 -->
          <div class="c-field c-docedit">
            <label class="c-label" for="cols-doc">集合说明</label>
            <textarea
              id="cols-doc"
              v-model="draft.docMd"
              class="input c-docedit__area"
              :rows="mode === 'doc' ? 8 : 6"
              placeholder="写一段这个集合的说明、用法或备注…"
            ></textarea>
            <p class="c-hint">按原样保存和显示，不需要 Markdown 语法；上限 400KB。</p>
          </div>

          <p v-if="formError || ctx.error.value" class="c-error">{{ formError || ctx.error.value }}</p>
        </div>

        <div class="c-modal__foot">
          <button class="btn btn--ghost" type="button" @click="close">取消</button>
          <button
            class="btn btn--primary"
            type="button"
            :disabled="ctx.busy.value || !draft.name.trim()"
            @click="submit"
          >
            {{ submitLabel }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>

  <CoverDialog
    v-if="mode !== 'cover' && coverOpen"
    title="设置封面"
    :targets="draftTargets"
    @close="coverOpen = false"
    @save="onDraftSave"
    @clear="onDraftClear"
  />
</template>

<style scoped src="../styles/dialog.css"></style>
<style scoped>
.c-coversum {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 10px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-sm);
  background: var(--mauth-surface-2);
}

.c-coversum__state {
  color: var(--mauth-text-mid);
  font-size: var(--fs-sm);
}
</style>

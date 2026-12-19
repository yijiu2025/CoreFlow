<script setup lang="ts">
/**
 * 集合管理 · 集合表单弹窗（新建 / + 子集 / 改封面 / 改说明）
 *
 * 新建 / + 子集直接复用公用 `shared/CollectionCreateDialog.vue`（与新建页存放路径
 * 的「+ 新增」同一份模态框）；本组件保留改封面 / 改说明两个模式。
 * 改封面模式直接就是公用封面弹窗；改说明只编辑 docMd。
 *
 * @author yijiu2025
 * @since 2026-12-17
 */
import { computed, ref } from 'vue';
import { onMaskClick, onMaskPointerDown } from '@/utils/mask-click';
import type { CollectionDraft, CollectionRow, CollectionsViewContext } from '@/theme/views/collections';
import { coverPayloadToFile, type CoverSavePayload } from '@/utils/cover-editor';
import CoverDialog from '../../shared/CoverDialog.vue';
import CollectionCreateDialog from '../../shared/CollectionCreateDialog.vue';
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

/** 改说明模式的草稿（目标行回填 docMd） */
const docDraft = ref(props.mode === 'doc' && props.row ? (props.row.docMd ?? '') : '');

/** 弹窗标题 */
const title = computed(() => {
  if (props.mode === 'doc') return '编辑集合说明';
  if (props.mode === 'cover') return `设置封面 · ${props.row?.name ?? ''}`;
  return props.mode === 'child' ? '新建子集' : '新建集合';
});

/** 新建 / 子集模式的初始挂载父级（子集 = 该行，顶层新建 = null） */
const initialParentId = computed<number | null>(() => (props.mode === 'child' && props.row ? props.row.id : null));

/** 封面值 → 弹窗目标（HTML 落代码页、URL 落 URL 页） */
function targetOf(rawValue: string, position = ''): CoverDialogTarget[] {
  const raw = String(rawValue || '').trim();
  const isHtml = raw.startsWith('<');
  return [{ key: 'cover', label: '封面', html: isHtml ? raw : '', url: isHtml ? '' : raw, position }];
}

/** 弹窗回传值 → 待上传 File（image 压缩成 webp/jpeg，url/html 转对应文本文件；空值 null） */
function toUploadFile(payload: CoverSavePayload): Promise<File | null> {
  return coverPayloadToFile(payload.type, payload.value);
}

/** 改封面模式：弹窗直接编辑该行封面（含显示位置） */
const rowTargets = computed<CoverDialogTarget[]>(() =>
  targetOf(props.row?.cover ?? '', props.row?.coverPosition ?? '')
);

/* ── 4. 提交 ─────────────────────────────────────────────────────────── */

const formError = ref('');

/** 关闭：清掉残留错误并通知父级卸载 */
function close(): void {
  if (props.ctx.busy.value) return;
  formError.value = '';
  emit('close');
}

/**
 * 改封面模式：保存 / 清除封面（显式类型随封面落 `cover_type`；图片型封面一并保存显示位置）
 *
 * 三条链路：
 *   · image → 走 multipart 上传（`ctx.uploadCollectionCover`），后端落真图片文件并清理旧文件；
 *   · url / html → 走 PATCH cover 文本链路；
 *   · 清空 → PATCH cover:''（后端顺手清理旧上传文件）。
 *
 * @param payload 弹窗回传的封面类型与值（图片型封面带 `position`）
 * @returns 无
 */
async function saveRowCover(payload: CoverSavePayload): Promise<void> {
  if (!props.row) return;
  formError.value = '';
  if (payload.type === 'image') {
    const file = await toUploadFile(payload);
    if (!file) {
      formError.value = '图片读取失败，换一张试试';
      return;
    }
    const ok = await props.ctx.uploadCollectionCover(
      props.row.id,
      file,
      payload.position !== undefined ? payload.position : ''
    );
    if (ok) emit('close');
    return;
  }
  const value = String(payload.value ?? '').trim();
  const patch: { cover: string; coverType?: string; coverPosition?: string } = {
    cover: value,
    coverType: value ? payload.type : ''
  };
  // 清除封面时位置一并归零；HTML 等自包含封面不传 position → 保留原位置
  if (!value) patch.coverPosition = '';
  else if (payload.position !== undefined) patch.coverPosition = payload.position;
  const ok = await props.ctx.updateCollection(props.row.id, patch);
  if (ok) emit('close');
}

/**
 * 公用新建模态框提交：走 ctx.createCollection，暂存图片建好集合后补传
 *
 * @param draft 公用模态框回传的完整草稿
 * @param coverFile 草稿里暂存的上传图片（null = 没有）
 * @returns 无
 */
async function onCreateSubmit(draft: CollectionDraft, coverFile: File | null): Promise<void> {
  const ctx = props.ctx;
  const ok = await ctx.createCollection(draft);
  if (!ok) return;
  // 草稿里暂存了上传图片：集合已建好，补传文件（失败不关弹窗，错误区给重试提示）
  if (coverFile && ctx.lastCreatedCollectionId.value != null) {
    const uploaded = await ctx.uploadCollectionCover(ctx.lastCreatedCollectionId.value, coverFile, draft.coverPosition);
    if (!uploaded) return;
  }
  emit('close');
}

/** 提交改说明 */
async function submitDoc(): Promise<void> {
  if (!props.row) return;
  formError.value = '';
  const ok = await props.ctx.updateCollection(props.row.id, { docMd: docDraft.value });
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
    @clear="saveRowCover({ key: $event, type: 'html', value: '' })"
  />

  <!-- 新建 / + 子集：复用公用新建目录模态框 -->
  <CollectionCreateDialog
    v-else-if="mode === 'create' || mode === 'child'"
    :title="title"
    :parent-options="parentOptions"
    :initial-parent-id="initialParentId"
    :busy="ctx.busy.value"
    :error="ctx.error.value"
    @close="close"
    @submit="onCreateSubmit"
  />

  <!-- 改说明 -->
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
          <!-- 集合说明 -->
          <div class="c-field c-docedit">
            <label class="c-label" for="cols-doc">集合说明</label>
            <textarea
              id="cols-doc"
              v-model="docDraft"
              class="input c-docedit__area"
              rows="8"
              placeholder="写一段这个集合的说明、用法或备注…"
            ></textarea>
            <p class="c-hint">按原样保存和显示，不需要 Markdown 语法；上限 400KB。</p>
          </div>

          <p v-if="formError || ctx.error.value" class="c-error">{{ formError || ctx.error.value }}</p>
        </div>

        <div class="c-modal__foot">
          <button class="btn btn--ghost" type="button" @click="close">取消</button>
          <button class="btn btn--primary" type="button" :disabled="ctx.busy.value" @click="submitDoc">
            {{ ctx.busy.value ? '保存中…' : '保存说明' }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped src="../styles/dialog.css"></style>

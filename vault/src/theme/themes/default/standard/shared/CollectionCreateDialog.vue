<script setup lang="ts">
/**
 * 公用 · 新建目录（集合）模态框
 *
 * 新建页存放路径的「+ 新增」与集合管理页的新建 / + 子集共用同一份：
 * 名称 + 存放目录下拉 + 封面（复用 shared/CoverDialog.vue）+ 说明。
 * 组件内只管草稿与封面编辑，提交动作交给宿主：emit submit(draft, coverFile)，
 * 成功后由宿主卸载本组件（v-if）；busy / error 由宿主透传，错误显示在弹窗内。
 *
 * @author yijiu2025
 * @since 2026-12-19
 */
import { computed, ref } from 'vue';
import { onMaskClick, onMaskPointerDown } from '@/utils/mask-click';
import type { CollectionDraft } from '@/theme/views/collections';
import { coverPayloadToFile, type CoverSavePayload } from '@/utils/cover-editor';
import CoverDialog from './CoverDialog.vue';
import type { CoverDialogTarget } from './cover-dialog';

const props = withDefaults(
  defineProps<{
    /** 弹窗标题（新建页 = 新建目录；集合管理 = 新建集合 / 新建子集） */
    title?: string;
    /** 存放目录下拉选项（宿主按自己的树算缩进） */
    parentOptions: Array<{ value: string; label: string }>;
    /** 初始挂载的父目录（新建页 = 当前路径层；顶层传 null） */
    initialParentId?: number | null;
    /** 宿主提交中（禁用提交按钮与关闭） */
    busy?: boolean;
    /** 宿主错误话术（显示在弹窗内） */
    error?: string;
  }>(),
  { title: '新建目录', initialParentId: null, busy: false, error: '' }
);

const emit = defineEmits<{
  /** 关闭弹窗（取消 / × / 遮罩） */
  (e: 'close'): void;
  /** 提交完整草稿；coverFile 为暂存的上传图片（宿主建好目录后补传） */
  (e: 'submit', draft: CollectionDraft, coverFile: File | null): void;
}>();

/* ── 草稿 ─────────────────────────────────────────────────────────────── */

const name = ref('');
const parentId = ref<number | null>(props.initialParentId ?? null);
const cover = ref('');
const coverType = ref('');
const coverPosition = ref('');
const docMd = ref('');
/** 暂存的上传图片（type=image；宿主建好目录后 multipart 补传） */
const coverFile = ref<File | null>(null);
const coverOpen = ref(false);
const localError = ref('');

/** 下拉框 v-model：空串 ↔ null（顶层），其余字符串 ↔ 数字 id */
const parentSelectModel = computed<string>({
  get: () => (parentId.value == null ? '' : String(parentId.value)),
  set: value => {
    parentId.value = value ? Number(value) : null;
  }
});

/** 封面现值摘要 */
const coverSummary = computed(() => {
  if (coverFile.value) return '上传图片（提交时上传）';
  const raw = cover.value.trim();
  if (!raw) return '未设置（使用默认流光占位）';
  return raw.startsWith('<') ? '自包含 HTML' : '图片 URL';
});

/** 封面值 → 弹窗目标（HTML 落代码页、URL 落 URL 页） */
const draftTargets = computed<CoverDialogTarget[]>(() => {
  const raw = cover.value.trim();
  const isHtml = raw.startsWith('<');
  return [
    { key: 'cover', label: '封面', html: isHtml ? raw : '', url: isHtml ? '' : raw, position: coverPosition.value }
  ];
});

/** 关闭：提交中禁关 */
function close(): void {
  if (props.busy) return;
  localError.value = '';
  emit('close');
}

/** 封面弹窗保存：image 压缩暂存 File，url/html 回写文本 */
async function onCoverSave(payload: CoverSavePayload): Promise<void> {
  if (payload.type === 'image') {
    const file = await coverPayloadToFile('image', payload.value);
    if (!file) {
      localError.value = '图片读取失败，换一张试试';
      return;
    }
    coverFile.value = file;
    cover.value = '';
    coverType.value = 'image';
    if (payload.position !== undefined) coverPosition.value = payload.position;
  } else {
    const value = String(payload.value ?? '').trim();
    cover.value = value;
    coverType.value = value ? payload.type : '';
    coverFile.value = null;
    if (payload.position !== undefined) coverPosition.value = payload.position;
  }
  coverOpen.value = false;
}

/** 封面弹窗清除：清空封面草稿并归零显示位置 */
function onCoverClear(): void {
  cover.value = '';
  coverType.value = '';
  coverPosition.value = '';
  coverFile.value = null;
  coverOpen.value = false;
}

/** 提交：校验名称后把完整草稿交给宿主（成功与否由宿主决定是否卸载） */
function submit(): void {
  localError.value = '';
  const trimmed = name.value.trim();
  if (!trimmed) {
    localError.value = '名称不能为空';
    return;
  }
  emit(
    'submit',
    {
      name: trimmed,
      parentId: parentId.value,
      cover: cover.value.trim(),
      coverType: coverType.value,
      coverPosition: coverPosition.value,
      docMd: docMd.value
    },
    coverFile.value
  );
}
</script>

<template>
  <Teleport to="body">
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
          <div class="c-field">
            <label class="c-label" for="ccd-name">名称</label>
            <input id="ccd-name" v-model="name" class="input" maxlength="100" placeholder="如：动效素材 / 卡片滑动" />
          </div>

          <div class="c-field">
            <label class="c-label" for="ccd-parent">存放目录</label>
            <div class="c-select-wrap">
              <select id="ccd-parent" v-model="parentSelectModel" class="input c-select">
                <option v-for="opt in parentOptions" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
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
          <div class="c-field">
            <span class="c-label">封面</span>
            <div class="c-coversum">
              <span class="c-coversum__state">{{ coverSummary }}</span>
              <button class="btn btn--ghost" type="button" @click="coverOpen = true">设置封面</button>
            </div>
          </div>

          <div class="c-field c-docedit">
            <label class="c-label" for="ccd-doc">说明</label>
            <textarea
              id="ccd-doc"
              v-model="docMd"
              class="input c-docedit__area"
              rows="6"
              placeholder="写一段这个目录的说明、用法或备注…"
            ></textarea>
            <p class="c-hint">按原样保存和显示，不需要 Markdown 语法；上限 400KB。</p>
          </div>

          <p v-if="localError || error" class="c-error">{{ localError || error }}</p>
        </div>

        <div class="c-modal__foot">
          <button class="btn btn--ghost" type="button" @click="close">取消</button>
          <button class="btn btn--primary" type="button" :disabled="busy" @click="submit">
            {{ busy ? '创建中…' : '创建' }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>

  <CoverDialog
    v-if="coverOpen"
    title="设置封面"
    :targets="draftTargets"
    @close="coverOpen = false"
    @save="onCoverSave"
    @clear="onCoverClear"
  />
</template>

<style scoped src="../collections/styles/dialog.css"></style>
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

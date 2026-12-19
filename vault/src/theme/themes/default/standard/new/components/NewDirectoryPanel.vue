<script setup lang="ts">
/**
 * 新建入库 · 新建目录面板（目录名 / 封面 / 说明 / 提交）
 *
 * 只在 `mode === 'directory'` 时挂载；封面复用公用 `shared/CoverDialog.vue`
 * （预设 / 上传 / URL / 代码四页，支持 HTML 与 URL 与上传图片），保存回写 `ctx.dirCover`
 * （image 类型暂存 `ctx.dirCoverFile`，建好目录后由容器 multipart 上传），
 * 创建动作走 `ctx.createDirectory()`。
 *
 * @author yijiu2025
 * @since 2026-12-17
 */
import { computed, ref } from 'vue';
import type { CreateViewContext } from '@/theme/views/new';
import { coverPayloadToFile, type CoverSavePayload } from '@/utils/cover-editor';
import CoverDialog from '../../shared/CoverDialog.vue';
import type { CoverDialogTarget } from '../../shared/cover-dialog';

const props = defineProps<{ ctx: CreateViewContext }>();

const emit = defineEmits<{
  /** 切回内容模式 */
  (e: 'back-content'): void;
}>();

const open = ref(false);

/** 目录封面值 → 弹窗目标（HTML 落代码页、URL 落 URL 页） */
const targets = computed<CoverDialogTarget[]>(() => {
  const raw = String(props.ctx.dirCover.value || '').trim();
  const isHtml = raw.startsWith('<');
  return [
    {
      key: 'cover',
      label: '目录封面',
      html: isHtml ? raw : '',
      url: isHtml ? '' : raw,
      position: props.ctx.dirCoverPosition.value || ''
    }
  ];
});

/** 封面现值摘要 */
const coverSummary = computed(() => {
  if (props.ctx.dirCoverFile.value) return '上传图片（建目录时上传）';
  const raw = String(props.ctx.dirCover.value || '').trim();
  if (!raw) return '未设置（使用默认流光占位）';
  return raw.startsWith('<') ? '自包含 HTML' : '图片 URL';
});

/** 弹窗保存：按显式类型回写目录封面（image 压缩后暂存 File，建好目录再上传） */
async function onSave(payload: CoverSavePayload): Promise<void> {
  if (payload.type === 'image') {
    const file = await coverPayloadToFile('image', payload.value);
    if (!file) return;
    props.ctx.dirCoverFile.value = file;
    props.ctx.dirCover.value = '';
    if (payload.position !== undefined) props.ctx.dirCoverPosition.value = payload.position;
    open.value = false;
    return;
  }
  props.ctx.dirCover.value = String(payload.value ?? '').trim();
  props.ctx.dirCoverFile.value = null;
  if (payload.position !== undefined) props.ctx.dirCoverPosition.value = payload.position;
  open.value = false;
}

/** 弹窗清除：清空目录封面并归零显示位置 */
function onClear(): void {
  props.ctx.dirCover.value = '';
  props.ctx.dirCoverFile.value = null;
  props.ctx.dirCoverPosition.value = '';
  open.value = false;
}
</script>

<template>
  <section class="panel make__dir">
    <div class="make__dir-grid">
      <div class="field">
        <label for="vault-dir-name">目录名</label>
        <input
          id="vault-dir-name"
          v-model="ctx.dirName.value"
          class="input"
          maxlength="80"
          placeholder="如：卡片滑动 / 前端布局"
        />
      </div>
      <div class="field">
        <span class="label">目录封面</span>
        <div class="make__cover-row">
          <span class="make__cover-state">{{ coverSummary }}</span>
          <button class="btn btn--ghost" type="button" @click="open = true">
            {{ ctx.dirCover.value ? '更换封面' : '设置封面' }}
          </button>
        </div>
        <p class="hint">和库页设置封面同一个弹窗：预设 / 上传 / 图片 URL / 代码；留空则用代码生成的流光占位。</p>
      </div>
    </div>
    <div class="field">
      <label for="vault-dir-desc">目录说明</label>
      <textarea
        id="vault-dir-desc"
        v-model="ctx.dirDescription.value"
        class="textarea"
        placeholder="这一层放什么，给其他 AI 和浏览者一句话说明"
      ></textarea>
    </div>
    <p v-if="ctx.dirError.value" class="error-line">{{ ctx.dirError.value }}</p>
    <p v-if="ctx.dirDone.value != null" class="notice-line">
      目录已建好（id {{ ctx.dirDone.value }}），可继续建下一层或切回「新建内容」。
    </p>
    <div class="make__dir-foot">
      <button
        class="btn btn--primary"
        type="button"
        :disabled="ctx.dirBusy.value || !ctx.dirName.value.trim()"
        @click="ctx.createDirectory()"
      >
        {{ ctx.dirBusy.value ? '处理中…' : '新建目录' }}
      </button>
      <button class="btn btn--ghost" type="button" @click="emit('back-content')">切回新建内容</button>
    </div>

    <CoverDialog
      v-if="open"
      title="设置目录封面"
      :targets="targets"
      @close="open = false"
      @save="onSave"
      @clear="onClear"
    />
  </section>
</template>

<style scoped src="../styles/directory.css"></style>
<style scoped>
.make__cover-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  box-sizing: border-box;
  min-height: var(--control-h);
  padding: 0 6px 0 10px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-sm);
  background: var(--mauth-surface-2);
}

.make__cover-state {
  color: var(--mauth-text-mid);
  font-size: 12.5px;
}
</style>

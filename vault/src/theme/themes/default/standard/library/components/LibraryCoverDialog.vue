<script setup lang="ts">
/**
 * 库浏览 · 设置封面弹窗（委托公用 `shared/CoverDialog.vue`）
 *
 * 早先这里自持整套封面编辑界面；现已收敛到 `shared/CoverDialog.vue`，本组件只做
 * 库页适配：把 `CoverEditorTarget` 转成弹窗目标、保存走 `ctx.updateCollection(id,{cover})`。
 *
 * @author yijiu2025
 * @since 2026-12-17
 */
import { computed } from 'vue';
import type { LibraryViewContext } from '@/theme/views/library';
import type { CoverEditorTarget } from '../useLibraryOverlays';
import type { CoverDialogTarget } from '../../shared/cover-dialog';
import CoverDialog from '../../shared/CoverDialog.vue';

const props = defineProps<{
  /** 目标集合快照 */
  target: CoverEditorTarget;
  /** 库浏览版式上下文（保存动作 + error 文案） */
  ctx: LibraryViewContext;
}>();

const emit = defineEmits<{
  /** 取消 / 关闭 */
  (e: 'close'): void;
  /** 保存成功 */
  (e: 'saved'): void;
}>();

/** 弹窗目标（内部分流回填：HTML 落代码页、URL 落 URL 页） */
const dialogTarget = computed<CoverDialogTarget[]>(() => {
  const raw = String(props.target.cover || '').trim();
  const isHtml = raw.startsWith('<');
  return [
    {
      key: 'cover',
      label: '封面',
      html: isHtml ? raw : '',
      url: isHtml ? '' : raw,
      position: props.target.coverPosition || ''
    }
  ];
});

/**
 * 保存封面：只提交 `cover`（图片型封面一并提交 `coverPosition`），不碰名字 / 说明
 *
 * @param payload 弹窗回传的目标与值（图片型封面带 `position`）
 * @returns 无
 */
async function onSave(payload: { key: string; value: string; position?: string }): Promise<void> {
  const value = String(payload.value || '').trim();
  // 清除封面时位置一并归零；HTML 等自包含封面不动原位置（它们没有 object-position 语义）
  const patch: { cover: string; coverPosition?: string } = { cover: value };
  if (!value) patch.coverPosition = '';
  else if (payload.position !== undefined) patch.coverPosition = payload.position;
  const ok = await props.ctx.updateCollection(props.target.id, patch);
  if (ok) emit('saved');
}
</script>

<template>
  <CoverDialog
    :title="`设置封面 · ${target.name}`"
    :targets="dialogTarget"
    :error="ctx.error.value"
    @close="emit('close')"
    @save="onSave"
    @clear="onSave({ key: $event, value: '' })"
  />
</template>

<script setup lang="ts">
/**
 * 库浏览 · 更换封面弹窗（条目）
 *
 * 卡片右键「更换封面…」不再直接弹文件选择框，而是打开公用 `shared/CoverDialog.vue`：
 * 预设 / 上传 / 图片 URL / 代码四个 tab + 预览 + 保存 / 清除。
 * 本组件只做库页适配：目标快照（含当前封面 HTML/URL）转成弹窗目标，保存转 File 交给
 * `ctx.replaceCover`，清除走 `ctx.clearItemCover`。
 *
 * @author yijiu2025
 * @since 2026-12-18
 */
import { computed, ref } from 'vue';
import type { LibraryViewContext } from '@/theme/views/library';
import type { ItemCoverEditingTarget } from '../types';
import type { CoverDialogTarget } from '../../shared/cover-dialog';
import { coverPayloadToFile, type CoverSavePayload } from '@/utils/cover-editor';
import CoverDialog from '../../shared/CoverDialog.vue';

const props = defineProps<{
  /** 弹窗目标快照（打开瞬间读回的当前封面） */
  target: ItemCoverEditingTarget;
  /** 库浏览版式上下文（换封面状态 + 动作 + error 文案） */
  ctx: LibraryViewContext;
}>();

const emit = defineEmits<{
  /** 取消 / 关闭 */
  (e: 'close'): void;
  /** 保存或清除成功 */
  (e: 'saved'): void;
}>();

const busy = computed(() => Boolean(props.ctx.replacingCover.value));
const localError = ref('');

/** 弹窗目标：封面（自包含 HTML 落代码页、图片 URL 落 URL 页） */
const targets = computed<CoverDialogTarget[]>(() => [
  {
    key: 'cover',
    label: '封面',
    html: String(props.target.html || ''),
    url: String(props.target.url || ''),
    position: props.target.position || ''
  }
]);

/**
 * 保存：弹窗值按显式类型转 File → 容器替换封面（类型一路透传到后端 `cover_type`）
 *
 * @param payload 弹窗回传的目标、类型与值（图片型封面带 `position`）
 * @returns 无
 */
async function onSave(payload: CoverSavePayload): Promise<void> {
  const file = await coverPayloadToFile(payload.type, payload.value);
  if (!file) return;
  localError.value = '';
  await props.ctx.replaceCover(props.target.publicId, file, payload.position, payload.type);
  if (!props.ctx.error.value) emit('saved');
  else localError.value = props.ctx.error.value;
}

/**
 * 清除：删光该条目 cover role 的全部文件，卡片回到默认占位
 *
 * @returns 无
 */
async function onClear(): Promise<void> {
  localError.value = '';
  try {
    await props.ctx.clearItemCover(props.target.publicId);
    emit('saved');
  } catch (err) {
    localError.value = err instanceof Error ? err.message : '清除封面失败';
  }
}
</script>

<template>
  <CoverDialog
    :title="`更换封面 · ${target.title}`"
    :targets="targets"
    :busy="busy"
    :error="localError || ctx.error.value"
    @close="emit('close')"
    @save="onSave"
    @clear="onClear"
  />
</template>

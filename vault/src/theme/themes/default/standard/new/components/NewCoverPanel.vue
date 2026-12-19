<script setup lang="ts">
/**
 * 新建入库 · ③ 封面（库页入口卡片封面，role = cover）
 *
 * 复用公用 `shared/CoverDialog.vue`（预设 / 上传 / 图片 URL / 代码四页，
 * 支持自包含 HTML 与图片 URL），保存回写 `ctx.itemCover`，提交建好条目后由
 * 容器按 role `cover` 上传；新建阶段不直接请求服务端。
 *
 * 面板直接渲染当前封面预览（按库页卡片 1:1）：HTML 走 sandbox iframe，
 * 图片 URL 走 `<img>`，点预览或按钮都能打开弹窗更换。
 *
 * @author yijiu2025
 * @since 2026-12-18
 */
import { computed, ref } from 'vue';
import type { CreateViewContext } from '@/theme/views/new';
import { coverImageStyle, type CoverSavePayload } from '@/utils/cover-editor';
import CoverDialog from '../../shared/CoverDialog.vue';
import type { CoverDialogTarget } from '../../shared/cover-dialog';

const props = defineProps<{ ctx: CreateViewContext }>();

const open = ref(false);

/** 当前封面原始值 */
const rawCover = computed(() => String(props.ctx.itemCover.value || '').trim());
/** 封面值是否自包含 HTML */
const coverIsHtml = computed(() => rawCover.value.startsWith('<'));

/** 封面值 → 弹窗目标（HTML 落代码页、URL 落 URL 页） */
const targets = computed<CoverDialogTarget[]>(() => {
  const raw = rawCover.value;
  const isHtml = coverIsHtml.value;
  return [
    {
      key: 'cover',
      label: '封面',
      html: isHtml ? raw : '',
      url: isHtml ? '' : raw,
      position: props.ctx.itemCoverPosition.value || ''
    }
  ];
});

/** 封面现值摘要 */
const coverSummary = computed(() => {
  const raw = rawCover.value;
  if (!raw) return '未设置（使用默认占位）';
  return coverIsHtml.value ? '自包含 HTML' : '图片 URL';
});

/**
 * 弹窗保存：按显式类型回写封面暂存值与显示位置（类型随提交一路传到后端 `cover_type`）
 *
 * `image` 类型不能转字符串暂存（会退回 dataUrl 绕路），把原始 File 挂到暂存上下文，
 * 提交时直接二进制上传。
 */
function onSave(payload: CoverSavePayload): void {
  if (payload.type === 'image' && payload.value instanceof File) {
    props.ctx.itemCoverFile.value = payload.value;
    props.ctx.itemCover.value = '';
  } else {
    props.ctx.itemCoverFile.value = null;
    props.ctx.itemCover.value = payload.type === 'url' || payload.type === 'html' ? String(payload.value) : '';
  }
  if (payload.position !== undefined) props.ctx.itemCoverPosition.value = payload.position;
  open.value = false;
}

/** 弹窗清除：清空封面暂存值并把显示位置归零 */
function onClear(): void {
  props.ctx.itemCover.value = '';
  props.ctx.itemCoverFile.value = null;
  props.ctx.itemCoverPosition.value = '';
  open.value = false;
}
</script>

<template>
  <section class="panel make__section">
    <div class="make__section-head">
      <strong>封面</strong>
      <span class="hint">库页入口卡片上显示的封面，和库页设置封面同一个弹窗</span>
    </div>

    <div class="make__cover">
      <button
        class="make__cover-preview"
        type="button"
        :disabled="ctx.busy.value"
        :aria-label="rawCover ? '点击更换封面' : '点击设置封面'"
        :title="rawCover ? '点击更换封面' : '点击设置封面'"
        @click="open = true"
      >
        <iframe
          v-if="coverIsHtml"
          class="make__cover-fill"
          :srcdoc="rawCover"
          sandbox="allow-scripts"
          tabindex="-1"
          title="封面预览"
        ></iframe>
        <img
          v-else-if="rawCover"
          class="make__cover-fill"
          :style="coverImageStyle(ctx.itemCoverPosition.value)"
          :src="rawCover"
          alt="封面预览"
        />
        <span v-else class="make__cover-empty">未设置封面</span>
        <span v-if="rawCover" class="make__cover-hover">点击更换</span>
      </button>

      <div class="make__cover-meta">
        <strong class="make__cover-title">封面</strong>
        <span class="make__cover-state">{{ coverSummary }}</span>
        <p class="hint make__cover-tip">支持预设 / 上传图片 / 图片 URL / 自包含 HTML 代码；提交时随条目一起上传。</p>
        <button class="btn btn--ghost" type="button" :disabled="ctx.busy.value" @click="open = true">
          {{ rawCover ? '更换封面' : '设置封面' }}
        </button>
      </div>
    </div>

    <CoverDialog
      v-if="open"
      title="设置封面"
      :targets="targets"
      :busy="ctx.busy.value"
      @close="open = false"
      @save="onSave"
      @clear="onClear"
    />
  </section>
</template>

<style scoped src="../styles/shared.css"></style>
<style scoped src="../styles/cover.css"></style>

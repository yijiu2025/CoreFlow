<script setup lang="ts">
/**
 * 条目详情 · 封面入口（打开公用封面设置弹窗）
 *
 * 真正的编辑界面收敛到 `shared/CoverDialog.vue`（预设 / 上传 / 图片 URL / 代码四页），
 * 这里只做条目侧适配：展示当前封面预览与状态，保存走 `replaceCover`，清除走 `clearCover`。
 *
 * 预览按库页入口卡片 1:1 渲染：HTML 走 sandbox iframe，图片 URL 走 `<img>`，
 * 点预览或按钮都能打开弹窗更换。
 *
 * @author yijiu2025
 * @since 2026-12-18
 */
import { computed, ref } from 'vue';
import type { ItemViewContext } from '@/theme/views/item';
import { coverImageStyle, coverPayloadToFile, type CoverSavePayload } from '@/utils/cover-editor';
import CoverDialog from '../../shared/CoverDialog.vue';
import type { CoverDialogTarget } from '../../shared/cover-dialog';

const props = defineProps<{ ctx: ItemViewContext }>();

const { replacingCover, replaceCover, coverSource, clearCover, uploadError } = props.ctx;

const open = ref(false);

const busy = computed(() => replacingCover.value);

/** 弹窗目标：封面（库页入口卡片） */
const targets = computed<CoverDialogTarget[]>(() => [
  {
    key: 'cover',
    label: '封面',
    html: coverSource?.value.html ?? '',
    url: coverSource?.value.url ?? '',
    position: coverSource?.value.position ?? ''
  }
]);

/** 当前封面（任一有值即已设置） */
const current = computed<CoverDialogTarget>(() => targets.value[0]);
const hasCover = computed(() => Boolean(current.value.html || current.value.url));
const isHtml = computed(() => Boolean(current.value.html));

/** 目标现值摘要（是否已设置 + 类型） */
const summary = computed(() => {
  if (current.value.html) return '自包含 HTML';
  if (current.value.url) return '图片';
  return '未设置';
});

async function onSave(payload: CoverSavePayload): Promise<void> {
  // 类型显式透传：image/url/html 三类，保存值按类型转 File 后上传
  const file = await coverPayloadToFile(payload.type, payload.value);
  if (!file) return;
  await replaceCover(file, payload.position, payload.type);
  if (!uploadError.value) open.value = false;
}

async function onClear(): Promise<void> {
  await clearCover?.();
  if (!uploadError.value) open.value = false;
}
</script>

<template>
  <div class="icv">
    <div class="icv__card">
      <button
        class="icv__preview"
        type="button"
        :disabled="busy"
        :aria-label="hasCover ? '点击更换封面' : '点击设置封面'"
        :title="hasCover ? '点击更换封面' : '点击设置封面'"
        @click="open = true"
      >
        <iframe
          v-if="isHtml"
          class="icv__fill"
          :srcdoc="current.html"
          sandbox="allow-scripts"
          tabindex="-1"
          title="封面预览"
        ></iframe>
        <img
          v-else-if="current.url"
          class="icv__fill"
          :style="coverImageStyle(current.position)"
          :src="current.url"
          alt="封面预览"
        />
        <span v-else class="icv__empty">未设置</span>
        <span v-if="hasCover" class="icv__hover">点击更换</span>
      </button>

      <div class="icv__head">
        <strong>{{ current.label }}</strong>
        <span class="icv__state">{{ summary }}</span>
      </div>
      <button class="btn btn--ghost" type="button" :disabled="busy" @click="open = true">
        {{ hasCover ? '更换封面' : '设置封面' }}
      </button>
    </div>

    <CoverDialog
      v-if="open"
      title="设置封面"
      :targets="targets"
      :busy="busy"
      :error="uploadError"
      @close="open = false"
      @save="onSave"
      @clear="onClear"
    />
  </div>
</template>

<style scoped>
.icv {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 10px;
}

.icv__card {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-sm);
  background: var(--mauth-surface);
}

/* 预览按库页卡片真实容器 1:1 给 132×132 */
.icv__preview {
  position: relative;
  flex: none;
  width: 132px;
  height: 132px;
  padding: 0;
  border: 1px solid var(--mauth-border);
  border-radius: 10px;
  background: var(--mauth-surface-3);
  overflow: hidden;
  cursor: pointer;
  transition: border-color 0.15s;
}

.icv__preview:hover:not(:disabled),
.icv__preview:focus-visible {
  border-color: var(--mauth-primary);
}

.icv__preview:disabled {
  cursor: default;
  opacity: 0.7;
}

.icv__fill {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  border: 0;
  object-fit: cover;
  pointer-events: none;
  display: block;
}

.icv__empty {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  color: var(--mauth-text-faint);
  font-size: 12px;
}

.icv__hover {
  position: absolute;
  inset: auto 0 0 0;
  padding: 3px 0;
  background: color-mix(in srgb, var(--mauth-text) 62%, transparent);
  color: #fff;
  font-size: 11px;
  line-height: 1.4;
  opacity: 0;
  transition: opacity 0.15s;
}

.icv__preview:hover .icv__hover,
.icv__preview:focus-visible .icv__hover {
  opacity: 1;
}

.icv__head {
  display: flex;
  flex-direction: column;
  gap: 2px;
  flex: 1 1 auto;
  min-width: 0;
}

.icv__head strong {
  color: var(--mauth-text);
  font-size: var(--fs-sm);
}

.icv__state {
  color: var(--mauth-text-faint);
  font-size: var(--fs-xs);
}
</style>

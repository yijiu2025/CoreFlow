<script setup lang="ts">
/**
 * 条目详情 · 编辑弹窗的「API 返回的数据」折叠区
 *
 * 从 `ItemEditDialog.vue` 拆出：打开接口核对原文 + 复制 JSON（带短暂反馈）。
 *
 * @author yijiu2025
 * @since 2026-12-17
 */
import type { ItemViewContext } from '@/theme/views/item';
import { useTimedCopy } from '../clipboard';

/* ── 1. Props & Context ──────────────────────────────────────────────── */

const props = defineProps<{ ctx: ItemViewContext }>();

const { apiItemUrl, apiPayloadJson } = props.ctx;

/* ── 2. 复制反馈与动作 ───────────────────────────────────────────────── */

const { copied: apiCopied, copy: copyApiText } = useTimedCopy(1600);

async function copyApiPayload(): Promise<void> {
  await copyApiText(apiPayloadJson.value);
}
</script>

<template>
  <details class="edit__wide edit__guide">
    <summary class="edit__guide__sum">
      <span class="edit__guide__title">API 返回的数据</span>
      <span class="edit__guide__sub">GET /items/:id 实际吐出的字段，可直接打开接口核对</span>
    </summary>
    <div class="edit__guide__body">
      <div class="edit__api-actions">
        <a class="btn btn--sm" :href="apiItemUrl" target="_blank" rel="noopener">打开接口</a>
        <button class="btn btn--sm" type="button" @click="copyApiPayload">
          {{ apiCopied ? '已复制' : '复制 JSON' }}
        </button>
      </div>
      <pre class="prompt__pre">{{ apiPayloadJson }}</pre>
    </div>
  </details>
</template>

<style scoped src="../styles/guide.css"></style>

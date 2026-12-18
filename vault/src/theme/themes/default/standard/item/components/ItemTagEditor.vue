<script setup lang="ts">
/**
 * 条目详情 · 编辑弹窗的标签编辑器
 *
 * 从 `ItemEditDialog.vue` 拆出：已选 chips（可单个摘除）+ 输入框
 * （回车 / 逗号 / 顿号添加）。草稿里的 `tags` 仍是原始文本，这里负责
 * 切分、去重、限长（最多 30 个、每个 40 字）与回写。
 *
 * @author yijiu2025
 * @since 2026-12-17
 */
import { computed, ref } from 'vue';
import type { ItemDraft } from '@/theme/views/item';

/* ── 1. Props ────────────────────────────────────────────────────────── */

const props = defineProps<{ draft: ItemDraft }>();

/* ── 2. 常量与局部状态 ───────────────────────────────────────────────── */

const TAG_MAX = 30;
const TAG_LEN = 40;

const tagQuery = ref('');

/** 已选标签（由逗号分隔原始文本派生） */
const selectedTags = computed(() => splitTags(props.draft.tags));

/* ── 3. 辅助函数 ─────────────────────────────────────────────────────── */

/** 把原始文本切成已选标签 */
function splitTags(text: string): string[] {
  return text
    .split(/[,，、\s]+/)
    .map(tag => tag.trim())
    .filter(Boolean);
}

/** 把标签数组写回草稿（去重、限长、限个数，顺序保持） */
function commitTags(tags: string[]): void {
  const seen = new Set<string>();
  const kept: string[] = [];
  for (const raw of tags) {
    const tag = raw.trim().slice(0, TAG_LEN);
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    kept.push(tag);
    if (kept.length >= TAG_MAX) break;
  }
  props.draft.tags = kept.join(', ');
}

function addTag(tag: string): void {
  const clean = tag.trim();
  if (!clean || selectedTags.value.includes(clean) || selectedTags.value.length >= TAG_MAX) return;
  commitTags([...selectedTags.value, clean]);
  tagQuery.value = '';
}

function removeTag(tag: string): void {
  commitTags(selectedTags.value.filter(t => t !== tag));
}

/** 回车/逗号：把当前输入作为新标签（支持逗号一次输入多个） */
function onTagKey(event: KeyboardEvent): void {
  if (event.key !== 'Enter' && event.key !== ',' && event.key !== '，') return;
  const parts = splitTags(tagQuery.value);
  if (!parts.length) return;
  for (const part of parts) addTag(part);
  tagQuery.value = '';
  event.preventDefault();
}
</script>

<template>
  <div class="tagedit">
    <div v-if="selectedTags.length" class="tagedit__chips">
      <span v-for="tag in selectedTags" :key="tag" class="tagedit__chip">
        {{ tag }}
        <button type="button" class="tagedit__chip-x" :aria-label="`移除标签 ${tag}`" @click="removeTag(tag)">×</button>
      </span>
    </div>
    <div class="tagedit__input-wrap">
      <input
        id="item-tags"
        v-model="tagQuery"
        class="input tagedit__input"
        type="text"
        :placeholder="selectedTags.length ? '输入标签，回车或逗号添加' : '输入标签，回车确认'"
        autocomplete="off"
        @keydown="onTagKey"
      />
    </div>
    <span v-if="selectedTags.length" class="tagedit__count mono-num"> {{ selectedTags.length }} / {{ TAG_MAX }} </span>
  </div>
</template>

<style scoped src="../styles/tags.css"></style>

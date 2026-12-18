<script setup lang="ts">
/**
 * 新建入库 · 基础信息面板（标题 / 简介 / 标签 / 可见性）
 *
 * 标签输入框的临时值 `newTag` 只属于本组件（回车提交时由 `ctx.addTag` 收进
 * `ctx.tags`）；其余字段直连 ctx 的 Ref。
 *
 * @author yijiu2025
 * @since 2026-12-17
 */
import { ref } from 'vue';
import type { CreateViewContext } from '@/theme/views/new';

const props = defineProps<{ ctx: CreateViewContext }>();

/** 标签输入框临时值 */
const newTag = ref('');

/**
 * 提交标签（输入框回车）
 *
 * @returns 无
 */
function commitTag(): void {
  props.ctx.addTag(newTag.value);
  newTag.value = '';
}
</script>

<template>
  <section class="panel make__section">
    <div class="make__section-head">
      <strong>① 基础信息</strong>
      <span class="hint">标题、简介、标签、可见性</span>
    </div>
    <div class="make__base-grid">
      <div class="field">
        <label for="vault-title">标题</label>
        <input
          id="vault-title"
          v-model="ctx.title.value"
          class="input"
          maxlength="200"
          placeholder="一眼能认出来的名字"
        />
      </div>
      <div class="field">
        <label for="vault-summary">简介</label>
        <input
          id="vault-summary"
          v-model="ctx.summary.value"
          class="input"
          maxlength="300"
          placeholder="这是什么、什么场景用"
        />
      </div>
      <div class="field">
        <label>标签（开放，随手打）</label>
        <div v-if="ctx.tags.value.length" class="make__tags">
          <span v-for="tag in ctx.tags.value" :key="tag" class="tag">
            #{{ tag }}
            <button class="make__tag-x" type="button" :aria-label="`移除 ${tag}`" @click="ctx.removeTag(tag)">×</button>
          </span>
        </div>
        <input
          v-model="newTag"
          class="input"
          placeholder="输入后回车添加，如 赛博朋克 / 暗色"
          @keydown.enter.prevent="commitTag"
        />
      </div>
      <div class="field">
        <label>可见性</label>
        <div class="make__radio">
          <label
            v-for="option in ctx.visibilityOptions.value"
            :key="option.value"
            class="make__radio-item"
            :class="{ 'make__radio-item--on': ctx.visibility.value === option.value }"
            :title="option.hint"
          >
            <input v-model="ctx.visibility.value" type="radio" :value="option.value" />
            {{ option.label }}
          </label>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped src="../styles/shared.css"></style>
<style scoped src="../styles/basics.css"></style>

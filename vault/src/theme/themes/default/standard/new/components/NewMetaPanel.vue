<script setup lang="ts">
/**
 * 新建入库 · 积木动态字段与 AI 提示词
 *
 * 动态字段走公用 `shared/MetaFieldsForm.vue`（模板绑定积木 `fieldSchema` 派生）；
 * 模板声明了文件槽位时列出槽位说明与 AI 提示词（公用 `shared/PromptBox.vue`：
 * 查看 / 复制 / 编辑，编辑只覆盖本次会话草稿，不回写模板）。
 *
 * 模板既无动态字段又无槽位（AI 提示词无附着对象）时整个面板不渲染。
 *
 * @author yijiu2025
 * @since 2026-12-17
 */
import { computed } from 'vue';
import type { CreateViewContext } from '@/theme/views/new';
import MetaFieldsForm from '../../shared/MetaFieldsForm.vue';
import PromptBox from '../../shared/PromptBox.vue';

const props = defineProps<{ ctx: CreateViewContext }>();

/** 有动态字段或有槽位（AI 提示词有附着对象）才渲染面板 */
const hasContent = computed(() => props.ctx.metaFields.value.length > 0 || props.ctx.framework.value.slots.length > 0);
</script>

<template>
  <section v-if="hasContent" class="panel make__section">
    <div class="make__section-head">
      <strong>积木字段与 AI 提示词</strong>
      <span class="hint">字段由模板绑定积木的 fieldSchema 生成，提交时按积木归入 blocks[]</span>
    </div>

    <MetaFieldsForm
      v-if="ctx.metaFields.value.length"
      :fields="ctx.metaFields.value"
      :values="ctx.metaFieldValues.value"
      :update="ctx.updateMetaField"
    />

    <div v-if="ctx.framework.value.slots.length" class="field">
      <label>交给其他 AI 生成的内容（{{ ctx.framework.value.name }}）</label>
      <ul class="make__ai-list">
        <li v-for="slot in ctx.framework.value.slots" :key="slot.key">
          <code>{{ slot.label }}</code>
          <span class="make__ai-role">role {{ slot.role }}</span>
          — {{ slot.hint }}
        </li>
      </ul>
      <PromptBox
        :text="ctx.kindPromptText.value"
        title="该框架 AI 提示词"
        editable
        flat
        placeholder="这个模板还没有 AI 提示词（去模板管理页给模板补一个，或点编辑直接写）"
        @save="ctx.overrideKindPrompt($event)"
      />
      <p class="hint">提示词用于让外部 AI 按模板生成内容；编辑只对本次新建生效（模板原稿在模板管理页维护）。</p>
    </div>

    <p v-for="item in ctx.warnings.value" :key="item" class="notice-line">{{ item }}</p>
  </section>
</template>

<style scoped src="../styles/shared.css"></style>
<style scoped src="../styles/meta-fields.css"></style>

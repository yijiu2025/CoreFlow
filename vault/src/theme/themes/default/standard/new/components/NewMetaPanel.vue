<script setup lang="ts">
/**
 * 新建入库 · ④ 积木字段与 AI 提示词
 *
 * 动态字段走公用 `shared/MetaFieldsForm.vue`（模板绑定积木 `fieldSchema` 派生）；
 * 下面列模板声明的槽位与 AI 提示词复制。
 *
 * @author yijiu2025
 * @since 2026-12-17
 */
import type { CreateViewContext } from '@/theme/views/new';
import MetaFieldsForm from '../../shared/MetaFieldsForm.vue';

defineProps<{ ctx: CreateViewContext }>();
</script>

<template>
  <section class="panel make__section">
    <div class="make__section-head">
      <strong>⑥ 积木字段与 AI 提示词</strong>
      <span class="hint">字段由模板绑定积木的 fieldSchema 生成，提交时按积木归入 blocks[]</span>
    </div>

    <MetaFieldsForm :fields="ctx.metaFields.value" :values="ctx.metaFieldValues.value" :update="ctx.updateMetaField" />

    <div class="field">
      <label>交给其他 AI 生成的内容（{{ ctx.framework.value.name }}）</label>
      <ul class="make__ai-list">
        <li v-for="slot in ctx.framework.value.slots" :key="slot.key">
          <code>{{ slot.label }}</code>
          <span class="make__ai-role">role {{ slot.role }}</span>
          — {{ slot.hint }}
        </li>
      </ul>
      <div class="make__ai-actions">
        <button class="btn btn--sm" type="button" @click="ctx.copyKindPrompt()">
          {{ ctx.kindPromptCopied.value ? '已复制' : '复制该框架 AI 提示词' }}
        </button>
      </div>
      <details class="make__ai-detail">
        <summary>查看 / 手动复制完整提示词</summary>
        <textarea class="textarea make__ai-text" readonly :value="ctx.kindPromptText.value"></textarea>
      </details>
      <p class="hint">提示词用于让外部 AI 按模板生成内容；文件类内容由上面的积木上传，不写进提示词。</p>
    </div>

    <p v-for="item in ctx.warnings.value" :key="item" class="notice-line">{{ item }}</p>
  </section>
</template>

<style scoped src="../styles/shared.css"></style>
<style scoped src="../styles/meta-fields.css"></style>

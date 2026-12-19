<script setup lang="ts">
/**
 * 新建入库 · AI 提示词（模板级）
 *
 * 动态字段已并入「积木内容」各积木块内（积木是编辑的唯一单位）；
 * 这里只留模板级 AI 提示词。
 * AI 提示词是每个模板都有的模板级配置（存 vault_templates.aiPrompt），
 * 与是否声明文件槽位无关——槽位只是素材说明，所以所有模板都渲染本面板。
 * 面板主次：标题即说明，不再放灰色 hint 小字；槽位是素材说明按声明才列。
 *
 * @author yijiu2025
 * @since 2026-12-17
 */
import type { CreateViewContext } from '@/theme/views/new';
import PromptBox from '../../shared/PromptBox.vue';

defineProps<{ ctx: CreateViewContext }>();
</script>

<template>
  <section class="panel make__section">
    <div class="make__section-head">
      <strong>AI 提示词</strong>
    </div>

    <PromptBox
      :text="ctx.kindPromptText.value"
      title="该框架 AI 提示词"
      editable
      flat
      placeholder="这个模板还没有 AI 提示词（去模板管理页给模板补一个，或点编辑直接写）"
      @save="ctx.overrideKindPrompt($event)"
    />

    <p v-for="item in ctx.warnings.value" :key="item" class="notice-line">{{ item }}</p>
  </section>
</template>

<style scoped src="../styles/shared.css"></style>

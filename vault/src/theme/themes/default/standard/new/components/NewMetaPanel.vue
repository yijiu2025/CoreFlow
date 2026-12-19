<script setup lang="ts">
/**
 * 新建入库 · AI 提示词（模板级）
 *
 * 动态字段已并入「积木内容」各积木块内（积木是编辑的唯一单位）；
 * 这里只留模板级 AI 提示词。
 * AI 提示词是每个模板都有的模板级配置（存 vault_templates.aiPrompt），
 * 与是否声明文件槽位无关——槽位只是素材说明，所以所有模板都渲染本面板。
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
      <span class="hint">交给其他 AI 按模板生成内容；编辑只对本次新建生效（模板原稿在模板管理页维护）</span>
    </div>

    <div class="field">
      <label>交给其他 AI 生成的内容（{{ ctx.framework.value.name }}）</label>
      <!-- 槽位是素材说明：模板声明了才列，没有不占版面 -->
      <ul v-if="ctx.framework.value.slots.length" class="make__ai-list">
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
    </div>

    <p v-for="item in ctx.warnings.value" :key="item" class="notice-line">{{ item }}</p>
  </section>
</template>

<style scoped src="../styles/shared.css"></style>

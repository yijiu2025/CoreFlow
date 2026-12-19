<script setup lang="ts">
/**
 * 提示词积木 · 纯展示组件
 *
 * 展示作者填写的提示词（other.prompt），复用 shared/PromptBox 提供
 * 查看 / 复制；数据全部来自 `ctx.blockConfig`，组件不请求接口。
 *
 * prompt 为空时整块不渲染（D6：无数据留白不编造）。
 * 外框由宿主 `section.panel.extrablock` 提供，本组件不带外框。
 *
 * @author yijiu2025
 * @since 2026-12-19
 */
import { computed } from 'vue';
import PromptBox from '@/theme/themes/default/standard/shared/PromptBox.vue';
import type { ItemViewContext } from '@/theme/views/item';

const props = defineProps<{
  /** 条目上下文（详情页注入） */
  ctx: ItemViewContext;
  /** 模板槽位 config（本积木不读配置） */
  config?: Record<string, unknown>;
}>();

const BLOCK_CODE = 'prompt-block';

const other = computed(() => (props.ctx.blockConfig(BLOCK_CODE) ?? {}) as Record<string, unknown>);
const prompt = computed(() => String(other.value.prompt ?? '').trim());
const title = computed(() => String(other.value.title ?? '').trim() || '提示词');
const hint = computed(() => String(other.value.hint ?? '').trim());
</script>

<template>
  <!-- prompt 为空不渲染整块 -->
  <section v-if="prompt" class="pblock">
    <p v-if="hint" class="pblock__hint">{{ hint }}</p>
    <PromptBox :text="prompt" :title="title" :editable="false" :collapsible="false" flat />
  </section>
</template>

<style scoped>
.pblock {
  padding: 16px;
  color: var(--mauth-text);
  font-size: 14px;
  line-height: 1.5;
}

.pblock__hint {
  margin: 0 0 8px;
  color: var(--mauth-text-mid);
  font-size: 12.5px;
  line-height: 1.6;
}
</style>

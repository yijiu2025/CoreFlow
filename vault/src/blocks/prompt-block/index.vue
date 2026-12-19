<script setup lang="ts">
/**
 * 提示词积木 · 纯展示组件
 *
 * 展示作者填写的提示词，复用 shared/PromptBox 提供 查看 / 复制；
 * 数据全部来自 `ctx.blockConfig`，组件不请求接口。
 *
 * 两种形态（manifest fieldSchema 声明，二选一）：
 *   · 单条：prompt 字段（多行原文）+ 可选 title/hint（v1 老数据兼容）；
 *   · 多条：items 数组 [{title, prompt, hint}]，每条一个 flat PromptBox。
 * prompt 与 items 同时存在时以 items 为准。
 *
 * 都为空时整块不渲染（D6：无数据留白不编造）。
 * 外框由宿主 `section.panel.extrablock` 提供，本组件不带外框（flat，D5）。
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

/** 多条形态：items 数组，过滤掉 prompt 为空的项 */
const items = computed<Array<{ title: string; prompt: string; hint: string }>>(() => {
  const raw = Array.isArray(other.value.items) ? other.value.items : [];
  return raw
    .map(entry => {
      const obj = (entry ?? {}) as Record<string, unknown>;
      return {
        title: String(obj.title ?? '').trim(),
        prompt: String(obj.prompt ?? '').trim(),
        hint: String(obj.hint ?? '').trim()
      };
    })
    .filter(entry => entry.prompt);
});

/** 单条形态（v1 兼容）：items 为空才生效 */
const fallback = computed(() => ({
  title: String(other.value.title ?? '').trim() || '提示词',
  prompt: String(other.value.prompt ?? '').trim(),
  hint: String(other.value.hint ?? '').trim()
}));
</script>

<template>
  <!-- 数据为空不渲染整块 -->
  <section v-if="items.length || fallback.prompt" class="pblock">
    <!-- 多条：每条一个 flat PromptBox，标题各带 -->
    <template v-if="items.length">
      <div v-for="(entry, i) in items" :key="`${entry.title}-${i}`" class="pblock__item">
        <p v-if="entry.hint" class="pblock__hint">{{ entry.hint }}</p>
        <PromptBox :text="entry.prompt" :title="entry.title || '提示词'" :editable="false" :collapsible="false" flat />
      </div>
    </template>
    <!-- 单条（v1 兼容） -->
    <template v-else>
      <p v-if="fallback.hint" class="pblock__hint">{{ fallback.hint }}</p>
      <PromptBox :text="fallback.prompt" :title="fallback.title" :editable="false" :collapsible="false" flat />
    </template>
  </section>
</template>

<style scoped>
.pblock {
  padding: 16px;
  color: var(--mauth-text);
  font-size: 14px;
  line-height: 1.5;
}

/* 多条之间的分组靠留白（D5：不加框、不加线） */
.pblock__item + .pblock__item {
  margin-top: 24px;
}

.pblock__hint {
  margin: 0 0 8px;
  color: var(--mauth-text-mid);
  font-size: 12.5px;
  line-height: 1.6;
}
</style>

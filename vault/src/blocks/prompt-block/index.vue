<script setup lang="ts">
/**
 * 提示词积木 · 纯展示组件
 *
 * 展示作者填写的提示词，复用 shared/PromptBox 提供 查看 / 复制；
 * 数据全部来自 `ctx.blockConfig`，组件不请求接口。
 *
 * 统一数据形态：items 数组 [{title, prompt, hint}]，一条也是一项。
 * v1 老数据（title/prompt/hint 平铺字段）读取时归一成 items 一项，兼容不区分。
 *
 * items 里没有可用条目时整块不渲染（D6：无数据留白不编造）。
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

/** 统一 items：数组取数组；v1 平铺字段（title/prompt/hint）归一成一项 */
const items = computed<Array<{ title: string; prompt: string; hint: string }>>(() => {
  const raw = Array.isArray(other.value.items) ? other.value.items : [];
  const list = raw
    .map(entry => {
      const obj = (entry ?? {}) as Record<string, unknown>;
      return {
        title: String(obj.title ?? '').trim(),
        prompt: String(obj.prompt ?? '').trim(),
        hint: String(obj.hint ?? '').trim()
      };
    })
    .filter(entry => entry.prompt);
  if (list.length) return list;
  // v1 兼容：老数据把单条提示词平铺在 title/prompt/hint 三个字段上
  const legacy = String(other.value.prompt ?? '').trim();
  if (!legacy) return [];
  return [
    {
      title: String(other.value.title ?? '').trim() || '提示词',
      prompt: legacy,
      hint: String(other.value.hint ?? '').trim()
    }
  ];
});
</script>

<template>
  <!-- 数据为空不渲染整块 -->
  <section v-if="items.length" class="pblock">
    <div v-for="(entry, i) in items" :key="`${entry.title}-${i}`" class="pblock__item">
      <p v-if="entry.hint" class="pblock__hint">{{ entry.hint }}</p>
      <PromptBox :text="entry.prompt" :title="entry.title || '提示词'" :editable="false" :collapsible="false" flat />
    </div>
  </section>
</template>

<style scoped>
.pblock {
  padding: 16px;
  color: var(--mauth-text);
  font-size: 14px;
  line-height: 1.5;
}

/* 条目之间的分组靠留白（D5：不加框、不加线） */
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

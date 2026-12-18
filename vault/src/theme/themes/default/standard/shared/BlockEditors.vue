<script setup lang="ts">
/**
 * 公用 · 积木编辑卡片列表
 *
 * 按模板绑定的积木分组逐块渲染各自的 `blocks/<code>/edit.vue` 编辑组件：
 * 新建页与条目编辑弹窗共用这一份，模板引用积木增减时区块自动跟着增减。
 * 无编辑组件的空积木不占版面。
 *
 * @author yijiu2025
 * @since 2026-12-18
 */
import { computed, defineAsyncComponent } from 'vue';
import BlockIcon from '@/components/BlockIcon.vue';
import type { BlockEditContext } from '@/theme/views/block-edit';
import type { BlockGroup } from '@/theme/views/new';

const props = defineProps<{
  /** 公共编辑上下文（新建页 / 条目编辑页各自适配） */
  ctx: BlockEditContext;
  /** 模板积木分组 */
  groups: BlockGroup[];
}>();

/** 积木编辑组件缓存：按 code 懒加载一次异步组件定义 */
const cache = new Map<string, ReturnType<typeof defineAsyncComponent>>();

function componentOf(code: string): ReturnType<typeof defineAsyncComponent> | null {
  if (cache.has(code)) return cache.get(code) ?? null;
  const loader = props.ctx.loadBlockEditComponent(code);
  if (!loader) return null;
  const comp = defineAsyncComponent(loader as () => Promise<never>);
  cache.set(code, comp);
  return comp;
}

const entries = computed(() =>
  props.groups
    .map(group => ({ group, component: componentOf(group.code) }))
    .filter(entry => Boolean(entry.component) || entry.group.slots.length > 0)
);
</script>

<template>
  <div v-if="entries.length" class="be">
    <div
      v-for="entry in entries"
      :key="entry.group.code"
      class="be__group"
      :class="{ 'be__group--off': !entry.group.enabled }"
    >
      <div class="be__group-head">
        <strong><BlockIcon :name="entry.group.icon || 'puzzle'" /> {{ entry.group.name }}</strong>
        <span v-if="entry.group.desc" class="be__group-desc">{{ entry.group.desc }}</span>
        <em v-if="!entry.group.enabled">已停用</em>
      </div>
      <component :is="entry.component" v-if="entry.component" :ctx="ctx" :group="entry.group" />
    </div>
  </div>
</template>

<style scoped src="./block-editors.css"></style>

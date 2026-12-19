<script setup lang="ts">
/**
 * 公用 · 积木编辑卡片列表
 *
 * 按模板绑定的积木分组逐块渲染：有 `blocks/<code>/edit.vue` 的积木用各自编辑组件
 * （如文件积木的上传界面）；没有 edit.vue 的积木在块内渲染自己的 fieldSchema
 * 动态字段表单（`shared/MetaFieldsForm.vue`）——积木是编辑的唯一单位，
 * 不再有「⑤ 积木内容」与「⑥ 积木字段」的双轨拆分。
 *
 * 新建页与条目编辑弹窗共用这一份，模板引用积木增减时区块自动跟着增减。
 *
 * @author yijiu2025
 * @since 2026-12-18
 */
import { computed, defineAsyncComponent } from 'vue';
import BlockIcon from '@/components/BlockIcon.vue';
import type { BlockEditContext, BlockGroup } from '@/theme/views/block-edit';
import MetaFieldsForm from './MetaFieldsForm.vue';

const props = defineProps<{
  /** 公共编辑上下文（新建页 / 条目编辑页各自适配） */
  ctx: BlockEditContext;
  /** 模板积木分组 */
  groups: BlockGroup[];
  /** 全部动态字段当前值（key → 值，块内字段表单共用一份数据） */
  values: Record<string, unknown>;
  /** 写回一个动态字段 */
  update: (key: string, value: unknown) => void;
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

/** 有编辑组件或带字段/槽位的积木才占版面；无 edit.vue 的积木块内渲染字段表单 */
const entries = computed(() =>
  props.groups
    .map(group => ({ group, component: componentOf(group.code) }))
    .filter(
      entry =>
        Boolean(entry.component) ||
        entry.group.slots.length > 0 ||
        entry.group.fields.length > 0 ||
        entry.group.unassigned === true
    )
);

/** 该分组是否块内渲染字段表单（无 edit.vue 且声明了字段） */
function usesFieldForm(entry: { group: BlockGroup; component: unknown }): boolean {
  return !entry.component && entry.group.fields.length > 0;
}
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
      <!-- 无 edit.vue 的积木：块内渲染自己的 fieldSchema 表单（字段归属清晰、占满块宽） -->
      <MetaFieldsForm v-else-if="usesFieldForm(entry)" :fields="entry.group.fields" :values="values" :update="update" />
    </div>
  </div>
</template>

<style scoped src="./block-editors.css"></style>

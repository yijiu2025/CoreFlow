<script setup lang="ts">
/**
 * 新建入库 · 积木内容（按模板编排逐块渲染积木的编辑区）
 *
 * 模板绑定了哪些积木，就按顺序显示哪些积木块：有 edit.vue 的积木用各自编辑组件
 * （`blocks/<code>/edit.vue`），没有的积木块内渲染自己的 fieldSchema 字段表单——
 * 积木是编辑的唯一单位。渲染走公用 `shared/BlockEditors.vue`。
 *
 * 模板没绑定任何可编辑积木时整个面板不渲染（区块由模板派生，不写死）。
 *
 * @author yijiu2025
 * @since 2026-12-17
 */
import { computed } from 'vue';
import type { CreateViewContext } from '@/theme/views/new';
import BlockEditors from '../../shared/BlockEditors.vue';

const props = defineProps<{ ctx: CreateViewContext }>();

/** 有可编辑区块（槽位或字段）才渲染面板（模板没绑积木 → 留白，不出空壳） */
const hasEditors = computed(() =>
  props.ctx.blockGroups.value.some(group => group.slots.length > 0 || group.fields.length > 0)
);
</script>

<template>
  <section v-if="hasEditors" class="panel make__section">
    <div class="make__section-head">
      <strong>积木内容 · {{ ctx.framework.value.name }}</strong>
      <span class="hint">按模板绑定的积木逐块填写，每块积木用自己的编辑界面或字段表单</span>
    </div>

    <BlockEditors
      :ctx="ctx"
      :groups="ctx.blockGroups.value"
      :values="ctx.metaFieldValues.value"
      :update="ctx.updateMetaField"
    />

    <p v-if="ctx.missingSlots.value.length" class="notice-line">
      还缺必填内容：{{ ctx.missingSlots.value.join('、') }}
    </p>
  </section>
</template>

<style scoped src="../styles/shared.css"></style>
<style scoped src="../styles/blocks.css"></style>

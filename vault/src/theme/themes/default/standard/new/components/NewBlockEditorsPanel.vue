<script setup lang="ts">
/**
 * 新建入库 · ③ 积木内容（按模板编排逐块渲染积木自己的编辑组件）
 *
 * 不再有通用「填充内容」区：模板绑定了哪些积木，就按顺序显示这些积木的编辑组件
 * （`blocks/<code>/edit.vue`，由 `ctx.loadBlockEditComponent` 懒加载），
 * 渲染走公用 `shared/BlockEditors.vue`。本组件只保留页内标题与空态。
 *
 * @author yijiu2025
 * @since 2026-12-17
 */
import type { CreateViewContext } from '@/theme/views/new';
import BlockEditors from '../../shared/BlockEditors.vue';

defineProps<{ ctx: CreateViewContext }>();
</script>

<template>
  <section class="panel make__section">
    <div class="make__section-head">
      <strong>⑤ 积木内容 · {{ ctx.framework.value.name }}</strong>
      <span class="hint">按模板绑定的积木填写 / 上传，每块积木用各自的编辑界面</span>
    </div>

    <BlockEditors :ctx="ctx" :groups="ctx.blockGroups.value" />

    <p v-if="!ctx.blockGroups.value.some(group => group.slots.length)" class="hint make__blocks-empty">
      当前模板还没有绑定带填写界面的积木；到「管理模板」里给模板加入积木后即可在这里填写内容。
    </p>

    <p v-if="ctx.missingSlots.value.length" class="notice-line">
      还缺必填内容：{{ ctx.missingSlots.value.join('、') }}
    </p>
  </section>
</template>

<style scoped src="../styles/shared.css"></style>
<style scoped src="../styles/blocks.css"></style>

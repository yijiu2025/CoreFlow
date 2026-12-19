<script setup lang="ts">
/**
 * 新建入库 · 内容模板选择面板
 *
 * 由服务端模板清单动态下发，决定绑定槽位与表单字段；「管理模板」跳模板管理页
 * 由父级执行 `go-templates`，本组件只渲染下拉与说明。
 *
 * @author yijiu2025
 * @since 2026-12-17
 */
import type { CreateViewContext } from '@/theme/views/new';

const props = defineProps<{ ctx: CreateViewContext }>();

const emit = defineEmits<{
  /** 打开模板管理页 */
  (e: 'go-templates'): void;
}>();

/**
 * 模板下拉 change：把选中的模板编码交给 ctx.selectFramework
 *
 * @param event 原生 select 的 change 事件
 * @returns 无
 */
function onSelectChange(event: Event): void {
  props.ctx.selectFramework((event.target as HTMLSelectElement).value);
}
</script>

<template>
  <section class="panel make__section">
    <div class="make__section-head">
      <strong>内容模板</strong>
      <button
        v-if="ctx.canManageTemplates.value"
        class="btn btn--ghost make__tpl-manage"
        type="button"
        @click="emit('go-templates')"
      >
        管理模板
      </button>
    </div>
    <div class="field make__tpl-pick">
      <label for="vault-template">选择内容模板</label>
      <select
        id="vault-template"
        class="input"
        :value="ctx.selectedTemplateCode.value"
        :disabled="ctx.templatesLoading.value && !ctx.frameworkTemplates.value.length"
        @change="onSelectChange"
      >
        <option v-if="ctx.templatesLoading.value && !ctx.frameworkTemplates.value.length" value="" disabled>
          正在加载可用模板…
        </option>
        <option v-for="tpl in ctx.frameworkTemplates.value" :key="tpl.code" :value="tpl.code">
          {{ tpl.name }}（{{ tpl.code }}）
        </option>
      </select>
      <p v-if="ctx.framework.value.description" class="hint">{{ ctx.framework.value.description }}</p>
      <p class="hint make__tpl-count">
        {{ ctx.framework.value.blocks?.length ?? 0 }} 块积木
        <template v-if="(ctx.framework.value.metaFields ?? []).length">
          · {{ ctx.framework.value.metaFields?.length }} 个字段
        </template>
      </p>
    </div>
  </section>
</template>

<style scoped src="../styles/shared.css"></style>
<style scoped src="../styles/template-pick.css"></style>

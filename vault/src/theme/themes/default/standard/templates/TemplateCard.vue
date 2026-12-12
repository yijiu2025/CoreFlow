<script setup lang="ts">
/**
 * 模板管理 · 单个模板卡片
 *
 * 从 standard/templates/index.vue 拆出：卡片展示与各操作按钮。
 * 行为与拆分前逐字一致；展示函数通过 props 注入，避免重复依赖容器状态。
 *
 * @author yijiu2025
 * @since 2026-12-12
 */
import type { VaultTemplate } from '@/api/types';
import { sourceBadge } from '@/utils/template-display-utils';

defineProps<{
  tpl: VaultTemplate;
  canManage: boolean;
  busyCode: string | null;
  rowBlockName: (code: string) => string;
}>();

defineEmits<{
  use: [code: string];
  export: [tpl: VaultTemplate];
  edit: [tpl: VaultTemplate];
  duplicate: [tpl: VaultTemplate];
  toggle: [tpl: VaultTemplate];
  remove: [tpl: VaultTemplate];
}>();
</script>

<template>
  <article class="panel tpl-card" :class="{ 'tpl-card--off': !tpl.enabled }">
    <header class="tpl-card__head">
      <div class="tpl-card__title">
        <strong>{{ tpl.name }}</strong>
        <code class="tpl-card__code">{{ tpl.code }}</code>
      </div>
      <div class="tpl-card__badges">
        <span class="tag" :class="{ 'tag--accent': tpl.source === 'custom' }">{{ sourceBadge(tpl) }}</span>
        <span v-if="!tpl.enabled" class="tag tag--off">已停用</span>
      </div>
    </header>

    <p class="tpl-card__desc">{{ tpl.description || '无说明' }}</p>

    <div class="tpl-card__slots">
      <span class="tpl-card__label">积木（{{ (tpl.blocks ?? []).length }}）</span>
      <div class="tpl-pills">
        <span v-for="blk in tpl.blocks" :key="blk.code" class="tpl-pill">
          {{ rowBlockName(blk.code) }}
          <code>{{ blk.code }}</code>
          <em v-if="!blk.enabled">停用</em>
        </span>
      </div>
    </div>

    <div v-if="(tpl.metaFields ?? []).length" class="tpl-card__slots">
      <span class="tpl-card__label">动态字段（{{ tpl.metaFields?.length }}）</span>
      <div class="tpl-pills">
        <span v-for="field in tpl.metaFields" :key="field.key" class="tpl-pill">
          {{ field.label }} <code>{{ field.key }}</code>
        </span>
      </div>
    </div>

    <footer class="tpl-card__foot">
      <button
        class="btn btn--primary btn--sm"
        type="button"
        :disabled="!tpl.enabled"
        @click="$emit('use', tpl.code)"
      >
        使用此模板新建
      </button>
      <button class="btn btn--ghost btn--sm" type="button" @click="$emit('export', tpl)">导出文件</button>
      <template v-if="canManage">
        <button class="btn btn--sm" type="button" @click="$emit('edit', tpl)">编辑</button>
        <button class="btn btn--ghost btn--sm" type="button" @click="$emit('duplicate', tpl)">复制</button>
        <button
          class="btn btn--ghost btn--sm"
          type="button"
          :disabled="busyCode === tpl.code"
          @click="$emit('toggle', tpl)"
        >
          {{ tpl.enabled ? '停用' : '启用' }}
        </button>
        <button
          v-if="tpl.source === 'custom' || tpl.overridden"
          class="btn btn--ghost btn--sm tpl-danger"
          type="button"
          :disabled="busyCode === tpl.code"
          @click="$emit('remove', tpl)"
        >
          {{ tpl.source === 'builtin' ? '还原内置' : '删除' }}
        </button>
      </template>
    </footer>
  </article>
</template>

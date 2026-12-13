<script setup lang="ts">
/**
 * 模板管理 · 积木库
 *
 * 从 standard/templates/index.vue 拆出：积木清单与安装/编辑/停用/删除/预览操作。
 * 行为与拆分前逐字一致；展示函数从共享工具导入。
 *
 * @author yijiu2025
 * @since 2026-12-12
 */
import type { VaultBlock } from '@/api/types';
import { blockSourceBadge, uiLabel, RENDERER_OPTIONS } from '@/utils/template-display-utils';

defineProps<{
  blocks: VaultBlock[];
  canManageBlocks: boolean;
  blockBusyCode: string | null;
  showDisabledBlocks: boolean;
}>();

defineEmits<{
  'update:showDisabledBlocks': [value: boolean];
  reloadBlocks: [];
  blockCreate: [];
  blockPreview: [block: VaultBlock, mode: 'display' | 'editor'];
  blockInstall: [block: VaultBlock];
  blockEdit: [block: VaultBlock];
  blockToggle: [block: VaultBlock];
  blockRemove: [block: VaultBlock];
}>();
</script>

<template>
  <section class="panel tpl-blocklib">
    <header class="tpl-blocklib__head">
      <div>
        <h2>积木库</h2>
        <p class="faint">
          积木是可独立开发的内容组件：名字 + 介绍 + 文件格式 + 编辑控件 + 显示渲染器 + 排版 + 代码片段。
          内置积木点「安装」落库后才能编辑；把积木加进上方「积木编排」即可——收什么数据、显示什么由积木 Manifest 的
          editor.fields / display 决定，模板不再手配槽位。
        </p>
      </div>
      <div class="tpl-blocklib__actions">
        <label class="tpl-check">
          <input
            :checked="showDisabledBlocks"
            type="checkbox"
            @change="$emit('update:showDisabledBlocks', ($event.target as HTMLInputElement).checked)"
          />
          <span>显示已停用</span>
        </label>
        <button
          class="btn btn--ghost btn--sm"
          type="button"
          :disabled="!canManageBlocks"
          @click="$emit('reloadBlocks')"
        >
          刷新
        </button>
        <button
          class="btn btn--primary btn--sm"
          type="button"
          :disabled="!canManageBlocks"
          @click="$emit('blockCreate')"
        >
          + 新建积木
        </button>
      </div>
    </header>

    <div v-if="!blocks.length" class="tpl-blocklib__empty">积木清单为空。</div>
    <div v-else class="tpl-blocklib__grid">
      <article
        v-for="block in blocks"
        :key="block.code"
        class="tpl-blockcard"
        :class="{ 'tpl-blockcard--off': !block.enabled }"
      >
        <header class="tpl-blockcard__head">
          <div class="tpl-blockcard__title">
            <strong>{{ block.name }}</strong>
            <code>{{ block.code }}</code>
          </div>
          <span class="tag" :class="{ 'tag--accent': block.installed }">{{ blockSourceBadge(block) }}</span>
        </header>
        <p class="tpl-blockcard__desc">{{ block.description || '无介绍' }}</p>
        <div class="tpl-blockcard__meta">
          <span
            >控件 <b>{{ uiLabel(block.ui) }}</b></span
          >
          <span
            >渲染 <b>{{ RENDERER_OPTIONS.find(r => r.value === block.renderer)?.label || block.renderer }}</b></span
          >
        </div>
        <code class="tpl-blockcard__accept">{{ block.accept || '文本 / 无文件' }}</code>
        <footer class="tpl-blockcard__foot">
          <button
            class="btn btn--ghost btn--sm"
            type="button"
            title="用假数据预览这块积木的显示效果与编辑控件"
            @click="$emit('blockPreview', block, 'display')"
          >
            预览
          </button>
          <button
            v-if="block.source === 'builtin' && !block.installed"
            class="btn btn--primary btn--sm"
            type="button"
            :disabled="!canManageBlocks || blockBusyCode === block.code"
            @click="$emit('blockInstall', block)"
          >
            安装
          </button>
          <button
            v-else
            class="btn btn--sm"
            type="button"
            :disabled="!canManageBlocks"
            @click="$emit('blockEdit', block)"
          >
            编辑
          </button>
          <button
            v-if="block.installed"
            class="btn btn--ghost btn--sm"
            type="button"
            :disabled="!canManageBlocks || blockBusyCode === block.code"
            @click="$emit('blockToggle', block)"
          >
            {{ block.enabled ? '停用' : '启用' }}
          </button>
          <button
            v-if="block.installed"
            class="btn btn--ghost btn--sm tpl-danger"
            type="button"
            :disabled="!canManageBlocks || blockBusyCode === block.code"
            @click="$emit('blockRemove', block)"
          >
            {{ block.source === 'builtin' ? '还原' : '删除' }}
          </button>
        </footer>
      </article>
    </div>
  </section>
</template>

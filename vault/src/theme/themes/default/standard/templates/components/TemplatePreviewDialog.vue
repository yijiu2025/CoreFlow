<script setup lang="ts">
/**
 * 模板管理 · 模板展示页预览弹窗
 *
 * 只走真实条目详情版式 `standard/item/index.vue` 渲染当前模板草稿：用
 * `buildTemplatePreviewContext()` 塞入按积木契约生成的假条目与假上下文，不写库、
 * 不发请求；草稿变化实时重算。预览页不额外拼任何区块，看到的就是条目详情页。
 *
 * @author yijiu2025
 * @since 2026-12-17
 */
import { computed, ref } from 'vue';
import BlockIcon from '@/components/BlockIcon.vue';
import ItemIndex from '@/theme/themes/default/standard/item/index.vue';
import { buildTemplatePreviewContext, type PreviewView } from '@/utils/template-preview-context';
import { onMaskClick, onMaskPointerDown } from '@/utils/useTemplateDialogs';
import type { VaultBlock, VaultTemplate, VaultTemplateBlock } from '@/api/types';

/* ── 1. Props & Emits ────────────────────────────────────────────────── */

const props = defineProps<{
  /** 正在预览的模板草稿（名称 / 简介 / 标签 / 积木编排） */
  draft: VaultTemplate;
  /** 全库积木（按 code 查名称与契约） */
  allBlocks: VaultBlock[];
}>();

const emit = defineEmits<{
  (e: 'close'): void;
}>();

/* ── 2. 派生：用全库契约补全草稿积木位 ──────────────────────────────── */

const byCode = computed(() => new Map((props.allBlocks ?? []).map(b => [b.code, b])));

const contractBlocks = computed<VaultTemplateBlock[]>(() =>
  (props.draft.blocks ?? [])
    .filter(b => b.enabled !== false)
    .map(entry => {
      const code = String(entry.blockCode || entry.code || '');
      const lib = byCode.value.get(code);
      return {
        ...entry,
        blockCode: code,
        code,
        fieldSchema: lib?.fieldSchema ?? [],
        fileSlots: lib?.fileSlots ?? [],
        specPrompt: lib?.specPrompt ?? ''
      };
    })
);

/* ── 3. 预览上下文（草稿 + 积木契约 → 假条目） ───────────────────────── */

/** 预览视角：默认创作者视角（展示工具条与操作按钮），可切换访客视角 */
const view = ref<PreviewView>('owner');

const previewCtx = computed(() =>
  buildTemplatePreviewContext(
    {
      ...props.draft,
      blocks: contractBlocks.value
    } as VaultTemplate,
    props.allBlocks,
    { view: view.value }
  )
);

const previewTitle = computed(() => props.draft.name || props.draft.code || '未命名模板');
</script>

<template>
  <Teleport to="body">
    <div class="tpl-mask" @pointerdown="onMaskPointerDown" @click="onMaskClick($event, () => emit('close'))">
      <section class="panel tpl-dialog tpl-tplpreview" role="dialog" aria-modal="true" aria-label="模板展示页预览">
        <header class="tpl-dialog__head">
          <div class="tpl-tplpreview__title">
            <h2>展示页预览 · {{ previewTitle }}</h2>
            <p class="faint">按条目详情版式渲染，积木用样例 JSON 填数据；不写数据库</p>
          </div>
          <div class="tpl-dialog__head-actions">
            <div class="tpl-dialog__tabs" role="tablist" aria-label="预览视角">
              <button
                class="tpl-tab"
                :class="{ 'tpl-tab--on': view === 'owner' }"
                type="button"
                role="tab"
                :aria-selected="view === 'owner'"
                title="按创作者本人视角渲染，显示工具条与操作入口（点击不写库）"
                @click="view = 'owner'"
              >
                创作者视角
              </button>
              <button
                class="tpl-tab"
                :class="{ 'tpl-tab--on': view === 'visitor' }"
                type="button"
                role="tab"
                :aria-selected="view === 'visitor'"
                title="按访客视角渲染，只展示内容与只读入口"
                @click="view = 'visitor'"
              >
                访客视角
              </button>
            </div>
            <button class="btn btn--ghost tpl-dialog__close" type="button" title="关闭预览" @click="emit('close')">
              <BlockIcon name="x" />
            </button>
          </div>
        </header>

        <div class="tpl-tplpreview__body">
          <div class="tpl-tplpreview__page" data-mauth-view="default">
            <!-- 真实条目详情版式：积木渲染链路与条目页一致 -->
            <ItemIndex :ctx="previewCtx" />
          </div>
        </div>
        <p class="tpl-tplpreview__note">
          {{ view === 'owner' ? '创作者视角：按钮按真实权限渲染，点击不会写入数据库' : '访客视角：只读展示' }}
        </p>
      </section>
    </div>
  </Teleport>
</template>

<style scoped src="../styles/dialog-base.css"></style>
<style scoped src="../styles/tpl-preview.css"></style>
<style scoped>
.tpl-tplpreview__note {
  margin: 0;
  padding: 9px 22px 12px;
  border-top: 1px solid var(--mauth-border);
  color: var(--mauth-text-mid);
  font-size: 11.5px;
}
</style>

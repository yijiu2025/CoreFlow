<script setup lang="ts">
/**
 * 模板管理 · 积木预览弹窗
 *
 * 从 `standard/templates/index.vue` 拆出：按积木契约（`sampleValues` JSON 或
 * fileSlots/fieldSchema 派生）造一份与详情页同构的 `ItemViewContext`，直接喂给
 * 真实 Vue 展示组件 `:ctx` 渲染，不写库、不发请求、组件内无预览特判。
 *
 * 标题栏可切换「创作者视角 / 访客视角」：
 *   · 创作者视角（默认）：`permissions.owned=true` + 写/删权限码，操作按钮（如文件删除）
 *     按真实逻辑渲染，但所有动作都是空操作，不写库；
 *   · 访客视角：只读展示，操作入口隐藏。
 * 没有 Vue 组件的积木显示空态提示。
 *
 * @author yijiu2025
 * @since 2026-12-17
 */
import { computed, defineAsyncComponent, ref, type Component } from 'vue';
import BlockIcon from '@/components/BlockIcon.vue';
import { getBlockComponent } from '@/blocks';
import { buildBlockPreviewContext, type PreviewView } from '@/utils/template-preview-context';
import { onMaskClick, onMaskPointerDown } from '@/utils/useTemplateDialogs';
import type { VaultBlock } from '@/api/types';

/* ── 1. Props & Emits ────────────────────────────────────────────────── */

const props = defineProps<{
  /** 正在预览的积木（可能为 null，遮罩关闭期间） */
  block: VaultBlock | null;
}>();

const emit = defineEmits<{
  (e: 'close'): void;
}>();

/* ── 2. 预览派生 ─────────────────────────────────────────────────────── */

/** 预览视角：默认创作者视角（能渲染出管理按钮），可切换访客视角 */
const view = ref<PreviewView>('owner');

/** 积木有可渲染的 Vue 展示组件 */
const hasVue = computed(() => {
  const code = props.block?.code;
  return !!code && !!getBlockComponent(code);
});

/** 真实展示组件（按需异步加载） */
const component = computed<Component | null>(() => {
  const code = props.block?.code;
  if (!code) return null;
  const loader = getBlockComponent(code);
  return loader ? defineAsyncComponent(loader as () => Promise<never>) : null;
});

/** 与详情页同构的预览上下文：JSON 样例数据填充假条目，组件按真实逻辑渲染 */
const previewCtx = computed(() => (props.block ? buildBlockPreviewContext(props.block, { view: view.value }) : null));
</script>

<template>
  <Teleport to="body">
    <div class="tpl-mask" @pointerdown="onMaskPointerDown" @click="onMaskClick($event, () => emit('close'))">
      <section class="panel tpl-dialog tpl-previewdialog" role="dialog" aria-modal="true" aria-label="积木预览">
        <header class="tpl-dialog__head">
          <div>
            <h2>积木预览 · {{ block?.name || '未命名' }}</h2>
            <p class="faint">{{ block?.code }} · 下面是这块积木在内容里真实渲染出来的样子</p>
          </div>
          <div class="tpl-dialog__head-actions">
            <div class="tpl-dialog__tabs" role="tablist" aria-label="预览视角">
              <button
                class="tpl-tab"
                :class="{ 'tpl-tab--on': view === 'owner' }"
                type="button"
                role="tab"
                :aria-selected="view === 'owner'"
                title="按创作者本人视角渲染，显示编辑 / 删除等操作入口（点击不写库）"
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
        <template v-if="hasVue">
          <div class="tpl-previewdialog__body tpl-previewdialog__body--vue">
            <!-- 与详情页 `section.panel.extrablock` 同构：外层 .panel 提供白底 / 边框 / 圆角 / 阴影，
                 积木组件本身不带外框；缺了这一层预览就只剩背景色、没有卡片边框 -->
            <section v-if="component && previewCtx" class="panel tpl-previewdialog__card">
              <component :is="component" :ctx="previewCtx" />
            </section>
            <p v-else class="tpl-empty">组件加载失败。</p>
          </div>
        </template>
        <div v-else class="tpl-previewdialog__body">
          <p class="tpl-empty">这块积木还没有 Vue 展示组件，无法预览渲染效果。</p>
        </div>
        <p class="tpl-previewdialog__note">
          {{ view === 'owner' ? '创作者视角：按钮按真实权限渲染，点击不会写入数据库' : '访客视角：只读展示' }}
        </p>
      </section>
    </div>
  </Teleport>
</template>

<style scoped src="../styles/dialog-base.css"></style>
<style scoped>
.tpl-previewdialog__note {
  margin: 0;
  padding: 9px 22px 12px;
  border-top: 1px solid var(--mauth-border);
  color: var(--mauth-text-mid);
  font-size: 11.5px;
}
</style>

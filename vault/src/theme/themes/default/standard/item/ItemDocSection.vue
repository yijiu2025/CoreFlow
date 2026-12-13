<script setup lang="ts">
/**
 * 条目详情 · Markdown 文档板块
 *
 * 从 standard/item/index.vue 拆出：仅当模板启用 doc 板块时渲染；
 * 阅读态显示安全 HTML，编辑态提供源码 + 实时预览双栏。
 * 所有状态经 ctx 注入，行为与拆分前一致。
 *
 * @author yijiu2025
 * @since 2026-12-12
 */
import type { ItemViewContext } from '@/theme/views/item';

const props = defineProps<{ ctx: ItemViewContext }>();
const {
  docEnabled,
  canEdit,
  previewMode,
  docEditing,
  docMd,
  startDocEdit,
  docDraft,
  docDraftHtml,
  docError,
  docSaving,
  cancelDocEdit,
  saveDoc,
  docHtml
} = props.ctx;
</script>

<template>
  <section v-if="docEnabled" class="panel docsec" :style="{ order: 45 }">
    <header class="docsec__head">
      <span class="docsec__title">文档</span>
      <span class="docsec__acts">
        <template v-if="canEdit && !previewMode && !docEditing">
          <button class="btn btn--ghost btn--sm" type="button" @click="startDocEdit">
            {{ docMd ? '编辑文档' : '写文档' }}
          </button>
        </template>
      </span>
    </header>

    <template v-if="docEditing">
      <div class="docsec__split">
        <div class="docsec__pane">
          <label class="docsec__label" for="item-doc-src">Markdown 源码</label>
          <textarea
            id="item-doc-src"
            v-model="docDraft"
            class="input docsec__area"
            spellcheck="false"
            placeholder="# 标题&#10;&#10;- 列表项&#10;&#10;支持 **粗体** / `代码` / 表格 / 引用 / 代码块"
          ></textarea>
        </div>
        <div class="docsec__pane">
          <span class="docsec__label">实时预览</span>
          <div v-if="docDraftHtml" class="md-body docsec__prev" v-html="docDraftHtml"></div>
          <div v-else class="docsec__placeholder">开始输入，右侧实时渲染</div>
        </div>
      </div>
      <p v-if="docError" class="docsec__err">{{ docError }}</p>
      <div class="docsec__foot">
        <span class="docsec__hint">支持标题 / 列表 / 代码块 / 表格 / 引用 / 粗斜体 / 链接；图片走外链</span>
        <span class="docsec__btns">
          <button class="btn btn--ghost btn--sm" type="button" :disabled="docSaving" @click="cancelDocEdit">
            取消
          </button>
          <button class="btn btn--primary btn--sm" type="button" :disabled="docSaving" @click="saveDoc">
            {{ docSaving ? '保存中…' : '保存文档' }}
          </button>
        </span>
      </div>
    </template>

    <template v-else>
      <div v-if="docHtml" class="md-body docsec__body" v-html="docHtml"></div>
      <p v-else-if="canEdit && !previewMode" class="docsec__empty">
        还没有文档。点右上角「写文档」开始记录，内容会随条目一起保存。
      </p>
    </template>
  </section>
</template>

<style scoped src="./styles/index.css"></style>

<script setup lang="ts">
/**
 * 库浏览 · 结果区（表头工具条 + 错误 / 骨架 / 空态 + 画廊 + 分页）
 *
 * 从 `standard/library/index.vue` 拆出。画廊格子交给 `GalleryTile`（每格独立
 * 维护封面裂图状态），表头图标与交互逻辑保留在这里 —— 本组件只管渲染，动作
 * 通过 ctx 和 `gallery` API 传入，自己不请求、不碰路由。
 *
 * @author yijiu2025
 * @since 2026-12-17
 */
import type { LibraryCard, LibraryViewContext } from '@/theme/views/library';
import type { GalleryCollectionItem } from '../types';
import type { LibraryGalleryApi } from '../useLibraryGallery';
import GalleryTile from './GalleryTile.vue';

/* ── 1. Props & Context ──────────────────────────────────────────────── */

const props = withDefaults(
  defineProps<{
    /** 库浏览版式上下文 */
    ctx: LibraryViewContext;
    /** 画廊派生与层级转场 */
    gallery: LibraryGalleryApi;
    /** 手机端版式：表头折行并显示「筛选」按钮 */
    mobile?: boolean;
  }>(),
  { mobile: false }
);

const emit = defineEmits<{
  /** 手机端：点「筛选」打开侧栏抽屉 */
  (e: 'open-filters'): void;
  /** 条目卡片右键：打开封面菜单 */
  (e: 'item-menu', event: MouseEvent, card: LibraryCard): void;
  /** 集合入口右键：打开集合菜单 */
  (e: 'collection-menu', event: MouseEvent, item: GalleryCollectionItem): void;
}>();

const {
  q,
  unfiled,
  crumb,
  loading,
  error,
  submitSearch,
  selectFeatured,
  selectCollection,
  setPage,
  openItem,
  goCreate,
  refresh,
  copyPublicId,
  total,
  page,
  pageCount
} = props.ctx;

const { galleryAnim, galleryKey, galleryItems, canGoBack, goBack, drillCollection } = props.gallery;
</script>

<template>
  <section class="lib__results panel">
    <div class="lib__head" :class="{ 'lib__head--mobile': mobile }">
      <button class="lib__back" type="button" :disabled="!canGoBack" title="返回上一级画廊" @click="goBack">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="m14.5 5.5-6 6.5 6 6.5" />
        </svg>
        <span>返回</span>
      </button>

      <nav class="lib__trail" aria-label="当前位置">
        <button
          v-if="unfiled"
          class="lib__trail-node lib__trail-node--on"
          type="button"
          title="返回精选"
          @click="selectFeatured"
        >
          未归类
        </button>
        <template v-else-if="crumb.length">
          <template v-for="(node, index) in crumb" :key="node.id">
            <svg v-if="index > 0" class="lib__trail-arrow" viewBox="0 0 24 24" aria-hidden="true">
              <path d="m9.5 5 7 7-7 7" />
            </svg>
            <button
              class="lib__trail-node"
              :class="{ 'lib__trail-node--on': node.current }"
              type="button"
              @click="selectCollection(node.id)"
            >
              {{ node.name }}
            </button>
          </template>
        </template>
        <button v-else class="lib__trail-node lib__trail-node--on" type="button" @click="selectFeatured">精选</button>
      </nav>

      <button
        v-if="mobile"
        class="btn btn--ghost btn--sm lib__filter-toggle"
        type="button"
        @click="emit('open-filters')"
      >
        筛选
      </button>

      <form class="lib__search" role="search" @submit.prevent="submitSearch">
        <svg
          class="lib__search-icon"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.9"
          stroke-linecap="round"
          aria-hidden="true"
        >
          <circle cx="11" cy="11" r="6.4" />
          <path d="m16 16 4.4 4.4" />
        </svg>
        <input v-model="q" class="lib__search-input" type="search" placeholder="搜标题 / 介绍 / 标签" />
        <button class="lib__search-btn" type="submit" title="搜索（回车）">搜索</button>
      </form>

      <button class="lib__refresh" type="button" :disabled="loading" @click="refresh">
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M20 12a8 8 0 1 1-2.6-5.9" />
          <path d="M20 4v4.6h-4.6" />
        </svg>
      </button>
    </div>

    <div v-if="error" class="empty lib__empty">
      <strong>{{ error }}</strong>
      <button class="btn btn--ghost btn--sm" type="button" :disabled="loading" @click="refresh">重试</button>
    </div>

    <div v-if="!error && loading && !galleryItems.length" class="lib__grid" :class="{ 'lib__grid--mobile': mobile }">
      <div v-for="n in 12" :key="n" class="panel lib__skeleton">
        <div class="lib__skeleton-cover"></div>
        <div class="lib__skeleton-line"></div>
        <div class="lib__skeleton-line lib__skeleton-line--short"></div>
      </div>
    </div>

    <div v-else-if="!error && !galleryItems.length" class="empty lib__empty">
      <strong>这个口径下没有条目</strong>
      <button class="btn btn--ghost btn--sm" type="button" @click="goCreate">上传第一条</button>
    </div>

    <template v-else-if="!error">
      <div
        :key="galleryKey"
        class="lib__grid lib__gallery"
        :class="[galleryAnim ? `lib__gallery--${galleryAnim}` : '', { 'lib__grid--mobile': mobile }]"
      >
        <GalleryTile
          v-for="item in galleryItems"
          :key="item.key"
          :item="item"
          :ctx="ctx"
          @drill="drillCollection"
          @open="openItem"
          @copy="copyPublicId"
          @item-menu="(event, card) => emit('item-menu', event, card)"
          @collection-menu="(event, item) => emit('collection-menu', event, item)"
        />
      </div>

      <!-- ③ 分页 / 总数：总数任何时候都显示；只有真的多页时才出翻页按钮。 -->
      <div class="lib__pager">
        <button
          v-if="pageCount > 1"
          class="btn btn--sm"
          type="button"
          :disabled="page <= 1 || loading"
          @click="setPage(page - 1)"
        >
          上一页
        </button>
        <span class="muted">
          共 {{ total }} 条<template v-if="pageCount > 1"> · 第 {{ page }} / {{ pageCount }} 页</template>
        </span>
        <button
          v-if="pageCount > 1"
          class="btn btn--sm"
          type="button"
          :disabled="page >= pageCount || loading"
          @click="setPage(page + 1)"
        >
          下一页
        </button>
      </div>
    </template>
  </section>
</template>

<style scoped src="../styles/results.css"></style>

<script setup lang="ts">
/**
 * 库浏览 · 版式（桌面端）
 *
 * 本文件只负责装配：`useLibraryGallery` 管画廊派生、`useLibraryOverlays` 管
 * 右键菜单与弹窗开关，侧栏 / 结果区 / 菜单 / 弹窗各自独立成组件，本文件只把
 * 事件与开关接起来。不含任何手机端规则 —— 手机端在 `mobile/library/index.vue`。
 *
 * 浮层（菜单 / 弹窗）各自 Teleport 到 body：结果卡 `overflow` 会裁掉子元素，
 * 令牌挂在 documentElement 上所以 `--mauth-*` 依旧生效。
 *
 * @author yijiu2025
 * @since 2026-12-07
 */
import { computed } from 'vue';
import type { LibraryCard, LibraryViewContext } from '@/theme/views/library';
import type { GalleryCollectionItem } from './types';
import { useLibraryGallery } from './useLibraryGallery';
import { useLibraryOverlays } from './useLibraryOverlays';
import LibrarySidebar from './components/LibrarySidebar.vue';
import LibraryResults from './components/LibraryResults.vue';
import LibraryItemMenu from './components/LibraryItemMenu.vue';
import LibraryCollectionMenu from './components/LibraryCollectionMenu.vue';
import LibraryEditCollectionDialog from './components/LibraryEditCollectionDialog.vue';
import LibraryCoverDialog from './components/LibraryCoverDialog.vue';
import LibraryItemCoverDialog from './components/LibraryItemCoverDialog.vue';

/* ── 1. Props & Context ──────────────────────────────────────────────── */

const props = defineProps<{ ctx: LibraryViewContext }>();

const gallery = useLibraryGallery(props.ctx);
const overlays = useLibraryOverlays(props.ctx);

const { allRow, rootRows, collectionCount, pathIds, childrenOf } = gallery;
const {
  itemMenu,
  collectionMenu,
  editingCollection,
  coverEditing,
  itemCoverEditing,
  openItemMenu,
  openCollectionMenu,
  closeEdit,
  menuEditCollection,
  menuEditCover,
  closeCoverEditor,
  closeItemCoverEditor,
  closeItemMenu,
  menuOpenItem,
  menuCopyId,
  menuEditItemCover
} = overlays;

/** 属性透传给子组件便利：模板里不写 props.ctx */
const ctx = computed(() => props.ctx);

function onItemMenu(event: MouseEvent, card: LibraryCard): void {
  openItemMenu(event, card);
}

function onCollectionMenu(event: MouseEvent, item: GalleryCollectionItem): void {
  openCollectionMenu(event, item);
}
</script>

<template>
  <div class="lib" data-mauth-view="default">
    <div class="lib__body">
      <LibrarySidebar
        :ctx="ctx"
        :all-row="allRow"
        :root-rows="rootRows"
        :collection-count="collectionCount"
        :path-ids="pathIds"
        :children-of="childrenOf"
      />
      <LibraryResults :ctx="ctx" :gallery="gallery" @item-menu="onItemMenu" @collection-menu="onCollectionMenu" />
    </div>

    <LibraryCollectionMenu :menu="collectionMenu" @edit-cover="menuEditCover" @edit-collection="menuEditCollection" />

    <LibraryEditCollectionDialog
      v-if="editingCollection"
      :target="editingCollection"
      :ctx="ctx"
      @close="closeEdit"
      @saved="closeEdit"
    />

    <LibraryCoverDialog
      v-if="coverEditing"
      :target="coverEditing"
      :ctx="ctx"
      @close="closeCoverEditor"
      @saved="closeCoverEditor"
    />

    <LibraryItemCoverDialog
      v-if="itemCoverEditing"
      :target="itemCoverEditing"
      :ctx="ctx"
      @close="closeItemCoverEditor"
      @saved="closeItemCoverEditor"
    />

    <LibraryItemMenu
      :menu="itemMenu"
      :ctx="ctx"
      @edit-cover="menuEditItemCover"
      @open="menuOpenItem"
      @copy="menuCopyId"
    />
  </div>
</template>

<style scoped src="./styles/base.css"></style>

<script setup lang="ts">
/**
 * 库浏览 · 版式（手机端）
 *
 * 手机端不再是桌面版式的媒体查询变体：侧栏在窄屏改成底部抽屉（`filtersOpen`
 * 控制显隐 + 遮罩），结果区表头折行并在行首提供「筛选」按钮；画廊复用
 * `standard/library/components` 里的同一套子组件，只通过 `mobile` 属性切换布局。
 *
 * 筛选抽屉（侧栏 + 遮罩）单独成组件 `./components/MobileFilterDrawer.vue`，
 * 本文件只持有开合状态并转发「打开 / 关闭」事件。
 *
 * 设备目录必须存在（`<ThemeView :device>` 按 `<包>/<设备>/<页>/index.vue` 查找），
 * 本文件即该设备下的正式版式。
 *
 * @author yijiu2025
 * @since 2026-12-17
 */
import { computed, ref } from 'vue';
import type { LibraryCard, LibraryViewContext } from '@/theme/views/library';
import type { GalleryCollectionItem } from '../../standard/library/types';
import { useLibraryGallery } from '../../standard/library/useLibraryGallery';
import { useLibraryOverlays } from '../../standard/library/useLibraryOverlays';
import LibraryResults from '../../standard/library/components/LibraryResults.vue';
import LibraryItemMenu from '../../standard/library/components/LibraryItemMenu.vue';
import LibraryCollectionMenu from '../../standard/library/components/LibraryCollectionMenu.vue';
import LibraryEditCollectionDialog from '../../standard/library/components/LibraryEditCollectionDialog.vue';
import LibraryCoverDialog from '../../standard/library/components/LibraryCoverDialog.vue';
import LibraryItemCoverDialog from '../../standard/library/components/LibraryItemCoverDialog.vue';
import MobileFilterDrawer from './components/MobileFilterDrawer.vue';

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
  menuOpenItem,
  menuCopyId,
  menuEditItemCover
} = overlays;

/** 模板里直接读 props.ctx 的别名 */
const ctx = computed(() => props.ctx);

/* ── 2. 抽屉开关（手机端专属） ───────────────────────────────────────── */

/** 筛选抽屉是否展开 */
const filtersOpen = ref(false);

/** 点「筛选」打开抽屉 */
function openFilters(): void {
  filtersOpen.value = true;
}

/** 关抽屉（收起按钮 / 收口按钮 / 遮罩） */
function closeFilters(): void {
  filtersOpen.value = false;
}

/* ── 3. 浮层转发 ─────────────────────────────────────────────────────── */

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
      <MobileFilterDrawer
        :ctx="ctx"
        :all-row="allRow"
        :root-rows="rootRows"
        :collection-count="collectionCount"
        :path-ids="pathIds"
        :children-of="childrenOf"
        :open="filtersOpen"
        @close="closeFilters"
      />

      <LibraryResults
        :ctx="ctx"
        :gallery="gallery"
        :mobile="true"
        @open-filters="openFilters"
        @item-menu="onItemMenu"
        @collection-menu="onCollectionMenu"
      />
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

<style scoped src="./styles/index.css"></style>

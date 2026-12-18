<script setup lang="ts">
/**
 * 库浏览 · 手机端筛选抽屉（抽屉化侧栏 + 遮罩）
 *
 * 手机端版式把侧栏改成从底部滑出的抽屉，抽屉本身与遮罩只负责渲染，
 * 开合状态由父级页面（`mobile/library/index.vue`）持有；关闭动作统一
 * 通过 `close` 事件向上抛出。样式集中在 `styles/drawer.css`，只作用于
 * 抽屉里的侧栏与遮罩，不影响桌面端侧栏。
 *
 * @author yijiu2025
 * @since 2026-12-17
 */
import type { LibraryTreeRow, LibraryViewContext } from '@/theme/views/library';
import LibrarySidebar from '../../../standard/library/components/LibrarySidebar.vue';

/* ── 1. Props & Emits ────────────────────────────────────────────────── */

const props = defineProps<{
  /** 库浏览版式上下文 */
  ctx: LibraryViewContext;
  /** 侧栏首行「精选」 */
  allRow: LibraryTreeRow | undefined;
  /** 一级集合（depth 0） */
  rootRows: LibraryTreeRow[];
  /** 集合总数（导航行计数） */
  collectionCount: number;
  /** 当前选中集合的祖先链 id（决定哪一支展开） */
  pathIds: Set<number>;
  /** 取某集合的直接子集合 */
  childrenOf: (id: number) => LibraryTreeRow[];
  /** 抽屉是否展开 */
  open: boolean;
}>();

const emit = defineEmits<{
  /** 点遮罩或抽屉里的收起按钮：关闭抽屉 */
  (e: 'close'): void;
}>();
</script>

<template>
  <LibrarySidebar
    :ctx="props.ctx"
    :all-row="props.allRow"
    :root-rows="props.rootRows"
    :collection-count="props.collectionCount"
    :path-ids="props.pathIds"
    :children-of="props.childrenOf"
    :drawer="true"
    :class="{ 'lib__side--drawer-open': props.open }"
    @close="emit('close')"
  />

  <!-- 抽屉遮罩：点它关闭抽屉 -->
  <button v-if="props.open" class="lib__mask" type="button" aria-label="关闭筛选" @click="emit('close')"></button>
</template>

<style scoped src="../styles/drawer.css"></style>

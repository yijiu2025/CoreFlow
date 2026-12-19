<script setup lang="ts">
/**
 * 库浏览 · 侧栏（视图导航 + 一级集合树 + 新建入库 CTA）
 *
 * 从 `standard/library/index.vue` 拆出：桌面端是吸顶侧栏，手机端版式把它塞进
 * 底部抽屉时传 `drawer`（显示抽屉头与收口按钮）。内容只渲染 `ctx` 的结论与
 * 会话态，不请求、不碰路由。
 *
 * @author yijiu2025
 * @since 2026-12-17
 */
import type { LibraryTreeRow, LibraryViewContext } from '@/theme/views/library';

/* ── 1. Props & Context ──────────────────────────────────────────────── */

const props = withDefaults(
  defineProps<{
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
    /** 是否在手机抽屉里（显示抽屉头 / 收口按钮） */
    drawer?: boolean;
  }>(),
  { drawer: false }
);

const emit = defineEmits<{
  /** 点抽屉「收起」/「看 N 条结果」：关闭抽屉 */
  (e: 'close'): void;
}>();

const {
  selectFeatured,
  selectCollection,
  selectUnfiled,
  resetFilters,
  goCollections,
  canManageCollections,
  goCreate,
  unfiled,
  unfiledCount,
  total
} = props.ctx;
</script>

<template>
  <aside class="lib__side panel" :class="{ 'lib__side--drawer': drawer }" aria-label="导航视图">
    <div v-if="drawer" class="lib__drawer-head">
      <strong>导航视图</strong>
      <button class="btn btn--ghost" type="button" @click="emit('close')">收起</button>
    </div>

    <div class="lib__side-head">
      <span class="lib__side-title">导航视图</span>
    </div>

    <nav class="lib__nav" aria-label="视图">
      <button class="lib__nav-row lib__nav-row--on" type="button" @click="resetFilters">
        <svg
          class="lib__nav-icon"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.7"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M4.5 4.5h6v6h-6z M13.5 4.5h6v6h-6z M4.5 13.5h6v6h-6z M13.5 13.5h6v6h-6z" />
        </svg>
        <span class="lib__nav-name">库浏览</span>
      </button>

      <button v-if="canManageCollections" class="lib__nav-row" type="button" @click="goCollections">
        <svg
          class="lib__nav-icon"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.7"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M9.5 3.5h5v4h-5z M3.5 16.5h5v4h-5z M15.5 16.5h5v4h-5z M12 7.5v3 M6 16.5v-3h12v3" />
        </svg>
        <span class="lib__nav-name">集合树管理</span>
        <span class="lib__nav-n">{{ collectionCount }}</span>
      </button>
    </nav>

    <section class="lib__group">
      <div class="lib__group-head">
        <span>一级集合</span>
      </div>

      <div class="lib__rows">
        <button class="lib__row" :class="{ 'lib__row--on': allRow?.active }" type="button" @click="selectFeatured">
          <svg
            class="lib__row-icon"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.7"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M3.5 6.5h17v13h-17z M3.5 10.5h17 M7 6.5v4" />
          </svg>
          <span class="lib__row-name">精选</span>
          <span class="lib__row-n">{{ allRow?.count ?? 0 }}</span>
        </button>

        <div v-for="row in rootRows" :key="row.id ?? 0" class="lib__row-group">
          <button
            class="lib__row"
            :class="{ 'lib__row--on': row.active }"
            type="button"
            @click="selectCollection(row.id)"
          >
            <svg
              class="lib__row-icon"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.7"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path
                d="M3.5 7.2A1.7 1.7 0 0 1 5.2 5.5h4l1.8 2.3h7.8a1.7 1.7 0 0 1 1.7 1.7v9.3a1.7 1.7 0 0 1-1.7 1.7H5.2a1.7 1.7 0 0 1-1.7-1.7z"
              />
            </svg>
            <span class="lib__row-name">{{ row.name }}</span>
            <span class="lib__row-n">{{ row.count }}</span>
          </button>

          <template v-if="pathIds.has(row.id as number)">
            <button
              v-for="child in childrenOf(row.id as number)"
              :key="child.id ?? 0"
              class="lib__row lib__row--sub"
              :class="{ 'lib__row--on': child.active }"
              type="button"
              @click="selectCollection(child.id)"
            >
              <span class="lib__row-name">{{ child.name }}</span>
              <span class="lib__row-n">{{ child.count }}</span>
            </button>
          </template>
        </div>

        <button class="lib__row" :class="{ 'lib__row--on': unfiled }" type="button" @click="selectUnfiled">
          <svg
            class="lib__row-icon"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.7"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path
              d="M3.5 7.2A1.7 1.7 0 0 1 5.2 5.5h4l1.8 2.3h7.8a1.7 1.7 0 0 1 1.7 1.7v9.3a1.7 1.7 0 0 1-1.7 1.7H5.2a1.7 1.7 0 0 1-1.7-1.7z"
            />
            <path d="M9.5 13.6h5" />
          </svg>
          <span class="lib__row-name">未归类</span>
          <span class="lib__row-n">{{ unfiledCount ?? '—' }}</span>
        </button>
      </div>
    </section>

    <button class="lib__cta" type="button" @click="goCreate">
      <span class="lib__cta-plus" aria-hidden="true">+</span>
      新建入库
    </button>

    <!-- 手机端抽屉的收口按钮 -->
    <button v-if="drawer" class="btn btn--primary lib__drawer-apply" type="button" @click="emit('close')">
      看 {{ total }} 条结果
    </button>
  </aside>
</template>

<style scoped src="../styles/sidebar.css"></style>

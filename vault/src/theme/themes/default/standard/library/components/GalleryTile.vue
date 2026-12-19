<script setup lang="ts">
/**
 * 库浏览 · 画廊格子（集合入口 / 条目卡片两态）
 *
 * 从 `standard/library/index.vue` 拆出：同一个画廊位置渲染集合入口（点击下钻）
 * 或条目卡片（点击开详情，右键换封面）。两者外观同构（方形封面 + 名称 + 计数），
 * 但动作与封面形态不同，所以在一个组件里按 `item.type` 分支。
 *
 * 封面加载失败只在本地记（`broken`）：只影响本格子的占位回落，不进 ctx。
 *
 * @author yijiu2025
 * @since 2026-12-17
 */
import { ref } from 'vue';
import type { LibraryCard, LibraryViewContext } from '@/theme/views/library';
import { coverImageStyle } from '@/utils/cover-editor';
import type { GalleryCollectionItem, GalleryItem } from '../types';

/* ── 1. Props & Context ──────────────────────────────────────────────── */

const props = defineProps<{
  /** 格子数据（集合入口或条目卡片） */
  item: GalleryItem;
  /** 库浏览版式上下文（条目卡片复制 publicId 等动作） */
  ctx: LibraryViewContext;
}>();

const emit = defineEmits<{
  /** 集合入口：下钻到该集合 */
  (e: 'drill', id: number): void;
  /** 条目卡片：打开详情 */
  (e: 'open', publicId: string): void;
  /** 条目卡片：复制 publicId */
  (e: 'copy', publicId: string): void;
  /** 条目卡片右键：打开封面菜单 */
  (e: 'item-menu', event: MouseEvent, card: LibraryCard): void;
  /** 集合入口右键：打开集合菜单 */
  (e: 'collection-menu', event: MouseEvent, item: GalleryCollectionItem): void;
}>();

const { copiedId, replacingCover } = props.ctx;

/* ── 2. 本地展示状态 ─────────────────────────────────────────────────── */

/** 封面加载失败的图片地址（开口回落首字占位） */
const broken = ref<Set<string>>(new Set());

/* ── 3. 辅助函数 ─────────────────────────────────────────────────────── */

/**
 * 条目封面 URL 是否仍可显示（未失败过）
 *
 * @param url 条目封面地址（可空）
 * @returns 是否画 `<img>`
 */
function showCover(url: string | null): boolean {
  return Boolean(url) && !broken.value.has(url as string);
}

/**
 * 记录封面加载失败（Set 替换触发响应式）
 *
 * @param url 失败的地址
 * @returns 无
 */
function markBroken(url: string): void {
  const next = new Set(broken.value);
  next.add(url);
  broken.value = next;
}

/**
 * 条目卡片封面背景样式（`cardBg` 容器已收敛成合法 CSS）
 *
 * @param card 卡片数据
 * @returns 内联样式对象
 */
function coverStyle(card: LibraryCard): Record<string, string> {
  return card.cardBg ? { background: card.cardBg } : {};
}

/**
 * 条目格子是否需要流光占位背景
 *
 * 只有完全没有任何封面形态（自定义背景 / 动态 HTML / 动效兜底 / 图片）时才画；
 * 有封面时再画会在透明图或加载过程中从封面底下透出动画光斑。
 *
 * @param card 卡片数据
 * @returns 是否渲染 `.lib__tile-flow`
 */
function showFlow(card: LibraryCard): boolean {
  return !card.cardBg && !card.animatedSrc && !card.animatedCover && !showCover(card.coverUrl);
}
</script>

<template>
  <!-- 集合入口格子：代码生成的动态流光背景 + 四宫格图标，点它下钻 -->
  <article
    v-if="item.type === 'collection'"
    class="lib__tile lib__tile--collection"
    role="button"
    tabindex="0"
    :aria-label="`进入集合 ${item.name}`"
    @click="emit('drill', item.id)"
    @contextmenu.prevent="emit('collection-menu', $event, item)"
    @keydown.enter.prevent="emit('drill', item.id)"
    @keydown.space.prevent="emit('drill', item.id)"
  >
    <div class="lib__tile-art">
      <!-- 流光背景只在「没有封面」的占位态出现：有封面（图片 / HTML）时不再渲染，
           否则透明封面或在加载中时会从封面底下透出动画光斑。 -->
      <span v-if="!item.cover" class="lib__tile-flow" aria-hidden="true"></span>
      <!-- 集合封面：按显式 coverType 渲染（html → iframe；url → <img>；image/空但有 cover → <img>）。
           旧数据 coverType 为空时按 cover 首字符兜底（以 < 开头视作 HTML）。
           iframe sandbox 只给 allow-scripts —— 动效照跑，但拿不到父页 cookie/DOM。 -->
      <template v-if="item.coverType === 'html' || (!item.coverType && String(item.cover || '').startsWith('<'))">
        <iframe
          class="lib__tile-collection-cover"
          :srcdoc="item.cover"
          sandbox="allow-scripts"
          tabindex="-1"
          aria-hidden="true"
        ></iframe>
      </template>
      <img
        v-else-if="item.cover"
        class="lib__tile-collection-cover"
        :style="coverImageStyle(item.coverPosition)"
        :src="item.cover"
        :alt="item.name"
        loading="lazy"
      />
      <span v-else class="lib__tile-icon" aria-hidden="true">
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.7"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <rect x="3.5" y="3.5" width="7" height="7" rx="1.4" />
          <rect x="13.5" y="3.5" width="7" height="7" rx="1.4" />
          <rect x="3.5" y="13.5" width="7" height="7" rx="1.4" />
          <rect x="13.5" y="13.5" width="7" height="7" rx="1.4" stroke-dasharray="2 1.6" />
        </svg>
      </span>
      <span class="lib__tile-n">{{ item.count }}</span>
    </div>
    <div class="lib__tile-meta">
      <strong class="lib__tile-name">{{ item.name }}</strong>
      <span class="lib__tile-sub">{{ item.count }} 条内容</span>
    </div>
  </article>

  <!-- 条目格子：封面 / 首字 + 动态流光，点它开详情；右键可换封面 -->
  <article
    v-else
    class="lib__tile lib__tile--leaf"
    :class="{ 'lib__tile--busy': replacingCover === item.card.publicId }"
    @contextmenu.prevent="emit('item-menu', $event, item.card)"
  >
    <button
      class="lib__tile-art"
      :style="coverStyle(item.card)"
      type="button"
      @click="emit('open', item.card.publicId)"
    >
      <span v-if="showFlow(item.card)" class="lib__tile-flow" aria-hidden="true"></span>
      <template v-if="!item.card.cardBg">
        <!-- 动态封面：iframe 直连文件接口（?inline=1），浏览器自己流式加载 + 缓存。
             sandbox 只给 allow-scripts：动效照跑，但脚本拿不到父页 cookie/DOM。 -->
        <iframe
          v-if="item.card.animatedSrc"
          class="lib__tile-html"
          :src="item.card.animatedSrc"
          sandbox="allow-scripts"
          loading="lazy"
          tabindex="-1"
          aria-hidden="true"
        ></iframe>
        <!-- 动效条目兜底：小格子里循环播放代码生成的迷你封面流，不用 GIF -->
        <div v-else-if="item.card.animatedCover" class="lib__miniflow" aria-hidden="true">
          <span class="lib__miniflow-card"></span>
          <span class="lib__miniflow-card"></span>
          <span class="lib__miniflow-card"></span>
          <span class="lib__miniflow-card"></span>
          <span class="lib__miniflow-card"></span>
        </div>
        <img
          v-else-if="showCover(item.card.coverUrl)"
          :src="item.card.coverUrl as string"
          :style="coverImageStyle(item.card.coverPosition)"
          :alt="item.card.title"
          loading="lazy"
          @error="markBroken(item.card.coverUrl as string)"
        />
        <span v-else class="lib__tile-ph" aria-hidden="true">{{ (item.card.title || '藏').slice(0, 1) }}</span>
      </template>
      <span v-if="item.card.kindName" class="lib__tile-kind">{{ item.card.kindName }}</span>
    </button>
    <div class="lib__tile-meta">
      <strong class="lib__tile-name">{{ item.card.title }}</strong>
      <button class="lib__tile-copy" type="button" @click="emit('copy', item.card.publicId)">
        {{ copiedId === item.card.publicId ? '已复制' : '复制' }}
      </button>
    </div>
  </article>
</template>

<style scoped src="../styles/tile.css"></style>

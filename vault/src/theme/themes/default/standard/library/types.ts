/**
 * 库浏览版式的本地类型（画廊项与浮层目标）
 *
 * 页面契约（`LibraryViewContext` / `LibraryCard`）定义在 `@/theme/views/library`；
 * 这里只收「版式内部组件之间传递」的形状，避免各子组件各写一份。
 *
 * @author yijiu2025
 * @since 2026-12-17
 */
import type { LibraryCard } from '@/theme/views/library';

/** 当前层的一个集合入口（由 `useLibraryGallery` 从 ctx.tree/crumb 派生） */
export interface GalleryCollectionItem {
  type: 'collection';
  key: string;
  id: number;
  name: string;
  count: number;
  depth: number;
  cover: string;
  /** 封面类型（'' = 未设置 | image | url | html） */
  coverType: string;
  /** 封面显示位置（CSS `object-position`；仅图片型封面生效） */
  coverPosition: string;
  docMd: string;
}

/** 画廊里的一张条目卡片 */
export interface GalleryLeafItem {
  type: 'leaf';
  key: string;
  card: LibraryCard;
}

/** 画廊格子（同构：当前层要么全是集合入口，要么全是条目） */
export type GalleryItem = GalleryCollectionItem | GalleryLeafItem;

/** 条目卡片右键菜单的位置目标 */
export interface LibraryItemMenuTarget {
  publicId: string;
  title: string;
  x: number;
  y: number;
}

/** 集合卡片右键菜单的位置目标（封面 / 说明随目标快照带过去） */
export interface LibraryCollectionMenuTarget {
  id: number;
  name: string;
  docMd: string;
  cover: string;
  /** 封面显示位置（CSS `object-position`；仅图片型封面生效） */
  coverPosition: string;
  x: number;
  y: number;
}

/** 条目「更换封面」弹窗目标快照（打开瞬间从服务端读回当前封面） */
export interface ItemCoverEditingTarget {
  publicId: string;
  title: string;
  /** 自包含 HTML 源码（空 = 无） */
  html: string;
  /** 图片地址（空 = 无） */
  url: string;
  /** 封面显示位置（CSS `object-position`，如 `"50% 50%"`） */
  position: string;
}

/** `<LibraryOverlays>` 对外暴露的打开入口 */
export interface LibraryOverlaysExpose {
  openItemMenu(event: MouseEvent, card: LibraryCard): void;
  openCollectionMenu(event: MouseEvent, item: GalleryCollectionItem): void;
}

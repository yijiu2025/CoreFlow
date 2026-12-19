/**
 * 库浏览 · 浮层开关与目标状态（视图层）
 *
 * 从 `standard/library/index.vue` 拆出：条目封面右键菜单、集合右键菜单、
 * 编辑集合弹窗、设置封面弹窗的「开关 / 目标快照 / 定位 / 关闭」；
 * 弹窗内部的草稿、校验与落库分别在各自弹窗组件里完成，跨越模块仍只走
 * `LibraryViewContext` 的回调（宿主负责请求与刷新）。
 *
 * 弹窗共用一套滚动锁：两个弹窗各自 watch 会互相覆盖原 overflow。
 *
 * @author yijiu2025
 * @since 2026-12-17
 */
import { computed, onBeforeUnmount, ref, watch, type Ref } from 'vue';
import { createLogger } from 'wb-logkit';
import type { LibraryViewContext } from '@/theme/views/library';
import type { LibraryCollectionMenuTarget, LibraryItemMenuTarget, ItemCoverEditingTarget } from './types';

const log = createLogger('vault:library-overlays');

/** 编辑集合弹窗的目标快照（打开时从右键菜单取值） */
export interface EditCollectionTarget {
  id: number;
  name: string;
  docMd: string;
}

/** 设置封面弹窗的目标快照（打开时从右键菜单取值） */
export interface CoverEditorTarget {
  id: number;
  name: string;
  /** 集合封面现值：URL / HTML 片段 / 空 */
  cover: string;
  /** 封面显示位置（CSS `object-position`；仅图片型封面生效） */
  coverPosition: string;
}

export interface LibraryOverlaysApi {
  /** 条目封面右键菜单（null = 未打开） */
  itemMenu: Ref<LibraryItemMenuTarget | null>;
  /** 集合卡片右键菜单（null = 未打开） */
  collectionMenu: Ref<LibraryCollectionMenuTarget | null>;
  /** 编辑集合弹窗目标（null = 关闭） */
  editingCollection: Ref<EditCollectionTarget | null>;
  /** 设置封面弹窗目标（集合，null = 关闭） */
  coverEditing: Ref<CoverEditorTarget | null>;
  /** 更换封面弹窗目标（条目，null = 关闭） */
  itemCoverEditing: Ref<ItemCoverEditingTarget | null>;
  /** 打开条目右键菜单（换封面进行中禁止打开） */
  openItemMenu(event: MouseEvent, card: { publicId: string; title: string }): void;
  /** 关闭条目右键菜单 */
  closeItemMenu(): void;
  /** 打开集合右键菜单 */
  openCollectionMenu(
    event: MouseEvent,
    item: { id: number; name: string; docMd: string; cover: string; coverPosition: string }
  ): void;
  /** 关闭集合右键菜单 */
  closeCollectionMenu(): void;
  /** 点「查看详情」→ 关菜单并打开条目详情 */
  menuOpenItem(publicId: string): void;
  /** 点「复制 ID」→ 关菜单并复制 publicId */
  menuCopyId(publicId: string): void;
  /** 点「更换封面…」→ 关菜单、读回当前封面并打开封面设置弹窗 */
  menuEditItemCover(): Promise<void>;
  /** 集合菜单「编辑集合…」→ 关菜单并打开编辑弹窗 */
  menuEditCollection(): void;
  /** 集合菜单「设置封面…」→ 关菜单并打开封面弹窗 */
  menuEditCover(): void;
  /** 关闭编辑集合弹窗 */
  closeEdit(): void;
  /** 关闭设置封面弹窗（集合） */
  closeCoverEditor(): void;
  /** 关闭更换封面弹窗（条目） */
  closeItemCoverEditor(): void;
}

/**
 * 卡片右键菜单 + 编辑/封面弹窗开关
 *
 * @param ctx 库浏览版式上下文（宿主构造）
 * @returns 浮层开关、目标快照与关闭动作
 */
export function useLibraryOverlays(ctx: LibraryViewContext): LibraryOverlaysApi {
  const { openItem, copyPublicId, replaceCover, replacingCover } = ctx;

  /* ── 条目封面右键菜单 ─────────────────────────────────────────────── */

  const itemMenu = ref<LibraryItemMenuTarget | null>(null);

  /**
   * 打开条目右键菜单
   *
   * @param event 触发右键的鼠标事件（提供视口坐标）
   * @param card 目标条目（只取 publicId 与标题做快照）
   * @returns 无
   */
  function openItemMenu(event: MouseEvent, card: { publicId: string; title: string }): void {
    // 换封面进行中不允许再开一个菜单（避免对同一条目并发删/传）
    if (replacingCover.value) return;
    itemMenu.value = {
      publicId: card.publicId,
      title: card.title,
      x: Math.max(8, Math.min(event.clientX, window.innerWidth - 196)),
      y: Math.max(8, Math.min(event.clientY, window.innerHeight - 124))
    };
  }

  /** 关闭条目右键菜单 */
  function closeItemMenu(): void {
    itemMenu.value = null;
  }

  /**
   * 点「查看详情」：先关菜单再打开条目
   *
   * @param publicId 目标条目 id
   * @returns 无
   */
  function menuOpenItem(publicId: string): void {
    closeItemMenu();
    openItem(publicId);
  }

  /**
   * 点「复制 ID」：先关菜单再复制
   *
   * @param publicId 目标条目 id
   * @returns 无
   */
  function menuCopyId(publicId: string): void {
    closeItemMenu();
    copyPublicId(publicId);
  }

  /**
   * 点「更换封面…」：关菜单，读回当前封面，用快照打开封面设置弹窗
   *
   * 不再走「直接选文件上传」—— 封面预设 / 上传 / 图片 URL / 代码四个 tab 都是
   * 公用 `CoverDialog` 的完整能力，统一收进弹窗里。
   *
   * @returns 无
   */
  async function menuEditItemCover(): Promise<void> {
    const current = itemMenu.value;
    closeItemMenu();
    if (!current || replacingCover.value) return;
    coverEditing.value = null;
    editingCollection.value = null;
    try {
      const source = await ctx.loadItemCover(current.publicId);
      itemCoverEditing.value = {
        publicId: current.publicId,
        title: current.title,
        html: source.html,
        url: source.url,
        position: source.position
      };
    } catch (err) {
      // 读不到现值也照样打开弹窗（空值），用户可以直接设新封面
      log.warn('读取条目封面失败，按未设置打开弹窗', { publicId: current.publicId, err });
      itemCoverEditing.value = {
        publicId: current.publicId,
        title: current.title,
        html: '',
        url: '',
        position: '50% 50%'
      };
    }
  }

  /* ── 集合卡片右键菜单 ─────────────────────────────────────────────── */

  const collectionMenu = ref<LibraryCollectionMenuTarget | null>(null);

  /**
   * 打开集合右键菜单
   *
   * @param event 触发右键的鼠标事件
   * @param item 目标集合（带封面与说明快照）
   * @returns 无
   */
  function openCollectionMenu(
    event: MouseEvent,
    item: { id: number; name: string; docMd: string; cover: string; coverPosition: string }
  ): void {
    collectionMenu.value = {
      id: item.id,
      name: item.name,
      docMd: item.docMd,
      cover: item.cover,
      coverPosition: item.coverPosition || '',
      x: Math.max(8, Math.min(event.clientX, window.innerWidth - 196)),
      y: Math.max(8, Math.min(event.clientY, window.innerHeight - 96))
    };
  }

  /** 关闭集合右键菜单 */
  function closeCollectionMenu(): void {
    collectionMenu.value = null;
  }

  /* ── 编辑集合 / 设置封面弹窗的目标状态 ───────────────────────────── */

  const editingCollection = ref<EditCollectionTarget | null>(null);
  const coverEditing = ref<CoverEditorTarget | null>(null);
  const itemCoverEditing = ref<ItemCoverEditingTarget | null>(null);

  /**
   * 集合菜单「编辑集合…」：关菜单，用快照打开编辑弹窗
   *
   * @returns 无
   */
  function menuEditCollection(): void {
    const target = collectionMenu.value;
    closeCollectionMenu();
    closeItemMenu();
    if (!target) return;
    coverEditing.value = null;
    itemCoverEditing.value = null;
    editingCollection.value = { id: target.id, name: target.name, docMd: target.docMd };
  }

  /**
   * 集合菜单「设置封面…」：关菜单，用快照打开封面弹窗
   *
   * @returns 无
   */
  function menuEditCover(): void {
    const target = collectionMenu.value;
    closeCollectionMenu();
    closeItemMenu();
    if (!target) return;
    editingCollection.value = null;
    itemCoverEditing.value = null;
    coverEditing.value = {
      id: target.id,
      name: target.name,
      cover: target.cover,
      coverPosition: target.coverPosition || ''
    };
  }

  /** 关闭编辑集合弹窗 */
  function closeEdit(): void {
    editingCollection.value = null;
  }

  /** 关闭设置封面弹窗（集合） */
  function closeCoverEditor(): void {
    coverEditing.value = null;
  }

  /** 关闭更换封面弹窗（条目） */
  function closeItemCoverEditor(): void {
    itemCoverEditing.value = null;
  }

  /* ── 弹窗滚动锁 + Esc（多个弹窗共用一把，按聚合布尔翻转） ────────── */

  let scrollBefore = '';
  let locked = false;

  /** Esc：先关封面弹窗，再关编辑弹窗 */
  function onDialogKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Escape') return;
    if (itemCoverEditing.value) closeItemCoverEditor();
    else if (coverEditing.value) closeCoverEditor();
    else if (editingCollection.value) closeEdit();
  }

  const anyDialogOpen = computed(() =>
    Boolean(editingCollection.value || coverEditing.value || itemCoverEditing.value)
  );

  watch(
    anyDialogOpen,
    open => {
      if (open && !locked) {
        scrollBefore = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        locked = true;
        document.addEventListener('keydown', onDialogKeydown);
      } else if (!open && locked) {
        document.body.style.overflow = scrollBefore;
        locked = false;
        document.removeEventListener('keydown', onDialogKeydown);
      }
    },
    { immediate: true }
  );

  /* ── 鼠标点空白 / Esc 关闭右键菜单 ────────────────────────────────── */

  /** 点空白处关菜单（菜单本身 @click.stop 不误关） */
  function onDocClick(): void {
    if (itemMenu.value) closeItemMenu();
    if (collectionMenu.value) closeCollectionMenu();
  }

  /** Esc 关菜单 */
  function onDocKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Escape') return;
    closeItemMenu();
    closeCollectionMenu();
  }

  const anyMenuOpen = computed(() => Boolean(itemMenu.value || collectionMenu.value));
  watch(anyMenuOpen, open => {
    if (open) {
      document.addEventListener('click', onDocClick);
      document.addEventListener('keydown', onDocKeydown);
    } else {
      document.removeEventListener('click', onDocClick);
      document.removeEventListener('keydown', onDocKeydown);
    }
  });

  onBeforeUnmount(() => {
    if (locked) document.body.style.overflow = scrollBefore;
    document.removeEventListener('keydown', onDialogKeydown);
    document.removeEventListener('click', onDocClick);
    document.removeEventListener('keydown', onDocKeydown);
  });

  return {
    itemMenu,
    collectionMenu,
    editingCollection,
    coverEditing,
    itemCoverEditing,
    openItemMenu,
    closeItemMenu,
    openCollectionMenu,
    closeCollectionMenu,
    menuOpenItem,
    menuCopyId,
    menuEditItemCover,
    menuEditCollection,
    menuEditCover,
    closeEdit,
    closeCoverEditor,
    closeItemCoverEditor
  };
}

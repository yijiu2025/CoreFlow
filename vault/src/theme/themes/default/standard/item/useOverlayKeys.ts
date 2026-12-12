/**
 * 浮层 Esc 与滚动锁联动
 *
 * 编辑弹窗与灯箱共用一份 keydown 处理与滚动锁：灯箱压在最上层，Esc 先关灯箱；
 * 两个浮层同时开着时只加/减各自的锁，最后关的那个才拆监听。
 *
 * @author yijiu2025
 * @since 2026-12-12
 */
import { onBeforeUnmount, watch, type Ref } from 'vue';
import { lockBodyScroll, unlockBodyScroll, resetBodyScroll } from './useOverlayScroll';

export interface OverlayKeysOptions {
  editing: Ref<boolean>;
  lightboxOpen: Ref<boolean>;
  cancelEdit: () => void;
  closeLightbox: () => void;
}

export function useOverlayKeys(options: OverlayKeysOptions): void {
  const { editing, lightboxOpen, cancelEdit, closeLightbox } = options;

  function onModalKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Escape') return;
    if (lightboxOpen.value) {
      closeLightbox();
      return;
    }
    if (editing.value) cancelEdit();
  }

  watch(
    editing,
    open => {
      if (open) {
        lockBodyScroll();
        document.addEventListener('keydown', onModalKeydown);
      } else {
        unlockBodyScroll();
        if (!lightboxOpen.value) document.removeEventListener('keydown', onModalKeydown);
      }
    },
    { immediate: true }
  );

  watch(
    lightboxOpen,
    open => {
      if (open) {
        lockBodyScroll();
        document.addEventListener('keydown', onModalKeydown);
      } else {
        unlockBodyScroll();
        if (!editing.value) document.removeEventListener('keydown', onModalKeydown);
      }
    },
    { immediate: true }
  );

  onBeforeUnmount(() => {
    document.removeEventListener('keydown', onModalKeydown);
    resetBodyScroll();
  });
}

/**
 * 编辑弹窗的 Esc 与滚动锁联动
 *
 * 编辑弹窗打开时锁住 body 滚动并监听 Esc 退出；组件卸载时只释放本实例
 * 真正加过的锁，避免误清其他浮层。
 *
 * @author yijiu2025
 * @since 2026-12-12
 */
import { onBeforeUnmount, watch, type Ref } from 'vue';
import { lockBodyScroll, unlockBodyScroll } from './useOverlayScroll';

export interface OverlayKeysOptions {
  editing: Ref<boolean>;
  cancelEdit: () => void;
}

export function useOverlayKeys(options: OverlayKeysOptions): void {
  const { editing, cancelEdit } = options;

  let isActive = false;

  function onModalKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Escape') return;
    if (editing.value) cancelEdit();
  }

  function acquire(): void {
    if (isActive) return;
    isActive = true;
    lockBodyScroll();
    document.addEventListener('keydown', onModalKeydown);
  }

  function release(): void {
    if (!isActive) return;
    isActive = false;
    document.removeEventListener('keydown', onModalKeydown);
    unlockBodyScroll();
  }

  watch(
    () => editing.value,
    open => {
      if (open) acquire();
      else release();
    },
    { immediate: true }
  );

  onBeforeUnmount(release);
}

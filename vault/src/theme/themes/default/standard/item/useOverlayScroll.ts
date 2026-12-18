/**
 * 浮层滚动锁（模块级单例）
 *
 * 编辑弹窗与灯箱分属不同组件，但共用同一份背景滚动锁：各自记一份
 * `overflow` 原值会导致先关的那个把背景还原成中间态。这里把计数器与
 * 原值放在模块作用域，所有调用方共享一份状态。
 *
 * @author yijiu2025
 * @since 2026-12-12
 */

let locks = 0;
let before = '';

/** 加一把锁，首次加锁时记住原 overflow */
export function lockBodyScroll(): void {
  if (typeof document === 'undefined') return;
  if (locks === 0) {
    before = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  }
  locks += 1;
}

/** 解一把锁，最后一把解开时还原原 overflow */
export function unlockBodyScroll(): void {
  if (typeof document === 'undefined' || locks === 0) return;
  locks -= 1;
  if (locks === 0) {
    document.body.style.overflow = before;
    before = '';
  }
}

/** 强制清空（全局兜底；常规组件卸载请优先只释放自身持有的锁） */
export function resetBodyScroll(): void {
  if (typeof document === 'undefined') return;
  if (locks > 0) {
    locks = 0;
    document.body.style.overflow = before;
  }
  before = '';
}

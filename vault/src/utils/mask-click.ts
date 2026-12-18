/**
 * 遮罩点击关闭 · 稳健判定
 *
 * 背景：只用 `event.target === event.currentTarget` 判断"点遮罩关闭"有一个经典缺陷——
 * 用户在弹窗内部按住鼠标拖动（选文字、拖滚动条、拖动卡片），在遮罩上松开时，
 * 浏览器合成的 click 事件的 target 会落到"按下元素与松开元素的最近共同祖先"（即遮罩），
 * 于是被误判成"点击遮罩"，弹窗在鼠标滑出时意外关闭。
 *
 * 修复：在遮罩上记下 pointerdown 时是否真的按在遮罩本身；click 时要求
 * "按下在遮罩 && 抬起在遮罩"双条件同时成立才关闭。拖拽场景按下在弹窗内部，
 * 即使抬起落在遮罩也不会触发关闭。
 *
 * 用法（遮罩元素上）：
 *   <div class="mask" @pointerdown="onMaskPointerDown" @click="onMaskClick($event, close)">
 *
 * @author yijiu2025
 * @since 2026-12-14
 */

/** WeakMap 记录每个遮罩元素上一次 pointerdown 是否命中遮罩本身 */
const maskPressed = new WeakMap<EventTarget, boolean>();

/** 在遮罩上按下：记录是否按在遮罩本身（而非弹窗面板等子元素） */
export function onMaskPointerDown(event: PointerEvent): void {
  const el = event.currentTarget;
  if (!el) return;
  maskPressed.set(el, event.target === el);
}

/** 在遮罩上抬起/点击：只有按下与抬起都发生在遮罩本身才关闭 */
export function onMaskClick(event: MouseEvent, close: () => void): void {
  const el = event.currentTarget;
  if (!el) return;
  const pressedOnMask = maskPressed.get(el) === true;
  maskPressed.delete(el);
  if (!pressedOnMask) return;
  if (event.target === el) close();
}

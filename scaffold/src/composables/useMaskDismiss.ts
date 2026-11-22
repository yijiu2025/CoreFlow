/**
 * 弹窗遮罩「点空白关闭」的安全判定
 *
 * === 为什么 `@click.self` 不够 ===
 * `.self` 只判断 click 的落点在遮罩上，防的是"点在弹窗里、冒泡到遮罩"。
 * 但**按住输入框拖到遮罩上松开**时，浏览器把 click 派发到 mousedown 与 mouseup 的
 * **公共祖先**（也就是遮罩本身）—— target 恰好就是遮罩，`.self` 通过，弹窗被关掉，
 * 刚填一半的表单全没。用户报的场景正是"选中输入框里的文字往外拖"。
 *
 * === 判据 ===
 * mousedown 起点也在遮罩上，这次 click 才算"点了空白"：
 *   · mousedown 在遮罩、mouseup 在弹窗 → click 落在遮罩，但起点不是 → 不关；
 *   · mousedown 在遮罩、mouseup 也在遮罩 → 正常点空白 → 关。
 *
 * @author yijiu2025
 * @since 2026-11-22
 */
export interface MaskDismissHandlers {
  /** 绑到遮罩的 `@mousedown` */
  mousedown: (event: globalThis.MouseEvent) => void;
  /** 绑到遮罩的 `@click`（替代 `@click.self`） */
  click: (event: globalThis.MouseEvent) => void;
}

/**
 * 造一组遮罩关闭判定
 *
 * @param onDismiss 判定为"点了空白"时执行（通常是关闭弹窗）
 * @returns 两个事件处理器，分别绑 `@mousedown` 与 `@click`
 */
export function useMaskDismiss(onDismiss: () => void): MaskDismissHandlers {
  /** mousedown 起点是否在遮罩上（每个弹窗实例独立一份状态） */
  let downOnMask = false;

  return {
    mousedown(event) {
      downOnMask = event.target === event.currentTarget;
    },
    click(event) {
      /* click 的落点也要在遮罩上：在弹窗里单击（mousedown/mouseup 都在弹窗内）不会冒泡成 target=mask */
      if (downOnMask && event.target === event.currentTarget) {
        onDismiss();
      }
      downOnMask = false;
    }
  };
}

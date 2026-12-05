/**
 * v-mask-close 指令测试 —— 锁定「拖选文字不关弹窗」这个踩过的坑
 *
 * 指令与 ConfirmHost 用的 useMaskDismiss 判据相同，但事件对是 mousedown + mouseup
 * （不是 click）。这里把三种落点组合逐一钉死，并验证卸载后监听器确实移除，
 * 防止长生命周期弹窗反复挂载造成监听泄漏。
 *
 * @author yijiu2025
 * @since 2026-12-03
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, type VueWrapper } from '@vue/test-utils';
import { defineComponent, h, withDirectives } from 'vue';
import { maskClose } from './maskClose';

function mountMask(onClose: () => void): VueWrapper {
  const Host = defineComponent({
    setup() {
      return () =>
        withDirectives(h('div', { class: 'mask' }, [h('div', { class: 'panel' })]), [
          [maskClose, onClose]
        ]);
    }
  });
  return mount(Host, { attachTo: document.body });
}

describe('v-mask-close', () => {
  let wrapper: VueWrapper | null = null;

  beforeEach(() => {
    document.body.innerHTML = '';
  });

  afterEach(() => {
    wrapper?.unmount();
    wrapper = null;
  });

  it('按下与松开都在遮罩本身 → 关闭', () => {
    const onClose = vi.fn();
    wrapper = mountMask(onClose);
    const mask = document.body.querySelector('.mask') as HTMLElement;

    mask.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    mask.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('弹窗内按下、拖到遮罩松手 → 不关（选中文字的场景）', () => {
    const onClose = vi.fn();
    wrapper = mountMask(onClose);
    const mask = document.body.querySelector('.mask') as HTMLElement;
    const panel = document.body.querySelector('.panel') as HTMLElement;

    panel.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    mask.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));

    expect(onClose).not.toHaveBeenCalled();
  });

  it('遮罩按下、拖进弹窗松手 → 不关', () => {
    const onClose = vi.fn();
    wrapper = mountMask(onClose);
    const mask = document.body.querySelector('.mask') as HTMLElement;
    const panel = document.body.querySelector('.panel') as HTMLElement;

    mask.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    panel.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));

    expect(onClose).not.toHaveBeenCalled();
  });

  it('一次无效拖选后 armed 复位，下次正常点击仍可关闭', () => {
    const onClose = vi.fn();
    wrapper = mountMask(onClose);
    const mask = document.body.querySelector('.mask') as HTMLElement;
    const panel = document.body.querySelector('.panel') as HTMLElement;

    // 先来一次「弹窗内按下 → 遮罩松手」：不上膛，且松开后复位
    panel.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    mask.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    expect(onClose).not.toHaveBeenCalled();

    // 再正常点空白：应当能关，证明上膛状态没有被上一次污染
    mask.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    mask.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('卸载后监听器移除，不再触发关闭', () => {
    const onClose = vi.fn();
    wrapper = mountMask(onClose);
    const mask = document.body.querySelector('.mask') as HTMLElement;

    wrapper.unmount();
    wrapper = null;
    mask.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    mask.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));

    expect(onClose).not.toHaveBeenCalled();
  });
});

/**
 * ConfirmHost 组件挂载测试 —— 锁定全局确认框的行为契约
 *
 * 这里测的是「用户能不能放心点」而不是样式细节：
 *  · 确认框必须浮在业务弹窗之上（z-index 由 check-styles 基线守，这里断言层级类名）；
 *  · 危险操作默认焦点留在「取消」（防手快连按两下 Enter 删数据）；
 *  · 遮罩拖选防误关；
 *  · 新 ask 必须把旧 ask 按取消结算，否则调用方的 await 永久悬着（内存 + 逻辑双泄漏）。
 *
 * @author yijiu2025
 * @since 2026-12-03
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, type VueWrapper } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { nextTick } from 'vue';
import ConfirmHost from './ConfirmHost.vue';
import { useConfirmStore } from '@/stores/confirm';
import { i18n } from '@/i18n';

function mountHost(): VueWrapper {
  // 组件已被 i18n 化：挂载时必须装插件，且锁定中文（断言基于中文文案）
  i18n.global.locale.value = 'zh-CN';
  return mount(ConfirmHost, { attachTo: document.body, global: { plugins: [i18n] } });
}

describe('ConfirmHost', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    document.body.innerHTML = '';
  });

  it('ask 后 Teleport 到 body，展示标题 / 正文 / 自定义确认文案', async () => {
    const wrapper = mountHost();
    const store = useConfirmStore();
    const pending = store.ask({ title: '删除岗位', message: '删除后不可恢复', confirmText: '删除' });
    await nextTick();

    const mask = document.body.querySelector('.confirm-mask');
    expect(mask).not.toBeNull();
    // 确认框层级类必须存在（z-index: 2000 由样式守卫保证在业务弹窗之上）
    expect(mask?.classList.contains('modal-mask')).toBe(true);
    expect(mask?.querySelector('#confirm-title')?.textContent).toContain('删除岗位');
    expect(mask?.querySelector('#confirm-message')?.textContent).toContain('删除后不可恢复');
    expect(mask?.querySelector('.btn--danger')).toBeNull();
    expect(mask?.querySelector('.btn--primary')?.textContent).toContain('删除');

    store.settle(false);
    await pending;
    wrapper.unmount();
  });

  it('确认 / 取消按钮分别 resolve true / false', async () => {
    const wrapper = mountHost();
    const store = useConfirmStore();

    const ok = store.ask({ title: '保存', message: '确定保存？' });
    await nextTick();
    const buttons = document.body.querySelectorAll('.modal__foot button');
    expect(buttons).toHaveLength(2);
    (buttons[1] as HTMLButtonElement).click();
    expect(await ok).toBe(true);

    const cancel = store.ask({ title: '保存', message: '确定保存？' });
    await nextTick();
    (document.body.querySelectorAll('.modal__foot button')[0] as HTMLButtonElement).click();
    expect(await cancel).toBe(false);
    wrapper.unmount();
  });

  it('危险操作默认焦点在取消，普通操作在确认', async () => {
    // jsdom 不做布局：getClientRects() 恒为空会让 focus trap 判定「没有可聚焦元素」而跳过聚焦。
    // 给按钮一个可见矩形，模拟真实浏览器里可见的确认/取消按钮。
    vi.spyOn(HTMLButtonElement.prototype, 'getClientRects').mockReturnValue([
      { width: 1, height: 1 }
    ] as unknown as DOMRectList);

    const wrapper = mountHost();
    const store = useConfirmStore();

    const normal = store.ask({ title: '发布', message: '发布后可见' });
    await nextTick();
    await nextTick(); // watch 里 await nextTick 后才 activate / focus
    const normalButtons = document.body.querySelectorAll('.modal__foot button');
    expect(document.activeElement).toBe(normalButtons[1]);
    store.settle(false);
    await normal;
    await nextTick(); // 等 watch 里的 deactivate 跑完，否则 danger 的 trap 因 scope 未清而跳过

    const danger = store.ask({ title: '删除', message: '不可恢复', danger: true });
    await nextTick();
    await nextTick();
    const dangerButtons = document.body.querySelectorAll('.modal__foot button');
    expect(document.activeElement).toBe(dangerButtons[0]);
    expect(dangerButtons[1].classList.contains('btn--danger')).toBe(true);
    store.settle(false);
    await danger;
    wrapper.unmount();
  });

  it('从弹窗内拖到遮罩松手不关闭（拖选文字不丢表单）', async () => {
    const wrapper = mountHost();
    const store = useConfirmStore();
    let settled: boolean | null = null;
    const pending = store.ask({ title: '离开', message: '有未保存内容' }).then((v) => {
      settled = v;
      return v;
    });
    await nextTick();

    const mask = document.body.querySelector('.confirm-mask') as HTMLElement;
    const panel = mask.querySelector('.modal') as HTMLElement;
    // 从弹窗内按下、一路拖到遮罩松手：浏览器把 click 派到公共祖先（遮罩），
    // 但 mousedown 起点不在遮罩 → 不上膛 → 不关（用户本意只是选中文字）
    panel.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    mask.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await nextTick();
    expect(settled).toBeNull();

    // 正常点空白：mousedown 与 click 都落在遮罩本身 → 关闭
    mask.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    mask.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(await pending).toBe(false);
    wrapper.unmount();
  });

  it('新 ask 把旧 ask 按取消结算，避免 await 永久悬空', async () => {
    const wrapper = mountHost();
    const store = useConfirmStore();
    const first = store.ask({ title: '第一次', message: 'A' });
    const second = store.ask({ title: '第二次', message: 'B' });

    expect(await first).toBe(false);
    store.settle(true);
    expect(await second).toBe(true);
    wrapper.unmount();
  });
});

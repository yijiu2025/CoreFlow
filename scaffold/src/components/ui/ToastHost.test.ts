/**
 * ToastHost 组件挂载测试 —— 锁定全局轻提示的节奏与数量上限
 *
 * 历史问题：6 个页面各写 `toast ref + setTimeout(2600)`，位置 / 时长 / 失败文案三样
 * 全不一致；收成全局一份后，必须锁住「最多 4 条 + 悬停暂停 + 失败多留一会儿」，
 * 否则某天有人改了 store 默认值，用户复制不了错误信息却没人发现。
 *
 * @author yijiu2025
 * @since 2026-12-03
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, type VueWrapper } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { nextTick } from 'vue';
import ToastHost from './ToastHost.vue';
import { useToastStore } from '@/stores/toast';
import { i18n } from '@/i18n';

describe('ToastHost', () => {
  let wrapper: VueWrapper;

  beforeEach(() => {
    setActivePinia(createPinia());
    document.body.innerHTML = '';
    vi.useFakeTimers();
    i18n.global.locale.value = 'zh-CN';
    wrapper = mount(ToastHost, { attachTo: document.body, global: { plugins: [i18n] } });
  });

  afterEach(() => {
    wrapper.unmount();
    vi.useRealTimers();
  });

  it('push 后 Teleport 到 body 显示文案', async () => {
    useToastStore().push('保存成功');
    await nextTick();
    expect(document.body.querySelector('.toast-stack')).not.toBeNull();
    expect(document.body.textContent).toContain('保存成功');
  });

  it('同屏最多 4 条，超出时最早一条先走', async () => {
    const store = useToastStore();
    for (let i = 1; i <= 6; i++) store.push(`消息${i}`, 'info');
    await nextTick();
    const items = document.body.querySelectorAll('.toast-item');
    expect(items).toHaveLength(4);
    expect(document.body.textContent).not.toContain('消息1');
    expect(document.body.textContent).toContain('消息6');
  });

  it('pushError 优先用后端可读消息，兜底文案次之', async () => {
    const store = useToastStore();
    store.pushError(new Error('后端炸了'), '操作失败');
    await nextTick();
    expect(document.body.textContent).toContain('后端炸了');
    expect(document.body.textContent).not.toContain('操作失败');
  });

  it('悬停暂停倒计时，移开后按剩余时间续上', async () => {
    const store = useToastStore();
    store.push('慢慢看', 'info');
    await nextTick();
    const stack = document.body.querySelector('.toast-stack') as HTMLElement;

    stack.dispatchEvent(new MouseEvent('mouseenter'));
    vi.advanceTimersByTime(10_000);
    await nextTick();
    expect(document.body.textContent).toContain('慢慢看');

    stack.dispatchEvent(new MouseEvent('mouseleave'));
    vi.advanceTimersByTime(3_100);
    await nextTick();
    expect(document.body.textContent).not.toContain('慢慢看');
  });

  it('点击提示立即消失', async () => {
    useToastStore().push('点我关掉', 'ok');
    await nextTick();
    (document.body.querySelector('.toast-item') as HTMLElement).click();
    await nextTick();
    expect(document.body.textContent).not.toContain('点我关掉');
  });
});

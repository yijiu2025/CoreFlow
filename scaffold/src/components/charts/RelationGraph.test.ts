/**
 * RelationGraph 移动端图谱版式（compact）挂载测试
 *
 * 锁定的契约：版式层按 device === 'mobile' 传入 compact 后，图谱舞台根节点
 * 必须带 `is-compact` —— graphs.css 的移动端规则（信息卡落到底部、舞台限高、
 * 阶梯卡恢复显示）全部挂在这个类上。类丢了，移动端图谱就退回桌面满高卡。
 *
 * 这里真实挂载组件（不是读源码文本自测），i18n 也真实安装。
 *
 * @author yijiu2025
 * @since 2026-12-03
 */
import { describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import RelationGraph from './RelationGraph.vue';
import { i18n } from '@/i18n';

// motion.ts 在模块顶层就调用 window.matchMedia，必须在 import 之前 stub。
vi.hoisted(() => {
  vi.stubGlobal(
    'matchMedia',
    vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn()
    }))
  );
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});

function mountGraph(compact: boolean) {
  i18n.global.locale.value = 'zh-CN';
  return mount(RelationGraph, {
    props: { nodes: [], links: [], compact, variant: 'stage' },
    global: { plugins: [i18n] }
  });
}

describe('RelationGraph · compact 移动端图谱版式', () => {
  it('默认桌面版式：根节点有 rg，无 is-compact', () => {
    const wrapper = mountGraph(false);
    expect(wrapper.classes()).toContain('rg');
    expect(wrapper.classes()).not.toContain('is-compact');
    wrapper.unmount();
  });

  it('compact 传入后根节点带 is-compact，供移动端图谱样式命中', () => {
    const wrapper = mountGraph(true);
    expect(wrapper.classes()).toContain('is-compact');
    expect(wrapper.classes()).toContain('is-stage');
    wrapper.unmount();
  });
});

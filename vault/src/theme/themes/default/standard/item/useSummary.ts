/**
 * 条目详情 · 摘要展开逻辑
 *
 * 从 standard/item/index.vue 拆出：测量摘要是否超过三行、展开/收起切换。
 * 模板与 scoped 样式仍留在主文件。
 *
 * @author yijiu2025
 * @since 2026-12-12
 */
import { nextTick, onBeforeUnmount, onMounted, ref, watch, type Ref } from 'vue';

export interface SummaryOptions {
  item: Ref<{ summary?: string; publicId?: string } | null>;
}

export function useSummary(options: SummaryOptions) {
  const { item } = options;

  const summaryOpen = ref(false);
  const summaryLong = ref(false);
  const summaryProbe = ref<HTMLElement | null>(null);
  /** 触发重量的版本号：宽度变化 / 字体加载完 / 文案变化都 +1 */
  const measureTick = ref(0);

  function measureSummary(): void {
    if (summaryOpen.value) return;
    const probe = summaryProbe.value;
    if (!probe) {
      summaryLong.value = false;
      return;
    }
    const lineHeight = Number.parseFloat(getComputedStyle(probe).lineHeight) || 0;
    if (!lineHeight) {
      summaryLong.value = false;
      return;
    }
    // +1px 容差：行高是小数时 3 行可能算出 2.999 行
    summaryLong.value = probe.scrollHeight > lineHeight * 3 + 1;
  }

  let summaryObserver: ResizeObserver | null = null;

  onMounted(() => {
    measureSummary();
    // 字体晚到会改变行高：等字体就绪再量一次，否则首屏那一下量的是回退字体的行数
    void document.fonts?.ready.then(() => {
      measureTick.value += 1;
    });
    if (typeof ResizeObserver === 'function' && summaryProbe.value) {
      summaryObserver = new ResizeObserver(() => {
        measureTick.value += 1;
      });
      summaryObserver.observe(summaryProbe.value);
    }
  });

  onBeforeUnmount(() => {
    summaryObserver?.disconnect();
    summaryObserver = null;
  });

  watch([measureTick, () => item.value?.summary, () => item.value?.publicId], async () => {
    await nextTick();
    measureSummary();
  });

  async function toggleSummary(): Promise<void> {
    summaryOpen.value = !summaryOpen.value;
    await nextTick();
    measureSummary();
  }

  return { summaryOpen, summaryLong, summaryProbe, toggleSummary };
}

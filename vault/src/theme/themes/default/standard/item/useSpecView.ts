/**
 * 详情页主题 · 规格区与结构树
 *
 * 从 standard/item/index.vue 拆出：规格条、结构树列、舞台尺寸、断言框联动。
 * 依赖的 ctx 状态由 options 注入。
 *
 * @author yijiu2025
 * @since 2026-12-12
 */
import { computed, reactive, ref, watch, type Ref } from 'vue';
import type { ItemSpec, ItemPlaceNode, ItemSpecAssert } from '@/theme/views/item';
import { readBlockMeta } from '@/utils/meta-blocks';
import { createLogger } from 'wb-logkit';

const log = createLogger('vault:theme-item-specview');

export interface SpecViewOptions {
  spec: Ref<ItemSpec>;
  metaJson: Ref<string>;
}

export function useSpecView(o: SpecViewOptions) {
  const { spec, metaJson } = o;

  const specBar = computed(() => {
    const rows: { label: string; value: string; dense?: boolean; text?: boolean }[] = [];
    // 规格速览积木：优先读新建/编辑时按积木填写的 meta.specbar（4 指标）
    try {
      if (metaJson.value) {
        const raw = JSON.parse(metaJson.value) as Record<string, unknown>;
        const specbarNs = readBlockMeta(raw, 'layout-specbar');
        const custom = Array.isArray(specbarNs.specbar) ? specbarNs.specbar : null;
        if (custom?.length) {
          for (const item of custom) {
            const obj = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
            const label = String(obj.label ?? '').trim();
            const value = String(obj.value ?? '').trim();
            if (label || value) rows.push({ label, value });
          }
          if (rows.length) return rows;
        }
      }
    } catch (err) {
      log.warn('meta 原文解析失败，使用默认派生', { err });
      // meta 原文还在输入过程中：回落默认派生
    }
    // 老条目没有 specbar：从 canvas / grid 派生原来的 4 项
    const canvas = spec.value.canvas;
    const grid = spec.value.grid;
    if (canvas?.ratio) rows.push({ label: '比例', value: canvas.ratio });
    if (canvas?.breakpoint) rows.push({ label: '断点', value: canvas.breakpoint });
    if (grid?.columns || grid?.rows) {
      rows.push({ label: '列 · 行', value: [grid.columns, grid.rows].filter(Boolean).join(' / '), dense: true });
    }
    if (canvas?.themes.length) rows.push({ label: '配色', value: canvas.themes.join(' · '), text: true });
    return rows;
  });

  /** 用法横条有没有内容 */
  const usageHasContent = computed(() => {
    const data = spec.value;
    return Boolean(data.tech.length || data.canvas?.scaleMethod || data.grid?.note || data.useCase);
  });

  /** 结构段左右两栏各自有没有内容 */
  const hasShapes = computed(() => spec.value.assert.length > 0 || spec.value.ratios.length > 0);
  const hasRules = computed(
    () =>
      spec.value.place.length > 0 ||
      spec.value.collapse.length > 0 ||
      Boolean(spec.value.canvas?.breakpoint) ||
      spec.value.rel.length > 0
  );
  /** 树那一段单独判一次：`place` 为空但有断点的条目，仍然要露出断点 */
  const hasTree = computed(
    () => spec.value.place.length > 0 || spec.value.collapse.length > 0 || Boolean(spec.value.canvas?.breakpoint)
  );

  /**
   * 贴底的横条（跨满宽度、且在下半区）—— 用 accent 区分
   *
   * 顶栏画 primary、底部条画 accent，是这套版式上下的呼应。只占半宽的低位小卡
   * 不算「条」，给了 accent 整张图就花掉了。
   */
  const isEdgeBox = (box: { rect: { top: string; width: string } }) =>
    Number.parseFloat(box.rect.top) > 45 && Number.parseFloat(box.rect.width) > 90;

  /**
   * 树的一行要画的列
   *
   * `rails[i]` 记的是「深度 `i` 那个祖先后面还有没有兄弟」。所以第 `c` 列（画的是
   * 深度 `c + 1` 的祖先）要看 `rails[c + 1]` —— 直接取 `rails[c]` 会整体错一位，
   * 每条竖线都断在上一级，树看着像没有缩进线。
   *
   * 最后一列是这一轨自己的分支：后面还有兄弟画 `├`（`cont`），末枝画 `└`。
   */
  function columnsOf(node: ItemPlaceNode): { line: boolean; branch: boolean; cont: boolean }[] {
    const depth = node.rails.length;
    return Array.from({ length: depth }, (_, level) => {
      const branch = level === depth - 1;
      return {
        line: !branch && node.rails[level + 1] === true,
        branch,
        cont: branch && !node.isLast
      };
    });
  }

  /** 树的每一行 + 它要画的列（`columnsOf` 不放进模板里反复算） */
  const treeRows = computed(() => spec.value.place.map(node => ({ node, columns: columnsOf(node) })));

  /**
   * 结构缩略图舞台的实测尺寸
   *
   * 库里只存占比（`box: [x, y, w, h]`，0–1），设计稿里那种「338 × 20」是**实测**出来的
   * 像素读数 —— 只能由舞台的实际宽高乘出来。所以这里量一次，随窗口变化再量。
   * 量不到（首帧、打印、`display:none`）时返回空串，框里退回只印百分比。
   */
  const stageEl = ref<HTMLElement | null>(null);
  const stageSize = reactive({ w: 0, h: 0 });
  let stageObserver: ResizeObserver | null = null;

  watch(stageEl, (el, _old, onCleanup) => {
    stageObserver?.disconnect();
    stageObserver = null;
    if (!el) {
      stageSize.w = 0;
      stageSize.h = 0;
      return;
    }
    const measure = (): void => {
      stageSize.w = el.clientWidth;
      stageSize.h = el.clientHeight;
    };
    measure();
    // 结构区是折叠在下面的，展开/换挡/字体晚到都会改尺寸
    if (typeof ResizeObserver === 'function') {
      stageObserver = new ResizeObserver(measure);
      stageObserver.observe(el);
      onCleanup(() => {
        stageObserver?.disconnect();
        stageObserver = null;
      });
    }
  });

  /** 一块的像素读数（`338 × 20`）；量不到舞台就给空串 */
  function boxPx(box: ItemSpecAssert): string {
    if (!stageSize.w || !stageSize.h) return '';
    const w = Math.round(box.w * stageSize.w);
    const h = Math.round(box.h * stageSize.h);
    return w >= 1 && h >= 1 ? `${w} × ${h}` : '';
  }

  /**
   * 轨道树一行的尺寸读法：`338 × 116 （100% × 74%）`
   *
   * 参照稿每一轨都是这三样：名字、长乘宽的像素、括号里的占比。像素不是存的，是
   * 舞台实测宽高乘占比算出来的（容器已把每一轨的占比算好，版式只做乘法）。
   * 算不出像素的轨（`auto` 且没有子框）退回 `自适应` —— 宁可只写「自适应」，
   * 也不把 `auto` 这种 CSS 关键字当尺寸印上去。
   */
  function trackSize(node: ItemPlaceNode): string {
    if (node.boxW != null && node.boxH != null && stageSize.w && stageSize.h) {
      const w = Math.round(node.boxW * stageSize.w);
      const h = Math.round(node.boxH * stageSize.h);
      if (w >= 1 && h >= 1) return `${w} × ${h} （${pct(node.boxW)} × ${pct(node.boxH)}）`;
    }
    return node.sizeRaw;
  }

  /** 0–1 的占比印成 `72%` / `8.3%`（最多一位小数，整数不拖 `.0`） */
  function pct(value: number): string {
    const text = (Math.round(value * 1000) / 10).toFixed(1);
    return `${text.endsWith('.0') ? text.slice(0, -2) : text}%`;
  }

  /**
   * 三处联动的高亮键
   *
   * 悬停在缩略图某块 / 比例表某行 / 轨道树某轨时，`activeKey` 换成那一处的 `syncKey`，
   * 三处同名者一起亮 —— 这是「缩略图 ↔ 比例表 ↔ 轨道树」互相对得上的唯一手段。
   * 空串表示没悬停，此时只剩 CSS `:hover` 让指针下那一处亮。
   */
  const activeKey = ref('');

  const isLit = (key: string) => Boolean(key) && activeKey.value === key;

  /**
   * 正在悬停/被联动点亮的那一块（没有就是 null）
   *
   * 用处只有一处：缩略图标题右边那行数值。框里的 label 印不下坐标 —— 位置读数只能在
   * 悬停这一块时给一份，否则五个框里四份坐标没人认得出哪个是哪个。
   */
  const activeAssert = computed(() => spec.value.assert.find(box => isLit(box.syncKey)) ?? null);

  function hoverSync(key: string) {
    activeKey.value = key || '';
  }

  function leaveSync() {
    activeKey.value = '';
  }

  return {
    specBar,
    usageHasContent,
    hasShapes,
    hasRules,
    hasTree,
    isEdgeBox,
    columnsOf,
    treeRows,
    stageEl,
    stageSize,
    boxPx,
    trackSize,
    pct,
    activeKey,
    isLit,
    activeAssert,
    hoverSync,
    leaveSync
  };
}

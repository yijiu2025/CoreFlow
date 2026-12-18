/**
 * 详情页主题 · 封面流交互
 *
 * 从 standard/item/index.vue 拆出：封面卡尺寸、键盘/触摸/滚轮切图。
 * 依赖的 ctx 状态由 options 注入。
 *
 * @author yijiu2025
 * @since 2026-12-12
 */
import { computed, onBeforeUnmount, onMounted, ref, type Ref } from 'vue';
import type { ItemGalleryImage } from '@/theme/views/item';

export interface CoverFlowOptions {
  gallery: Ref<ItemGalleryImage[]>;
  galleryIndex: Ref<number>;
  galleryGo: (index: number) => void;
  galleryNext: () => void;
  galleryPrev: () => void;
  openLightbox: () => void;
  coverFlowStyle: Ref<string>;
  editing: Ref<boolean>;
  lightboxOpen: Ref<boolean>;
}

export function useCoverFlow(o: CoverFlowOptions) {
  const {
    gallery,
    galleryIndex,
    galleryGo,
    galleryNext,
    galleryPrev,
    openLightbox,
    coverFlowStyle,
    editing,
    lightboxOpen
  } = o;

  const CF = { baseCard: 290, rotateY: 52, spacing: 115, centerOffset: 65, zDepth: 150 } as const;

  /** 视口宽：卡片尺寸与间距都随它重算，不用断点 hack，比例连续 */
  const cfViewportW = ref(typeof window === 'undefined' ? 1400 : window.innerWidth);

  /** 卡片宽度（与 CSS 的 clamp 公式同源；JS 侧据此算间距）
   *  [!] 单条连续公式，不在 820 处分叉 —— 分叉会让窗口拖过断点时卡片突然缩 30px。
   *     1400 档 400px（原来被 max 276 卡住），390 档 170px（与原来基本一致）。 */
  function coverCardWidth(viewportW: number): number {
    return Math.min(400, Math.max(170, viewportW * 0.3));
  }

  /** 封面流轨道的版式 class：grid=网格平铺 / row=横向滑动 / stack=层叠卡；coverflow 走 3D 舞台 */
  const flowClass = computed(() => {
    if (coverFlowStyle.value === 'grid') return 'preview__flow--grid';
    if (coverFlowStyle.value === 'row') return 'preview__flow--row';
    if (coverFlowStyle.value === 'stack') return 'preview__flow--stack';
    return '';
  });

  /** 每张卡片的 3D 变换（激活项居中突出，左右依次后退旋转；stack 层叠则按环形偏移叠卡）
   *  grid / row 版式不用 3D：transform 留空，由 CSS 网格/横排接管。 */
  const cfCards = computed(() => {
    const style = coverFlowStyle.value;
    const flat = style === 'grid' || style === 'row';
    const ratio = coverCardWidth(cfViewportW.value) / CF.baseCard;
    // 间距/偏移/景深随卡片同比放大：卡片变大时邻座不会挤成一团
    const spacing = CF.spacing * ratio;
    const pad = CF.centerOffset * ratio;
    const zDepth = CF.zDepth * ratio;
    const total = gallery.value.length;
    return gallery.value.map((image, index) => {
      if (flat) {
        return {
          image,
          index,
          active: index === galleryIndex.value,
          hidden: false,
          zIndex: 1,
          transform: ''
        };
      }
      // 环形取邻：第 1 张的左邻是最后一张。线性排列时第一张左侧会空一大片，
      // 看着像版式缺了一块；环形后任意位置左右都有卡片，首尾切换也不断层。
      let offset = index - galleryIndex.value;
      if (offset > total / 2) offset -= total;
      else if (offset < -total / 2) offset += total;
      const abs = Math.abs(offset);
      const active = offset === 0;
      const sign = Math.sign(offset);
      if (style === 'stack') {
        // 层叠轮播：近处大卡盖在前排，身后两侧露边；比 coverflow 更「叠」——
        // 横向偏移小、以 Z 后退 + 缩放为主，像一摞照片抽出来一张。
        const tx = sign * Math.min(abs, 3) * 14 * ratio;
        const ty = Math.min(abs, 3) * 6 * ratio;
        const tz = -abs * 28 * ratio;
        const scale = active ? 1 : Math.max(0.72, 0.92 - abs * 0.06);
        return {
          image,
          index,
          active,
          hidden: abs > 4,
          zIndex: 100 - abs,
          transform: `translate(-50%, -50%) translate(${tx}px, ${ty}px) translateZ(${tz}px) scale(${scale})`
        };
      }
      const tx = active ? 0 : offset * spacing + sign * pad;
      const tz = active ? zDepth : -abs * 35 * ratio;
      const rotY = active ? 0 : -sign * CF.rotateY;
      const scale = active ? 1.04 : 0.92;
      return {
        image,
        index,
        active,
        hidden: abs > 5,
        zIndex: 100 - abs,
        transform: `translate(-50%, -50%) translateX(${tx}px) translateZ(${tz}px) rotateY(${rotY}deg) scale(${scale})`
      };
    });
  });

  /** 点卡片：点激活的那张放大看，点两侧的就切过去 */
  function onCoverClick(index: number): void {
    if (index === galleryIndex.value) openLightbox();
    else galleryGo(index);
  }

  /** 窗口尺寸同步：卡片尺寸与间距连续重算 */
  function syncCoverViewport(): void {
    cfViewportW.value = window.innerWidth;
  }

  /** 方向键切图：编辑弹窗/灯箱开着、焦点在输入控件里时不抢按键 */
  function onCoverKey(event: KeyboardEvent): void {
    if (gallery.value.length < 2 || editing.value || lightboxOpen.value) return;
    const target = event.target as HTMLElement | null;
    if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
    if (event.key === 'ArrowRight') {
      galleryNext();
      event.preventDefault();
    } else if (event.key === 'ArrowLeft') {
      galleryPrev();
      event.preventDefault();
    }
  }

  /** 触摸横滑切图（`touch-action:pan-y` 把纵向滚动留给页面） */
  let coverTouchX = 0;
  function onCoverTouchStart(event: TouchEvent): void {
    coverTouchX = event.changedTouches[0]?.screenX ?? 0;
  }
  function onCoverTouchEnd(event: TouchEvent): void {
    const endX = event.changedTouches[0]?.screenX ?? 0;
    const diff = coverTouchX - endX;
    if (Math.abs(diff) <= 35) return;
    if (diff > 0) galleryNext();
    else galleryPrev();
  }

  /**
   * 滚轮切图：只在封面流舞台内 `preventDefault`，页面其他区域照常滚动。
   * [!] 带 220ms 锁：触控板/鼠标滚轮一次会喷出一串事件，不锁的话一下翻十几张。
   */
  let coverWheelLock = false;
  function onCoverWheel(event: WheelEvent): void {
    if (gallery.value.length < 2 || editing.value || lightboxOpen.value) return;
    event.preventDefault();
    if (coverWheelLock) return;
    // 横向滚轮优先（触控板横滑），否则用纵向
    const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
    if (Math.abs(delta) <= 12) return;
    coverWheelLock = true;
    if (delta > 0) galleryNext();
    else galleryPrev();
    setTimeout(() => {
      coverWheelLock = false;
    }, 220);
  }

  onMounted(() => {
    syncCoverViewport();
    window.addEventListener('resize', syncCoverViewport);
    window.addEventListener('keydown', onCoverKey);
  });
  onBeforeUnmount(() => {
    window.removeEventListener('resize', syncCoverViewport);
    window.removeEventListener('keydown', onCoverKey);
  });

  return {
    flowClass,
    cfCards,
    onCoverClick,
    onCoverKey,
    onCoverTouchStart,
    onCoverTouchEnd,
    onCoverWheel,
    syncCoverViewport
  };
}

/**
 * 公用 · 封面设置弹窗类型
 *
 * @author yijiu2025
 * @since 2026-12-18
 */

/** 弹窗里可切换的一个封面目标（库页集合 / 条目封面 / 条目展示图 / 目录） */
export interface CoverDialogTarget {
  /** 目标键（cover / display / collection…） */
  key: string;
  /** 标题里显示的目标名 */
  label: string;
  /** 目标补充说明（如：库页入口卡片） */
  sub?: string;
  /** 现值：自包含 HTML 片段 */
  html: string;
  /** 现值：图片 URL */
  url: string;
  /** 封面显示位置（CSS object-position，如 `"50% 50%"`）；仅图片型封面使用 */
  position?: string;
}

/** 预览尺寸 id（对应封面实际展示的三种容器） */
export type CoverPreviewSizeId = 'card' | 'banner' | 'wide';

/** 预览尺寸：比例与真实容器对齐，避免弹窗里好看、落到页面被裁切 */
export interface CoverPreviewSize {
  id: CoverPreviewSizeId;
  /** 尺寸名（如：卡片） */
  label: string;
  /** CSS aspect-ratio */
  ratio: string;
  /** 比例文案（如：1:1） */
  ratioLabel: string;
  /** 对应真实容器说明 */
  hint: string;
  /** 按真实容器宽度展示（px）；不填则铺满弹窗预览区 */
  width?: number;
}

/**
 * 封面实际出现过的容器：
 *   · 卡片：库页格子 / 集合入口，1:1，实际 132×132（`.lib__tile-art`）；
 *   · 横幅：集合预览弹窗封面条，16:6（`.c-pv-cover__frame`）；
 *   · 宽屏：详情页展示大图，16:9。
 */
export const COVER_PREVIEW_SIZES: readonly CoverPreviewSize[] = [
  { id: 'card', label: '卡片', ratio: '1 / 1', ratioLabel: '1:1', hint: '库页格子 132×132', width: 132 },
  { id: 'banner', label: '横幅', ratio: '16 / 6', ratioLabel: '16:6', hint: '集合预览条' },
  { id: 'wide', label: '宽屏', ratio: '16 / 9', ratioLabel: '16:9', hint: '详情页大图' }
];

<script setup lang="ts">
/**
 * 公用 · 封面设置弹窗（预设 / 上传 / 图片 URL / 代码四页）
 *
 * 形态对齐库页「设置封面」：标题 + 可选目标切换 + 四页 tab + 预览 + 清除 / 取消 / 保存。
 * 库页集合封面、集合管理、条目「封面 / 展示图」、新建目录封面都复用这一份；
 * 纯逻辑（预设 / 文件转 HTML / 压缩 / 400KB 上限）收在 `utils/cover-editor`，
 * 提示词收在 `utils/cover-prompt`。
 *
 * 数据流：父级传 `targets`（每个目标的现值 `html` / `url`）与 `title`，
 * 保存 / 清除通过事件抛回父级执行，父级刷新 `targets` 后弹窗自动对齐。
 *
 * @author yijiu2025
 * @since 2026-12-18
 */
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { createLogger } from 'wb-logkit';
import BlockIcon from '@/components/BlockIcon.vue';
import { COVER_PREVIEW_SIZES, type CoverDialogTarget, type CoverPreviewSizeId } from './cover-dialog';
import { buildCoverPrompt, COVER_BRIEF_PLACEHOLDER } from '@/utils/cover-prompt';
import {
  COVER_HTML_MAX,
  COVER_PRESETS,
  COVER_TAB_LABELS,
  COVER_ZOOM_MAX,
  COVER_ZOOM_MIN,
  DEFAULT_COVER_POSITION,
  coverImageStyle,
  emptyCoverTabs,
  fileToCoverHtml,
  formatCoverPosition,
  normalizeCoverPosition,
  parseCoverPosition,
  unwrapCoverImageHtml,
  type CoverEditorTab,
  type CoverHtmlByTab,
  type CoverSavePayload
} from '@/utils/cover-editor';
import { onMaskClick, onMaskPointerDown } from '@/utils/mask-click';

const log = createLogger('vault:cover-dialog');

const props = withDefaults(
  defineProps<{
    /** 弹窗标题（如：设置封面 · 台灯） */
    title: string;
    /** 可编辑的目标；单目标时不显示切换栏 */
    targets: CoverDialogTarget[];
    /** 保存 / 清除进行中（禁用按钮与上传） */
    busy?: boolean;
    /** 父级保存 / 清除失败原因 */
    error?: string;
  }>(),
  { busy: false, error: '' }
);

const emit = defineEmits<{
  /** 关闭弹窗 */
  (e: 'close'): void;
  /**
   * 保存当前目标（显式类型，不做嗅探推断）
   *
   * `type`: 'image'（上传图片，value 为原始 File）/ 'url'（图片外链）/'html'（自包含 HTML）；
   * `position` 仅图片型封面携带（`"X% Y%"` 或带缩放的 `"X% Y% Z%"`）；HTML 封面不传，
   * 父级据此保留原位置、不覆盖。
   */
  (e: 'save', payload: CoverSavePayload): void;
  /** 清除当前目标 */
  (e: 'clear', key: string): void;
}>();

/* ── 1. 本地状态 ─────────────────────────────────────────────────────── */

const activeKey = ref(props.targets[0]?.key ?? '');
const tab = ref<CoverEditorTab>('code');
const tabs = ref<CoverHtmlByTab>(emptyCoverTabs());
/** 上传页选中的原始文件（保存时按 type:'image'/'html' 原样交给父级，不再转字符串） */
const uploadFile = ref<File | null>(null);
const coverUrl = ref('');
const reading = ref(false);
const dragging = ref(false);
const fileInput = ref<HTMLInputElement | null>(null);
const internalError = ref('');

const promptBrief = ref('');
const prompt = computed(() => buildCoverPrompt(promptBrief.value));
const promptCopied = ref(false);
const promptOpen = ref(false);
let promptTimer: ReturnType<typeof setTimeout> | undefined;

/** 预览尺寸：按真实容器比例切换（卡片 1:1 / 横幅 16:6 / 宽屏 16:9） */
const previewSizeId = ref<CoverPreviewSizeId>('card');
const activePreviewSize = computed(
  () => COVER_PREVIEW_SIZES.find(size => size.id === previewSizeId.value) ?? COVER_PREVIEW_SIZES[0]
);
const activeTarget = computed<CoverDialogTarget | null>(
  () => props.targets.find(t => t.key === activeKey.value) ?? props.targets[0] ?? null
);
const currentHtml = computed(() => tabs.value[tab.value]);
const busy = computed(() => props.busy || reading.value);
const shownError = computed(() => internalError.value || props.error);

/* ── 封面显示位置（仅图片型封面：可视化裁剪编辑） ───────────────────── */

/** 当前编辑的位置 + 缩放（`"X% Y%"` 或 `"X% Y% Z%"`，默认居中、100%） */
const coverPosition = ref(DEFAULT_COVER_POSITION);
const parsedPosition = computed(() => parseCoverPosition(coverPosition.value));
const positionX = computed(() => parsedPosition.value.x);
const positionY = computed(() => parsedPosition.value.y);
const coverZoom = computed(() => parsedPosition.value.zoom);

/** 当前预览比例（宽 / 高，从 activePreviewSize.ratio 解析，如 `1 / 1` → 1） */
const previewRatio = computed<number>(() => {
  const [w, h] = activePreviewSize.value.ratio.split('/').map(part => Number(part.trim()));
  return w > 0 && h > 0 ? w / h : 1;
});

/**
 * 当前是否为「图片型」封面（URL / 上传图片 / 普通图片文件 → `<img>` 渲染）
 *
 * 预设 / 代码等自包含 HTML 封面不显示位置控件：它们靠内部代码排版，
 * `object-position` 对 iframe 无效。历史「URL 被包成 HTML」的包装体按图片识别。
 */
const isImageCover = computed<boolean>(() => {
  if (tab.value === 'url') return Boolean(coverUrl.value.trim() || activeTarget.value?.url);
  if (tab.value === 'upload') {
    // 上传图片会被包装成固定 `imageHtml` 结构（与历史包装体同构），只认这一层；
    // 普通自包含 HTML 里带 `<img>` 不算「图片型封面」，不显示位置控件
    return Boolean(unwrapCoverImageHtml(tabs.value.upload));
  }
  if (tab.value === 'code') {
    const html = tabs.value.code.trim();
    if (!html) return false;
    return Boolean(unwrapCoverImageHtml(html));
  }
  // 预设页：不展示位置控件（预设本身就是 HTML 动效）
  return false;
});

/** 预览框尺寸内联样式（宽高比随预览尺寸切换） */
const previewBoxStyle = computed<Record<string, string>>(() => {
  const size = activePreviewSize.value;
  return {
    width: size.width ? `${size.width}px` : '100%',
    aspectRatio: size.ratio
  };
});

/** 图片型封面 `<img>` 的内联样式：显示位置 + 缩放（外层框负责尺寸与裁剪） */
const previewImageStyle = computed<Record<string, string>>(() => coverImageStyle(coverPosition.value));

/** 上传页预览（iframe 包裹图片 HTML）注入位置样式后的 srcdoc */
const uploadPreviewSrcdoc = computed(() => injectPositionIntoImageHtml(tabs.value.upload, coverPosition.value));

/** 代码页 / 预览区：历史包装成的图片 HTML 也注入位置样式，普通 HTML 原样 */
const previewSrcdoc = computed(() =>
  isImageCover.value ? injectPositionIntoImageHtml(currentHtml.value, coverPosition.value) : currentHtml.value
);

/**
 * 把显示位置与缩放写进「图片 HTML」里的 img（上传页 / 历史包装体用 iframe 渲染时的预览）
 *
 * 直接改写原有 `img{...}` 规则里的 `object-fit:cover`（与渲染端 `coverImageStyle`
 * 同一套 `object-position + transform-origin + scale` 模型）：可反复调用，结果幂等；
 * 找不到 `object-fit` 规则时原样返回。
 *
 * @param html 自包含 HTML（`imageHtml` / `coverImageHtml` 固定包装体）
 * @param position `"X% Y%"` 或 `"X% Y% Z%"`
 * @returns 注入样式后的 HTML
 */
function injectPositionIntoImageHtml(html: string, position: string): string {
  const text = String(html || '');
  if (!text) return text;
  const { x, y, zoom } = parseCoverPosition(position);
  const pos = `${x}% ${y}%`;
  const extra =
    zoom === 100
      ? `object-position:${pos}`
      : `object-position:${pos};transform-origin:${pos};transform:scale(${zoom / 100})`;
  // 先清掉历史注入过的 position / 缩放（旧页面 / 多次调用不叠层）
  const cleaned = text
    .replace(/;?object-position:[^;}]*/g, '')
    .replace(/;?transform-origin:[^;}]*/g, '')
    .replace(/;?transform:scale\([^)]*\)/g, '');
  if (!/object-fit:\s*cover/.test(cleaned)) return text;
  return cleaned.replace(/object-fit:\s*cover/g, `object-fit:cover;${extra}`);
}

/* ── 图片型封面的「原始图片地址」（裁剪画布用） ───────────────────────── */

/**
 * 图片型封面的原始图片地址（裁剪编辑画布的唯一来源）
 *
 * 取当前 tab 的图片 URL；上传 / 代码页若是历史包装成 `coverImageHtml` 的图片也能还原。
 * 非图片型封面或读不到地址返回空串（裁剪区不渲染）。
 */
const imageSourceUrl = computed<string>(() => {
  if (!isImageCover.value) return '';
  if (tab.value === 'url') return coverUrl.value.trim() || activeTarget.value?.url || '';
  if (tab.value === 'upload') return unwrapCoverImageHtml(tabs.value.upload);
  if (tab.value === 'code') return unwrapCoverImageHtml(tabs.value.code.trim());
  return '';
});

/** 原图自然尺寸（`naturalWidth × naturalHeight`；加载成功后才可裁剪） */
const imageSize = ref<{ w: number; h: number } | null>(null);
const cropReady = computed(() => Boolean(imageSourceUrl.value && imageSize.value && imageSize.value.w > 0));

/** 原图尺寸随图片地址 / 图片加载回调刷新 */
function onCropImageLoad(event: Event): void {
  const el = event.target as HTMLImageElement;
  imageSize.value = el.naturalWidth && el.naturalHeight ? { w: el.naturalWidth, h: el.naturalHeight } : null;
}

watch(imageSourceUrl, () => {
  imageSize.value = null;
});

/**
 * 裁剪画布几何（完整原图 contain 在画布内，叠一个「预览比例 + 缩放」裁剪窗口）
 *
 * 渲染模型（与 `coverImageStyle` 完全同构）：
 *   · `object-fit: cover` 在 `z = 1` 时可见区 = 窗口 `winW0 × winH0`（原图显示坐标）；
 *   · `transform: scale(z)` + `transform-origin: X% Y%` 后可见窗口缩小为
 *     `winW0 / z × winH0 / z`，窗口在完整图内的可移动范围 = `display - win`；
 *   · 窗口位置 = 位置百分比 × 可移动范围（0% 贴左上，100% 贴右下）。
 * 用户拖动（或点一下）改位置，缩放改 z：两者都即时反映到裁剪窗口与预览。
 */
interface CropGeometry {
  /** 完整原图在画布里的显示尺寸（px） */
  displayW: number;
  displayH: number;
  /** 裁剪窗口尺寸（px） */
  winW: number;
  winH: number;
  /** 窗口可移动范围（px；0 = 该方向已贴满） */
  overflowX: number;
  overflowY: number;
  draggableX: boolean;
  draggableY: boolean;
  /** 窗口左 / 上边缘在画布坐标系里的位置（px） */
  offsetX: number;
  offsetY: number;
  /** 当前缩放倍数（1 = cover 铺满） */
  zoom: number;
}

/** 画布最大展示尺寸（完整原图按 contain 缩进这个框） */
const CROP_MAX_W = 280;
const CROP_MAX_H = 210;

const cropGeometry = computed<CropGeometry | null>(() => {
  const size = imageSize.value;
  if (!size || size.w <= 0 || size.h <= 0) return null;
  const ratio = previewRatio.value;
  const scale = Math.min(CROP_MAX_W / size.w, CROP_MAX_H / size.h);
  const displayW = Math.max(1, Math.round(size.w * scale));
  const displayH = Math.max(1, Math.round(size.h * scale));
  const imageRatio = displayW / displayH;
  // cover 在 z=1 时的可见窗口：原图更宽 → 左右裁；原图更高 → 上下裁
  const winW0 = imageRatio > ratio ? displayH * ratio : displayW;
  const winH0 = imageRatio > ratio ? displayH : displayW / ratio;
  const zoom = coverZoom.value / 100;
  const winW = winW0 / zoom;
  const winH = winH0 / zoom;
  const overflowX = Math.max(0, displayW - winW);
  const overflowY = Math.max(0, displayH - winH);
  return {
    displayW,
    displayH,
    winW,
    winH,
    overflowX,
    overflowY,
    draggableX: overflowX >= 1,
    draggableY: overflowY >= 1,
    offsetX: (positionX.value / 100) * overflowX,
    offsetY: (positionY.value / 100) * overflowY,
    zoom
  };
});

/** 画布内联尺寸（按 contain 后的原图纵横比，窄屏被 max-width 缩小时高度同比缩放） */
const cropCanvasStyle = computed<Record<string, string>>(() => {
  const g = cropGeometry.value;
  if (!g) return { width: `${CROP_MAX_W}px`, aspectRatio: `${CROP_MAX_W} / ${CROP_MAX_H}` };
  return { width: `${g.displayW}px`, aspectRatio: `${g.displayW} / ${g.displayH}` };
});

/** 裁剪窗口内联样式（绝对定位在完整显示图上，百分比实时跟随位置） */
const cropWindowStyle = computed<Record<string, string>>(() => {
  const g = cropGeometry.value;
  if (!g) return { left: '0%', top: '0%', width: '100%', height: '100%' };
  return {
    left: `${(g.offsetX / g.displayW) * 100}%`,
    top: `${(g.offsetY / g.displayH) * 100}%`,
    width: `${(g.winW / g.displayW) * 100}%`,
    height: `${(g.winH / g.displayH) * 100}%`
  };
});

/** 能否拖动整幅画面（任一方向有溢出） */
const cropMovable = computed(() => Boolean(cropGeometry.value?.draggableX || cropGeometry.value?.draggableY));

/** 拖拽状态：拖动开始时记下窗口偏移与指针坐标，移动时按像素差更新偏移 */
const cropDrag = ref<{
  pointerId: number;
  startX: number;
  startY: number;
  originOffsetX: number;
  originOffsetY: number;
} | null>(null);
const cropDragging = computed(() => cropDrag.value !== null);

/** 本次 pointerdown 后是否真的拖动过（用于过滤拖动结束后的 click，避免误跳位） */
let cropMoved = false;

/** 画布元素（拿它的像素尺寸把拖拽距离换算成「显示图单位」） */
const cropCanvasRef = ref<HTMLElement | null>(null);

/** 开始拖动画布（拖动的是可见裁剪窗口 / 画面） */
function onCropPointerDown(event: PointerEvent): void {
  if (!cropReady.value || props.busy) return;
  const g = cropGeometry.value;
  if (!g || !(g.draggableX || g.draggableY)) return;
  cropMoved = false;
  cropDrag.value = {
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    originOffsetX: g.offsetX,
    originOffsetY: g.offsetY
  };
  try {
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  } catch {
    /* 某些环境不支持 pointer capture：退化为 document 级别没问题 */
  }
  event.preventDefault();
}

/** 拖动中：像素位移 → 窗口偏移（px）→ `object-position` 百分比 */
function onCropPointerMove(event: PointerEvent): void {
  const drag = cropDrag.value;
  const g = cropGeometry.value;
  const canvas = cropCanvasRef.value;
  if (!drag || !g || !canvas) return;
  const rect = canvas.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;
  // 画布可能被窄屏 max-width 缩小：把屏幕像素位移换算回画布布局单位
  const dx = (event.clientX - drag.startX) * (g.displayW / rect.width);
  const dy = (event.clientY - drag.startY) * (g.displayH / rect.height);
  // 窗口随指针移动；窗口相对完整图右移 = 显示原图更右侧 = object-position X 增大
  const nextOffsetX = g.draggableX ? drag.originOffsetX + dx : drag.originOffsetX;
  const nextOffsetY = g.draggableY ? drag.originOffsetY + dy : drag.originOffsetY;
  const nextX = g.draggableX ? (nextOffsetX / g.overflowX) * 100 : positionX.value;
  const nextY = g.draggableY ? (nextOffsetY / g.overflowY) * 100 : positionY.value;
  coverPosition.value = formatCoverPosition(nextX, nextY, coverZoom.value);
  cropMoved = true;
}

/** 结束拖动（pointerup / pointercancel / 失焦都收口） */
function onCropPointerUp(event?: PointerEvent): void {
  const drag = cropDrag.value;
  if (!drag) return;
  if (event && event.pointerId !== drag.pointerId) return;
  try {
    const target = event?.currentTarget as HTMLElement | null;
    if (target?.hasPointerCapture?.(drag.pointerId)) target.releasePointerCapture(drag.pointerId);
  } catch {
    /* 已释放 */
  }
  cropDrag.value = null;
}

/** 在画布上点一下：把该点挪到可见窗口中心（不拖动时也能快速定位） */
function onCropCanvasClick(event: MouseEvent): void {
  if (cropMoved) {
    cropMoved = false;
    return;
  }
  if (!cropReady.value || props.busy) return;
  if (event.detail > 1) return; // 忽略双击的第二下
  const g = cropGeometry.value;
  const canvas = cropCanvasRef.value;
  if (!g || !canvas) return;
  const rect = canvas.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;
  // 屏幕像素 → 画布布局单位（窄屏可能被 max-width 缩小）
  const clickX = ((event.clientX - rect.left) / rect.width) * g.displayW;
  const clickY = ((event.clientY - rect.top) / rect.height) * g.displayH;
  if (g.draggableX) {
    const offset = Math.min(g.overflowX, Math.max(0, clickX - g.winW / 2));
    coverPosition.value = formatCoverPosition((offset / g.overflowX) * 100, positionY.value, coverZoom.value);
  }
  if (g.draggableY) {
    const offset = Math.min(g.overflowY, Math.max(0, clickY - g.winH / 2));
    coverPosition.value = formatCoverPosition(positionX.value, (offset / g.overflowY) * 100, coverZoom.value);
  }
}

/** 修改缩放（100–400，取整并夹取）；位置保持不变 */
function setZoom(zoom: number): void {
  if (props.busy) return;
  coverPosition.value = formatCoverPosition(positionX.value, positionY.value, zoom);
}

/** 缩放滑块 input */
function onZoomInput(event: Event): void {
  setZoom(Number((event.target as HTMLInputElement).value));
}

/** 画布滚轮缩放（每次 5%，按住 Shift 每次 20%） */
function onCropWheel(event: WheelEvent): void {
  if (!cropReady.value || props.busy || !event.deltaY) return;
  event.preventDefault();
  const step = event.shiftKey ? 20 : 5;
  setZoom(coverZoom.value + (event.deltaY < 0 ? step : -step));
}

/** 位置或缩放是否偏离默认（居中 + 100%） */
const positionMoved = computed(() => coverPosition.value !== DEFAULT_COVER_POSITION);

/** 居中并恢复 100% 缩放 */
function resetPosition(): void {
  coverPosition.value = DEFAULT_COVER_POSITION;
}

/** 目标现值指纹：父级刷新后据此对齐编辑态 */
const sourceStamp = computed(() =>
  props.targets.map(t => `${t.key}:${t.html.length}:${t.html.slice(0, 24)}:${t.url}:${t.position || ''}`).join('|')
);

/* ── 2. 回填 ─────────────────────────────────────────────────────────── */

function resetFor(key: string): void {
  const target = props.targets.find(t => t.key === key) ?? props.targets[0];
  if (!target) return;
  activeKey.value = target.key;
  const html = String(target.html || '').trim();
  const url = String(target.url || '').trim();
  tabs.value = emptyCoverTabs();
  tabs.value.code = html;
  tab.value = html ? 'code' : url ? 'url' : 'code';
  coverUrl.value = html ? '' : url;
  coverPosition.value = normalizeCoverPosition(target.position) || DEFAULT_COVER_POSITION;
  internalError.value = '';
  dragging.value = false;
  promptBrief.value = '';
}

watch(
  sourceStamp,
  () => {
    if (!props.busy) resetFor(activeKey.value);
  },
  { immediate: true }
);

onBeforeUnmount(() => {
  if (promptTimer) clearTimeout(promptTimer);
});

/* ── 3. 动作 ─────────────────────────────────────────────────────────── */

function close(): void {
  if (props.busy) return;
  emit('close');
}

function setTarget(key: string): void {
  if (key === activeKey.value || props.busy) return;
  resetFor(key);
}

function setTab(next: CoverEditorTab): void {
  tab.value = next;
  internalError.value = '';
}

/**
 * 点预设：填入代码页 textarea（再次点同一个预设 = 清掉回到空代码）
 *
 * 预设只是「预填好的代码」，落库语义与手写代码完全一致（type:'html'）。
 */
function pickPreset(preset: (typeof COVER_PRESETS)[number]): void {
  tabs.value = { ...tabs.value, code: tabs.value.code === preset.html ? '' : preset.html };
  internalError.value = '';
}

/** 当前代码内容命中哪个预设（高亮用；手改过就不亮） */
const activePresetId = computed(() => COVER_PRESETS.find(preset => preset.html === tabs.value.code)?.id ?? '');

/**
 * 代码页布局自适应：预选态（点了预设还没开始编辑）输入框一行小尺寸；
 * 编辑态（聚焦 / 手改过 / 已有历史代码）预览缩小、输入框放大，编辑优先
 */
const codeFocused = ref(false);
const codeEditing = computed(() => codeFocused.value || (tabs.value.code.trim() !== '' && !activePresetId.value));

async function applyFile(file: File): Promise<void> {
  reading.value = true;
  internalError.value = '';
  try {
    const isHtmlFile = /\.html?$/i.test(file.name) || file.type === 'text/html';
    if (isHtmlFile) {
      // 上传 .html 文件：按自包含 HTML 处理（回填进代码页语义，走 iframe 渲染）
      const html = await file.text();
      if (html.length > COVER_HTML_MAX) {
        internalError.value = '封面太大（上限 400KB），换份小一点的';
        return;
      }
      uploadFile.value = null;
      tabs.value = { ...emptyCoverTabs(), code: html };
      tab.value = 'code';
      coverUrl.value = '';
      return;
    }
    // 图片文件：记住原始 File（保存时按 type:'image' 原样上交）；预览用包装体仅用于弹窗内展示
    const html = await fileToCoverHtml(file);
    if (html.length > COVER_HTML_MAX) {
      internalError.value = '封面太大（上限 400KB），换张小一点的图';
      return;
    }
    uploadFile.value = file;
    tabs.value = { ...tabs.value, upload: html };
    tab.value = 'upload';
    coverUrl.value = '';
  } catch (err) {
    log.warn('读取封面文件失败', { err });
    internalError.value = err instanceof Error ? err.message : '读取文件失败';
  } finally {
    reading.value = false;
  }
}

function onPickFile(event: Event): void {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (file) void applyFile(file);
}

function onDrop(event: DragEvent): void {
  dragging.value = false;
  if (reading.value) return;
  const file = event.dataTransfer?.files?.[0];
  if (file) void applyFile(file);
}

function clearEditing(): void {
  tabs.value = emptyCoverTabs();
  uploadFile.value = null;
  coverUrl.value = '';
  coverPosition.value = DEFAULT_COVER_POSITION;
  tab.value = 'code';
  internalError.value = '';
}

/** 清除当前目标 */
function clear(): void {
  if (props.busy) return;
  clearEditing();
  emit('clear', activeKey.value);
}

/**
 * 保存当前目标：类型从当前 tab 显式得出（不嗅探），图片型封面一并回传位置
 *
 *   · `url` tab → type:'url'，值为输入框里的 http(s) 地址；
 *   · `upload` tab → type:'image'（图片文件）或 'html'（上传的是 .html 文件），
 *     value 为原始 File，由父级经 `coverPayloadToFile` 压缩/包装后上传；
 *   · `code` tab → type:'html'，值为 textarea 里的自包含 HTML（预设是预填好的代码，同走这里）。
 */
function save(): void {
  if (busy.value) return;
  if (tab.value === 'url') {
    const value = coverUrl.value.trim();
    emit('save', { key: activeKey.value, type: 'url', value, position: normalizeCoverPosition(coverPosition.value) });
    return;
  }
  if (tab.value === 'upload') {
    const file = uploadFile.value;
    if (!file) return;
    const isHtmlFile = /\.html?$/i.test(file.name) || file.type === 'text/html';
    // 上传 .html 文件按 HTML 封面走 iframe 渲染；图片文件走 <img> 真图链路
    if (isHtmlFile) {
      emit('save', { key: activeKey.value, type: 'html', value: file });
    } else {
      emit('save', {
        key: activeKey.value,
        type: 'image',
        value: file,
        position: normalizeCoverPosition(coverPosition.value)
      });
    }
    return;
  }
  const value = currentHtml.value.trim();
  emit('save', { key: activeKey.value, type: 'html', value });
}
async function copyPrompt(): Promise<void> {
  const text = prompt.value;
  try {
    await navigator.clipboard.writeText(text);
    promptCopied.value = true;
    if (promptTimer) clearTimeout(promptTimer);
    promptTimer = setTimeout(() => (promptCopied.value = false), 1800);
  } catch (err) {
    log.warn('写入剪贴板失败，降级手动复制', { err });
    window.prompt('复制下面的提示词，贴给 AI 生成封面代码：', text);
  }
}

/** 当前目标是否已有内容（决定是否显示「清除」） */
const hasContent = computed(() => {
  const target = activeTarget.value;
  if (!target) return false;
  if (tab.value === 'url') return Boolean(coverUrl.value.trim() || target.url);
  return Boolean(currentHtml.value.trim() || target.html);
});
</script>

<template>
  <Teleport to="body">
    <div class="cvdlg-mask" @pointerdown="onMaskPointerDown" @click="onMaskClick($event, close)">
      <div class="cvdlg-modal" role="dialog" aria-modal="true" :aria-label="title">
        <div class="cvdlg-head">
          <strong>{{ title }}</strong>
          <button class="cvdlg-x" type="button" :disabled="busy" aria-label="关闭" title="关闭" @click="close">
            <BlockIcon name="x" />
          </button>
        </div>

        <div class="cvdlg-body">
          <!-- 目标切换：封面 / 展示图等（单目标不显示） -->
          <div v-if="targets.length > 1" class="cvdlg-targets" role="tablist" aria-label="编辑目标">
            <button
              v-for="target in targets"
              :key="target.key"
              class="cvdlg-target"
              :class="{ 'is-on': activeKey === target.key }"
              type="button"
              role="tab"
              :aria-selected="activeKey === target.key"
              :disabled="busy"
              @click="setTarget(target.key)"
            >
              {{ target.label }}
              <span v-if="target.sub" class="cvdlg-target-sub">{{ target.sub }}</span>
            </button>
          </div>

          <div class="cvdlg-tabs" role="tablist" aria-label="封面来源">
            <button
              v-for="item in ['code', 'upload', 'url'] as CoverEditorTab[]"
              :key="item"
              class="cvdlg-tab"
              :class="{ 'is-on': tab === item }"
              type="button"
              role="tab"
              :aria-selected="tab === item"
              @click="setTab(item)"
            >
              {{ COVER_TAB_LABELS[item] }}
            </button>
          </div>

          <!-- 预览尺寸：弹窗里的演示与实际容器同比例，不误导裁剪 -->
          <div v-if="!(tab === 'upload' && !tabs.upload)" class="cvdlg-sizes" role="tablist" aria-label="预览尺寸">
            <span class="cvdlg-sizes-label">预览尺寸</span>
            <div class="cvdlg-sizes-seg">
              <button
                v-for="size in COVER_PREVIEW_SIZES"
                :key="size.id"
                class="cvdlg-size"
                :class="{ 'is-on': previewSizeId === size.id }"
                type="button"
                role="tab"
                :aria-selected="previewSizeId === size.id"
                @click="previewSizeId = size.id"
              >
                {{ size.label }}
                <span class="cvdlg-size-ratio">{{ size.ratioLabel }}</span>
              </button>
            </div>
            <span class="cvdlg-size-hint">{{ activePreviewSize.hint }}</span>
          </div>

          <!-- 上传：未选文件只显示上传框；选完只显示预览（点预览可更换），不再同屏出现上传框 -->
          <div v-if="tab === 'upload'">
            <button
              v-if="!tabs.upload"
              class="cvdlg-dropzone"
              :class="{ 'is-drag': dragging }"
              type="button"
              :disabled="reading || busy"
              @click="fileInput?.click()"
              @dragover.prevent="dragging = true"
              @dragleave.prevent="dragging = false"
              @drop.prevent="onDrop"
            >
              <svg class="cvdlg-dropzone-icon" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  d="M12 16V4m0 0L7 9m5-5 5 5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.6"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
              <strong>{{ dragging ? '松开即可上传' : reading ? '读取中…' : '点击选择文件，或拖到这里' }}</strong>
              <span class="cvdlg-dropzone-hint">
                图片自动压到 640px 以内；GIF 保留动画；支持 SVG / HTML。上限 400KB，建议 1:1。
              </span>
            </button>
            <div v-else class="cvdlg-preview">
              <button
                class="cvdlg-preview-frame cvdlg-preview-frame--pick"
                :style="previewBoxStyle"
                type="button"
                :disabled="reading || busy"
                aria-label="点击更换封面"
                @click="fileInput?.click()"
                @dragover.prevent="dragging = true"
                @dragleave.prevent="dragging = false"
                @drop.prevent="onDrop"
              >
                <iframe
                  class="cvdlg-frame-fill"
                  :srcdoc="uploadPreviewSrcdoc"
                  sandbox="allow-scripts"
                  title="已上传封面预览"
                ></iframe>
                <span class="cvdlg-dropzone-change">{{
                  reading ? '读取中…' : dragging ? '松开即可上传' : '点击更换封面'
                }}</span>
              </button>
              <span class="cvdlg-preview-tag">{{ activePreviewSize.label }} · {{ activePreviewSize.ratioLabel }}</span>
            </div>
            <input
              ref="fileInput"
              class="cvdlg-file"
              type="file"
              accept="image/*,.svg,.html,.htm"
              @change="onPickFile"
            />
          </div>

          <!-- 图片 URL -->
          <div v-else-if="tab === 'url'" class="cvdlg-urlpage">
            <input v-model="coverUrl" class="input cvdlg-url" maxlength="500" placeholder="填图片 URL（http(s)）" />
            <p class="cvdlg-hint">填了就以这里的图片为准，会盖过预设 / 上传里的封面。</p>
          </div>

          <!-- 代码（预设并入：点预设即预填代码）；预选态输入框一行小尺寸，编辑态输入框放大、预览缩小 -->
          <div v-if="tab === 'code'" class="cvdlg-code" :class="{ 'is-editing': codeEditing }">
            <!-- 预设快捷项：点选填入下方 textarea，再点一次清空 -->
            <div class="cvdlg-presets" role="group" aria-label="预设封面">
              <button
                v-for="preset in COVER_PRESETS"
                :key="preset.id"
                class="cvdlg-preset"
                :class="{ 'is-on': activePresetId === preset.id }"
                type="button"
                @click="pickPreset(preset)"
              >
                <iframe
                  class="cvdlg-preset-thumb"
                  :srcdoc="preset.html"
                  sandbox=""
                  tabindex="-1"
                  aria-hidden="true"
                ></iframe>
                <span>{{ preset.label }}</span>
              </button>
            </div>
            <textarea
              v-model="tabs.code"
              class="input cvdlg-area"
              :rows="codeEditing ? 14 : 1"
              spellcheck="false"
              placeholder="<style>…</style><div>…</div>（自包含 HTML，内联 CSS/JS）"
              @focus="codeFocused = true"
              @blur="codeFocused = false"
            ></textarea>
            <p class="cvdlg-hint">在 sandbox iframe 里渲染：脚本能跑，但拿不到页面 cookie/DOM。上限 400KB。</p>

            <!-- 生成提示词：可折叠卡片；展开后「补一句 → 复制」一条动线 -->
            <section class="cvdlg-prompt" :class="{ 'is-open': promptOpen }">
              <button
                class="cvdlg-prompt-head"
                type="button"
                :aria-expanded="promptOpen"
                @click="promptOpen = !promptOpen"
              >
                <span class="cvdlg-prompt-ico" aria-hidden="true">
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.8"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  >
                    <path d="M12 3l1.7 4.3L18 9l-4.3 1.7L12 15l-1.7-4.3L6 9l4.3-1.7L12 3z" />
                    <path d="M19 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8.8-2z" />
                  </svg>
                </span>
                <span class="cvdlg-prompt-titles">
                  <strong>生成提示词</strong>
                  <span>补一句想要的内容，复制后贴给 AI 生成封面 HTML</span>
                </span>
                <svg
                  class="cvdlg-prompt-chev"
                  :class="{ 'is-open': promptOpen }"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <path d="M6 9l6 6 6-6" />
                </svg>
              </button>

              <div v-show="promptOpen" class="cvdlg-prompt-body">
                <div class="cvdlg-prompt-form">
                  <label class="cvdlg-prompt-field" for="cvdlg-brief">
                    <span class="cvdlg-prompt-label">补充：具体要生成啥内容（可选）</span>
                    <textarea
                      id="cvdlg-brief"
                      v-model="promptBrief"
                      class="input cvdlg-prompt-brief"
                      rows="2"
                      :placeholder="COVER_BRIEF_PLACEHOLDER"
                    ></textarea>
                  </label>
                  <button class="cvdlg-copybtn" :class="{ 'is-done': promptCopied }" type="button" @click="copyPrompt">
                    <svg
                      v-if="!promptCopied"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.9"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      aria-hidden="true"
                    >
                      <rect x="9" y="9" width="11" height="11" rx="2.2" />
                      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                    </svg>
                    <svg
                      v-else
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2.2"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M4 12.5l5 5L20 6.5" />
                    </svg>
                    <span>{{ promptCopied ? '已复制' : '复制提示词' }}</span>
                  </button>
                </div>
                <pre class="cvdlg-prompt-text">{{ prompt }}</pre>
              </div>
            </section>
          </div>

          <!-- 预览：上传页已在上面展示同一份预览，避免重复；代码页编辑态缩小腾出空间给输入框 -->
          <div v-if="tab !== 'upload'" class="cvdlg-preview" :class="{ 'is-mini': tab === 'code' && codeEditing }">
            <iframe
              v-if="currentHtml"
              class="cvdlg-preview-frame"
              :style="previewBoxStyle"
              :srcdoc="previewSrcdoc"
              sandbox="allow-scripts"
              title="封面预览"
            ></iframe>
            <div v-else-if="coverUrl" class="cvdlg-preview-frame" :style="previewBoxStyle">
              <img class="cvdlg-preview-img" :style="previewImageStyle" :src="coverUrl" alt="封面预览" />
            </div>
            <span v-else class="cvdlg-preview-empty">还没有封面内容</span>
            <span v-if="currentHtml || coverUrl" class="cvdlg-preview-tag">
              {{ activePreviewSize.label }} · {{ activePreviewSize.ratioLabel }}
            </span>
          </div>

          <!-- 显示位置与大小：仅图片型封面（URL / 上传图片 / 普通图片）可调；HTML 动效封面不适用 -->
          <section v-if="isImageCover" class="cvdlg-pos" aria-label="裁剪显示位置与大小">
            <div class="cvdlg-pos-head">
              <span class="cvdlg-pos-title">裁剪显示位置与大小</span>
              <span class="cvdlg-pos-hint">
                <template v-if="!imageSourceUrl">填好图片地址后，这里会出现可拖动的裁剪框</template>
                <template v-else-if="!cropReady">图片加载中…</template>
                <template v-else-if="cropMovable"
                  >拖动裁剪框（或点一下要保留的位置），滚轮 / 滑块缩放裁剪框大小</template
                >
                <template v-else>当前预览比例下整图刚好铺满，可拖动「大小」滑块放大取景</template>
              </span>
              <button class="cvdlg-pos-reset" type="button" :disabled="!positionMoved" @click="resetPosition">
                居中复位
              </button>
            </div>

            <div v-if="imageSourceUrl" class="cvdlg-pos-body">
              <div
                ref="cropCanvasRef"
                class="cvdlg-crop-canvas"
                :class="{
                  'is-dragging': cropDragging,
                  'is-ready': cropReady,
                  'is-static': cropReady && !cropMovable
                }"
                :style="cropCanvasStyle"
                role="group"
                aria-label="拖动调整封面显示区域"
                @pointerdown="onCropPointerDown"
                @pointermove="onCropPointerMove"
                @pointerup="onCropPointerUp"
                @pointercancel="onCropPointerUp"
                @click="onCropCanvasClick"
                @wheel="onCropWheel"
              >
                <img
                  class="cvdlg-crop-img"
                  :src="imageSourceUrl"
                  alt=""
                  draggable="false"
                  @load="onCropImageLoad"
                  @error="imageSize = null"
                />
                <template v-if="cropReady">
                  <!-- 窗口外压暗：用超大描边阴影圈出窗口，避免再算一层遮罩 -->
                  <span class="cvdlg-crop-shade" :style="cropWindowStyle" aria-hidden="true"></span>
                  <span class="cvdlg-crop-window" :style="cropWindowStyle" aria-hidden="true">
                    <span class="cvdlg-crop-tag">卡片显示</span>
                  </span>
                </template>
              </div>

              <div v-if="cropReady" class="cvdlg-zoom">
                <span class="cvdlg-zoom-label">大小</span>
                <button
                  class="cvdlg-zoom-btn"
                  type="button"
                  :disabled="busy || coverZoom <= COVER_ZOOM_MIN"
                  aria-label="缩小裁剪框"
                  title="缩小（每次 5%）"
                  @click="setZoom(coverZoom - 5)"
                >
                  −
                </button>
                <input
                  class="cvdlg-zoom-range"
                  type="range"
                  :min="COVER_ZOOM_MIN"
                  :max="COVER_ZOOM_MAX"
                  step="1"
                  :value="coverZoom"
                  :disabled="busy"
                  aria-label="裁剪框大小"
                  @input="onZoomInput"
                />
                <button
                  class="cvdlg-zoom-btn"
                  type="button"
                  :disabled="busy || coverZoom >= COVER_ZOOM_MAX"
                  aria-label="放大裁剪框"
                  title="放大（每次 5%）"
                  @click="setZoom(coverZoom + 5)"
                >
                  +
                </button>
                <span class="cvdlg-zoom-value">{{ coverZoom }}%</span>
              </div>

              <div class="cvdlg-crop-meta">
                <span class="cvdlg-crop-ratio">{{ activePreviewSize.label }} · {{ activePreviewSize.ratioLabel }}</span>
                <span class="cvdlg-crop-value"
                  >水平 {{ positionX }}% · 垂直 {{ positionY }}% · 大小 {{ coverZoom }}%</span
                >
              </div>
            </div>

            <div v-else class="cvdlg-pos-empty">先填图片 URL 或上传图片，才能拖动裁剪显示区域。</div>
          </section>

          <p v-if="shownError" class="cvdlg-error" role="alert">{{ shownError }}</p>
        </div>

        <div class="cvdlg-foot">
          <button v-if="hasContent" class="btn btn--ghost" type="button" :disabled="busy" @click="clear">
            清除{{ activeTarget?.label || '封面' }}
          </button>
          <span class="cvdlg-foot-spacer"></span>
          <button class="btn btn--ghost" type="button" :disabled="props.busy" @click="close">取消</button>
          <button class="btn btn--primary" type="button" :disabled="busy" @click="save">
            {{ props.busy ? '保存中…' : '保存' }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped src="./cover-dialog.css"></style>

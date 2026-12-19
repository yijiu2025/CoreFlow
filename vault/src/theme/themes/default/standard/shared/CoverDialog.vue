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
  DEFAULT_COVER_POSITION,
  emptyCoverTabs,
  fileToCoverHtml,
  formatCoverPosition,
  normalizeCoverPosition,
  parseCoverPosition,
  unwrapCoverImageHtml,
  type CoverEditorTab,
  type CoverHtmlByTab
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
   * 保存当前目标（value 为空串 = 清除）
   *
   * `position` 仅图片型封面携带（`"X% Y%"`）；预设 / 代码等自包含 HTML 封面不传，
   * 父级据此保留原位置、不覆盖。
   */
  (e: 'save', payload: { key: string; value: string; position?: string }): void;
  /** 清除当前目标 */
  (e: 'clear', key: string): void;
}>();

/* ── 1. 本地状态 ─────────────────────────────────────────────────────── */

const activeKey = ref(props.targets[0]?.key ?? '');
const tab = ref<CoverEditorTab>('preset');
const tabs = ref<CoverHtmlByTab>(emptyCoverTabs());
const coverUrl = ref('');
const activePreset = ref('');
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

/* ── 封面显示位置（仅图片型封面：CSS object-position 焦点） ───────────── */

/** 当前编辑的位置（`"X% Y%"`，默认居中） */
const coverPosition = ref(DEFAULT_COVER_POSITION);
const positionX = computed(() => parseCoverPosition(coverPosition.value).x);
const positionY = computed(() => parseCoverPosition(coverPosition.value).y);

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

/** 预览框内联样式：图片型封面带 object-position，实时反映位置调整 */
const previewFrameStyle = computed<Record<string, string>>(() => {
  const size = activePreviewSize.value;
  const style: Record<string, string> = {
    width: size.width ? `${size.width}px` : '100%',
    aspectRatio: size.ratio
  };
  if (isImageCover.value) style.objectPosition = coverPosition.value;
  return style;
});

/** 上传页预览（iframe 包裹图片 HTML）注入位置样式后的 srcdoc */
const uploadPreviewSrcdoc = computed(() => injectPositionIntoImageHtml(tabs.value.upload, coverPosition.value));

/** 代码页 / 预览区：历史包装成的图片 HTML 也注入位置样式，普通 HTML 原样 */
const previewSrcdoc = computed(() =>
  isImageCover.value ? injectPositionIntoImageHtml(currentHtml.value, coverPosition.value) : currentHtml.value
);

/**
 * 把位置写进「图片 HTML」里的 img 规则（上传页 / 历史包装体用 iframe 渲染时的预览）
 *
 * 只替换既有的 `object-fit:cover` 规则，不改变结构；非图片 HTML 原样返回。
 *
 * @param html 自包含 HTML
 * @param position `"X% Y%"`
 * @returns 注入 object-position 后的 HTML
 */
function injectPositionIntoImageHtml(html: string, position: string): string {
  const text = String(html || '');
  if (!text || !position) return text;
  const safe = normalizeCoverPosition(position) || DEFAULT_COVER_POSITION;
  if (text.includes('object-position:')) {
    return text.replace(/object-position:[^;}]*/g, `object-position:${safe}`);
  }
  if (/object-fit:\s*cover/.test(text)) {
    return text.replace(/object-fit:\s*cover/g, `object-fit:cover;object-position:${safe}`);
  }
  return text;
}

/** 九宫格锚点预设（0 / 50 / 100） */
const POSITION_ANCHORS: ReadonlyArray<{ label: string; x: number; y: number }> = [
  { label: '左上', x: 0, y: 0 },
  { label: '上', x: 50, y: 0 },
  { label: '右上', x: 100, y: 0 },
  { label: '左', x: 0, y: 50 },
  { label: '中', x: 50, y: 50 },
  { label: '右', x: 100, y: 50 },
  { label: '左下', x: 0, y: 100 },
  { label: '下', x: 50, y: 100 },
  { label: '右下', x: 100, y: 100 }
];

/** 点九宫格锚点 */
function setPositionAnchor(x: number, y: number): void {
  coverPosition.value = formatCoverPosition(x, y);
}

/** 拖水平滑块（X） */
function setPositionX(event: Event): void {
  const value = Number((event.target as HTMLInputElement).value);
  coverPosition.value = formatCoverPosition(value, positionY.value);
}

/** 拖垂直滑块（Y） */
function setPositionY(event: Event): void {
  const value = Number((event.target as HTMLInputElement).value);
  coverPosition.value = formatCoverPosition(positionX.value, value);
}

/** 位置是否偏离默认居中 */
const positionMoved = computed(() => coverPosition.value !== DEFAULT_COVER_POSITION);

/** 居中复位 */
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
  tab.value = html ? 'code' : url ? 'url' : 'preset';
  coverUrl.value = html ? '' : url;
  coverPosition.value = normalizeCoverPosition(target.position) || DEFAULT_COVER_POSITION;
  activePreset.value = '';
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

function pickPreset(preset: (typeof COVER_PRESETS)[number]): void {
  activePreset.value = preset.id;
  tabs.value = { ...tabs.value, preset: preset.html };
  coverUrl.value = '';
  internalError.value = '';
}

async function applyFile(file: File): Promise<void> {
  reading.value = true;
  internalError.value = '';
  try {
    const html = await fileToCoverHtml(file);
    if (html.length > COVER_HTML_MAX) {
      internalError.value = '封面太大（上限 400KB），换张小一点的图';
      return;
    }
    tabs.value = { ...tabs.value, upload: html };
    tab.value = 'upload';
    coverUrl.value = '';
    activePreset.value = '';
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
  coverUrl.value = '';
  coverPosition.value = DEFAULT_COVER_POSITION;
  activePreset.value = '';
  tab.value = 'preset';
  internalError.value = '';
}

/** 清除当前目标 */
function clear(): void {
  if (props.busy) return;
  clearEditing();
  emit('clear', activeKey.value);
}

/** 保存当前目标：URL 页取输入框，其余页取当前 tab 的 HTML；图片型封面一并回传位置 */
function save(): void {
  if (busy.value) return;
  const value = tab.value === 'url' ? coverUrl.value.trim() : currentHtml.value.trim();
  if (isImageCover.value) {
    emit('save', { key: activeKey.value, value, position: normalizeCoverPosition(coverPosition.value) });
  } else {
    emit('save', { key: activeKey.value, value });
  }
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
              v-for="item in ['preset', 'upload', 'url', 'code'] as CoverEditorTab[]"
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

          <!-- 预设 -->
          <div v-if="tab === 'preset'" class="cvdlg-presets">
            <button
              v-for="preset in COVER_PRESETS"
              :key="preset.id"
              class="cvdlg-preset"
              :class="{ 'is-on': activePreset === preset.id }"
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

          <!-- 预览尺寸：弹窗里的演示与实际容器同比例，不误导裁剪 -->
          <div
            v-if="tab !== 'preset' && !(tab === 'upload' && !tabs.upload)"
            class="cvdlg-sizes"
            role="tablist"
            aria-label="预览尺寸"
          >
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
                :style="previewFrameStyle"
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
            <p class="cvdlg-hint">填了就以这里的图片为准，会盖过预设 / 上传 / 代码里的封面。</p>
          </div>

          <!-- 代码 -->
          <div v-else class="cvdlg-code">
            <textarea
              v-model="tabs.code"
              class="input cvdlg-area"
              rows="7"
              spellcheck="false"
              placeholder="<style>…</style><div>…</div>（自包含 HTML，内联 CSS/JS）"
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

          <!-- 预览：预设页不显示（卡片自带缩略图）；上传页已在上面展示同一份预览，避免重复 -->
          <div v-if="tab !== 'preset' && tab !== 'upload'" class="cvdlg-preview">
            <iframe
              v-if="currentHtml"
              class="cvdlg-preview-frame"
              :style="previewFrameStyle"
              :srcdoc="previewSrcdoc"
              sandbox="allow-scripts"
              title="封面预览"
            ></iframe>
            <img
              v-else-if="coverUrl"
              class="cvdlg-preview-frame"
              :style="previewFrameStyle"
              :src="coverUrl"
              alt="封面预览"
            />
            <span v-else class="cvdlg-preview-empty">还没有封面内容</span>
            <span v-if="currentHtml || coverUrl" class="cvdlg-preview-tag">
              {{ activePreviewSize.label }} · {{ activePreviewSize.ratioLabel }}
            </span>
          </div>

          <!-- 显示位置：仅图片型封面（URL / 上传图片 / 普通图片）可调；HTML 动效封面不适用 -->
          <section v-if="isImageCover" class="cvdlg-pos" aria-label="图片显示位置">
            <div class="cvdlg-pos-head">
              <span class="cvdlg-pos-title">显示位置</span>
              <span class="cvdlg-pos-hint">大图被容器裁剪时，保留哪一块作为画面主体</span>
              <button class="cvdlg-pos-reset" type="button" :disabled="!positionMoved" @click="resetPosition">
                居中复位
              </button>
            </div>
            <div class="cvdlg-pos-body">
              <div class="cvdlg-pos-grid" role="group" aria-label="位置锚点">
                <button
                  v-for="anchor in POSITION_ANCHORS"
                  :key="anchor.label"
                  class="cvdlg-pos-dot"
                  :class="{ 'is-on': positionX === anchor.x && positionY === anchor.y }"
                  type="button"
                  :aria-label="anchor.label"
                  :aria-pressed="positionX === anchor.x && positionY === anchor.y"
                  :title="anchor.label"
                  @click="setPositionAnchor(anchor.x, anchor.y)"
                ></button>
              </div>
              <div class="cvdlg-pos-sliders">
                <label class="cvdlg-pos-slider">
                  <span class="cvdlg-pos-slider-label">水平</span>
                  <input
                    type="range"
                    min="0"
                    max="100"
                    step="1"
                    :value="positionX"
                    aria-label="水平位置"
                    @input="setPositionX"
                  />
                  <span class="cvdlg-pos-value">{{ positionX }}%</span>
                </label>
                <label class="cvdlg-pos-slider">
                  <span class="cvdlg-pos-slider-label">垂直</span>
                  <input
                    type="range"
                    min="0"
                    max="100"
                    step="1"
                    :value="positionY"
                    aria-label="垂直位置"
                    @input="setPositionY"
                  />
                  <span class="cvdlg-pos-value">{{ positionY }}%</span>
                </label>
              </div>
            </div>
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

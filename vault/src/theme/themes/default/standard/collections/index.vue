<script setup lang="ts">
/**
 * 集合管理 · 版式（桌面端）
 *
 * 一棵可拖拽、可无限下钻的树。拖拽只做两件事：移动父级（`dropOn`）、同级排序（`reorder`），
 * 判定（能不能拖、拖哪算非法）全在容器里 —— 版式只报"谁被拖起 / 落在谁身上"。
 *
 * 新建 / + 子集 / 查看三个动作都收进弹窗：
 *   · 新建：挂在顶层；+ 子集：同一个弹窗但 prefill `parentId` 并显示落点面包屑；
 *   · 查看：只读弹窗（封面大图 + 条目列表），不直接跳库浏览。
 * 弹窗的开关与表单草稿是**纯 UI 状态**，留在版式里；提交走 ctx。
 *
 * 🔴 弹窗三条（item 版式同款，别漏）：
 *   ① `<Teleport to="body">` —— `.cols` 里卡片带 overflow，留在里面会被裁；
 *   ② 挂到 body 后不继承字号刻度，`.c-mask` 上重定义一遍；
 *   ③ Esc + 锁滚动挂 `watch(..., { immediate: true })` —— 漏了就是"Esc 关不掉、背景还能滚"。
 *
 * @author yijiu2025
 * @since 2026-12-07
 */
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import type {
  CollectionDraft,
  CollectionRow,
  CollectionsViewContext,
  PreviewItem
} from '@/theme/views/collections';
import { buildCoverPrompt, COVER_BRIEF_PLACEHOLDER } from '@/utils/cover-prompt';

const props = defineProps<{ ctx: CollectionsViewContext }>();

const {
  rows,
  loading,
  error,
  busy,
  editingId,
  editingName,
  draggingId,
  dropTargetId,
  createCollection,
  updateCollection,
  startRename,
  commitRename,
  cancelRename,
  remove,
  startDrag,
  hoverDrop,
  dropOn,
  reorder,
  loadPreview,
  openCollection,
  refresh
} = props.ctx;

/* ── 预设封面：代码生成，不引外部资源 ─────────────────────────────────── */

interface CoverPreset {
  id: string;
  label: string;
  html: string;
}

const COVER_PRESETS: CoverPreset[] = [
  {
    id: 'aurora',
    label: '极光',
    html: `<style>html,body{margin:0;height:100%;overflow:hidden;background:#0b1020}
.b{position:absolute;inset:-30%;background:radial-gradient(38% 38% at 30% 30%,#6366f1aa,transparent 70%),radial-gradient(34% 34% at 70% 68%,#22d3ee88,transparent 70%);animation:f 12s ease-in-out infinite alternate}
@keyframes f{from{transform:translate3d(-5%,-4%,0) scale(1)}to{transform:translate3d(5%,5%,0) scale(1.2)}}</style><div class="b"></div>`
  },
  {
    id: 'grid',
    label: '网格',
    html: `<style>html,body{margin:0;height:100%;overflow:hidden;background:#111827;background-image:linear-gradient(#6366f133 1px,transparent 1px),linear-gradient(90deg,#6366f133 1px,transparent 1px);background-size:24px 24px}
.o{position:absolute;inset:0;display:grid;place-items:center;color:#a5b4fc;font:600 13px system-ui;letter-spacing:2px}</style><div class="o">VAULT</div>`
  },
  {
    id: 'orb',
    label: '星球',
    html: `<style>html,body{margin:0;height:100%;overflow:hidden;background:radial-gradient(circle at 50% 55%,#312e81,#0b1020 70%)}
.o{position:absolute;left:50%;top:52%;width:55%;aspect-ratio:1;transform:translate(-50%,-50%);border-radius:50%;background:radial-gradient(circle at 35% 30%,#a5b4fc,#6366f1 45%,#312e81 80%);box-shadow:0 0 60px #6366f166;animation:p 9s ease-in-out infinite alternate}
@keyframes p{from{transform:translate(-50%,-50%) scale(.92)}to{transform:translate(-48%,-54%) scale(1.06)}}</style><div class="o"></div>`
  },
  {
    id: 'wave',
    label: '波浪',
    html: `<style>html,body{margin:0;height:100%;overflow:hidden;background:#0f172a}
.s{position:absolute;inset:auto -20% -30% -20%;height:90%;background:radial-gradient(ellipse at 50% 100%,#6366f1aa,transparent 60%);animation:w 7s ease-in-out infinite alternate}
@keyframes w{from{transform:translateY(6%) scaleY(.9)}to{transform:translateY(-4%) scaleY(1.12)}}</style><div class="s"></div>`
  }
];

/** 空草稿 */
function emptyDraft(parentId: number | null = null): CollectionDraft {
  return { name: '', parentId, cover: '', coverHtml: '', docMd: '' };
}

/**
 * 目录下拉框选项：顶层 + 全部集合（沿用 rows 的扁平顺序，缩进表示层级）。
 * 🔴 value 统一成字符串：原生 <select> 只认字符串值，数字 id 要靠 computed 转回去。
 */
const parentOptions = computed(() => [
  { value: '', label: '顶层（不挂在任何集合下）' },
  ...rows.value.map(row => ({ value: String(row.id), label: `${'— '.repeat(row.depth)}${row.name}` }))
]);

/** 下拉框 v-model：空串 ↔ null（顶层），其余字符串 ↔ 数字 id */
const parentSelectModel = computed<string>({
  get: () => (draft.value.parentId == null ? '' : String(draft.value.parentId)),
  set: value => {
    draft.value = { ...draft.value, parentId: value ? Number(value) : null };
  }
});

/**
 * 生成提示词：公用模板（格式限制 + 输出模板写死）+ 使用者填的"具体要生成啥"。
 * 内容空出来由用户填；没填时模板里保留占位说明，复制后自己替换也可。
 */
const promptBrief = ref('');
const generatedPrompt = computed(() => buildCoverPrompt(promptBrief.value));

/** 复制生成提示词：http 内网下 clipboard API 可能不可用，降级到 prompt 让用户手抄 */
const promptCopied = ref(false);
let copyTimer: ReturnType<typeof setTimeout> | undefined;

async function copyPrompt(): Promise<void> {
  const text = generatedPrompt.value;
  try {
    await navigator.clipboard.writeText(text);
    promptCopied.value = true;
    if (copyTimer) clearTimeout(copyTimer);
    copyTimer = setTimeout(() => {
      promptCopied.value = false;
    }, 1800);
  } catch {
    window.prompt('复制下面的提示词，贴给 AI 生成封面代码：', text);
  }
}

/* ── 新建 / 子集弹窗 ──────────────────────────────────────────────────── */

type EditorTab = 'preset' | 'upload' | 'code';

const formOpen = ref(false);
const draft = ref<CollectionDraft>(emptyDraft());
const editorTab = ref<EditorTab>('preset');
const activePreset = ref(COVER_PRESETS[0].id);
const formError = ref('');
const uploading = ref(false);
const coverInput = ref<HTMLInputElement | null>(null);

/**
 * 三个 tab 各自独立的封面 HTML，切换互不串台。
 * 提交时只取当前 tab 那一份；预览也只渲染当前 tab 的。
 */
const coverHtmlByTab = ref<Record<EditorTab, string>>({ preset: '', upload: '', code: '' });
const currentCoverHtml = computed(() => coverHtmlByTab.value[editorTab.value]);

/** 重置封面编辑态：三个 tab 内容清空，回到预设页 */
function resetCoverTabs(): void {
  coverHtmlByTab.value = { preset: '', upload: '', code: '' };
  editorTab.value = 'preset';
  activePreset.value = COVER_PRESETS[0].id;
}

/** 新建（顶层） */
function openCreate(): void {
  draft.value = emptyDraft(null);
  resetCoverTabs();
  editCoverId.value = null;
  editDocId.value = null;
  formError.value = '';
  formOpen.value = true;
}

/** + 子集：同一弹窗，锁定父级 */
function openChild(row: CollectionRow): void {
  draft.value = emptyDraft(row.id);
  resetCoverTabs();
  editCoverId.value = null;
  editDocId.value = null;
  formError.value = '';
  formOpen.value = true;
}

/** 编辑封面（改行的封面，不改名字/父级）：已有 coverHtml 放进代码 tab */
function openEditCover(row: CollectionRow): void {
  draft.value = { name: row.name, parentId: row.id, cover: row.cover, coverHtml: row.coverHtml, docMd: row.docMd };
  resetCoverTabs();
  coverHtmlByTab.value.code = row.coverHtml;
  editorTab.value = row.coverHtml ? 'code' : 'preset';
  activePreset.value = '';
  formError.value = '';
  editDocId.value = null;
  editCoverId.value = row.id;
  formOpen.value = true;
}

/** 编辑说明（只改 docMd，不动名字/父级/封面）：已有文字填进编辑区 */
function openEditDoc(row: CollectionRow): void {
  draft.value = { name: row.name, parentId: row.id, cover: row.cover, coverHtml: row.coverHtml, docMd: row.docMd };
  resetCoverTabs();
  activePreset.value = '';
  formError.value = '';
  editCoverId.value = null;
  editDocId.value = row.id;
  formOpen.value = true;
}

/** 非 null = 改封面模式（提交走 updateCollection，不新建） */
const editCoverId = ref<number | null>(null);
/** 非 null = 改说明模式（提交只带 docMd） */
const editDocId = ref<number | null>(null);

/** 选预设：写进 preset tab，清空 URL */
function pickPreset(preset: CoverPreset): void {
  activePreset.value = preset.id;
  coverHtmlByTab.value.preset = preset.html;
  draft.value = { ...draft.value, cover: '' };
}

/** 切 tab：各 tab 内容独立保留，预览只跟随当前 tab（打开对应 tab 才能看到对应内容） */
function setTab(tab: EditorTab): void {
  editorTab.value = tab;
}

/** 点上传 → 触发隐藏 file input */
function pickUpload(): void {
  coverInput.value?.click();
}

/**
 * 选完文件：图片走 canvas 压缩成 data URL 塞进 HTML；GIF/SVG/HTML 原样读。
 *
 * 🔴 GIF 绝不压缩：一压就掉帧变静图。SVG/HTML 是文本，data URL 直接内联。
 *    上限 400KB（后端 COVER_HTML_MAX）——超了提示换小图，而不是静默截断成半个标签。
 */
async function onPickFile(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  uploading.value = true;
  formError.value = '';
  try {
    const html = await fileToCoverHtml(file);
    if (html.length > 400_000) {
      formError.value = '封面太大（上限 400KB），换张小一点的图';
      return;
    }
    coverHtmlByTab.value.upload = html;
    draft.value = { ...draft.value, cover: '' };
    activePreset.value = '';
  } catch (err) {
    formError.value = err instanceof Error ? err.message : '读取文件失败';
  } finally {
    uploading.value = false;
  }
}

/** 文件 → 自包含 HTML（data URL 内联，无外部依赖） */
function fileToCoverHtml(file: File): Promise<string> {
  const isGif = /\.gif$/i.test(file.name) || file.type === 'image/gif';
  const isHtml = /\.html?$/i.test(file.name) || file.type === 'text/html';
  const isSvg = /\.svg$/i.test(file.name) || file.type === 'image/svg+xml';

  if (isHtml) return file.text();
  if (isGif || isSvg) {
    return readAsDataUrl(file).then(src => `<style>html,body{margin:0;height:100%;overflow:hidden;background:#0b1020}img{width:100%;height:100%;object-fit:cover;display:block}</style><img src="${src}" alt="">`);
  }
  return compressImage(file).then(src => `<style>html,body{margin:0;height:100%;overflow:hidden;background:#0b1020}img{width:100%;height:100%;object-fit:cover;display:block}</style><img src="${src}" alt="">`);
}

/** FileReader → data URL */
function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('文件读取失败'));
    reader.readAsDataURL(file);
  });
}

/** 图片压缩：最长边 640，WebP 0.82（不支持 WebP 回落 JPEG） */
function compressImage(file: File): Promise<string> {
  return readAsDataUrl(file).then(
    src =>
      new Promise<string>(resolve => {
        const img = new Image();
        img.onload = () => {
          const max = 640;
          const scale = Math.min(1, max / Math.max(img.width, img.height));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          const ctx2d = canvas.getContext('2d');
          if (!ctx2d) {
            resolve(src);
            return;
          }
          ctx2d.drawImage(img, 0, 0, canvas.width, canvas.height);
          const out = canvas.toDataURL('image/webp', 0.82);
          resolve(out.startsWith('data:image/webp') ? out : canvas.toDataURL('image/jpeg', 0.82));
        };
        img.onerror = () => resolve(src);
        img.src = src;
      })
  );
}

/** 提交新建 / 改封面 / 改说明 */
async function submitForm(): Promise<void> {
  formError.value = '';
  const name = draft.value.name.trim();
  if (!name) {
    formError.value = '集合名不能为空';
    return;
  }
  // 改说明：只带 docMd，不碰封面/名字/父级（避免顺手覆盖别处已存的内容）
  if (editDocId.value != null) {
    const ok = await updateCollection(editDocId.value, { docMd: draft.value.docMd });
    if (ok) formOpen.value = false;
    return;
  }
  if (editCoverId.value != null) {
    const ok = await updateCollection(editCoverId.value, {
      cover: draft.value.cover.trim(),
      coverHtml: currentCoverHtml.value.trim()
    });
    if (ok) formOpen.value = false;
    return;
  }
  const ok = await createCollection({
    name,
    parentId: draft.value.parentId,
    cover: draft.value.cover.trim(),
    coverHtml: currentCoverHtml.value.trim(),
    docMd: draft.value.docMd
  });
  if (ok) formOpen.value = false;
}

/* ── 预览弹窗 ──────────────────────────────────────────────────────────── */

const previewRow = ref<CollectionRow | null>(null);
const previewItems = ref<PreviewItem[]>([]);
const previewLoading = ref(false);
const previewError = ref('');

/**
 * 封面加载失败的条目地址
 *
 * 🔴 不能让 <img> 直接带 alt 渲染：文件被删 / 地址失效时浏览器会把 alt 文本铺满卡片，
 *     aspect-ratio 只给首选尺寸、内容仍能撑高 —— 表现为「一个巨大的空白卡 + 破图图标」。
 *    失败后换成首字占位，和库页卡片的兜底保持一致。
 */
const brokenPreviewCovers = ref<Set<string>>(new Set());

function markPreviewBroken(url: string): void {
  const next = new Set(brokenPreviewCovers.value);
  next.add(url);
  brokenPreviewCovers.value = next;
}

function showPreviewCover(url: string | null): boolean {
  return Boolean(url) && !brokenPreviewCovers.value.has(url as string);
}

/** 查看 → 打开预览弹窗（不导航） */
async function openPreview(row: CollectionRow): Promise<void> {
  error.value = '';
  previewRow.value = row;
  previewItems.value = [];
  brokenPreviewCovers.value = new Set();
  previewError.value = '';
  previewLoading.value = true;
  try {
    previewItems.value = await loadPreview(row);
  } finally {
    previewLoading.value = false;
  }
}

function closePreview(): void {
  previewRow.value = null;
}

/** 从预览进库浏览（唯一保留导航的入口，且由用户显式点） */
function goToLibrary(): void {
  const row = previewRow.value;
  if (!row) return;
  closePreview();
  openCollection(row);
}

/** 预览弹窗里的条目打开详情？本页不跳，交给库浏览；这里只展示列表。 */

/* ── 浮层共用：Esc + 锁滚动 ────────────────────────────────────────────── */

let scrollLocks = 0;
let scrollBefore = '';

function lockScroll(): void {
  if (scrollLocks === 0) {
    scrollBefore = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  }
  scrollLocks += 1;
}

function unlockScroll(): void {
  scrollLocks = Math.max(0, scrollLocks - 1);
  if (scrollLocks === 0) document.body.style.overflow = scrollBefore;
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape') return;
  if (previewRow.value) closePreview();
  else if (formOpen.value) formOpen.value = false;
}

/** 任一弹窗开着就锁滚动 + 听 Esc；immediate 必须有（挂载时可能已开） */
watch(
  [formOpen, previewRow],
  ([form, preview]) => {
    if (form || preview) {
      lockScroll();
      document.addEventListener('keydown', onKeydown);
    } else {
      unlockScroll();
      document.removeEventListener('keydown', onKeydown);
    }
  },
  { immediate: true }
);

onBeforeUnmount(() => {
  if (formOpen.value || previewRow.value) unlockScroll();
  document.removeEventListener('keydown', onKeydown);
});

/** 弹窗遮罩点击：必须是函数（v-mask-close 同款约束），不能直接写表达式 */
function onMaskClick(event: MouseEvent, close: () => void): void {
  if (event.target === event.currentTarget) close();
}

/** 新建弹窗的关闭函数（含重置编辑态） */
function closeForm(): void {
  formOpen.value = false;
  editCoverId.value = null;
  editDocId.value = null;
}

/** 弹窗标题 */
const formTitle = computed(() =>
  editDocId.value != null
    ? '编辑集合说明'
    : editCoverId.value != null
      ? '编辑集合封面'
      : draft.value.parentId != null
        ? '新建子集'
        : '新建集合'
);

/* ── 集合说明（纯文字） ──────────────────────────────────────────────── */

/** 说明编辑区是否显示：新建 / 子集 / 改说明模式显示；改封面模式不显示（各管各的） */
const docEditorVisible = computed(() => editCoverId.value == null);

/** 预览弹窗的封面源 */
const previewCoverSrc = computed(() => previewRow.value?.coverHtml || '');
</script>

<template>
  <div class="cols" data-mauth-view="default">
    <div class="page-head">
      <div>
        <h1>集合管理</h1>
      </div>
      <div class="cols__head-actions">
        <button class="btn btn--ghost btn--sm" type="button" :disabled="loading" @click="refresh">刷新</button>
        <button class="btn btn--primary btn--sm" type="button" @click="openCreate">+ 新建集合</button>
      </div>
    </div>

    <!-- 失败与空树分开画：请求失败时 `rows` 也是空的，否则会同时出现红字和
         「还没有集合」，把"没读到"说成"你还没建"。 -->
    <div v-if="error" class="panel empty cols__error">
      <strong>{{ error }}</strong>
      <button class="btn btn--ghost btn--sm" type="button" :disabled="loading" @click="refresh">重试</button>
    </div>

    <!-- 树 -->
    <section class="panel cols__tree">
      <div
        class="cols__root"
        :class="{ 'cols__root--drop': dropTargetId === null && draggingId != null }"
        @dragover.prevent="hoverDrop(null)"
        @dragleave="hoverDrop(null)"
        @drop.prevent="dropOn(null)"
      >
        拖到这里 = 移到顶层
      </div>

      <p v-if="!error && loading && !rows.length" class="empty">正在读取集合…</p>

      <div v-else-if="!error && !rows.length" class="empty">
        <strong>还没有集合</strong>
      </div>

      <ul v-else class="tree">
        <li
          v-for="row in rows"
          :key="row.id"
          class="tree__row"
          :class="{
            'tree__row--dragging': draggingId === row.id,
            'tree__row--drop': dropTargetId === row.id && draggingId !== row.id
          }"
          :style="{ paddingLeft: `${10 + row.depth * 20}px` }"
          draggable="true"
          @dragstart="startDrag(row)"
          @dragend="hoverDrop(null)"
          @dragover.prevent="hoverDrop(row.id)"
          @dragleave="hoverDrop(null)"
          @drop.stop.prevent="dropOn(row.id)"
        >
          <span class="tree__grip" aria-hidden="true">⋮⋮</span>
          <template v-if="editingId === row.id">
            <input
              v-model="editingName"
              class="input tree__rename"
              maxlength="100"
              @keydown.enter.prevent="commitRename"
              @keydown.esc="cancelRename"
            />
            <button class="btn btn--primary btn--sm" type="button" :disabled="busy" @click="commitRename">保存</button>
            <button class="btn btn--ghost btn--sm" type="button" @click="cancelRename">取消</button>
          </template>

          <template v-else>
            <span class="tree__name">{{ row.name }}</span>
            <span class="badge badge--muted">{{ row.itemCount }} 条</span>

            <span class="tree__actions">
              <button class="btn btn--ghost btn--sm" type="button" @click="openPreview(row)">查看</button>
              <button class="btn btn--ghost btn--sm" type="button" @click="openEditCover(row)">封面</button>
              <button class="btn btn--ghost btn--sm" type="button" @click="openEditDoc(row)">说明</button>
              <button
                v-if="row.canAddChild"
                class="btn btn--ghost btn--sm"
                type="button"
                @click="openChild(row)"
              >
                + 子集
              </button>
              <button class="btn btn--ghost btn--sm" type="button" @click="startRename(row)">改名</button>
              <button class="btn btn--ghost btn--sm" type="button" :disabled="busy" @click="reorder(row, -1)">↑</button>
              <button class="btn btn--ghost btn--sm" type="button" :disabled="busy" @click="reorder(row, 1)">↓</button>
              <button class="btn btn--danger btn--sm" type="button" :disabled="busy" @click="remove(row)">删除</button>
            </span>
          </template>
        </li>
      </ul>

      <p v-if="rows.length" class="cols__help hint">拖拽行可以改父级或排序；任意层级都能继续挂子集</p>
    </section>

    <!-- ── 新建 / 子集 / 编辑封面 弹窗 ─────────────────────────────────── -->
    <Teleport to="body">
      <div
        v-if="formOpen"
        class="c-mask"
        @click="onMaskClick($event, closeForm)"
      >
        <div class="c-modal" role="dialog" aria-modal="true" :aria-label="formTitle">
          <div class="c-modal__head">
            <strong>{{ formTitle }}</strong>
            <button class="c-modal__close" type="button" aria-label="关闭" title="关闭" @click="closeForm">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </div>

          <div class="c-modal__body">
            <div v-if="editCoverId == null && editDocId == null" class="c-field">
              <label class="c-label" for="cols-name">集合名</label>
              <input
                id="cols-name"
                v-model="draft.name"
                class="input"
                maxlength="100"
                placeholder="如：动效素材"
              />
            </div>

            <div v-if="editCoverId == null && editDocId == null" class="c-field">
              <label class="c-label" for="cols-parent">存放目录</label>
              <div class="c-select-wrap">
                <select id="cols-parent" v-model="parentSelectModel" class="input c-select">
                  <option v-for="opt in parentOptions" :key="opt.value" :value="opt.value">
                    {{ opt.label }}
                  </option>
                </select>
                <!-- 原生箭头无法做动画：去掉 appearance 后用 SVG chevron，hover/focus 旋转 -->
                <svg
                  class="c-select__arrow"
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
              </div>
            </div>

            <div v-if="editDocId == null" class="c-field">
              <span class="c-label">封面</span>
              <div class="c-tabs" role="tablist">
                <button
                  v-for="tab in (['preset', 'upload', 'code'] as EditorTab[])"
                  :key="tab"
                  class="c-tab"
                  :class="{ 'c-tab--on': editorTab === tab }"
                  type="button"
                  role="tab"
                  :aria-selected="editorTab === tab"
                  @click="setTab(tab)"
                >
                  {{ tab === 'preset' ? '预设' : tab === 'upload' ? '上传' : '代码' }}
                </button>
              </div>

              <!-- 预设 -->
              <div v-if="editorTab === 'preset'" class="c-presets">
                <button
                  v-for="preset in COVER_PRESETS"
                  :key="preset.id"
                  class="c-preset"
                  :class="{ 'c-preset--on': activePreset === preset.id }"
                  type="button"
                  @click="pickPreset(preset)"
                >
                  <iframe class="c-preset__thumb" :srcdoc="preset.html" sandbox="" tabindex="-1" aria-hidden="true"></iframe>
                  <span>{{ preset.label }}</span>
                </button>
              </div>

              <!-- 上传 -->
              <div v-else-if="editorTab === 'upload'" class="c-upload">
                <button class="btn btn--ghost btn--sm" type="button" :disabled="uploading" @click="pickUpload">
                  {{ uploading ? '读取中…' : '选择文件（图片 / GIF / SVG / HTML）' }}
                </button>
                <p class="c-hint">图片自动压到 640px 以内；GIF 保留动画。封面上限 400KB，建议 1:1。</p>
                <input
                  ref="coverInput"
                  class="c-file-input"
                  type="file"
                  accept="image/*,.svg,.html,.htm"
                  @change="onPickFile"
                />
              </div>

              <!-- 代码：直接填 HTML 片段 -->
              <div v-else class="c-code">
                <textarea
                  v-model="coverHtmlByTab.code"
                  class="input c-code__area"
                  rows="7"
                  spellcheck="false"
                  placeholder="<style>…</style><div>…</div>（自包含 HTML，内联 CSS/JS）"
                ></textarea>
                <p class="c-hint">在 sandbox iframe 里渲染：脚本能跑，但拿不到页面 cookie/DOM。上限 400KB。</p>
                <details class="c-prompt">
                  <summary class="c-prompt__summary">生成提示词（点开查看 · 可折叠）</summary>
                  <div class="c-prompt__inner">
                    <div class="c-prompt__head">
                      <button class="btn btn--ghost btn--sm" type="button" @click="copyPrompt">
                        {{ promptCopied ? '已复制' : '复制提示词' }}
                      </button>
                    </div>
                    <!-- 全文默认可见：复制后贴到别处输入框里再手动改也行 -->
                    <pre class="c-prompt__text">{{ generatedPrompt }}</pre>
                    <div class="c-prompt__optional">
                      <label class="c-label" for="cols-brief">补充：具体要生成啥内容（可选，填了会更新上面的提示词）</label>
                      <textarea
                        id="cols-brief"
                        v-model="promptBrief"
                        class="input c-prompt__brief"
                        rows="2"
                        :placeholder="COVER_BRIEF_PLACEHOLDER"
                      ></textarea>
                    </div>
                  </div>
                </details>
              </div>
            </div>

            <!-- 封面预览 + URL 兜底：预设页不显示（卡片自带缩略图），其余页只预览当前 tab 内容 -->
            <div v-if="editDocId == null && editorTab !== 'preset'" class="c-preview">
              <iframe
                v-if="currentCoverHtml"
                class="c-preview__frame"
                :srcdoc="currentCoverHtml"
                sandbox="allow-scripts"
                title="封面预览"
              ></iframe>
              <img v-else-if="draft.cover" class="c-preview__frame" :src="draft.cover" alt="封面预览" />
            </div>
            <input
              v-if="editDocId == null"
              v-model="draft.cover"
              class="input c-preview__url"
              maxlength="500"
              placeholder="或填图片 URL（http(s)），留空则用上面的封面"
            />

            <!-- ── 集合说明（纯文字，新建 / 子集 / 改说明模式） ───────────── -->
            <div v-if="docEditorVisible" class="c-field c-docedit">
              <label class="c-label" for="cols-doc">集合说明（纯文字）</label>
              <textarea
                id="cols-doc"
                v-model="draft.docMd"
                class="input c-docedit__area"
                rows="6"
                placeholder="写一段这个集合的说明、用法或备注…"
              ></textarea>
              <p class="c-hint">按原样保存和显示，不需要 Markdown 语法；上限 400KB。</p>
            </div>

            <p v-if="formError || error" class="c-error">{{ formError || error }}</p>
          </div>

          <div class="c-modal__foot">
            <button class="btn btn--ghost btn--sm" type="button" @click="closeForm">取消</button>
            <button
              class="btn btn--primary btn--sm"
              type="button"
              :disabled="busy || uploading || !draft.name.trim()"
              @click="submitForm"
            >
              {{ busy ? '保存中…' : editDocId != null ? '保存说明' : editCoverId != null ? '保存封面' : '创建' }}
            </button>
          </div>
        </div>
      </div>
    </Teleport>

    <!-- ── 查看：只读预览弹窗（封面 + 条目列表），不导航 ───────────────── -->
    <Teleport to="body">
      <div
        v-if="previewRow"
        class="c-mask c-mask--preview"
        @click="onMaskClick($event, closePreview)"
      >
        <div class="c-modal c-modal--preview" role="dialog" aria-modal="true" :aria-label="`预览 ${previewRow.name}`">
          <div class="c-modal__head">
            <strong>{{ previewRow.name }}</strong>
            <button class="c-modal__close" type="button" aria-label="关闭" title="关闭" @click="closePreview">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </div>

          <div class="c-modal__body">
            <div class="c-pv-cover">
              <iframe
                v-if="previewCoverSrc"
                class="c-pv-cover__frame"
                :srcdoc="previewCoverSrc"
                sandbox="allow-scripts"
                title="集合封面"
              ></iframe>
              <img v-else-if="previewRow.cover" class="c-pv-cover__frame" :src="previewRow.cover" alt="集合封面" />
              <div v-else class="c-pv-cover__empty">默认流光封面</div>
            </div>

            <!-- 集合说明：纯文字按原样显示（无说明不显示这块） -->
            <div v-if="previewRow.docMd" class="c-pv-doc">
              <p class="c-pv-doc__text">{{ previewRow.docMd }}</p>
            </div>

            <div class="c-pv-list">
              <p class="c-hint">这个集合下的条目（含子集，最多 12 条）</p>
              <p v-if="previewLoading" class="c-hint">读取中…</p>
              <div v-else-if="previewItems.length" class="c-pv-grid">
                <div v-for="item in previewItems" :key="item.publicId" class="c-pv-card">
                  <img
                    v-if="showPreviewCover(item.coverUrl)"
                    class="c-pv-card__img"
                    :src="item.coverUrl as string"
                    :alt="item.title"
                    @error="markPreviewBroken(item.coverUrl as string)"
                  />
                  <div v-else class="c-pv-card__ph" aria-hidden="true">{{ item.title.slice(0, 1) }}</div>
                  <div class="c-pv-card__meta">
                    <strong :title="item.title">{{ item.title }}</strong>
                    <span>{{ item.collectionName || '未归类' }}</span>
                  </div>
                </div>
              </div>
              <p v-else class="c-hint">这个集合还没有条目</p>
            </div>
          </div>

          <div class="c-modal__foot">
            <button class="btn btn--ghost btn--sm" type="button" @click="closePreview">关闭</button>
            <button class="btn btn--primary btn--sm" type="button" @click="goToLibrary">去库浏览看全部</button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.cols {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.cols__head-actions {
  display: flex;
  gap: 6px;
}

.cols__tree {
  padding: 10px 12px 12px;
}

.cols__root {
  padding: 8px 10px;
  margin-bottom: 8px;
  border: 1.5px dashed var(--mauth-border);
  border-radius: var(--mauth-radius-sm, 9px);
  font-size: 11.5px;
  color: var(--mauth-text-faint);
  text-align: center;
  transition: border-color 0.15s, color 0.15s, background-color 0.15s;
}

.cols__root--drop {
  border-color: var(--mauth-primary);
  color: var(--mauth-primary);
  background: color-mix(in srgb, var(--mauth-primary) 10%, transparent);
}

.tree {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.tree__row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 10px;
  border-radius: 8px;
  border: 1px solid transparent;
  font-size: 13px;
  background: transparent;
  transition: background-color 0.12s, border-color 0.12s, opacity 0.12s;
}

.tree__row:hover {
  background: var(--mauth-surface-2);
}

.tree__row--dragging {
  opacity: 0.45;
}

.tree__row--drop {
  border-color: var(--mauth-primary);
  background: color-mix(in srgb, var(--mauth-primary) 10%, transparent);
}

.tree__grip {
  color: var(--mauth-text-faint);
  font-size: 11px;
  letter-spacing: -2px;
  cursor: grab;
  user-select: none;
}

.tree__name {
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tree__actions {
  display: flex;
  align-items: center;
  gap: 1px;
  margin-left: auto;
  flex-wrap: wrap;
  justify-content: flex-end;
}

.tree__rename {
  max-width: 280px;
  min-height: 30px;
}

.cols__help {
  margin-top: 10px;
}

/* ── 弹窗（Teleport 到 body） ─────────────────────────────────────────── */

.c-mask {
  --fs-xs: 11px;
  --fs-sm: 12.5px;
  --fs-base: 14px;
  --fs-lg: 17px;
  position: fixed;
  inset: 0;
  /* 低于 confirm-mask(2000)：删除确认弹窗永远压得住；高于业务面板(70) */
  z-index: 1500;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  overflow: auto;
  background: color-mix(in srgb, var(--mauth-text) 38%, transparent);
  backdrop-filter: blur(2px);
  font-size: var(--fs-base);
  color: var(--mauth-text);
}

.c-mask--preview {
  z-index: 1400;
}

.c-modal {
  display: flex;
  flex-direction: column;
  width: 100%;
  max-width: min(760px, 94vw);
  max-height: min(820px, calc(100dvh - 40px));
  overflow: hidden;
  border: 1px solid var(--mauth-border-strong);
  border-radius: var(--mauth-radius);
  background: var(--mauth-surface);
  box-shadow: 0 24px 60px var(--mauth-shadow-color);
}

.c-modal--preview {
  max-width: min(880px, 94vw);
}

.c-modal__head,
.c-modal__foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 16px;
  flex: none;
}

.c-modal__head {
  border-bottom: 1px solid var(--mauth-border);
  font-size: var(--fs-lg);
}

.c-modal__close {
  display: inline-grid;
  place-items: center;
  width: 30px;
  height: 30px;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 8px;
  background: transparent;
  color: var(--mauth-text-mid);
  cursor: pointer;
  transition: color 0.18s ease, background 0.18s ease, transform 0.18s ease;
}

.c-modal__close svg {
  width: 17px;
  height: 17px;
}

.c-modal__close:hover {
  color: var(--mauth-warn, #f59e0b);
  background: color-mix(in srgb, var(--mauth-warn, #f59e0b) 14%, transparent);
  transform: rotate(90deg);
}

.c-modal__foot {
  border-top: 1px solid var(--mauth-border);
  justify-content: flex-end;
}

.c-modal__body {
  padding: 14px 16px;
  overflow: auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.c-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.c-label {
  font-size: var(--fs-sm);
  font-weight: 600;
}

.c-select-wrap {
  position: relative;
}

.c-select {
  cursor: pointer;
  appearance: none;
  -webkit-appearance: none;
  width: 100%;
  padding-right: 30px;
}

.c-select__arrow {
  position: absolute;
  right: 10px;
  top: 50%;
  width: 15px;
  height: 15px;
  margin-top: -7.5px;
  color: var(--mauth-text-faint);
  pointer-events: none;
  transition: transform 0.22s ease, color 0.22s ease;
}

.c-select-wrap:hover .c-select__arrow,
.c-select:focus-visible + .c-select__arrow {
  transform: rotate(180deg);
  color: var(--mauth-primary);
}

.c-prompt {
  border: 1px solid var(--mauth-border);
  border-radius: 8px;
  padding: 8px 10px;
  background: var(--mauth-surface-2);
}

.c-prompt__summary {
  cursor: pointer;
  font-size: var(--fs-sm);
  color: var(--mauth-primary);
  user-select: none;
}

.c-prompt__inner {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 8px;
}

.c-prompt__head {
  display: flex;
  align-items: center;
  justify-content: flex-end;
}

.c-prompt__text {
  margin: 0;
  max-height: 200px;
  overflow: auto;
  white-space: pre-wrap;
  word-break: break-word;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: var(--fs-xs);
  line-height: 1.5;
  color: var(--mauth-text-mid);
  background: var(--mauth-surface);
  border-radius: 6px;
  padding: 8px;
}

.c-prompt__optional {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.c-prompt__brief {
  width: 100%;
  resize: vertical;
  font-size: var(--fs-sm);
}

/* ── 集合说明（纯文字） ──────────────────────────────────────────────── */

.c-docedit {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.c-docedit__area {
  width: 100%;
  resize: vertical;
  font-size: var(--fs-sm);
  line-height: 1.6;
}

/* 预览弹窗里的说明：与条目之间留一道分隔 */
.c-pv-doc {
  border: 1px solid var(--mauth-border);
  border-radius: 8px;
  padding: 10px 16px;
  background: var(--mauth-surface-2);
  max-height: 320px;
  overflow: auto;
}

.c-pv-doc__text {
  margin: 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  font-size: var(--fs-sm);
  line-height: 1.7;
  color: var(--mauth-text-mid);
}

.c-tabs {
  display: flex;
  gap: 4px;
}

.c-tab {
  padding: 5px 12px;
  border: 1px solid var(--mauth-border);
  border-radius: 7px;
  background: transparent;
  color: var(--mauth-text-mid);
  font-size: var(--fs-sm);
  cursor: pointer;
}

.c-tab--on {
  border-color: var(--mauth-primary);
  color: var(--mauth-primary);
  background: color-mix(in srgb, var(--mauth-primary) 10%, transparent);
}

.c-presets {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(130px, 1fr));
  gap: 8px;
}

.c-preset {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 5px;
  border: 1.5px solid var(--mauth-border);
  border-radius: 8px;
  background: var(--mauth-surface-2);
  color: var(--mauth-text-mid);
  font-size: var(--fs-xs);
  cursor: pointer;
}

.c-preset--on {
  border-color: var(--mauth-primary);
  color: var(--mauth-primary);
}

.c-preset__thumb {
  width: 100%;
  aspect-ratio: 16 / 9;
  border: 0;
  border-radius: 5px;
  background: var(--mauth-surface);
  pointer-events: none;
}

.c-upload {
  display: flex;
  flex-direction: column;
  gap: 6px;
  align-items: flex-start;
}

.c-file-input {
  display: none;
}

.c-code__area {
  width: 100%;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: var(--fs-sm);
  resize: vertical;
}

.c-hint {
  margin: 0;
  font-size: var(--fs-xs);
  color: var(--mauth-text-faint);
  line-height: 1.5;
}

.c-preview {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
}

.c-preview__frame {
  width: 100%;
  max-width: 520px;
  aspect-ratio: 16 / 9;
  border: 1px solid var(--mauth-border);
  border-radius: 8px;
  background: var(--mauth-surface-2);
  object-fit: cover;
}

.c-preview__url {
  width: 100%;
}

.c-error {
  margin: 0;
  color: var(--mauth-warn, #f59e0b);
  font-size: var(--fs-sm);
}

.c-pv-cover {
  width: 100%;
}

.c-pv-cover__frame {
  display: block;
  width: 100%;
  aspect-ratio: 16 / 6;
  border: 1px solid var(--mauth-border);
  border-radius: 8px;
  background: var(--mauth-surface-2);
  object-fit: cover;
}

.c-pv-cover__empty {
  display: grid;
  place-items: center;
  aspect-ratio: 16 / 6;
  border: 1px dashed var(--mauth-border);
  border-radius: 8px;
  color: var(--mauth-text-faint);
  font-size: var(--fs-sm);
}

.c-pv-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.c-pv-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
  gap: 8px;
}

.c-pv-card {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--mauth-border);
  border-radius: 8px;
  overflow: hidden;
  background: var(--mauth-surface-2);
}

.c-pv-card__img,
.c-pv-card__ph {
  width: 100%;
  aspect-ratio: 1 / 1;
  object-fit: cover;
  display: block;
}

.c-pv-card__ph {
  display: grid;
  place-items: center;
  background: color-mix(in srgb, var(--mauth-primary) 12%, var(--mauth-surface-2));
  color: var(--mauth-primary);
  font-size: 20px;
  font-weight: 700;
}

.c-pv-card__meta {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 6px 8px;
}

.c-pv-card__meta strong {
  font-size: var(--fs-xs);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.c-pv-card__meta span {
  font-size: var(--fs-xs);
  color: var(--mauth-text-faint);
}

@media (max-width: 820px) {
  .tree__row {
    flex-wrap: wrap;
    row-gap: 4px;
    padding-right: 8px;
  }

  .tree__actions {
    flex-basis: 100%;
    justify-content: flex-start;
    margin-left: 24px;
  }

  .tree__actions .btn {
    height: 26px;
    padding: 0 8px;
  }

  .c-modal {
    max-height: calc(100dvh - 24px);
  }
}
</style>

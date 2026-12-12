<script setup lang="ts">
/**
 * 条目详情 · 版式（桌面端）
 *
 * 版面按「先看效果、再看数字、最后看细节」重排成五段：
 *   ① 封面 —— 身份与效果图**同一张卡**：小标签 / 标题 / 摘要 / 标签 / publicId，
 *              下面直接接通栏预览图。摘要限两行，长文可展开。
 *   ② 规格条 —— 比例 / 断点 / 列行 / 配色四张等宽卡，数值在上、标签在下。
 *   ③ 结构 —— 形状（缩略图 + 比例表）与规则（轨道树 + 断点 + 关系）同卡双栏，
 *              按高度配平；窄屏单列时先形状后规则。
 *   ④ 用法 —— 适用 / 缩放方式 / 技术标签独立成一条横带。
 *   ⑤ 附件 —— 文件与 meta 原文默认折叠，收尾轻，不拖长页面。
 *
 * 🔴 两段容易被误改的地方：
 *   · 规格条里的「断点」只给数字；结构卡里的断点讲「哪条轨道在 820px 怎么收」，
 *     两者粒度不同，不是同一个数字说两遍。
 *   · 预览图不按 `canvas.ratio` 定舞台：那是资产画布比例，不等于 preview 文件尺寸。
 *     硬套过一次，一张 4:1 的截图被塞进 2.26:1 的框，上下各一条灰带。
 *
 * 🔴 字号只有五级：22 标题 / 17 规格值 / 14 正文 / 12.5 段标题 / 11 元信息。
 * 要强调请用颜色与字重，不新增字号。
 *
 * 🔴 JSON 高亮不走 `v-html`：meta 是用户数据，拼 HTML 就有 XSS 面。这里用正则
 * 切成扁平 token 列表，交给 Vue 的文本插值自动转义。
 *
 * 所有取值都来自 `ctx`；本文件不判断 role 优先级、不拼接口地址、不读 `meta`、
 * 不做单位换算 —— 轨道树在容器里已摊平成带 `depth` / `rails` 的数组，这里不递归。
 * 预览图加载失败时回落成「图片不可用」而不是破图。
 *
 * @author yijiu2025
 * @since 2026-12-07
 */
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import type { ItemEditSlot, ItemPlaceNode, ItemRoleOption, ItemSpecAssert, ItemViewContext } from '@/theme/views/item';
import { buildCoverPrompt, COVER_BRIEF_PLACEHOLDER } from '@/utils/cover-prompt';

const props = defineProps<{ ctx: ItemViewContext }>();

const {
  item,
  loading,
  error,
  previewUrl,
  previewCaption,
  /* 可运行 HTML 动态封面地址；空串时照常画图片图集 */
  liveHtmlSrc,
  kindName,
  statusText,
  visibilityText,
  collectionCrumbs,
  updatedText,
  filesSummary,
  metaRows,
  metaJson,
  apiPayloadJson,
  apiItemUrl,
  spec,
  groups,
  copied,
  publishing,
  publishError,
  copyPublicId,
  publish,
  unpublish,
  promptText,
  uploadPromptText,
  promptCopied,
  copyPrompt,
  ingestCopied,
  copyIngestGuide,
  removeItem,
  reload,
  back,
  goLibrary,
  goCollections,
  goCollection,
  editing,
  draft,
  saving,
  editError,
  metaError,
  collectionOptions,
  tagOptions,
  startEdit,
  cancelEdit,
  saveEdit,
  removingKey,
  removeFile,
  previewFileName,
  /* 动态预览交互提示：文案来自 meta.interactions，框架只摆位置 */
  previewHint,
  /* 图集：多图封面流 + 放大看。容器按门面 role 优先 + 上传先后排好，这里只画 */
  gallery,
  galleryIndex,
  galleryCurrent,
  galleryGo,
  galleryPrev,
  galleryNext,
  removeGalleryImage,
  lightboxOpen,
  openLightbox,
  closeLightbox,
  /* 权限与预览模式：键的显隐全看这两个，版式不自己判身份 */
  canEdit,
  canDelete,
  previewMode,
  togglePreviewMode,
  stageRatioCss,
  structuredMetaKeys,
  attachOpen,
  openUpload,
  uploadRoles,
  uploadRole,
  uploading,
  uploadProgress,
  uploadError,
  uploadFile,
  uploadGalleryImage,
  replaceCover,
  replacingCover,
  replaceDisplay,
  replacingDisplay,
  docEnabled,
  docMd,
  docHtml,
  docEditing,
  docDraft,
  docDraftHtml,
  docSaving,
  docError,
  startDocEdit,
  cancelDocEdit,
  saveDoc,
  mdSlotSections,
  /* 模板积木开关与排序：模板决定内容显示什么、按什么顺序显示 */
  blockOn,
  blockOrder,
  coverFlowStyle,
  extraBlocks,
  extraBlockSrc,
  extraBlockErrors,
  editSlots,
  editSlotContents,
  patchEditSlotContent,
  uploadEditSlotFile,
  removeEditSlotFile
} = props.ctx;

/* ── 编辑弹窗 · 标签编辑器 ──────────────────────────────────────────────
 *
 * draft.tags 仍是逗号分隔的原始文本（保存时由容器 parseTags 统一切分/去重/限长）。
 * 这里只把文本 ↔ chips 做双向映射，并把全库标签云 tagOptions 做成可搜索候选。
 */
const TAG_MAX = 30;
const TAG_LEN = 40;

/** 把原始文本切成已选标签 */
function splitTags(text: string): string[] {
  return text
    .split(/[,，、\s]+/)
    .map(tag => tag.trim())
    .filter(Boolean);
}

/** 已选标签（视图） */
const selectedTags = computed(() => splitTags(draft.tags));

/** 把标签数组写回草稿（去重、限长、限个数，顺序保持） */
function commitTags(tags: string[]): void {
  const seen = new Set<string>();
  const kept: string[] = [];
  for (const raw of tags) {
    const tag = raw.trim().slice(0, TAG_LEN);
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    kept.push(tag);
    if (kept.length >= TAG_MAX) break;
  }
  draft.tags = kept.join(', ');
}

function addTag(tag: string): void {
  const clean = tag.trim();
  if (!clean || selectedTags.value.includes(clean) || selectedTags.value.length >= TAG_MAX) return;
  commitTags([...selectedTags.value, clean]);
  tagQuery.value = '';
}

function removeTag(tag: string): void {
  commitTags(selectedTags.value.filter(t => t !== tag));
}

/** 搜索词与下拉开合 */
const tagQuery = ref('');
const tagMenuOpen = ref(false);
/** 候选：全库标签云里做不区分大小写的子串匹配，排除已选 */
const tagSuggestions = computed(() => {
  const q = tagQuery.value.trim().toLowerCase();
  if (!q) return [];
  const chosen = new Set(selectedTags.value);
  return tagOptions.value
    .filter(tag => !chosen.has(tag) && tag.toLowerCase().includes(q))
    .slice(0, 8);
});

/** 回车/逗号：优先选高亮候选，否则把输入作为新标签 */
function onTagKey(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    tagMenuOpen.value = false;
    return;
  }
  if (event.key !== 'Enter' && event.key !== ',' && event.key !== '，') return;
  const q = tagQuery.value.trim();
  if (!q) return;
  const first = tagSuggestions.value[0];
  addTag(first && first.toLowerCase() === q.toLowerCase() ? first : q);
  event.preventDefault();
}

/**
 * 加载失败的那几张图（按 `key` 记）
 *
 * 只把坏掉的那一张换成「图片不可用」，不显示浏览器的破图图标；按 key 记而不是
 * 一个布尔 —— 同一屏上主图与左右邻座会同时加载，一张坏了不该把另一张也判成坏。
 */
const brokenKeys = ref(new Set<string>());

function markBroken(key: string): void {
  brokenKeys.value.add(key);
}

// 换图 / 换条目时清空失败标记，让图片有机会重新加载
watch(previewUrl, () => {
  brokenKeys.value.clear();
});

/**
 * 3D 封面流（iTunes Cover Flow）
 *
 * 抄自参考模板：舞台给 `perspective`、轨道 `preserve-3d`，每张卡片由 JS 按
 * `offset = index - activeIndex` 算出 translateX / translateZ / rotateY / scale，
 * 靠 CSS transition 播物理阻尼滑入。激活卡片往前突出，两侧依次后退并绕 Y 轴翻转。
 *
 * 🔴 变换里带 `translate(-50%, -50%)`：卡片用 `left/top:50%` 钉到舞台中心，
 *    少了这两项所有卡片都偏到右下角。
 * 🔴 不重建卡片 DOM：`v-for` 的 key 用 `image.key`，切换只改内联 transform，
 *    transition 才能接着播；重建会让动画从零开始、闪一下。
 * 🔴 远端卡片只降 opacity / pointer-events，不 `display:none`：
 *    隐藏再显示会跳过 transition，切回来时是「啪」地跳出来而不是滑进来。
 */
/**
 * 3D 参数以 290px 卡片为基准；卡片随屏宽放大时，间距/景深按比例同比放大，
 * 视觉比例恒定（参考模板：290 卡 / 115 间距 / 65 额外偏移 / 150 景深）。
 */
const CF = { baseCard: 290, rotateY: 52, spacing: 115, centerOffset: 65, zDepth: 150 } as const;

/** 视口宽：卡片尺寸与间距都随它重算，不用断点 hack，比例连续 */
const cfViewportW = ref(typeof window === 'undefined' ? 1400 : window.innerWidth);

/** 卡片宽度（与 CSS 的 clamp 公式同源；JS 侧据此算间距）
 *  🔴 单条连续公式，不在 820 处分叉 —— 分叉会让窗口拖过断点时卡片突然缩 30px。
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
 * 🔴 带 220ms 锁：触控板/鼠标滚轮一次会喷出一串事件，不锁的话一下翻十几张。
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

/**
 * 单行省略的摘要到底占了几行
 *
 * 🔴 不能用字数判（`length > 72`）：中英混排、标点、容器宽度都会让同一段字在
 *    1400 档占 2 行、在 390 档占 5 行。用户要的是「超过 3 行才给展开」，
 *    那就只能量渲染结果。
 * 🔴 被 `-webkit-line-clamp` 截断后 `scrollHeight` 拿不到原始高度（Chrome 里它等于
 *    截断后的高度），所以量的是**同一段文字的隐藏副本** —— 副本不 clamp、
 *    与正文同宽同字号，`scrollHeight / lineHeight` 就是真实行数。
 * 🔴 展开态不量：展开后副本与正文一样高，量出来恒 ≤ 3，会把「收起」键自己弄没。
 *    所以判定只在收起态刷新，展开期间沿用上一次的结论。
 */
const summaryEl = ref<HTMLElement | null>(null);
const summaryProbe = ref<HTMLElement | null>(null);
const summaryOpen = ref(false);
const summaryLong = ref(false);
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
  // 3D 封面流：窄屏间距随窗口重算；方向键切图
  syncCoverViewport();
  window.addEventListener('resize', syncCoverViewport);
  window.addEventListener('keydown', onCoverKey);
});

onBeforeUnmount(() => {
  summaryObserver?.disconnect();
  summaryObserver = null;
  window.removeEventListener('resize', syncCoverViewport);
  window.removeEventListener('keydown', onCoverKey);
});

watch([measureTick, () => item.value?.summary, () => item.value?.publicId], async () => {
  await nextTick();
  measureSummary();
});

/** 展开 / 收起：收起时立刻重量一次，长文才有「收起」键可点 */
async function toggleSummary(): Promise<void> {
  summaryOpen.value = !summaryOpen.value;
  await nextTick();
  measureSummary();
}

/**
 * 图集里选完一张图
 *
 * 🔴 读完 `files` 必须把 `input.value` 清空：不清的话「再选同一张」不会触发
 *    `change`（值没变），表现为加号点了没反应 —— 而删除后重传同一张是很常见的动作。
 */
function onPickImage(event: Event): void {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (file) void uploadGalleryImage(file);
}

/**
 * 浮层共用的滚动锁
 *
 * 编辑弹窗与灯箱都锁背景滚动；两边各自记一份「原值」的话，先后关掉时后关的
 * 那个会把 `overflow` 还原成中间态（用户滑不动，也看不出哪里错了）。
 */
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

/**
 * 规格条的四张卡
 *
 * 顺序固定：比例 / 断点 / 列行 / 配色。它们是这套版式的身份数字，
 * 放进通栏图下面那一条，第一屏就能扫完；字段缺哪张就不渲染哪张。
 */
const specBar = computed(() => {
  const rows: { label: string; value: string; dense?: boolean; text?: boolean }[] = [];
  // 规格速览积木：优先读新建/编辑时按积木填写的 meta.specbar（4 指标）
  try {
    if (metaJson.value) {
      const raw = JSON.parse(metaJson.value) as Record<string, unknown>;
      const custom = Array.isArray(raw.specbar) ? raw.specbar : null;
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
  } catch {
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
  () =>
    spec.value.place.length > 0 ||
    spec.value.collapse.length > 0 ||
    Boolean(spec.value.canvas?.breakpoint)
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

/* ── 弹窗：编辑资料（含附件） ─────────────────────────────────────────────
 *
 * 只有一个弹窗了：改元数据与往 role 上挂文件是同一件事的两半 —— 都在回答
 * 「这件东西在库里长什么样」。分成两个弹窗时，用户要传图得先关掉编辑框，
 * 而且看不到已经挂了哪些文件，选 role 全靠猜。
 *
 * 弹窗节点用 `<Teleport to="body">` 挂到 body：`.detail` 里的卡片都带 overflow，
 * 留在里面会被裁。相应地字号刻度要在 `.msk` 上重定义一遍，逃出去就不继承 `.detail` 了。
 */

function onModalKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape') return;
  // 灯箱压在最上层（z-index 3200 > 弹窗 3100）：先关它，再轮到编辑弹窗
  if (lightboxOpen.value) {
    closeLightbox();
    return;
  }
  if (editing.value) cancelEdit();
}

/*
 * 🔴 `immediate: true` 不能省：开关在挂载时可能就是 true（比如直接从
 *    「上传文件」入口进来），没有它，锁滚动与 Esc 监听都要等第一次状态翻转才生效 ——
 *    表现为「Esc 关不掉、背景还能滚」。这个坑是截完图用 PROBE 探出来的。
 */
watch(
  editing,
  open => {
    if (open) {
      lockScroll();
      document.addEventListener('keydown', onModalKeydown);
    } else {
      unlockScroll();
      // 灯箱还开着时别拆监听：两个浮层共用同一个 keydown 处理函数
      if (!lightboxOpen.value) document.removeEventListener('keydown', onModalKeydown);
    }
  },
  { immediate: true }
);

/* ── 灯箱（放大看） ──────────────────────────────────────────────────────
 *
 * 同一个坑再踩一次就没了：`immediate: true` 漏掉时，代码看着全对
 * （有 Esc、有锁滚动），实际「Esc 关不掉、背景还能滚」。
 */
watch(
  lightboxOpen,
  open => {
    if (open) {
      lockScroll();
      document.addEventListener('keydown', onModalKeydown);
    } else {
      unlockScroll();
      // 编辑弹窗还开着时别拆监听：两个浮层共用同一个 keydown 处理函数
      if (!editing.value) document.removeEventListener('keydown', onModalKeydown);
    }
  },
  { immediate: true }
);

/* ── 上传 ────────────────────────────────────────────────────────────────
 * 选完文件立即上传，没有「确认」这一步：同一个 role 再传是追加（第一张是主图），
 * 多一次确认只是在问用户「你刚才选的文件还是它吗」。所以 role 必须先选好再点文件。
 */

const fileInput = ref<HTMLInputElement | null>(null);

function triggerUpload(): void {
  if (uploading.value) return;
  fileInput.value?.click();
}

function onPickFile(event: Event): void {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  // 立刻清空：不清的话同一个文件再选一次不触发 change，用户会以为点了没反应
  input.value = '';
  if (!file) return;
  void uploadFile(file);
}

/**
 * 模板槽位里选完文件
 *
 * role 由槽位声明给定，用户不填（那是模板作者选积木时定下的）。
 * input 立刻清空，否则再传同一个文件不触发 change。
 */
function onEditSlotFile(slot: ItemEditSlot, event: Event): void {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  void uploadEditSlotFile(slot, file);
}

/** 更换封面：与「选择文件」分开的输入框，避免两个动作抢同一个 file input */
const coverFileInput = ref<HTMLInputElement | null>(null);

function triggerReplaceCover(): void {
  if (uploading.value || replacingCover.value) return;
  coverFileInput.value?.click();
}

async function onPickCoverFile(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  await replaceCover(file);
}

/* ── 代码封面：直接粘贴自包含 HTML，包装成 .html 文件走 replaceCover ──────
 *
 * 后端靠后缀识别 HTML（isHtmlFile），库页卡片据此写 meta.coverIsHtml = true，
 * 所以只要把代码装进名为 cover.html 的 File，就跟上传 HTML 文件完全同一条路，
 * 不用改后端、不用新接口。预览用 sandbox iframe：脚本能跑但拿不到父页面。
 */
const coverCodeOpen = ref(false);
const coverCode = ref('');
const coverCodeBrief = ref('');
const coverCodeCopied = ref(false);
let coverCopyTimer: ReturnType<typeof setTimeout> | undefined;

/** 代码封面的实时预览源（空代码时不渲染 iframe，避免空白框） */
const coverCodePreview = computed(() => (coverCode.value.trim() ? coverCode.value : ''));
/** 把「补充内容」拼进公用提示词模板 */
const coverCodePrompt = computed(() => buildCoverPrompt(coverCodeBrief.value));

function toggleCoverCode(): void {
  coverCodeOpen.value = !coverCodeOpen.value;
}

async function copyCoverPrompt(): Promise<void> {
  const text = coverCodePrompt.value;
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // 内网 http 下 clipboard API 不可用：降级成让用户在 prompt 里手动复制
    window.prompt('复制提示词，贴给 AI 生成封面代码：', text);
    return;
  }
  coverCodeCopied.value = true;
  if (coverCopyTimer) clearTimeout(coverCopyTimer);
  coverCopyTimer = setTimeout(() => (coverCodeCopied.value = false), 1800);
}

/** 把当前代码应用为条目封面（包装成 cover.html File，复用上传通道） */
async function applyCoverCode(): Promise<void> {
  const html = coverCode.value.trim();
  if (!html || replacingCover.value) return;
  const file = new File([html], 'cover.html', { type: 'text/html' });
  await replaceCover(file);
  // 成功后收起编辑区：让用户看到卡片封面真的换了，而不是停在一坨代码上
  if (!uploadError.value) coverCodeOpen.value = false;
}

/** 更换展示图：与封面、普通上传各自一个 input，三个动作互不抢 */
const displayFileInput = ref<HTMLInputElement | null>(null);

function triggerReplaceDisplay(): void {
  if (uploading.value || replacingDisplay.value) return;
  displayFileInput.value?.click();
}

async function onPickDisplayFile(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  await replaceDisplay(file);
}

/**
 * 内网 http 下复制文本的唯一口
 *
 * `navigator.clipboard` 只在安全上下文可用，内网 IP 打开时是 undefined —— 直接
 * `navigator.clipboard.writeText()` 会静默失败，用户点了「复制」却什么也没发生。
 * 与 `copyMetaJson` 同一条老路：Clipboard API 不行就退回隐藏 textarea + execCommand。
 */
async function copyToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  let ok = false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      ok = true;
    }
  } catch {
    ok = false;
  }
  if (!ok) {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.top = '0';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    document.body.removeChild(area);
  }
  return ok;
}

/** 编辑弹窗里复制当前草稿提示词（不是已保存的那份，用户改到一半也能直接拿走） */
const draftPromptCopied = ref(false);
let draftPromptTimer: ReturnType<typeof setTimeout> | null = null;
async function copyDraftPrompt(): Promise<void> {
  if (!(await copyToClipboard(draft.prompt))) return;
  draftPromptCopied.value = true;
  if (draftPromptTimer) clearTimeout(draftPromptTimer);
  draftPromptTimer = setTimeout(() => {
    draftPromptCopied.value = false;
    draftPromptTimer = null;
  }, 1600);
}

/** meta 原文格式化：只在能 parse 时重排，坏了就留给保存时的报错去定位 */
function formatDraftMeta(): void {
  try {
    const parsed = JSON.parse(draft.meta);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      draft.meta = JSON.stringify(parsed, null, 2);
    }
  } catch {
    /* 交给 saveEdit 的 metaError 提示，这里不重复造话术 */
  }
}

/** 复制 API 返回预览 */
const apiCopied = ref(false);
let apiCopiedTimer: ReturnType<typeof setTimeout> | null = null;
async function copyApiPayload(): Promise<void> {
  if (!(await copyToClipboard(apiPayloadJson.value))) return;
  apiCopied.value = true;
  if (apiCopiedTimer) clearTimeout(apiCopiedTimer);
  apiCopiedTimer = setTimeout(() => {
    apiCopied.value = false;
    apiCopiedTimer = null;
  }, 1600);
}

/** 已占用过的 role 在选项上标一句 —— 不说，用户以为再传会顶掉原来那张 */
function roleOptionText(option: { label: string; taken: boolean }): string {
  return option.taken ? `${option.label}（已有，再传是追加）` : option.label;
}

/** 进度文案：后端没给总长度时回调 `-1`，此时只能说不定进度 */
const uploadProgressText = computed(() =>
  uploadProgress.value < 0 ? '上传中…' : `上传中 ${uploadProgress.value}%`
);

/** role 按组切好 —— `<optgroup>` 不收扁平数组，顺序沿用容器给的组序 */
const uploadGroups = computed(() => {
  const out: { id: string; name: string; options: ItemRoleOption[] }[] = [];
  for (const option of uploadRoles.value) {
    let group = out.find(entry => entry.id === option.group);
    if (!group) {
      group = { id: option.group, name: option.groupName, options: [] };
      out.push(group);
    }
    group.options.push(option);
  }
  return out;
});

/**
 * meta 原文的语法高亮 token
 *
 * 一次正则扫完：字符串（后紧跟冒号的算 key）/ 数字 / 字面量 / 结构符。
 * 命中之间的空隙算普通文本，最后一段尾部补齐 —— 这样即使 meta 不是合法
 * JSON（后端留了历史脏数据），也只会「不上色」，不会丢字符。
 */
const JSON_TOKEN_RE = /("(?:\\.|[^"\\])*")(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|\b(true|false|null)\b|([{}[\],:])/g;

const jsonTokens = computed<{ text: string; cls: string }[]>(() => {
  const raw = metaJson.value || '';
  const out: { text: string; cls: string }[] = [];
  if (!raw) return out;

  let last = 0;
  let match: RegExpExecArray | null;
  JSON_TOKEN_RE.lastIndex = 0;
  while ((match = JSON_TOKEN_RE.exec(raw)) !== null) {
    if (match.index > last) out.push({ text: raw.slice(last, match.index), cls: '' });
    if (match[1] !== undefined) {
      out.push({ text: match[1], cls: match[2] ? 'j-key' : 'j-str' });
      if (match[2]) out.push({ text: match[2], cls: '' });
    } else if (match[3] !== undefined) {
      out.push({ text: match[3], cls: 'j-num' });
    } else if (match[4] !== undefined) {
      out.push({ text: match[4], cls: 'j-num' });
    } else {
      out.push({ text: match[5] ?? match[0], cls: '' });
    }
    last = JSON_TOKEN_RE.lastIndex;
    // 零宽匹配防护：正则理论上不会命中空串，但兜一下免得死循环
    if (match[0] === '') JSON_TOKEN_RE.lastIndex += 1;
  }
  if (last < raw.length) out.push({ text: raw.slice(last), cls: '' });
  return out;
});

/** 复制 JSON 的短暂反馈 */
const jsonCopied = ref(false);
let jsonTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * 复制 meta 原文
 *
 * `navigator.clipboard` 只在安全上下文可用（http 内网 IP 里就是 undefined），
 * 所以留一条 `execCommand` 的老路；两条都失败就什么都不说 —— 不弹一个
 * 「复制成功」骗人。
 */
async function copyMetaJson() {
  const text = metaJson.value || '';
  if (!text) return;

  let ok = false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      ok = true;
    }
  } catch {
    ok = false;
  }

  if (!ok) {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.top = '0';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    document.body.removeChild(area);
  }

  if (!ok) return;
  jsonCopied.value = true;
  if (jsonTimer) clearTimeout(jsonTimer);
  jsonTimer = setTimeout(() => {
    jsonCopied.value = false;
  }, 2000);
}

onBeforeUnmount(() => {
  if (jsonTimer) clearTimeout(jsonTimer);
  // 弹窗 / 灯箱还开着就切走页面时，别把背景锁留给下一个页面
  document.removeEventListener('keydown', onModalKeydown);
  if (scrollLocks > 0) {
    scrollLocks = 0;
    document.body.style.overflow = scrollBefore;
  }
  scrollBefore = '';
});
</script>

<template>
  <div class="detail" data-mauth-view="default">
    <div class="detail__bar">
      <!-- 返回是「离开这一页」，要是一个有边界的实体件，而不是一段可以点的灰字：
           纯文字链接在这行里和面包屑长得一样，位置又最靠边，最容易被当成装饰。 -->
      <button class="backbtn" type="button" :title="'返回上一页'" @click="back">
        <span class="backbtn__arrow" aria-hidden="true">←</span>
        <span>返回</span>
      </button>
      <nav class="detail__crumb" aria-label="位置">
        <button class="detail__link" type="button" @click="goLibrary">库浏览</button>
        <span class="detail__sep" aria-hidden="true">›</span>
        <button class="detail__link" type="button" @click="goCollections">集合</button>
        <!-- 集合路径逐级可点：每一级都带着自己的 id，点哪一级就筛到哪一级 -->
        <template v-for="(crumb, index) in collectionCrumbs" :key="crumb.id">
          <span class="detail__sep" aria-hidden="true">›</span>
          <button
            class="detail__link detail__coll"
            :class="{ 'is-current': index === collectionCrumbs.length - 1 }"
            type="button"
            :title="`在库浏览里筛出「${crumb.name}」`"
            @click="goCollection(crumb.id)"
          >
            {{ crumb.name }}
          </button>
        </template>
      </nav>
    </div>

    <!-- 错误分两种画法：条目已经读到了（比如删除失败）就在上面挂一行红字；
         连条目都没读到（404 / 403 / 网络断）就整块占位，并给「重试」与「返回」——
         只留一行红字的话，页面下方是空白，用户不知道该干嘛。 -->
    <p v-if="error && item" class="error-line">{{ error }}</p>
    <p v-if="publishError" class="error-line">{{ publishError }}</p>

    <div v-if="error && !item" class="panel empty detail__fail">
      <strong>{{ error }}</strong>
      <div class="detail__fail-actions">
        <button class="btn btn--sm" type="button" :disabled="loading" @click="reload">重试</button>
        <button class="btn btn--ghost btn--sm" type="button" @click="goLibrary">回库浏览</button>
      </div>
    </div>

    <div v-else-if="loading && !item" class="panel empty">正在读取条目…</div>

    <template v-else-if="item">
      <!-- ① 封面：身份 + 通栏效果图，同一张卡
           上一版头版和效果图是两张卡，摘要光文字就占掉 300px，图被挤到第二屏。
           合成一张之后，第一眼就是「这是什么 + 长什么样」，首屏有落点。 -->
      <header class="panel cover" :style="{ order: blockOrder('layout-overview') }">
        <div class="cover__top">
          <!-- 不用「·」分隔：窄屏折行时行尾会挂一个孤零零的点。胶囊自带边界，靠间距分组就够 -->
          <div class="cover__badges">
            <span class="vchip">{{ kindName }}</span>
            <span class="vchip vchip--muted">{{ statusText }}</span>
            <span class="vchip" :class="item.visibility === 'public' ? 'vchip--public' : 'vchip--muted'">
              {{ visibilityText }}
            </span>
            <!-- 预览模式要把「你现在看到的不是编辑态」说在脸上：否则作者找不到
                 编辑键，会以为权限丢了 -->
            <span v-if="previewMode" class="vchip vchip--public">预览模式</span>
            <span class="cover__stamp">更新于 {{ updatedText }}</span>
          </div>

          <div class="cover__actions">
            <!-- 预览开关不受 `previewMode` 限制：否则进去就出不来。
                 只给能改的人 —— 访客本来就只有一个模式，给他一个开关是空操作。 -->
            <button
              v-if="canEdit"
              class="btn btn--ghost btn--sm"
              type="button"
              @click="togglePreviewMode"
            >
              {{ previewMode ? '退出预览' : '预览' }}
            </button>
            <button v-if="canEdit && !previewMode" class="btn btn--sm" type="button" @click="startEdit">
              编辑资料
            </button>
            <!-- 文件区默认是折叠的，只把「上传」藏在那里面等于没有入口 -->
            <button v-if="canEdit && !previewMode" class="btn btn--sm" type="button" @click="openUpload">
              上传文件
            </button>
            <!-- 已公开时同一个位置换成「设为私密」：可见性是一个开关，两头共用一个槽位。
                 分两个键并排摆，用户会以为「发布」和「收回」是两件不相干的事。 -->
            <button
              v-if="canEdit && !previewMode && item.visibility !== 'public'"
              class="btn btn--sm btn--primary"
              type="button"
              :disabled="publishing"
              @click="publish"
            >
              {{ publishing ? '发布中…' : '发布为公开' }}
            </button>
            <button
              v-else-if="canEdit && !previewMode"
              class="btn btn--sm"
              type="button"
              :disabled="publishing"
              @click="unpublish"
            >
              {{ publishing ? '处理中…' : '设为私密' }}
            </button>
            <button
              v-if="canEdit && canDelete && !previewMode"
              class="btn btn--danger btn--sm"
              type="button"
              @click="removeItem"
            >
              删除
            </button>
          </div>
        </div>

        <h1 v-if="blockOn('layout-overview')" class="cover__title">{{ item.title || '(未命名)' }}</h1>

        <div v-if="blockOn('layout-overview')" class="cover__abstract">
          <p class="cover__summary" :class="{ 'is-clamped': !summaryOpen }">
            {{ item.summary || '还没写一句话介绍' }}
          </p>
          <!-- 量行数用的副本：与正文同字号同宽、不 clamp，但不可见也不占位。
               摘要被截断后正文自己量不出原始高度，只能另起一份来数。 -->
          <p ref="summaryProbe" class="cover__summary cover__probe" aria-hidden="true">
            {{ item.summary || '还没写一句话介绍' }}
          </p>
          <button
            v-if="summaryLong"
            class="btn-expand"
            type="button"
            :aria-expanded="summaryOpen"
            @click="toggleSummary"
          >
            {{ summaryOpen ? '收起' : '展开' }}
          </button>
        </div>

        <div v-if="blockOn('layout-overview')" class="cover__meta">
          <!-- 标签是「这条条目是谁」的一部分，跟着身份走，不挤进规格区 -->
          <div v-if="item.tags?.length" class="taglist">
            <span v-for="tag in item.tags" :key="tag" class="tagpill">#{{ tag }}</span>
          </div>

          <!-- publicId 是 AI 取文件的唯一坐标，但它是个开发期词汇 ——
               收成一枚等宽小签，可点即复制，不占一整条通栏。 -->
          <button class="pid" type="button" :title="`复制 ${item.publicId}`" @click="copyPublicId">
            <span class="pid__label">PUBLICID</span>
            <code class="pid__code">{{ item.publicId }}</code>
            <span class="pid__act" :class="{ 'is-done': copied }">{{ copied ? '已复制' : '复制' }}</span>
          </button>
        </div>

        <!-- 图集：多张图走封面流（主图居中、左右各压一张邻座），下面一条缩略图带。
             「一张图都没有」与「有图」是两种版面，空态自己带边框与上传入口，
             不再留一个 134px 高的空框等人来猜。 -->
        <figure v-if="blockOn('layout-overview')" class="preview">
          <!-- 可运行 HTML 动态封面：iframe 直连文件接口（?inline=1），浏览器自己流式加载。
               优先跑条目自己的 source（换封面立刻生效），老条目才回落同源静态副本。
               sandbox 只给 allow-scripts：点击/方向键/滚轮/拖动照常，但脚本拿不到
               父页 cookie/DOM、无法以当前用户身份调同源 API。 -->
          <template v-if="liveHtmlSrc">
            <iframe
              class="preview__live"
              :src="liveHtmlSrc"
              sandbox="allow-scripts"
              title="HTML 动态封面预览"
              loading="eager"
            ></iframe>
            <figcaption v-if="previewHint" class="preview__cap">
              <span class="preview__name" :title="previewHint">{{ previewHint }}</span>
            </figcaption>
          </template>

          <template v-else>
          <!-- 3D 封面流：舞台给 perspective、轨道 preserve-3d，每张卡片按 offset 算
               translateX / translateZ / rotateY / scale，靠 CSS transition 滑入。 -->
          <div
            v-if="gallery.length"
            class="preview__stage"
            @wheel="onCoverWheel"
            @touchstart.passive="onCoverTouchStart"
            @touchend.passive="onCoverTouchEnd"
          >
            <button
              v-if="gallery.length > 1"
              class="preview__nav preview__nav--prev"
              type="button"
              aria-label="上一张"
              title="上一张"
              @click="galleryPrev"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                <polyline points="15 18 9 12 15 6" />
              </svg>
            </button>

            <!-- 轨道：preserve-3d，卡片由 JS 给 transform，切换只改 transform 不重建 DOM -->
            <div class="preview__flow" :class="flowClass">
              <div
                v-for="card in cfCards"
                :key="card.image.key"
                class="preview__slide"
                :class="{ 'is-active': card.active, 'is-hidden': card.hidden }"
                :style="{ transform: card.transform, zIndex: card.zIndex }"
                @click="onCoverClick(card.index)"
              >
                <div class="preview__cardface">
                  <img
                    v-if="!brokenKeys.has(card.image.key)"
                    :src="card.image.url"
                    :alt="card.image.name"
                    @error="markBroken(card.image.key)"
                  />
                  <span v-else class="preview__imgfail">图片不可用</span>
                  <!-- 非激活卡的暗角遮罩，增强景深（激活卡不盖） -->
                  <span class="preview__dimmer" aria-hidden="true"></span>
                </div>

                <!-- 动作浮层：**压在主图之上**（第二层），贴着这张图的右下角。
                     原图就在眼前，下载不该逼人去折叠的文件区里找；但另起一条横条会
                     把图往下推一截，所以只借图自己的边角。`@click.stop` 必须留：
                     这层在可点击的 slide 里面，漏了就是「点下载顺手打开了灯箱」。 -->
                <div v-if="card.active" class="preview__tools" @click.stop>
                  <span v-if="gallery.length > 1" class="preview__pill mono-num">
                    {{ galleryIndex + 1 }} / {{ gallery.length }}
                  </span>
                  <!-- 两个动作只给图标：压在图上的一层，字会把图遮掉半行。
                       图标靠 `aria-label` + `title` 保可读与可发现。 -->
                  <span class="preview__tools__acts">
                    <a
                      class="preview__pill preview__pill--icon"
                      :href="card.image.url"
                      :download="card.image.name"
                      :title="`下载 ${card.image.name}`"
                      aria-label="下载"
                    >
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M12 3v12" />
                        <polyline points="7 11 12 16 17 11" />
                        <path d="M4 20h16" />
                      </svg>
                    </a>
                    <button
                      class="preview__pill preview__pill--icon"
                      type="button"
                      title="放大看"
                      aria-label="放大看"
                      @click="openLightbox"
                    >
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M4 9V4h5" />
                        <path d="M20 15v5h-5" />
                        <path d="M15 4h5v5" />
                        <path d="M9 20H4v-5" />
                      </svg>
                    </button>
                  </span>
                </div>

                <!-- 删除：同一套浮层，但压在图的**右上角**。破坏性动作与取用动作分守
                     两角，手指划一次不会点错；只在能编辑、且不在预览模式下出现
                     （预览是访客视角，看得到就够，删不了才叫预览）。 -->
                <div
                  v-if="card.active && canEdit && !previewMode"
                  class="preview__tools preview__tools--corner"
                  @click.stop
                >
                  <button
                    class="preview__pill preview__pill--icon preview__pill--danger"
                    type="button"
                    :disabled="removingKey === card.image.key"
                    :title="removingKey === card.image.key ? '删除中…' : '删除这张图'"
                    aria-label="删除这张图"
                    @click="removeGalleryImage(card.image.key)"
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                      <path d="M3 6h18" />
                      <path d="M8 6V4h8v2" />
                      <path d="M19 6l-1 14H6L5 6" />
                      <path d="M10 11v6" />
                      <path d="M14 11v6" />
                    </svg>
                  </button>
                </div>
              </div>
            </div>

            <button
              v-if="gallery.length > 1"
              class="preview__nav preview__nav--next"
              type="button"
              aria-label="下一张"
              title="下一张"
              @click="galleryNext"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                <polyline points="9 18 15 12 9 6" />
              </svg>
            </button>
          </div>

          <!-- 图下只留文件名：删除已挪到图的右上角，跟右下的下载/放大分成两角 -->
          <figcaption v-if="galleryCurrent" class="preview__cap">
            <span class="preview__name" :title="previewFileName">{{ previewCaption }}</span>
          </figcaption>

          <!-- 缩略图带兼上传入口：多图时点哪张看哪张，最后那个加号就是「再传一张」 -->
          <div v-if="gallery.length" class="preview__thumbs">
            <button
              v-for="(image, i) in gallery"
              :key="image.key"
              class="preview__thumb"
              :class="{ 'is-on': i === galleryIndex }"
              type="button"
              :title="image.name"
              @click="galleryGo(i)"
            >
              <img :src="image.url" :alt="image.name" />
            </button>
            <!-- 加号直接开文件选择器，不弹编辑弹窗：点两下就能多一张图。
                 `label` 包一个视觉隐藏的 `input`，是为了不引额外的 ref 与 refs 清理。 -->
            <label
              v-if="canEdit && !previewMode"
              class="preview__thumb preview__thumb--add"
              :title="uploading ? `上传中 ${uploadProgress}%` : '再加一张'"
            >
              <input
                class="preview__pick"
                type="file"
                accept="image/*"
                :disabled="uploading"
                @change="onPickImage"
              />
              {{ uploading ? uploadProgress + '%' : '＋' }}
            </label>
          </div>

          <div v-else class="preview__empty">
            <span>暂无预览图</span>
            <label v-if="canEdit && !previewMode" class="btn btn--sm btn--primary">
              <input
                class="preview__pick"
                type="file"
                accept="image/*"
                :disabled="uploading"
                @change="onPickImage"
              />
              {{ uploading ? `上传中 ${uploadProgress}%` : '上传图片' }}
            </label>
          </div>

          </template>

          <!-- 就地传图失败时不给提示，用户只会看到加号点了没反应 -->
          <p v-if="uploadError" class="error-line preview__err">{{ uploadError }}</p>
        </figure>
      </header>

      <!-- 放大看：覆盖整屏，只留「这张图 + 下载 + 关闭」。z-index 3200 压住编辑弹窗
           （3100）但低于风险验证框（4000）。同样走 `<Teleport to="body">`，
           留在卡片里会被圆角与 overflow 裁掉。 -->
      <Teleport to="body">
        <div v-if="lightboxOpen" class="lbox" @click.self="closeLightbox">
          <img
            v-if="galleryCurrent && !brokenKeys.has(galleryCurrent.key)"
            class="lbox__img"
            :src="galleryCurrent.url"
            :alt="galleryCurrent.name"
          />
          <div class="lbox__bar">
            <span class="lbox__name mono-num">{{ previewFileName }}</span>
            <a
              v-if="galleryCurrent"
              class="btn btn--sm"
              :href="galleryCurrent.url"
              :download="galleryCurrent.name"
            >
              下载
            </a>
            <button class="btn btn--sm" type="button" @click="closeLightbox">关闭</button>
          </div>
          <button
            v-if="gallery.length > 1"
            class="lbox__nav lbox__nav--prev"
            type="button"
            aria-label="上一张"
            @click.stop="galleryPrev"
          >
            ‹
          </button>
          <button
            v-if="gallery.length > 1"
            class="lbox__nav lbox__nav--next"
            type="button"
            aria-label="下一张"
            @click.stop="galleryNext"
          >
            ›
          </button>
        </div>
      </Teleport>

      <!-- 编辑资料（含附件）走弹窗。
           页内插一段表单会把下面的规格区整体推走：用户改完标题想顺手看一眼结构缩略图，
           得先滚回去把它收起来。弹窗盖在上面，底下的版面一个像素不动。
           附件与结构化字段都在这个弹窗里 —— 它们改的是同一件东西的不同面，
           拆成两个弹窗时用户选 role 看不到已经挂了什么，只能凭猜。 -->
      <Teleport to="body">
        <div v-if="editing" class="msk" @click.self="cancelEdit">
          <div class="mdl" role="dialog" aria-modal="true" aria-labelledby="item-edit-title">
            <div class="mdl__head">
              <h2 id="item-edit-title" class="mdl__title">编辑资料</h2>
              <button class="mdl__x" type="button" :disabled="saving" aria-label="关闭" @click="cancelEdit">
                ✕
              </button>
            </div>

            <div class="mdl__body">
              <p v-if="editError" class="error-line">{{ editError }}</p>

              <!-- 资源替换常驻在弹窗顶部：早先这两个按钮埋在折叠的「附件」里，
                   默认收起时根本不在 DOM 中，用户说「展示图更改也看不见」。
                   封面（cover）和展示图（source）是两件事，各一个按钮、各一个 input。 -->
              <div class="edit__replace-row">
                <span class="edit__replace-hint">资源替换</span>
                <input
                  ref="coverFileInput"
                  class="up__input"
                  type="file"
                  accept="image/*,.html,.htm"
                  @change="onPickCoverFile"
                />
                <button
                  class="btn btn--sm btn--replace-cover"
                  type="button"
                  title="图片封面，或 HTML 动态封面（只换库页入口卡片封面，不影响详情页展示图）"
                  :disabled="uploading || replacingCover"
                  @click="triggerReplaceCover"
                >
                  {{ replacingCover ? '更换中…' : '更换封面' }}
                </button>
                <input
                  ref="displayFileInput"
                  class="up__input"
                  type="file"
                  accept=".html,.htm,image/*,.json,.zip"
                  @change="onPickDisplayFile"
                />
                <button
                  class="btn btn--sm btn--replace-cover"
                  type="button"
                  title="替换详情页展示图（source role），不影响库页卡片封面"
                  :disabled="uploading || replacingDisplay || replacingCover"
                  @click="triggerReplaceDisplay"
                >
                  {{ replacingDisplay ? '更换中…' : '更换展示图' }}
                </button>
                <button
                  class="btn btn--sm btn--ghost"
                  type="button"
                  title="直接粘贴 HTML 代码生成动态封面，无需先存成文件"
                  :disabled="uploading || replacingCover || replacingDisplay"
                  @click="toggleCoverCode"
                >
                  代码封面
                </button>
              </div>

              <!-- 代码封面：粘贴自包含 HTML → sandbox iframe 预览 → 包装成 cover.html 应用 -->
              <div v-if="coverCodeOpen" class="codecover">
                <div class="codecover__head">
                  <strong>代码封面</strong>
                  <span class="codecover__hint">粘贴自包含 HTML（内联 CSS/JS、无外部资源），只换库页入口卡片封面</span>
                </div>
                <div class="codecover__split">
                  <div class="codecover__pane">
                    <label class="codecover__label" for="item-cover-code">HTML 代码</label>
                    <textarea
                      id="item-cover-code"
                      v-model="coverCode"
                      class="input codecover__area"
                      spellcheck="false"
                      placeholder="<style>…</style><div>…</div>"
                    ></textarea>
                  </div>
                  <div class="codecover__pane">
                    <span class="codecover__label">实时预览</span>
                    <iframe
                      v-if="coverCodePreview"
                      class="codecover__preview"
                      :srcdoc="coverCodePreview"
                      sandbox="allow-scripts"
                      title="代码封面预览"
                    ></iframe>
                    <div v-else class="codecover__placeholder">粘贴代码后这里实时渲染</div>
                  </div>
                </div>

                <details class="codecover__prompt">
                  <summary>生成提示词（点开查看 · 可折叠）</summary>
                  <div class="codecover__prompt-body">
                    <div class="codecover__prompt-head">
                      <button class="btn btn--ghost btn--sm" type="button" @click="copyCoverPrompt">
                        {{ coverCodeCopied ? '已复制' : '复制提示词' }}
                      </button>
                    </div>
                    <pre class="codecover__prompt-text">{{ coverCodePrompt }}</pre>
                    <label class="codecover__label" for="item-cover-brief">补充：具体要生成啥内容（可选）</label>
                    <textarea
                      id="item-cover-brief"
                      v-model="coverCodeBrief"
                      class="input codecover__brief"
                      rows="2"
                      :placeholder="COVER_BRIEF_PLACEHOLDER"
                    ></textarea>
                  </div>
                </details>

                <div class="codecover__foot">
                  <button class="btn btn--ghost btn--sm" type="button" @click="toggleCoverCode">收起</button>
                  <button
                    class="btn btn--primary btn--sm"
                    type="button"
                    :disabled="!coverCode.trim() || replacingCover"
                    @click="applyCoverCode"
                  >
                    {{ replacingCover ? '应用中…' : '应用为封面' }}
                  </button>
                </div>
              </div>

              <form id="item-edit-form" class="edit__form" @submit.prevent="saveEdit">
                <div class="field edit__wide">
                  <label for="item-title">标题</label>
                  <input id="item-title" v-model="draft.title" class="input" maxlength="200" />
                </div>

                <!-- 一句话介绍：通栏、吃满弹窗宽度。两列格里它被压成半栏时，
                     一段 200 字的介绍要折七八行，改起来只能看到一半。 -->
                <div class="field edit__wide">
                  <label for="item-summary">一句话介绍</label>
                  <textarea
                    id="item-summary"
                    v-model="draft.summary"
                    class="textarea textarea--block"
                    rows="4"
                    maxlength="4000"
                  />
                </div>

                <div class="field edit__wide">
                  <label for="item-tags">标签</label>
                  <div class="tagedit">
                    <div v-if="selectedTags.length" class="tagedit__chips">
                      <span v-for="tag in selectedTags" :key="tag" class="tagedit__chip">
                        {{ tag }}
                        <button
                          type="button"
                          class="tagedit__chip-x"
                          :aria-label="`移除标签 ${tag}`"
                          @click="removeTag(tag)"
                        >×</button>
                      </span>
                    </div>
                    <div class="tagedit__input-wrap">
                      <input
                        id="item-tags"
                        v-model="tagQuery"
                        class="input tagedit__input"
                        type="text"
                        :placeholder="selectedTags.length ? '搜索或新增标签' : '输入标签，回车确认'"
                        autocomplete="off"
                        @focus="tagMenuOpen = true"
                        @input="tagMenuOpen = true"
                        @keydown="onTagKey"
                        @blur="tagMenuOpen = false"
                      />
                      <div v-if="tagMenuOpen && tagSuggestions.length" class="tagedit__menu">
                        <button
                          v-for="tag in tagSuggestions"
                          :key="tag"
                          type="button"
                          class="tagedit__option"
                          @mousedown.prevent="addTag(tag)"
                        >{{ tag }}</button>
                      </div>
                    </div>
                    <span v-if="selectedTags.length" class="tagedit__count mono-num">{{ selectedTags.length }} / {{ TAG_MAX }}</span>
                  </div>
                </div>

                <!-- ── 模板槽位：按当前条目的模板 slots 渲染 ─────────────────
                     新增内容页已经按槽位走，这里编辑也走同一套：模板声明了哪个槽、
                     什么积木、什么格式，就显示哪个。role 由槽位给定，不让用户填 ——
                     那是模板作者选积木时已经定下的事。 -->
                <div v-if="editSlots.length" class="edit__wide edit-slots">
                  <div class="esec__head esec__head--static">
                    <span class="esec__title">模板槽位</span>
                    <span class="esec__sub">按当前模板 · 选积木决定格式与展示</span>
                  </div>
                  <div class="eslots">
                    <div
                      v-for="slot in editSlots"
                      :key="slot.key"
                      class="eslot"
                      :class="{
                        'is-filled': slot.type === 'markdown'
                          ? Boolean(editSlotContents[slot.key]?.trim())
                          : slot.files.length > 0
                      }"
                    >
                      <div class="eslot__head">
                        <span class="eslot__label">{{ slot.label }}</span>
                        <span v-if="slot.required" class="eslot__req">必填</span>
                        <span v-else class="eslot__opt">选填</span>
                        <code class="eslot__block">{{ slot.blockLabel }} · {{ slot.uiLabel }}</code>
                      </div>
                      <p v-if="slot.hint" class="eslot__hint">{{ slot.hint }}</p>

                      <div class="eslot__body">
                        <template v-if="slot.type === 'markdown'">
                          <textarea
                            class="textarea eslot__markdown"
                            :value="editSlotContents[slot.key] || ''"
                            :placeholder="slot.hint || '写 Markdown 原文…'"
                            rows="6"
                            spellcheck="false"
                            @input="patchEditSlotContent(slot.key, ($event.target as HTMLTextAreaElement).value)"
                          ></textarea>
                        </template>
                        <template v-else-if="slot.role === 'meta'">
                          <span class="eslot__tip">在下方「结构化字段（meta 原文）」里填写，不是文件</span>
                        </template>
                        <template v-else>
                          <div class="eslot__filehead">
                            <label class="btn btn--sm" :class="{ 'btn--primary': !slot.files.length }">
                              {{ slot.files.length ? '再传一个' : `选择${slot.uiLabel}` }}
                              <input
                                class="eslot__input"
                                type="file"
                                :accept="slot.accept || undefined"
                                :disabled="uploading"
                                @change="onEditSlotFile(slot, $event)"
                              />
                            </label>
                            <span class="eslot__format">格式 {{ slot.accept || '任意文件' }}</span>
                          </div>
                          <div v-if="slot.files.length" class="eslot__files">
                            <div v-for="file in slot.files" :key="file.key" class="eslot__file">
                              <a class="eslot__name" :href="file.url" :download="file.name" :title="file.name">
                                {{ file.name }}
                              </a>
                              <span class="eslot__size mono-num">{{ file.sizeText }}</span>
                              <button
                                class="lnk lnk--danger"
                                type="button"
                                :disabled="removingKey === file.key"
                                @click="removeEditSlotFile(file.key)"
                              >
                                {{ removingKey === file.key ? '删除中…' : '删除' }}
                              </button>
                            </div>
                          </div>
                          <p v-else class="eslot__tip">还没传文件。同一槽位可以传多个，按上传先后排。</p>
                        </template>
                      </div>
                    </div>
                  </div>
                </div>

                <!-- 提示词：以前只在页面底部折叠着，编辑弹窗里根本没有 —— 用户说
                     「提示词编辑看不见」。现在它是弹窗里的正式字段，手改后写进 meta.prompt。 -->
                <div class="field edit__wide">
                  <div class="edit__labelrow">
                    <label for="item-prompt">复刻提示词（可编辑）</label>
                    <button class="btn btn--sm" type="button" @click="copyDraftPrompt">
                      {{ draftPromptCopied ? '已复制' : '复制这段' }}
                    </button>
                  </div>
                  <p class="field__hint">
                    给别的 AI 照着复刻这段结构用的。默认由下面的结构化字段自动生成；手改后以手改版为准，清空则恢复自动生成。
                  </p>
                  <textarea
                    id="item-prompt"
                    v-model="draft.prompt"
                    class="textarea textarea--code"
                    rows="9"
                    spellcheck="false"
                  />
                </div>

                <div class="field">
                  <label for="item-collection">所属集合</label>
                  <select id="item-collection" v-model="draft.collectionId" class="select">
                    <option :value="null">未归类</option>
                    <option v-for="option in collectionOptions" :key="option.id" :value="option.id">
                      {{ '　'.repeat(option.depth) }}{{ option.name }}
                    </option>
                  </select>
                </div>

                <div class="field">
                  <span class="label">品类</span>
                  <!-- 只读：换品类等于换一件东西（校验规则与渲染分支都跟着变），
                       后端 `updateItem` 直接拒绝，界面上给个输入框只会让人白填一次 -->
                  <div class="readonly">{{ kindName }}</div>
                </div>
                <div class="field">
                  <label for="item-status">状态</label>
                  <select id="item-status" v-model="draft.status" class="select">
                    <option value="draft">草稿</option>
                    <option value="ready">就绪</option>
                    <option value="archived">归档</option>
                  </select>
                </div>

                <div class="field edit__wide">
                  <span class="label">可见性</span>
                  <div class="visrow">
                    <label class="vispill" :class="{ 'is-on': draft.visibility === 'private' }">
                      <input v-model="draft.visibility" type="radio" value="private" />
                      私有
                    </label>
                    <label class="vispill" :class="{ 'is-on': draft.visibility === 'public' }">
                      <input v-model="draft.visibility" type="radio" value="public" />
                      公开（同库其他人可见）
                    </label>
                  </div>
                </div>

                <!-- ── 附件：挂文件与选 role 都在这儿 ─────────────────────── -->
                <div class="edit__wide">
                  <button
                    class="esec__head"
                    type="button"
                    :aria-expanded="attachOpen"
                    @click="attachOpen = !attachOpen"
                  >
                    <span class="esec__title">附件</span>
                    <span class="esec__sub">{{ filesSummary }}</span>
                    <span class="esec__chev" :class="{ 'is-open': attachOpen }" aria-hidden="true">
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <polyline points="6 9 12 15 18 9" />
                      </svg>
                    </span>
                  </button>

                  <div v-if="attachOpen" class="esec">
                    <div v-if="groups.length" class="attach__list">
                      <div v-for="group in groups" :key="group.id" class="attach__group">
                        <span class="attach__gname">{{ group.name }}</span>
                        <div class="attach__rows">
                          <div v-for="file in group.files" :key="file.key" class="attach__row">
                            <span class="attach__role">{{ file.label }}</span>
                            <!-- 同一 role 可以挂多张，label 会重复 —— 按 key 里的序号补一句 -->
                            <span v-if="Number(file.key.split('#')[1]) > 0" class="attach__seq">
                              第 {{ Number(file.key.split('#')[1]) + 1 }} 张
                            </span>
                            <span class="attach__name mono-num" :title="file.name">{{ file.name }}</span>
                            <span class="attach__size mono-num">{{ file.sizeText }}</span>
                            <span class="attach__act">
                              <a class="lnk" :href="file.url" :download="file.name">下载</a>
                              <span class="lnk__sep" aria-hidden="true">/</span>
                              <button
                                class="lnk lnk--danger"
                                type="button"
                                :disabled="removingKey === file.key"
                                @click="removeFile(file.key)"
                              >
                                {{ removingKey === file.key ? '删除中…' : '删除' }}
                              </button>
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                    <p v-else class="attach__empty">还没有文件</p>

                    <div class="attach__put">
                      <div class="field">
                        <label for="item-upload-role">挂到哪个角色</label>
                        <select id="item-upload-role" v-model="uploadRole" class="select" :disabled="uploading">
                          <optgroup v-for="group in uploadGroups" :key="group.id" :label="group.name">
                            <option v-for="option in group.options" :key="option.role" :value="option.role">
                              {{ roleOptionText(option) }}
                            </option>
                          </optgroup>
                        </select>
                      </div>

                      <!-- 这条不能删：不说，用户会以为再传一张会把第一张顶掉，
                           于是把第二张效果图挂到语义不相干的 role 上去 -->
                      <p class="up__hint">同一个角色可以放多个文件，按上传先后排，第一张是主图。</p>

                      <p v-if="uploadError" class="error-line">{{ uploadError }}</p>

                      <div v-if="uploading" class="up__prog">
                        <div class="up__bar">
                          <div
                            class="up__fill"
                            :style="{ width: uploadProgress < 0 ? '100%' : `${uploadProgress}%` }"
                          ></div>
                        </div>
                        <span class="up__pct mono-num">{{ uploadProgressText }}</span>
                      </div>

                      <input ref="fileInput" class="up__input" type="file" @change="onPickFile" />

                      <button class="btn btn--primary btn--sm" type="button" :disabled="uploading" @click="triggerUpload">
                        {{ uploading ? uploadProgressText : '选择文件' }}
                      </button>

                      <p class="up__hint">换封面 / 换展示图在弹窗顶部（独立的替换动作），这里是往某个角色追加文件。</p>
                    </div>
                  </div>
                </div>

                <!-- ── 结构化字段（meta 原文） ────────────────────────────── -->
                <div class="field edit__wide">
                  <label for="item-meta">结构化字段（meta 原文）</label>
                  <!-- 自由 object、没有逐字段表单可做 —— 换一套模板字段名就换一套结构。
                       所以直接给 JSON：能改一切，保存前必须能 parse，报错指到行列。 -->
                  <p class="field__hint">
                    这段 JSON 就是「规格区」和「复刻提示词」的数据源：画布、轨道树、尺寸、验收框、断点、技术栈等。其他 AI 通过接口读到的也是它 —— 删掉一个键，页面上对应的一块就没了。
                  </p>
                  <div class="edit__labelrow">
                    <span class="label">原文（可直接编辑）</span>
                    <button class="btn btn--sm" type="button" @click="formatDraftMeta">格式化</button>
                  </div>
                  <textarea
                    id="item-meta"
                    v-model="draft.meta"
                    class="textarea textarea--code"
                    rows="10"
                    spellcheck="false"
                  />
                  <p v-if="metaError" class="error-line">{{ metaError }}</p>
                  <p v-else class="field__hint">只改要改的键，其余原样留着。改完点「格式化」可检查 JSON 是否合法。</p>
                </div>

                <!-- API 数据：用户要能核对「接口返回的全不全、内容是啥样」。 -->
                <details class="edit__wide edit__guide">
                  <summary class="edit__guide__sum">
                    <span class="edit__guide__title">API 返回的数据</span>
                    <span class="edit__guide__sub">GET /items/:id 实际吐出的字段，可直接打开接口核对</span>
                  </summary>
                  <div class="edit__guide__body">
                    <div class="edit__api-actions">
                      <a class="btn btn--sm" :href="apiItemUrl" target="_blank" rel="noopener">打开接口</a>
                      <button class="btn btn--sm" type="button" @click="copyApiPayload">
                        {{ apiCopied ? '已复制' : '复制 JSON' }}
                      </button>
                    </div>
                    <pre class="prompt__pre">{{ apiPayloadJson }}</pre>
                  </div>
                </details>
              </form>

              <!-- 入库说明：教模型「往这个库写什么结构」。它是**作者的工具**，不是页面内容 ——
                   放在编辑弹窗里，访客看不到；页面上那份「复刻提示词」才是给读者/其他模型的。 -->
              <details v-if="uploadPromptText" class="edit__guide">
                <summary class="edit__guide__sum">
                  <span class="edit__guide__title">入库说明</span>
                  <span class="edit__guide__sub">复制给模型，让它按这套约定写一份能进库的数据</span>
                </summary>
                <div class="edit__guide__body">
                  <button class="btn btn--sm" type="button" @click="copyIngestGuide">
                    {{ ingestCopied ? '已复制' : '复制入库说明' }}
                  </button>
                  <pre class="prompt__pre">{{ uploadPromptText }}</pre>
                </div>
              </details>
            </div>

            <div class="mdl__foot">
              <button class="btn btn--ghost btn--sm" type="button" :disabled="saving" @click="cancelEdit">
                取消
              </button>
              <button class="btn btn--primary btn--sm" type="submit" form="item-edit-form" :disabled="saving">
                {{ saving ? '保存中…' : '保存' }}
              </button>
            </div>
          </div>
        </div>
      </Teleport>

      <!-- ② 规格条：四张等宽卡，一眼扫完关键数字。
           数值在上、标签在下；不是页头右栏那种右对齐表格（要斜着看才能配对）。 -->
      <section
        v-if="spec.hasSpec && specBar.length && blockOn('layout-specbar')"
        class="specstrip"
        aria-label="规格速览积木 · 关键规格"
        :style="{ order: blockOrder('layout-specbar') }"
      >
        <div v-for="row in specBar" :key="row.label" class="panel spec">
          <div class="spec__value" :class="{ 'is-dense': row.dense, 'is-text': row.text }">{{ row.value }}</div>
          <div class="spec__label">{{ row.label }}</div>
        </div>
      </section>

      <!-- ③ 结构：形状与规则同卡双栏，按高度配平。
           左「缩略图 + 比例表」≈ 右「轨道树 + 断点 + 关系」；上一版把树和读数分栏，
           两栏差出 300px，卡里空一大块。 -->
      <section
        v-if="spec.hasSpec && (hasShapes || hasRules) && blockOn('layout-structure')"
        class="panel structure"
        aria-label="结构图积木 · 结构与空间规则"
        :style="{ order: blockOrder('layout-structure') }"
      >
        <div class="structure__head">
          <div class="pills">
            <span class="audience"><span class="audience__dot"></span>视觉比例（人读）</span>
            <span class="audience audience--ai"><span class="audience__dot"></span>轨道与验收树（AI 复刻基准）</span>
          </div>
          <span class="mutedcell structure__hint">悬停联动：缩略图 ↔ 比例 ↔ 轨道树</span>
        </div>

        <div class="structure__split" :class="{ 'is-single': !(hasShapes && hasRules) }">
          <div v-if="hasShapes" class="structure__col">
            <div v-if="spec.assert.length" class="sub">
              <div class="sub__head">
                <h2 class="sub__title">
                  结构缩略图 <span class="count">{{ spec.assert.length }} 块</span>
                </h2>
                <span class="sub__nums">
                  <!-- 悬停哪块，这里就换成哪块的坐标与尺寸；不悬停时不留空位 -->
                  <span v-if="activeAssert" class="mutedcell mono-num">
                    {{ activeAssert.posText }} · {{ activeAssert.sizeText }}
                  </span>
                  <span v-if="spec.canvas?.ratioCss" class="mutedcell mono-num sub__ratio">
                    aspect-ratio: {{ spec.canvas.ratioCss }}
                  </span>
                </span>
              </div>
              <div class="stagewrap">
                <div ref="stageEl" class="stage" :style="{ aspectRatio: stageRatioCss }">
                  <div
                    v-for="box in spec.assert"
                    :key="box.id"
                    class="stage__box"
                    :class="{
                      'is-edge': isEdgeBox(box),
                      'is-highlighted': isLit(box.syncKey)
                    }"
                    :style="box.rect"
                    :title="`${box.label} · ${box.posText} · ${box.sizeText}`"
                    @mouseenter="hoverSync(box.syncKey)"
                    @mouseleave="leaveSync"
                  >
                    <span class="stage__label">{{ box.label }}</span>
                    <!-- 读数两种写法都给：像素是**实测**（库里没有），括号里是**存的占比**。
                         框太窄时先改竖排（名字 / 像素 / 占比 各一行），再窄才整段不印。 -->
                    <span v-if="box.roomy" class="stage__num mono-num">
                      {{ boxPx(box) || box.sizeText }}
                      <span v-if="boxPx(box)" class="stage__pct">（{{ box.sizeText }}）</span>
                    </span>
                  </div>
                </div>
              </div>
            </div>

            <div v-if="spec.ratios.length" class="sub">
              <div class="sub__head">
                <h2 class="sub__title">比例</h2>
                <span class="mutedcell">{{ spec.ratios.length }} 项 · 长 × 宽按父轨道算</span>
              </div>
              <div class="tablewrap">
                <table class="dtable">
                  <thead>
                    <tr>
                      <th>元素</th>
                      <th>长 × 宽</th>
                      <th>说明</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr
                      v-for="row in spec.ratios"
                      :key="row.element"
                      :class="{ 'is-highlighted': isLit(row.syncKey) }"
                      @mouseenter="hoverSync(row.syncKey)"
                      @mouseleave="leaveSync"
                    >
                      <td class="dtable__key">{{ row.element }}</td>
                      <td class="mono-num">{{ row.sizeText }}</td>
                      <td class="dtable__note">{{ row.note || row.ref || '—' }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div v-if="hasShapes && hasRules" class="structure__divider" aria-hidden="true"></div>

          <div v-if="hasRules" class="structure__col">
            <div v-if="hasTree" class="sub">
              <div class="sub__head">
                <h2 class="sub__title">
                  放置结构 <span class="count">{{ spec.place.length }} 轨</span>
                </h2>
                <span class="mutedcell">分母：轨道总量 · 名字后是路径</span>
              </div>

              <!-- 每一级祖先一条竖线：还在继续就画实线，到此为止就空着。
                   最后一级换成肘形（├─ / └─），末枝不往下延伸。
                   这就是「位置 = 祖先链 + 兄弟下标」在视觉上的样子。 -->
              <div v-if="spec.place.length" class="tree">
                <div
                  v-for="row in treeRows"
                  :key="row.node.path"
                  class="track"
                  :title="row.node.path"
                  :class="{ 'is-highlighted': isLit(row.node.syncKey) }"
                  @mouseenter="hoverSync(row.node.syncKey)"
                  @mouseleave="leaveSync"
                >
                  <span class="track__left">
                    <span v-if="row.columns.length" class="rails" aria-hidden="true">
                      <span
                        v-for="(column, level) in row.columns"
                        :key="level"
                        class="rail"
                        :class="column.branch ? { 'is-branch': true, cont: column.cont } : { 'has-line': column.line }"
                      >
                        <span v-if="column.branch" class="rail__elbow"></span>
                      </span>
                    </span>
                    <span class="track__name mono-num">{{ row.node.label }}</span>
                    <!-- 机器名：提示词里给的路径就是它，两处对得上，抄的时候不用猜哪个是哪个 -->
                    <span v-if="row.node.relPath" class="track__path">{{ row.node.relPath }}</span>
                  </span>
                  <!-- 尺寸读法照参照稿：`338 × 116（100% × 74%）` —— 长乘宽，括号里是占比。
                       算不出像素的轨（`auto` 且没有子框）退回 `自适应`，不编数。 -->
                  <span v-if="trackSize(row.node)" class="track__size mono-num">{{ trackSize(row.node) }}</span>
                  <!-- 布局样式（`subgrid · row · gap 5fr`）靠行尾，尺寸读数靠行首 ——
                       左右各一栏，读的时候不用在名字和数字之间猜哪串是哪个。
                       容器轨写样式，叶子轨写比例表里那句说明，两者不会同时出现 -->
                  <span v-if="row.node.style || row.node.note" class="track__style">
                    {{ row.node.style || row.node.note }}
                  </span>
                </div>
              </div>

              <!-- 断点接在树后面：它说的是这棵树怎么收。
                   `collapse` 为空但有 `canvas.breakpoint` 时也要露出一行 —— 一个
                   声明过断点的资产，断点在页面上找不到，才是真的丢数据。 -->
              <div v-if="spec.collapse.length || spec.canvas?.breakpoint" class="cuts">
                <div class="sub__head">
                  <h2 class="sub__title">断点</h2>
                  <span class="mutedcell">轨道收拢规则</span>
                </div>
                <div class="bplist">
                  <div v-for="(row, index) in spec.collapse" :key="index" class="bp">
                    <span class="bp__px mono-num">{{ row.at }}</span>
                    <span class="bp__target">{{ row.trackLabel }}</span>
                    <span class="bp__desc">{{ row.changeText }}</span>
                    <span v-if="row.note" class="bp__note">{{ row.note }}</span>
                  </div>
                  <div v-if="!spec.collapse.length && spec.canvas?.breakpoint" class="bp">
                    <span class="bp__px mono-num">{{ spec.canvas.breakpoint }}</span>
                  </div>
                </div>
              </div>
            </div>

            <div v-if="spec.rel.length" class="sub">
              <div class="sub__head">
                <h2 class="sub__title">相对关系</h2>
                <span class="mutedcell">流外几何约束</span>
              </div>
              <div class="tablewrap">
                <table class="dtable dtable--rel">
                  <thead>
                    <tr>
                      <th>类型</th>
                      <th>关系</th>
                      <th>值</th>
                      <th>说明</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="(row, index) in spec.rel" :key="index">
                      <td><span class="relbadge">{{ row.typeText }}</span></td>
                      <td class="dtable__pair">
                        {{ row.aLabel }}
                        <!-- 只有一端的关系（「主卡占宽 72%」）不该拖一个没有目标的箭头 -->
                        <template v-if="row.bLabel">
                          <span class="dtable__arrow" aria-hidden="true">→</span> {{ row.bLabel }}
                        </template>
                      </td>
                      <td class="mono-num">{{ row.valueText || '—' }}</td>
                      <!-- 没写说明就整格不渲染：窄屏会多出一行只有一个「—」的空行 -->
                      <td v-if="row.note" class="dtable__note">{{ row.note }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- ③b 复刻提示词：给**看这页的人 / 其他模型**复现同构结构用，所以它是页面内容。
           入库说明（教模型往库里写什么）不在这里 —— 那是作者的工具，收在编辑弹窗里。 -->
      <details v-if="promptText && blockOn('layout-prompt')" class="panel fold prompt" :style="{ order: blockOrder('layout-prompt') }">
        <summary class="fold__sum">
          <span class="fold__title">
            ✍️ 提示词积木 · 复刻提示词
            <span class="fold__sub">整段复制给其他模型，可生成同构结构</span>
          </span>
          <!-- `@click.stop.prevent` 不能省：summary 里点任何东西都会连带展开/收起 -->
          <span class="prompt__acts">
            <button class="btn btn--primary btn--sm" type="button" @click.stop.prevent="copyPrompt">
              {{ promptCopied ? '已复制' : '复制提示词' }}
            </button>
            <span class="fold__chev">
              <span class="fold__word">展开查看</span>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <polyline points="6 9 12 15 18 9" />
              </svg>
            </span>
          </span>
        </summary>
        <div class="fold__body">
          <!-- 单行写：`<pre>` 里的换行与缩进会被当正文渲染 -->
          <pre class="prompt__pre">{{ promptText }}</pre>
        </div>
      </details>

      <!-- ③c Markdown 文档板块：仅当条目所用模板启用了 'doc' 板块才渲染。
           这是「自己的资料库」正文 —— 阅读态把 md 渲染成排版好的 HTML；
           有编辑权时可切成源码 + 实时预览双栏编辑，存回 item.meta.docMd。 -->
      <section v-if="docEnabled" class="panel docsec" :style="{ order: 45 }">
        <header class="docsec__head">
          <span class="docsec__title">文档</span>
          <span class="docsec__acts">
            <template v-if="canEdit && !previewMode && !docEditing">
              <button class="btn btn--ghost btn--sm" type="button" @click="startDocEdit">
                {{ docMd ? '编辑文档' : '写文档' }}
              </button>
            </template>
          </span>
        </header>

        <!-- 编辑态：左源码、右实时预览 -->
        <template v-if="docEditing">
          <div class="docsec__split">
            <div class="docsec__pane">
              <label class="docsec__label" for="item-doc-src">Markdown 源码</label>
              <textarea
                id="item-doc-src"
                v-model="docDraft"
                class="input docsec__area"
                spellcheck="false"
                placeholder="# 标题&#10;&#10;- 列表项&#10;&#10;支持 **粗体** / `代码` / 表格 / 引用 / 代码块"
              ></textarea>
            </div>
            <div class="docsec__pane">
              <span class="docsec__label">实时预览</span>
              <!-- 预览渲染的是草稿，空时给一句占位，避免一大片空白 -->
              <div v-if="docDraftHtml" class="md-body docsec__prev" v-html="docDraftHtml"></div>
              <div v-else class="docsec__placeholder">开始输入，右侧实时渲染</div>
            </div>
          </div>
          <p v-if="docError" class="docsec__err">{{ docError }}</p>
          <div class="docsec__foot">
            <span class="docsec__hint">支持标题 / 列表 / 代码块 / 表格 / 引用 / 粗斜体 / 链接；图片走外链</span>
            <span class="docsec__btns">
              <button class="btn btn--ghost btn--sm" type="button" :disabled="docSaving" @click="cancelDocEdit">取消</button>
              <button class="btn btn--primary btn--sm" type="button" :disabled="docSaving" @click="saveDoc">
                {{ docSaving ? '保存中…' : '保存文档' }}
              </button>
            </span>
          </div>
        </template>

        <!-- 阅读态：把渲染好的安全 HTML 铺开；没内容时给一句引导（仅编辑者可见） -->
        <template v-else>
          <div v-if="docHtml" class="md-body docsec__body" v-html="docHtml"></div>
          <p v-else-if="canEdit && !previewMode" class="docsec__empty">
            还没有文档。点右上角「写文档」开始记录，内容会随条目一起保存。
          </p>
        </template>
      </section>

      <!-- ③d Markdown 槽位：模板 slots 里声明 type:'markdown' 的段落，
           原文存 item.slotContents[slot.key]，与 meta.docMd 的文档板块分开。
           排版编辑后续再做，这里先按模板顺序只读展示。 -->
      <section
        v-if="blockOn('layout-prompt') && mdSlotSections.length"
        class="panel mdslots"
        :style="{ order: 46 }"
      >
        <header class="mdslots__head">
          <span class="mdslots__title">Markdown 槽位</span>
        </header>
        <div v-for="section in mdSlotSections" :key="section.key" class="mdslots__item">
          <div class="mdslots__label">{{ section.label }}</div>
          <div class="md-body mdslots__body" v-html="section.html"></div>
        </div>
      </section>

      <!-- 适用积木（usage）已按需求删除；没有规格字段的条目仍摊它自己的字段 -->
      <section
        v-if="!spec.hasSpec && metaRows.length && blockOn('layout-meta')"
        class="panel usage"
        :style="{ order: blockOrder('layout-meta') }"
      >
        <div class="usage__left usage__left--facts">
          <span class="usage__badge">专属字段</span>
          <dl class="facts">
            <template v-for="row in metaRows" :key="row.key">
              <dt class="mono-num">{{ row.label }}</dt>
              <dd>{{ row.value }}</dd>
            </template>
          </dl>
        </div>
      </section>

      <!-- ⑤ 附件：文件与 meta 原文默认折叠，收尾轻。
           补文件的入口是 `POST /items/:publicId/files`（弹窗里选 role 后直传）。
           文件与 meta 各是一块积木，独立开关与排序（CSS order），不共用包装层。 -->
        <details v-if="blockOn('layout-files')" class="panel fold" :style="{ order: blockOrder('layout-files') }">
          <summary class="fold__sum">
            <span class="fold__title">📎 文件积木 · 文件 <span class="fold__sub">{{ filesSummary }}</span></span>
            <span class="fold__chev">
              <span class="fold__word">展开查看</span>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <polyline points="6 9 12 15 18 9" />
              </svg>
            </span>
          </summary>
          <div class="fold__body">
            <div class="files__bar">
              <button v-if="canEdit && !previewMode" class="btn btn--ghost btn--sm" type="button" @click="openUpload">上传文件</button>
            </div>

            <p v-if="!groups.length" class="files__empty">还没有文件</p>

            <template v-else>
              <div class="filehead" aria-hidden="true">
                <span>组</span>
                <span>角色</span>
                <span>文件名</span>
                <span>MIME</span>
                <span>大小</span>
                <span>操作</span>
              </div>
              <div v-for="group in groups" :key="group.id" class="files__group">
                <div v-for="file in group.files" :key="file.key" class="filerow">
                  <span class="filerow__group">{{ group.name }}</span>
                  <span class="filerow__role">{{ file.label }}</span>
                  <span class="filerow__name mono-num" :title="file.name">{{ file.name }}</span>
                  <span class="filerow__mime">{{ file.mime }}</span>
                  <span class="filerow__size mono-num">{{ file.sizeText }}</span>
                  <!-- 两个动作包一层：窄屏整块塞进 action 区，散着放会被拆到不同行 -->
                  <span class="filerow__act">
                    <a class="lnk" :href="file.url" :download="file.name">下载</a>
                    <!-- 预览模式是「访客视角」：能下载（那是看内容要用的），但不能删。
                         半个管理动作留在里面，预览就不叫预览了。 -->
                    <template v-if="canEdit && !previewMode">
                      <span class="lnk__sep" aria-hidden="true">/</span>
                      <button
                        class="lnk lnk--danger"
                        type="button"
                        :disabled="removingKey === file.key"
                        @click="removeFile(file.key)"
                      >
                        {{ removingKey === file.key ? '删除中…' : '删除' }}
                      </button>
                    </template>
                  </span>
                </div>
              </div>
            </template>
          </div>
        </details>

        <details v-if="metaJson && blockOn('layout-meta')" class="panel fold" :style="{ order: blockOrder('layout-meta') }">
          <summary class="fold__sum">
            <span class="fold__title">🧾 meta 积木 · meta 原文（JSON）</span>
            <span class="fold__chev">
              <span class="fold__word">AI 结构化配置</span>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <polyline points="6 9 12 15 18 9" />
              </svg>
            </span>
          </summary>
          <div class="fold__body">
            <div class="jsontool">
              <!-- 字段清单取自这条条目真实写了什么，不在版式里写死 ——
                   换一套模板（字段叫 layout / anchors），这串自动跟着变 -->
              <span v-if="structuredMetaKeys.length" class="jsontool__hint">
                {{ structuredMetaKeys.length }} 类结构化字段：{{ structuredMetaKeys.join(' · ') }}
              </span>
              <button class="jsontool__btn" :class="{ 'is-done': jsonCopied }" type="button" @click="copyMetaJson">
                {{ jsonCopied ? '已复制' : '复制 JSON' }}
              </button>
            </div>
            <!-- 单行写：`<pre>` 里的换行与缩进会被当正文渲染 -->
            <pre class="json"><span v-for="(token, index) in jsonTokens" :key="index" :class="token.cls">{{ token.text }}</span></pre>
          </div>
        </details>

        <!-- 额外积木：模板从积木库里加进来的（含自定义代码片段积木）。
             有 codeHtml 的跑 sandbox iframe；没有的只给名字占位，避免静默消失。 -->
        <section
          v-for="extra in extraBlocks"
          :key="extra.code"
          class="panel fold extrablock"
          :style="{ order: extra.order * 10 }"
        >
          <header class="fold__head">
            <span class="fold__title">🧩 {{ extra.name }}</span>
          </header>
          <div class="extrablock__body">
            <iframe
              v-if="extraBlockSrc(extra)"
              class="extrablock__frame"
              :srcdoc="extraBlockSrc(extra)"
              sandbox="allow-scripts"
              :title="extra.name"
              loading="lazy"
            ></iframe>
            <p v-else class="faint">这块积木没有可运行的展示代码。</p>
            <p v-if="extraBlockErrors[extra.code]" class="extrablock__error">
              积木渲染出错：{{ extraBlockErrors[extra.code] }}
            </p>
          </div>
        </section>
    </template>
  </div>
</template>

<style scoped>
/* 字号刻度集中在这里：这张页面只允许五级，改字号就是改这五个变量。 */
.detail {
  --fs-xs: 11px;
  --fs-sm: 12.5px;
  --fs-base: 14px;
  --fs-lg: 17px;
  --fs-xl: 22px;
  --card-pad: 18px;

  display: flex;
  flex-direction: column;
  gap: 14px;
  /* 满宽：外层（AppShell）不设 max-width，这里也不收口。
     横向还有富余时由内部网格自己分栏（规格条 / 结构双栏），不靠缩窄整页制造留白。 */
  width: 100%;
  font-size: var(--fs-base);
  color: var(--mauth-text);
}

.mono-num {
  font-family: var(--font-mono);
  font-size: var(--fs-xs);
  font-variant-numeric: tabular-nums;
  font-weight: 500;
}

/* 小标题右侧的一句旁注（`aspect-ratio: 352 / 156`、`流外几何约束`） */
.mutedcell {
  font-size: var(--fs-xs);
  color: var(--mauth-text-mid);
  white-space: nowrap;
}

/* ── 面包屑 ──────────────────────────────────────────────────────────── */

.detail__bar {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: var(--fs-xs);
}

/* 返回：一枚有边界的小按钮。底色取 surface-3、描边取 border-strong ——
   白底卡上再用白色填充就只剩一圈极淡的边，等于没边；
   在这行灰字面包屑里它是唯一的实体件，「可以点」这件事要说在形状上。
   圆角给 8px 而不是 `--mauth-radius-sm`（12px）：26px 高的控件上 12px 已经接近胶囊，
   和设计稿里的圆角矩形是两个形状。 */
.backbtn {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  gap: 5px;
  height: 26px;
  padding: 0 10px 0 9px;
  border: 1px solid var(--mauth-border-strong);
  border-radius: 8px;
  background: var(--mauth-surface-3);
  color: var(--mauth-text);
  font-size: var(--fs-xs);
  line-height: 1;
  cursor: pointer;
  transition: border-color 0.15s ease, color 0.15s ease, background 0.15s ease;
}

.backbtn:hover {
  border-color: var(--mauth-primary);
  background: color-mix(in srgb, var(--mauth-primary) 8%, var(--mauth-surface-3));
  color: var(--mauth-primary);
}

.backbtn__arrow {
  font-size: var(--fs-sm);
  line-height: 1;
}

.detail__crumb {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--mauth-text-mid);
  min-width: 0;
}

.detail__link {
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--mauth-text-mid);
  font-size: var(--fs-xs);
  cursor: pointer;
}

.detail__link:hover {
  color: var(--mauth-primary);
}

.detail__sep {
  color: var(--mauth-text-faint);
}

/* 末级集合：仍是可点的按钮（点了就按这一级筛库浏览），
   只是比前两级淡一点 —— 它同时是「你现在在哪」的落点。 */
.detail__coll {
  min-width: 0;
  max-width: 220px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 当前所在的那一级：颜色压到正文色，前面几级留在 mid —— 深浅就是「这里/往上」。 */
.detail__coll.is-current {
  color: var(--mauth-text);
}

/* ── ① 封面：身份 + 通栏图 ───────────────────────────────────────────── */

.cover {
  padding: var(--card-pad);
  display: flex;
  flex-direction: column;
  gap: 14px;
  /* 极淡的一层主色，让封面与下面白卡分出层次 */
  background:
    radial-gradient(120% 90% at 0% 0%, color-mix(in srgb, var(--mauth-primary) 7%, transparent) 0%, transparent 62%),
    linear-gradient(
      180deg,
      color-mix(in srgb, var(--mauth-primary) 4%, var(--mauth-surface)) 0%,
      var(--mauth-surface) 100%
    );
}

.cover__top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.cover__badges {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
  font-size: var(--fs-xs);
  color: var(--mauth-text-mid);
}

.vchip {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: var(--fs-xs);
  font-weight: 600;
  white-space: nowrap;
  background: color-mix(in srgb, var(--mauth-primary) 10%, transparent);
  color: var(--mauth-primary);
}

.vchip--muted {
  background: var(--mauth-surface-2);
  color: var(--mauth-text-mid);
  border: 1px solid var(--mauth-border);
}

.vchip--public {
  background: color-mix(in srgb, var(--mauth-accent) 12%, transparent);
  color: var(--mauth-accent);
}

.cover__stamp {
  color: var(--mauth-text-faint);
}

.cover__actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.cover__title {
  margin: 0;
  font-size: var(--fs-xl);
  font-weight: 700;
  line-height: 1.3;
  letter-spacing: -0.015em;
}

/* 摘要限两行：长摘要原本五、六行，把图挤到第二屏。展开按钮只在真长时出现。
   🔴 宽度吃满卡片（早先收在一段字符上限里）：半宽的摘要在这张卡里像一段旁注，
   而它是「一句话介绍」，和标题同一等。限高两行是刻意的，别一起删掉。 */
.cover__abstract {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
}

.cover__summary {
  margin: 0;
  /* 100% 而不是让 flex 收成内容宽：下面那份量行数的副本要按**同一个宽度**换行，
     两者宽度不一致时数出来的行数就不是正文的行数。 */
  width: 100%;
  font-size: var(--fs-base);
  line-height: 1.62;
  color: var(--mauth-text-mid);
}

.cover__summary.is-clamped {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  overflow: hidden;
}

/* 只用来数行数，看不见也不占位 */
.cover__probe {
  position: absolute;
  top: 0;
  left: 0;
  visibility: hidden;
  pointer-events: none;
  display: block;
  -webkit-line-clamp: unset;
}

.btn-expand {
  padding: 3px 9px;
  border: 0;
  border-radius: 999px;
  background: color-mix(in srgb, var(--mauth-primary) 8%, transparent);
  color: var(--mauth-primary);
  font-size: var(--fs-xs);
  font-weight: 600;
  cursor: pointer;
  transition: background-color 0.15s;
}

.btn-expand:hover {
  background: color-mix(in srgb, var(--mauth-primary) 15%, transparent);
}

.cover__meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.taglist {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.tagpill {
  padding: 3px 9px;
  border-radius: 999px;
  border: 1px solid var(--mauth-border);
  background: var(--mauth-surface-2);
  color: var(--mauth-text-mid);
  font-size: var(--fs-xs);
  font-weight: 500;
}

.pid {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 4px 6px 4px 11px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--mauth-primary) 6%, var(--mauth-surface));
  border: 1px solid color-mix(in srgb, var(--mauth-primary) 24%, var(--mauth-border));
  font: inherit;
  font-size: var(--fs-xs);
  cursor: pointer;
  transition: border-color 0.15s;
}

.pid:hover {
  border-color: color-mix(in srgb, var(--mauth-primary) 46%, var(--mauth-border));
}

.pid__label {
  font-weight: 700;
  letter-spacing: 0.06em;
  color: var(--mauth-primary);
}

.pid__code {
  font-family: var(--font-mono);
  font-size: var(--fs-xs);
  font-weight: 600;
  color: var(--mauth-text);
  font-variant-numeric: tabular-nums;
}

.pid__act {
  padding: 3px 9px;
  border-radius: 999px;
  border: 1px solid var(--mauth-border);
  background: var(--mauth-surface);
  color: var(--mauth-text);
  font-size: var(--fs-xs);
  font-weight: 600;
  transition: border-color 0.15s, color 0.15s, background-color 0.15s;
}

.pid:hover .pid__act {
  border-color: var(--mauth-primary);
  color: var(--mauth-primary);
}

.pid__act.is-done {
  background: color-mix(in srgb, var(--mauth-accent) 14%, var(--mauth-surface));
  border-color: var(--mauth-accent);
  color: var(--mauth-accent);
}

/* 图按自身尺寸居中，不裁不拉、不放大；舞台只做一层很薄的底。
   🔴 舞台上不给 min-height：4:1 的图在窄屏只有 90px 高，写死最小高度会让
   图上下各多出一条空带，看着像图没加载完。空态自己带高度。 */
.preview {
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

/* 可运行 HTML 预览：副本自带整页暗色画布，宿主只给边框与确定高度。
   🔴 高度不能靠内容撑：iframe 不撑父级，没高度整块会塌成 0。
   🔴 不加 sandbox：卡片点击 / 方向键 / 滚轮 / 滑块都要在 iframe 里照常跑。 */
.preview__live {
  display: block;
  width: 100%;
  height: clamp(360px, 90vw, 620px);
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-sm);
  background: var(--mauth-surface-2);
}

/* ── 3D 封面流（iTunes Cover Flow） ──────────────────────────────────────
 * 舞台给透视、轨道 preserve-3d，每张卡片由 JS 按 offset 算 transform 摆位。
 * 🔴 舞台必须有确定高度：3D 卡片是绝对定位的，撑不开父级；没高度整块会塌成 0。
 * 🔴 倒影画在卡片外，所以舞台给 overflow 裁切，别让倒影压到下面缩略图带。
 */
.preview__stage {
  position: relative;
  width: 100%;
  height: clamp(200px, 32vw, 400px);
  padding: 8px;
  border-radius: var(--mauth-radius-sm);
  border: 1px solid var(--mauth-border);
  background: var(--mauth-surface-2);
  overflow: hidden;
  perspective: 1200px;
  touch-action: pan-y;
}

/* 轨道：保留 3D 空间，卡片的 transform 由 JS 内联给定 */
.preview__flow {
  position: absolute;
  inset: 8px;
  transform-style: preserve-3d;
}

/* 网格平铺：卡片不再绝对定位，静态铺开 */
.preview__flow--grid {
  position: static;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
  gap: 12px;
  transform-style: flat;
}
.preview__flow--grid .preview__slide {
  position: static;
  width: 100%;
  transform: none !important;
  opacity: 1 !important;
  filter: none !important;
}
.preview__flow--grid .preview__dimmer { display: none; }

/* 横向滑动：一行横排，溢出滚动 */
.preview__flow--row {
  position: static;
  display: flex;
  gap: 12px;
  overflow-x: auto;
  padding: 8px 4px 14px;
  transform-style: flat;
}
.preview__flow--row .preview__slide {
  position: static;
  flex: 0 0 clamp(170px, 26vw, 320px);
  width: auto;
  transform: none !important;
  opacity: 1 !important;
  filter: none !important;
}
.preview__flow--row .preview__dimmer { display: none; }

/* 层叠轮播：卡片叠在舞台中心附近，由 JS 给 translate/translateZ/scale 摆位；
   比 coverflow 更「叠」——横向偏移小、靠 Z 后退与缩放分层，像一摞照片抽一张。
   🔴 倒影只给 coverflow：叠卡时 -webkit-box-reflect 会穿层压到下一张。 */
.preview__flow--stack .preview__slide {
  -webkit-box-reflect: unset;
}

/* 单张卡片：绝对定位到舞台中心，JS 的 transform 里带 translate(-50%,-50%) 归位。
   🔴 固定尺寸而不是跟随图片原比例：3D 旋转需要一个稳定的矩形面，图靠
      `object-fit:contain` 完整落在这块面里，宽图/方图都不变形。
   🔴 过渡曲线抄参考模板的物理阻尼：0.55s cubic-bezier(.22,1,.36,1)。 */
.preview__slide {
  position: absolute;
  top: 50%;
  left: 50%;
  /* 宽高比锁 4:3：一张公式管宽，高自动跟着走，缩放时不会变形。
     🔴 与 JS 的 coverCardWidth() 同源（30vw / 170 / 400），别再写死 vh 上限。 */
  width: clamp(170px, 30vw, 400px);
  height: auto;
  aspect-ratio: 4 / 3;
  border-radius: 12px;
  cursor: pointer;
  transform-style: preserve-3d;
  transition: transform 0.55s cubic-bezier(0.22, 1, 0.36, 1),
              opacity 0.55s ease,
              filter 0.55s ease;
  will-change: transform, opacity;
  /* iTunes 式倒影：一层渐变压在卡片下方，深浅主题通用 */
  -webkit-box-reflect: below 10px linear-gradient(
    to bottom,
    rgba(0, 0, 0, 0) 58%,
    rgba(0, 0, 0, 0.18) 82%,
    rgba(0, 0, 0, 0.45) 100%
  );
}

/* 卡片面：图片与暗角都画在这一层，圆角与投影不跟着倒影重复 */
.preview__cardface {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  overflow: hidden;
  border-radius: 12px;
  border: 1px solid var(--mauth-border);
  background: var(--mauth-surface);
  box-shadow: 0 18px 40px -14px var(--mauth-shadow-color);
}

.preview__cardface::after {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(
    135deg,
    color-mix(in srgb, var(--mauth-text) 10%, transparent) 0%,
    transparent 48%
  );
  pointer-events: none;
}

/* 激活卡：主色光晕把它从两侧「抬」出来 */
.preview__slide.is-active .preview__cardface {
  border-color: color-mix(in srgb, var(--mauth-primary) 55%, var(--mauth-border));
  box-shadow: 0 24px 48px -12px var(--mauth-shadow-color),
              0 0 28px color-mix(in srgb, var(--mauth-primary) 32%, transparent);
}

/* 两侧卡的暗角：距离感靠明度补一层，比单纯缩小更有纵深 */
.preview__dimmer {
  position: absolute;
  inset: 0;
  background: color-mix(in srgb, var(--mauth-text) 42%, transparent);
  opacity: 0;
  transition: opacity 0.55s ease;
  pointer-events: none;
}

.preview__slide:not(.is-active) .preview__dimmer {
  opacity: 1;
}

/* 远端卡片留着 DOM 才能接着播 transition，只关可见性与交互 */
.preview__slide.is-hidden {
  opacity: 0;
  pointer-events: none;
}

.preview__cardface img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: contain;
}

.preview__slide.is-active {
  cursor: zoom-in;
}

/* 坏图不显示浏览器的破图图标，换一句人话 */
.preview__imgfail {
  padding: 0 16px;
  color: var(--mauth-text-faint);
  font-size: var(--fs-sm);
}

.preview__slide.is-active .preview__imgfail {
  min-height: 134px;
  display: flex;
  align-items: center;
}

/* 动作浮层：压在主图之上，贴着这张图的右下角。
   `pointer-events:none` 在外层、`auto` 在胶囊上 —— 两层都 auto 的话，
   图上一整条透明带会挡住「点图放大」的事件。 */
.preview__tools {
  position: absolute;
  right: 8px;
  bottom: 8px;
  left: 8px;
  z-index: 3;
  display: flex;
  align-items: center;
  gap: 8px;
  pointer-events: none;
}

.preview__tools__acts {
  display: flex;
  gap: 6px;
  margin-left: auto;
}

/* 右上角那一格：只放删除。`left`/`bottom` 必须收回 —— 否则它跟右下那组
   共用同一条边，两排胶囊会叠在一起。 */
.preview__tools--corner {
  top: 8px;
  bottom: auto;
  left: auto;
  justify-content: flex-end;
}

/* 反色胶囊：底色取正文色、字取面板色。深浅两套主题各反一次，压在任意明暗的
   图上都读得出来 —— 不用为「图上是深色还是浅色」再配一套固定色值。 */
.preview__pill {
  display: inline-flex;
  align-items: center;
  height: 26px;
  padding: 0 10px;
  border: 1px solid color-mix(in srgb, var(--mauth-surface) 34%, transparent);
  border-radius: 999px;
  background: color-mix(in srgb, var(--mauth-text) 62%, transparent);
  color: var(--mauth-surface);
  font-size: var(--fs-xs);
  font-weight: 600;
  line-height: 1;
  text-decoration: none;
  white-space: nowrap;
  cursor: pointer;
  pointer-events: auto;
  backdrop-filter: blur(6px);
  transition: background-color 0.15s ease;
}

.preview__pill:hover {
  background: color-mix(in srgb, var(--mauth-text) 80%, transparent);
}

/* 图标键：正圆、不带字，所以左右内边距要收掉，否则比页码胶囊宽一圈 */
.preview__pill--icon {
  width: 26px;
  padding: 0;
  justify-content: center;
}

/* 危险动作：平时仍是反色键（压在任意明暗的图上都读得清），指过去才翻成红底 ——
   不常喊，喊一次就是提醒「这一下删了拿不回来」。 */
.preview__pill--danger:hover:not(:disabled) {
  border-color: color-mix(in srgb, var(--mauth-danger) 55%, transparent);
  background: var(--mauth-danger);
}

.preview__pill--danger:disabled {
  opacity: 0.5;
  cursor: default;
}

/* 左右切换箭头：钉在舞台两侧。反色胶囊跟图上的下载/删除同一套语言，
   压在任意明暗的卡片上都读得清。
   🔴 z-index 要高于卡片的 `100 - |offset|`，否则卡片滑过来会把箭头盖住。 */
.preview__nav {
  position: absolute;
  top: 50%;
  z-index: 200;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  padding: 0;
  border: 1px solid color-mix(in srgb, var(--mauth-surface) 38%, transparent);
  border-radius: 999px;
  background: color-mix(in srgb, var(--mauth-text) 62%, transparent);
  color: var(--mauth-surface);
  cursor: pointer;
  transform: translateY(-50%);
  backdrop-filter: blur(6px);
  transition: background-color 0.15s ease;
}

.preview__nav:hover {
  background: color-mix(in srgb, var(--mauth-text) 84%, transparent);
}

.preview__nav--prev {
  left: 12px;
}

.preview__nav--next {
  right: 12px;
}

/* 图下一行：只剩文件名，长名截断。动作都在图上那两层浮层里，这一行不再放按钮 */
.preview__cap {
  display: flex;
  align-items: center;
  font-family: var(--font-mono);
  font-size: var(--fs-xs);
  color: var(--mauth-text-faint);
}

.preview__name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 缩略图带：一行小方图，多了横向滚 */
.preview__thumbs {
  display: flex;
  align-items: center;
  gap: 6px;
  overflow-x: auto;
  padding-bottom: 2px;
}

.preview__thumb {
  flex: 0 0 auto;
  width: 56px;
  height: 40px;
  padding: 0;
  overflow: hidden;
  border: 1px solid var(--mauth-border);
  border-radius: 6px;
  background: var(--mauth-surface-2);
  cursor: pointer;
  opacity: 0.72;
  transition: border-color 0.15s ease, opacity 0.15s ease;
}

.preview__thumb img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.preview__thumb:hover {
  opacity: 1;
}

.preview__thumb.is-on {
  border-color: var(--mauth-primary);
  box-shadow: 0 0 0 1px var(--mauth-primary);
  opacity: 1;
}

/* 加号：虚框，明确是「再来一张」而不是又一张图 */
.preview__thumb--add {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-style: dashed;
  border-color: var(--mauth-border-strong);
  background: transparent;
  color: var(--mauth-text-mid);
  font-size: var(--fs-lg);
  line-height: 1;
  opacity: 1;
}

/* 真实文件输入框：视觉上藏起来但**不能** `display:none` —— 隐藏的 input 在部分
   浏览器里点 label 不弹选择器。用 `fixed` + 1px 而不是 `absolute`：外面那层
   `label` 有时是 `<button>` 式的 `.btn`、有时是缩略图，两者定位上下文不同，
   `fixed` 与容器无关，两种位置都不会被 `overflow:hidden` 影响。 */
.preview__pick {
  position: fixed;
  top: -100px;
  left: -100px;
  width: 1px;
  height: 1px;
  opacity: 0;
  pointer-events: none;
}

.preview__err {
  margin: 0;
}

.preview__thumb--add:hover {
  border-color: var(--mauth-primary);
  color: var(--mauth-primary);
}

/* 空态：一张图都没有。虚线框 + 上传入口，别让人对着一块空白猜 */
.preview__empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  min-height: 134px;
  border-radius: var(--mauth-radius-sm);
  border: 1px dashed var(--mauth-border);
  background: var(--mauth-surface-2);
  color: var(--mauth-text-faint);
  font-size: var(--fs-sm);
}

/* ── 灯箱（放大看） ─────────────────────────────────────────────────────
 *
 * 🔴 `z-index: 3200` 不是随手写的：编辑弹窗 `.msk` 是 3100，风险验证框 4000 ——
 *   灯箱要压住弹窗，但不能盖住验证框。
 * 🔴 挂在 body 上（Teleport）之后不再继承 `.detail` 的字号刻度，所以这里重定义一遍。
 */
.lbox {
  --fs-xs: 11px;
  --fs-sm: 12.5px;
  --fs-base: 14px;
  --fs-lg: 17px;

  position: fixed;
  inset: 0;
  z-index: 3200;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  /* 遮罩取正文色压暗，不用黑：深色主题下也自动跟着翻转 */
  background: color-mix(in srgb, var(--mauth-text) 72%, transparent);
  backdrop-filter: blur(3px);
  font-size: var(--fs-base);
  color: var(--mauth-text);
}

.lbox__img {
  display: block;
  max-width: 92vw;
  max-height: 88vh;
  object-fit: contain;
  border-radius: var(--mauth-radius-sm);
}

/* 底部一条：文件名 + 下载 + 关闭 */
.lbox__bar {
  position: absolute;
  left: 50%;
  bottom: 20px;
  display: flex;
  align-items: center;
  gap: 10px;
  max-width: min(92vw, 720px);
  padding: 8px 12px;
  border-radius: 999px;
  border: 1px solid var(--mauth-border-strong);
  background: var(--mauth-surface);
  color: var(--mauth-text);
  font-size: var(--fs-xs);
  transform: translateX(-50%);
}

.lbox__name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--mauth-text-mid);
}

.lbox__nav {
  position: absolute;
  top: 50%;
  z-index: 2;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  padding: 0;
  border: 1px solid var(--mauth-border-strong);
  border-radius: 999px;
  background: var(--mauth-surface);
  color: var(--mauth-text);
  font-size: var(--fs-lg);
  line-height: 1;
  cursor: pointer;
  transform: translateY(-50%);
}

.lbox__nav:hover {
  border-color: var(--mauth-primary);
  color: var(--mauth-primary);
}

.lbox__nav--prev {
  left: 16px;
}

.lbox__nav--next {
  right: 16px;
}

/* ── 弹窗（编辑资料，含附件） ─────────────────────────────────────────────
 *
 * 🔴 三条一起看：
 *   ① 必须 `<Teleport to="body">` —— `.detail` 里的卡片都带 overflow 与圆角，
 *      弹窗留在里面会被裁掉边；
 *   ② 挂到 body 之后**不再继承 `.detail` 的字号刻度**，所以 `.msk` 上重定义一遍。
 *      漏了这五个变量，弹窗里的字会退回浏览器默认字号，与整页对不上；
 *   ③ 居中靠 `align-items: center`，而**能装下**靠 `.mdl` 的 `max-height` + 内部滚动。
 *      早先用 `align-items: flex-start` + `padding-top: 6vh` 让整层滚 —— 表单短的时候
 *      弹窗挂在偏上三分之一处像个通知条，长的时候滚到一半头就出去了。
 */
.msk {
  --fs-xs: 11px;
  --fs-sm: 12.5px;
  --fs-base: 14px;
  --fs-lg: 17px;
  --fs-xl: 22px;

  position: fixed;
  inset: 0;
  /* 高于侧栏与个人信息浮层（3000），低于风险验证框（4000）——验证框出现时
     其它交互都该被挡住，它不能被这一层盖掉 */
  z-index: 3100;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  overflow: auto;
  background: color-mix(in srgb, var(--mauth-text) 38%, transparent);
  backdrop-filter: blur(2px);
  font-size: var(--fs-base);
  color: var(--mauth-text);
}

.mdl {
  display: flex;
  flex-direction: column;
  width: 100%;
  /* 920 = 两列表单 + 附件清单 + JSON 编辑区都摊开还不显窄的下限；92vw 兜住小屏 */
  max-width: min(920px, 92vw);
  /* 高度锁在视口内：超了滚 `.mdl__body`，头部与保存键不动 */
  max-height: min(860px, calc(100dvh - 48px));
  /* 圆角要它兜：内部滚动的子元素会从圆角处顶出去 */
  overflow: hidden;
  border: 1px solid var(--mauth-border-strong);
  border-radius: var(--mauth-radius);
  background: var(--mauth-surface);
  box-shadow: 0 24px 60px var(--mauth-shadow-color);
}

.mdl__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 16px 22px;
  border-bottom: 1px solid var(--mauth-border);
}

.mdl__title {
  font-size: var(--fs-xl);
  font-weight: 600;
  letter-spacing: -0.01em;
}

.mdl__x {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--mauth-text-mid);
  font-size: var(--fs-sm);
  cursor: pointer;
}

.mdl__x:hover:not(:disabled) {
  background: var(--mauth-surface-3);
  color: var(--mauth-text);
}

.mdl__x:disabled {
  opacity: 0.4;
  cursor: default;
}

.mdl__body {
  /* `min-height: 0` 不能省：flex 子项默认按内容撑高，overflow 就永远不触发 */
  flex: 1 1 auto;
  min-height: 0;
  padding: 20px 22px;
  overflow: auto;
  overscroll-behavior: contain;
}

/* 保存键不跟着长表单滚走：改完最后一格不用再翻回去找按钮 */
.mdl__foot {
  display: flex;
  flex-shrink: 0;
  justify-content: flex-end;
  gap: 8px;
  padding: 14px 22px;
  border-top: 1px solid var(--mauth-border);
  background: var(--mauth-surface);
}

/* ── 编辑表单 ─────────────────────────────────────────────────────────── */

.edit__form {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 16px 18px;
  align-items: start;
}

/* 通栏：标题 / 一句话介绍 / 可见性 / 附件 / 结构化字段 */
.edit__wide {
  grid-column: 1 / -1;
}

.edit__form :deep(.field) {
  margin: 0;
}

/* ── 标签编辑器：已选 chips + 搜索候选 ───────────────────────────────
   只用一个输入框，边打边搜全库标签；chip 可单个摘除，候选点一下就加。 */
.tagedit {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.tagedit__chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.tagedit__chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 6px 3px 9px;
  border: 1px solid color-mix(in srgb, var(--mauth-primary) 32%, var(--mauth-border));
  border-radius: 999px;
  background: color-mix(in srgb, var(--mauth-primary) 10%, var(--mauth-surface));
  color: var(--mauth-text);
  font-size: var(--fs-sm);
  line-height: 1.4;
}

.tagedit__chip-x {
  border: 0;
  padding: 0 2px;
  background: transparent;
  color: var(--mauth-text-mid);
  font: inherit;
  font-size: 14px;
  line-height: 1;
  cursor: pointer;
}

.tagedit__chip-x:hover {
  color: var(--mauth-primary);
}

.tagedit__input-wrap {
  position: relative;
  flex: 1 1 160px;
  min-width: 140px;
}

.tagedit__input {
  width: 100%;
}

.tagedit__menu {
  position: absolute;
  z-index: 5;
  top: calc(100% + 4px);
  left: 0;
  right: 0;
  max-height: 220px;
  overflow-y: auto;
  padding: 4px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-sm);
  background: var(--mauth-surface);
  box-shadow: 0 8px 24px var(--mauth-shadow-color);
}

.tagedit__option {
  display: block;
  width: 100%;
  padding: 7px 10px;
  border: 0;
  border-radius: var(--mauth-radius-xs, 8px);
  background: transparent;
  color: var(--mauth-text);
  font: inherit;
  font-size: var(--fs-sm);
  text-align: left;
  cursor: pointer;
}

.tagedit__option:hover {
  background: var(--mauth-surface-2);
  color: var(--mauth-primary);
}

.tagedit__count {
  flex: 0 0 auto;
  color: var(--mauth-text-faint);
  font-size: var(--fs-xs, 11px);
}

/* 资源替换常驻行：封面 / 展示图两个按钮不能被折叠的附件藏起来 */
.edit__replace-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-bottom: 16px;
  padding-bottom: 14px;
  border-bottom: 1px solid var(--mauth-border);
}

.edit__replace-hint {
  margin-right: 2px;
  font-size: var(--fs-xs);
  font-weight: 600;
  color: var(--mauth-text-faint);
}

/* 一行的「标题 + 右侧小按钮」：提示词与 meta 原文都用它，按钮贴右不跟标题挤一行 */
.edit__labelrow {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  width: 100%;
  margin-top: 6px;
}

.edit__labelrow label {
  font-size: var(--fs-sm);
  font-weight: 600;
  color: var(--mauth-text);
}

/* API 预览 details 里的「打开接口 / 复制 JSON」一行 */
.edit__api-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  width: 100%;
}

/* 入库说明：折叠在编辑弹窗最下面。它是作者的工具，不该占页面正文的位置 ——
   页面上那份「复刻提示词」才是给读者的。 */
.edit__guide {
  margin-top: 18px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-sm);
  background: var(--mauth-surface-2);
}

.edit__guide__sum {
  display: flex;
  align-items: baseline;
  gap: 10px;
  padding: 10px 12px;
  cursor: pointer;
  list-style: none;
}

.edit__guide__sum::-webkit-details-marker {
  display: none;
}

.edit__guide__title {
  font-size: var(--fs-sm);
  font-weight: 600;
  color: var(--mauth-text);
}

.edit__guide__sub {
  font-size: var(--fs-xs);
  color: var(--mauth-text-faint);
}

.edit__guide__body {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 10px;
  padding: 0 12px 12px;
}

.edit__guide__body .prompt__pre {
  max-height: 320px;
  width: 100%;
  margin: 0;
  overflow: auto;
}

/* 一句话介绍与 meta 编辑区必须显式 100% —— grid 里 `minmax(0, 1fr)` 会把
   文本域压到「刚好放得下最长那个词」的宽度，看着像被切掉一截。 */
.textarea--block {
  width: 100%;
  min-height: 98px;
  resize: vertical;
}

.textarea--code {
  width: 100%;
  font-family: var(--font-mono);
  font-size: var(--fs-xs);
  line-height: 1.6;
  tab-size: 2;
  white-space: pre;
  overflow-x: auto;
  resize: vertical;
}

/* 只读项（品类）：看得出是个值，不是能打字的地方 */
.readonly {
  display: flex;
  align-items: center;
  height: 34px;
  padding: 0 10px;
  border: 1px dashed var(--mauth-border-strong);
  border-radius: var(--mauth-radius-sm);
  background: var(--mauth-surface-3);
  color: var(--mauth-text-mid);
  font-size: var(--fs-sm);
}

.field__hint {
  margin-top: 6px;
  font-size: var(--fs-xs);
  line-height: 1.5;
  color: var(--mauth-text-faint);
}

/* ── 编辑弹窗里的「模板槽位」 ─────────────────────────────────────────── */

.esec__head--static {
  cursor: default;
}

.eslots {
  display: flex;
  margin-top: 10px;
  flex-direction: column;
  gap: 10px;
}

.eslot {
  padding: 12px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-sm);
  background: var(--mauth-surface-2);
}

.eslot.is-filled {
  border-color: var(--mauth-primary);
}

.eslot__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.eslot__label {
  color: var(--mauth-text);
  font-size: var(--fs-sm);
  font-weight: 600;
}

.eslot__req,
.eslot__opt {
  flex-shrink: 0;
  padding: 1px 6px;
  border-radius: 999px;
  font-size: var(--fs-xs);
}

.eslot__req {
  background: var(--mauth-primary);
  color: var(--mauth-on-primary, #fff);
}

.eslot__opt {
  background: var(--mauth-surface-3);
  color: var(--mauth-text-mid);
}

.eslot__block {
  color: var(--mauth-primary);
  font-size: var(--fs-xs);
}

.eslot__hint {
  margin-top: 6px;
  color: var(--mauth-text-mid);
  font-size: var(--fs-xs);
  line-height: 1.5;
}

.eslot__body {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: 10px;
}

.eslot__markdown {
  width: 100%;
  min-height: 120px;
  font-family: var(--mauth-font-mono, monospace);
}

.eslot__format,
.eslot__tip {
  color: var(--mauth-text-faint);
  font-size: var(--fs-xs);
}

.eslot__filehead {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.eslot__input {
  display: none;
}

.eslot__files {
  display: flex;
  width: 100%;
  flex-direction: column;
  gap: 4px;
}

.eslot__file {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: var(--fs-xs);
}

.eslot__name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  color: var(--mauth-primary);
  text-decoration: none;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.eslot__size {
  flex-shrink: 0;
  color: var(--mauth-text-faint);
}

/* ── 弹窗里的「附件」分区 ─────────────────────────────────────────────── */

.esec__head {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 9px 12px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-sm);
  background: var(--mauth-surface-2);
  color: var(--mauth-text);
  font-size: var(--fs-sm);
  text-align: left;
  cursor: pointer;
}

.esec__head:hover {
  border-color: var(--mauth-border-strong);
}

.esec__title {
  flex-shrink: 0;
  font-weight: 600;
}

.esec__sub {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  color: var(--mauth-text-mid);
  font-size: var(--fs-xs);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.esec__chev {
  display: inline-flex;
  flex-shrink: 0;
  color: var(--mauth-text-mid);
  transition: transform 0.15s ease;
}

.esec__chev.is-open {
  transform: rotate(180deg);
}

.esec {
  margin-top: 10px;
  padding: 12px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-sm);
  background: var(--mauth-surface-2);
}

.attach__list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.attach__group {
  display: flex;
  gap: 10px;
  align-items: flex-start;
}

.attach__gname {
  flex-shrink: 0;
  width: 30px;
  padding-top: 1px;
  color: var(--mauth-text-faint);
  font-size: var(--fs-xs);
}

.attach__rows {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: 3px;
}

.attach__row {
  display: flex;
  gap: 8px;
  align-items: baseline;
  font-size: var(--fs-sm);
}

.attach__role {
  flex-shrink: 0;
  color: var(--mauth-text-mid);
}

/* 同一角色挂多张时的序号签：label 会重复，靠这一枚分清哪一行是哪张 */
.attach__seq {
  flex-shrink: 0;
  margin-left: 5px;
  padding: 1px 6px;
  border-radius: 999px;
  border: 1px solid var(--mauth-border);
  background: var(--mauth-surface-2);
  color: var(--mauth-text-faint);
  font-size: var(--fs-xs);
  font-weight: 500;
}

.attach__name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.attach__size {
  flex-shrink: 0;
  color: var(--mauth-text-faint);
  font-size: var(--fs-xs);
}

.attach__act {
  flex-shrink: 0;
  display: inline-flex;
  gap: 4px;
  align-items: baseline;
}

.attach__empty {
  color: var(--mauth-text-faint);
  font-size: var(--fs-sm);
}

/* 挂文件的入口：分隔线与上面已挂的清单分开，避免误读成「再挂一个到上一行」 */
.attach__put {
  display: grid;
  gap: 10px;
  margin-top: 12px;
  padding-top: 12px;
  border-top: 1px dashed var(--mauth-border-strong);
  justify-items: start;
}

.attach__put .field,
.attach__put .up__prog {
  width: 100%;
  max-width: 420px;
}

/* 换封面：描边按钮，与上面「选择文件」的实心主按钮区分开 —— 它做的是
   「删光旧图再传新图」，不是普通追加，不能混在同一个视觉权重里 */
.btn--replace-cover {
  border-color: color-mix(in srgb, var(--mauth-primary) 42%, transparent);
  background: color-mix(in srgb, var(--mauth-primary) 8%, var(--mauth-surface));
  color: var(--mauth-primary);
  font-weight: 600;
}

.btn--replace-cover:hover:not(:disabled) {
  background: color-mix(in srgb, var(--mauth-primary) 15%, var(--mauth-surface));
}

.btn--replace-cover:disabled {
  opacity: 0.55;
  cursor: default;
}

/* ── 上传 ─────────────────────────────────────────────────────────────── */

.up__hint {
  max-width: 420px;
  font-size: var(--fs-xs);
  line-height: 1.55;
  color: var(--mauth-text-mid);
}

.up__prog {
  display: flex;
  align-items: center;
  gap: 10px;
}

.up__bar {
  flex: 1;
  height: 4px;
  border-radius: 999px;
  background: var(--mauth-surface-3);
  overflow: hidden;
}

.up__fill {
  height: 100%;
  background: var(--mauth-primary);
  transition: width 0.2s ease;
}

.up__pct {
  flex-shrink: 0;
  color: var(--mauth-text-mid);
}

/* 原生 file 控件打不进主题（各浏览器外观不可控），收成一个不可见的引子，
   点按钮时用 `.click()` 唤起系统选择器 */
.up__input {
  position: fixed;
  left: -9999px;
  width: 1px;
  height: 1px;
  opacity: 0;
}

.visrow {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.vispill {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 7px 12px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-sm);
  background: var(--mauth-surface);
  font-size: var(--fs-sm);
  cursor: pointer;
  transition: border-color 0.15s, background-color 0.15s;
}

.vispill.is-on {
  border-color: color-mix(in srgb, var(--mauth-primary) 52%, var(--mauth-border));
  background: color-mix(in srgb, var(--mauth-primary) 6%, var(--mauth-surface));
}

.vispill input {
  margin: 0;
  accent-color: var(--mauth-primary);
}

/* ── ② 规格条 ────────────────────────────────────────────────────────── */

.specstrip {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
}

.spec {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  /* 数值一行或两行，标签都贴底对齐：四张等宽卡的标签必须在同一水平线上。
     用 grid 默认 stretch 拉齐卡片高度，label 的 margin-top:auto 沉底。 */
  min-height: 74px;
  padding: 13px 15px;
  transition: border-color 0.15s;
}

.spec:hover {
  border-color: color-mix(in srgb, var(--mauth-primary) 40%, var(--mauth-border));
}

.spec__value {
  font-family: var(--font-mono);
  font-size: var(--fs-lg);
  font-weight: 700;
  line-height: 1.25;
  color: var(--mauth-text);
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}

.spec__value.is-dense {
  font-size: var(--fs-base);
  line-height: 1.35;
}

.spec__value.is-text {
  font-family: inherit;
}

.spec__label {
  margin-top: auto;
  font-size: var(--fs-xs);
  font-weight: 500;
  letter-spacing: 0.02em;
  color: var(--mauth-text-faint);
}

/* ── ③ 结构 ───────────────────────────────────────────────────────────── */

.structure {
  padding: 0;
  overflow: hidden;
}

.structure__head {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  padding: 12px var(--card-pad);
  border-bottom: 1px solid var(--mauth-border);
  background: color-mix(in srgb, var(--mauth-primary) 3%, var(--mauth-surface));
}

/* 窄屏折行时靠右对齐，不跟胶囊挤在同一行左侧 */
.structure__hint {
  margin-left: auto;
}

.pills {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.audience {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 9px;
  border-radius: 999px;
  border: 1px solid var(--mauth-border);
  background: var(--mauth-surface);
  font-size: var(--fs-xs);
  font-weight: 600;
  color: var(--mauth-text-mid);
}

.audience__dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--mauth-primary);
}

.audience--ai .audience__dot {
  background: var(--mauth-accent);
}

.structure__split {
  display: grid;
  grid-template-columns: 1.02fr 1px 0.98fr;
}

.structure__split.is-single {
  grid-template-columns: minmax(0, 1fr);
}

.structure__divider {
  width: 1px;
  background: var(--mauth-border);
}

.structure__col {
  display: flex;
  flex-direction: column;
  gap: 20px;
  min-width: 0;
  padding: var(--card-pad);
}

.sub {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}

.sub__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.sub__title {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: var(--fs-base);
  font-weight: 700;
  color: var(--mauth-text);
}

.count {
  padding: 1px 7px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--mauth-primary) 10%, transparent);
  color: var(--mauth-primary);
  font-family: var(--font-mono);
  font-size: var(--fs-xs);
  font-weight: 600;
}

/* 验收缩略图：舞台锁画布比例，框按 assert 的百分比绝对定位 */
.stagewrap {
  padding: 12px;
  border-radius: var(--mauth-radius-sm);
  border: 1px solid var(--mauth-border);
  background: color-mix(in srgb, var(--mauth-primary) 3%, var(--mauth-surface-2));
}

.stage {
  position: relative;
  width: 100%;
  border-radius: 8px;
  border: 1.5px dashed color-mix(in srgb, var(--mauth-primary) 45%, var(--mauth-border-strong));
  background: var(--mauth-surface);
  overflow: hidden;
}

.stage__box {
  position: absolute;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0 4px;
  border-radius: 4px;
  border: 1.5px solid var(--mauth-primary);
  background: color-mix(in srgb, var(--mauth-primary) 8%, transparent);
  transition: background-color 0.16s, border-color 0.16s, box-shadow 0.16s;
  cursor: pointer;
}

/* 悬停与联动同一套视觉：指针下那块、以及三处同名的都亮成这样 */
.stage__box:hover,
.stage__box.is-highlighted {
  background: color-mix(in srgb, var(--mauth-primary) 22%, transparent);
  border-color: var(--mauth-primary);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--mauth-primary) 22%, transparent);
  z-index: 3;
}

/* 贴底的横条用 accent：与顶栏的 primary 上下呼应 */
.stage__box.is-edge {
  background: color-mix(in srgb, var(--mauth-accent) 10%, transparent);
  border-color: color-mix(in srgb, var(--mauth-accent) 65%, var(--mauth-primary));
}

.stage__box.is-edge:hover,
.stage__box.is-edge.is-highlighted {
  background: color-mix(in srgb, var(--mauth-accent) 24%, transparent);
  border-color: var(--mauth-accent);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--mauth-accent) 22%, transparent);
}

/* 标签居中：贴左上角时，顶栏那种 8% 高的细条的字会压住自己的边框。
   窄框里让字截断，不横向溢出盖到隔壁那块上。 */
.stage__label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--fs-xs);
  line-height: 1.2;
  font-weight: 600;
  color: var(--mauth-text);
  pointer-events: none;
}

/* 够大的框把尺寸读数挂在标签右边：设计稿那种「每块都带一个百分比」的读法，
   只在悬停时给一份是拿不到的。细条（roomy 为 false）不印，印了就把标签挤没。 */
.stage__num {
  flex-shrink: 0;
  margin-left: 6px;
  font-size: calc(var(--fs-xs) - 1px);
  line-height: 1.2;
  color: var(--mauth-text-mid);
  pointer-events: none;
}

/* 括号里那份存进库的占比：比像素读数低一档，扫一眼先拿到「多大」 */
.stage__pct {
  color: var(--mauth-text-faint);
}

/* 每块自己当容器：能不能并排放两段字，只能由这一块的**实际像素宽**决定。
   用百分比阈值判不行 —— `19%` 在 1400 下是 98px（放得下），在 390 下是 57px
   （标签被挤成 0px，只剩一个百分比，等于不知道该块是什么）。 */
.stage__box {
  container-type: inline-size;
}

/* 窄框（`右栏` 这种）横排塞不下「名字 + 像素 + 占比」三段：改成竖排，
   名字一行、像素一行、括号里的占比再一行。**不丢任何一段** —— 设计稿上每块都是
   「338 × 20（100% × 13%）」，丢一半就等于这块没标。 */
@container (max-width: 180px) {
  .stage__box {
    flex-direction: column;
    gap: 1px;
  }

  .stage__num {
    display: flex;
    flex-direction: column;
    align-items: center;
    margin-left: 0;
  }
}

/* 再窄就连一段都放不下（390 档上 `右栏` 只有 67px），整段不印，只留名字 */
@container (max-width: 96px) {
  .stage__num {
    display: none;
  }
}

.stage__box:hover .stage__num,
.stage__box.is-highlighted .stage__num {
  color: var(--mauth-text);
}

/* 标题右边那组读数：悬停时多一份坐标，两个都换行会顶掉标题，所以排成一行右对齐 */
.sub__nums {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.tablewrap {
  width: 100%;
  overflow-x: auto;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-sm);
}

.dtable {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--fs-sm);
  text-align: left;
}

.dtable th {
  padding: 8px 10px;
  border-bottom: 1px solid var(--mauth-border);
  background: color-mix(in srgb, var(--mauth-text) 3%, var(--mauth-surface-2));
  font-size: var(--fs-xs);
  font-weight: 600;
  color: var(--mauth-text-faint);
  white-space: nowrap;
}

.dtable td {
  padding: 7px 10px;
  border-bottom: 1px solid var(--mauth-border);
  vertical-align: middle;
}

.dtable tbody tr:last-child td {
  border-bottom: 0;
}

.dtable tbody tr:hover,
.dtable tbody tr.is-highlighted {
  background: color-mix(in srgb, var(--mauth-primary) 8%, transparent);
}

/* 数值列一律不折行：`等高` 被挤成两行、`贴右端` 断在中间，读起来像两个词 */
.dtable td.mono-num {
  white-space: nowrap;
}

.dtable__key {
  color: var(--mauth-text);
  font-weight: 600;
  white-space: nowrap;
}

.dtable__pair {
  color: var(--mauth-text);
}

.dtable__arrow {
  color: var(--mauth-text-faint);
}

.dtable__note {
  color: var(--mauth-text-mid);
  font-size: var(--fs-xs);
  line-height: 1.5;
}

.relbadge {
  display: inline-block;
  padding: 1px 6px;
  border-radius: 4px;
  background: color-mix(in srgb, var(--mauth-primary) 10%, transparent);
  color: var(--mauth-primary);
  font-size: var(--fs-xs);
  font-weight: 600;
  white-space: nowrap;
}

/* 轨道树：竖线 + 肘形，把「祖先链 + 兄弟下标」画出来 */
.tree {
  padding: 6px 8px;
  border-radius: var(--mauth-radius-sm);
  border: 1px solid var(--mauth-border);
  background: var(--mauth-surface-2);
}

.track {
  position: relative;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0 8px;
  min-height: 28px;
  padding: 2px 6px;
  border-radius: 5px;
  font-size: var(--fs-sm);
  transition: background-color 0.14s;
}

.track:hover,
.track.is-highlighted {
  background: color-mix(in srgb, var(--mauth-primary) 9%, transparent);
}

/* 名字 + 路径：不吃剩余空间（剩余空间归右边那行样式），塞不下时自己缩、名字截断 */
.track__left {
  display: flex;
  align-items: center;
  min-width: 0;
  flex: 0 1 auto;
}

.rails {
  display: inline-flex;
  align-items: stretch;
  align-self: stretch;
  flex-shrink: 0;
}

.rail {
  position: relative;
  width: 16px;
  flex-shrink: 0;
}

/* 还活着的那一级：整段实线 */
.rail.has-line::before {
  content: '';
  position: absolute;
  left: 6px;
  top: -4px;
  bottom: -4px;
  width: 1px;
  background: var(--mauth-border-strong, var(--mauth-border));
}

/* 当前节点：上半截实线 = 从上面接过来 */
.rail.is-branch::before {
  content: '';
  position: absolute;
  left: 6px;
  top: -4px;
  bottom: 50%;
  width: 1px;
  background: var(--mauth-border-strong, var(--mauth-border));
}

/* 后面还有兄弟才往下延伸；末枝到此为止 */
.rail.is-branch.cont::after {
  content: '';
  position: absolute;
  left: 6px;
  top: 50%;
  bottom: -4px;
  width: 1px;
  background: var(--mauth-border-strong, var(--mauth-border));
}

.rail__elbow {
  position: absolute;
  left: 6px;
  top: 50%;
  width: 8px;
  height: 1px;
  background: var(--mauth-border-strong, var(--mauth-border));
}

.track__name {
  /* 位置不够时先让名字让步（`flex-shrink:2`）：名字是给人读的，右边那串路径
     是给复刻的人抄的，截掉后者就没法用了。`min-width:3em` 保住认得出是哪一轨 */
  flex-shrink: 2;
  min-width: 3em;
  margin-right: 7px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 600;
  color: var(--mauth-text);
}

/* 机器路径：`mid/right`。比人写的名字淡，但当「抄哪一轨」的坐标用。
   不设 `max-width` 百分比 —— 那是按父元素宽度算的，父级一旦不再撑满整行，
   40% 就比 `mid/right` 本身还窄，每一行都被截成 `mid/rig…`（已踩）。 */
.track__path {
  flex: 0 1 auto;
  min-width: 0;
  margin-right: 7px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: var(--font-mono);
  font-size: var(--fs-xs);
  color: var(--mauth-text-faint);
}

/* 尺寸读数：长乘宽的像素 + 括号里的占比。**紧跟名字**（读数归读数，贴着谁在量）；
   行尾那一栏留给布局样式，两栏一左一右，一眼能分出「多大」和「怎么排」 */
.track__size {
  flex: 0 0 auto;
  white-space: nowrap;
  font-size: var(--fs-xs);
  color: var(--mauth-text-mid);
}

/* 布局样式 / 叶子轨说明：**靠行尾**，与行首的尺寸读数分列两端。
   `flex: 0 0 auto` 是不许它抢左边的宽度 —— 一旦允许收缩，浏览器会去压名字和
   路径（`mid/right` 变成 `mid/rig…`），而那串路径正是要抄的坐标。所以让它
   整块折到下一行（行仍是贴右），左半段保持完整。 */
.track__style {
  flex: 0 0 auto;
  max-width: 100%;
  margin-left: auto;
  text-align: right;
  font-size: var(--fs-xs);
  line-height: 1.45;
  color: var(--mauth-text-faint);
}

/* 断点：callout 卡，px 用主色胶囊顶在行首 */
.cuts {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.bplist {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.bp {
  display: flex;
  align-items: baseline;
  gap: 8px;
  flex-wrap: wrap;
  padding: 8px 11px;
  border-radius: var(--mauth-radius-sm);
  border: 1px solid var(--mauth-border);
  background: var(--mauth-surface-2);
  font-size: var(--fs-xs);
  line-height: 1.5;
}

.bp__px {
  padding: 1px 6px;
  border-radius: 4px;
  background: color-mix(in srgb, var(--mauth-primary) 10%, transparent);
  color: var(--mauth-primary);
  font-weight: 700;
}

.bp__target {
  font-size: var(--fs-sm);
  font-weight: 600;
  color: var(--mauth-text);
}

.bp__desc {
  color: var(--mauth-text-mid);
}

.bp__note {
  color: var(--mauth-text-faint);
}

/* ── ③b 复现提示词 ─────────────────────────────────────────────────────
 *
 * 与「文件 / meta 原文」同一种折叠条（复用 `.fold`），差别只有两处：
 *   · 「复制提示词」在**标题行**，不展开也能拿全文 —— 这段东西存在的意义就是被抄走；
 *   · `<pre>` 不设 `max-height`。试过限高滚动：覆盖式滚动条下文本会在一处硬断，
 *     看着像渲染失败，给渐隐又像脏污。收起/展开本来就是现成的节奏控制。
 */
.prompt__acts {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  gap: 10px;
}

/* 两个方向的分段开关。
   放在 `summary` 里必须整块 `@click.stop.prevent` 掉，否则点它只会把折叠条开合一次。 */
.prompt__pre {
  margin: 0;
  padding: 12px 14px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-sm);
  background: var(--mauth-surface-2);
  font-family: var(--font-mono);
  font-size: var(--fs-xs);
  line-height: 1.75;
  color: var(--mauth-text-mid);
  /* 自动折行：轨道树那一节缩进较深，不折会在窄屏出横向滚动条 */
  white-space: pre-wrap;
  word-break: break-word;
}

/* ── ③c Markdown 文档板块 ────────────────────────────────────────────── */

.docsec {
  padding: 16px 18px;
}

.docsec__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 12px;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--mauth-border);
}

.docsec__title {
  font-size: var(--fs-lg);
  font-weight: 600;
  color: var(--mauth-text);
}

.docsec__acts {
  display: inline-flex;
  gap: 6px;
}

.docsec__split {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

.docsec__pane {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}

.docsec__label {
  font-size: var(--fs-sm);
  color: var(--mauth-text-mid);
}

.docsec__area {
  width: 100%;
  min-height: 320px;
  resize: vertical;
  font-family: var(--font-mono);
  font-size: var(--fs-xs);
  line-height: 1.7;
}

.docsec__prev,
.docsec__body {
  min-height: 320px;
  padding: 10px 14px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-sm);
  background: var(--mauth-surface-2);
  overflow: auto;
}

.docsec__body {
  min-height: 0;
  padding: 4px 2px;
  border: 0;
  background: transparent;
}

.docsec__placeholder {
  display: grid;
  place-items: center;
  min-height: 320px;
  border: 1px dashed var(--mauth-border);
  border-radius: var(--mauth-radius-sm);
  color: var(--mauth-text-faint);
  font-size: var(--fs-sm);
}

.docsec__empty {
  margin: 0;
  color: var(--mauth-text-faint);
  font-size: var(--fs-sm);
}

.docsec__err {
  margin: 10px 0 0;
  color: var(--mauth-warn);
  font-size: var(--fs-sm);
}

.docsec__foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-top: 12px;
}

.docsec__hint {
  color: var(--mauth-text-faint);
  font-size: var(--fs-xs);
}

.docsec__btns {
  display: inline-flex;
  gap: 8px;
}

/* ── Markdown 槽位（独立字段，按模板顺序只读展示） ───────────────────── */
/* ── 显示 UI 声明驱动的槽位渲染 ───────────────────────────────────────── */
.mdslots {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.mdslots__head {
  display: flex;
  align-items: baseline;
  gap: 10px;
  flex-wrap: wrap;
}

.mdslots__title {
  font-size: 14px;
  font-weight: 600;
}

.mdslots__item {
  padding: 12px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-sm, 9px);
  background: var(--mauth-surface-2);
}

.mdslots__label {
  margin-bottom: 8px;
  color: var(--mauth-primary);
  font-size: var(--fs-xs);
  font-weight: 600;
}

.mdslots__body {
  font-size: 13px;
}

/* Markdown 排版：v-html 子节点不带 scoped 属性，必须 :deep */
.md-body :deep(h1),
.md-body :deep(h2),
.md-body :deep(h3),
.md-body :deep(h4),
.md-body :deep(h5),
.md-body :deep(h6) {
  margin: 0.9em 0 0.5em;
  line-height: 1.35;
  color: var(--mauth-text);
}
.md-body :deep(h1) { font-size: 1.5em; }
.md-body :deep(h2) { font-size: 1.3em; }
.md-body :deep(h3) { font-size: 1.15em; }
.md-body :deep(h4),
.md-body :deep(h5),
.md-body :deep(h6) { font-size: 1.05em; }
.md-body :deep(p) { margin: 0.6em 0; line-height: 1.7; }
.md-body :deep(ul),
.md-body :deep(ol) { margin: 0.6em 0; padding-left: 1.6em; line-height: 1.7; }
.md-body :deep(li) { margin: 0.2em 0; }
.md-body :deep(strong) { font-weight: 700; }
.md-body :deep(em) { font-style: italic; }
.md-body :deep(a) { color: var(--mauth-primary); text-decoration: underline; word-break: break-all; }
.md-body :deep(code) {
  font-family: var(--font-mono);
  font-size: 0.92em;
  padding: 1px 5px;
  border-radius: 4px;
  background: color-mix(in srgb, var(--mauth-primary) 12%, transparent);
  color: var(--mauth-primary);
}
.md-body :deep(pre) {
  margin: 0.7em 0;
  padding: 10px 12px;
  border-radius: 8px;
  background: var(--mauth-surface-1, var(--mauth-surface-2));
  overflow-x: auto;
}
.md-body :deep(pre code) { padding: 0; background: transparent; color: var(--mauth-text-mid); font-size: var(--fs-sm); line-height: 1.6; }
.md-body :deep(blockquote) {
  margin: 0.7em 0;
  padding: 4px 12px;
  border-left: 3px solid var(--mauth-primary);
  color: var(--mauth-text-mid);
  background: color-mix(in srgb, var(--mauth-primary) 6%, transparent);
}
.md-body :deep(hr) { border: 0; border-top: 1px solid var(--mauth-border); margin: 1em 0; }
.md-body :deep(table) { border-collapse: collapse; margin: 0.7em 0; width: 100%; font-size: var(--fs-sm); }
.md-body :deep(th),
.md-body :deep(td) { border: 1px solid var(--mauth-border); padding: 5px 9px; text-align: left; }
.md-body :deep(th) { background: color-mix(in srgb, var(--mauth-primary) 10%, transparent); font-weight: 600; }
.md-body :deep(img) { max-width: 100%; height: auto; border-radius: 6px; }

/* ── 编辑弹窗 · 代码封面 ─────────────────────────────────────────────── */

.codecover {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-bottom: 14px;
  padding: 12px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-sm);
  background: var(--mauth-surface-2);
}

.codecover__head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 8px;
  font-size: var(--fs-sm);
}

.codecover__hint {
  color: var(--mauth-text-faint);
  font-size: var(--fs-xs);
}

.codecover__split {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}

.codecover__pane {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}

.codecover__label {
  font-size: var(--fs-sm);
  color: var(--mauth-text-mid);
}

.codecover__area {
  width: 100%;
  min-height: 180px;
  resize: vertical;
  font-family: var(--font-mono);
  font-size: var(--fs-xs);
  line-height: 1.6;
}

.codecover__preview,
.codecover__placeholder {
  width: 100%;
  min-height: 180px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-sm);
  background: var(--mauth-surface-1, var(--mauth-surface-2));
}

.codecover__placeholder {
  display: grid;
  place-items: center;
  border-style: dashed;
  color: var(--mauth-text-faint);
  font-size: var(--fs-sm);
}

.codecover__prompt {
  border-top: 1px solid var(--mauth-border);
  padding-top: 8px;
}

.codecover__prompt > summary {
  cursor: pointer;
  font-size: var(--fs-sm);
  color: var(--mauth-primary);
  user-select: none;
}

.codecover__prompt-body {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 8px;
}

.codecover__prompt-head {
  display: flex;
  justify-content: flex-end;
}

.codecover__prompt-text {
  margin: 0;
  max-height: 200px;
  overflow: auto;
  white-space: pre-wrap;
  word-break: break-word;
  font-family: var(--font-mono);
  font-size: var(--fs-xs);
  line-height: 1.5;
  color: var(--mauth-text-mid);
}

.codecover__brief {
  width: 100%;
  resize: vertical;
  font-size: var(--fs-sm);
}

.codecover__foot {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

/* ── ④ 用法横条 ──────────────────────────────────────────────────────── */

.usage {
  display: grid;
  grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr);
  gap: 16px;
  align-items: stretch;
  padding: var(--card-pad);
}

.usage__left {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 6px;
  padding: 12px 14px;
  border-radius: 0 var(--mauth-radius-sm) var(--mauth-radius-sm) 0;
  border-left: 2px solid var(--mauth-primary);
  background: color-mix(in srgb, var(--mauth-primary) 5%, transparent);
}

.usage__badge {
  align-self: flex-start;
  padding: 2px 8px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--mauth-primary) 12%, transparent);
  color: var(--mauth-primary);
  font-size: var(--fs-xs);
  font-weight: 700;
}

.usage__body {
  margin: 0;
  font-size: var(--fs-base);
  font-weight: 500;
  line-height: 1.55;
}

.usage__right {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 10px;
  padding: 4px 2px;
  min-width: 0;
}

.usage__note {
  margin: 0;
  font-family: var(--font-mono);
  font-size: var(--fs-xs);
  line-height: 1.6;
  color: var(--mauth-text-mid);
}

.techrow {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.techrow__label {
  margin-right: 2px;
  font-size: var(--fs-xs);
  font-weight: 600;
  color: var(--mauth-text-faint);
}

.techchip {
  padding: 2px 8px;
  border-radius: var(--mauth-radius-sm);
  border: 1px solid var(--mauth-border);
  background: var(--mauth-surface-2);
  color: var(--mauth-text);
  font-family: var(--font-mono);
  font-size: var(--fs-xs);
  font-weight: 500;
}

.usage__left--facts {
  grid-column: 1 / -1;
}

.facts {
  display: grid;
  grid-template-columns: minmax(56px, 110px) minmax(0, 1fr);
  gap: 7px 12px;
  margin: 0;
  font-size: var(--fs-base);
}

.facts dt {
  color: var(--mauth-text-faint);
}

.facts dd {
  margin: 0;
  color: var(--mauth-text);
  overflow-wrap: anywhere;
}

/* ── ⑤ 附件（默认折叠） ──────────────────────────────────────────────── */

.fold {
  padding: 0;
  overflow: hidden;
}

/* 额外积木（模板从积木库加进来的） */
.extrablock { padding: 0; }
.extrablock__body { padding: 12px 14px 14px; }
.extrablock__frame {
  width: 100%;
  min-height: 280px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-sm, 10px);
  background: var(--mauth-surface-1);
}
.extrablock__error {
  margin: 8px 0 0;
  color: var(--mauth-danger, #dc2626);
  font-size: 12px;
}

.fold__sum {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 44px;
  padding: 0 var(--card-pad);
  list-style: none;
  cursor: pointer;
  user-select: none;
  font-size: var(--fs-sm);
  font-weight: 600;
  color: var(--mauth-text);
  transition: background-color 0.15s;
}

.fold__sum::-webkit-details-marker {
  display: none;
}

.fold__sum:hover {
  background: color-mix(in srgb, var(--mauth-primary) 4%, var(--mauth-surface));
}

.fold[open] .fold__sum {
  border-bottom: 1px solid var(--mauth-border);
  background: color-mix(in srgb, var(--mauth-primary) 3%, var(--mauth-surface));
}

.fold__sub {
  font-size: var(--fs-xs);
  font-weight: 400;
  color: var(--mauth-text-faint);
}

.fold__chev {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: var(--fs-xs);
  font-weight: 500;
  color: var(--mauth-text-faint);
}

.fold__chev svg {
  transition: transform 0.2s;
}

.fold[open] .fold__chev svg {
  transform: rotate(180deg);
}

.fold[open] .fold__word {
  display: none;
}

.fold__body {
  padding: 14px var(--card-pad);
}

/* 附件是 6 列一张表：组 / 角色 / 文件名 / MIME / 大小 / 操作 */
.filehead,
.filerow {
  display: grid;
  grid-template-columns: 0.8fr 0.8fr 1.6fr 1.1fr 0.9fr 1.1fr;
  gap: 10px;
  align-items: center;
}

.filehead {
  padding: 6px 10px;
  border-bottom: 1px solid var(--mauth-border);
  font-size: var(--fs-xs);
  font-weight: 600;
  color: var(--mauth-text-faint);
}

.filerow {
  padding: 10px;
  border-bottom: 1px solid var(--mauth-border);
  font-size: var(--fs-sm);
}

.filerow:last-child {
  border-bottom: 0;
}

.filerow__group,
.filerow__role {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--fs-xs);
  color: var(--mauth-text-mid);
}

.filerow__name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--fs-sm);
  font-weight: 600;
  color: var(--mauth-text);
}

.filerow__mime,
.filerow__size {
  color: var(--mauth-text-faint);
}

.filerow__act {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.lnk {
  padding: 2px 4px;
  border: 0;
  background: transparent;
  color: var(--mauth-primary);
  font: inherit;
  font-size: var(--fs-xs);
  font-weight: 600;
  cursor: pointer;
  text-decoration: none;
}

.lnk:hover {
  text-decoration: underline;
}

.lnk--danger {
  color: var(--mauth-danger);
}

.lnk:disabled {
  opacity: 0.5;
  cursor: default;
  text-decoration: none;
}

.lnk__sep {
  color: var(--mauth-text-faint);
  font-size: var(--fs-xs);
}

/* 文件区顶部那一条：只放「上传文件」，右对齐，不与下面的表头抢视线 */
.files__bar {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-bottom: 8px;
}

.files__empty {
  padding: 20px 0;
  text-align: center;
  color: var(--mauth-text-mid);
  font-size: var(--fs-sm);
}

.jsontool {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 10px;
}

.jsontool__hint {
  min-width: 0;
  font-size: var(--fs-xs);
  color: var(--mauth-text-mid);
}

.jsontool__btn {
  flex-shrink: 0;
  padding: 3px 9px;
  border: 1px solid var(--mauth-border);
  border-radius: 999px;
  background: var(--mauth-surface);
  color: var(--mauth-text);
  font-size: var(--fs-xs);
  font-weight: 600;
  cursor: pointer;
  transition: border-color 0.15s, color 0.15s, background-color 0.15s;
}

.jsontool__btn:hover {
  border-color: var(--mauth-primary);
  color: var(--mauth-primary);
}

.jsontool__btn.is-done {
  background: color-mix(in srgb, var(--mauth-accent) 14%, var(--mauth-surface));
  border-color: var(--mauth-accent);
  color: var(--mauth-accent);
}

.json {
  margin: 0;
  padding: 14px;
  max-height: 480px;
  border-radius: var(--mauth-radius-sm);
  border: 1px solid var(--mauth-border);
  background: var(--mauth-surface-2);
  font-family: var(--font-mono);
  font-size: var(--fs-xs);
  line-height: 1.6;
  color: var(--mauth-text);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  overflow: auto;
}

.j-key {
  color: var(--mauth-primary);
  font-weight: 500;
}

.j-str {
  color: var(--mauth-accent);
}

.j-num {
  color: var(--mauth-warn);
}

.detail__fail {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
}

.detail__fail-actions {
  display: flex;
  gap: 8px;
}

/* ── 窄屏 ─────────────────────────────────────────────────────────────── */

@media (max-width: 820px) {
  .detail {
    --card-pad: 14px;
    gap: 12px;
  }

  /* 文档编辑双栏在窄屏塞不下：改上下堆叠，预览区不用撑那么高 */
  .docsec__split {
    grid-template-columns: 1fr;
  }
  .docsec__area,
  .docsec__prev,
  .docsec__placeholder {
    min-height: 220px;
  }
  .docsec__foot {
    flex-direction: column;
    align-items: stretch;
  }

  /* 代码封面双栏同样改上下堆叠 */
  .codecover__split {
    grid-template-columns: 1fr;
  }
  .codecover__area,
  .codecover__preview,
  .codecover__placeholder {
    min-height: 140px;
  }

  /* 弹窗在窄屏贴边：12px 的边距把 390 宽让出 366，表单改成单列 */
  .msk {
    align-items: center;
    padding: 12px;
  }

  /* 标题右边只剩一个位置：宽屏放「坐标 + aspect-ratio」两段，窄屏挤不下就先舍
     aspect-ratio（画布比例在缩略图自己的形状上看得见），保坐标读数。 */
  .sub__ratio {
    display: none;
  }

  .mdl {
    max-width: 100%;
    max-height: calc(100dvh - 24px);
  }

  .mdl__head,
  .mdl__body {
    padding: 12px;
  }

  .mdl__title {
    font-size: var(--fs-lg);
  }

  /* 窄屏没有横向余量摆两列：所有格子通栏，别让「标签 / 集合」各占半行 */
  .mdl__foot {
    padding: 10px 12px;
  }

  /* 触摸屏上按钮要够大，收在一行的两个按钮平分宽度 */
  .mdl__foot .btn,
  .attach__put .btn {
    flex: 1;
  }

  .attach__put .btn {
    justify-self: stretch;
  }

  .cover__top {
    gap: 10px;
  }

  /* 窄屏按钮排成 2×2。`auto-fit` 在 390 会排出 3 列，四个按钮的第二行只剩一个
     孤零零的三分之一宽按钮；两列是「四个按钮刚好两行」的那一档。 */
  .cover__actions {
    width: 100%;
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }

  .cover__actions .btn {
    width: 100%;
    padding: 8px 6px;
  }

  .cover__meta {
    flex-direction: column;
    align-items: stretch;
  }

  .pid {
    align-self: center;
    justify-content: center;
  }

  /* 3D 封面流窄屏收一档舞台：卡片宽高由 30vw 那条连续公式自己算，
     这里只收舞台，不再写第二套卡片尺寸（两套公式会在断点处跳变）。 */
  .preview__stage {
    padding: 6px;
    height: clamp(190px, 30vw, 260px);
  }

  .preview__nav {
    width: 28px;
    height: 28px;
  }

  .lbox {
    padding: 12px;
  }

  .lbox__nav {
    width: 34px;
    height: 34px;
  }

  .lbox__nav--prev {
    left: 6px;
  }

  .lbox__nav--next {
    right: 6px;
  }

  /* 面包屑在 390 上放不下两级长名字：末级给一个最小的可辨识宽度 */
  .detail__coll {
    max-width: 120px;
  }

  .prompt .fold__sum {
    flex-wrap: wrap;
    row-gap: 8px;
    padding-block: 10px;
  }

  /* 窄屏按钮独占第二行：标题 + 副标题已经占满 300 多像素 */
  .prompt__acts {
    width: 100%;
    justify-content: space-between;
  }

  .prompt__pre {
    padding: 10px 12px;
  }

  /* 树行在窄屏只剩「名字 + 尺寸」，路径让位 —— 提示词里有完整路径 */
  .track__path {
    display: none;
  }

  .specstrip {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
  }

  .spec__value {
    font-size: var(--fs-base);
  }

  .edit__form {
    grid-template-columns: minmax(0, 1fr);
    gap: 12px;
  }

  /* 附件行在 390 只剩「角色 + 文件名 + 动作」；大小让位，点开文件区能看 */
  .attach__size,
  .attach__gname {
    display: none;
  }

  .structure__split {
    grid-template-columns: minmax(0, 1fr);
  }

  .structure__divider {
    width: 100%;
    height: 1px;
  }

  /* 窄屏的树行不用再单独处理：`.track__style` 靠行尾、塞不下就整块折到下一行，
     宽窄两档是同一套规则（这里原先那套折行规则已删）。 */

  /* 相对关系四列在 390 挤成一列一个字（`等高` 断成「等/高」）。
     窄屏改成「类型 + 关系 / 值 / 说明」三层，说明独占一行。比例表列少，不动。 */
  .dtable--rel thead {
    display: none;
  }

  .dtable--rel,
  .dtable--rel tbody {
    display: block;
  }

  .dtable--rel tbody tr {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    gap: 3px 8px;
    padding: 8px 10px;
    border-bottom: 1px solid var(--mauth-border);
  }

  .dtable--rel tbody tr:last-child {
    border-bottom: 0;
  }

  .dtable--rel td {
    padding: 0;
    border: 0;
  }

  .dtable--rel td:nth-child(1) {
    grid-column: 1;
  }

  .dtable--rel td:nth-child(2) {
    grid-column: 2;
  }

  .dtable--rel td:nth-child(3) {
    grid-column: 3;
    justify-self: end;
  }

  .dtable--rel td:nth-child(4) {
    grid-column: 1 / -1;
  }

  .usage {
    grid-template-columns: minmax(0, 1fr);
    gap: 14px;
  }

  .filehead {
    display: none;
  }

  .filerow {
    grid-template-columns: auto minmax(0, 1fr) auto;
    grid-template-areas:
      'group role act'
      'name name act'
      'mime size act';
    gap: 2px 8px;
    padding: 10px 4px;
  }

  .filerow__group {
    grid-area: group;
  }

  .filerow__role {
    grid-area: role;
  }

  .filerow__name {
    grid-area: name;
    white-space: normal;
  }

  .filerow__mime {
    grid-area: mime;
  }

  .filerow__size {
    grid-area: size;
    justify-self: start;
  }

  .filerow__act {
    grid-area: act;
    flex-direction: column;
    align-items: flex-end;
    gap: 2px;
  }

  .lnk__sep {
    display: none;
  }
}
</style>

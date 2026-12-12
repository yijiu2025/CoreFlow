<script setup lang="ts">
/**
 * 条目详情 · 编辑弹窗（附件 / 封面代码 / 展示图）
 *
 * 从 standard/item/index.vue 拆出：编辑态交互与 Teleport 弹窗。
 * 全部数据经 ctx 注入，行为与拆分前逐字一致。
 *
 * @author yijiu2025
 * @since 2026-12-12
 */
import { computed, onBeforeUnmount, ref } from 'vue';
import BlockIcon from '@/components/BlockIcon.vue';
import type { ItemEditSlot, ItemRoleOption, ItemViewContext } from '@/theme/views/item';
import { buildCoverPrompt, COVER_BRIEF_PLACEHOLDER } from '@/utils/cover-prompt';
import { copyText, formatBytes } from '@/utils/format';
import { ROLES, ROLE_GROUPS, ROLE_META, roleLabel, roleBlock, isVaultKind, KIND_META } from '@/constants/vault';
import { createLogger } from 'wb-logkit';

const log = createLogger('vault:theme-item-editdialog');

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
  openLightbox,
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
  } catch (err) {
    log.warn('clipboard 写入失败，降级到 prompt 手动复制', { err });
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
  } catch (err) {
    log.warn('复制操作失败（1）', { err });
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
    } catch (err) {
    log.warn('execCommand 复制失败（1）', { err });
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
  } catch (err) {
    log.warn('meta 编辑态解析失败，交由 saveEdit 提示', { err });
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
  } catch (err) {
    log.warn('复制操作失败（2）', { err });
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
    } catch (err) {
    log.warn('execCommand 复制失败（2）', { err });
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
});
</script>

<template>
      <Teleport to="body">
        <div v-if="editing" class="msk" @click.self="cancelEdit">
          <div class="mdl" role="dialog" aria-modal="true" aria-labelledby="item-edit-title">
            <div class="mdl__head">
              <h2 id="item-edit-title" class="mdl__title">编辑资料</h2>
              <button class="mdl__x" type="button" :disabled="saving" aria-label="关闭" @click="cancelEdit">
                <BlockIcon name="x" />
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
</template>

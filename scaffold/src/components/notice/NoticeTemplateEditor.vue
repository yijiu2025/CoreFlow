<script setup lang="ts">
import { useI18n } from 'vue-i18n';
const { t: t } = useI18n();

/**
 * 通知模板编辑台
 *
 * === 为什么是左右分栏 ===
 * 模板正文是"写给人的内容"，光看源码很难想象发出去长什么样。左写右看，
 * 改一个字预览立刻跟着变，管理员不用保存再回到列表里猜效果。
 *
 * === 安全 ===
 * 右侧预览用 `v-html`，但只喂 `src/utils/notice-markdown.ts` 的输出：
 * 用户内容先整体转义，再由白名单渲染器拼装，原始 HTML 进不来。
 *
 * === 变量 ===
 * 旧模板只有 `variables`（字符串数组）；打开编辑时补齐成完整的变量行，
 * 保存时同时提交 `variableDefs` 和 key 列表 `variables`，后端照常能用。
 *
 * @author yijiu2025
 * @since 2026-11-23
 */
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import {
  Bold,
  Braces,
  Code2,
  Eye,
  Heading2,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListOrdered,
  Maximize2,
  Minimize2,
  Plus,
  Quote,
  Trash2
} from 'lucide-vue-next';
import AppSwitch from '@/components/ui/AppSwitch.vue';
import CodeEditor from '@/components/ui/CodeEditor.vue';
import { checkHtmlStructure, formatHtmlSource } from '@/utils/notice-html-check';
import { useMaskDismiss } from '@/composables/useMaskDismiss';
import { useToastStore } from '@/stores/toast';
import {
  renderNoticeMarkdown,
  renderNoticePlainText,
  substituteNoticeVariables,
  type NoticeVariableDef
} from '@/utils/notice-markdown';
import { sanitizeNoticeHtml } from '@/utils/notice-html';
import {
  listNoticeTemplateVersions,
  reviewNoticeTemplate,
  rollbackNoticeTemplate,
  uploadNoticeImage
} from '@/api/notice-center';
import type {
  NoticeChannel,
  NoticeEvent,
  NoticeTemplate,
  NoticeTemplateFormat,
  NoticeTemplateInput,
  NoticeTemplateStatus,
  NoticeTemplateVersion,
  NoticeVariableCatalog
} from '@/api/notice-center';

/** 保存时必须带上格式与变量表（接口里这两个字段是可选的） */
type TemplateInputExtras = NoticeTemplateInput & {
  format: NoticeTemplateFormat;
  variableDefs: NoticeVariableDef[];
};

interface VariableRow extends NoticeVariableDef {
  /** 仅用于 v-for 稳定 key，提交时剔除 */
  uid: number;
}

/** 变量参考项：事件变量与全局自动变量共用（来源字段决定要不要手填） */
interface EventVariableRef {
  key: string;
  label: string;
  description: string;
  example: string;
  /** true = 后端按收件人资料自动补齐，管理员不用填 */
  autoFilled?: boolean;
  source?: string;
}

/** 事件目录项（只取变量参考区需要的字段） */
interface EventCatalogItem {
  code: string;
  label: string;
  trigger?: 'auto' | 'manual';
  variables?: EventVariableRef[];
}

const props = defineProps<{
  template: NoticeTemplate | null;
  channels: NoticeChannel[];
  events: NoticeEvent[];
  /** 与 events 同源的事件目录，单独一份本地类型，变量清单可缺省 */
  eventCatalog?: EventCatalogItem[];
  /** 后端可用变量表（全局自动补齐 + 事件参数），缺省时退回事件目录 */
  variableCatalog?: NoticeVariableCatalog | null;
  defaultChannel?: string;
}>();
const emit = defineEmits<{
  close: [];
  saved: [payload: TemplateInputExtras];
  /** 审批/回滚后只刷新列表，不关闭编辑台 */
  refreshed: [];
}>();

const toast = useToastStore();
const mask = useMaskDismiss(() => emit('close'));

let uidSeed = 0;

function makeRow(def: NoticeVariableDef): VariableRow {
  return {
    uid: ++uidSeed,
    key: String(def.key || ''),
    label: String(def.label || ''),
    description: String(def.description || ''),
    defaultValue: String(def.defaultValue || ''),
    required: Boolean(def.required),
    example: String(def.example || '')
  };
}

/** 历史变量的形状五花八门（数组 / 逗号串 / 双编码 JSON），统一摊成字符串数组 */
function normalizeVars(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(item => String(item)).filter(Boolean);
  if (typeof value !== 'string' || !value.trim()) return [];
  let text = value.trim();
  for (let depth = 0; depth < 3 && text.startsWith('"'); depth += 1) {
    try {
      const inner = JSON.parse(text);
      if (typeof inner !== 'string') break;
      text = inner.trim();
    } catch {
      break;
    }
  }
  if (text.startsWith('[')) {
    try {
      const arr = JSON.parse(text);
      if (Array.isArray(arr)) return arr.map(item => String(item)).filter(Boolean);
    } catch {
      /* 落到按逗号拆 */
    }
  }
  return text
    .split(/[,\s，]+/)
    .map(item => item.trim())
    .filter(Boolean);
}

/** 渠道数组归一：保留给存量数据兼容（模板本身已无渠道，仅历史展示用） */

const form = reactive({
  name: '',
  subject: '',
  body: '',
  enabled: true,
  format: 'text' as NoticeTemplateFormat,
  language: 'zh-CN',
  status: 'draft' as NoticeTemplateStatus,
  version: 1,
  variableDefs: [] as VariableRow[]
});

function initForm(): void {
  const template = props.template;
  form.name = template?.name || '';
  form.subject = template?.subject || '';
  form.body = template?.body || '';
  form.enabled = template?.enabled ?? true;
  form.format = template?.format === 'markdown' || template?.format === 'html' ? template.format : 'text';
  form.language = template?.language || 'zh-CN';
  form.status = template?.status || 'draft';
  form.version = template?.version || 1;

  const defs = template?.variableDefs;
  if (Array.isArray(defs) && defs.length) {
    form.variableDefs = defs.map(makeRow);
  } else {
    form.variableDefs = normalizeVars(template?.variables).map(key =>
      makeRow({ key, label: key, description: '', defaultValue: '', required: false, example: '' })
    );
  }
}

initForm();

/** 渠道多选：勾选时按常量表顺序追加，避免勾选顺序影响数据处理与日志排序 */
/* ── 可用变量参考区 ─────────────────────────────────────── */
/**
 * '' = 看当前模板自己声明的变量；选某个事件 = 看它的预置变量契约。
 * 🔴 模板已不绑定事件码，所以不再随 code 自动切换；管理员用下拉自主选择参考哪组变量。
 */
const referenceSource = ref('__global__');

/** 预置了变量的事件，供管理员切换查看；优先用后端变量表（含来源/自动补齐标记） */
const variableSources = computed(() => {
  const fromCatalog = (props.variableCatalog?.events || []).filter(event => event.variables.length > 0);
  if (fromCatalog.length) {
    return fromCatalog.map(event => ({ code: event.code, label: event.label, variables: event.variables as EventVariableRef[] }));
  }
  return (props.eventCatalog || [])
    .filter(event => Array.isArray(event.variables) && event.variables.length > 0)
    .map(event => ({ code: event.code, label: event.label, variables: event.variables as EventVariableRef[] }));
});

const referenceEvent = computed(
  () => variableSources.value.find(source => source.code === referenceSource.value) || null
);

/** 当前列出的变量：全局表 / 选中事件 / 模板自己声明 */
const referenceVariables = computed<EventVariableRef[]>(() => {
  if (referenceSource.value === '__global__') {
    return (props.variableCatalog?.global || []).map(item => ({
      key: item.key,
      label: item.label,
      description: item.description,
      example: item.example,
      autoFilled: item.autoFilled,
      source: item.source
    }));
  }
  if (referenceEvent.value) return referenceEvent.value.variables;
  return form.variableDefs
    .filter(row => row.key.trim())
    .map(row => ({
      key: row.key.trim(),
      label: row.label.trim() || row.key.trim(),
      description: row.description.trim(),
      example: row.example.trim() || row.defaultValue.trim()
    }));
});

/** 给管理员看的用法示例，跟随当前变量 */
const usageExample = computed(() => {
  const keys = referenceVariables.value.map(item => item.key);
  if (keys.includes('username') && keys.includes('email')) return '欢迎你，{{username}}！你的注册邮箱是 {{email}}。';
  if (keys.length >= 2) return `你好，{{${keys[0]}}}！你的{{${keys[1]}}}已确认。`;
  if (keys.length === 1) return `你好，{{${keys[0]}}}！`;
  return '欢迎你，{{username}}！你的注册邮箱是 {{email}}。';
});

/** 把变量的 {{key}} 插到正文光标处 */
function insertReferenceVariable(item: EventVariableRef): void {
  const key = item.key.trim();
  if (key) insertAtCursor(`{{${key}}}`);
}

/** 识别用户资料 / 事件变量，正文里一旦插入就用目录补齐变量表说明。 */
function catalogVariable(key: string): EventVariableRef | null {
  const global = (props.variableCatalog?.global || []).find(item => item.key === key);
  if (global) return global;
  for (const event of props.variableCatalog?.events || []) {
    const match = event.variables.find(item => item.key === key);
    if (match) return match;
  }
  return null;
}

function variableOrigin(key: string): string {
  const variable = catalogVariable(key);
  if (variable?.autoFilled) return '系统自动填充';
  if (variable?.source === 'event') return '事件数据';
  return '自定义';
}

/* ── 正文排版工具栏 ─────────────────────────────────────── */
const bodyInput = ref<HTMLTextAreaElement | null>(null);
const bodyEditor = ref<InstanceType<typeof CodeEditor> | null>(null);
const varToInsert = ref('');

interface BodySelection {
  start: number;
  end: number;
  text: string;
}

/** 统一取选区：纯文本走 textarea，其余走 CodeMirror 实例 */
function getBodySelection(): BodySelection | null {
  if (form.format === 'text') {
    const el = bodyInput.value;
    if (!el) return null;
    const start = el.selectionStart ?? form.body.length;
    const end = el.selectionEnd ?? start;
    return { start, end, text: form.body.slice(start, end) };
  }
  return bodyEditor.value?.getSelection() ?? null;
}

/** 统一改正文：两种编辑器的 dispatch 方式不同，调用方只认这一层 */
function replaceBodyRange(
  from: number,
  to: number,
  text: string,
  selectStart?: number,
  selectEnd?: number
): void {
  if (form.format === 'text') {
    const el = bodyInput.value;
    form.body = form.body.slice(0, from) + text + form.body.slice(to);
    nextTick(() => {
      el?.focus();
      const anchor = selectStart ?? from + text.length;
      const head = selectEnd ?? anchor;
      el?.setSelectionRange(anchor, head);
    });
    return;
  }
  bodyEditor.value?.replaceRange(from, to, text, selectStart, selectEnd);
}

/** 在光标处替换/插入一段文字，并把新插入的内容选中，方便接着改 */
function insertAtCursor(text: string, selectLength = text.length): void {
  const selection = getBodySelection();
  if (!selection) return;
  replaceBodyRange(
    selection.start,
    selection.end,
    text,
    selection.start,
    selection.start + Math.max(0, selectLength)
  );
}

/** 加粗 / 斜体 / 链接这类"包住选中文字"的按钮（语法随正文格式切换） */
function wrapSelection(before: string, after: string, placeholder: string): void {
  const selection = getBodySelection();
  if (!selection) return;
  const selected = selection.text || placeholder;
  insertAtCursor(before + selected + after, before.length + selected.length);
}

/** 标题 / 列表 / 引用这类"加在行首"的按钮；HTML 模式改成包住选中内容 */
function prefixLine(prefix: string): void {
  const selection = getBodySelection();
  if (!selection) return;
  const lineStart = form.body.lastIndexOf('\n', Math.max(0, selection.start - 1)) + 1;
  replaceBodyRange(lineStart, lineStart, prefix, lineStart + prefix.length, lineStart + prefix.length);
}

/* ── 格式感知的排版动作 ─────────────────────────────────── */
function formatBold(): void {
  if (form.format === 'html') wrapSelection('<strong>', '</strong>', '加粗文字');
  else wrapSelection('**', '**', '加粗文字');
}

function formatItalic(): void {
  if (form.format === 'html') wrapSelection('<em>', '</em>', '斜体文字');
  else wrapSelection('*', '*', '斜体文字');
}

function formatHeading(): void {
  if (form.format === 'html') wrapSelection('<h2>', '</h2>', '标题');
  else prefixLine('## ');
}

function formatBullet(): void {
  if (form.format === 'html') wrapSelection('<li>', '</li>', '列表项');
  else prefixLine('- ');
}

function formatOrdered(): void {
  if (form.format === 'html') wrapSelection('<li>', '</li>', '列表项');
  else prefixLine('1. ');
}

function formatQuote(): void {
  if (form.format === 'html') wrapSelection('<blockquote>', '</blockquote>', '引用内容');
  else prefixLine('> ');
}

function formatCode(): void {
  if (form.format === 'html') wrapSelection('<pre><code>', '</code></pre>', '示例代码');
  else insertAtCursor('\n```\n示例代码\n```\n');
}

function formatLink(): void {
  if (form.format === 'html') wrapSelection('<a href="https://">', '</a>', '链接文字');
  else wrapSelection('[', '](https://)', '链接文字');
}

function insertVariable(): void {
  const key = varToInsert.value;
  if (!key) return;
  insertAtCursor(`{{${key}}}`);
  varToInsert.value = '';
}

/* ── 正文插图 ─────────────────────────────────────────────── */
const imageInput = ref<HTMLInputElement | null>(null);
const imageUploading = ref(false);

function triggerImageUpload(): void {
  if (form.format === 'text') {
    toast.push('纯文本模板不支持内嵌图片，请先切换为 Markdown 或 HTML。', 'info');
    return;
  }
  imageInput.value?.click();
}

/** 上传成功按正文格式插入对应语法；失败只提示，不破坏正在编辑的正文 */
async function onImagePicked(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  if (!/^image\/(jpeg|png|webp|gif)$/i.test(file.type)) {
    toast.push('只支持 JPG / PNG / WebP / GIF 图片。', 'danger');
    return;
  }
  if (file.size > 5 * 1024 * 1024) {
    toast.push('单张图片不能超过 5MB。', 'danger');
    return;
  }
  imageUploading.value = true;
  try {
    const { url } = await uploadNoticeImage(file);
    const snippet =
      form.format === 'html'
        ? `<img src="${url}" alt="通知图片" style="max-width:100%;height:auto;" />`
        : `![通知图片](${url})`;
    insertAtCursor(snippet);
    toast.push('图片已插入正文。', 'ok');
  } catch (error) {
    toast.push(error instanceof Error ? error.message : t('图片上传失败'), 'danger');
  } finally {
    imageUploading.value = false;
  }
}

function onBodyKeydown(event: KeyboardEvent): void {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
  const key = event.key.toLowerCase();
  if (key === 'b') {
    event.preventDefault();
    formatBold();
  } else if (key === 'i') {
    event.preventDefault();
    formatItalic();
  }
}

/* ── 变量表 ─────────────────────────────────────────────── */
function addVariable(): void {
  form.variableDefs.push(
    makeRow({ key: '', label: '', description: '', defaultValue: '', required: false, example: '' })
  );
}

function removeVariable(index: number): void {
  form.variableDefs.splice(index, 1);
}

const definedKeys = computed(() => form.variableDefs.map(row => row.key.trim()).filter(Boolean));

/** 正文与标题里用到的 {{变量}} */
const usedKeys = computed(() => {
  const keys = new Set<string>();
  const text = `${form.subject}\n${form.body}`;
  for (const match of text.matchAll(/\{\{\s*([\w.]+)\s*\}\}/g)) keys.add(match[1]);
  return [...keys];
});

/**
 * 正文里输入 `{{key}}` 时自动登记到变量表
 *
 * 管理员写模板时最自然的顺序就是"先写文案，顺手打出 {{username}}"，再回头补变量说明。
 * 以前这一步要靠手动点「添加变量」，漏了就被保存校验拦住并报一堆英文 key；现在
 * 检测到新出现的占位符就先补一行（label 默认等于 key），管理员只需补示例和说明。
 *
 * watch 依赖 usedKeys 而不是 undeclaredKeys：后者在管理员主动删行时也会变化，
 * 会把刚删掉的行又加回来，导致变量表删不干净。
 */
watch(
  usedKeys,
  keys => {
    for (const key of keys) {
      if (form.variableDefs.some(row => row.key.trim() === key)) continue;
      const source = catalogVariable(key);
      form.variableDefs.push(
        makeRow({
          key,
          label: source?.label || key,
          description: source?.description || '',
          defaultValue: '',
          required: false,
          example: source?.example || ''
        })
      );
    }
  },
  { immediate: true }
);

/** 用了却没登记的变量：就地提示并拦住保存（自动登记后通常为空） */
const undeclaredKeys = computed(() => usedKeys.value.filter(key => !definedKeys.value.includes(key)));
const duplicateKeys = computed(() => {
  const seen = new Set<string>();
  const duplicated = new Set<string>();
  for (const key of definedKeys.value) {
    if (seen.has(key)) duplicated.add(key);
    else seen.add(key);
  }
  return [...duplicated];
});
const hasBlankRow = computed(() =>
  form.variableDefs.some(
    row =>
      !row.key.trim() &&
      Boolean(row.label.trim() || row.description.trim() || row.defaultValue.trim() || row.example.trim() || row.required)
  )
);

/* ── 实时预览 ───────────────────────────────────────────── */
const sampleDefs = computed<NoticeVariableDef[]>(() =>
  form.variableDefs.map(row => ({
    key: row.key,
    label: row.label,
    description: row.description,
    defaultValue: row.defaultValue,
    required: row.required,
    example: row.example
  }))
);

const previewSubject = computed(() => {
  const subject = substituteNoticeVariables(form.subject, sampleDefs.value).trim();
  return subject || t('（标题留空，其他渠道不显示）');
});

/** v-html 的唯一入口：markdown 走白名单渲染器，html 走白名单清洗，纯文本只转义 */
const previewHtml = computed(() => {
  const filled = substituteNoticeVariables(form.body, sampleDefs.value);
  if (form.format === 'markdown') return renderNoticeMarkdown(filled);
  if (form.format === 'html') return sanitizeNoticeHtml(filled);
  return renderNoticePlainText(filled);
});

/* ── 视图切换 / 结构提示 ───────────────────────────────── */
type EditorViewMode = 'split' | 'source' | 'preview';
const viewMode = ref<EditorViewMode>('split');
const previewZoom = ref(1);

/** 代码编辑区全屏：把正文编辑器提到 body 铺满视口，专注写代码；Esc 先退出全屏，不关编辑台 */
const fullscreen = ref(false);
const editorHeight = computed(() => (fullscreen.value ? 'calc(100vh - 132px)' : '320px'));

function toggleFullscreen(): void {
  fullscreen.value = !fullscreen.value;
  if (fullscreen.value) nextTick(() => bodyEditor.value?.focus());
}

function onGlobalKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape' || !fullscreen.value) return;
  event.preventDefault();
  event.stopPropagation();
  fullscreen.value = false;
}

onMounted(() => window.addEventListener('keydown', onGlobalKeydown, true));
onBeforeUnmount(() => window.removeEventListener('keydown', onGlobalKeydown, true));

/** HTML 结构提示：与 CodeMirror 行内 lint 共用同一判据 */
const htmlIssues = computed(() => (form.format === 'html' ? checkHtmlStructure(form.body) : []));
const visibleHtmlIssues = computed(() => htmlIssues.value.slice(0, 4));

function jumpToIssue(issue: { from: number }): void {
  if (viewMode.value === 'preview') viewMode.value = 'split';
  nextTick(() => bodyEditor.value?.revealPosition(issue.from));
}

function tidyHtml(): void {
  if (form.format !== 'html') return;
  form.body = formatHtmlSource(form.body);
  toast.push('已整理缩进与换行，行内空格保持不变。', 'ok');
}

/* ── 保存 ───────────────────────────────────────────────── */
function submit(): void {
  if (!form.name.trim()) {
    toast.push('名称要填');
    return;
  }
  if (!form.body.trim()) {
    toast.push('正文不能为空');
    return;
  }
  if (undeclaredKeys.value.length) {
    toast.push(`还有变量没登记：${undeclaredKeys.value.join('、')}`);
    return;
  }
  if (duplicateKeys.value.length) {
    toast.push(`变量名重复：${duplicateKeys.value.join('、')}`);
    return;
  }
  if (hasBlankRow.value) {
    toast.push('有变量行填了内容却没写变量名');
    return;
  }

  const defs: NoticeVariableDef[] = sampleDefs.value
    .map(def => ({ ...def, key: def.key.trim() }))
    .filter(def => def.key);

  emit('saved', {
    name: form.name.trim(),
    subject: form.subject.trim() || null,
    body: form.body,
    enabled: form.enabled,
    format: form.format,
    language: form.language.trim() || 'zh-CN',
    variableDefs: defs,
    variables: defs.map(def => def.key)
  });
}

/* ── 审批与版本历史 ─────────────────────────────────────── */

const STATUS_LABELS: Record<NoticeTemplateStatus, string> = {
  draft: t('草稿'),
  pending: t('待审批'),
  published: t('已发布'),
  rejected: t('已驳回')
};

const versionsOpen = ref(false);
const versions = ref<NoticeTemplateVersion[]>([]);
const versionsLoading = ref(false);

/** 审批按钮与后端状态机同源：draft/rejected 可提交，pending 才可决定，published 无审批动作 */
const canSubmitReview = computed(() => form.status === 'draft' || form.status === 'rejected');
const canDecideReview = computed(() => form.status === 'pending');

/** 审批动作要求模板已落库，避免审批到还没保存的改动 */
async function doReview(action: 'submit' | 'publish' | 'reject'): Promise<void> {
  const id = props.template?.id;
  if (!id) {
    toast.push('请先保存模板，再提交审批');
    return;
  }
  try {
    const updated = await reviewNoticeTemplate(id, action);
    form.status = updated.status || form.status;
    form.version = updated.version || form.version;
    toast.push(action === 'publish' ? t('已发布，自动匹配立即生效') : action === 'submit' ? t('已提交审批') : t('已驳回'));
    emit('refreshed');
  } catch (err) {
    toast.push(err instanceof Error ? err.message : t('操作失败'), 'danger');
  }
}

/** 打开版本历史 */
async function openVersions(): Promise<void> {
  const id = props.template?.id;
  if (!id) {
    toast.push('请先保存模板，再看版本历史');
    return;
  }
  versionsLoading.value = true;
  try {
    const res = await listNoticeTemplateVersions(id);
    versions.value = res.rows || [];
    versionsOpen.value = true;
  } catch (err) {
    toast.push(err instanceof Error ? err.message : t('版本加载失败'), 'danger');
  } finally {
    versionsLoading.value = false;
  }
}

/** 回滚到历史版本：内容同步回编辑台，状态回到待审批 */
async function doRollback(version: number): Promise<void> {
  const id = props.template?.id;
  if (!id) return;
  try {
    const updated = await rollbackNoticeTemplate(id, version);
    form.name = updated.name;
    form.subject = updated.subject || '';
    form.body = updated.body;
    form.format = updated.format === 'markdown' || updated.format === 'html' ? updated.format : 'text';
    form.language = updated.language || 'zh-CN';
    form.status = updated.status || 'pending';
    form.version = updated.version || form.version + 1;
    if (Array.isArray(updated.variableDefs)) form.variableDefs = updated.variableDefs.map(makeRow);
    versionsOpen.value = false;
    toast.push(`已回滚到 v${version}，请重新审批发布`);
    emit('refreshed');
  } catch (err) {
    toast.push(err instanceof Error ? err.message : t('回滚失败'), 'danger');
  }
}
</script>

<template>
  <div class="modal-mask" @mousedown="mask.mousedown" @click="mask.click">
    <div class="modal modal--xl" role="dialog" aria-modal="true" :aria-label="t('模板编辑')">
      <header class="modal__head">
        <span class="modal__title">{{ props.template ? t('编辑模板') : t('新建模板') }}</span>
        <span v-if="props.template" class="tag tpl-status" :class="`tpl-status--${form.status}`">
          {{ STATUS_LABELS[form.status] }} · v{{ form.version }}
        </span>

        <div class="filterbar__actions">
          <button class="btn btn--sm" type="button" @click="openVersions">{{ t('版本历史') }}</button>
        </div>
      </header>

      <div class="modal__body tpl-editor">
        <!-- 视图切换：分屏 / 仅源码 / 仅预览；窄屏也能在源码和预览间切换 -->
        <div class="tpl-editor__viewbar">
          <div class="tpl-editor__view-switch" role="group" :aria-label="t('编辑视图')">
            <button type="button" :class="{ 'is-on': viewMode === 'split' }" :aria-pressed="viewMode === 'split'" @click="viewMode = 'split'">{{ t('分屏') }}</button>
            <button type="button" :class="{ 'is-on': viewMode === 'source' }" :aria-pressed="viewMode === 'source'" @click="viewMode = 'source'">{{ t('源码') }}</button>
            <button type="button" :class="{ 'is-on': viewMode === 'preview' }" :aria-pressed="viewMode === 'preview'" @click="viewMode = 'preview'">{{ t('预览') }}</button>
          </div>
          <div class="tpl-editor__view-tools">
            <button
              class="btn btn--ghost btn--sm"
              :class="{ 'is-active': fullscreen }"
              type="button"
              :aria-pressed="fullscreen"
              :title="fullscreen ? t('收起全屏（Esc）') : t('展开全屏编辑')"
              @click="toggleFullscreen"
            >
              <Minimize2 v-if="fullscreen" :size="14" />
              <Maximize2 v-else :size="14" />
              {{ fullscreen ? t('收起全屏') : t('展开全屏') }}
            </button>
            <button v-if="form.format === 'html'" class="btn btn--ghost btn--sm" type="button" :title="t('整理块级标签的缩进与换行')" @click="tidyHtml">{{ t('整理代码') }}</button>
            <span class="tpl-editor__zoom">
              <button type="button" :aria-label="t('缩小预览')" :disabled="previewZoom <= 0.7" @click="previewZoom = Math.max(0.7, previewZoom - 0.1)">−</button>
              <span>{{ Math.round(previewZoom * 100) }}%</span>
              <button type="button" :aria-label="t('放大预览')" :disabled="previewZoom >= 1.6" @click="previewZoom = Math.min(1.6, previewZoom + 0.1)">+</button>
            </span>
          </div>
        </div>

        <div class="tpl-editor__split" :class="`is-${viewMode}`">
          <!-- 左：编辑区 -->
          <div v-if="viewMode !== 'preview'" class="tpl-editor__form">
            <div class="tpl-editor__grid">
              <div class="field">
                <span class="field__label">{{ t('名称') }}<span class="field__required">*</span></span>
                <input v-model="form.name" class="input" type="text" :placeholder="t('例如 用户创建通知')" />
              </div>

              <div class="field">
                <span class="field__label">{{ t('语言') }}</span>
                <input v-model="form.language" class="input" type="text" placeholder="zh-CN" />
              </div>

              <div class="field">
                <span class="field__label">{{ t('状态') }}</span>
                <div class="tpl-editor__switch">
                  <AppSwitch v-model="form.enabled" :label="t('启用模板')" />

                </div>
              </div>

              <div class="field">
                <span class="field__label">{{ t('正文格式') }}</span>
                <div class="tpl-format" role="group" :aria-label="t('正文格式')">
                  <button
                    type="button"
                    :class="{ 'is-on': form.format === 'text' }"
                    :aria-pressed="form.format === 'text'"
                    @click="form.format = 'text'"
                  >
                    {{ t('纯文本') }}
                  </button>
                  <button
                    type="button"
                    :class="{ 'is-on': form.format === 'markdown' }"
                    :aria-pressed="form.format === 'markdown'"
                    @click="form.format = 'markdown'"
                  >
                    Markdown
                  </button>
                  <button
                    type="button"
                    :class="{ 'is-on': form.format === 'html' }"
                    :aria-pressed="form.format === 'html'"
                    @click="form.format = 'html'"
                  >
                    HTML
                  </button>
                </div>
              </div>

              <div class="field">
                <span class="field__label">{{ t('标题') }}</span>
                <input v-model="form.subject" class="input" type="text" :placeholder="t('邮件主题；其他渠道可留空')" />
              </div>
            </div>

            <!-- 代码编辑区：全屏时整块提到 body 铺满视口，层级高于弹窗；退出后原地归还 -->
            <Teleport to="body" :disabled="!fullscreen">
            <div class="field tpl-body-field" :class="{ 'tpl-body-field--full': fullscreen }">
              <div v-if="fullscreen" class="tpl-body-field__head">
                <span class="tpl-body-field__title"><Code2 :size="16" /> {{ t('正文编辑 · 全屏') }}</span>
                <div class="tpl-body-field__tools">
                  <button v-if="form.format === 'html'" class="btn btn--ghost btn--sm" type="button" @click="tidyHtml">{{ t('整理代码') }}</button>
                  <button class="btn btn--ghost btn--sm" type="button" @click="toggleFullscreen">
                    <Minimize2 :size="14" /> {{ t('收起全屏') }}
                  </button>
                </div>
              </div>
              <span v-if="!fullscreen" class="field__label">{{ t('正文') }}<span class="field__required">*</span></span>
              <div class="tpl-toolbar" role="toolbar" :aria-label="t('正文排版工具')">
                <button type="button" class="tpl-tool" :title="t('加粗（Ctrl+B）')" :aria-label="t('加粗')" @click="formatBold">
                  <Bold :size="15" />
                </button>
                <button type="button" class="tpl-tool" :title="t('斜体（Ctrl+I）')" :aria-label="t('斜体')" @click="formatItalic">
                  <Italic :size="15" />
                </button>
                <button type="button" class="tpl-tool" :title="t('标题')" :aria-label="t('标题')" @click="formatHeading">
                  <Heading2 :size="15" />
                </button>
                <button type="button" class="tpl-tool" :title="t('无序列表')" :aria-label="t('无序列表')" @click="formatBullet">
                  <List :size="15" />
                </button>
                <button type="button" class="tpl-tool" :title="t('有序列表')" :aria-label="t('有序列表')" @click="formatOrdered">
                  <ListOrdered :size="15" />
                </button>
                <button type="button" class="tpl-tool" :title="t('引用')" :aria-label="t('引用')" @click="formatQuote">
                  <Quote :size="15" />
                </button>
                <button type="button" class="tpl-tool" :title="t('代码块')" :aria-label="t('代码块')" @click="formatCode">
                  <Code2 :size="15" />
                </button>
                <button type="button" class="tpl-tool" :title="t('插入图片')" :aria-label="t('插入图片')" :disabled="imageUploading" @click="triggerImageUpload">
                  <ImagePlus :size="15" />
                </button>
                <button type="button" class="tpl-tool" :title="t('链接')" :aria-label="t('链接')" @click="formatLink">
                  <Link2 :size="15" />
                </button>
                <input ref="imageInput" type="file" accept="image/jpeg,image/png,image/webp,image/gif" class="tpl-image-input" @change="onImagePicked" />
                <select v-model="varToInsert" class="tpl-tool__var" :aria-label="t('插入变量')" @change="insertVariable">
                  <option value="">{{ t('插入变量…') }}</option>
                  <option v-for="row in form.variableDefs" :key="row.uid" :value="row.key">
                    {{ row.label || row.key }}
                  </option>
                </select>
              </div>

              <CodeEditor
                v-if="form.format !== 'text'"
                ref="bodyEditor"
                v-model="form.body"
                :format="form.format"
                :height="editorHeight"
                :placeholder="t('在这里写正文；需要替换的内容用双花括号包住变量名')"
              />
              <textarea
                v-else
                ref="bodyInput"
                v-model="form.body"
                class="input tpl-editor__textarea"
                rows="9"
                :placeholder="t('在这里写正文；需要替换的内容用双花括号包住变量名')"
                @keydown="onBodyKeydown"
              ></textarea>

              <div v-if="htmlIssues.length" class="tpl-editor__issues">
                <div class="tpl-editor__issues-head">{{ t('HTML 结构提示 ·') }}{{ htmlIssues.length }}{{ t('处') }}</div>
                <button
                  v-for="(issue, i) in visibleHtmlIssues"
                  :key="`${issue.from}-${i}`"
                  type="button"
                  class="tpl-editor__issue"
                  :class="`tpl-editor__issue--${issue.severity}`"
                  :title="t('点击定位到问题位置')"
                  @click="jumpToIssue(issue)"
                >
                  <span class="tpl-editor__issue-tag">{{ issue.severity === 'error' ? t('错误') : t('提示') }}</span>
                  <span>{{ issue.message }}</span>
                </button>
                <span v-if="htmlIssues.length > visibleHtmlIssues.length" class="tpl-editor__issues-more">{{ t('还有') }}{{ htmlIssues.length - visibleHtmlIssues.length }}{{ t('处，可在编辑器行号旁查看') }}</span>
              </div>

              <p v-if="undeclaredKeys.length" class="tpl-editor__error">{{ t('正文或标题用到了还没登记的变量：') }}{{ undeclaredKeys.join('、') }}{{ t('。请在下方变量表里补一行。') }}</p>

            </div>
            </Teleport>
          </div>

          <!-- 右：实时预览 -->
          <aside v-if="viewMode !== 'source'" class="tpl-editor__preview">
            <header class="tpl-editor__preview-head">
              <span><Eye :size="15" /> {{ t('实时预览') }}</span>
              <span class="tag tag--info">{{ form.format === 'markdown' ? 'Markdown' : form.format === 'html' ? 'HTML' : t('纯文本') }}</span>
            </header>
            <div class="tpl-editor__preview-card">
              <strong>{{ previewSubject }}</strong>
              <!-- v-html 只接受安全渲染器的输出，绝不直接塞模板原文 -->
              <div class="tpl-editor__rendered" :style="{ '--preview-scale': previewZoom }" v-html="previewHtml"></div>
            </div>

          </aside>
        </div>

        <!-- 可用变量：按事件契约列出，自动发送时由变量引擎按用户资料补齐 -->
        <section class="tpl-editor__refvars">
          <header class="tpl-editor__refvars-head">
            <span>
              {{ t('可用变量') }}

            </span>
            <select v-model="referenceSource" class="select tpl-editor__refvars-select" :aria-label="t('选择变量来源')">
              <option value="">{{ t('本模板声明的变量') }}</option>
              <option value="__global__">{{ t('全局变量（自动补齐）') }}</option>
              <option v-for="source in variableSources" :key="source.code" :value="source.code" :title="source.code">
                {{ source.label }}
              </option>
            </select>
          </header>

          <p class="tpl-editor__refvars-example">{{ referenceSource === '__global__' ? t('系统资料变量会按每位收件人自动填入；模板里只需写占位符，不用填写真实值。') : referenceEvent ? t('事件变量由自动钩子的业务数据提供；手动发送时由操作人填写本次的值。') : t('写入正文的占位符会自动登记到下面的变量表。') }}<span>{{ t('示例：') }}{{ usageExample }}</span></p>

          <div v-if="referenceVariables.length" class="tpl-refvars">
            <div class="tpl-refvars__row tpl-refvars__row--head">
              <span>{{ t('显示名') }}</span>
              <span>{{ t('变量名') }}</span>
              <span>{{ t('来源') }}</span>
              <span>{{ t('说明') }}</span>
              <span>{{ t('示例值') }}</span>
              <span>{{ t('操作') }}</span>
            </div>
            <div v-for="item in referenceVariables" :key="item.key" class="tpl-refvars__row">
              <span class="tpl-refvars__label">{{ item.label || item.key }}</span>
              <code class="tpl-refvars__key mono" :title="item.key">{{ item.key }}</code>
              <span class="tpl-refvars__source">{{ item.autoFilled ? t('系统自动填充') : t('事件/发送参数') }}</span>
              <span class="tpl-refvars__desc">{{ item.description || '—' }}</span>
              <span class="tpl-refvars__example mono">{{ item.example || '—' }}</span>
              <span class="tpl-refvars__actions">
                <button
                  class="btn btn--ghost btn--sm"
                  type="button"
                  :title="`插入变量 ${item.key}`"
                  @click="insertReferenceVariable(item)"
                >
                  {{ t('插入') }}
                </button>
              </span>
            </div>
          </div>
          <p v-else class="tpl-refvars__empty">{{ t('当前来源没有变量；可切换来源查看，或在正文中写') }} <code v-text="'{{key}}'" />{{ t('，系统会自动登记。') }}</p>
        </section>

        <!-- 变量表：横跨编辑台，给每列留够空间 -->
        <section class="tpl-editor__vars">
          <header class="tpl-editor__vars-head">
            <span>{{ t('模板变量') }}</span>
            <button class="btn btn--ghost btn--sm" type="button" @click="addVariable">
              <Plus :size="14" /> {{ t('添加变量') }}
            </button>
          </header>

          <div class="tpl-vars">
            <div class="tpl-vars__row tpl-vars__row--head">
              <span>{{ t('变量名') }}</span>
              <span>{{ t('显示名') }}</span>
              <span>{{ t('说明') }}</span>
              <span>{{ t('默认值') }}</span>
              <span>{{ t('示例值') }}</span>
              <span>{{ t('必填') }}</span>
              <span></span>
            </div>
            <div v-for="(row, index) in form.variableDefs" :key="row.uid" class="tpl-vars__row">
              <label class="tpl-vars__field">
                <span class="tpl-vars__mobile-label">{{ t('变量名') }}</span>
                <input v-model="row.key" class="input mono" type="text" placeholder="name" :aria-label="t('变量名')" />
                <small :class="['tpl-vars__origin', { 'is-auto': variableOrigin(row.key) === t('系统自动填充') }]">{{ row.key ? variableOrigin(row.key) : t('填写变量名') }}</small>
              </label>
              <label class="tpl-vars__field">
                <span class="tpl-vars__mobile-label">{{ t('显示名') }}</span>
                <input v-model="row.label" class="input" type="text" :placeholder="t('用户名')" :aria-label="t('显示名')" />
              </label>
              <label class="tpl-vars__field">
                <span class="tpl-vars__mobile-label">{{ t('说明') }}</span>
                <input v-model="row.description" class="input" type="text" :placeholder="t('这个变量用来做什么')" :aria-label="t('说明')" />
              </label>
              <label class="tpl-vars__field">
                <span class="tpl-vars__mobile-label">{{ t('默认值') }}</span>
                <input v-model="row.defaultValue" class="input" type="text" :placeholder="t('留空则取示例值')" :aria-label="t('默认值')" />
              </label>
              <label class="tpl-vars__field">
                <span class="tpl-vars__mobile-label">{{ t('示例值') }}</span>
                <input v-model="row.example" class="input" type="text" :placeholder="t('预览里显示的值')" :aria-label="t('示例值')" />
              </label>
              <div class="tpl-vars__field">
                <span class="tpl-vars__mobile-label">{{ t('必填') }}</span>
                <label class="tpl-vars__check">
                  <input v-model="row.required" type="checkbox" :aria-label="`${row.label || row.key} 必填`" />
                  {{ t('必填') }}
                </label>
              </div>
              <div class="tpl-vars__field">
                <span class="tpl-vars__mobile-label">{{ t('操作') }}</span>
                <button
                  class="btn btn--ghost btn--sm btn--icon notice-tpl-danger"
                  type="button"
                  :title="`删除 ${row.label || row.key || t('变量')}`"
                  :aria-label="`删除 ${row.label || row.key || t('变量')}`"
                  @click="removeVariable(index)"
                >
                  <Trash2 :size="14" />
                </button>
              </div>
            </div>
            <p v-if="form.variableDefs.length === 0" class="tpl-vars__empty">
              {{ t('还没有模板变量。正文里写') }} <code v-text="'{{key}}'" /> {{ t('后会自动登记；系统资料变量不需要手工添加。') }}
            </p>
          </div>

          <p v-if="duplicateKeys.length" class="tpl-editor__error">{{ t('变量名重复：') }}{{ duplicateKeys.join('、') }}{{ t('，请改成不同的名字。') }}</p>
          <p v-if="hasBlankRow" class="tpl-editor__error">{{ t('有变量行填了内容却没写变量名，请补上或删掉这一行。') }}</p>
        </section>
      </div>

      <footer class="modal__foot">
        <button class="btn btn--ghost" type="button" @click="emit('close')">{{ t('取消') }}</button>
        <template v-if="props.template">
          <button v-if="canSubmitReview" class="btn btn--sm" type="button" @click="doReview('submit')">
            {{ form.status === 'rejected' ? t('重新提交') : t('提交审批') }}
          </button>
          <template v-if="canDecideReview">
            <button class="btn btn--sm" type="button" @click="doReview('reject')">{{ t('驳回') }}</button>
            <button class="btn btn--primary btn--sm" type="button" @click="doReview('publish')">{{ t('发布') }}</button>
          </template>
        </template>
        <button class="btn btn--primary" type="button" @click="submit">保存</button>
      </footer>
    </div>

    <!-- 版本历史：必须放在 .modal 外部——.modal 有 overflow:hidden + transform 入场动画，fixed 子弹窗放内部会被裁切/层级受限 -->
    <div v-if="versionsOpen" class="modal-mask" @mousedown.stop @click.stop>
      <div class="modal modal--lg" role="dialog" aria-modal="true" aria-label="模板版本历史">
        <header class="modal__head">
          <span class="modal__title">版本历史</span>

        </header>
        <div class="modal__body">
          <p v-if="versionsLoading" class="notice-state">正在加载版本…</p>
          <div v-else class="table-wrap">
            <table class="table">
              <thead>
                <tr><th>版本</th><th>状态</th><th>标题</th><th>保存时间</th><th>操作</th></tr>
              </thead>
              <tbody>
                <tr v-for="item in versions" :key="item.id">
                  <td>v{{ item.version }}</td>
                  <td>{{ STATUS_LABELS[item.status] || item.status }}</td>
                  <td :title="item.body">{{ item.subject || '（无标题）' }}</td>
                  <td>{{ item.createdAt }}</td>
                  <td>
                    <button class="btn btn--sm" type="button" @click="doRollback(item.version)">回滚</button>
                  </td>
                </tr>
                <tr v-if="versions.length === 0">
                  <td :colspan="5" class="table-empty-cell">暂无版本记录</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
        <footer class="modal__foot">
          <button class="btn" type="button" @click="versionsOpen = false">关闭</button>
        </footer>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* 代码编辑区全屏：只把正文编辑器提到 body 铺满视口，表单/预览/变量表留在弹窗里 */
.tpl-body-field--full {
  position: fixed;
  inset: 0;
  z-index: 1500;
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin: 0;
  padding: 16px 20px 20px;
  background: var(--mauth-modal-bg, var(--mauth-surface));
  overflow: hidden;
}
.tpl-body-field__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex: 0 0 auto;
  gap: 12px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--mauth-border);
}
.tpl-body-field__title {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 15px;
  font-weight: 600;
  color: var(--mauth-text);
}
.tpl-body-field__tools {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}
.tpl-body-field--full :deep(.code-editor) {
  flex: 1 1 auto;
  min-height: 0;
}

.tpl-editor__head-note {
  color: var(--mauth-text-soft);
  font-size: 12px;
}
.tpl-status--published {
  color: var(--mauth-success, #16a34a);
}
.tpl-status--pending {
  color: var(--mauth-warning, #d97706);
}
.tpl-status--rejected {
  color: var(--mauth-danger, #dc2626);
}

.tpl-editor__split {
  display: grid;
  grid-template-columns: minmax(0, 1.5fr) minmax(260px, 0.9fr);
  gap: 16px;
  align-items: start;
}

.tpl-editor__split.is-source,
.tpl-editor__split.is-preview {
  grid-template-columns: minmax(0, 1fr);
}

/* 视图切换条：分屏 / 仅源码 / 仅预览，外加代码整理与预览缩放 */
.tpl-editor__viewbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
  margin-bottom: 12px;
}

.tpl-editor__view-switch {
  display: inline-flex;
  gap: 3px;
  padding: 3px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-sm);
  background: var(--mauth-surface-2, rgba(15, 23, 42, 0.04));
}

.tpl-editor__view-switch button {
  padding: 5px 12px;
  border: 0;
  border-radius: calc(var(--mauth-radius-sm) - 2px);
  background: transparent;
  color: var(--mauth-text-mid);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}

.tpl-editor__view-switch button.is-on {
  background: var(--mauth-surface);
  color: var(--mauth-primary);
  font-weight: 600;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08);
}

.tpl-editor__view-tools {
  display: inline-flex;
  align-items: center;
  gap: 10px;
}
/* 展开/收起是同一按钮的两个状态：激活态用主色底明确标出，避免只靠图标猜 */
.tpl-editor__view-tools .btn.is-active {
  background: color-mix(in srgb, var(--mauth-primary) 12%, transparent);
  border-color: color-mix(in srgb, var(--mauth-primary) 40%, var(--mauth-border));
  color: var(--mauth-primary);
}

.tpl-editor__zoom {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  color: var(--mauth-text-soft);
  font-size: 11px;
}

.tpl-editor__zoom button {
  width: 22px;
  height: 22px;
  border: 1px solid var(--mauth-border);
  border-radius: calc(var(--mauth-radius-sm) - 2px);
  background: var(--mauth-surface);
  color: var(--mauth-text-mid);
  font-size: 14px;
  line-height: 1;
  cursor: pointer;
}

.tpl-editor__zoom button:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.tpl-editor__zoom > span {
  min-width: 36px;
  text-align: center;
}

/* HTML 结构提示：点击可跳到编辑器对应位置 */
.tpl-editor__issues {
  display: grid;
  gap: 4px;
  margin-top: 8px;
  padding: 8px 10px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-sm);
  background: color-mix(in srgb, var(--mauth-surface-2) 30%, var(--mauth-surface));
}

.tpl-editor__issues-head {
  color: var(--mauth-text-mid);
  font-size: 11.5px;
  font-weight: 600;
}

.tpl-editor__issue {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 3px 0;
  border: 0;
  background: transparent;
  font: inherit;
  font-size: 11.5px;
  text-align: left;
  cursor: pointer;
}

.tpl-editor__issue:hover {
  text-decoration: underline;
}

.tpl-editor__issue--error {
  color: var(--mauth-danger);
}

.tpl-editor__issue--warning {
  color: var(--mauth-warning);
}

.tpl-editor__issue-tag {
  flex: none;
  padding: 1px 6px;
  border: 1px solid currentColor;
  border-radius: 10px;
  font-size: 10px;
}

.tpl-editor__issues-more {
  color: var(--mauth-text-soft);
  font-size: 11px;
}

.tpl-editor__form {
  display: grid;
  gap: 14px;
  min-width: 0;
}

.tpl-editor__grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px 14px;
}

.tpl-editor__grid > .field {
  margin: 0;
}

.tpl-editor__switch {
  display: flex;
  align-items: center;
  gap: 10px;
}

.tpl-format {
  display: inline-flex;
  width: fit-content;
  gap: 3px;
  padding: 3px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-sm);
  background: var(--mauth-surface-2, rgba(15, 23, 42, 0.04));
}

.tpl-format button {
  padding: 5px 12px;
  border: 0;
  border-radius: calc(var(--mauth-radius-sm) - 2px);
  background: transparent;
  color: var(--mauth-text-mid);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}

.tpl-format button.is-on {
  background: var(--mauth-surface);
  color: var(--mauth-primary);
  font-weight: 600;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08);
}

/* 工具栏紧贴正文框上沿；换行也不影响按钮对齐 */
.tpl-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  padding: 5px 6px;
  border: 1px solid var(--mauth-border);
  border-bottom: 0;
  border-radius: var(--mauth-radius-sm) var(--mauth-radius-sm) 0 0;
  background: color-mix(in srgb, var(--mauth-surface-2) 45%, var(--mauth-surface));
}

.tpl-tool {
  display: grid;
  place-items: center;
  width: 27px;
  height: 27px;
  border: 0;
  border-radius: calc(var(--mauth-radius-sm) - 2px);
  background: transparent;
  color: var(--mauth-text-mid);
  cursor: pointer;
}

.tpl-tool:hover {
  background: var(--mauth-hover);
  color: var(--mauth-primary);
}

.tpl-tool:disabled {
  opacity: 0.5;
  cursor: progress;
}

/* 文件选择框由工具栏按钮代理触发，不占布局 */
.tpl-image-input {
  display: none;
}

.tpl-tool__var {
  height: 27px;
  margin-left: auto;
  padding: 0 6px;
  border: 1px solid var(--mauth-border);
  border-radius: calc(var(--mauth-radius-sm) - 2px);
  background: var(--mauth-surface);
  color: var(--mauth-text-mid);
  font: inherit;
  font-size: 11.5px;
  cursor: pointer;
}

.tpl-editor__textarea {
  height: 220px;
  padding: 8px 10px;
  border-radius: 0 0 var(--mauth-radius-sm) var(--mauth-radius-sm);
  line-height: 1.6;
  resize: vertical;
}

.tpl-editor__error {
  margin: 0;
  color: var(--mauth-danger);
  font-size: 12px;
  line-height: 1.5;
}

.tpl-editor__preview {
  position: sticky;
  top: 0;
  display: grid;
  gap: 10px;
  min-width: 0;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-md);
  background: var(--mauth-surface);
  overflow: hidden;
}

.tpl-editor__preview-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 10px 12px;
  border-bottom: 1px solid var(--mauth-border);
  color: var(--mauth-text);
  font-size: 12.5px;
  font-weight: 600;
}

.tpl-editor__preview-head > span:first-child {
  display: inline-flex;
  align-items: center;
  gap: 7px;
}

.tpl-editor__preview-head svg {
  color: var(--mauth-primary);
}

.tpl-editor__preview-card {
  margin: 0 12px;
  padding: 12px;
  border: 1px solid var(--mauth-border);
  border-radius: 8px;
  background: color-mix(in srgb, var(--mauth-surface-2) 30%, var(--mauth-surface));
}

.tpl-editor__preview-card > strong {
  display: block;
  margin-bottom: 8px;
  color: var(--mauth-text);
  font-size: 13px;
}

.tpl-editor__rendered {
  max-height: 320px;
  overflow: auto;
  color: var(--mauth-text-mid);
  font-size: calc(12.5px * var(--preview-scale, 1));
  line-height: 1.7;
  word-break: break-word;
}

.tpl-editor__rendered :deep(img) {
  display: block;
  max-width: 100%;
  height: auto;
  margin: 8px 0;
}

.tpl-editor__preview-note {
  margin: 0 12px 12px;
  color: var(--mauth-text-soft);
  font-size: 11px;
  line-height: 1.6;
}

/* 预览里的 markdown 标签：用 :deep 穿过 v-html（那些节点不带 scoped 属性） */
.tpl-editor__rendered :deep(.nmd-h) {
  margin: 10px 0 4px;
  color: var(--mauth-text);
  font-weight: 650;
}

.tpl-editor__rendered :deep(.nmd-p) {
  margin: 6px 0;
}

.tpl-editor__rendered :deep(.nmd-list) {
  margin: 6px 0;
  padding-left: 20px;
}

.tpl-editor__rendered :deep(.nmd-quote) {
  margin: 8px 0;
  padding: 4px 10px;
  border-left: 3px solid var(--mauth-primary);
  background: var(--mauth-primary-soft);
}

.tpl-editor__rendered :deep(.nmd-pre) {
  margin: 8px 0;
  padding: 8px 10px;
  border-radius: var(--mauth-radius-sm);
  background: var(--mauth-surface-2, rgba(15, 23, 42, 0.04));
  overflow: auto;
}

.tpl-editor__rendered :deep(.nmd-code) {
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 11.5px;
}

.tpl-editor__rendered :deep(.nmd-link) {
  color: var(--mauth-primary);
  text-decoration: underline;
}

/* ── 可用变量参考区 ─────────────────────────────────────── */
.tpl-editor__refvars {
  margin-top: 14px;
  padding: 12px;
  border: 1px solid var(--mauth-border);
  border-radius: var(--mauth-radius-md);
  background: color-mix(in srgb, var(--mauth-surface-2) 22%, var(--mauth-surface));
}

.tpl-editor__refvars-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  color: var(--mauth-text);
  font-size: 12.5px;
  font-weight: 600;
}

.tpl-editor__refvars-head .field__hint {
  font-weight: 400;
}

.tpl-editor__refvars-select {
  flex: none;
  width: 180px;
  height: 30px;
}

.tpl-editor__refvars-example {
  margin: 10px 0;
  padding: 8px 10px;
  border-radius: var(--mauth-radius-sm);
  background: var(--mauth-primary-soft);
  color: var(--mauth-text-mid);
  font-size: 12px;
  line-height: 1.6;
}

.tpl-refvars {
  display: grid;
  gap: 4px;
}

.tpl-refvars__row {
  display: grid;
  grid-template-columns: minmax(70px, 0.8fr) minmax(80px, 0.9fr) minmax(66px, 0.75fr) minmax(0, 1.8fr) minmax(70px, 0.9fr) auto;
  gap: 8px;
  align-items: center;
  padding: 6px 8px;
  border-radius: var(--mauth-radius-sm);
  background: var(--mauth-surface);
  font-size: 11.5px;
}

.tpl-refvars__source {
  color: var(--mauth-text-soft);
  font-size: 10.5px;
  white-space: nowrap;
}

.tpl-refvars__row--head {
  padding: 2px 8px;
  background: transparent;
  color: var(--mauth-text-soft);
  font-size: 11px;
}

.tpl-refvars__label {
  color: var(--mauth-text);
  font-weight: 600;
}

.tpl-refvars__key {
  overflow: hidden;
  color: var(--mauth-primary);
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tpl-refvars__desc {
  color: var(--mauth-text-soft);
  line-height: 1.5;
}

.tpl-refvars__example {
  overflow: hidden;
  color: var(--mauth-text-mid);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tpl-refvars__actions {
  display: inline-flex;
  gap: 4px;
  white-space: nowrap;
}

.tpl-refvars__empty {
  margin: 0;
  padding: 14px;
  border: 1px dashed var(--mauth-border);
  border-radius: var(--mauth-radius-sm);
  color: var(--mauth-text-soft);
  font-size: 12px;
  text-align: center;
}

/* ── 变量表 ─────────────────────────────────────────────── */
.tpl-editor__vars {
  margin-top: 4px;
  padding-top: 12px;
  border-top: 1px solid var(--mauth-border);
}

.tpl-editor__vars-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 8px;
  color: var(--mauth-text);
  font-size: 12.5px;
  font-weight: 600;
}

.tpl-editor__vars-head .field__hint {
  font-weight: 400;
}

.tpl-vars {
  display: grid;
  gap: 6px;
}

.tpl-vars__row {
  display: grid;
  grid-template-columns: 1fr 1fr 1.4fr 1fr 1fr 52px 32px;
  gap: 6px;
  align-items: center;
}

.tpl-vars__row--head {
  color: var(--mauth-text-soft);
  font-size: 11px;
}

.tpl-vars__row .input {
  width: 100%;
  min-width: 0;
}

/* 桌面：字段容器不参与布局，输入直接落进父 grid，列宽与表头保持一致 */
.tpl-vars__field {
  display: contents;
}

.tpl-vars__field:first-child {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 3px;
}

.tpl-vars__origin {
  overflow: hidden;
  color: var(--mauth-text-soft);
  font-size: 10px;
  line-height: 1.2;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tpl-vars__origin.is-auto {
  color: var(--mauth-success, #18875b);
}

.tpl-vars__mobile-label {
  display: none;
}

.tpl-vars__check {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  color: var(--mauth-text-soft);
  font-size: 11px;
  white-space: nowrap;
  cursor: pointer;
}

.tpl-vars__empty {
  margin: 0;
  padding: 14px;
  border: 1px dashed var(--mauth-border);
  border-radius: var(--mauth-radius-sm);
  color: var(--mauth-text-soft);
  font-size: 12px;
  text-align: center;
}

.notice-tpl-danger {
  color: var(--mauth-danger);
}

@media (max-width: 820px) {
  .tpl-editor__split,
  .tpl-editor__grid {
    grid-template-columns: 1fr;
  }

  .tpl-editor__refvars-head {
    flex-wrap: wrap;
  }

  .tpl-refvars__row {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .tpl-refvars__row--head {
    display: none;
  }

  .tpl-vars__row {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .tpl-vars__row--head {
    display: none;
  }

  /* 窄屏没有表头：每个字段改成上下排列并补可见标签，输入框不再含义不明 */
  .tpl-vars__field {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .tpl-vars__mobile-label {
    display: block;
    color: var(--mauth-text-soft);
    font-size: 11px;
  }
}
</style>

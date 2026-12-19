<script setup lang="ts">
/**
 * 上传 / 新建 —— 业务容器（按模板绑定积木分组 · 文件积木上传 · 动态字段）
 *
 * [!] 先选一起上传，不留残留。用户在填表阶段不创建条目，点「开始上传」时才：
 *      ① 校验标题 + 必填槽位齐了；
 *      ② `POST /items` 落元数据（templateCode + blocks[]）拿 publicId；
 *      ③ 立即串行上传所有已选文件（每个文件按自己那一行的 role）。
 *
 * 模板来自 `/api/vault/v1/templates`（DB 驱动，模板 = 类别 + 绑定积木 blocks）。
 * 动态字段来自绑定积木的 fieldSchema（由前端 template-view 派生为 metaFields）。
 * 文件槽位只由积木 fileSlots 展开（如文件积木的 attachment 槽位，allowCustomRoles 槽位
 * 可先填 role 如「左视图」再选文件，名称/大小/类型/修改时间自动识别）；
 * 各积木自己的编辑组件（`blocks/<code>/edit.vue`）负责展示上传 / 填写界面。
 *
 * @author yijiu2025
 * @since 2026-12-07
 */
import { computed, onMounted, ref } from 'vue';
import type { ComputedRef } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ThemeView } from 'skinsuite/vue';
import { createCollection, createItem, uploadCollectionCover, uploadItemFile } from '@/api/vault';
import type {
  VaultCollection,
  VaultTemplate,
  VaultTemplateMetaField,
  VaultTemplateSlot,
  VaultVisibility
} from '@/api/types';
import { emptyTemplate, useTemplateStore } from '@/stores/templates';
import { useBlocksStore } from '@/stores/blocks';
import { useCollectionsStore } from '@/stores/collections';
import { useSessionStore } from '@/stores/session';
import { TEMPLATE_MANAGE_CODES } from '@/utils/permission';
import { visibilityOptionsFor, normalizeVaultVisibility, canPickVisibility } from '@/utils/visibility';
import { flattenTree } from '@/utils/tree';
import { useRenderDevice } from '@/views/device/useRenderDevice';
import { createLogger } from 'wb-logkit';
import { blockAlive, getBlockEditComponent } from '@/blocks';
import { sameFile, slotIsMultiple } from '@/utils/item-create-slot';
import { describePickedFile, roleValidationMessage } from '@/utils/block-edit';
import type { PickedFileInfo } from '@/utils/block-edit';
import { coverPayloadToFile, normalizeCoverPosition } from '@/utils/cover-editor';
import type { BlockEditContext, BlockEditFileStatus, BlockEditSlot, BlockGroup } from '@/theme/views/block-edit';
import type { CollectionOption, CreateViewContext } from '@/theme/views/new';

const log = createLogger('vault:create');

const router = useRouter();
const route = useRoute();
const device = useRenderDevice();
const templateStore = useTemplateStore();
const collectionsStore = useCollectionsStore();
const blocksStore = useBlocksStore();
const session = useSessionStore();

/* ── 表单基础信息 ─────────────────────────────────────────────────────── */
const title = ref('');
const summary = ref('');
const collectionId = ref<number | null>(null);
const tags = ref<string[]>([]);
const visibility = ref<VaultVisibility>('public');
/** 会话权益可选的可见性档位（按 entitlement.maxVisibility 裁剪） */
const visibilityOptions = computed(() => visibilityOptionsFor(session.permissions));
/** 会话可选的最高档：模板默认值超出上限或新建兜底都落在这里 */
function visibilityCapForCreate(): VaultVisibility {
  const list = visibilityOptions.value;
  return list.length ? list[list.length - 1].value : 'public';
}

/* ── 模式：新建内容 / 新建目录 ─────────────────────────────────────────── */
const mode = ref<'content' | 'directory'>('content');
function setMode(next: 'content' | 'directory'): void {
  mode.value = next;
  error.value = '';
}

const dirName = ref('');
const dirCover = ref('');
/** 目录封面的上传图片暂存（dirCover 为空且此值非空 = image 类型，建好目录后 multipart 上传） */
const dirCoverFile = ref<File | null>(null);
const dirCoverPosition = ref('');
const dirDescription = ref('');
const dirSelectedIds = ref<number[]>([]);
const dirBusy = ref(false);
const dirError = ref('');
const dirDone = ref<number | null>(null);

async function createDirectory(): Promise<void> {
  const name = dirName.value.trim();
  if (!name) {
    dirError.value = '先填目录名';
    return;
  }
  const parentId = dirSelectedIds.value.length ? dirSelectedIds.value[dirSelectedIds.value.length - 1] : null;
  dirBusy.value = true;
  dirError.value = '';
  dirDone.value = null;
  try {
    // image 类型：cover 走文件链路（cover 列留空，建好目录后 multipart 上传真图片文件）
    const isImageCover = Boolean(dirCoverFile.value);
    const created = await createCollection({
      name,
      parentId,
      description: dirDescription.value.trim(),
      cover: isImageCover ? '' : dirCover.value.trim(),
      coverType: isImageCover ? 'image' : '',
      coverPosition:
        isImageCover || /^https?:\/\//i.test(dirCover.value.trim())
          ? normalizeCoverPosition(dirCoverPosition.value)
          : ''
    });
    // 暂存的上传图片：目录已建好，补传文件（失败给出明确提示，目录保留可重试）
    if (isImageCover) {
      try {
        await uploadCollectionCover(created.id, dirCoverFile.value as File, dirCoverPosition.value);
      } catch (err) {
        dirDone.value = created.id;
        dirError.value =
          err instanceof Error ? `目录已建好，但封面图片没传上：${err.message}` : '封面图片没传上，可到集合管理重试';
        dirBusy.value = false;
        return;
      }
    }
    dirDone.value = created.id;
    dirName.value = '';
    dirCover.value = '';
    dirCoverFile.value = null;
    dirCoverPosition.value = '';
    dirDescription.value = '';
    await loadCollections(true);
  } catch (err) {
    dirError.value = err instanceof Error ? err.message : '新建目录失败';
  } finally {
    dirBusy.value = false;
  }
}

/* ── 封面（新建阶段只暂存值，建好条目后按 role=cover 上传） ──────────── */
/** 条目封面值（role = cover，库页入口卡片；HTML 片段或图片 URL；上传图片时为空串） */
const itemCover = ref('');
/** 条目封面的显式类型（弹窗保存时确定：image/url/html；空 = 未设置） */
const itemCoverType = ref('');
/** 上传图片的原始 File（type=image 时暂存，提交时二进制上传；其余类型为 null） */
const itemCoverFile = ref<File | null>(null);
/** 条目封面显示位置（CSS object-position；仅图片型封面生效，空 = 居中） */
const itemCoverPosition = ref('');
type CoverUploadStatus = 'idle' | 'uploading' | 'done' | 'error';
const coverUpload = ref<{ status: CoverUploadStatus; error: string }>({ status: 'idle', error: '' });

/* ── 内容模板与槽位 ───────────────────────────────────────────────────── */
const templatesLoading = ref(false);
/** 模板清单来自服务端 store；前端不再内置兜底模板 */
const frameworkTemplates = computed<VaultTemplate[]>(() => templateStore.templates);
const selectedTemplateCode = ref<string>('');

const framework = computed<VaultTemplate>(() => {
  const list = frameworkTemplates.value;
  return list.find(t => t.code === selectedTemplateCode.value) ?? list[0] ?? emptyTemplate();
});

const metaFields = computed<VaultTemplateMetaField[]>(() => framework.value.metaFields ?? []);
const metaFieldValues = ref<Record<string, unknown>>({});

/** 从模板积木 fieldSchema 派生的动态字段默认值（按 key 展平；用户已填的同名键保留） */
function buildInitialFieldValues(tpl: VaultTemplate, baseValues: Record<string, unknown>): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const field of tpl.metaFields ?? []) {
    if (baseValues[field.key] !== undefined) values[field.key] = baseValues[field.key];
    else if (field.default !== undefined) values[field.key] = field.default;
  }
  return values;
}

function applyTemplateDefaults(tpl: VaultTemplate, forceMeta = false): void {
  const defTags = tpl.defaults?.tags ?? [];
  if (defTags.length && !tags.value.length) tags.value = [...defTags];
  if (tpl.defaults?.visibility && forceMeta) {
    const wanted = normalizeVaultVisibility(tpl.defaults.visibility);
    visibility.value = canPickVisibility(wanted, session.permissions) ? wanted : visibilityCapForCreate();
  }

  // 新契约下动态字段按 fieldSchema key 直接存在 metaFieldValues；切模板只保留同名字段，避免脏值
  const previous = forceMeta ? {} : { ...metaFieldValues.value };
  const defaults = tpl.defaults?.meta ?? {};
  metaFieldValues.value = buildInitialFieldValues(tpl, { ...defaults, ...previous });
}

function updateMetaField(key: string, value: unknown): void {
  const next = { ...metaFieldValues.value };
  if (value === '' || value === undefined) delete next[key];
  else next[key] = value;
  metaFieldValues.value = next;
}

/* ── 文件暂存（先填 role → 选文件 → 自动识别信息） ────────────────────── */

/** 暂存文件（File 对象不进深层响应式；status/progress 在提交时更新） */
interface StagedFile {
  key: string;
  /** 所属模板槽位 key */
  slotKey: string;
  /** 上传时使用的 role */
  role: string;
  file: File;
  info: PickedFileInfo;
  status: BlockEditFileStatus;
  progress: number;
  error: string;
}

const staged = ref<StagedFile[]>([]);
let stagedSeq = 0;
/** 每个槽位的 role 输入值（默认取槽位声明的 role） */
const slotRoles = ref<Record<string, string>>({});

/** 槽位是否可多文件（`editor.multiple` 由积木 fileSlots 派生） */
function slotMulti(slot: VaultTemplateSlot): boolean {
  return slotIsMultiple(slot);
}

/** 槽位当前的 role 输入值（未输入过则回落到槽位默认 role） */
function currentSlotRole(slot: VaultTemplateSlot): string {
  return (slotRoles.value[slot.key] ?? slot.role ?? '').trim();
}

/** 更新某个槽位的 role 输入值 */
function setSlotRole(slotKey: string, role: string): void {
  slotRoles.value = { ...slotRoles.value, [slotKey]: role };
}

/** role 命名校验（失败文案，空串 = 合法） */
const roleError = roleValidationMessage;

/** 槽位下的暂存文件列表 → 编辑区行视图 */
function slotFileRows(slotKey: string): BlockEditFileRow[] {
  return staged.value
    .filter(entry => entry.slotKey === slotKey)
    .map(entry => ({
      key: entry.key,
      role: entry.role,
      name: entry.info.name,
      sizeText: entry.info.sizeText,
      typeText: entry.info.typeText,
      modifiedText: entry.info.modifiedText,
      status: entry.status,
      progress: entry.progress,
      error: entry.error
    }));
}

/** 编辑区文件行（与 BlockEditFile 同构，复用其类型声明） */
type BlockEditFileRow = BlockEditSlot['files'][number];

/** 模板槽位 + 当前 role 输入 + 暂存文件 → 编辑区槽位视图 */
function slotView(slot: VaultTemplateSlot): BlockEditSlot {
  return {
    key: slot.key,
    label: slot.label || slot.key,
    hint: slot.hint || '',
    accept: slot.accept || '',
    multiple: slotMulti(slot),
    required: Boolean(slot.required),
    allowCustomRoles: Boolean(slot.allowCustomRoles),
    defaultRole: slot.role,
    role: currentSlotRole(slot),
    files: slotFileRows(slot.key)
  };
}

const slots = computed<BlockEditSlot[]>(() => (framework.value.slots ?? []).map(slotView));

/** 选中文件：按当前 role 暂存并自动识别名称 / 大小 / 类型 / 修改时间 */
function pickFiles(slotKey: string, files: File[]): void {
  const slot = (framework.value.slots ?? []).find(item => item.key === slotKey);
  if (!slot) return;
  const role = currentSlotRole(slot);
  const roleErr = roleError(role);
  if (roleErr) {
    // role 不合法时不接收文件；由容器给出原因（编辑组件也已就地提示）
    error.value = `文件 role 不合法：${roleErr}`;
    return;
  }
  error.value = '';
  const multiple = slotMulti(slot);
  const list = multiple ? files : files.slice(0, 1);
  if (!list.length) return;

  if (!multiple) {
    // 单文件槽：新选择替换旧暂存
    staged.value = staged.value.filter(entry => entry.slotKey !== slotKey);
  }

  const next = [...staged.value];
  for (const file of list) {
    if (multiple) {
      const dup = next.some(entry => entry.slotKey === slotKey && entry.role === role && sameFile(entry.file, file));
      if (dup) continue;
    }
    next.push({
      key: `staged-${++stagedSeq}`,
      slotKey,
      role,
      file,
      info: describePickedFile(file),
      status: 'ready',
      progress: 0,
      error: ''
    });
  }
  staged.value = next;
}

/** 移除某个暂存文件 */
function removeFile(slotKey: string, fileKey: string): void {
  staged.value = staged.value.filter(entry => !(entry.slotKey === slotKey && entry.key === fileKey));
}

/* ── 按模板 blocks 编排的积木编辑区 ─────────────────────────────────── */
/**
 * 积木库存活判定的数据源：库里停用 / 删除的积木，新建编辑区整组消失
 * （库里是唯一开关源，与模板编辑端、详情端同一口径）。失败降级放行。
 * 走全局共享 store 缓存，已加载过不再重复请求 /blocks。
 */
function blockUsable(code: string): boolean {
  return blockAlive(code, blocksStore.loaded ? blocksStore.byCode : null);
}

/** 槽位 key → 编辑区槽位视图 */
const slotViews = computed(() => new Map(slots.value.map(slot => [slot.key, slot])));

/**
 * 模板 blocks 编排 → 版式用的积木分组（顺序由模板决定）
 *
 * 只列模板实际绑定、且库里仍存活的积木；UI 元信息取积木清单，槽位按 `slot.block`
 * 归属，未认领的槽位挂在「未分组」兜底组，避免丢数据。
 */
const blockGroups = computed<BlockGroup[]>(() => {
  const declared = framework.value.blocks ?? [];
  const groups: BlockGroup[] = [];
  const claimed = new Set<string>();
  declared.forEach((entry, idx) => {
    const code = String(entry.blockCode || entry.code || '').trim();
    if (!code) return;
    if (entry.enabled === false) return;
    if (!blockUsable(code)) return;
    const block = blocksStore.byCode.get(code);
    const mine = (framework.value.slots ?? [])
      .filter(slot => (slot.block || '') === code)
      .map(slot => slotViews.value.get(slot.key))
      .filter((slot): slot is BlockEditSlot => Boolean(slot));
    mine.forEach(slot => claimed.add(slot.key));
    // 该积木自己的动态字段（fieldSchema 原序）；无 edit.vue 的积木在块内渲染这些字段
    const schema = (entry as unknown as { fieldSchema?: Array<{ key?: string }> }).fieldSchema ?? [];
    const fields = (framework.value.metaFields ?? []).filter(field => schema.some(f => f?.key === field.key));
    groups.push({
      code,
      name: block?.name || entry.name || code,
      short: block?.name || entry.name || code,
      desc: block?.description || '',
      icon: 'puzzle',
      enabled: true,
      order: Number(entry.sortOrder ?? entry.order ?? idx + 1) || idx + 1,
      slots: mine,
      fields
    });
  });
  const unassigned = (framework.value.slots ?? [])
    .filter(slot => !claimed.has(slot.key))
    .map(slot => slotViews.value.get(slot.key))
    .filter((slot): slot is BlockEditSlot => Boolean(slot));
  if (unassigned.length) {
    groups.push({
      code: '__unassigned',
      name: '未分组',
      short: '未分组',
      desc: '',
      icon: 'puzzle',
      enabled: true,
      order: 9999,
      slots: unassigned,
      fields: [],
      unassigned: true
    });
  }
  return groups.sort((a, b) => a.order - b.order);
});

/** 按积木 code 取编辑组件异步加载器（`blocks/<code>/edit.vue`） */
function loadBlockEditComponent(code: string): (() => Promise<unknown>) | null {
  return getBlockEditComponent(code);
}

function selectFramework(code: string): void {
  const next = frameworkTemplates.value.find(t => t.code === code);
  if (!next) return;
  const changed = selectedTemplateCode.value !== next.code;
  selectedTemplateCode.value = next.code;
  if (changed) {
    staged.value = [];
    slotRoles.value = {};
    promptOverride.value = null; // 换模板：提示词覆盖清空，跟新模板走
  }
  applyTemplateDefaults(next, false);
  error.value = '';
}

/* ── 提交状态与派生 ───────────────────────────────────────────────────── */
const busy = ref(false);
const error = ref('');

type Stage = 'idle' | 'creating' | 'uploading' | 'done';
const stage = ref<Stage>('idle');
const publicId = ref<string | null>(null);

/** 集合树走共享 store 缓存（进上传页不重复请求 /collections） */
const collections = computed<VaultCollection[]>(() => collectionsStore.collections);
const collectionError = ref('');

const collectionOptions = computed<CollectionOption[]>(() =>
  flattenTree(collections.value).map(({ node, depth }) => ({ id: node.id, name: node.name, depth }))
);

/** 存活积木分组里的槽位（死积木的槽位整组不显示，必填也不拦提交、不上传） */
const visibleKeys = computed(() => new Set(blockGroups.value.flatMap(group => group.slots.map(slot => slot.key))));

/** 待上传的暂存文件（只含存活积木槽位） */
const visibleStaged = computed(() => staged.value.filter(entry => visibleKeys.value.has(entry.slotKey)));

const visibleSlots = computed(() => slots.value.filter(slot => visibleKeys.value.has(slot.key)));

const missingSlots = computed<string[]>(() =>
  visibleSlots.value.filter(slot => slot.required && !slot.files.length).map(slot => slot.label)
);

const warnings = computed<string[]>(() => {
  const list: string[] = [];
  if (!summary.value.trim()) {
    list.push('还没写「简介」：AI 检索主要靠它判断要不要用这个条目');
  }
  return list;
});

const canSubmit = computed(() => {
  if (busy.value) return false;
  if (!title.value.trim()) return false;
  if (missingSlots.value.length) return false;
  return true;
});

const phase = computed(() => {
  if (stage.value === 'creating') return '正在创建元数据…';
  if (stage.value === 'uploading') {
    const total = visibleStaged.value.length;
    const finished = visibleStaged.value.filter(entry => entry.status === 'done' || entry.status === 'error').length;
    return `上传文件 ${Math.min(finished + 1, total)}/${total}`;
  }
  if (stage.value === 'done') return '已完成';
  return '待上传';
});

const overallPercent = computed(() => {
  if (stage.value === 'done') return 100;
  const list = visibleStaged.value;
  if (!list.length) return 0;
  const sum = list.reduce((acc, entry) => acc + (entry.status === 'done' ? 100 : Math.max(0, entry.progress)), 0);
  return Math.round(sum / list.length);
});

/* ── 动作 ─────────────────────────────────────────────────────────────── */
function addTag(tag: string): void {
  const value = tag.trim().replace(/^#/, '');
  if (!value || tags.value.includes(value)) return;
  tags.value = [...tags.value, value];
}

function removeTag(tag: string): void {
  tags.value = tags.value.filter(item => item !== tag);
}

function currentKindPrompt(): string {
  // 模板即类别：AI 提示词唯一来源是选中模板的 aiPrompt（字段骨架由各积木 fieldSchema 决定）
  // 会话内编辑过（promptOverride 非空）以编辑稿为准；换模板清空覆盖。
  return (promptOverride.value ?? framework.value.aiPrompt?.trim()) || '';
}

/** 会话内对当前模板提示词的手工覆盖（null = 未编辑，跟模板走） */
const promptOverride = ref<string | null>(null);

/** 编辑保存：覆盖本次会话的提示词草稿（不回写模板，模板编辑在模板管理页） */
function overrideKindPrompt(text: string): void {
  promptOverride.value = text;
}

const kindPromptText = computed(() => currentKindPrompt());
const kindPromptCopied = ref(false);

async function copyKindPrompt(): Promise<void> {
  const text = currentKindPrompt();
  if (!text) return;
  let ok = false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      ok = true;
    }
  } catch (err) {
    log.warn('剪贴板写入失败，保留原行为', { err });
    // 兼容无剪贴板权限环境
  }
  if (!ok) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      ok = document.execCommand('copy');
      ta.remove();
    } catch (err) {
      log.warn('复制 AI 提示词失败', err);
    }
  }
  if (ok) {
    kindPromptCopied.value = true;
    window.setTimeout(() => {
      kindPromptCopied.value = false;
    }, 1800);
  }
}

function goTemplates(): void {
  void router.push({ name: 'templates' });
}

/** 能否进入模板管理（template:write 或创作者 item:write） */
const canManageTemplates = computed(() => session.hasAnyPermission(TEMPLATE_MANAGE_CODES));

/**
 * 把新建表单的动态字段，映射成后端 `POST /items` 的 `blocks[]` 契约。
 *
 * 后端只接受 `blocks[]`（`additionalProperties: false`），每个积木位 `other` 的键必须严格落在
 * 该积木 `fieldSchema` 声明的 key 内 —— 后端白名单校验，未知键直接 400。
 * 所以这里逐字段按 schema 过滤：file 类型字段跳过（文件走 uploadItemFile），
 * 其余（含 markdown/text）统一从 metaFieldValues 取值。
 */
function buildBlockPayload(): Array<{ blockCode: string; other: Record<string, unknown> }> {
  const tpl = framework.value;
  const declared = tpl.blocks ?? [];
  const out: Array<{ blockCode: string; other: Record<string, unknown> }> = [];

  for (const tb of declared) {
    if (tb.enabled === false) continue;
    const code = String(tb.blockCode || (tb as { code?: string }).code || '').trim();
    if (!code) continue;
    if (!blockUsable(code)) continue;

    const schema = tb.fieldSchema ?? [];
    const other: Record<string, unknown> = {};
    for (const field of schema) {
      if (!field?.key || field.type === 'file') continue;
      const value = metaFieldValues.value[field.key];
      if (value !== undefined && value !== null && value !== '') other[field.key] = value;
    }
    out.push({ blockCode: code, other });
  }
  return out;
}

/** 取暂存数组里的一行（更新进度 / 状态用） */
function stagedEntry(key: string): StagedFile | undefined {
  return staged.value.find(entry => entry.key === key);
}

/**
 * 上传一批暂存文件；每个文件按自己那一行的 role 上传
 *
 * @param targetId 条目 publicId
 * @param list     要上传的暂存文件（缺省全部存活槽位文件）
 * @returns 失败文件数
 */
async function uploadStagedFiles(targetId: string, list: StagedFile[] = visibleStaged.value): Promise<number> {
  let failedCount = 0;
  for (const item of list) {
    const entry = stagedEntry(item.key);
    if (!entry) continue;
    entry.status = 'uploading';
    entry.progress = 0;
    entry.error = '';
    try {
      await uploadItemFile(targetId, entry.role, entry.file, percent => {
        const hit = stagedEntry(item.key);
        if (hit) hit.progress = percent;
      });
      const hit = stagedEntry(item.key);
      if (hit) {
        hit.status = 'done';
        hit.progress = 100;
        hit.error = '';
      }
    } catch (err) {
      failedCount += 1;
      const message = err instanceof Error ? err.message : '上传失败';
      const hit = stagedEntry(item.key);
      if (hit) {
        hit.status = 'error';
        hit.progress = 0;
        hit.error = message;
      }
      log.warn('文件上传失败', { key: entry.key, role: entry.role, message });
    }
  }
  return failedCount;
}

/** 封面暂存值 → 按 role=cover 上传（显式类型随上传落 `cover_type`）；未设封面直接跳过 */
async function uploadCoverFile(targetId: string): Promise<number> {
  const type = itemCoverType.value as 'image' | 'url' | 'html' | '';
  if (!type) {
    coverUpload.value = { status: 'idle', error: '' };
    return 0;
  }
  // image：上传暂存的原始 File（压缩在 `coverPayloadToFile` 里做）；url/html：字符串转对应文本文件
  const file = await coverPayloadToFile(type, type === 'image' ? (itemCoverFile.value ?? '') : itemCover.value);
  if (!file) {
    coverUpload.value = { status: 'idle', error: '' };
    return 0;
  }
  coverUpload.value = { status: 'uploading', error: '' };
  try {
    await uploadItemFile(targetId, 'cover', file, undefined, undefined, type);
    coverUpload.value = { status: 'done', error: '' };
    return 0;
  } catch (err) {
    const message = err instanceof Error ? err.message : '封面上传失败';
    coverUpload.value = { status: 'error', error: message };
    log.warn('封面上传失败', { message });
    return 1;
  }
}

async function submit(): Promise<void> {
  if (!canSubmit.value) {
    error.value = missingSlots.value.length
      ? `还缺必填内容：${missingSlots.value.join('、')}`
      : title.value.trim()
        ? '请先处理上面的提醒'
        : '还没填标题';
    return;
  }
  error.value = '';
  busy.value = true;

  stage.value = 'creating';
  try {
    // 新契约：表单数据全部映射进 blocks[] 提交。
    const blocks = buildBlockPayload();
    // 后端 visibility 闭集为 public / vip_only / admin_only；表单三档
    // 已按权益上限裁剪（visibilityOptions），直接随创建落库，不再绕道 publishItem。
    const payload: Parameters<typeof createItem>[0] = {
      templateCode: framework.value.code,
      title: title.value.trim(),
      summary: summary.value.trim(),
      collectionId: collectionId.value,
      tags: tags.value,
      visibility: visibility.value,
      // 封面显示位置随条目一起落库（图片型封面用；空串 = 居中）。类型显式判断，
      // 不再用 URL 正则嗅探：image/url 都是图片型，html 不应用位置
      coverPosition:
        itemCoverType.value === 'image' || itemCoverType.value === 'url'
          ? normalizeCoverPosition(itemCoverPosition.value)
          : '',
      blocks
    };
    publicId.value = await createItem(payload);
  } catch (err) {
    error.value = err instanceof Error ? err.message : '创建条目失败';
    stage.value = 'idle';
    busy.value = false;
    return;
  }

  stage.value = 'uploading';
  const targetId = publicId.value;
  const failedCount = targetId
    ? (await uploadStagedFiles(targetId, visibleStaged.value)) + (await uploadCoverFile(targetId))
    : 0;

  if (failedCount) {
    error.value = `${failedCount} 项没传成功 —— 条目已建好，可重试或到详情页补传`;
    stage.value = 'idle';
    busy.value = false;
    return;
  }

  stage.value = 'done';
  busy.value = false;
}

async function retryFailed(): Promise<void> {
  if (!publicId.value || busy.value) return;
  const failed = visibleStaged.value.filter(entry => entry.status === 'error');
  const coverFailed = coverUpload.value.status === 'error';
  if (!failed.length && !coverFailed) return;
  busy.value = true;
  stage.value = 'uploading';
  if (failed.length) await uploadStagedFiles(publicId.value, failed);
  if (coverFailed) await uploadCoverFile(publicId.value);
  const stillFailed =
    visibleStaged.value.some(entry => entry.status === 'error') || coverUpload.value.status === 'error';
  stage.value = stillFailed ? 'idle' : 'done';
  busy.value = false;
}

function resetForm(): void {
  title.value = '';
  summary.value = '';
  collectionId.value = null;
  tags.value = [];
  metaFieldValues.value = {};
  itemCover.value = '';
  itemCoverType.value = '';
  itemCoverFile.value = null;
  itemCoverPosition.value = '';
  coverUpload.value = { status: 'idle', error: '' };
  staged.value = [];
  slotRoles.value = {};
  applyTemplateDefaults(framework.value, true);
  publicId.value = null;
  stage.value = 'idle';
  error.value = '';
}

function openItem(): void {
  if (!publicId.value) return;
  void router.push({ name: 'item', params: { publicId: publicId.value } });
}

const blockEditCtx: BlockEditContext = {
  busy,
  immediate: false,
  loadBlockEditComponent,
  setSlotRole,
  roleError,
  pickFiles,
  removeFile
};

const ctx: CreateViewContext = {
  ...blockEditCtx,
  mode,
  setMode,
  dirName,
  dirCover,
  dirCoverFile,
  dirCoverPosition,
  dirDescription,
  dirSelectedIds,
  dirBusy,
  dirError,
  dirDone,
  createDirectory,
  collectionOptions,
  collectionError,
  templatesLoading,
  frameworkTemplates,
  selectedTemplateCode,
  framework,
  slots,
  selectFramework,
  missingSlots,
  goTemplates,
  canManageTemplates,
  blockUsable,
  blockGroups,
  metaFields,
  metaFieldValues,
  updateMetaField,
  itemCover,
  itemCoverType,
  itemCoverFile,
  itemCoverPosition,
  title,
  summary,
  collectionId,
  tags,
  visibility,
  visibilityOptions,
  error,
  canSubmit,
  warnings,
  phase,
  publicId,
  overallPercent,
  addTag,
  removeTag,
  copyKindPrompt,
  kindPromptCopied,
  kindPromptText,
  overrideKindPrompt,
  retryFailed,
  submit,
  resetForm,
  openItem
};

/**
 * 加载集合树（走共享 store；已加载过直接返回缓存）
 *
 * @param force 新建目录后强制重取
 * @returns 无
 */
async function loadCollections(force = false): Promise<void> {
  try {
    await collectionsStore.load(force);
  } catch (err) {
    collectionError.value = '集合没读到，暂时只能传成「未归类」';
    log.warn('集合树加载失败（下拉为空，不影响上传）', err);
  }
}

async function loadTemplates(presetCode?: string): Promise<void> {
  templatesLoading.value = true;
  try {
    // 模板清单走共享 store 缓存（首次加载后不再重复请求）；模板管理页写操作后已强制刷新
    await templateStore.load();
  } finally {
    templatesLoading.value = false;
  }

  const list = frameworkTemplates.value;
  const target = (presetCode && list.find(t => t.code === presetCode)) || list[0];
  if (target) {
    selectedTemplateCode.value = target.code;
    applyTemplateDefaults(target, true);
  }
}

onMounted(async () => {
  const raw = Array.isArray(route.query.collection) ? route.query.collection[0] : route.query.collection;
  const preset = Number(raw);
  if (Number.isInteger(preset) && preset > 0) collectionId.value = preset;

  const modeRaw = Array.isArray(route.query.mode) ? route.query.mode[0] : route.query.mode;
  if (modeRaw === 'directory') mode.value = 'directory';

  const tplRaw = Array.isArray(route.query.template) ? route.query.template[0] : route.query.template;
  applyTemplateDefaults(framework.value, true);

  await Promise.all([
    loadCollections(),
    loadTemplates(typeof tplRaw === 'string' ? tplRaw : undefined),
    // 积木库走共享 store 缓存（决定哪些积木编辑区可见；失败降级放行，不阻塞新建）
    blocksStore.load()
  ]);
});
</script>

<template>
  <ThemeView page="new" :device="device" :ctx="ctx" scope="inherit" />
</template>

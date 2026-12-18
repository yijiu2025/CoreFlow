/**
 * 上传 / 新建页面域声明（page: new）+ 「版式契约」
 *
 * 内容模板由后端 `/api/vault/v1/templates` 下发（DB 驱动：模板 = 类别 + 绑定积木 blocks）；
 * 槽位与动态字段由绑定积木的 fileSlots / fieldSchema 经 `template-view.ts` 派生，
 * 本页按派生结果渲染即可完成入库。
 *
 * 三层边界：容器取数 / 状态机 / 动作；本文件只声明字段与动作签名；版式只渲染 ctx。
 *
 * @author yijiu2025
 * @since 2026-12-07
 */
import type { ComputedRef, Ref } from 'vue';
import { defineThemePage } from 'skinsuite/vue';
import type {
  TemplateBlockCode,
  VaultTemplate,
  VaultTemplateMetaField,
  VaultTemplateSlot,
  VaultVisibility
} from '@/api/types';
import type { TemplateBlockMeta } from '@/utils/template-blocks';

/** 集合下拉项（`depth` 用于缩进） */
export interface CollectionOption {
  id: number;
  name: string;
  depth: number;
}

/** 槽位状态：`empty` 未选 → `ready` 待传 → `uploading` → `done` / `error` */
export type SlotStatus = 'empty' | 'ready' | 'uploading' | 'done' | 'error';

/** 一个槽位的运行时状态（静态定义来自 VaultTemplateSlot） */
export interface SlotState extends VaultTemplateSlot {
  fileName: string;
  sizeText: string;
  status: SlotStatus;
  /** 0-100 */
  progress: number;
  error: string;
}

/** 框架槽位之外的一行自由上传文件 */
export interface ExtraFileRow {
  id: number;
  fileName: string;
  sizeText: string;
  /** 落库 role（预设闭集或自定义标签） */
  role: string;
  status: SlotStatus;
  progress: number;
  error: string;
}

/** 同 role 多文件槽里的逐项视图（版式用它画可删除的条目） */
export interface SlotFileRow {
  index: number;
  name: string;
  sizeText: string;
}

/** 可从其它槽位 / 自由上传加入目标多文件槽的文件 */
export interface AddableSlotFile {
  id: string;
  source: 'slot' | 'extra';
  sourceKey: string;
  index: number;
  label: string;
  name: string;
  sizeText: string;
}

/** 一条规格速览指标（存 meta.specbar，4 条 = 原「4 个未知积木」） */
export interface SpecbarMetric {
  label: string;
  value: string;
}

/** 模板积木分组：按模板 blocks 编排，把该积木负责的槽位归在一起 */
export interface BlockGroup extends Omit<TemplateBlockMeta, 'code'> {
  /** 积木编码（内置布局六块 / 积木库任意已装积木） */
  code: string;
  enabled: boolean;
  order: number;
  /** 该积木负责的槽位（按槽位 key/role/ui 归属） */
  slots: SlotState[];
  /** 其它积木没认领的槽位（挂在概览组，避免丢数据） */
  unassigned?: boolean;
}

/** 上传 / 新建版式上下文 */
export interface CreateViewContext {
  /* ── 模式与路径 ───────────────────────────────────────────────────── */
  mode: Ref<'content' | 'directory'>;
  setMode: (mode: 'content' | 'directory') => void;
  dirName: Ref<string>;
  dirCover: Ref<string>;
  dirDescription: Ref<string>;
  dirSelectedIds: Ref<number[]>;
  dirBusy: Ref<boolean>;
  dirError: Ref<string>;
  dirDone: Ref<number | null>;
  createDirectory: () => Promise<void>;
  collectionOptions: ComputedRef<CollectionOption[]>;
  /** 集合树没读到的原因（空串 = 正常） */
  collectionError: Ref<string>;

  /* ── 内容模板：决定槽位、动态字段与默认预填 ───────────────────────── */
  templatesLoading: Ref<boolean>;
  frameworkTemplates: Ref<VaultTemplate[]>;
  selectedTemplateCode: Ref<string>;
  framework: ComputedRef<VaultTemplate>;
  slots: Ref<SlotState[]>;
  /** Markdown 槽位原文（slot.key → 文本），随条目元数据一起写 */
  slotContents: Ref<Record<string, string>>;
  patchSlotContent: (key: string, text: string) => void;
  /** 槽位积木的中文名（如 封面 / 源码 / Markdown 原文） */
  slotBlockLabel: (slot: SlotState) => string;
  /** 槽位展示控件中文名（如 图片 / 源码 / 视频） */
  slotUiLabel: (slot: SlotState) => string;
  /** 声明式优先：editor.fields[0].label 决定的按钮文案 */
  slotPickerLabel: (slot: SlotState) => string;
  /** 编辑 UI 声明的排版类（如 slot--horizontal / slot--grid），无声明时为空 */
  slotEditorClass: (slot: SlotState) => string;
  /** 该槽位是否允许同 role 传多个文件（editor.multiple） */
  slotIsMultiple: (slot: SlotState) => boolean;
  /** Markdown 编辑框行数（editor.minHeight 换算） */
  slotTextareaRows: (slot: SlotState) => number;
  /** Markdown 编辑框占位提示（editor.placeholder > slot.hint） */
  slotTextareaPlaceholder: (slot: SlotState) => string;
  /** 模板级自定义编辑 UI 的 sandbox iframe srcdoc（editorUi.codeHtml），空 = 不渲染 */
  customEditorSrc: Ref<string>;
  /** 自定义积木编辑面板运行错误（sandbox iframe 内错误上报） */
  customEditorError: Ref<string>;
  selectFramework: (code: string) => void;
  pickSlotFile: (slotKey: string, file: File) => void;
  clearSlotFile: (slotKey: string) => void;
  /** 多文件槽的逐项列表（单文件槽返回 0/1 项） */
  slotFileRows: (slot: SlotState) => SlotFileRow[];
  /** 删除某个槽位的第 index 个文件 */
  removeSlotFileAt: (slotKey: string, index: number) => void;
  /** 可从其它槽位 / 自由上传加入目标槽位的文件 */
  addableFiles: (excludeSlotKey: string) => AddableSlotFile[];
  /** 把选中的别处文件加入目标多文件槽（不移动原槽位） */
  addExistingFileToSlot: (slotKey: string, source: 'slot' | 'extra', sourceKey: string, index: number) => boolean;
  /** 文件集合变更计数（版式列表依赖它刷新） */
  fileRevision: Ref<number>;
  /** 必填但还没选文件的槽位名（空数组 = 可以提交） */
  missingSlots: ComputedRef<string[]>;
  goTemplates: () => void;

  /** 积木库级可用性：库里停用 / 删除的积木返回 false（对应编辑区整块消失）；库未加载时放行 */
  blockUsable: (code: string) => boolean;
  /** 按模板 blocks 编排的 6 积木分组（新建/编辑页按它分组收集数据） */
  blockGroups: ComputedRef<BlockGroup[]>;
  /** 规格速览 4 指标（meta.specbar），来自「规格速览积木」 */
  specbarMetrics: ComputedRef<SpecbarMetric[]>;
  updateSpecbarMetric: (index: number, patch: Partial<SpecbarMetric>) => void;
  /** 复刻提示词（meta.prompt），来自「提示词积木」 */
  promptText: ComputedRef<string>;
  updatePromptText: (text: string) => void;

  /* ── 积木动态表单字段（由绑定积木 fieldSchema 派生） ──────────────── */
  metaFields: ComputedRef<VaultTemplateMetaField[]>;
  metaFieldValues: Ref<Record<string, unknown>>;
  updateMetaField: (key: string, value: unknown) => void;

  /* ── 其他文件：模板槽位之外的自由上传 ─────────────────────────────── */
  extraFiles: Ref<ExtraFileRow[]>;
  /** role 下拉选项（容器从闭集生成，版式不认识 constants） */
  extraRoles: ReadonlyArray<{ value: string; label: string }>;
  addExtraFile: (file: File, role: string) => void;
  removeExtraFile: (id: number) => void;

  /* ── 元数据 ───────────────────────────────────────────────────────── */
  title: Ref<string>;
  summary: Ref<string>;
  collectionId: Ref<number | null>;
  tags: Ref<string[]>;
  /**
   * 可见性三档（后端枚举 public | vip_only | admin_only；历史 private 已废弃）
   *
   * 可选项按会话 `entitlement.maxVisibility` 上限裁剪，见 `visibilityOptions`。
   */
  visibility: Ref<VaultVisibility>;
  /** 当前会话可选的可见性档位（上限裁剪后） */
  visibilityOptions: ComputedRef<
    Array<{ value: VaultVisibility; label: string; short: string; hint: string; tone: 'public' | 'vip' | 'admin' }>
  >;

  /* ── 统一提交 ─────────────────────────────────────────────────────── */
  busy: Ref<boolean>;
  error: Ref<string>;
  /** 当前阶段文案（`待上传` / `正在创建元数据…` / `上传文件 2/3` / `已完成`） */
  phase: ComputedRef<string>;
  publicId: Ref<string | null>;
  overallPercent: ComputedRef<number>;
  canSubmit: ComputedRef<boolean>;
  /** 提交前提醒（不阻断，但必须让人看见） */
  warnings: ComputedRef<string[]>;

  addTag: (tag: string) => void;
  removeTag: (tag: string) => void;
  copyKindPrompt: () => Promise<void>;
  kindPromptCopied: Ref<boolean>;
  kindPromptText: ComputedRef<string>;
  /** 重传失败的槽位（条目已建好才能重试） */
  retryFailed: () => Promise<void>;
  submit: () => Promise<void>;
  resetForm: () => void;
  openItem: () => void;
}

/** 页面域声明 */
defineThemePage({ page: 'new' });

/**
 * 模板管理页面域声明（page: templates）+ 「版式契约」
 *
 * 声明内容模板管理的容器上下文：展示内置文件模板与运行期自定义模板、
 * 一键按模板去新建内容、导入导出单文件 `.template.json`、可视化/JSON 双模编辑。
 *
 * 配色沿用壳页 `library`（`scope="inherit"`），不单独建 colors 目录。
 *
 * @author yijiu2025
 * @since 2026-12-11
 */
import type { Component, ComputedRef, Ref } from 'vue';
import { defineThemePage } from 'skinsuite/vue';
import type { VaultBlock, VaultTemplate } from '@/api/types';

export interface OptionItem {
  value: string;
  label: string;
  hint?: string;
}

/** 积木选项：选中 role 即带出文件格式与展示控件 */
export interface RoleBlockOption {
  value: string;
  label: string;
  hint: string;
  accept: string;
  ui: string;
  group: string;
}

/** 积木分组（编辑器下拉按此分组） */
export interface RoleGroupOption {
  id: string;
  name: string;
  blocks: readonly RoleBlockOption[];
}

export interface TemplatesViewContext {
  templates: ComputedRef<VaultTemplate[]>;
  loading: Ref<boolean>;
  error: Ref<string>;
  canManage: ComputedRef<boolean>;
  showDisabled: Ref<boolean>;
  keyword: Ref<string>;
  /** 服务端分页状态（1-based） */
  page: Ref<number>;
  pageSize: Ref<number>;
  total: Ref<number>;
  totalPages: Ref<number>;
  gotoPage: (n: number) => void;

  roleOptions: readonly OptionItem[];
  /** 按分组的 role 积木（模板编辑页「选积木」用） */
  roleGroups: readonly RoleGroupOption[];
  /** Markdown 原文积木（type=markdown 时固定） */
  markdownBlock: RoleBlockOption;
  /** 自定义 role 积木（默认按图片处理） */
  customBlock: RoleBlockOption;
  detailSectionOptions: readonly OptionItem[];

  busyCode: Ref<string>;
  notice: Ref<string>;

  /* ── 积木库 ──────────────────────────────────────────────────────────── */
  /** 积木清单（内置 + 自定义），受「显示已停用」筛选 */
  blocks: ComputedRef<VaultBlock[]>;
  /** 全库积木（含停用），用于启用率统计，与「显示已停用」筛选无关 */
  allBlocks: Ref<VaultBlock[]>;
  /** 是否可以管理积木（vault_admin） */
  canManageBlocks: ComputedRef<boolean>;
  /** 正在操作的积木编码（loading 用） */
  blockBusyCode: Ref<string>;
  showDisabledBlocks: Ref<boolean>;

  blockEditorOpen: Ref<boolean>;
  blockEditorMode: Ref<'create' | 'edit'>;
  /** 积木编辑草稿 */
  blockDraft: Ref<VaultBlock>;
  blockSaving: Ref<boolean>;
  blockError: Ref<string>;

  reloadBlocks: () => Promise<void>;
  openBlockEdit: (block: VaultBlock) => void;
  closeBlockEditor: () => void;
  saveBlockEditor: () => Promise<void>;
  installBlock: (block: VaultBlock) => Promise<void>;
  toggleBlockEnabled: (block: VaultBlock) => Promise<void>;
  removeBlock: (block: VaultBlock) => Promise<void>;

  /* ── 积木预览（假数据，不写库） ───────────────────────────────────── */
  blockPreviewOpen: Ref<boolean>;
  blockPreviewMode: Ref<'display' | 'editor'>;
  blockPreviewBlock: Ref<VaultBlock | null>;
  /** 预览 iframe srcdoc（显示效果 / 编辑控件，由 mode 切换） */
  blockPreviewSrc: ComputedRef<string>;
  /** 假数据原文（折叠展示，便于确认注入内容） */
  blockPreviewDataJson: ComputedRef<string>;
  /** 有 Vue 组件的积木：预览直接渲染真实组件 */
  blockPreviewHasVue: ComputedRef<boolean>;
  blockPreviewComponent: ComputedRef<Component | null>;
  blockPreviewFiles: ComputedRef<Array<Record<string, unknown>>>;
  blockPreviewConfig: ComputedRef<Record<string, unknown>>;
  openBlockPreview: (block: VaultBlock, mode?: 'display' | 'editor') => void;
  closeBlockPreview: () => void;

  /* ── 模板编辑弹窗 ───────────────────────────────────────────────────── */
  editorOpen: Ref<boolean>;
  editorMode: Ref<'create' | 'edit'>;
  editorDraft: Ref<VaultTemplate>;
  editorJson: Ref<string>;
  editorTab: Ref<'visual' | 'json'>;
  editorSaving: Ref<boolean>;
  editorError: Ref<string>;

  /** 模板展示页预览开关（组件树渲染，不再用 iframe srcdoc） */
  tplPreviewOpen: Ref<boolean>;
  openTemplatePreview: () => void;
  closeTemplatePreview: () => void;

  reload: () => Promise<void>;
  useTemplate: (code: string) => void;
  exportTemplate: (tpl: VaultTemplate) => void;
  openCreate: () => void;
  openEdit: (tpl: VaultTemplate) => void;
  openDuplicate: (tpl: VaultTemplate) => void;
  closeEditor: () => void;
  switchEditorTab: (tab: 'visual' | 'json') => void;
  saveEditor: () => Promise<void>;
  importFromJsonText: (rawText: string, allowOverwrite: boolean) => Promise<boolean>;
  toggleEnabled: (tpl: VaultTemplate) => Promise<void>;
  removeOrRevert: (tpl: VaultTemplate) => Promise<void>;
}

defineThemePage({ page: 'templates' });

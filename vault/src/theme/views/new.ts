/**
 * 上传 / 新建页面域声明（page: new）+ 「版式契约」
 *
 * 内容模板由后端 `/api/vault/v1/templates` 下发（DB 驱动：模板 = 类别 + 绑定积木 blocks）；
 * 槽位与动态字段由绑定积木的 fileSlots / fieldSchema 经 `template-view.ts` 派生，
 * 新建页按模板绑定的积木分组，每块积木用组件包自带的编辑组件（`blocks/<code>/edit.vue`）
 * 负责自己的填写 / 上传界面，不再有通用的「填充内容」区。
 *
 * 文件上传走「先填 role（如：左视图）→ 选文件 → 自动识别名称/大小/类型/修改时间」，
 * 选中的文件先暂存（`immediate=false`），点提交建好条目后按每行的 role 上传。
 *
 * 三层边界：容器取数 / 状态机 / 动作；本文件只声明字段与动作签名；版式只渲染 ctx。
 *
 * @author yijiu2025
 * @since 2026-12-07
 */
import type { ComputedRef, Ref } from 'vue';
import { defineThemePage } from 'skinsuite/vue';
import type { VaultTemplate, VaultTemplateMetaField, VaultVisibility } from '@/api/types';
import type { BlockEditContext, BlockEditSlot, BlockGroup } from '@/theme/views/block-edit';

export type {
  BlockEditContext,
  BlockEditFile,
  BlockEditFileStatus,
  BlockEditSlot,
  BlockGroup
} from '@/theme/views/block-edit';

/** 集合下拉项（`depth` 用于缩进） */
export interface CollectionOption {
  id: number;
  name: string;
  depth: number;
}

/** 上传 / 新建版式上下文 */
export interface CreateViewContext extends BlockEditContext {
  /* ── 模式与路径 ───────────────────────────────────────────────────── */
  mode: Ref<'content' | 'directory'>;
  setMode: (mode: 'content' | 'directory') => void;
  dirName: Ref<string>;
  dirCover: Ref<string>;
  /**
   * 目录封面的上传图片暂存（type=image 时；非空表示封面走文件链路）
   * File 不进深层响应式（压缩产物，提交建目录后由容器 multipart 上传）。
   */
  dirCoverFile: Ref<File | null>;
  /** 目录封面显示位置（CSS `object-position`；仅图片型封面生效，空 = 居中） */
  dirCoverPosition: Ref<string>;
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
  /** 当前模板派生出的文件槽位（含全局 role 输入值与已选文件，供计数 / 校验用） */
  slots: ComputedRef<BlockEditSlot[]>;
  selectFramework: (code: string) => void;
  /** 必填但还没选文件的槽位名（空数组 = 可以提交） */
  missingSlots: ComputedRef<string[]>;
  goTemplates: () => void;
  /** 能否进入模板管理（template:write 或创作者 item:write） */
  canManageTemplates: ComputedRef<boolean>;

  /** 积木库级可用性：库里停用 / 删除的积木返回 false（对应编辑区整块消失）；库未加载时放行 */
  blockUsable: (code: string) => boolean;
  /** 按模板 blocks 编排的积木分组（新建页按它分组收集数据） */
  blockGroups: ComputedRef<BlockGroup[]>;

  /* ── 积木动态表单字段（由绑定积木 fieldSchema 派生） ──────────────── */
  metaFields: ComputedRef<VaultTemplateMetaField[]>;
  metaFieldValues: Ref<Record<string, unknown>>;
  updateMetaField: (key: string, value: unknown) => void;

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

  /* ── 封面（新建阶段只暂存，建好条目后按 role 上传） ──────────────── */
  /** 条目封面值（库页入口卡片，role = cover；HTML 片段或图片 URL；上传图片时为空串） */
  itemCover: Ref<string>;
  /** 条目封面的显式类型（弹窗保存时确定：image/url/html；空 = 未设置） */
  itemCoverType: Ref<string>;
  /** 上传图片的原始 File（type=image 时暂存，提交时二进制上传；其余类型为 null） */
  itemCoverFile: Ref<File | null>;
  /** 条目封面显示位置（CSS `object-position`；仅图片型封面生效，空 = 居中） */
  itemCoverPosition: Ref<string>;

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
  /**
   * 覆盖当前模板的 AI 提示词（编辑态保存）
   *
   * 提示词唯一来源是模板 `aiPrompt`；这里只覆盖**本次会话的草稿**（页面内存），
   * 不回写模板 —— 模板提示词的正版编辑入口在模板管理页。
   */
  overrideKindPrompt: (text: string) => void;
  /** 重传失败的文件（条目已建好才能重试） */
  retryFailed: () => Promise<void>;
  submit: () => Promise<void>;
  resetForm: () => void;
  openItem: () => void;
}

/** 页面域声明 */
defineThemePage({ page: 'new' });

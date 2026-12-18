/**
 * 藏宝阁接口契约（前端侧类型）
 *
 * 2026-12-13 新 DB 契约：
 *   · 类别 = 模板（template_id / templateCode），kind / meta / slotContents 已从接口删除；
 *   · 积木数据 = blocks:[{blockCode, other, files}]，other 由积木 field_schema 校验；
 *   · 积木定义（含 UI）来自 DB + 前端注册表，不再有 manifest / installed 概念。
 *
 * 命名约定：
 *   · `XxxRecord` = 后端原样下发的记录；
 *   · `VaultTemplate` / `VaultBlock` = 经 `api/vault.ts` 适配后的**前端视图模型**，
 *     其中的 slots / metaFields / editorUi / ui / renderer 等字段均由积木注册表
 *     与 field_schema / fileSlots 派生，不是后端字段，仅供既有版式渲染使用。
 *
 * @author yijiu2025
 * @since 2026-12-07（重构 2026-12-13）
 */

/* ── 闭集 ────────────────────────────────────────────────────────────── */

/** 条目可见性（IAM 会员等级分层） */
export type VaultVisibility = 'public' | 'vip_only' | 'admin_only';
/** 模板可见性（模板身份信息，与条目可见性不同口径） */
export type TemplateVisibility = 'private' | 'unlisted' | 'public';

/* ── 条目 ────────────────────────────────────────────────────────────── */

/** 积木位的文件引用：url 由服务端生成，客户端只能传 role/slot/index/name/mime/size/sha256 */
export interface VaultBlockFileRef {
  slot?: string;
  role: string;
  index?: number;
  name?: string;
  mime?: string;
  size?: number;
  sha256?: string;
  url?: string;
}

/** 条目详情里的一个积木位数据 */
export interface VaultBlockData {
  code: string;
  name: string;
  other: Record<string, unknown>;
  files: VaultBlockFileRef[];
}

/** 条目摘要（列表 / 卡片用） */
export interface VaultItemSummary {
  publicId: string;
  /** 模板即类别：类别唯一来源是模板主键 */
  templateId: number | null;
  title: string;
  summary: string;
  tags: string[];
  collectionId: number | null;
  visibility: VaultVisibility | string;
  /** 创作者（审计/署名；资产归属是平台超管，不在条目上暴露） */
  creatorId: number | null;
  fileCount?: number;
  totalBytes?: number;
  accessCount?: number;
  /** 搜索结果标记：当前用户是否 creator */
  mine?: boolean;
  /** 条目已挂文件的 role 去重列表（search / manifest 由服务端批量汇总下发；列表卡片选封面用） */
  roles?: string[];
  /** cover 文件是否为自包含 HTML（search / manifest 下发；库页卡片选 iframe 还是 img） */
  coverIsHtml?: boolean;
  updatedAt?: string;
  createdAt?: string;
}

/** 一个文件（详情页文件清单） */
export interface VaultFile extends VaultBlockFileRef {
  index: number;
  name: string;
  mime: string;
  size: number;
  width?: number | null;
  height?: number | null;
  updatedAt?: string;
}

/** 条目详情 */
export interface VaultItem extends VaultItemSummary {
  files: VaultFile[];
  /** 积木位数据（blocks[] 替代旧 meta / slotContents） */
  blocks: VaultBlockData[];
  collection?: { id: number; name: string; depth: number } | null;
  /** 权限标记由服务端计算下发，前端不自行推断 */
  isCreator?: boolean;
  isAdmin?: boolean;
  canEdit?: boolean;
  canDelete?: boolean;
}

/** 建条目的入参（`POST /items`） */
export interface CreateItemPayload {
  templateCode: string;
  title: string;
  summary?: string;
  collectionId?: number | null;
  tags?: string[];
  /** 条目可见性（三档：public / vip_only / admin_only）；历史 'private' 后端已废弃，传必 400 */
  visibility?: VaultVisibility;
  blocks?: Array<{ blockCode: string; other?: Record<string, unknown>; files?: VaultBlockFileRef[] }>;
}

/** 改条目的入参（`PATCH /items/:publicId`；模板不可改） */
export type UpdateItemPayload = Partial<Omit<CreateItemPayload, 'templateCode'>>;

/* ── 集合 ────────────────────────────────────────────────────────────── */

export interface VaultCollection {
  id: number;
  parentId: number | null;
  name: string;
  description?: string;
  cover?: string;
  docMd?: string;
  depth: number;
  sortOrder: number;
  itemCount?: number;
  children?: VaultCollection[];
}

/** `GET /catalog`：库里有什么 */
export interface VaultCatalogTemplate {
  id: number;
  code: string;
  category: string;
  name: string;
  count: number;
}

export interface VaultCatalog {
  /** 模板即类别：每个启用模板一行（含 0 计数） */
  templates: VaultCatalogTemplate[];
  collections: VaultCollection[];
  /** 标签云（快照按会话可见档位预聚合，按使用次数降序） */
  tags: Array<{ tag: string; count: number }>;
  totals?: { items?: number; unfiled?: number };
}

export interface VaultSearchResult {
  items: VaultItemSummary[];
  total: number;
  page: number;
  pageSize: number;
}

export interface VaultSearchParams {
  q?: string;
  /** 多选模板 id（后端约定逗号分隔） */
  templateId?: number[];
  collection?: number | number[] | 'none' | null;
  tags?: string[];
  visibility?: VaultVisibility;
  /** `mine=1` 只看自己创建的条目 */
  mine?: boolean;
  sort?: 'featured' | 'recent';
  page?: number;
  pageSize?: number;
}

/* ── taxonomy（v2：只有 role 闭集，类别走 /templates） ─────────────── */

export interface VaultTaxonomy {
  version: string;
  axes: { collection: string; tags: string; category: string };
  roles: Array<{ key: string; label: string; group: string; allowedMime: string[] }>;
  varsContract: { where: string; types: string[]; rules: string[] };
  writeFlow: { steps: string[]; notes: string[] };
  templatesEndpoint: string;
  blocksEndpoint: string;
  limits: {
    maxFileSize: number;
    collectionDepth: number;
    publicIdLength: number;
    maxBlockKeys?: number;
    maxStringLength?: number;
    maxArrayItems?: number;
    maxNestingDepth?: number;
  };
}

/* ── 积木 ────────────────────────────────────────────────────────────── */

/** 积木字段契约（`vault_blocks.field_schema`） */
export interface VaultFieldSchema {
  key: string;
  type:
    | 'string'
    | 'text'
    | 'number'
    | 'boolean'
    | 'color'
    | 'enum'
    | 'array'
    | 'object'
    | 'json'
    | 'markdown'
    | 'file'
    | string;
  label?: string;
  hint?: string;
  required?: boolean;
  itemType?: string;
  values?: string[];
  searchable?: boolean;
}

/** 积木文件槽位（`vault_blocks.file_slots`）—— 即「文件角色」：role 是上传寻址键，mimes 是允许类型 */
export interface VaultFileSlot {
  slot: string;
  /** 文件角色标识（上传时的 role 值，如 doc / attachment） */
  role?: string;
  /** 显示名称 */
  label?: string;
  /** 允许的 MIME 白名单（服务端嗅探后判定） */
  mimes?: string[];
  accept: string;
  multiple: boolean;
  required: boolean;
}

/** 后端下发的积木记录（纯配置，无 UI 字段） */
export interface VaultBlockRecord {
  id: number;
  dbId: number;
  code: string;
  name: string;
  description: string;
  groupId: string;
  fieldSchema: VaultFieldSchema[];
  fileSlots: VaultFileSlot[];
  specPrompt: string;
  sampleValues: Record<string, unknown> | null;
  version: number;
  protocol: number;
  enabled: boolean;
  sortOrder: number;
  source: 'builtin' | 'custom';
  /** 后端推导：deletedAt == null 即已安装；卸载后的内置积木会带 installed=false 返回 */
  installed?: boolean;
  deletedAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

/** 前端展示控件闭集（注册表提供，不落 DB） */
export type VaultSlotUi =
  | 'image'
  | 'code'
  | 'video'
  | 'audio'
  | 'model3d'
  | 'document'
  | 'any'
  | 'markdown'
  | 'spec'
  | 'overview'
  | 'specbar'
  | 'prompt'
  | 'meta'
  | 'files';
/** 详情页渲染器闭集（注册表提供，不落 DB） */
export type VaultBlockRenderer =
  | 'gallery'
  | 'iframe'
  | 'video'
  | 'audio'
  | 'model3d'
  | 'document'
  | 'markdown'
  | 'files'
  | 'custom'
  | 'spec'
  | 'overview'
  | 'specbar'
  | 'prompt'
  | 'meta';

/** 积木视图 = DB 记录 + 前端注册表派生的 UI 元数据 */
export interface VaultBlock extends VaultBlockRecord {
  /** 由 fileSlots / 注册表派生，兼容既有版式读取 */
  accept: string;
  ui: VaultSlotUi;
  renderer: VaultBlockRenderer;
  editor: Record<string, unknown> | null;
  display: Record<string, unknown> | null;
  codeHtml: string;
  displayHtml?: string;
  /** 兼容别名：等于 specPrompt */
  prompt?: string;
  installed: boolean;
}

export interface VaultBlocksResult {
  blocks: VaultBlock[];
  canManage: boolean;
}

/** 新建 / 更新积木的入参（新契约：UI 字段不落库） */
export type UpsertBlockPayload = Partial<
  Pick<
    VaultBlockRecord,
    | 'code'
    | 'name'
    | 'description'
    | 'groupId'
    | 'fieldSchema'
    | 'fileSlots'
    | 'specPrompt'
    | 'sampleValues'
    | 'version'
    | 'protocol'
    | 'enabled'
    | 'sortOrder'
  >
>;

export interface VaultBlockDeleteResult {
  action: 'deleted' | 'uninstalled';
  code: string;
}

/* ── 模板 ────────────────────────────────────────────────────────────── */

/** 模板绑定的一个积木位（前端编辑器内部统一归一为 code/order；后端存取用 blockCode/sortOrder） */
export interface VaultTemplateBlock {
  id?: number;
  blockCode: string;
  /** 兼容别名：= blockCode（由 normalizeDraftBlocks 从后端响应补齐） */
  code: string;
  name?: string;
  sortOrder: number;
  /** 兼容别名：= sortOrder */
  order: number;
  enabled: boolean;
  config?: Record<string, unknown>;
  fieldSchema?: VaultFieldSchema[];
  fileSlots?: VaultFileSlot[];
  specPrompt?: string;
  /** 兼容旧导出/预览读取：模板位不带契约样例时为 undefined */
  sampleValues?: Record<string, unknown> | null;
}

/** 后端下发的模板记录 */
export interface VaultTemplateRecord {
  id?: number;
  code: string;
  category: string;
  name: string;
  description: string;
  tags: string[];
  version: string;
  visibility: TemplateVisibility;
  aiPrompt: string;
  enabled: boolean;
  sortOrder: number;
  blocks: VaultTemplateBlock[];
  source?: string;
  createdAt?: string;
  updatedAt?: string;
}

/* 以下是 UI 版式使用的派生视图类型：由 template-view.ts 从 blocks 展开，不落库。 */

export type TemplateBlockCode =
  'layout-overview' | 'layout-specbar' | 'layout-structure' | 'layout-prompt' | 'layout-files' | 'layout-meta';

export interface VaultTemplateOnPickRule {
  whenExt: string[];
  setMeta: Record<string, unknown>;
}

export interface VaultTemplateSlot {
  key: string;
  label: string;
  role: string;
  type?: 'file' | 'markdown';
  ui?: VaultSlotUi;
  block?: string;
  editor?: Record<string, unknown>;
  display?: Record<string, unknown>;
  accept: string;
  required: boolean;
  hint: string;
  onPick?: VaultTemplateOnPickRule[];
}

export type VaultMetaFieldType = 'string' | 'number' | 'boolean' | 'color' | 'enum' | 'array' | 'object';

export interface VaultTemplateMetaField {
  key: string;
  label: string;
  type: VaultMetaFieldType;
  required?: boolean;
  default?: unknown;
  hint?: string;
  placeholder?: string;
  values?: string[];
}

export interface VaultUiConfig {
  layout?: string;
  theme?: string;
  renderer?: string;
  codeHtml?: string;
  options?: Record<string, unknown>;
}

export interface VaultTemplate extends VaultTemplateRecord {
  /** 派生：由绑定积木的 fileSlots / fieldSchema 展开成版式可消费的槽位 */
  slots: VaultTemplateSlot[];
  /** 派生：由 fieldSchema 展开成动态表单字段 */
  metaFields: VaultTemplateMetaField[];
  /** 派生：模板标签 / 可见性 / 各积木 sampleValues 合成的新建预填 */
  defaults: { tags: string[]; visibility: TemplateVisibility; meta: Record<string, unknown> };
  /** 派生：详情页展示分区（由绑定积木 code 推导） */
  detailSections: string[];
  /** 派生：前端积木注册表提供的 sandbox 编辑片段 */
  editorUi?: VaultUiConfig | null;
  displayUi?: VaultUiConfig | null;
  overridden?: boolean;
  fileName?: string;
}

export interface VaultTemplatesResult {
  templates: VaultTemplate[];
  canManage: boolean;
  /** 服务端版本指纹：下次请求带上它，未变更时服务端不下发模板数组 */
  rev: string;
  /** true = 版本未变，templates 为空数组，调用方应沿用本地缓存 */
  unchanged: boolean;
  /** 分页信息（templates 为当前页数据） */
  pagination?: {
    total?: number;
    page?: number;
    pageSize?: number;
    totalPages?: number;
  };
}

export type UpsertTemplatePayload = Partial<
  Pick<
    VaultTemplateRecord,
    | 'code'
    | 'category'
    | 'name'
    | 'description'
    | 'tags'
    | 'version'
    | 'visibility'
    | 'aiPrompt'
    | 'enabled'
    | 'sortOrder'
  >
> & {
  /** 可视化编辑器提交的是带 slots/metaFields 的视图，API 层会转成新契约 blocks */
  slots?: VaultTemplateSlot[];
  metaFields?: VaultTemplateMetaField[];
  defaults?: VaultTemplate['defaults'];
  detailSections?: string[];
  editorUi?: VaultUiConfig | null;
  displayUi?: VaultUiConfig | null;
  blocks?: Array<
    | VaultTemplateBlock
    | { blockCode: string; sortOrder?: number; enabled?: boolean; config?: Record<string, unknown> }
    | { code: string; enabled?: boolean; order?: number; sortOrder?: number; config?: Record<string, unknown> }
  >;
};

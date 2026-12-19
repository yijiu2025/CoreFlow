/**
 * 藏宝阁接口契约（前端侧类型）
 *
 * 2026-12-13 新 DB 契约：
 *   · 类别 = 模板（template_id / templateCode）；条目只认 blocks:[{blockCode, other, files}]
 *   · 积木定义（数据契约）来自 DB，UI 元数据归前端组件目录（src/blocks/），不落 DB
 *
 * 命名约定：
 *   · `XxxRecord` = 后端原样下发的记录；
 *   · `VaultTemplate` / `VaultBlock` = 经 `api/vault.ts` 适配后的**前端视图模型**，
 *     其中的 slots / metaFields / defaults / ui / renderer 等字段均由积木目录
 *     与 fieldSchema / fileSlots 派生，不是后端字段，仅供版式渲染使用。
 *
 * @author yijiu2025
 * @since 2026-12-07（重构 2026-12-13）
 */

/* ── 闭集 ────────────────────────────────────────────────────────────── */

/** 条目可见性（IAM 会员等级分层）：public / vip_only / admin_only */
export type VaultVisibility = 'public' | 'vip_only' | 'admin_only';
/** 模板可见性（与条目同口径三档；新建条目时作为默认值） */
export type TemplateVisibility = VaultVisibility;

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

/**
 * 检索摘要 · 列表卡片封面
 *
 * 服务端按 `cover > preview > thumb` 优先级选出唯一封面角色，并用该 role 的
 * 第 0 张文件（卡片实际渲染的那张）判定形态 —— 前端不再各自维护
 * 一份优先级与 `roles` 列表。
 */
export interface VaultItemCover {
  /** 选中的封面角色（`cover` / `preview` / `thumb`） */
  role: string;
  /**
   * 封面类型（服务端 `cover_type` 显式下发；旧服务端未下发时为空串，前端按
   * `url` 兜底渲染）：
   *   · `image` → `<img src={url}>`（url 为同源文件流地址）；
   *   · `url`   → `<img src={url}>`（url 为外链图片地址）；
   *   · `html`  → iframe 渲染；
   *   · `''`    → 未设置/无法识别（渲染默认占位）。
   */
  type: string;
  /**
   * 图片形态封面的地址：
   *   · 外链图片 URL（`text/uri-list` / `.url`）→ 原始 http(s) 地址（前端直接 `<img src>`）；
   *   · 普通图片文件 → 同源文件流地址（`/api/vault/v1/items/…/files/{role}`）；
   *   · HTML 封面（`type='html'`）或无效 URL → `null`。
   * 旧服务端未下发该字段时按 `null` 处理，前端回退 `fileUrl(publicId, role)`。
   */
  url: string | null;
  /**
   * 封面显示位置（CSS `object-position`，如 `"50% 50%"`）：图片型封面在容器里被
   * `object-fit: cover` 裁剪时保留的主体位置。仅图片型封面有意义（HTML 封面不应用）。
   * 旧服务端未下发时缺省 `"50% 50%"`。
   */
  position?: string;
}

/**
 * 条目摘要（GET /search 列表卡片用）
 *
 * 只含卡片实际渲染的字段：列表信息（publicId/templateId/title/summary/tags/
 * collectionId/visibility/fileCount/updatedAt）+ `mine`（`?mine=1` 外部调用方核对
 * 归属）+ `cover`（服务端算好的卡片封面）。
 * `creatorId` / `accessCount` / `totalBytes` / `createdAt` 属详情口径，改由
 * `VaultItem` 声明，不在每页 24 条的列表响应里重复。
 */
export interface VaultItemSummary {
  publicId: string;
  /** 模板即类别：类别唯一来源是模板主键 */
  templateId: number | null;
  title: string;
  summary: string;
  tags: string[];
  collectionId: number | null;
  visibility: VaultVisibility | string;
  fileCount: number;
  /** 搜索结果标记：当前用户是否 creator */
  mine?: boolean;
  /** 列表卡片封面（服务端按 cover > preview > thumb 算好；无可用封面为 null） */
  cover?: VaultItemCover | null;
  updatedAt?: string;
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

/** 条目详情权限标记（服务端计算下发，前端只渲染、不自行推断） */
/**
 * 条目级最小对象归属判据（服务端算，方案 C）
 *
 * `owned` = 当前查看者被该条目归属覆盖（创作者本人，或管理员放行；无 creator 资产仅管理员）。
 * 能力（能不能改 / 删 / 上传）由 `/permissions` 扁平码表决定，前端用 `hasPermission(code)`
 * 与 `owned` 组合做显隐；真判权始终在后端 service（`canWrite` / `canDelete`）。
 */
export interface VaultItemPermissions {
  owned?: boolean;
}

/** 条目详情（GET / POST / PATCH / publish 统一返回 `{ item }`；files/blocks/collection/permissions 均在 item 内） */
export interface VaultItem extends Omit<VaultItemSummary, 'mine' | 'cover'> {
  /** 创作者（审计/署名；资产归属是平台超管，不在条目上暴露） */
  creatorId: number | null;
  /** 封面显示位置（CSS object-position，如 `"50% 50%"`；空 = 居中） */
  coverPosition?: string;
  /** 封面类型（image=图片文件 / url=图片外链 / html=自包含 HTML；空 = 未设置） */
  coverType?: string;
  totalBytes: number;
  accessCount: number;
  createdAt?: string;
  /** 条目级文件视图（`vault_files`）；与 `blocks[].files`（槽位引用）不同源，勿混用 */
  files: VaultFile[];
  /** 积木位数据（blocks[] 是条目内容唯一载体）；每项的 files 是槽位引用 */
  blocks: VaultBlockData[];
  /** 所属集合摘要 */
  collection?: { id: number; name: string; depth: number } | null;
  /** 最小对象归属判据（详情/写入端点下发；能力码由 /permissions 下发，前端组合显隐） */
  permissions?: VaultItemPermissions;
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
  /** 封面显示位置（CSS object-position，如 `"50% 50%"`；空串 = 居中） */
  coverPosition?: string;
  /** 封面类型（image=图片文件 / url=图片外链 / html=自包含 HTML；空 = 未设置） */
  coverType?: string;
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
  /** 封面类型（image=图片文件 / url=图片外链 / html=自包含 HTML；空 = 未设置） */
  coverType?: string;
  /** 封面显示位置（CSS object-position，如 `"50% 50%"`；空 = 居中） */
  coverPosition?: string;
  docMd?: string;
  depth: number;
  sortOrder: number;
  itemCount?: number;
  children?: VaultCollection[];
}

/** `GET /catalog`：只返回当前会话档位的状态统计（模板走 `/templates`，集合树走 `/collections`） */
export interface VaultCatalog {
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

/* ── taxonomy（v2：roles 由积木 fileSlots 聚合，类别走 /templates） ───── */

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
  /** array 专用：元素上限 */
  maxItems?: number;
  /** array + itemType=object 专用：元素列结构 */
  fields?: Array<{ key: string; label?: string; multiline?: boolean }>;
  placeholder?: string;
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
  /** true = 上传时可自填命名合法的 role（如「左视图」），仍按槽位 mimes 校验 */
  allowCustomRoles?: boolean;
}

/**
 * 后端下发的积木记录（纯配置，无 UI 字段）
 *
 * 审计/内部主键列（`dbId` / `createdAt` / `updatedAt`）已从 API 视图裁掉：
 * 前端只用业务契约字段 + `installed`。
 */
export interface VaultBlockRecord {
  id?: number;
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
}

/** 前端展示控件闭集（注册表提供，不落 DB） */
export type VaultSlotUi = 'image' | 'code' | 'video' | 'audio' | 'model3d' | 'document' | 'any' | 'files';
/** 详情页渲染器闭集（注册表提供，不落 DB） */
export type VaultBlockRenderer = 'gallery' | 'iframe' | 'video' | 'audio' | 'model3d' | 'document' | 'files' | 'custom';

/** 积木视图 = DB 记录 + 前端注册表派生的 UI 元数据 */
export interface VaultBlock extends VaultBlockRecord {
  /** 由 fileSlots / 注册表派生，兼容既有版式读取 */
  accept: string;
  ui: VaultSlotUi;
  renderer: VaultBlockRenderer;
  editor: Record<string, unknown> | null;
  display: Record<string, unknown> | null;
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
}

/* 以下是 UI 版式使用的派生视图类型：由 template-view.ts 从 blocks 展开，不落库。 */

export interface VaultTemplateSlot {
  key: string;
  label: string;
  role: string;
  type?: 'file';
  ui?: VaultSlotUi;
  block?: string;
  editor?: Record<string, unknown>;
  display?: Record<string, unknown>;
  accept: string;
  required: boolean;
  hint: string;
  /** true = 上传时可自填命名合法的 role（由积木 fileSlots.allowCustomRoles 派生） */
  allowCustomRoles?: boolean;
}

export type VaultMetaFieldType = 'string' | 'text' | 'number' | 'boolean' | 'color' | 'enum' | 'array' | 'object';

export interface VaultTemplateMetaField {
  key: string;
  label: string;
  type: VaultMetaFieldType;
  required?: boolean;
  default?: unknown;
  hint?: string;
  placeholder?: string;
  values?: string[];
  /** array 专用：元素类型（object 时表单渲染为对象列表编辑器） */
  itemType?: string;
  /** array 专用：元素上限 */
  maxItems?: number;
  /** array + itemType=object 专用：元素列结构（缺省回落 title/prompt/hint 惯例） */
  fields?: Array<{ key: string; label?: string; multiline?: boolean }>;
}

export interface VaultTemplate extends VaultTemplateRecord {
  /** 派生：由绑定积木的 fileSlots 展开成版式可消费的文件槽位 */
  slots: VaultTemplateSlot[];
  /** 派生：由 fieldSchema 展开成动态表单字段（含 markdown/text 文本字段） */
  metaFields: VaultTemplateMetaField[];
  /** 派生：模板标签 / 可见性 / 各积木 sampleValues 合成的新建预填 */
  defaults: { tags: string[]; visibility: TemplateVisibility; meta: Record<string, unknown> };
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
  /** 模板绑定的积木位（新契约唯一来源） */
  blocks?: Array<
    | VaultTemplateBlock
    | { blockCode: string; sortOrder?: number; enabled?: boolean; config?: Record<string, unknown> }
    | { code: string; enabled?: boolean; order?: number; sortOrder?: number; config?: Record<string, unknown> }
  >;
};

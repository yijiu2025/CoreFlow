/**
 * 藏宝阁接口契约（前端侧类型）
 *
 * 来源是 `src/app/vault/docs/architecture.md` §2 / §5 —— 后端尚未落地，这里按文档
 * 写死字段名，后端实现时必须逐字对齐；不一致就改这里，不要在页面里做兼容分支。
 *
 * 读接口的返回体可能是「裸数组」也可能是 `{ items, total }`（列表类），统一在
 * `api/vault.ts` 用 `asList()` 收口，页面只看到数组。
 *
 * @author yijiu2025
 * @since 2026-12-07
 */

/** 条目摘要（列表 / 卡片用） */
export interface VaultItemSummary {
  publicId: string;
  kind: string;
  title: string;
  summary: string;
  tags: string[];
  /**
   * kind 专属字段（vars / tokens / episodes …），原样下发。
   * 库页卡片从这里读 `cardBg` / `cardRatio`；缺字段时回退封面图 / 首字占位。
   */
  meta?: Record<string, unknown> | null;
  /** 所属集合（`null` = 未归类） */
  collectionId: number | null;
  visibility: 'private' | 'public' | string;
  status: 'draft' | 'ready' | 'archived' | string;
  /** 已挂的 role 清单（有它就够判断卡片封面取哪张） */
  roles?: string[];
  fileCount?: number;
  totalBytes?: number;
  updatedAt?: string;
  createdAt?: string;
}

/** 一个文件（详情页文件清单） */
export interface VaultFile {
  role: string;
  /**
   * 这个文件在该 role 里的位置（0 基，按上传先后）
   *
   * 同一个 role 可以挂多个文件，取第 N 张靠 `?i=`。老后端不返回这个字段，
   * 所以容器读的时候要 `?? 0` 兜住。
   */
  index?: number;
  name: string;
  mime: string;
  size: number;
  sha256?: string;
  width?: number | null;
  height?: number | null;
}

/** 条目详情 */
export interface VaultItem extends VaultItemSummary {
  files: VaultFile[];
  /** 模板 Markdown 槽位内容（slot.key → 原文），独立于 meta */
  slotContents?: Record<string, string>;
  /**
   * 所属集合（随详情一起下发）
   *
   * 后端只在自己的集合上回名字；public 条目挂在别人集合下时只回 id、不回名字
   * （集合不跨用户暴露），所以这里三项都可能缺。
   */
  collection?: { id: number; name: string; depth: number } | null;
  /** 入库完整度：还缺哪些必需 role（`publish` 不拦，只提示） */
  missingRequiredRoles?: string[];
  /**
   * 归属与写权限（**只有详情接口下发**，列表/搜索不带）
   *
   * [!] 由服务端算好，前端不自己判：管理员身份是会话里自动展开的 `vault_admin`
   *    隐式角色，前端既拿不到也不该拿完整角色表。缺字段时按「无权限」处理 ——
   *    藏掉编辑入口的代价，远小于让访客看见一个按了会 403 的按钮。
   */
  isOwner?: boolean;
  isAdmin?: boolean;
  canEdit?: boolean;
  canDelete?: boolean;
}

/** 集合节点（`children` 只在 catalog 的树里出现） */
export interface VaultCollection {
  id: number;
  parentId: number | null;
  name: string;
  description?: string;
  /** 集合封面图 URL；空 = 用 coverHtml 或代码生成的流光占位 */
  cover?: string;
  /** 集合封面 HTML 片段（内联 CSS/JS，sandbox iframe 渲染）；优先级高于 cover */
  coverHtml?: string;
  /** 集合说明（纯文字，存 docMd 字段）；查看弹窗按原样显示 */
  docMd?: string;
  /** 0 / 1 / 2 —— 最多三层（架构 §2.3） */
  depth: number;
  sortOrder: number;
  itemCount?: number;
  children?: VaultCollection[];
}

/** `GET /catalog`：库里有什么 */
export interface VaultCatalog {
  /**
   * 各品类计数。
   *
   * [!] 字段是 **`key`**，不是 `kind` —— 后端 `api/vault/v1/catalog.js:52` 发的是
   *    `{ key, label, description, count }`（9 个品类全列，含 0）。这里曾经写成
   *    `{ kind, count }`，TypeScript 因为类型是手写的而毫无知觉，运行期
   *    `row.kind === kind` 恒为 false ⇒ 每个品类都显示 0，而库里其实有条目。
   *    改字段前先对一遍后端，别照着这份类型猜。
   */
  kinds: Array<{ key: string; label?: string; description?: string; count: number }>;
  /** 三层树 */
  collections: VaultCollection[];
  /**
   * 标签云（按使用次数倒序）
   *
   * **必填**：曾经写成可选，于是后端压根没发这个字段时 TypeScript 一声不响，
   * 库页的标签筛选整块消失。可选字段等于「可以永远不给」，这类"有就该用"的数据
   * 一律声明成必填，缺了就让类型检查先叫。
   */
  tags: Array<{ tag: string; count: number }>;
  totals?: {
    items?: number;
    files?: number;
    bytes?: number;
    /**
     * 一条集合都没挂的条数
     *
     * 侧栏「未归类」那一行要靠它显示真实数字。缺了它，那一行只能画 `—`，
     * 而旁边每个集合行都是数字 —— 一列数字里夹一个横杠，看起来像"这一行坏了"。
     */
    unfiled?: number;
  };
  /** 最近更新 */
  recent?: VaultItemSummary[];
}

/** `GET /search` 的返回 */
export interface VaultSearchResult {
  items: VaultItemSummary[];
  total: number;
  page: number;
  pageSize: number;
}

/** `GET /search` 的查询参数 */
export interface VaultSearchParams {
  q?: string;
  /** 多选 kind（后端约定逗号分隔；单个时原样） */
  kind?: string[];
  /**
   * 集合过滤：
   *   · 单个 id      —— 精确匹配
   *   · id 数组      —— 这些集合（后端按逗号串接收，用于「父集合连带子集合」）
   *   · `'none'`     —— **一条集合都没挂**的条目（侧栏「未归类」）
   */
  collection?: number | number[] | 'none' | null;
  tags?: string[];
  visibility?: string;
  /** `featured` = 精选，按访问量降序；缺省按更新时间 */
  sort?: 'featured' | 'recent';
  page?: number;
  pageSize?: number;
}

/**
 * `GET /taxonomy`：AI 冷启动读的权威枚举
 *
 * [!] 这份类型曾经写的是 `kinds: string[]` / `roles: string[]` —— 而后端
 *    `taxonomy.service.js#buildTaxonomy` 发的是**对象数组**（`kinds: KINDS.map(buildKind)`，
 *    每项 `{ key, label, description, requiredRoleGroups, requiredRoles, optionalRoles, metaSchema }`）。
 *    TypeScript 对"后端发什么"完全无感，所以这个谎一直没有报错：谁按 `string[]` 去
 *    `KINDS.includes(x)` 或直接渲染，拿到的都是 `[object Object]`。形状以
 *    `buildTaxonomy()` 的 `return` 为准，别再凭印象补字段。
 */
export interface VaultTaxonomy {
  version: string;
  /** 分类三轴的一句话说明（kind 闭集 / collection 树 / tags 开放） */
  axes: { kind: string; collection: string; tags: string };
  kinds: Array<{
    key: string;
    label: string;
    description: string;
    /** 必需 role **分组**：每组命中一个即算满足（drama 是 `script` | `storyboard` 二选一） */
    requiredRoleGroups: string[][];
    /** 分组扁平化后的必需候选全集 */
    requiredRoles: string[];
    optionalRoles: string[];
    /** 该 kind 的 meta 专属字段说明：`{ 字段: { type, description } }` */
    metaSchema: Record<string, { type: string; description: string }>;
  }>;
  roles: Array<{ key: string; label: string; group: string; allowedMime: string[] }>;
  varsContract: {
    where: string;
    types: string[];
    shape: Record<string, unknown>;
    rules: string[];
  };
  writeFlow: { steps: string[]; notes: string[] };
  limits: { maxFileSize: number; collectionDepth: number; publicIdLength: number };
}

/** 建条目的入参（`POST /items`） */
export interface CreateItemPayload {
  kind: string;
  templateCode?: string;
  title: string;
  summary: string;
  collectionId?: number | null;
  tags?: string[];
  meta?: Record<string, unknown>;
  /** 模板 Markdown 槽位原文（slot.key → Markdown），独立于 meta */
  slotContents?: Record<string, string>;
  visibility?: 'private' | 'public';
}

/** 改条目的入参（`PATCH /items/:publicId`，kind 不可改） */
export type UpdateItemPayload = Partial<Omit<CreateItemPayload, 'kind' | 'templateCode'>> & {
  status?: 'draft' | 'ready' | 'archived';
};

/** 槽位选文件联动规则（如选 HTML 自动写 meta.animatedCover = true） */
export interface VaultTemplateOnPickRule {
  whenExt: string[];
  setMeta: Record<string, unknown>;
}

/** 槽位展示控件：由 role 积木带出（markdown 槽位固定为 markdown；spec = 声明式规格图） */
export type VaultSlotUi = 'image' | 'code' | 'video' | 'audio' | 'model3d' | 'document' | 'any' | 'markdown' | 'spec';

/** 模板的一个输入槽位 */
export interface VaultTemplateSlot {
  key: string;
  label: string;
  /** 闭集 role，或 'meta' 表示引导填写专属字段 */
  role: string;
  /** file = 上传文件（默认）；markdown = 在槽位内容里写 Markdown 原文 */
  type?: 'file' | 'markdown';
  /** 积木展示控件（决定上传控件与预览提示） */
  ui?: VaultSlotUi;
  /** 引用的积木编码（不填则按 role/ui 推断）；积木带出格式、控件、渲染器与排版 */
  block?: string;
  /** 槽位级覆盖积木的编辑配置（横向排版、多选等） */
  editor?: Record<string, unknown>;
  /** 槽位级覆盖积木的显示配置（渲染器、排版等） */
  display?: Record<string, unknown>;
  accept: string;
  required: boolean;
  hint: string;
  onPick?: VaultTemplateOnPickRule[];
}

/** 模板中的结构化动态表单字段（兼容后端 varsContract 的 7 种类型） */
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

/** 模板预填默认值 */
export interface VaultTemplateDefaults {
  tags?: string[];
  visibility?: 'private' | 'public';
  meta?: Record<string, unknown>;
}

/** 内容模板（服务端 `src/app/vault/templates/` + `vault_templates` 合并返回） */
/**
 * 模板积木编排：固定封面之外的积木清单（可增删、排序）。
 * 新建/编辑页按它分组收集数据，详情页按它渲染；固定封面不在其中。
 *
 * [!] code 不再是闭集：内置布局六块之外，积木库里任意已装积木（含自定义代码片段积木）
 *    都可以加入编排，所以这里是 string；`TemplateBlockCode` 只作内置六块的提示。
 */
export type TemplateBlockCode =
  | 'layout-overview'
  | 'layout-specbar'
  | 'layout-structure'
  | 'layout-prompt'
  | 'layout-files'
  | 'layout-meta';

export interface TemplateBlock {
  /** 积木编码（内置布局六块 / 积木库任意已装积木） */
  code: string;
  enabled: boolean;
  order: number;
  config?: Record<string, unknown>;
}

export interface VaultTemplate {
  code: string;
  name: string;
  description: string;
  slots: VaultTemplateSlot[];
  metaFields?: VaultTemplateMetaField[];
  defaults?: VaultTemplateDefaults;
  detailSections?: string[];
  aiPrompt?: string;
  /** 编辑新增内容的 UI 声明（layout / codeHtml / options） */
  editorUi?: VaultUiConfig | null;
  /** 内容显示的 UI 声明（layout / codeHtml / options） */
  displayUi?: VaultUiConfig | null;
  /** 积木编排（null/缺省 = 老模板回落旧的 slots/detailSections 渲染） */
  blocks?: TemplateBlock[] | null;
  enabled: boolean;
  sortOrder: number;
  source?: 'builtin' | 'custom';
  overridden?: boolean;
  fileName?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface VaultTemplatesResult {
  templates: VaultTemplate[];
  canManage: boolean;
}

export type UpsertTemplatePayload = {
  code: string;
  name: string;
  description?: string;
  slots: VaultTemplateSlot[];
  metaFields?: VaultTemplateMetaField[];
  defaults?: VaultTemplateDefaults;
  detailSections?: string[];
  aiPrompt?: string;
  editorUi?: VaultUiConfig | null;
  displayUi?: VaultUiConfig | null;
  blocks?: TemplateBlock[] | null;
  enabled?: boolean;
  sortOrder?: number;
};

/* ── 积木库（可独立安装 / 编辑的内容组件） ─────────────────────────── */

/** 积木的声明式 UI 配置（编辑 / 显示共用形状） */
export interface VaultUiConfig {
  layout?: string;
  theme?: string;
  renderer?: string;
  /** 高级：自定义代码片段（sandbox iframe 渲染） */
  codeHtml?: string;
  options?: Record<string, unknown>;
}

/** 详情页渲染器闭集（与后端 block.service.js BLOCK_RENDERERS 同源） */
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
  | 'spec';

/** 一块积木（内置清单 + DB 覆写合并后的视图） */
export interface VaultBlock {
  code: string;
  name: string;
  description: string;
  groupId: string;
  /** 文件选择 accept */
  accept: string;
  ui: VaultSlotUi;
  renderer: VaultBlockRenderer;
  /** 声明式编辑配置（layout / multiple / placeholder …） */
  editor: Record<string, unknown> | null;
  /** 声明式显示配置（layout / ratio / maxItems …） */
  display: Record<string, unknown> | null;
  /** 高级自定义显示片段 */
  codeHtml: string;
  /** 内置 / 自定义 */
  source: 'builtin' | 'custom';
  /** 是否已落库（内置未安装时 false；安装后可编辑） */
  installed: boolean;
  dbId: number | null;
  enabled: boolean;
  sortOrder: number;
  createdAt?: string;
  updatedAt?: string;
}

/** `GET /blocks` 返回 */
export interface VaultBlocksResult {
  blocks: VaultBlock[];
  canManage: boolean;
}

/** 新建 / 更新积木的入参 */
export type UpsertBlockPayload = Partial<
  Pick<
    VaultBlock,
    | 'code'
    | 'name'
    | 'description'
    | 'groupId'
    | 'accept'
    | 'ui'
    | 'renderer'
    | 'editor'
    | 'display'
    | 'codeHtml'
    | 'enabled'
    | 'sortOrder'
  >
>;

/** 删除积木的返回 */
export interface VaultBlockDeleteResult {
  action: 'deleted' | 'uninstalled';
  code: string;
}

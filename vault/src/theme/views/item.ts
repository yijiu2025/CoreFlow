/**
 * 条目详情页面域声明（page: item）+ 「版式契约」
 *
 * 容器负责取详情、按模板编排积木（存活过滤 + 排序）、按模板绑定积木派生编辑区；
 * 版式只画。**下载地址**由容器拼好（含 `/api` 前缀），版式不 import 任何 api 模块。
 *
 * @author yijiu2025
 * @since 2026-12-07
 */
import type { ComputedRef, Ref } from 'vue';
import { defineThemePage } from 'skinsuite/vue';
import type { VaultItem, VaultTemplateMetaField, VaultVisibility } from '@/api/types';
import type { BlockEditContext, BlockGroup } from '@/theme/views/block-edit';

/**
 * 编辑态的草稿
 *
 * `tags` 是**原始文本**（逗号/空格分隔），不是数组：输入框里要让人边打边改，
 * 中途会出现 `暗色,`、`暗色 赛博` 这种半成品，切成数组再回填会把光标位置弄乱。
 * 切分、去重、限长（后端 `tags` 最多 30 个、每个 40 字）都在容器里做。
 */
export interface ItemDraft {
  title: string;
  summary: string;
  /** 逗号 / 空格 / 顿号分隔的原始文本 */
  tags: string;
  collectionId: number | null;
  /**
   * 可见性三档（后端枚举 `public | vip_only | admin_only`；历史 `private` 早已废弃）
   *
   * 提交前由编辑弹窗按会话 `entitlement.maxVisibility` 过滤可选项，不让用户选到必 400 的档。
   */
  visibility: VaultVisibility;
}

/** 集合下拉项（`depth` 用于缩进，与上传页同构） */
export interface ItemCollectionOption {
  id: number;
  name: string;
  depth: number;
}

/**
 * 面包屑上的一级集合
 *
 * 逐级可点才算面包屑 —— 早先只给了一整串 `前端开发 / 前端布局`，点不动，
 * 想去中间那一层只能自己回库浏览再筛。所以这里给的是**路径数组**而不是拼好的字符串。
 */
export interface ItemCollectionCrumb {
  id: number;
  name: string;
}

/** 模板编排里的一个积木块（全部积木统一走这个结构，无内置特殊块） */
export interface ItemExtraBlock {
  code: string;
  name: string;
  order: number;
  /** 是否有 Vue 展示组件（如 file-block），有则走组件渲染 */
  hasVueComponent: boolean;
  /** 该积木的显示配置（block_values.other） */
  config: Record<string, unknown>;
}

/** 条目详情版式上下文 */
export interface ItemViewContext {
  item: Ref<VaultItem | null>;
  loading: Ref<boolean>;
  error: Ref<string>;

  /* ── 权限与预览模式（方案 C） ──────────────────────────────────────────── */

  /**
   * 当前会话是否持有某个权限码（`/permissions` 扁平码表，仅用于按钮 / 入口显隐）
   *
   * 能力看码：编辑 / 上传看 `vault:item:write`，删除看 `vault:item:delete`；
   * 对象归属看 `item.permissions.owned`（服务端下发的最小判据，前端拿不到数字 userId
   * 无法自行判定）。两者组合只做显隐，**真判定始终在后端 service 层**。
   */
  hasPermission: (code: string) => boolean;
  /**
   * 预览模式：作者把自己当访客看
   *
   * 打开后所有编辑入口（编辑资料 / 上传 / 发布 / 删除）都隐藏，页面上只剩
   * 「它长什么样」。作者改完东西切过来看一眼，看到的就是别人看到的样子。
   * 无编辑权限的人恒为 false —— 访客本来就只有一个模式。
   */
  previewMode: Ref<boolean>;
  /** 切换预览模式（无编辑权限时是空操作，版式也不会渲染这个键） */
  togglePreviewMode: () => void;
  kindName: ComputedRef<string>;
  /** 当前会话可选的可见性档位（按 entitlement.maxVisibility 上限裁剪） */
  visibilityOptions: ComputedRef<
    Array<{ value: VaultVisibility; label: string; short: string; hint: string; tone: 'public' | 'vip' | 'admin' }>
  >;
  /**
   * 集合路径（面包屑逐级可点）
   *
   * 未归类时为空数组 —— 版式据此决定「集合」后面不再挂一段。
   */
  collectionCrumbs: ComputedRef<ItemCollectionCrumb[]>;
  /** 体积摘要（`3 个 · 1.2 MB`）——文件区标题右侧用 */
  filesSummary: ComputedRef<string>;
  /**
   * `GET /api/vault/v1/items/:id` 的**原始响应体预览**（JSON 字符串）
   *
   * 编辑弹窗里给作者核对「API 到底吐出什么、字段全不全」。来自容器留下的接口
   * 原始信封 `{ code, message, data }`，**不是前端拼的** —— `data` 里的
   * `missingRequiredRoles` 等字段都按后端实际返回值显示。加载失败时为空串。
   */
  apiPayloadJson: ComputedRef<string>;
  /** 上面那份预览对应的真实接口地址（可新标签打开核对原文） */
  apiItemUrl: ComputedRef<string>;
  publishing: Ref<boolean>;
  publishError: Ref<string>;
  publish: () => Promise<void>;
  /**
   * 发布：把可见性提到 `public`（专用端点 `/publish`，后端会顺带把可见性写为 public）
   *
   * 与 `publish` 是同一个开关的两头，共用 `publishing` 这一个「进行中」状态 ——
   * 两个键同时只可能按到一个，分成两个 ref 只会让「另一个键该不该禁用」多一处判断。
   * 不动文件与 `meta`，只关掉「同库其他人可见」这一项。
   */
  unpublish: () => Promise<void>;
  removeItem: () => Promise<void>;
  /** 重新拉一次详情（详情失败时的「重试」；不刷新整页，避免丢返回历史） */
  reload: () => void;
  back: () => void;
  goLibrary: () => void;
  goCollections: () => void;
  /** 能否进入集合管理（collection:write 或创作者 item:write）；面包屑「集合」据此显隐 */
  canManageCollections: ComputedRef<boolean>;
  /** 跳到「库浏览」并按某一级集合筛（面包屑用） */
  goCollection: (id: number) => void;

  /* ── 入库说明（编辑弹窗里的作者工具） ─────────────────────────────────── */

  /**
   * 入库说明：告诉 AI 该生成什么结构，才放得进这个库
   *
   * 内容由各积木 `fileSlots` 声明、接口约定与积木契约拼成，**不是**这份条目的具体数值。
   * [!] 只在编辑弹窗里渲染，不进页面正文：它的读者是「要往库里写数据的人」，
   *    不是来看这个条目的访客。
   */
  uploadPromptText: ComputedRef<string>;
  /** 复制「入库说明」的短暂反馈（编辑弹窗） */
  ingestCopied: Ref<boolean>;
  copyIngestGuide: () => Promise<void>;

  /* ── 资源消费提示词（内容头 ID 胶囊旁的「AI 提示词」键） ─────────────── */

  /**
   * 复制「资源 AI 提示词」：向 `GET /items/:id/ai-prompt` 取整段说明后写剪贴板
   *
   * 内容是给**拿到这个资源 id 的外部 AI** 的自包含说明（API 形态 + 认证 + 各积木
   * specPrompt）。请求进行中 `aiPromptLoading` 为 true（按钮禁用防连点）；
   * 失败走页面提示栈，由容器写 `error`。
   */
  aiPromptLoading: Ref<boolean>;
  copyAiPrompt: () => Promise<void>;

  /* ── 改元数据（弹窗表单，不跳页） ────────────────────────────────────── */

  /** 是否处于编辑态 */
  editing: Ref<boolean>;
  /**
   * 编辑中的草稿
   *
   * 是 `reactive` 对象而不是 `Ref<ItemDraft>`：版式要 `v-model="draft.title"` 直接绑属性，
   * 而 `Ref<{...}>` 在模板里虽然会自动解包，**写入**那一侧走的是"解包后的对象"，
   * 依赖 `ref` 的深层响应式才成立 —— 能跑，但读代码的人（和下一个改这里的人）
   * 得先想一遍才敢确定它是响应式的。`reactive` 没有这个歧义。
   */
  draft: ItemDraft;
  /** 保存中（按钮据此禁用，防连点发两次 PATCH） */
  saving: Ref<boolean>;
  /** 保存失败的原因（只显示在元数据面板里，不污染页面顶部的 `error`） */
  editError: Ref<string>;
  /** 集合下拉（容器详情页并行取 `/collections`，失败不挡详情） */
  collectionOptions: ComputedRef<ItemCollectionOption[]>;
  /** 进编辑态：用当前值填草稿。**每次进入都重填**，取消后再进来不会留着上次改了一半的内容 */
  startEdit: () => void;
  /** 退出编辑态（丢弃草稿） */
  cancelEdit: () => void;
  /** 保存（成功后重新拉详情，页头标题/chip 一起更新） */
  saveEdit: () => Promise<void>;

  /* ── 删单个文件 ────────────────────────────────────────────────────── */

  /**
   * 正在删除的那个文件的键（空串 = 没有进行中的删除）
   *
   * 用键而不是布尔：删 A 的时候 B 那行不该跟着变成「删除中…」。
   * 也不能用 role —— 同一个 role 现在可以挂多张图，按 role 删会连带删掉别的。
   */
  removingKey: Ref<string>;
  removeFile: (key: string) => Promise<void>;

  /* ── 文件上传（封面替换 / 积木编辑区都由它落库） ────────────────────── */

  /** 上传中（期间禁用选择与按钮，防并发冲突） */
  uploading: Ref<boolean>;
  /** 进度百分比；`-1` = 不定进度（后端没给 `Content-Length` 时） */
  uploadProgress: Ref<number>;
  /** 上传失败原因（只显示在弹窗里，不污染页头 `error`） */
  uploadError: Ref<string>;

  /**
   * 换封面（编辑弹窗显式动作）
   *
   * 后台同 role 是追加，用户之前选「附件」传图当然不会同步到卡片封面。
   * 这里给一个明确动作：删光旧 cover + 传新 cover，成功重拉详情。
   * `coverType` 是弹窗显式给出的类型（image/url/html），随上传落 `cover_type`。
   */
  replaceCover: (file: File, position?: string, coverType?: string) => Promise<void>;
  /** 换封面进行中（期间禁用按钮、防止重复删/传） */
  replacingCover: Ref<boolean>;

  /**
   * 封面当前内容（给编辑弹窗的封面弹窗做「图片 URL」回填与「清除」判断）
   *
   * 自包含 HTML 片段落在 `html`，图片 URL 落在 `url`，图片型封面的显示位置落在
   * `position`（`"50% 50%"`）；无封面时 html/url 为空串。
   * 由容器从条目文件里解析好——版式只渲染，不请求、不判 role 优先级。
   */
  coverSource?: ComputedRef<{ html: string; url: string; position: string }>;
  /**
   * 清除封面（传空串）—— 条目卡片回到默认流光/首字占位
   *
   * 后端对文件 role 是追加语义，清空 = 删光该 role 的文件。
   */
  clearCover?: () => Promise<void>;

  /* ── 模板编排的积木（模板决定内容显示什么、按什么顺序显示） ────────── */

  /**
   * 模板编排里的积木（全部绑定积木统一走这一个列表，含自定义积木；
   * 停用或已从积木库删除的块会被过滤掉）
   */
  extraBlocks: ComputedRef<ItemExtraBlock[]>;
  /** 积木排序的 CSS order 值（按模板 sortOrder 展开，避免与内置 order 撞值） */
  extraBlockOrder: (block: { order: number }) => number;
  /** 按 code 取积木 Vue 组件异步加载器；无组件返回 null */
  loadBlockComponent: (code: string) => (() => Promise<unknown>) | null;
  /** 按 code 取积木显示配置（block_values.other） */
  blockConfig: (code: string) => Record<string, unknown>;

  /* ── 编辑弹窗：按模板引用的积木渲染编辑区（与新建页同一套组件） ───────── */

  /**
   * 模板绑定的积木分组（按模板 blocks 顺序，随积木库停用 / 删除过滤）。
   * 每块积木用自身的 `blocks/<code>/edit.vue` 渲染编辑界面，与新建页同源；
   * 只有绑定带编辑组件（如文件积木）的模板才会在编辑弹窗出现该区。
   */
  blockGroups: ComputedRef<BlockGroup[]>;
  /** 积木编辑组件公共上下文（填 role → 选文件 → 自动识别，保存时统一上传） */
  blockEditCtx: BlockEditContext;

  /* ── 编辑弹窗：积木动态字段（由模板绑定积木的 fieldSchema 派生） ─────── */

  metaFields: ComputedRef<VaultTemplateMetaField[]>;
  metaFieldValues: Ref<Record<string, unknown>>;
  updateMetaField: (key: string, value: unknown) => void;
}

/** 页面域声明 */
defineThemePage({ page: 'item' });

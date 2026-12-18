/**
 * 条目详情页面域声明（page: item）+ 「版式契约」
 *
 * 容器负责取详情、算封面优先级（`preview` → `cover` → `thumb`）、把结构化字段
 * 解成「规格」（画布 / 轨道树 / 关系 / 断点 / 验收框）、把剩余 `meta` 摊平成可读行、
 * 按 role 分组文件；版式只画。**下载地址**由容器拼好（含 `/api` 前缀），
 * 版式不 import 任何 api 模块。
 *
 * @author yijiu2025
 * @since 2026-12-07
 */
import type { ComputedRef, Ref } from 'vue';
import { defineThemePage } from 'skinsuite/vue';
import type { VaultItem, VaultVisibility } from '@/api/types';
import type { CoverFlowStyle } from '@/utils/template-blocks';

/** 元数据表的一行 */
export interface ItemMetaRow {
  key: string;
  label: string;
  value: string;
}

/** 文件清单的一行 */
export interface ItemFileRow {
  /** 稳定键（`role` + `#` + 序号）：删这一行、图集定位都用它 */
  key: string;
  role: string;
  label: string;
  name: string;
  mime: string;
  sizeText: string;
  /** 可直链的下载地址（同源，带 Cookie） */
  url: string;
}

/** 按 role 分组的文件块 */
export interface ItemFileGroup {
  id: string;
  name: string;
  files: ItemFileRow[];
}

/**
 * 图集里的一张图
 *
 * 「图集」= 这件条目下所有**能内联展示的图片**，按 role 顺序、同 role 内按 `sort` 排。
 *
 * 早先一页只认 `preview` 一个 role 的一张图：多张效果图只能挂到 `thumb` /
 * `turnaround-*` 这些语义不相干的角色上，或者干脆不传 —— 于是「这件东西长什么样」
 * 永远只有一张图可看，而画布上留着一大片空白。
 */
export interface ItemGalleryImage {
  /** 稳定键（`role` + `#` + 序号）：`v-for` 的 key 与删除时的定位都用它 */
  key: string;
  role: string;
  /** role 的中文名（`效果图` / `封面`） */
  roleLabel: string;
  name: string;
  url: string;
  sizeText: string;
  /** `1440 × 900`；读不到像素尺寸时为空串 */
  dimText: string;
}

/**
 * 上传时可挑的一个 role
 *
 * 同一个 role 现在可以挂多个文件（同 role 内按 `sort` 排，第一张是主图），
 * 所以「再传一张」是追加而不是覆盖 —— 视觉组里 `cover` / `preview` / `thumb` 三个、
 * 其他组里 `original` / `attachment` 两个，都能放图。
 * `taken` 只表示「这个 role 上已经有文件」，用来在界面上标一句「已有 N 个」。
 */
export interface ItemRoleOption {
  /** 分组 id（`visual` / `code` / `model3d` / `drama` / `doc` / `other`） */
  group: string;
  groupName: string;
  role: string;
  label: string;
  /** 这个 role 上已经有文件了（再传是追加，不是覆盖） */
  taken: boolean;
}

/* ── 版式规格（`meta` 里那几个结构化字段） ────────────────────────────────
 *
 * 这一组类型是「一件设计资产长什么样」的读法：画布多大、切成几条轨道、
 * 元素之间什么关系、断点怎么收、验收框在哪。全部由容器从 `meta` 解出来并
 * 翻成人话，版式只负责摆放 —— 版式里不出现 `meta` 这个字。
 */

/** `meta.canvas` —— 画布与缩放方式 */
export interface ItemSpecCanvas {
  /** 宽高比原文（`352:156`） */
  ratio: string;
  /** 同上，已转成 CSS 可用形态（`352 / 156`；无法解析时为空串） */
  ratioCss: string;
  scaleMethod: string;
  breakpoint: string;
  themes: string[];
}

/** `meta.grid` —— 生成用的行列切分（`track` 树之前的旧字段，仍需展示） */
export interface ItemSpecGrid {
  columns: string;
  rows: string;
  note: string;
}

/** `meta.ratios` 的一行 —— 人读的「谁占多少」 */
export interface ItemSpecRatio {
  element: string;
  /** 占父轨道可用空间的宽（保留给复刻提示词与入库约定） */
  w: string;
  /** 占父轨道可用空间的高 */
  h: string;
  /**
   * 长 × 宽的合并读数（`100% × 8.3%`）
   *
   * 分母仍是**父轨道**，与轨道树 `W × H （w% × h%）` 是同一套读法 —— 只是比例表
   * 没有像素，直接把两个占比并排写。版式只显示这一个字段，不再自己拼 `w`/`h`。
   */
  sizeText: string;
  ref: string;
  note: string;
  /** 联动键：与缩略图那块、轨道树那一轨同名者一起高亮；对不上轨道时为空串 */
  syncKey: string;
}

/**
 * `meta.place` 摊平后的一轨
 *
 * 树在容器里摊平成有序数组（视觉上仍是树：`depth` 决定缩进，`rails` 决定竖线，
 * `isLast` 决定末枝）。版式不递归，也不用知道 `tracks` 这个词。
 */
export interface ItemPlaceNode {
  id: string;
  /** 名字路径（`mid/right/ringRow`），跨条目引用与断言都用它 */
  path: string;
  /**
   * 去掉舞台根那一段之后的路径（`mid/right`）；根本身为空串
   *
   * 界面上给人看的是这个，不是 `path`：`root/mid/main` 每一行都重复一遍 `root/`，
   * 十几行看下来全是噪声，且它与 `assert` 里那条 `mid/main` 对不上 ——
   * 拿这页当复刻基准的人会以为两处是两套命名。
   */
  relPath: string;
  /**
   * 联动键 —— 缩略图那块 / 比例表那行 / 轨道树这轨，同名者一起高亮
   *
   * 取「最近的、在 `assert` 里有框的祖先」的名字路径；一个框都没有、或本身就是
   * 根（舞台）时为空串。`ringRow` 这种没单独画框的轨道因此会跟着 `rightCol` 亮，
   * 与设计稿里 `brand` / `meta` 跟着 `topbar` 亮是同一回事。
   */
  syncKey: string;
  label: string;
  /** 主轴尺寸原文（`72fr` / `auto` / `100%`） */
  size: string;
  /**
   * 这一轨在**同级**里的占比（`72%`）；算不出来时为空串
   *
   * `fr` 是「同级剩余空间按份数分」，`72fr` 单独出现时没有任何百分比含义 ——
   * 得知道同级所有轨道的份数之和才换得出来。容器因此对每一层算一次份数和：
   * 同级全为 `fr` 时份数和就是 100%，能除就直接给百分比；混排（`3fr + 360px`）
   * 分母不是一个量，算不出来，留空由页面上一句说明兜住。
   * 写 `%` 的轨道原样返回（它本来就是同级占比）。
   */
  sizePct: string;
  /** 轴与对齐规则的人话（`横排 · 间距 4 · 居中`） */
  rule: string;
  /**
   * 布局样式（`subgrid · row · gap 5fr`）—— 给复刻的人看的那一行
   *
   * 与 `rule` 的区别：`rule` 是中文句子，读着顺但抄不下来；这一行用的是能直接写进
   * CSS 的词（`subgrid` / `row|column` / `gap 5fr` / `justify between`）。参照的
   * 设计稿每一轨就是这么写的三行：名字、`W×H（w%×h%）`、布局样式。
   */
  style: string;
  /**
   * 这一轨占舞台的宽/高比例（0–1）；算不出来时为 `null`
   *
   * 库里只有「占父轨道的比例」，没有像素 —— 但设计稿上每一轨都印 `338 × 116`。
   * 容器因此按 `assert` 的框反推：自己没画框的轨，取**子孙框的并集**（容器轨本来就
   * 是由子框围出来的）。仍算不出（`auto` 且无子框）就退回 `sizeRaw`。
   */
  boxW: number | null;
  boxH: number | null;
  /** 算不出像素时的尺寸兜底（`自适应` / `1fr`） */
  sizeRaw: string;
  /**
   * 这一轨的一句话说明（比例表里同名的 `note`）
   *
   * 树行右侧原本只有 `rule`，而 `rule` 只在**有子轨**的行上才有（叶子轨既没有
   * 轴也没有间距），于是十几行里右半边空着大半 —— 看着像数据没读到。
   * 叶子轨的说明本来就写在 `ratios` 里（`通栏` / `折线吃满宽度`），同名即取。
   */
  note: string;
  /** 间隙轨道（不挂内容，只参与切分） */
  isGap: boolean;
  hasTracks: boolean;
  depth: number;
  /** 每一位祖先是否还有后续兄弟 —— 画树竖线用 */
  rails: boolean[];
  /** 是不是同级里的最后一个（画末枝用） */
  isLast: boolean;
}

/** `meta.rel` 的一条 —— 流表达不了的关系 */
export interface ItemSpecRel {
  /** 关系类型的人话（`等量` / `对齐` / `占比` / `贴靠` / `越界`） */
  typeText: string;
  a: string;
  aLabel: string;
  b: string;
  bLabel: string;
  /** 数值/方向的人话（`等高` / `72%` / `左端`） */
  valueText: string;
  note: string;
}

/** `meta.collapse` 的一条 —— 断点收缩 */
export interface ItemSpecCollapse {
  at: string;
  track: string;
  trackLabel: string;
  /** 变化的人话（`改竖排` / `收成抽屉`） */
  changeText: string;
  note: string;
}

/** `meta.assert` 的一个验收框（`rect` 已转成百分比字符串，直接进 style） */
export interface ItemSpecAssert {
  id: string;
  label: string;
  /** 联动键：`id` 去掉根那一段（与 `ItemPlaceNode.syncKey` 同一套名字） */
  syncKey: string;
  rect: { left: string; top: string; width: string; height: string };
  /** 位置/尺寸读数（`x 77% · y 10.3%` / `72% × 49%`） */
  posText: string;
  sizeText: string;
  /**
   * 宽 / 高占舞台的比例（0–1）
   *
   * 版本要把「338 × 20」这种像素读数印进框里，而库里只存占比 —— 像素只能由
   * **舞台实测宽高**乘出来，那是版式才知道的量，所以把比例原样交过去。
   */
  w: number;
  h: number;
  /**
   * 框够不够大，够就把尺寸读数印在框里
   *
   * 缩略图里每个框都只有 label，数值要悬停才在标题右边出现一份 —— 但设计稿那种
   * 「每块旁边都挂着读数」的读法，靠悬停拿不到（截图里全是空的）。框够大的直接印，
   * 细条那种塞进去只会把 label 挤没，所以判一下：够宽够高才印。
   */
  roomy: boolean;
}

/** 一件设计资产的规格读法（字段缺失即为空，`hasSpec` 为总开关） */
export interface ItemSpec {
  tech: string[];
  canvas: ItemSpecCanvas | null;
  grid: ItemSpecGrid | null;
  ratios: ItemSpecRatio[];
  useCase: string;
  place: ItemPlaceNode[];
  rel: ItemSpecRel[];
  collapse: ItemSpecCollapse[];
  assert: ItemSpecAssert[];
  /** 读到任何一样可展示的规格字段就为 true；false 时整块规格区不渲染 */
  hasSpec: boolean;
}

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
  /**
   * 复刻提示词的**可编辑文本**
   *
   * 页面上那份提示词由结构化字段自动生成；作者在这里手改后写回 `layout-prompt`
   * 积木的 `other.prompt`，页面与复制按钮都以手改版为准。清空则回到自动生成的版本。
   */
  prompt: string;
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

/** 编辑弹窗里模板槽位下已挂的一个文件 */
export interface ItemEditSlotFile {
  /** `role#index`，删除时用它定位 */
  key: string;
  role: string;
  name: string;
  sizeText: string;
  url: string;
}

/**
 * 编辑弹窗里按模板声明渲染的一个槽位
 *
 * [!] 与新建页的 `SlotState` 同构：容器已经把 role 翻成积木名、把 ui 翻成控件名，
 *    版式只渲染这两个文案，不认识 constants、不拼格式串。
 */
export interface ItemEditSlot {
  key: string;
  label: string;
  /** `file` 文件槽 / `markdown` 文本槽 */
  type: 'file' | 'markdown';
  role: string;
  /** 文本槽所属积木 code（写回 `item.blocks[].other[slot.key]` 定位用） */
  block?: string;
  /** 展示控件 id（image / code / … / markdown） */
  ui: string;
  accept: string;
  hint: string;
  required: boolean;
  /** 积木中文名（封面 / 源码 / Markdown 原文 …） */
  blockLabel: string;
  /** 控件中文名（图片 / 源码 / 视频 …） */
  uiLabel: string;
  /** 已挂文件（仅文件槽位；按槽位 role 匹配） */
  files: ItemEditSlotFile[];
}

/** 条目详情版式上下文 */
export interface ItemViewContext {
  item: Ref<VaultItem | null>;
  loading: Ref<boolean>;
  error: Ref<string>;
  /** 预览大图地址（无可用图片时为 null） */
  previewUrl: ComputedRef<string | null>;
  /** 预览块的说明（`效果图 · 文件名` / `暂无预览图`） */
  previewCaption: ComputedRef<string>;
  /** 预览图文件名（下载时给浏览器当默认文件名）；无图时为空串 */
  previewFileName: ComputedRef<string>;
  /**
   * 动态预览下方的交互提示 —— 文案来自条目 `meta.interactions`（数据库内容）
   *
   * [!] 框架只负责摆这行字的位置，**不持有文案本身**：以前版式里写死
   *    「动态封面预览 · 点击卡片 / 方向键 / …」，所有条目都显示同一句，
   *    其他 AI 读接口也读不到。现在空串时整行不渲染。
   */
  previewHint: ComputedRef<string>;
  /**
   * 详情页展示图（可运行 HTML）地址（空串 = 照常走图片图集）
   *
   * 容器优先给条目自己 `source` 的 `?inline=1` 地址，老条目才回落到同源静态副本。
   * [!] 这是 **source role**（详情页展示图），与入口卡片封面 `cover` 严格分工 ——
   *    换封面只改 cover，这里的地址不受影响。版式把它塞进
   *    `<iframe src sandbox="allow-scripts">`，浏览器自己流式加载 —— 前端不 fetch
   *    源码、不把大字符串塞进 DOM。
   */
  liveHtmlSrc: ComputedRef<string>;

  /* ── 图集（多图：封面流 + 放大看） ─────────────────────────────────────── */

  /** 能内联展示的图片，按 role 顺序 + 同 role 内 `sort` 排 */
  gallery: ComputedRef<ItemGalleryImage[]>;
  /** 当前看第几张（0 基；越界时读出来会被夹到合法范围，不会渲染成空） */
  galleryIndex: Ref<number>;
  /** 当前这张（图集为空时 null） */
  galleryCurrent: ComputedRef<ItemGalleryImage | null>;
  galleryGo: (index: number) => void;
  galleryPrev: () => void;
  galleryNext: () => void;
  /**
   * 删掉图集里的某一张
   *
   * 权限由 `canEdit` 决定，容器不重复判 —— 判两遍只会让「按钮藏了但接口能过」
   * 和「按钮在但接口 403」这两种不一致多出两个入口。
   */
  removeGalleryImage: (key: string) => Promise<void>;
  /** 放大看（灯箱）开着没有 */
  lightboxOpen: Ref<boolean>;
  openLightbox: () => void;
  closeLightbox: () => void;

  /* ── 权限与预览模式 ───────────────────────────────────────────────────── */

  /**
   * 能不能改这个条目（上传者本人 / 超管 / 应用管理员）
   *
   * [!] 由**服务端**算好下发，前端不做权限判断：管理员身份是会话里自动展开的
   *    `vault_admin` 隐式角色，前端既拿不到也不该拿完整角色表。这里只是一个布尔。
   */
  canEdit: ComputedRef<boolean>;
  /** 能不能删（与 `canEdit` 同口径，分开留着是为了将来「只读管理员」还能删） */
  canDelete: ComputedRef<boolean>;
  /**
   * 预览模式：作者把自己当访客看
   *
   * 打开后所有编辑入口（编辑资料 / 上传 / 发布 / 删除 / 删图）都隐藏，页面上只剩
   * 「它长什么样」。作者改完东西切过来看一眼，看到的就是别人看到的样子。
   * 无编辑权限的人恒为 true —— 访客本来就只有一个模式。
   */
  previewMode: Ref<boolean>;
  /** 切换预览模式（无编辑权限时是空操作，版式也不会渲染这个键） */
  togglePreviewMode: () => void;
  /**
   * 结构缩略图舞台的 `aspect-ratio`
   *
   * 画布写了比例就用它；没写时给一个兜底 —— 验收框是按百分比绝对定位的，
   * 舞台没有高度就会塌成 0。兜底值是几何常量，不是模板内容。
   */
  stageRatioCss: ComputedRef<string>;
  /**
   * 本条目 `meta` 里实际存在的结构化字段名
   *
   * 给「meta 原文」那句提示用。**不在版式里写死字段清单** —— 换一套模板
   * （字段叫 `layout` / `anchors`）时，这串会自动变成那套模板的字段。
   */
  structuredMetaKeys: ComputedRef<string[]>;
  kindName: ComputedRef<string>;
  /**
   * 可见性短标签（顶栏徽章用）：公开 / 高级会员 / 仅管理员
   *
   * 历史 `status`（草稿/就绪/归档）在后端已完全删除，前端不再有 statusText。
   */
  visibilityText: ComputedRef<string>;
  /** 可见性完整解释（徽章 title 用；与短标签同源，见 `utils/visibility.ts`） */
  visibilityHint: ComputedRef<string>;
  /** 可见性徽章色调（public / vip / admin） */
  visibilityTone: ComputedRef<'public' | 'vip' | 'admin'>;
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
  updatedText: ComputedRef<string>;
  /** 体积摘要（`3 个文件 · 1.2 MB`）——文件区标题右侧用 */
  filesSummary: ComputedRef<string>;
  /** kind 专属字段（`meta` 摊平；已被规格区吃掉的键不再重复出现） */
  metaRows: ComputedRef<ItemMetaRow[]>;
  /** meta 原始 JSON（可折叠展示，给需要抄配置的人） */
  metaJson: ComputedRef<string>;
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
  /** 版式规格（画布 / 轨道树 / 关系 / 断点 / 验收框） */
  spec: ComputedRef<ItemSpec>;
  groups: ComputedRef<ItemFileGroup[]>;
  copied: Ref<boolean>;
  publishing: Ref<boolean>;
  publishError: Ref<string>;
  copyPublicId: () => Promise<void>;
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
  /** 跳到「库浏览」并按某一级集合筛（面包屑用） */
  goCollection: (id: number) => void;

  /* ── AI 复现提示词 ───────────────────────────────────────────────────── */

  /**
   * 可整段复制的复刻提示词
   *
   * 由容器把 `spec`（画布 / 轨道树 / 尺寸 / 验收框 / 断点 / 关系）与条目身份拼成
   * Markdown —— 版式只负责显示。**不能写死模板字面量**：换一套字段名不同的模板，
   * 这段会跟着变。无任何结构化字段时为空串（此时整块不渲染）。
   */
  promptText: ComputedRef<string>;
  /**
   * 入库说明：告诉 AI 该生成什么结构，才放得进这个库
   *
   * 与 `promptText` 方向相反 —— 那份是「照着画」，这份是「照着写」。内容由品类闭集、
   * role 闭集、必需文件、`meta` 结构约定、两个接口的顺序拼成，**不是**这份条目的
   * 具体数值（那份在 `promptText` 里）。
   *
   * [!] 只在编辑弹窗里渲染，不进页面正文：它的读者是「要往库里写数据的人」，
   *    不是来看这个条目的访客。页面正文那份（`promptText`）才是公开内容。
   */
  uploadPromptText: ComputedRef<string>;
  /** 复制「复刻结构」提示词的短暂反馈 */
  promptCopied: Ref<boolean>;
  copyPrompt: () => Promise<void>;
  /** 复制「入库说明」的短暂反馈（编辑弹窗） */
  ingestCopied: Ref<boolean>;
  copyIngestGuide: () => Promise<void>;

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
  /** 集合下拉（容器已随详情一起取过 `catalog.collections`，不再单独请求） */
  collectionOptions: ComputedRef<ItemCollectionOption[]>;
  /**
   * 编辑弹窗「标签」的搜索候选（全库标签云，按使用次数倒序）
   *
   * 容器随详情一起拉 catalog 时就取好了，不另发请求。版式只拿它做下拉过滤；
   * 写回的还是 `draft.tags` 原始文本，保存时统一按 parseTags 规则切分与限长。
   */
  tagOptions: ComputedRef<string[]>;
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

  /* ── 附件（「编辑资料」弹窗里的一个分区，不再是独立弹窗） ─────────────── */

  /**
   * 附件分区是否展开
   *
   * 早先上传是第二个独立弹窗，用户改完标签要再传张图，得关一个开一个；
   * 而且 `role` 归到哪一档，在另一个弹窗里根本看不到已有什么文件。
   * 现在并进同一个弹窗，它只控制那一块是展开还是收起。
   */
  attachOpen: Ref<boolean>;
  /** 打开编辑弹窗并直接展开附件区：默认选中「必需的、还缺的那一个」role */
  openUpload: () => void;
  /** 可选 role（按组排；只含这一条用得上的，已占用的 `taken` 为 true） */
  uploadRoles: ComputedRef<ItemRoleOption[]>;
  /** 当前选中的 role —— 归到哪一档由用户定，不靠扩展名猜 */
  uploadRole: Ref<string>;
  /** 上传中（期间禁用选择与按钮，防同 role 并发覆盖） */
  uploading: Ref<boolean>;
  /** 进度百分比；`-1` = 不定进度（后端没给 `Content-Length` 时） */
  uploadProgress: Ref<number>;
  /** 上传失败原因（只显示在弹窗里，不污染页头 `error`） */
  uploadError: Ref<string>;
  /**
   * 传一个文件到当前选中的 role
   *
   * 版式把浏览器 `File` 交过来即可 —— 拼 FormData、拼接口地址、成功后重拉详情
   * 都在容器里，版式不 import 任何 api 模块。
   */
  uploadFile: (file: File) => Promise<void>;

  /**
   * 图集里的「＋」：就地追加一张图，不打开编辑弹窗
   *
   * 与 `uploadFile` 的区别只有 role 的来源 —— 这个落在这张图当前所在的 role 上
   * （一张图都没有时落到门面 role `preview`），所以版式不用知道 role 是什么，
   * 也就不用在版式里维护一份「图片 role 候选」。
   */
  uploadGalleryImage: (file: File) => Promise<void>;

  /**
   * 换封面（编辑弹窗 / 图集右键共用的显式动作）
   *
   * 后台同 role 是追加，用户之前选「附件」传图当然不会同步到卡片封面。
   * 这里给一个明确动作：删光旧 cover + 传新 cover，成功重拉详情。
   */
  replaceCover: (file: File) => Promise<void>;
  /** 换封面进行中（期间禁用按钮、防止重复删/传） */
  replacingCover: Ref<boolean>;

  /**
   * 换展示图 = 替换 `source` role（详情页 iframe 跑的那份）
   *
   * 与换封面（`cover`）严格分工：两个按钮各换各的，版本戳也按 role 隔离。
   */
  replaceDisplay: (file: File) => Promise<void>;
  /** 换展示图进行中 */
  replacingDisplay: Ref<boolean>;

  /* ── Markdown 槽位（模板 slots 里 type: 'markdown' 的项） ───────────── */

  /** 按模板顺序的 Markdown 槽位展示项（只含有内容的；html 已安全渲染） */
  mdSlotSections: ComputedRef<Array<{ key: string; label: string; text: string; html: string }>>;

  /* ── 模板积木开关与排序（模板决定内容显示什么、按什么顺序显示） ────── */
  /** 积木是否启用：blocks 声明优先；老模板（无 blocks）全部启用 */
  blockOn: (code: string) => boolean;
  /** 积木排序的 CSS order 值（order × 10），绑在板块元素的 style.order 上 */
  blockOrder: (code: string) => number;
  /** 封面流样式（概况积木 config.flow）：coverflow / grid / row / stack */
  coverFlowStyle: ComputedRef<CoverFlowStyle>;
  /** 模板编排里的额外积木（非内置布局六块，来自积木库，含自定义代码片段积木） */
  extraBlocks: ComputedRef<
    Array<{
      code: string;
      name: string;
      codeHtml: string;
      order: number;
      /** 是否有 Vue 展示组件（如 file-block），有则走组件渲染而非 sandbox iframe */
      hasVueComponent: boolean;
      /** 该积木的显示配置（block_values.other） */
      config: Record<string, unknown>;
    }>
  >;
  /** 额外积木的 CSS order 值（内置板块之后 + 模板 sortOrder，避免与内置 order 撞值） */
  extraBlockOrder: (block: { code: string; order: number }) => number;
  /** 额外积木 sandbox iframe 的 srcdoc（无 codeHtml 时返回空串） */
  extraBlockSrc: (block: { code: string; codeHtml: string }) => string;
  /** 额外积木 sandbox 运行错误（按积木编码），单块失败不影响其它块 */
  extraBlockErrors: Ref<Record<string, string>>;
  /** 按 code 取积木 Vue 组件异步加载器；无组件返回 null */
  loadBlockComponent: (code: string) => (() => Promise<unknown>) | null;
  /** 按 code 取积木显示配置（block_values.other） */
  blockConfig: (code: string) => Record<string, unknown>;

  /* ── 编辑弹窗：按模板槽位编辑 ─────────────────────────────────────────── */

  /** 当前条目的模板槽位（按模板顺序，含已挂文件）；编辑弹窗据此渲染 */
  editSlots: ComputedRef<ItemEditSlot[]>;
  /** Markdown 槽位的编辑草稿（slot.key → 原文），保存时写回对应积木的 `other` */
  editSlotContents: Ref<Record<string, string>>;
  /** 改一个 Markdown 槽位的编辑草稿 */
  patchEditSlotContent: (key: string, text: string) => void;
  /** 往一个文件槽位传文件（role 由槽位决定，不让用户填） */
  uploadEditSlotFile: (slot: ItemEditSlot, file: File) => Promise<void>;
  /** 删掉槽位下某个已挂文件 */
  removeEditSlotFile: (key: string) => Promise<void>;
}

/** 页面域声明 */
defineThemePage({ page: 'item' });
